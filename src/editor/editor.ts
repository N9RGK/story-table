// The Map Maker: a full dungeon editor. A dungeon is a list of rooms; each room is drawn tile by tile, or
// generated and then changed. Paint floor, walls, pits, rocks and bridges; place the start, the exit, props,
// monsters and "things" (plates, levers, gates, secret walls, traps, teleporters, story spots, signs, friends,
// ambushes, blocks); wire triggers to effects with the Link tool. Suggest buttons add one good idea at a time,
// "Complete room" fills in what's missing, Check finds problems, and Test play runs the room right here.
// Saved in this device's library; Upload sends it to the site.

import { checkMap, blankMap, roomToMap, RoomMap, Thing, ThingKind, TRAP_KINDS, LOOT_KINDS, LOOT_HOLDERS, MAP_LIMITS, TRIGGER_KINDS, EFFECT_KINDS } from '../game/mapdef';
import type { LootKind, TrapKind } from '../game/mapdef';
import { buildRoom } from '../game/room';
import { checkRoomCard, MONSTERS, PROPS, THEMES } from '../game/cards';
import type { MonsterKind, PropKind, Theme } from '../game/cards';
import { makeChunk, CHUNK_KINDS, CHUNK_INFO } from '../game/dungeon';
import type { ChunkKind } from '../game/dungeon';
import { World, snapshot, SimEvent } from '../game/sim';
import { RoomView } from '../play/view';
import { newProgress } from '../game/progress';
import type { Hero, PartyMember } from '../net/protocol';
import { suggest, completeRoom, checkRoom, SUGGESTIONS, Problem } from './suggest';
import { MapDungeon, MapRoom, newId, loadLibrary, saveToLibrary, deleteFromLibrary, uploadDungeon, checkDungeon, siteMaps, fetchSiteMap } from './model';
import { sfx } from '../audio/audio';

type Kids = (Node | string | null | undefined | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else if (k.startsWith('data-')) el.setAttribute(k, String(v));
    else (el as any)[k] = v;
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
}

// ------------------------------------------------------------------ what everything looks like on the grid

const TILE_COLOR: Record<Theme, Record<string, string>> = {
  dungeon: { '.': '#5d5672', '#': '#241d31', 'O': '#07050b', 'R': '#8d857a', '=': '#8a5a32', '~': '#2a6aa8' },
  cave: { '.': '#6c5c4a', '#': '#2a2119', 'O': '#07050b', 'R': '#9a8d7c', '=': '#8a5a32', '~': '#2a74a8' },
  forest: { '.': '#557f41', '#': '#1f3a22', 'O': '#07050b', 'R': '#8d8a7c', '=': '#8a5a32', '~': '#2f86c4' },
  desert: { '.': '#c9ad78', '#': '#6e4f2c', 'O': '#07050b', 'R': '#b07e4c', '=': '#8a5a32', '~': '#2f9ac4' },
  mountain: { '.': '#78817a', '#': '#3a404c', 'O': '#07050b', 'R': '#9aa2ae', '=': '#8a5a32', '~': '#3a8ad0' },
  sky: { '.': '#74c063', '#': '#e8eef8', 'O': '#8fc8f0', 'R': '#9aa2ae', '=': '#8a5a32', '~': '#3a8ad0' },
};
export const THING_ICON: Record<ThingKind, string> = {
  plate: '🔘', lever: '🕹️', gate: '🚧', secret: '🧱', trap: '⚠️', teleport: '🌀', story: '📜', sign: '🪧', npc: '🧙', ambush: '😱', block: '🟫',
};
const THING_NAME: Record<ThingKind, string> = {
  plate: 'Pressure plate', lever: 'Lever', gate: 'Gate', secret: 'Secret wall', trap: 'Trap', teleport: 'Teleporter', story: 'Story spot',
  sign: 'Sign', npc: 'Friend', ambush: 'Ambush', block: 'Push block',
};
const THING_HELP: Record<ThingKind, string> = {
  plate: 'Stand on it (or push a block onto it). Link it to gates, traps, ambushes...',
  lever: 'Whack or shoot it. Link it to what it should open or set off.',
  gate: 'Blocks the way until something linked to it fires. A gate linked only to plates needs ALL of them held at once.',
  secret: 'Looks like wall. Heroes find it by leaning on it (thieves are quick), or link a lever to it.',
  trap: 'Goes off when stepped on, or when something linked to it fires.',
  teleport: 'Step on it and pop out at its partner (link two together).',
  story: 'Walk onto it and its words are read aloud. With no words it\'s an invisible tripwire for links.',
  sign: 'Walk up to read it (it\'s read aloud). Can also fire links.',
  npc: 'A friendly character. Walk up to talk. Can also fire links.',
  ambush: 'Hidden monsters that jump out when something linked to it fires.',
  block: 'A heavy block heroes can push. Push it onto a plate!',
};
const PROP_ICON: Record<PropKind, string> = { chest: '🧰', campfire: '🏕️', barrel: '🛢️', crate: '📦', pot: '🏺', mushroom: '🍄', bush: '🌿', torch: '🔥', rubble: '🪨' };
const MONSTER_ICON: Record<MonsterKind, string> = { kobold: '🦎', slime: '🟢', skeleton: '💀', goblin: '👺', rat: '🐀', bat: '🦇', mimic: '🎁' };
const LOOT_NAME: Record<LootKind, string> = { random: 'Surprise', gear: 'Gear (always)', pocket: 'Pocket item', coins: 'Lots of coins', key: 'The key' };
const TRAP_NAME: Record<TrapKind, string> = { random: 'Surprise', spikes: 'Spikes', ice: 'Ice', lightning: 'Lightning', slime: 'Slime' };

type Tool =
  | { k: 'select' } | { k: 'link' } | { k: 'erase' }
  | { k: 'paint'; c: string } | { k: 'start' } | { k: 'exit'; kind: 'door' | 'stairs' }
  | { k: 'thing'; kind: ThingKind; extra?: Partial<Thing> } | { k: 'prop'; kind: PropKind } | { k: 'monster'; kind: MonsterKind };
type Sel = { t: 'thing'; id: number } | { t: 'monster'; i: number } | { t: 'prop'; i: number } | { t: 'start' } | { t: 'exit' } | null;

const clone = (m: RoomMap): RoomMap => JSON.parse(JSON.stringify(m));

// ------------------------------------------------------------------ the screen

export function mapMakerScreen(o: { back: () => void; hero?: Hero }): { el: HTMLElement; dispose: () => void } {
  let dg: MapDungeon = loadLibrary()[0] || newDungeon();
  let ri = 0;
  let tool: Tool = { k: 'paint', c: '#' };
  let rectMode = false;
  let sel: Sel = null;
  let linkFrom: number | null = null;
  let problems: Problem[] = [];
  let dirty = false;
  const undo = new Map<string, { back: string[]; fwd: string[] }>();
  const room = () => dg.rooms[ri];
  const map = () => room().map;
  const hist = () => { const id = room().id; if (!undo.has(id)) undo.set(id, { back: [], fwd: [] }); return undo.get(id)!; };

  function newDungeon(): MapDungeon {
    const m = blankMap(24, 16);
    return { v: 1, id: newId(), name: 'My dungeon', by: o.hero?.name || '', theme: 'dungeon', rooms: [{ id: newId(), title: 'The entrance', kind: 'entrance', night: false, map: m }], updated: Date.now() };
  }

  // ---- changes go through here (so Undo always works)
  const before = () => { const s = hist(); s.back.push(JSON.stringify(map())); if (s.back.length > 120) s.back.shift(); s.fwd.length = 0; };
  const changed = () => { dirty = true; problems = []; draw(); renderSide(); renderRooms(); renderTop(); };
  const doUndo = () => { const s = hist(); const b = s.back.pop(); if (!b) return; s.fwd.push(JSON.stringify(map())); room().map = JSON.parse(b); sel = null; changed(); };
  const doRedo = () => { const s = hist(); const f = s.fwd.pop(); if (!f) return; s.back.push(JSON.stringify(map())); room().map = JSON.parse(f); sel = null; changed(); };

  // ---- status line
  const status = h('div', { class: 'mm-status' }, 'Pick a tool on the right, then click or drag on the map.');
  const say = (t: string, good = true) => { status.textContent = t; status.className = 'mm-status' + (good ? '' : ' bad'); };

  // ---- the grid canvas
  const cv = h('canvas', { class: 'mm-canvas', tabIndex: 0 });
  const ctx = cv.getContext('2d')!;
  const wrap = h('div', { class: 'mm-wrap' }, cv);
  const cam = { s: 28, x: 20, y: 20 };     // pixels per tile, and where tile (0,0) is
  let hover: { x: number; y: number } | null = null;
  let drag: { kind: 'paint' | 'rect' | 'move' | 'pan'; x0: number; y0: number; px: number; py: number; moved: boolean } | null = null;

  const fit = () => {
    const r = wrap.getBoundingClientRect(), m = map();
    cam.s = Math.max(8, Math.min(48, Math.floor(Math.min((r.width - 40) / m.w, (r.height - 40) / m.h))));
    cam.x = Math.round((r.width - m.w * cam.s) / 2); cam.y = Math.round((r.height - m.h * cam.s) / 2);
  };
  const tileAt = (e: PointerEvent | MouseEvent) => {
    const r = cv.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - cam.x) / cam.s), y = Math.floor((e.clientY - r.top - cam.y) / cam.s);
    return { x, y, inside: x >= 0 && y >= 0 && x < map().w && y < map().h };
  };

  function draw() {
    const r = wrap.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#120d1c'; ctx.fillRect(0, 0, r.width, r.height);
    const m = map(), s = cam.s, col = TILE_COLOR[dg.theme];
    const X = (x: number) => cam.x + x * s, Y = (y: number) => cam.y + y * s;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const c = m.tiles[y * m.w + x];
      ctx.fillStyle = col[c] || col['.']; ctx.fillRect(X(x), Y(y), s, s);
      if (c === '.' && (x + y) % 2) { ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fillRect(X(x), Y(y), s, s); }
      if (c === '~' && s >= 14) {                  // little waves, so water reads as water
        ctx.strokeStyle = 'rgba(200,235,255,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath();
        const ph = ((x * 7 + y * 3) % 5) / 5;
        ctx.moveTo(X(x) + s * 0.15, Y(y) + s * (0.4 + ph * 0.2)); ctx.quadraticCurveTo(X(x) + s * 0.35, Y(y) + s * (0.28 + ph * 0.2), X(x) + s * 0.55, Y(y) + s * (0.4 + ph * 0.2));
        ctx.quadraticCurveTo(X(x) + s * 0.72, Y(y) + s * (0.52 + ph * 0.2), X(x) + s * 0.88, Y(y) + s * (0.4 + ph * 0.2)); ctx.stroke();
      }
    }
    if (s >= 12) {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = 0; x <= m.w; x++) { ctx.moveTo(X(x) + 0.5, Y(0)); ctx.lineTo(X(x) + 0.5, Y(m.h)); }
      for (let y = 0; y <= m.h; y++) { ctx.moveTo(X(0), Y(y) + 0.5); ctx.lineTo(X(m.w), Y(y) + 0.5); }
      ctx.stroke();
    }
    // rectangle preview
    if (drag?.kind === 'rect' && hover && tool.k === 'paint') {
      const x0 = Math.min(drag.x0, hover.x), y0 = Math.min(drag.y0, hover.y), x1 = Math.max(drag.x0, hover.x), y1 = Math.max(drag.y0, hover.y);
      ctx.fillStyle = (col[tool.c] || '#fff') + 'cc'; ctx.fillRect(X(x0), Y(y0), (x1 - x0 + 1) * s, (y1 - y0 + 1) * s);
      ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2; ctx.strokeRect(X(x0), Y(y0), (x1 - x0 + 1) * s, (y1 - y0 + 1) * s);
    }
    const icon = (txt: string, x: number, y: number, scale = 0.78, alpha = 1) => {
      ctx.globalAlpha = alpha; ctx.font = `${Math.round(s * scale)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, X(x) + s / 2, Y(y) + s / 2 + 1); ctx.globalAlpha = 1;
    };
    // links (under the icons)
    const byId = new Map(m.things.map(t => [t.id, t]));
    for (const [a, b] of m.links) {
      const A = byId.get(a), B = byId.get(b); if (!A || !B) continue;
      const hot = (sel?.t === 'thing' && (sel.id === a || sel.id === b)) || linkFrom === a;
      const ax = X(A.x) + s / 2, ay = Y(A.y) + s / 2, bx = X(B.x) + s / 2, by = Y(B.y) + s / 2;
      ctx.strokeStyle = hot ? '#ffe066' : 'rgba(255,224,102,0.45)'; ctx.lineWidth = hot ? 3 : 2; ctx.setLineDash(hot ? [] : [6, 4]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      const ang = Math.atan2(by - ay, bx - ax), hx = bx - Math.cos(ang) * s * 0.45, hy = by - Math.sin(ang) * s * 0.45;
      ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.moveTo(hx, hy);
      ctx.lineTo(hx - Math.cos(ang - 0.5) * s * 0.3, hy - Math.sin(ang - 0.5) * s * 0.3); ctx.lineTo(hx - Math.cos(ang + 0.5) * s * 0.3, hy - Math.sin(ang + 0.5) * s * 0.3); ctx.fill();
    }
    for (const p of m.props) icon(PROP_ICON[p.kind], p.x, p.y);
    for (const q of m.monsters) { icon(MONSTER_ICON[q.kind], q.x, q.y, q.boss ? 1.05 : 0.75); if (q.boss) icon('👑', q.x, q.y - 0.55, 0.45); }
    for (const t of m.things) {
      if (t.kind === 'secret') { ctx.strokeStyle = '#ffe066'; ctx.setLineDash([4, 3]); ctx.lineWidth = 2; ctx.strokeRect(X(t.x) + 2, Y(t.y) + 2, s - 4, s - 4); ctx.setLineDash([]); }
      icon(t.kind === 'gate' && t.locked ? '🔒' : t.kind === 'trap' && t.hidden !== false ? '⚠️' : THING_ICON[t.kind], t.x, t.y, 0.72, t.kind === 'trap' && t.hidden !== false ? 0.7 : 1);
      if (t.kind === 'ambush') icon(MONSTER_ICON[t.monster || 'goblin'], t.x + 0.35, t.y + 0.3, 0.4);
    }
    icon('⭐', m.start.x, m.start.y, 0.85);
    if (m.exit) icon(m.exit.kind === 'stairs' ? '🪜' : '🚪', m.exit.x, m.exit.y, 0.85);
    // problems, selection, link source, hover
    for (const p of problems) if (p.at) { ctx.strokeStyle = p.level === 'error' ? '#ff5a5a' : '#ffb347'; ctx.lineWidth = 3; ctx.strokeRect(X(p.at.x) + 1, Y(p.at.y) + 1, s - 2, s - 2); }
    const sp = selPos();
    if (sp) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(X(sp.x) - 1, Y(sp.y) - 1, s + 2, s + 2); }
    if (linkFrom != null) { const t = byId.get(linkFrom); if (t) { ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3; ctx.strokeRect(X(t.x) - 2, Y(t.y) - 2, s + 4, s + 4); } }
    if (hover && hover.x >= 0 && hover.y >= 0 && hover.x < m.w && hover.y < m.h) {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(X(hover.x) + 0.5, Y(hover.y) + 0.5, s - 1, s - 1);
      if (linkFrom != null) { const t = byId.get(linkFrom); if (t) { ctx.strokeStyle = 'rgba(255,224,102,0.6)'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(X(t.x) + s / 2, Y(t.y) + s / 2); ctx.lineTo(X(hover.x) + s / 2, Y(hover.y) + s / 2); ctx.stroke(); ctx.setLineDash([]); } }
    }
  }

  // ---- what's on a tile
  const thingAt = (x: number, y: number) => map().things.find(t => t.x === x && t.y === y);
  const pickAt = (x: number, y: number): Sel => {
    const m = map(), t = thingAt(x, y);
    if (t) return { t: 'thing', id: t.id };
    const mi = m.monsters.findIndex(q => q.x === x && q.y === y); if (mi >= 0) return { t: 'monster', i: mi };
    const pi = m.props.findIndex(p => p.x === x && p.y === y); if (pi >= 0) return { t: 'prop', i: pi };
    if (m.start.x === x && m.start.y === y) return { t: 'start' };
    if (m.exit && m.exit.x === x && m.exit.y === y) return { t: 'exit' };
    return null;
  };
  function selPos(): { x: number; y: number } | null {
    const m = map(); if (!sel) return null;
    if (sel.t === 'thing') { const t = m.things.find(x => x.id === (sel as { id: number }).id); return t ? { x: t.x, y: t.y } : null; }
    if (sel.t === 'monster') return m.monsters[sel.i] || null;
    if (sel.t === 'prop') return m.props[sel.i] || null;
    if (sel.t === 'start') return m.start;
    return m.exit;
  }
  const inner = (x: number, y: number) => x > 0 && y > 0 && x < map().w - 1 && y < map().h - 1;
  const floorish = (x: number, y: number) => { const c = map().tiles[y * map().w + x]; return c === '.' || c === '='; };
  const setTile = (x: number, y: number, c: string) => {
    const m = map(); if (!inner(x, y)) return false;
    const i = y * m.w + x; if (m.tiles[i] === c) return false;
    m.tiles = m.tiles.slice(0, i) + c + m.tiles.slice(i + 1);
    // painting wall over things removes them (except secret walls, which live on walls)
    if (c !== '.' && c !== '=') {
      m.props = m.props.filter(p => !(p.x === x && p.y === y));
      m.monsters = m.monsters.filter(q => !(q.x === x && q.y === y));
      const gone = m.things.filter(t => t.x === x && t.y === y && !(t.kind === 'secret' && c === '#')).map(t => t.id);
      if (gone.length) { m.things = m.things.filter(t => !gone.includes(t.id)); m.links = m.links.filter(l => !gone.includes(l[0]) && !gone.includes(l[1])); }
    }
    if (c === '.' || c === '=') { const sec = m.things.find(t => t.x === x && t.y === y && t.kind === 'secret'); if (sec) { m.things = m.things.filter(t => t !== sec); m.links = m.links.filter(l => l[0] !== sec.id && l[1] !== sec.id); } }
    return true;
  };
  const clearTile = (x: number, y: number) => {
    const m = map(), t = thingAt(x, y);
    const before = m.things.length + m.props.length + m.monsters.length;
    if (t) { m.things = m.things.filter(q => q !== t); m.links = m.links.filter(l => l[0] !== t.id && l[1] !== t.id); if (t.kind === 'secret') return true; }
    m.props = m.props.filter(p => !(p.x === x && p.y === y));
    m.monsters = m.monsters.filter(q => !(q.x === x && q.y === y));
    return m.things.length + m.props.length + m.monsters.length < before;
  };
  const nextId = () => map().things.reduce((a, t) => Math.max(a, t.id), 0) + 1;
  const countOk = (what: 'props' | 'monsters' | 'things') => {
    if (map()[what].length < MAP_LIMITS[what]) return true;
    say(`That's the most ${what} one room can have (${MAP_LIMITS[what]}).`, false); return false;
  };

  /** Click with a placing tool. Returns true if the map changed. */
  function place(x: number, y: number): boolean {
    const m = map(); if (!inner(x, y)) { say('The edge of the map is always wall.', false); return false; }
    const t = tool;
    if (t.k === 'start' || t.k === 'exit' || t.k === 'prop' || t.k === 'monster' || (t.k === 'thing' && t.kind !== 'secret')) {
      if (!floorish(x, y)) { setTile(x, y, '.'); }
    }
    if (t.k === 'start') { m.start = { x, y }; sel = { t: 'start' }; return true; }
    if (t.k === 'exit') { m.exit = { x, y, kind: t.kind }; sel = { t: 'exit' }; say(t.kind === 'door' ? 'Exit door: put it next to a wall and the door appears in the wall.' : 'Stairs down: the way on.'); return true; }
    clearTile(x, y);
    if (t.k === 'prop') { if (!countOk('props')) return false; m.props.push({ kind: t.kind, x, y, ...(t.kind === 'chest' ? { loot: 'gear' as const } : {}) }); sel = { t: 'prop', i: m.props.length - 1 }; return true; }
    if (t.k === 'monster') { if (!countOk('monsters')) return false; m.monsters.push({ kind: t.kind, x, y }); sel = { t: 'monster', i: m.monsters.length - 1 }; return true; }
    if (t.k === 'thing') {
      if (!countOk('things')) return false;
      if (t.kind === 'secret') setTile(x, y, '#');
      const th: Thing = { id: nextId(), kind: t.kind, x, y, ...(t.extra || {}) };
      if (th.kind === 'trap' && !th.trap) th.trap = 'random';
      if (th.kind === 'ambush') { th.monster = th.monster || 'goblin'; th.count = th.count || 3; }
      if (th.kind === 'sign' && !th.text) th.text = 'Hello, adventurers!';
      if (th.kind === 'npc' && !th.text) th.text = 'Hi there! Be careful in here.';
      m.things.push(th); sel = { t: 'thing', id: th.id };
      say(THING_HELP[t.kind]);
      return true;
    }
    return false;
  }

  /** Link tool: click a trigger, then what it should open or set off. Clicking an existing link removes it. */
  function linkClick(x: number, y: number) {
    const m = map(), t = thingAt(x, y);
    if (linkFrom == null) {
      if (!t || !(TRIGGER_KINDS.includes(t.kind) || t.kind === 'teleport')) { say('Start a link on a plate, lever, story spot, sign, friend or teleporter.', false); return; }
      linkFrom = t.id; say(t.kind === 'teleport' ? 'Now click the teleporter it goes to.' : 'Now click what it should open or set off: a gate, secret wall, trap, ambush or story spot.');
      draw(); return;
    }
    const from = m.things.find(q => q.id === linkFrom)!;
    if (!t || t.id === linkFrom) { linkFrom = null; say('Link cancelled.'); draw(); return; }
    const okKind = from.kind === 'teleport' ? t.kind === 'teleport' : EFFECT_KINDS.includes(t.kind);
    if (!okKind) { say(from.kind === 'teleport' ? 'A teleporter links to another teleporter.' : `A ${THING_NAME[t.kind].toLowerCase()} can't be set off. Link to a gate, secret wall, trap, ambush or story spot.`, false); return; }
    before();
    const i = m.links.findIndex(l => l[0] === from.id && l[1] === t.id);
    if (i >= 0) { m.links.splice(i, 1); say('Link removed.'); }
    else { if (m.links.length >= MAP_LIMITS.links) { say('Too many links in this room.', false); return; } m.links.push([from.id, t.id]); say(`Linked: ${THING_NAME[from.kind]} → ${THING_NAME[t.kind]}. Click another to link it too, or click empty floor to stop.`); sfx('click', 0.5, 1.4); }
    changed();
  }

  // ---- mouse and touch
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    cv.focus();
    const p = tileAt(e);
    cv.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) { drag = { kind: 'pan', x0: p.x, y0: p.y, px: e.clientX, py: e.clientY, moved: false }; return; }
    if (!p.inside) return;
    if (tool.k === 'link') { linkClick(p.x, p.y); return; }
    if (tool.k === 'select') {
      sel = pickAt(p.x, p.y); renderSide(); draw();
      if (sel) drag = { kind: 'move', x0: p.x, y0: p.y, px: e.clientX, py: e.clientY, moved: false };
      return;
    }
    if (tool.k === 'erase') { before(); if (clearTile(p.x, p.y)) changed(); else hist().back.pop(); drag = { kind: 'paint', x0: p.x, y0: p.y, px: 0, py: 0, moved: false }; return; }
    if (tool.k === 'paint') {
      before();
      if (rectMode || e.shiftKey) { drag = { kind: 'rect', x0: p.x, y0: p.y, px: 0, py: 0, moved: false }; draw(); return; }
      setTile(p.x, p.y, tool.c); drag = { kind: 'paint', x0: p.x, y0: p.y, px: 0, py: 0, moved: false }; draw(); return;
    }
    before();
    if (place(p.x, p.y)) changed(); else hist().back.pop();
  });
  cv.addEventListener('pointermove', e => {
    const p = tileAt(e);
    const was = hover; hover = p.inside ? { x: p.x, y: p.y } : null;
    if (drag?.kind === 'pan') { cam.x += e.clientX - drag.px; cam.y += e.clientY - drag.py; drag.px = e.clientX; drag.py = e.clientY; draw(); return; }
    if (drag && p.inside && (drag.x0 !== p.x || drag.y0 !== p.y)) {
      if (drag.kind === 'paint' && tool.k === 'paint') { setTile(p.x, p.y, tool.c); drag.moved = true; }
      else if (drag.kind === 'paint' && tool.k === 'erase') { clearTile(p.x, p.y); drag.moved = true; }
      else if (drag.kind === 'move' && sel && inner(p.x, p.y)) {
        if (!drag.moved) before();
        drag.moved = true;
        const m = map(), want = sel.t === 'thing' && m.things.find(t => t.id === (sel as any).id)?.kind === 'secret' ? '#' : 'floor';
        const okTile = want === '#' ? m.tiles[p.y * m.w + p.x] === '#' : floorish(p.x, p.y);
        const taken = pickAt(p.x, p.y);
        if (okTile && !taken) {
          if (sel.t === 'thing') { const t = m.things.find(q => q.id === (sel as any).id)!; t.x = p.x; t.y = p.y; }
          else if (sel.t === 'monster') { m.monsters[sel.i].x = p.x; m.monsters[sel.i].y = p.y; }
          else if (sel.t === 'prop') { m.props[sel.i].x = p.x; m.props[sel.i].y = p.y; }
          else if (sel.t === 'start') m.start = { x: p.x, y: p.y };
          else if (sel.t === 'exit' && m.exit) m.exit = { ...m.exit, x: p.x, y: p.y };
        }
      }
      if (drag.kind !== 'rect') { drag.x0 = p.x; drag.y0 = p.y; }
    }
    if (drag || !was || !hover || was.x !== hover.x || was.y !== hover.y) draw();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'rect' && hover && tool.k === 'paint') {
      const x0 = Math.min(d.x0, hover.x), y0 = Math.min(d.y0, hover.y), x1 = Math.max(d.x0, hover.x), y1 = Math.max(d.y0, hover.y);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setTile(x, y, tool.c);
      changed(); return;
    }
    if (d.kind === 'paint') { changed(); return; }
    if (d.kind === 'move' && d.moved) { changed(); return; }
    draw();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { hover = null; draw(); });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const s0 = cam.s, s1 = Math.max(6, Math.min(80, s0 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    cam.x = mx - (mx - cam.x) * (s1 / s0); cam.y = my - (my - cam.y) * (s1 / s0); cam.s = s1; draw();
  }, { passive: false });
  let spaceDown = false;
  const key = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (testing) return;
    if (e.key === ' ') { spaceDown = e.type === 'keydown'; e.preventDefault(); return; }
    if (e.type !== 'keydown') return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); return; }
    if (k === 'delete' || k === 'backspace') { const p = selPos(); if (p) { before(); clearTile(p.x, p.y); sel = null; changed(); } return; }
    if (k === 'escape') { linkFrom = null; sel = null; draw(); renderSide(); return; }
    const quick: Record<string, Tool> = { v: { k: 'select' }, l: { k: 'link' }, e: { k: 'erase' }, f: { k: 'paint', c: '.' }, w: { k: 'paint', c: '#' } };
    if (quick[k]) { setTool(quick[k]); return; }
    if (k === 'r') { rectMode = !rectMode; renderTools(); say(rectMode ? 'Rectangle painting on: drag to fill a box.' : 'Brush painting.'); }
  };
  addEventListener('keydown', key); addEventListener('keyup', key);

  // ---- the right-hand side: tools, properties, suggestions, check
  const toolsEl = h('div', { class: 'mm-tools' });
  const propsEl = h('div', { class: 'mm-props' });
  const helpEl = h('div', { class: 'mm-help' });
  const side = h('div', { class: 'mm-side' }, toolsEl, propsEl, helpEl);
  const same = (a: Tool, b: Tool) => JSON.stringify(a) === JSON.stringify(b);
  function setTool(t: Tool) {
    tool = t; linkFrom = null; renderTools(); draw();
    const tips: Record<string, string> = {
      select: 'Select: click something to change it in the box below; drag to move it; Delete removes it.',
      link: 'Link: click a trigger (plate, lever, story spot, sign, friend), then what it sets off. Click a link again to remove it.',
      erase: 'Eraser: removes things, props and monsters (paint floor to remove walls).',
      paint: rectMode ? 'Paint: drag a box to fill it. (R switches to brush.)' : 'Paint: click or drag. Hold Shift (or press R) to fill a box.',
    };
    say(tips[t.k] || (t.k === 'thing' ? THING_HELP[t.kind] : 'Click on the map to place it.'));
  }
  function renderTools() {
    const btn = (t: Tool, icon: string, label: string, title = label) => h('button', { class: 'mm-tool' + (same(t, tool) ? ' on' : ''), title, onclick: () => setTool(t) }, h('span', {}, icon), h('small', {}, label));
    const group = (name: string, ...b: HTMLElement[]) => h('div', { class: 'mm-group' }, h('h4', {}, name), h('div', { class: 'mm-grid' }, ...b));
    toolsEl.replaceChildren(
      group('Tools', btn({ k: 'select' }, '👆', 'Select', 'Select and move (V)'), btn({ k: 'link' }, '🔗', 'Link', 'Wire a trigger to an effect (L)'), btn({ k: 'erase' }, '🧽', 'Erase', 'Erase things (E)'),
        h('button', { class: 'mm-tool' + (rectMode ? ' on' : ''), title: 'Paint in boxes (R)', onclick: () => { rectMode = !rectMode; renderTools(); } }, h('span', {}, '▭'), h('small', {}, 'Box paint'))),
      group('Ground', btn({ k: 'paint', c: '.' }, '⬜', 'Floor', 'Floor (F)'), btn({ k: 'paint', c: '#' }, '⬛', 'Wall', 'Wall (W)'), btn({ k: 'paint', c: 'O' }, '🕳️', 'Pit', 'A pit (in the sky: open sky). Flyers cross it; walkers need a bridge.'), btn({ k: 'paint', c: 'R' }, '🪨', 'Rock'), btn({ k: 'paint', c: '~' }, '🌊', 'Water', 'Flowing water: blocks walking (bats, arrows and mermaids cross). Paint a bridge over it to cross.'), btn({ k: 'paint', c: '=' }, '🌉', 'Bridge')),
      group('Start and exit', btn({ k: 'start' }, '⭐', 'Start'), btn({ k: 'exit', kind: 'stairs' }, '🪜', 'Stairs'), btn({ k: 'exit', kind: 'door' }, '🚪', 'Door')),
      group('Triggers', ...(['plate', 'lever', 'story', 'sign', 'npc'] as ThingKind[]).map(k => btn({ k: 'thing', kind: k }, THING_ICON[k], THING_NAME[k], THING_HELP[k]))),
      group('Effects', btn({ k: 'thing', kind: 'gate' }, '🚧', 'Gate', THING_HELP.gate), btn({ k: 'thing', kind: 'gate', extra: { locked: true } }, '🔒', 'Locked gate', 'A gate that needs a key (hide one in a pot or chest)'),
        ...(['secret', 'trap', 'ambush', 'teleport', 'block'] as ThingKind[]).map(k => btn({ k: 'thing', kind: k }, THING_ICON[k], THING_NAME[k], THING_HELP[k]))),
      group('Stuff', ...PROPS.map(k => btn({ k: 'prop', kind: k }, PROP_ICON[k], k[0].toUpperCase() + k.slice(1)))),
      group('Monsters', ...MONSTERS.map(k => btn({ k: 'monster', kind: k }, MONSTER_ICON[k], k[0].toUpperCase() + k.slice(1)))),
    );
  }

  /** The box under the tools: whatever's selected, or the room itself. */
  function renderSide() {
    const m = map();
    const field = (label: string, el: HTMLElement) => h('label', { class: 'mm-field' }, h('span', {}, label), el);
    const edit = (f: () => void) => { before(); f(); changed(); };
    const select = <T extends string>(all: readonly T[], cur: T, name: (t: T) => string, set: (t: T) => void) => {
      const s = h('select', { onchange: () => edit(() => set(s.value as T)) }, ...all.map(t => h('option', { value: t }, name(t)))) as HTMLSelectElement;
      s.value = cur; return s;
    };
    const check = (cur: boolean, set: (v: boolean) => void) => h('input', { type: 'checkbox', checked: cur, onchange: (e: Event) => edit(() => set((e.target as HTMLInputElement).checked)) });
    const words = (cur: string, set: (v: string) => void, ph: string) => {
      const ta = h('textarea', { rows: 3, maxLength: MAP_LIMITS.text, placeholder: ph, value: cur });
      ta.addEventListener('change', () => edit(() => set(ta.value.replace(/\s+/g, ' ').trim())));
      return ta;
    };
    const remove = () => h('button', { class: 'tiny', onclick: () => { const p = selPos(); if (p) { before(); clearTile(p.x, p.y); sel = null; changed(); } } }, '🗑 Remove');
    let body: Kids = [];
    if (sel?.t === 'thing') {
      const t = m.things.find(x => x.id === (sel as any).id);
      if (!t) { sel = null; return renderSide(); }
      const outs = m.links.filter(l => l[0] === t.id).map(l => m.things.find(q => q.id === l[1])).filter(Boolean) as Thing[];
      const ins = m.links.filter(l => l[1] === t.id).map(l => m.things.find(q => q.id === l[0])).filter(Boolean) as Thing[];
      const linkRow = (q: Thing, out: boolean) => h('li', {}, `${out ? '→' : '←'} ${THING_ICON[q.kind]} ${THING_NAME[q.kind]} #${q.id}`,
        h('button', { class: 'tiny', title: 'Remove this link', onclick: () => edit(() => { m.links = m.links.filter(l => !(out ? l[0] === t.id && l[1] === q.id : l[0] === q.id && l[1] === t.id)); }) }, '✖'));
      body = [
        h('h4', {}, `${THING_ICON[t.kind]} ${THING_NAME[t.kind]} #${t.id}`), h('p', { class: 'muted' }, THING_HELP[t.kind]),
        ['story', 'sign', 'npc'].includes(t.kind) ? field(t.kind === 'story' ? 'Words (read aloud)' : 'What it says', words(t.text || '', v => { t.text = v || undefined; }, t.kind === 'story' ? 'Leave empty for an invisible tripwire' : 'Hello, adventurers!')) : '',
        t.kind === 'story' ? field('Only the first time', check(t.once !== false, v => { t.once = v ? undefined : false; })) : '',
        t.kind === 'trap' ? field('Kind', select(TRAP_KINDS, t.trap || 'random', k => TRAP_NAME[k], v => { t.trap = v; })) : '',
        t.kind === 'trap' ? field('Hidden', check(t.hidden !== false, v => { t.hidden = v ? undefined : false; })) : '',
        t.kind === 'gate' ? field('Locked (needs a key)', check(!!t.locked, v => { t.locked = v || undefined; })) : '',
        t.kind === 'ambush' ? field('Who jumps out', select(MONSTERS, t.monster || 'goblin', k => `${MONSTER_ICON[k]} ${k}`, v => { t.monster = v; })) : '',
        t.kind === 'ambush' && !t.boss ? field('How many', select(['1', '2', '3', '4', '5', '6', '7', '8'] as const, String(t.count || 3) as any, k => k, v => { t.count = Number(v); })) : '',
        t.kind === 'ambush' ? field('One big boss', check(!!t.boss, v => { t.boss = v || undefined; if (v) t.count = 1; })) : '',
        outs.length || ins.length ? h('ul', { class: 'mm-links' }, ...outs.map(q => linkRow(q, true)), ...ins.map(q => linkRow(q, false))) : '',
        TRIGGER_KINDS.includes(t.kind) || t.kind === 'teleport' ? h('button', { class: 'btn small', onclick: () => { setTool({ k: 'link' }); linkFrom = t.id; say('Now click what it should open or set off.'); draw(); } }, '🔗 Link from this') : '',
        remove(),
      ];
    } else if (sel?.t === 'monster') {
      const q = m.monsters[sel.i]; if (!q) { sel = null; return renderSide(); }
      const name = h('input', { maxLength: 24, placeholder: 'Big Bertha', value: q.name || '' });
      name.addEventListener('change', () => edit(() => { q.name = name.value.trim() || undefined; }));
      body = [h('h4', {}, `${MONSTER_ICON[q.kind]} Monster`),
        field('Kind', select(MONSTERS, q.kind, k => `${MONSTER_ICON[k]} ${k}`, v => { q.kind = v; })),
        field('Boss (big and tough)', check(!!q.boss, v => { q.boss = v || undefined; })),
        q.boss ? field('Boss name', name) : '', remove()];
    } else if (sel?.t === 'prop') {
      const p = m.props[sel.i]; if (!p) { sel = null; return renderSide(); }
      body = [h('h4', {}, `${PROP_ICON[p.kind]} ${p.kind}`),
        field('Kind', select(PROPS, p.kind, k => `${PROP_ICON[k]} ${k}`, v => { p.kind = v; if (!LOOT_HOLDERS.includes(v)) delete p.loot; })),
        LOOT_HOLDERS.includes(p.kind) ? field('Inside', select(LOOT_KINDS, p.loot || 'random', k => LOOT_NAME[k], v => { p.loot = v === 'random' ? undefined : v; })) : '',
        remove()];
    } else if (sel?.t === 'start') {
      body = [h('h4', {}, '⭐ Heroes start here'), h('p', { class: 'muted' }, 'Everyone appears around this spot. Drag it to move it.')];
    } else if (sel?.t === 'exit' && m.exit) {
      body = [h('h4', {}, `${m.exit.kind === 'stairs' ? '🪜 Stairs' : '🚪 Door'}: the way on`),
        h('p', { class: 'muted' }, 'When a hero reaches it, the GM is told the room is done, and the breather (and the next room) comes next.'),
        field('Kind', select(['stairs', 'door'] as const, m.exit.kind, k => k === 'stairs' ? '🪜 Stairs down' : '🚪 Door in the wall', v => { m.exit!.kind = v; })),
        h('button', { class: 'tiny', onclick: () => edit(() => { m.exit = null; sel = null; }) }, '🗑 Remove the exit')];
    } else {
      const r = room();
      const title = h('input', { maxLength: 40, value: r.title });
      title.addEventListener('change', () => { r.title = title.value.trim() || `Room ${ri + 1}`; dirty = true; renderRooms(); renderTop(); });
      const W = h('input', { type: 'number', min: MAP_LIMITS.minW, max: MAP_LIMITS.maxW, value: m.w, class: 'mm-num' });
      const H = h('input', { type: 'number', min: MAP_LIMITS.minH, max: MAP_LIMITS.maxH, value: m.h, class: 'mm-num' });
      body = [h('h4', {}, `🗺️ Room ${ri + 1}`),
        field('Name', title),
        field('Map icon', select(CHUNK_KINDS, r.kind, k => `${CHUNK_INFO[k].icon} ${CHUNK_INFO[k].name}`, v => { r.kind = v; })),
        field('Night (darker)', check(r.night, v => { r.night = v; })),
        h('div', { class: 'mm-field' }, h('span', {}, 'Size'), W, ' × ', H,
          h('button', { class: 'tiny', onclick: () => { before(); resize(Number(W.value), Number(H.value)); changed(); fit(); draw(); } }, 'Resize')),
        h('p', { class: 'muted' }, `${m.monsters.length} monsters · ${m.props.length} props · ${m.things.length} things · ${m.links.length} links`)];
    }
    propsEl.replaceChildren(...(body.filter(Boolean) as Node[]));
    renderHelp();
  }

  function resize(w: number, hh: number) {
    const m = map();
    w = Math.max(MAP_LIMITS.minW, Math.min(MAP_LIMITS.maxW, Math.round(w) || m.w)); hh = Math.max(MAP_LIMITS.minH, Math.min(MAP_LIMITS.maxH, Math.round(hh) || m.h));
    let tiles = '';
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === hh - 1;
      const old = x < m.w - 1 && y < m.h - 1 ? m.tiles[y * m.w + x] : '.';
      tiles += edge ? '#' : (x === 0 || y === 0 ? '#' : old === '#' && (x === m.w - 1 || y === m.h - 1) ? '.' : old);
    }
    const inside = (p: { x: number; y: number }) => p.x > 0 && p.y > 0 && p.x < w - 1 && p.y < hh - 1;
    m.w = w; m.h = hh; m.tiles = tiles;
    m.props = m.props.filter(inside); m.monsters = m.monsters.filter(inside);
    const gone = m.things.filter(t => !inside(t)).map(t => t.id);
    m.things = m.things.filter(inside); m.links = m.links.filter(l => !gone.includes(l[0]) && !gone.includes(l[1]));
    if (!inside(m.start)) m.start = { x: 2, y: 2 };
    if (m.exit && !inside(m.exit)) m.exit = null;
  }

  /** Suggest, Complete, Check. */
  function renderHelp() {
    const m = map();
    helpEl.replaceChildren(
      h('h4', {}, '💡 Ideas'),
      h('div', { class: 'mm-grid' }, ...SUGGESTIONS.map(sg => h('button', { class: 'mm-tool', title: `Suggest: ${sg.label}`, onclick: () => {
        before(); const r = suggest(map(), sg.kind, dg.theme);
        if (r.ok) { changed(); sfx('pop', 0.6, 1.3); } else { const b = hist().back.pop(); if (b) room().map = JSON.parse(b); draw(); }   // nothing half-done is left behind
        say(r.msg, r.ok);
      } }, h('span', {}, sg.icon), h('small', {}, sg.label)))),
      h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => { before(); const did = completeRoom(map(), dg.theme); changed(); say(did.join(' ')); sfx('fanfare', 0.5, 1.4); } }, '✨ Complete room'),
        h('button', { class: 'btn ghost', onclick: () => { problems = checkRoom(map()); draw(); renderProblems(); } }, '✔ Check')),
      problemsEl,
    );
  }
  const problemsEl = h('div', { class: 'mm-problems' });
  function renderProblems() {
    if (!problems.length) { problemsEl.replaceChildren(h('p', { class: 'good' }, '✅ No problems found. Try ▶ Test play!')); return; }
    problemsEl.replaceChildren(...problems.map(p => h('button', { class: 'mm-problem ' + p.level, onclick: () => { if (p.at) { const t = pickAt(p.at.x, p.at.y); sel = t; renderSide(); renderProblems(); draw(); } } },
      p.level === 'error' ? '❌ ' : '⚠️ ', p.msg)));
  }

  // ---- left: the dungeon's rooms
  const roomsEl = h('div', { class: 'mm-rooms' });
  let genKind: ChunkKind = 'hall';
  function renderRooms() {
    const kindSel = h('select', { onchange: () => { genKind = kindSel.value as ChunkKind; } }, ...CHUNK_KINDS.map(k => h('option', { value: k }, `${CHUNK_INFO[k].icon} ${CHUNK_INFO[k].name}`))) as HTMLSelectElement;
    kindSel.value = genKind;
    const bw = h('input', { type: 'number', class: 'mm-num', value: 24, min: MAP_LIMITS.minW, max: MAP_LIMITS.maxW });
    const bh = h('input', { type: 'number', class: 'mm-num', value: 16, min: MAP_LIMITS.minH, max: MAP_LIMITS.maxH });
    const addRoom = (r: MapRoom) => { if (dg.rooms.length >= 20) { say('A dungeon can have up to 20 rooms.', false); return; } dg.rooms.splice(ri + 1, 0, r); ri = ri + 1; sel = null; problems = []; dirty = true; fit(); draw(); renderAll(); };
    roomsEl.replaceChildren(
      h('h4', {}, '🏰 Rooms'),
      h('ol', { class: 'mm-roomlist' }, ...dg.rooms.map((r, i) => h('li', { class: i === ri ? 'on' : '' },
        h('button', { class: 'mm-roombtn', onclick: () => { ri = i; sel = null; linkFrom = null; problems = []; fit(); draw(); renderAll(); } },
          h('span', {}, CHUNK_INFO[r.kind].icon), h('b', {}, r.title), h('small', {}, `${r.map.w}×${r.map.h}`)),
        i === ri ? h('span', { class: 'mm-roomacts' },
          h('button', { class: 'tiny', title: 'Move up', disabled: i === 0, onclick: () => { [dg.rooms[i - 1], dg.rooms[i]] = [dg.rooms[i], dg.rooms[i - 1]]; ri = i - 1; dirty = true; renderRooms(); } }, '↑'),
          h('button', { class: 'tiny', title: 'Move down', disabled: i === dg.rooms.length - 1, onclick: () => { [dg.rooms[i + 1], dg.rooms[i]] = [dg.rooms[i], dg.rooms[i + 1]]; ri = i + 1; dirty = true; renderRooms(); } }, '↓'),
          h('button', { class: 'tiny', title: 'Copy this room', onclick: () => addRoom({ ...JSON.parse(JSON.stringify(r)), id: newId(), title: r.title + ' (copy)' }) }, '⧉'),
          h('button', { class: 'tiny', title: 'Delete this room', disabled: dg.rooms.length === 1, onclick: () => {
            if (!confirm(`Delete "${r.title}"?`)) return;
            dg.rooms.splice(i, 1); ri = Math.max(0, i - 1); dirty = true; fit(); draw(); renderAll();
          } }, '🗑')) : ''))),
      h('div', { class: 'mm-new' },
        h('h4', {}, '＋ New room'),
        h('div', { class: 'mm-field' }, kindSel),
        h('button', { class: 'btn small', onclick: () => {
          const card = makeChunk(genKind, dg.theme, Math.min(1, dg.rooms.length / 6), Math.floor(Math.random() * 2 ** 31));
          const m = checkMap(roomToMap(buildRoom(card, 1)));
          addRoom({ id: newId(), title: card.title || CHUNK_INFO[genKind].name, kind: genKind, night: false, map: m });
          say('Generated! Now change anything you like: it\'s all yours.');
        } }, '🎲 Generate'),
        h('div', { class: 'mm-field' }, bw, ' × ', bh),
        h('button', { class: 'btn small ghost', onclick: () => addRoom({ id: newId(), title: `Room ${dg.rooms.length + 1}`, kind: 'hall', night: false, map: blankMap(Number(bw.value) || 24, Number(bh.value) || 16) }) }, '⬜ Blank room')),
    );
  }

  // ---- top: name, theme, library, save, upload, test play
  const topEl = h('div', { class: 'mm-top' });
  function renderTop() {
    const name = h('input', { class: 'mm-name', maxLength: 50, value: dg.name, title: 'Dungeon name' });
    name.addEventListener('change', () => { dg.name = name.value.trim() || 'My dungeon'; dirty = true; renderTop(); });
    const theme = h('select', { title: 'Look', onchange: () => { dg.theme = theme.value as Theme; dirty = true; draw(); } }, ...THEMES.map(t => h('option', { value: t }, ({ dungeon: '🏰 Dungeon', cave: '🪨 Caves', forest: '🌲 Forest', desert: '🏜️ Desert', mountain: '🏔️ Mountain', sky: '☁️ Sky islands' } as Record<string, string>)[t])));
    theme.value = dg.theme;
    topEl.replaceChildren(
      h('button', { class: 'tiny', onclick: () => { if (dirty && !confirm('Leave without saving?')) return; o.back(); } }, '← Back'),
      h('b', { class: 'mm-logo' }, '🗺️ Map Maker'),
      name, theme,
      h('button', { class: 'tiny', title: 'Undo (Ctrl+Z)', onclick: doUndo }, '↶'),
      h('button', { class: 'tiny', title: 'Redo (Ctrl+Y)', onclick: doRedo }, '↷'),
      h('span', { class: 'mm-spacer' }),
      h('button', { class: 'btn', title: 'Play this room right here', onclick: testPlay }, '▶ Test play'),
      h('button', { class: 'btn' + (dirty ? '' : ' ghost'), title: 'Save to this device (Ctrl+S)', onclick: save }, dirty ? '💾 Save' : '💾 Saved'),
      h('button', { class: 'btn ghost', onclick: openLibrary }, '📚 Library'),
      h('button', { class: 'btn ghost', title: 'Send this dungeon to the site', onclick: upload }, dg.uploaded ? '⬆ Upload again' : '⬆ Upload'),
    );
  }
  function save() {
    if (saveToLibrary(dg)) { dirty = false; renderTop(); say(`Saved "${dg.name}" on this device.`); sfx('coin', 0.6); }
    else say('Couldn\'t save: this device\'s storage is full. Delete an old dungeon from the Library.', false);
  }
  async function upload() {
    const errors = dg.rooms.flatMap((r, i) => checkRoom(r.map).filter(p => p.level === 'error').map(p => `Room ${i + 1}: ${p.msg}`));
    if (errors.length && !confirm(`There are problems:\n\n${errors.slice(0, 5).join('\n')}\n\nUpload anyway?`)) return;
    save();
    say('Uploading…');
    try {
      const id = await uploadDungeon(dg);
      dg.uploaded = { at: Date.now(), id: id || dg.uploaded?.id }; saveToLibrary(dg); dirty = false; renderTop();
      say(`⬆ Uploaded "${dg.name}" to the site!`); sfx('fanfare', 0.6);
    } catch (e: any) { say(e?.message || 'Upload failed.', false); }
  }

  // ---- the library
  function openLibrary() {
    const all = loadLibrary();
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const f = file.files?.[0]; if (!f) return;
      try { const d = checkDungeon(JSON.parse(await f.text())); d.id = newId(); saveToLibrary(d); box.remove(); load(d); say(`Opened "${d.name}" from the file.`); }
      catch (e: any) { alert(e?.message || 'That file didn\'t work.'); }
    } }) as HTMLInputElement;
    const box = h('div', { class: 'modal mm-lib' }, h('div', { class: 'modal-box' },
      h('b', { class: 'lv-big' }, '📚 My dungeons'),
      all.length ? h('div', { class: 'mm-libl' }, ...all.map(d => h('div', { class: 'mm-libitem' + (d.id === dg.id ? ' on' : '') },
        h('div', {}, h('b', {}, d.name), h('small', {}, ` ${d.rooms.length} room${d.rooms.length === 1 ? '' : 's'} · ${new Date(d.updated).toLocaleDateString()}${d.uploaded ? ' · ⬆ uploaded' : ''}`)),
        h('span', {},
          h('button', { class: 'btn small', onclick: () => { if (dirty && !confirm('Open another dungeon without saving this one?')) return; box.remove(); load(d); } }, 'Open'),
          h('button', { class: 'tiny', title: 'Save as a file (a backup, or to send)', onclick: () => download(d) }, '⤓ File'),
          h('button', { class: 'tiny', title: 'Delete', onclick: () => { if (confirm(`Delete "${d.name}" from this device?`)) { deleteFromLibrary(d.id); box.remove(); openLibrary(); } } }, '🗑'))))) : h('p', { class: 'muted' }, 'Nothing saved yet.'),
      h('div', { class: 'step-btns center' },
        h('button', { class: 'btn', onclick: () => { if (dirty && !confirm('Start a new dungeon without saving this one?')) return; box.remove(); load(newDungeon()); say('A fresh dungeon. Paint some walls, or Generate a room!'); } }, '＋ New dungeon'),
        h('button', { class: 'btn ghost', onclick: () => file.click() }, '📂 Open a file'), file,
        h('button', { class: 'btn ghost', onclick: () => { box.remove(); openSite(); } }, '🌐 From the site'),
        h('button', { class: 'tiny', onclick: () => box.remove() }, 'Close'))));
    box.addEventListener('pointerdown', e => { if (e.target === box) box.remove(); });
    document.body.append(box);
  }
  /** Dungeons uploaded to the site by anyone (Joseph's house, cousins...): copy one into this device's library. */
  async function openSite() {
    const listEl = h('div', { class: 'mm-libl' }, h('p', { class: 'muted' }, 'Looking…'));
    const box = h('div', { class: 'modal mm-lib' }, h('div', { class: 'modal-box' }, h('b', { class: 'lv-big' }, '🌐 Dungeons on the site'), listEl,
      h('button', { class: 'tiny', onclick: () => box.remove() }, 'Close')));
    box.addEventListener('pointerdown', e => { if (e.target === box) box.remove(); });
    document.body.append(box);
    try {
      const list = await siteMaps();
      listEl.replaceChildren(...(list.length ? list.map(x => h('div', { class: 'mm-libitem' },
        h('div', {}, h('b', {}, x.name), h('small', {}, ` ${x.by ? 'by ' + x.by + ' · ' : ''}${x.rooms} room${x.rooms === 1 ? '' : 's'} · ${new Date(x.at).toLocaleDateString()}`)),
        h('button', { class: 'btn small', onclick: async () => {
          try { const d = await fetchSiteMap(x.id); saveToLibrary(d); box.remove(); if (!dirty || confirm('Open it now (without saving this one)?')) load(d); say(`Copied "${d.name}" into your library.`); }
          catch (e: any) { alert(e?.message || 'That didn\'t work.'); }
        } }, '⤓ Copy to my library'))) : [h('p', { class: 'muted' }, 'Nobody has uploaded a dungeon yet. Be the first!')]));
    } catch (e: any) { listEl.replaceChildren(h('p', { class: 'muted' }, e?.message || 'Couldn\'t reach the site.')); }
  }
  function download(d: MapDungeon) {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' })), download: (d.name.replace(/[^\w\- ]+/g, '').trim() || 'dungeon') + '.json' });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function load(d: MapDungeon) { dg = d; ri = 0; sel = null; linkFrom = null; problems = []; dirty = false; undo.clear(); fit(); draw(); renderAll(); }

  // ---- test play: the room, for real, right here
  let testing: { stop: () => void } | null = null;
  function testPlay() {
    const errs = checkRoom(map()).filter(p => p.level === 'error' && /start|reach the exit/.test(p.msg));
    if (errs.length) { problems = errs; draw(); renderProblems(); say(errs[0].msg, false); return; }
    const r = room();
    const card = checkRoomCard({ title: r.title, theme: dg.theme, night: r.night, map: map() });
    const rm = buildRoom(card, 1);
    const me: PartyMember = o.hero
      ? { ...o.hero, peer: 0, online: true, gold: 0, prog: o.hero.prog || newProgress(o.hero.cls) } as PartyMember
      : { id: 'tester00001', name: 'Tester', cls: 'warrior', color: 'blue', kind: 'human', peer: 0, online: true, gold: 0, prog: newProgress('warrior') };
    const world = new World(rm, 1);
    world.addHero(me.id, me.cls, 0, undefined, me.prog.pet === 'hawk', [], me.kind || 'human');
    let haveKey = false;
    const view = new RoomView(rm, { party: () => [me], myHeroId: me.id, onInput: inp => world.inputs.set(me.id, inp) });
    const msg = h('div', { class: 'mm-testmsg' }, 'Test play: arrows or WASD to move, Space to attack. Esc to stop.');
    const layer = h('div', { class: 'mm-test' }, view.el, msg, h('button', { class: 'btn mm-stop', onclick: () => stop() }, '■ Stop test'));
    document.body.append(layer);
    const timer = setInterval(() => {
      const ev: SimEvent[] = world.step();
      for (const e of ev) {
        view.event(e);
        if (e.k === 'loot' && e.id === me.id && /key/.test(e.item)) { haveKey = true; msg.textContent = '🔑 You found the key!'; }
        if (e.k === 'locked' && e.id === me.id) {
          if (haveKey && e.g != null) { world.openThing(e.g); haveKey = false; msg.textContent = '🔑 The key opens the gate!'; }
          else msg.textContent = '🔒 Locked! You need a key (hide one in a pot or chest with "Inside: The key").';
        }
        if (e.k === 'exit') msg.textContent = '🎉 You reached the exit! The room works. (Esc to go back to editing.)';
      }
      view.pushState(snapshot(world));
    }, 50);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') stop(); };
    addEventListener('keydown', esc);
    function stop() { clearInterval(timer); view.dispose(); layer.remove(); removeEventListener('keydown', esc); testing = null; cv.focus(); }
    testing = { stop };
  }

  // ---- put it together
  const el = h('div', { class: 'mm' }, topEl, h('div', { class: 'mm-body' }, roomsEl, h('div', { class: 'mm-center' }, wrap, status), side));
  function renderAll() { renderTop(); renderRooms(); renderTools(); renderSide(); renderProblems(); }
  renderAll();
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);
  requestAnimationFrame(() => { fit(); draw(); });
  const unload = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', unload);
  return {
    el,
    dispose() { testing?.stop(); ro.disconnect(); removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('beforeunload', unload); },
  };
}
