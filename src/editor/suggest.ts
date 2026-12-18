// The Map Maker's helpers: "Suggest" buttons that add one good thing to a room (a trap, a secret room, a gate
// puzzle, an ambush...), "Complete room" that fills in whatever's missing, and "Check" that finds problems
// (a gate nothing opens, an exit nobody can reach) in words a kid can act on.
//
// All of these work on the map itself and only add things (nothing is ever deleted), so Undo covers them.

import type { RoomMap, Thing, ThingKind } from '../game/mapdef';
import type { MonsterKind, PropKind, Theme } from '../game/cards';
import { rng } from '../game/room';

type P = { x: number; y: number };
const FOES: Record<Theme, MonsterKind[]> = {
  dungeon: ['kobold', 'skeleton', 'rat', 'slime', 'bat'],
  cave: ['bat', 'slime', 'kobold', 'goblin', 'rat'],
  forest: ['goblin', 'rat', 'bat', 'kobold', 'slime'],
  desert: ['goblin', 'skeleton', 'rat', 'bat', 'kobold'],
  mountain: ['goblin', 'bat', 'kobold', 'skeleton', 'slime'],
  sky: ['bat', 'goblin', 'slime', 'kobold', 'bat'],
};
const INTROS = [
  'You step inside. It smells like old socks and adventure.', 'Shhh... did something just move?', 'Torches flicker. Somebody lit these recently...',
  'Your footsteps echo. Echo. Echo.', 'Scratch marks on the walls. Big ones.', 'A cold wind blows out of the dark.',
];
const LATE = ['You hear snoring up ahead. Very loud snoring.', 'Almost there! Keep your eyes open.', 'Something shiny glints in the dark.', 'The air gets warmer. And smellier.'];
const SIGNS = ['Beware of the goblins! (Signed, a goblin)', 'Treasure this way →', 'No running in the dungeon.', 'Lost: one sock. Reward!', 'Turn back! ...or don\'t, it\'s up to you.'];
const NPCS = ['Psst! I heard the walls here are hollow. Try leaning on them!', 'Hello, heroes! Watch out for clicky floor tiles.', 'I\'m just a friendly ghost. Boo! Ha, got you.', 'Plates open gates. Everyone has to stand on them together!'];
const AMBUSH_LINES = ['Something moves in the shadows...', 'Uh-oh. Was that a growl?', 'You hear lots of little footsteps...'];

/** Everything the helpers need to know about a map, worked out once. */
class Grid {
  constructor(public m: RoomMap) {}
  get w() { return this.m.w; } get h() { return this.m.h; }
  ch(x: number, y: number) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? '#' : this.m.tiles[y * this.w + x]; }
  set(x: number, y: number, c: string) { const i = y * this.w + x; this.m.tiles = this.m.tiles.slice(0, i) + c + this.m.tiles.slice(i + 1); }
  thing(x: number, y: number) { return this.m.things.find(t => t.x === x && t.y === y); }
  /** Can heroes walk here (counting gates and secret walls as openable)? */
  walk(x: number, y: number) {
    const t = this.thing(x, y);
    if (t && (t.kind === 'gate' || t.kind === 'secret')) return true;
    if (t && (t.kind === 'sign' || t.kind === 'npc')) return false;
    const c = this.ch(x, y);
    if (c !== '.' && c !== '=') return false;
    return !this.m.props.some(p => p.x === x && p.y === y && p.kind !== 'mushroom' && p.kind !== 'torch');
  }
  /** Nothing on this floor tile yet. */
  empty(x: number, y: number) {
    const m = this.m;
    return this.ch(x, y) === '.' && !this.thing(x, y) && !m.props.some(p => p.x === x && p.y === y) && !m.monsters.some(q => q.x === x && q.y === y)
      && !(m.start.x === x && m.start.y === y) && !(m.exit && m.exit.x === x && m.exit.y === y);
  }
  bfs(from: P, ok = (x: number, y: number) => this.walk(x, y)) {
    const d = new Int32Array(this.w * this.h).fill(-1), prev = new Int32Array(this.w * this.h).fill(-1);
    const s = from.y * this.w + from.x; d[s] = 0; const q = [s];
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi], x = i % this.w, y = (i / this.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * this.w + nx;
        if (nx < 1 || ny < 1 || nx >= this.w - 1 || ny >= this.h - 1 || d[j] >= 0 || !ok(nx, ny)) continue;
        d[j] = d[i] + 1; prev[j] = i; q.push(j);
      }
    }
    return { d, prev };
  }
  /** The way from the start to the exit (tile by tile), or [] if there isn't one. */
  path(): P[] {
    const m = this.m; if (!m.exit) return [];
    const { d, prev } = this.bfs(m.start);
    let i = m.exit.y * this.w + m.exit.x; if (d[i] < 0) return [];
    const out: P[] = [];
    while (i >= 0) { out.unshift({ x: i % this.w, y: (i / this.w) | 0 }); i = prev[i]; }
    return out;
  }
  floorTiles(pred: (x: number, y: number) => boolean = (x, y) => this.empty(x, y)) {
    const out: P[] = [];
    for (let y = 1; y < this.h - 1; y++) for (let x = 1; x < this.w - 1; x++) if (pred(x, y)) out.push({ x, y });
    return out;
  }
  nextId() { return this.m.things.reduce((a, t) => Math.max(a, t.id), 0) + 1; }
  add(kind: ThingKind, p: P, extra: Partial<Thing> = {}): Thing { const t = { id: this.nextId(), kind, x: p.x, y: p.y, ...extra }; this.m.things.push(t); return t; }
  link(a: Thing, b: Thing) { this.m.links.push([a.id, b.id]); }
  nearWall(x: number, y: number) { return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.ch(x + dx, y + dy) === '#'); }
}

export interface Result { ok: boolean; msg: string; }
export type SuggestKind = 'monsters' | 'treasure' | 'trap' | 'secret' | 'puzzle' | 'ambush' | 'story' | 'teleport' | 'sign' | 'decor' | 'river';
export const SUGGESTIONS: { kind: SuggestKind; icon: string; label: string }[] = [
  { kind: 'monsters', icon: '👹', label: 'Monsters' }, { kind: 'treasure', icon: '💰', label: 'Treasure' }, { kind: 'trap', icon: '⚠️', label: 'A trap' },
  { kind: 'secret', icon: '🧱', label: 'Secret room' }, { kind: 'puzzle', icon: '🚪', label: 'Gate puzzle' }, { kind: 'ambush', icon: '😱', label: 'Ambush' },
  { kind: 'story', icon: '📜', label: 'Story spots' }, { kind: 'teleport', icon: '🌀', label: 'Teleporters' }, { kind: 'sign', icon: '🪧', label: 'Sign or friend' },
  { kind: 'decor', icon: '🕯️', label: 'Torches and stuff' }, { kind: 'river', icon: '🌊', label: 'A river' },
];

/** Adds one suggested thing to the map (changes it in place). */
export function suggest(m: RoomMap, kind: SuggestKind, theme: Theme, seed = Date.now(), tries = 0): Result {
  if (tries > 8) return { ok: false, msg: 'Couldn\'t find a good spot. Try making more space.' };
  const g = new Grid(m), r = rng(seed >>> 0);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const path = g.path();
  const along = (f: number) => path[Math.min(path.length - 1, Math.max(0, Math.round(f * (path.length - 1))))];
  const nearestEmpty = (p: P, maxR = 4, avoid?: Set<string>) => {
    for (let rad = 0; rad <= maxR; rad++) {
      const ring = g.floorTiles((x, y) => Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) === rad && g.empty(x, y) && !avoid?.has(x + ',' + y));
      if (ring.length) return pick(ring);
    }
    return null;
  };
  const onPath = new Set(path.map(p => p.x + ',' + p.y));
  const fromStart = g.bfs(m.start).d;

  switch (kind) {
    case 'monsters': {
      if (!path.length && !m.exit) return { ok: false, msg: 'Put an exit in first, so I know where the heroes are going.' };
      const foes = FOES[theme]; let n = 0;
      for (const f of path.length ? [0.3, 0.55, 0.8] : [0.5]) {
        const c = path.length ? along(f) : m.exit!;
        const kindM = pick(foes), count = 2 + Math.floor(r() * 3);
        for (let k = 0; k < count; k++) { const p = nearestEmpty(c, 4, onPath); if (p) { m.monsters.push({ kind: kindM, x: p.x, y: p.y }); n++; } }
      }
      return n ? { ok: true, msg: `Added ${n} monsters along the way.` } : { ok: false, msg: 'No space for monsters. Make the room bigger?' };
    }
    case 'treasure': {
      // a dead end, as far as possible from the way through
      const ends = g.floorTiles((x, y) => g.empty(x, y) && fromStart[y * m.w + x] > 0 && [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => g.walk(x + dx, y + dy)).length === 1);
      const spots = (ends.length ? ends : g.floorTiles((x, y) => g.empty(x, y) && fromStart[y * m.w + x] > 0 && g.nearWall(x, y)))
        .sort((a, b) => fromStart[b.y * m.w + b.x] - fromStart[a.y * m.w + a.x]);
      const p = spots[Math.floor(r() * Math.min(4, spots.length))];
      if (!p) return { ok: false, msg: 'No space left for a chest.' };
      m.props.push({ kind: 'chest', x: p.x, y: p.y, loot: r() < 0.6 ? 'gear' : 'coins' });
      return { ok: true, msg: 'Added a treasure chest in a quiet corner.' };
    }
    case 'trap': {
      if (path.length < 8) return { ok: false, msg: 'Traps go on the way through: put in an exit, and give it some room.' };
      if (r() < 0.5) {
        const p = along(0.35 + r() * 0.4);
        if (!g.empty(p.x, p.y)) return suggest(m, 'trap', theme, seed + 1, tries + 1);
        g.add('trap', p, { trap: 'random' });
        return { ok: true, msg: 'Added a hidden trap on the way through. Click... uh-oh!' };
      }
      // a plate in the path that sets off two traps beside it
      const i = Math.round((0.3 + r() * 0.4) * (path.length - 1)), p = path[i];
      if (!g.empty(p.x, p.y)) return suggest(m, 'trap', theme, seed + 7, tries + 1);
      const plate = g.add('plate', p);
      const kindT = pick(['spikes', 'ice', 'lightning', 'slime'] as const);
      let n = 0;
      for (const q of [path[i + 1], path[i + 2]].filter(Boolean)) if (g.empty(q.x, q.y)) { g.link(plate, g.add('trap', q, { trap: kindT, hidden: false })); n++; }
      return { ok: true, msg: `Added a plate that sets off ${n || 'a'} ${kindT} trap${n === 1 ? '' : 's'} just ahead.` };
    }
    case 'secret': {
      // a wall next to floor, with solid rock behind it big enough to carve a small room
      const cands: { door: P; room: { x: number; y: number; w: number; h: number } }[] = [];
      const solidRect = (x0: number, y0: number, w: number, h: number) => {
        if (x0 < 2 || y0 < 2 || x0 + w > m.w - 2 || y0 + h > m.h - 2) return false;
        for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) if (g.ch(x, y) !== '#' || g.thing(x, y)) return false;
        return true;
      };
      for (const f of g.floorTiles((x, y) => fromStart[y * m.w + x] >= 0 && g.ch(x, y) === '.')) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const wx = f.x + dx, wy = f.y + dy;
          if (g.ch(wx, wy) !== '#' || g.thing(wx, wy)) continue;
          for (const [rw, rh] of [[4, 3], [3, 3], [3, 2], [2, 2]]) {
            const x0 = dx > 0 ? wx + 1 : dx < 0 ? wx - rw : wx - (rw >> 1), y0 = dy > 0 ? wy + 1 : dy < 0 ? wy - rh : wy - (rh >> 1);
            if (solidRect(x0, y0, rw, rh)) { cands.push({ door: { x: wx, y: wy }, room: { x: x0, y: y0, w: rw, h: rh } }); break; }
          }
        }
      }
      if (!cands.length) return { ok: false, msg: 'No solid wall thick enough to hide a room in. Paint some wall (at least 5×4) beside the floor, or make the map bigger.' };
      const c = cands.sort((a, b) => b.room.w * b.room.h - a.room.w * a.room.h)[Math.floor(r() * Math.min(3, cands.length))];
      for (let y = c.room.y; y < c.room.y + c.room.h; y++) for (let x = c.room.x; x < c.room.x + c.room.w; x++) g.set(x, y, '.');
      g.add('secret', c.door);
      m.props.push({ kind: 'chest', x: c.room.x + (c.room.w >> 1), y: c.room.y + (c.room.h >> 1), loot: 'gear' });
      if (c.room.w * c.room.h >= 9) m.props.push({ kind: 'torch', x: c.room.x, y: c.room.y });
      return { ok: true, msg: 'Added a secret room behind a wall, with treasure! Heroes find it by leaning on the wall.' };
    }
    case 'puzzle': {
      if (path.length < 10) return { ok: false, msg: 'A gate puzzle needs an exit and a longer way through.' };
      // a chokepoint near the end: one tile that, blocked, cuts the way through
      const start = Math.floor(path.length * 0.45);
      let choke: P | null = null;
      for (let i = path.length - 3; i >= start && !choke; i--) {
        const p = path[i]; if (!g.empty(p.x, p.y)) continue;
        const d = g.bfs(m.start, (x, y) => !(x === p.x && y === p.y) && g.walk(x, y)).d;
        if (d[m.exit!.y * m.w + m.exit!.x] < 0) choke = p;
      }
      if (!choke) return { ok: false, msg: 'There\'s no narrow spot to put a gate (heroes could walk round it). Paint a wall across the room with a one-tile gap, then try again.' };
      const gate = g.add('gate', choke);
      const before = g.bfs(m.start, (x, y) => !(x === choke!.x && y === choke!.y) && g.walk(x, y)).d;
      const spots = g.floorTiles((x, y) => g.empty(x, y) && before[y * m.w + x] > 3 && !onPath.has(x + ',' + y));
      if (r() < 0.6 && spots.length >= 2) {
        const a = pick(spots), b = spots.filter(s => Math.hypot(s.x - a.x, s.y - a.y) > 4).sort(() => r() - 0.5)[0] || pick(spots);
        g.link(g.add('plate', a), gate); if (b !== a) g.link(g.add('plate', b), gate);
        return { ok: true, msg: 'Added a gate. Two plates open it, but only if someone stands on each one at the same time. Teamwork!' };
      }
      const lp = spots.length ? pick(spots) : nearestEmpty(m.start, 6);
      if (!lp) return { ok: false, msg: 'No space for a lever.' };
      g.link(g.add('lever', lp), gate);
      return { ok: true, msg: 'Added a gate and a lever somewhere in the room that opens it. Whack the lever!' };
    }
    case 'ambush': {
      if (path.length < 10) return { ok: false, msg: 'An ambush needs an exit and a longer way through.' };
      const i = Math.round((0.35 + r() * 0.3) * (path.length - 1));
      const wire = path[i]; if (!g.empty(wire.x, wire.y)) return suggest(m, 'ambush', theme, seed + 3, tries + 1);
      const trip = g.add('story', wire, { text: pick(AMBUSH_LINES) });
      const spot = nearestEmpty(path[Math.min(path.length - 2, i + 5)], 3);
      if (!spot) return { ok: false, msg: 'No space for an ambush.' };
      const boss = r() < 0.2;
      g.link(trip, g.add('ambush', spot, { monster: pick(FOES[theme]), count: boss ? 1 : 3 + Math.floor(r() * 2), ...(boss ? { boss: true } : {}) }));
      return { ok: true, msg: `Added an ambush: step on the spot and ${boss ? 'a BOSS' : 'monsters'} jump out!` };
    }
    case 'story': {
      let n = 0;
      const a = nearestEmpty(path[2] || m.start, 3);
      if (a) { g.add('story', a, { text: pick(INTROS) }); n++; }
      if (path.length > 12) { const b = path[Math.floor(path.length * 0.8)]; if (g.empty(b.x, b.y)) { g.add('story', b, { text: pick(LATE) }); n++; } }
      return n ? { ok: true, msg: `Added ${n} story spot${n > 1 ? 's' : ''}. Their words are read aloud when someone steps there. Click one to change what it says.` } : { ok: false, msg: 'No space for a story spot.' };
    }
    case 'teleport': {
      const near = nearestEmpty(m.start, 5, onPath);
      const far = g.floorTiles((x, y) => g.empty(x, y) && fromStart[y * m.w + x] > 0 && !onPath.has(x + ',' + y))
        .sort((a, b) => fromStart[b.y * m.w + b.x] - fromStart[a.y * m.w + a.x])[0];
      if (!near || !far || Math.hypot(near.x - far.x, near.y - far.y) < 6) return { ok: false, msg: 'Not enough room for two teleporters far apart.' };
      const a = g.add('teleport', near), b = g.add('teleport', far); g.link(a, b);
      return { ok: true, msg: 'Added two linked teleporters: step on one, pop out of the other!' };
    }
    case 'sign': {
      const p = nearestEmpty(path[3] || m.start, 5, onPath); if (!p) return { ok: false, msg: 'No space for a sign.' };
      if (r() < 0.5) g.add('sign', p, { text: pick(SIGNS) }); else g.add('npc', p, { text: pick(NPCS) });
      return { ok: true, msg: 'Added someone (or something) to talk to. Click it to change what it says.' };
    }
    case 'river': {
      // a winding band of water across the room, at right angles to the way through, with a bridge where the path crosses
      if (!path.length) return { ok: false, msg: 'Put in an exit first, so the river can cross the way through (with a bridge).' };
      const across = Math.abs(m.exit!.x - m.start.x) >= Math.abs(m.exit!.y - m.start.y);   // walking mostly left-right: the river runs top-bottom
      const len = across ? m.w : m.h, c0 = Math.round(len * (0.35 + r() * 0.3)), ph = r() * 6.28, wide = r() < 0.5 ? 3 : 2;
      let n = 0;
      const pathSet = new Set(path.map(p => p.x + ',' + p.y));
      for (let t = 1; t < (across ? m.h : m.w) - 1; t++) {
        const c = Math.round(c0 + Math.sin(t * 0.33 + ph) * 2 + Math.sin(t * 0.11 + ph * 2) * 1.2);
        for (let k = 0; k < wide; k++) {
          const x = across ? c + k : t, y = across ? t : c + k;
          if (x < 1 || y < 1 || x > m.w - 2 || y > m.h - 2 || g.ch(x, y) !== '.' || !g.empty(x, y)) continue;
          g.set(x, y, pathSet.has(x + ',' + y) ? '=' : '~'); n++;
        }
      }
      // make the bridge at least two wide, and check the way through still works
      for (const p of path) if (g.ch(p.x, p.y) === '=') for (const [dx, dy] of across ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]) if (g.ch(p.x + dx, p.y + dy) === '~') { g.set(p.x + dx, p.y + dy, '='); break; }
      if (!n) return { ok: false, msg: 'No open floor for a river to run through.' };
      if (!g.path().length) return { ok: false, msg: 'The river blocked the way through. Undo and paint a bridge.' };
      return { ok: true, msg: 'Added a river with a bridge where the way crosses it. Paint 🌉 Bridge for more crossings.' };
    }
    case 'decor': {
      const walls = g.floorTiles((x, y) => g.empty(x, y) && g.nearWall(x, y) && !onPath.has(x + ',' + y));
      let n = 0;
      const want = Math.max(4, Math.round(walls.length / 14));
      const kinds: PropKind[] = theme === 'forest' ? ['bush', 'mushroom', 'rubble', 'barrel'] : theme === 'cave' ? ['rubble', 'mushroom', 'pot', 'barrel']
        : theme === 'desert' ? ['pot', 'rubble', 'crate', 'pot'] : theme === 'mountain' ? ['rubble', 'bush', 'barrel', 'crate'] : ['barrel', 'crate', 'pot', 'rubble'];
      for (let k = 0; k < want && walls.length; k++) {
        const p = walls.splice(Math.floor(r() * walls.length), 1)[0];
        m.props.push({ kind: k % 3 === 0 && theme !== 'forest' ? 'torch' : pick(kinds), x: p.x, y: p.y }); n++;
      }
      return n ? { ok: true, msg: `Added ${n} torches, barrels and bits.` } : { ok: false, msg: 'No spare space by the walls.' };
    }
  }
}

/** "Complete room": adds whatever a good room is missing. Returns what it did. */
export function completeRoom(m: RoomMap, theme: Theme, seed = Date.now()): string[] {
  const did: string[] = [];
  const g = new Grid(m);
  if (!m.exit) {
    const far = g.floorTiles().map(p => ({ p, d: g.bfs(m.start).d[p.y * m.w + p.x] })).filter(x => x.d > 0).sort((a, b) => b.d - a.d)[0];
    if (far) { m.exit = { ...far.p, kind: 'stairs' }; did.push('Put the exit (stairs) at the far end.'); }
  }
  const area = m.w * m.h;
  const has = (k: ThingKind) => m.things.some(t => t.kind === k);
  const run = (k: SuggestKind, cond: boolean) => { if (!cond) return; const r = suggest(m, k, theme, seed + did.length * 101); if (r.ok) did.push(r.msg); };
  run('monsters', m.monsters.length < 3 && !has('ambush'));
  run('treasure', !m.props.some(p => p.kind === 'chest'));
  run('decor', m.props.length < area / 60);
  run('story', !has('story'));
  run('trap', !has('trap'));
  run('secret', !has('secret') && area > 250);
  run('puzzle', !has('gate') && area > 300);
  run('ambush', !has('ambush') && area > 400);
  run('sign', !has('sign') && !has('npc') && area > 350);
  if (!did.length) did.push('This room already has everything! Try a Suggest button for more.');
  return did;
}

// ------------------------------------------------------------------ Check

export interface Problem { level: 'error' | 'warn'; msg: string; at?: P; }

/** Finds anything that would make the room unplayable or confusing. */
export function checkRoom(m: RoomMap): Problem[] {
  const g = new Grid(m), out: Problem[] = [];
  const name = (t: Thing) => ({ plate: 'Plate', lever: 'Lever', gate: 'Gate', secret: 'Secret wall', trap: 'Trap', teleport: 'Teleporter', story: 'Story spot', sign: 'Sign', npc: 'Friend', ambush: 'Ambush', block: 'Block' })[t.kind];
  if (!g.walk(m.start.x, m.start.y)) out.push({ level: 'error', msg: 'The heroes\' start is inside a wall or on something. Move the start ★.', at: m.start });
  if (!m.exit) out.push({ level: 'warn', msg: 'No exit yet: the GM won\'t know when the heroes are done. Add stairs or a door.' });
  else if (!g.path().length) out.push({ level: 'error', msg: 'Nobody can reach the exit from the start! Open up a way through.', at: m.exit });
  const outs = (id: number) => m.links.filter(l => l[0] === id).length, ins = (id: number) => m.links.filter(l => l[1] === id).length;
  const reach = g.bfs(m.start).d;
  for (const t of m.things) {
    const at = { x: t.x, y: t.y };
    if (t.kind === 'gate' && !t.locked && !ins(t.id)) out.push({ level: 'error', msg: 'This gate never opens. Link a plate or lever to it, or make it a locked gate (needs a key).', at });
    if (t.kind === 'gate' && t.locked && !m.props.some(p => p.loot === 'key')) out.push({ level: 'warn', msg: 'Locked gate, but no key hidden in this room (fine if the heroes bring one).', at });
    if ((t.kind === 'plate' || t.kind === 'lever') && !outs(t.id)) out.push({ level: 'warn', msg: `${name(t)} isn't linked to anything, so it does nothing. Use the 🔗 Link tool.`, at });
    if (t.kind === 'ambush' && !ins(t.id)) out.push({ level: 'error', msg: 'Nothing sets off this ambush. Link a story spot, plate or lever to it.', at });
    if (t.kind === 'story' && !t.text && !outs(t.id)) out.push({ level: 'warn', msg: 'This story spot has no words and no links, so it does nothing.', at });
    if ((t.kind === 'sign' || t.kind === 'npc') && !t.text) out.push({ level: 'warn', msg: `${name(t)} has nothing to say. Click it and type something.`, at });
    if (t.kind === 'secret') {
      const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => g.ch(t.x + dx, t.y + dy) === '.').length;
      if (sides < 2) out.push({ level: 'warn', msg: 'This secret wall doesn\'t lead anywhere: it needs floor on both sides.', at });
    }
    if (['plate', 'lever', 'story', 'trap', 'teleport'].includes(t.kind) && reach[t.y * m.w + t.x] < 0 && t.kind !== 'lever') out.push({ level: 'warn', msg: `${name(t)} is somewhere nobody can get to.`, at });
  }
  const teles = m.things.filter(t => t.kind === 'teleport');
  if (teles.length % 2 === 1 && !m.links.some(l => teles.some(t => t.id === l[0]))) out.push({ level: 'warn', msg: 'There\'s a teleporter with no partner. Add another, or link it to one.', at: teles[teles.length - 1] });
  for (const q of m.monsters) if (g.ch(q.x, q.y) !== '.' && g.ch(q.x, q.y) !== '=') out.push({ level: 'error', msg: 'A monster is stuck inside a wall.', at: q });
  return out;
}
