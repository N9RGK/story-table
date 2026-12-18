// Hand-made maps (the Map Maker). A room can be built two ways: generated from a card and a seed (cards.ts,
// chunk.ts), or drawn by hand, tile by tile, and carried in the card as `map`. Either way the result is the
// same Room the simulation and the renderer already know, plus a little extra: "things" with ids (plates,
// levers, gates, secret walls, teleporters, story spots, signs...) and links that wire triggers to effects.
//
// Like everything else, a map must build the same on every device, and it travels over the network, so it
// is checked strictly here (sizes, counts, text) before anything uses it.

import type { Room, Prop, MonsterSpawn } from './room';
import { T, SOLID_PROPS } from './room';
import { MONSTERS, PROPS, THEMES } from './cards';
import type { MonsterKind, PropKind, Theme } from './cards';

// ------------------------------------------------------------------ the format

/** Tiles, one character each, row by row: floor . wall # pit O rock R bridge = water ~ */
// (plain numbers, the same as room.ts's T: this file and room.ts import each other, so no T at load time)
export const TILE_CHARS: Record<string, number> = { '.': 0, '#': 1, 'O': 4, 'R': 5, '=': 6, '~': 7 };
const CHAR_OF: Record<number, string> = { 0: '.', 1: '#', 2: '#', 3: '.', 4: 'O', 5: 'R', 6: '=', 7: '~' };

export const THING_KINDS = ['plate', 'lever', 'gate', 'secret', 'trap', 'teleport', 'story', 'sign', 'npc', 'ambush', 'block'] as const;
export type ThingKind = typeof THING_KINDS[number];
export const TRAP_KINDS = ['random', 'spikes', 'ice', 'lightning', 'slime'] as const;
export type TrapKind = typeof TRAP_KINDS[number];
export const LOOT_KINDS = ['random', 'gear', 'pocket', 'coins', 'key'] as const;
/** Things that can hide loot: chests, and anything you can smash. */
export const LOOT_HOLDERS: PropKind[] = ['chest', 'barrel', 'crate', 'pot', 'rubble', 'bush'];
export type LootKind = typeof LOOT_KINDS[number];

/** Something with an id that can be a trigger, an effect, or both. */
export interface Thing {
  id: number; kind: ThingKind; x: number; y: number;
  text?: string;          // story spots, signs and people: what's said
  trap?: TrapKind;        // traps: which kind (random picks one each time)
  hidden?: boolean;       // traps: hidden until they go off (default) or plain to see
  locked?: boolean;       // gates: needs a key (bump it with a key in your pocket)
  once?: boolean;         // story spots: only the first time (default true)
  monster?: MonsterKind;  // ambush: who jumps out
  count?: number;         // ambush: how many
  boss?: boolean;         // ambush: one big boss instead
}

/** What things do when a trigger fires a link to them:
 *  gate opens · secret wall opens · trap goes off · ambush jumps out · story spot is read aloud. */
export const EFFECT_KINDS: ThingKind[] = ['gate', 'secret', 'trap', 'ambush', 'story'];
/** What can fire links: plates (stood on, or a block pushed on), levers (whacked or bumped),
 *  story spots (walked onto: an invisible tripwire if it has no words), and signs and people (talked to). */
export const TRIGGER_KINDS: ThingKind[] = ['plate', 'lever', 'story', 'sign', 'npc'];

export interface RoomMap {
  v: 1;
  w: number; h: number;
  tiles: string;
  start: { x: number; y: number };
  exit: { x: number; y: number; kind: 'door' | 'stairs' } | null;
  props: { kind: PropKind; x: number; y: number; loot?: LootKind }[];
  monsters: { kind: MonsterKind; x: number; y: number; boss?: boolean; name?: string }[];
  things: Thing[];
  links: [number, number][];
}

export const MAP_LIMITS = { minW: 8, maxW: 64, minH: 8, maxH: 48, props: 240, monsters: 48, things: 160, links: 240, text: 200 };

// ------------------------------------------------------------------ checking (anything from a file, the network, or the editor)

const int = (v: unknown, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const text = (v: unknown, max = MAP_LIMITS.text) => typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Makes any input into a valid map, or throws with a message a person can read. */
export function checkMap(m: any): RoomMap {
  if (!m || typeof m !== 'object') throw new Error('That map is not a map.');
  const w = int(m.w, MAP_LIMITS.minW, MAP_LIMITS.maxW), h = int(m.h, MAP_LIMITS.minH, MAP_LIMITS.maxH);
  if (w === null || h === null) throw new Error(`Maps are ${MAP_LIMITS.minW}-${MAP_LIMITS.maxW} wide and ${MAP_LIMITS.minH}-${MAP_LIMITS.maxH} tall.`);
  if (typeof m.tiles !== 'string' || m.tiles.length !== w * h) throw new Error('The map\'s tiles don\'t match its size.');
  let tiles = '';
  for (let i = 0; i < m.tiles.length; i++) {
    const x = i % w, y = (i / w) | 0, c = m.tiles[i];
    tiles += x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : (c in TILE_CHARS ? c : '.');   // always walled in
  }
  const inside = (p: any) => { const x = int(p?.x, 1, w - 2), y = int(p?.y, 1, h - 2); return x === null || y === null ? null : { x, y }; };
  const start = inside(m.start) || { x: 1, y: 1 };
  const e = m.exit && inside(m.exit);
  const exit = e ? { ...e, kind: m.exit.kind === 'stairs' ? 'stairs' as const : 'door' as const } : null;
  const props: RoomMap['props'] = [];
  for (const p of Array.isArray(m.props) ? m.props.slice(0, MAP_LIMITS.props) : []) {
    const at = inside(p); if (!at || !PROPS.includes(p.kind)) continue;
    props.push({ kind: p.kind, ...at, ...(LOOT_HOLDERS.includes(p.kind) && LOOT_KINDS.includes(p.loot) && p.loot !== 'random' ? { loot: p.loot } : {}) });
  }
  const monsters: RoomMap['monsters'] = [];
  for (const q of Array.isArray(m.monsters) ? m.monsters.slice(0, MAP_LIMITS.monsters) : []) {
    const at = inside(q); if (!at || !MONSTERS.includes(q.kind)) continue;
    monsters.push({ kind: q.kind, ...at, ...(q.boss ? { boss: true } : {}), ...(text(q.name, 24) ? { name: text(q.name, 24) } : {}) });
  }
  const things: Thing[] = [];
  const ids = new Set<number>();
  for (const t of Array.isArray(m.things) ? m.things.slice(0, MAP_LIMITS.things) : []) {
    const at = inside(t), id = int(t?.id, 1, 9999);
    if (!at || id === null || ids.has(id) || !THING_KINDS.includes(t.kind)) continue;
    ids.add(id);
    const o: Thing = { id, kind: t.kind, ...at };
    if (['story', 'sign', 'npc'].includes(t.kind) && text(t.text)) o.text = text(t.text);
    if (t.kind === 'trap') { o.trap = TRAP_KINDS.includes(t.trap) ? t.trap : 'random'; if (t.hidden === false) o.hidden = false; }
    if (t.kind === 'gate' && t.locked) o.locked = true;
    if (t.kind === 'story' && t.once === false) o.once = false;
    if (t.kind === 'ambush') { o.monster = MONSTERS.includes(t.monster) ? t.monster : 'goblin'; o.count = int(t.count, 1, 8) ?? 3; if (t.boss) { o.boss = true; o.count = 1; } }
    things.push(o);
  }
  const links: [number, number][] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(m.links) ? m.links.slice(0, MAP_LIMITS.links) : []) {
    const a = int(l?.[0], 1, 9999), b = int(l?.[1], 1, 9999);
    if (a === null || b === null || a === b || !ids.has(a) || !ids.has(b) || seen.has(a + ':' + b)) continue;
    seen.add(a + ':' + b); links.push([a, b]);
  }
  return { v: 1, w, h, tiles, start, exit, props, monsters, things, links };
}

// ------------------------------------------------------------------ building a playable room

/** Turns a map into the Room everything else uses. Deterministic (no randomness at all). */
export function buildMapped(card: Room['card'], map: RoomMap): Room {
  const { w, h } = map;
  const tiles = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) tiles[i] = TILE_CHARS[map.tiles[i]] ?? T.Floor;
  const deco = new Uint8Array(w * h);
  for (let i = 0; i < deco.length; i++) deco[i] = (Math.imul(i + 1, 2654435761) >>> 24) & 255;    // looks random, same everywhere
  const solidMask = new Uint8Array(w * h);
  const props: Prop[] = map.props.map(p => ({ kind: p.kind, x: p.x + 0.5, y: p.y + 0.5, solid: SOLID_PROPS[p.kind], ...(p.loot ? { loot: p.loot } : {}) }));
  const monsters: MonsterSpawn[] = map.monsters.map(q => ({ kind: q.kind, boss: !!q.boss, name: q.name, x: q.x + 0.5, y: q.y + 0.5 }));
  const plates: Room['plates'] = [], levers: Room['levers'] = [], blocks: Room['blocks'] = [], traps: Room['traps'] = [];
  const trapKinds: TrapKind[] = [], trapShow: boolean[] = [];
  const things = map.things.map(t => ({ ...t }));
  for (const t of things) {
    const i = t.y * w + t.x;
    if (t.kind === 'plate') plates.push({ x: t.x, y: t.y });
    else if (t.kind === 'lever') levers.push({ x: t.x, y: t.y });
    else if (t.kind === 'block') blocks.push({ x: t.x, y: t.y });
    else if (t.kind === 'trap') { traps.push({ x: t.x, y: t.y }); trapKinds.push(t.trap || 'random'); trapShow.push(t.hidden === false); }
    else if (t.kind === 'gate') { tiles[i] = T.Floor; solidMask[i] = 1; }
    else if (t.kind === 'secret') tiles[i] = T.Wall;
    else if (t.kind === 'sign' || t.kind === 'npc') solidMask[i] = 1;
  }
  // Heroes start around the start tile.
  const spawns: Room['spawns'] = [];
  const free = (x: number, y: number) => x > 0 && y > 0 && x < w - 1 && y < h - 1 && tiles[y * w + x] === T.Floor && !solidMask[y * w + x]
    && !props.some(p => p.solid && Math.floor(p.x) === x && Math.floor(p.y) === y);
  for (let r = 0; r < 6 && spawns.length < 8; r++)
    for (let dy = -r; dy <= r && spawns.length < 8; dy++) for (let dx = -r; dx <= r && spawns.length < 8; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (free(map.start.x + dx, map.start.y + dy)) spawns.push({ x: map.start.x + dx + 0.5, y: map.start.y + dy + 0.5 });
    }
  if (!spawns.length) spawns.push({ x: map.start.x + 0.5, y: map.start.y + 0.5 });
  // The way on: stairs on the floor, or a door in the wall beside the exit tile.
  let exit: Room['exit'];
  if (map.exit) {
    const { x, y } = map.exit;
    tiles[y * w + x] = T.Floor;
    let door: { x: number; y: number } | undefined;
    if (map.exit.kind === 'door') for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      const nx = x + dx, ny = y + dy;
      if (tiles[ny * w + nx] === T.Wall) { door = { x: nx, y: ny }; tiles[ny * w + nx] = T.Door; break; }
    }
    exit = { x, y, kind: door ? 'door' : 'stairs', door };
  }
  return {
    card, w, h, tiles, props, monsters, spawns, deco,
    plates, levers, blocks, keyProp: props.findIndex(p => p.loot === 'key'), traps, ambient: [], exit,
    wired: { things, links: map.links, byId: new Map(things.map(t => [t.id, t])), on: new Set() },
    solidMask, rev: 0, trapKinds, trapShow,
  };
}

/** A thing's effect happening, the same on every device: gates open, secret walls become floor.
 *  Returns true if anything changed. Safe to call twice. */
export function applyOn(room: Room, id: number): boolean {
  const wd = room.wired; if (!wd || wd.on.has(id)) return false;
  const t = wd.byId.get(id); if (!t) return false;
  wd.on.add(id);
  const i = t.y * room.w + t.x;
  if (t.kind === 'gate' && room.solidMask) room.solidMask[i] = 0;
  if (t.kind === 'secret') room.tiles[i] = T.Floor;
  room.rev = (room.rev || 0) + 1;
  return true;
}

// ------------------------------------------------------------------ for the editor

/** A new empty room: walls all round, floor inside, start on the left, stairs on the right. */
export function blankMap(w = 20, h = 14): RoomMap {
  let tiles = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) tiles += x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.';
  return { v: 1, w, h, tiles, start: { x: 2, y: h >> 1 }, exit: { x: w - 3, y: h >> 1, kind: 'stairs' }, props: [], monsters: [], things: [], links: [] };
}

/** Turns a generated room into an editable map (so "Generate room" gives a starting point). */
export function roomToMap(room: Room): RoomMap {
  const { w, h } = room;
  let tiles = '';
  for (let i = 0; i < w * h; i++) tiles += CHAR_OF[room.tiles[i]] ?? '.';
  const things: Thing[] = [];
  let id = 1;
  const gate = room.gate ? { id: id++, kind: 'gate' as const, x: room.gate.x, y: room.gate.y, ...(room.card.puzzle?.kind === 'key' ? { locked: true } : {}) } : null;
  if (gate) things.push(gate);
  const links: [number, number][] = [];
  for (const p of room.plates) { const t = { id: id++, kind: 'plate' as const, x: p.x, y: p.y }; things.push(t); if (gate) links.push([t.id, gate.id]); }
  for (const l of room.levers) { const t = { id: id++, kind: 'lever' as const, x: l.x, y: l.y }; things.push(t); if (gate) links.push([t.id, gate.id]); }
  for (const b of room.blocks) things.push({ id: id++, kind: 'block', x: b.x, y: b.y });
  for (const t of room.traps) things.push({ id: id++, kind: 'trap', x: t.x, y: t.y, trap: 'random' });
  const props = room.props.map((p, i) => ({ kind: p.kind, x: Math.floor(p.x), y: Math.floor(p.y), ...(i === room.keyProp ? { loot: 'key' as const } : {}) }));
  const ex = room.exit;
  const s = room.spawns[0];
  return {
    v: 1, w, h, tiles, start: { x: Math.floor(s.x), y: Math.floor(s.y) },
    exit: ex ? { x: ex.x, y: ex.y, kind: ex.kind } : null,
    props, monsters: room.monsters.map(m => ({ kind: m.kind, x: Math.floor(m.x), y: Math.floor(m.y), ...(m.boss ? { boss: true } : {}), ...(m.name ? { name: m.name } : {}) })),
    things, links,
  };
}

export const MAP_THEMES: readonly Theme[] = THEMES;
