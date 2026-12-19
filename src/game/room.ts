// Builds a playable room from a card and a seed. Deterministic: every device builds the exact same room
// from the same card and seed, so only the card and seed travel over the network.

import type { RoomCard, PropKind, MonsterKind, Side } from './cards';

export const enum T { Floor = 0, Wall = 1, Door = 2, Gate = 3, Pit = 4, Rock = 5, Bridge = 6, Water = 7 }
import { buildChunk } from './chunk';
import { buildMapped, checkMap } from './mapdef';
import type { Thing, TrapKind, LootKind } from './mapdef';

export interface Prop { kind: PropKind; x: number; y: number; solid: boolean; loot?: LootKind; }
export interface MonsterSpawn { kind: MonsterKind; boss: boolean; name?: string; x: number; y: number; }

export interface Room {
  card: RoomCard;
  w: number; h: number;
  tiles: Uint8Array;               // T per tile, row-major
  props: Prop[];
  monsters: MonsterSpawn[];
  spawns: { x: number; y: number }[];   // hero start points (tile centres)
  deco: Uint8Array;                // 0..255 per tile: picks floor/wall variants when drawing
  gone?: Set<number>;              // props that have been smashed (set by the simulation / snapshots)
  // Puzzles: a gate across the far end of the room, with treasure behind it.
  gate?: { x: number; y: number };
  gateOpen?: boolean;              // runtime: set by the simulation / snapshots
  plates: { x: number; y: number }[];
  levers: { x: number; y: number }[];
  blocks: { x: number; y: number }[];   // runtime positions (tile corners) of pushable blocks
  keyProp: number;                 // index of the smashable prop hiding the key, or -1
  traps: { x: number; y: number }[];    // hidden click-uh-oh plates (tile corners)
  ambient: { kind: 'puddle' | 'hole'; x: number; y: number }[];   // little critters that peek out (cosmetic)
  /** Dungeon chunks: the break at the far end. Standing on (x, y) tells the GM the party is ready to go on. */
  exit?: { x: number; y: number; kind: 'door' | 'stairs'; door?: { x: number; y: number } };
  // ---- hand-made maps (mapdef.ts)
  /** Things with ids and the links between them; `on` holds the ids whose effect has happened (gate open...). */
  wired?: { things: Thing[]; links: [number, number][]; byId: Map<number, Thing>; on: Set<number> };
  solidMask?: Uint8Array;          // extra solid tiles: closed gates, signs, people
  rev?: number;                    // goes up whenever tiles change (a secret wall opens), so drawings refresh
  trapKinds?: TrapKind[];          // per trap: which kind ('random' picks)
  trapShow?: boolean[];            // per trap: drawn plainly (not hidden)
  quest?: import('./quest').QuestMark[];   // quest goals laid into this room (quest.ts)
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SOLID_PROPS: Record<PropKind, boolean> = { chest: true, campfire: true, barrel: true, crate: true, pot: true, mushroom: false, bush: true, torch: false, rubble: true };

export function buildRoom(card: RoomCard, seed: number): Room {
  if (card.map) return buildMapped(card, checkMap(card.map));
  if (card.layout) return buildChunk(card, seed);
  const r = rng(seed);
  const [w, h] = card.size;
  const tiles = new Uint8Array(w * h);
  const deco = new Uint8Array(w * h);
  for (let i = 0; i < deco.length; i++) deco[i] = Math.floor(r() * 256);
  const at = (x: number, y: number) => tiles[y * w + x];
  const set = (x: number, y: number, t: T) => { tiles[y * w + x] = t; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1) set(x, y, T.Wall);

  const doorAt = (s: Side): [number, number] =>
    s === 'N' ? [w >> 1, 0] : s === 'S' ? [w >> 1, h - 1] : s === 'W' ? [0, h >> 1] : [w - 1, h >> 1];
  for (const s of card.exits) { const [x, y] = doorAt(s); set(x, y, T.Door); }

  // Heroes come in at the first exit (or the south wall).
  const entry = card.exits[0] || 'S';
  const [ex, ey] = doorAt(entry);
  const inward: [number, number] = entry === 'N' ? [0, 1] : entry === 'S' ? [0, -1] : entry === 'W' ? [1, 0] : [-1, 0];
  const spawns: { x: number; y: number }[] = [];
  const reserved = new Set<number>();
  const reserve = (x: number, y: number, rad: number) => {
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) reserved.add((y + dy) * w + (x + dx));
  };
  {
    const cx = ex + inward[0] * 2, cy = ey + inward[1] * 2;
    const side: [number, number] = [inward[1], inward[0]];
    for (let i = 0; i < 8; i++) {
      const off = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.9;
      const row = Math.floor(i / 5);
      spawns.push({ x: cx + 0.5 + side[0] * off + inward[0] * row, y: cy + 0.5 + side[1] * off + inward[1] * row });
    }
    reserve(cx, cy, 2);
  }
  for (const s of card.exits) { const [x, y] = doorAt(s); reserve(x, y, 1); }

  const free = () => {
    const cells: number[] = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (at(x, y) === T.Floor && !reserved.has(i)) cells.push(i);
    }
    return cells;
  };
  const pick = (cells: number[], pred: (x: number, y: number) => boolean = () => true) => {
    const ok = cells.filter(i => pred(i % w, Math.floor(i / w)));
    if (!ok.length) return -1;
    const i = ok[Math.floor(r() * ok.length)];
    cells.splice(cells.indexOf(i), 1);
    return i;
  };
  const connected = () => {
    // Every floor/door tile reachable from the entry, walking around solid tiles and props.
    const solid = new Uint8Array(w * h);
    for (let i = 0; i < tiles.length; i++) solid[i] = tiles[i] === T.Wall ? 1 : 0;
    for (const p of props) if (p.solid) solid[Math.floor(p.y) * w + Math.floor(p.x)] = 1;
    const start = (ey + inward[1]) * w + (ex + inward[0]);
    const seen = new Uint8Array(w * h); const q = [start]; seen[start] = 1;
    while (q.length) {
      const i = q.pop()!; const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && !solid[j]) { seen[j] = 1; q.push(j); }
      }
    }
    for (let i = 0; i < tiles.length; i++) if (!solid[i] && !seen[i]) return false;
    return true;
  };

  let keyProp = -1;
  const props: Prop[] = [];
  const plates: Room['plates'] = [], levers: Room['levers'] = [], blocks: Room['blocks'] = [], traps: Room['traps'] = [];
  const ambient: Room['ambient'] = [];
  let gate: Room['gate'];
  let gx = w;                                       // tiles at x >= gx are behind the gate
  if (card.puzzle && w >= 10) {
    gx = w - 4;
    const gy = h >> 1;
    for (let y = 1; y < h - 1; y++) set(gx, y, T.Wall);
    set(gx, gy, T.Gate);
    gate = { x: gx, y: gy };
    reserve(gx - 1, gy, 1);
    for (let y = 1; y < h - 1; y++) for (let x = gx + 1; x < w - 1; x++) reserved.add(y * w + x);    // treasure room: kept clear
  }
  const front = (x: number) => x < gx;
  // A few pillars or rocks for interest, never cutting the room in two.
  {
    const cells = free();
    const n = Math.floor((w * h) / 40);
    for (let k = 0; k < n; k++) {
      const i = pick(cells, (x, y) => x > 1 && y > 1 && x < w - 2 && y < h - 2 && x < gx - 1);
      if (i < 0) break;
      set(i % w, (i / w) | 0, T.Wall);
      if (!connected()) set(i % w, (i / w) | 0, T.Floor);
    }
  }
  const taken = (i: number) => props.some(p => Math.floor(p.y) * w + Math.floor(p.x) === i);
  const openFloor = (x: number, y: number) => x > 0 && y > 0 && x < w - 1 && y < h - 1 && at(x, y) === T.Floor && !taken(y * w + x);
  // Puzzle parts (placed before clutter so there's always room), all in front of the gate.
  if (card.puzzle && gate) {
    const kind = card.puzzle.kind, n = card.puzzle.count;
    if (kind === 'plates') for (let k = 0; k < n; k++) {
      const i = pick(free().filter(i => !taken(i)), (x, y) => front(x) && x < gx - 1 && plates.every(p => Math.abs(p.x - x) + Math.abs(p.y - y) >= 3));
      if (i >= 0) { plates.push({ x: i % w, y: (i / w) | 0 }); reserve(i % w, (i / w) | 0, 0); }
    }
    if (kind === 'levers') for (let k = 0; k < n; k++) {
      const i = pick(free().filter(i => !taken(i)), (x, y) => front(x) && (at(x, y - 1) === T.Wall || at(x - 1, y) === T.Wall) && levers.every(l => Math.abs(l.x - x) + Math.abs(l.y - y) >= 3));
      if (i >= 0) { levers.push({ x: i % w, y: (i / w) | 0 }); reserve(i % w, (i / w) | 0, 0); }
    }
    if (kind === 'block') {
      // A block and a plate two tiles apart in a row, with room to push from behind.
      const cands: [number, number, number][] = [];
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < gx - 3; x++) {
        if ([x - 1, x, x + 1, x + 2].every(xx => openFloor(xx, y)) && !reserved.has(y * w + x) && !reserved.has(y * w + x + 2)) cands.push([x, y, 1]);
      }
      if (cands.length) {
        const [bx, by] = cands[Math.floor(r() * cands.length)];
        blocks.push({ x: bx, y: by }); plates.push({ x: bx + 2, y: by });
        reserve(bx, by, 1); reserve(bx + 2, by, 0);
      }
    }
  }
  // Objects: campfires in the middle, chests and barrels by walls, torches on walls, the rest anywhere.
  // Then clutter: extra smashables so there's always something to whack.
  const clutterN = card.clutter === 'none' ? 0 : Math.round((w - 2) * (h - 2) / (card.clutter === 'lots' ? 7 : 13));
  const clutter: { kind: PropKind; count: number }[] = [];
  for (let k = 0; k < clutterN; k++) clutter.push({ kind: (['crate', 'pot', 'barrel', 'pot'] as PropKind[])[Math.floor(r() * 4)], count: 1 });
  // Chests and campfires first, so the important things always find a spot; each object gets a few tries.
  const objOrder = [...card.objects].sort((a, b) => Number(b.kind === 'chest' || b.kind === 'campfire') - Number(a.kind === 'chest' || a.kind === 'campfire'));
  for (const o of [...objOrder, ...clutter]) for (let k = 0; k < o.count; k++) {
    const cells = free().filter(i => !props.some(p => Math.floor(p.y) * w + Math.floor(p.x) === i));
    for (let attempt = 0; attempt < 12; attempt++) {
      let i = -1;
      if (o.kind === 'campfire') {
        const cx = w >> 1, cy = h >> 1;
        cells.sort((a, b) => Math.hypot(a % w - cx, ((a / w) | 0) - cy) - Math.hypot(b % w - cx, ((b / w) | 0) - cy));
        i = cells.shift() ?? -1;
      } else if ((o.kind === 'chest' || o.kind === 'barrel' || o.kind === 'crate' || o.kind === 'torch') && attempt < 8) {
        i = pick(cells, (x, y) => at(x - 1, y) === T.Wall || at(x + 1, y) === T.Wall || at(x, y - 1) === T.Wall);
      } else i = pick(cells);
      if (i < 0) break;
      const p: Prop = { kind: o.kind, x: i % w + 0.5, y: ((i / w) | 0) + 0.5, solid: SOLID_PROPS[o.kind] };
      props.push(p);
      if (p.solid && !connected()) { props.pop(); continue; }
      reserve(i % w, (i / w) | 0, 0);
      break;
    }
  }

  // Treasure behind the gate.
  if (gate) {
    props.push({ kind: 'chest', x: w - 1.5, y: gate.y + 1.5, solid: true });          // by the back wall, leaving the way in clear
    if (h > 7) props.push({ kind: 'chest', x: w - 1.5, y: gate.y - 0.5, solid: true });
  }
  if (card.puzzle && gate) {
    const kind = card.puzzle.kind;
    if (kind === 'key') {
      let smashables = props.map((p, i) => i).filter(i => ['pot', 'crate', 'barrel', 'bush'].includes(props[i].kind) && front(Math.floor(props[i].x)));
      if (!smashables.length) {
        const i = pick(free().filter(i => !taken(i)), x => front(x));
        if (i >= 0) { props.push({ kind: 'pot', x: i % w + 0.5, y: ((i / w) | 0) + 0.5, solid: true }); smashables = [props.length - 1]; }
      }
      keyProp = smashables.length ? smashables[Math.floor(r() * smashables.length)] : -1;
    }
  }
  // Hidden traps: a slightly odd floor tile, in front of the gate, away from the door.
  for (let k = 0; k < (card.traps || 0); k++) {
    const i = pick(free().filter(i => !taken(i)), (x, y) => front(x) && !plates.some(p => p.x === x && p.y === y) && !blocks.some(b => b.x === x && b.y === y));
    if (i >= 0) { traps.push({ x: i % w, y: (i / w) | 0 }); reserve(i % w, (i / w) | 0, 0); }
  }
  // Atmosphere: a puddle that sometimes grows an eye, a mouse hole a rat peeks out of.
  {
    const i = pick(free().filter(i => !taken(i)), x => front(x));
    if (i >= 0) ambient.push({ kind: 'puddle', x: i % w, y: (i / w) | 0 });
    const holes: number[] = [];
    for (let x = 1; x < w - 1; x++) if (at(x, 0) === T.Wall && at(x, 1) === T.Floor && !taken(w + x)) holes.push(x);
    if (holes.length) ambient.push({ kind: 'hole', x: holes[Math.floor(r() * holes.length)], y: 0 });
  }

  // Monsters: away from the heroes' door, bosses furthest away.
  const monsters: MonsterSpawn[] = [];
  const dist = (i: number) => Math.hypot(i % w - ex, ((i / w) | 0) - ey);
  const order = [...card.creatures].sort((a, b) => Number(b.boss) - Number(a.boss));
  for (const m of order) for (let k = 0; k < m.count; k++) {
    const cells = free().filter(i => !props.some(p => p.solid && Math.floor(p.y) * w + Math.floor(p.x) === i)
      && !monsters.some(s => Math.floor(s.y) * w + Math.floor(s.x) === i) && front(i % w));
    if (!cells.length) break;
    cells.sort((a, b) => dist(b) - dist(a));
    const pool = cells.slice(0, Math.max(1, Math.ceil(cells.length * (m.boss ? 0.15 : 0.6))));
    const i = pool[Math.floor(r() * pool.length)];
    monsters.push({ kind: m.kind, boss: m.boss, name: m.name, x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
  }

  return { card, w, h, tiles, props, monsters, spawns, deco, gate, plates, levers, blocks, keyProp, traps, ambient };
}

/** Is this point inside a solid tile or solid prop? Flying things (arrows, bats) pass over pits. */
/** Chests, barrels and the like fill most of their tile, but not all of it. */
export const PROP_HALF = 0.4;

export function solidAt(room: Room, x: number, y: number, fly = false, swim = false): boolean {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= room.w || ty >= room.h) return true;
  const t = room.tiles[ty * room.w + tx];
  if (t === T.Wall || t === T.Rock) return true;
  if (room.solidMask && room.solidMask[ty * room.w + tx]) return true;
  if (t === T.Pit && !fly) return true;
  if (t === T.Water && !fly && !swim) return true;            // rivers: bats and arrows cross, mermaids swim
  if (room.tiles[ty * room.w + tx] === T.Door) return true;   // doors are closed for now
  if (room.tiles[ty * room.w + tx] === T.Gate && !room.gateOpen) return true;
  for (const b of room.blocks) if (b.x === tx && b.y === ty) return true;
  for (let i = 0; i < room.props.length; i++) {
    const p = room.props[i];
    if (p.solid && Math.abs(x - p.x) < PROP_HALF && Math.abs(y - p.y) < PROP_HALF && !room.gone?.has(i)) return true;
  }
  return false;
}
