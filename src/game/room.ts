// Builds a playable room from a card and a seed. Deterministic: every device builds the exact same room
// from the same card and seed, so only the card and seed travel over the network.

import type { RoomCard, PropKind, MonsterKind, Side } from './cards';

export const enum T { Floor = 0, Wall = 1, Door = 2 }

export interface Prop { kind: PropKind; x: number; y: number; solid: boolean; }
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

const SOLID_PROPS: Record<PropKind, boolean> = { chest: true, campfire: true, barrel: true, crate: true, pot: true, mushroom: false, bush: true, torch: false };

export function buildRoom(card: RoomCard, seed: number): Room {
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

  const props: Prop[] = [];
  // A few pillars or rocks for interest, never cutting the room in two.
  {
    const cells = free();
    const n = Math.floor((w * h) / 40);
    for (let k = 0; k < n; k++) {
      const i = pick(cells, (x, y) => x > 1 && y > 1 && x < w - 2 && y < h - 2);
      if (i < 0) break;
      set(i % w, (i / w) | 0, T.Wall);
      if (!connected()) set(i % w, (i / w) | 0, T.Floor);
    }
  }
  // Objects: campfires in the middle, chests and barrels by walls, torches on walls, the rest anywhere.
  // Then clutter: extra smashables so there's always something to whack.
  const clutterN = card.clutter === 'none' ? 0 : Math.round((w - 2) * (h - 2) / (card.clutter === 'lots' ? 7 : 13));
  const clutter: { kind: PropKind; count: number }[] = [];
  for (let k = 0; k < clutterN; k++) clutter.push({ kind: (['crate', 'pot', 'barrel', 'pot'] as PropKind[])[Math.floor(r() * 4)], count: 1 });
  for (const o of [...card.objects, ...clutter]) for (let k = 0; k < o.count; k++) {
    const cells = free().filter(i => !props.some(p => Math.floor(p.y) * w + Math.floor(p.x) === i));
    let i = -1;
    if (o.kind === 'campfire') {
      const cx = w >> 1, cy = h >> 1;
      i = cells.sort((a, b) => Math.hypot(a % w - cx, ((a / w) | 0) - cy) - Math.hypot(b % w - cx, ((b / w) | 0) - cy))[0] ?? -1;
    } else if (o.kind === 'chest' || o.kind === 'barrel' || o.kind === 'crate' || o.kind === 'torch') {
      i = pick(cells, (x, y) => at(x - 1, y) === T.Wall || at(x + 1, y) === T.Wall || at(x, y - 1) === T.Wall);
    } else i = pick(cells);
    if (i < 0) continue;
    const p: Prop = { kind: o.kind, x: i % w + 0.5, y: ((i / w) | 0) + 0.5, solid: SOLID_PROPS[o.kind] };
    props.push(p);
    if (p.solid && !connected()) props.pop();
    else reserve(i % w, (i / w) | 0, 0);
  }

  // Monsters: away from the heroes' door, bosses furthest away.
  const monsters: MonsterSpawn[] = [];
  const dist = (i: number) => Math.hypot(i % w - ex, ((i / w) | 0) - ey);
  const order = [...card.creatures].sort((a, b) => Number(b.boss) - Number(a.boss));
  for (const m of order) for (let k = 0; k < m.count; k++) {
    const cells = free().filter(i => !props.some(p => p.solid && Math.floor(p.y) * w + Math.floor(p.x) === i)
      && !monsters.some(s => Math.floor(s.y) * w + Math.floor(s.x) === i));
    if (!cells.length) break;
    cells.sort((a, b) => dist(b) - dist(a));
    const pool = cells.slice(0, Math.max(1, Math.ceil(cells.length * (m.boss ? 0.15 : 0.6))));
    const i = pool[Math.floor(r() * pool.length)];
    monsters.push({ kind: m.kind, boss: m.boss, name: m.name, x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
  }

  return { card, w, h, tiles, props, monsters, spawns, deco };
}

/** Is this point inside a solid tile or solid prop? */
export function solidAt(room: Room, x: number, y: number): boolean {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= room.w || ty >= room.h) return true;
  if (room.tiles[ty * room.w + tx] === T.Wall) return true;
  if (room.tiles[ty * room.w + tx] === T.Door) return true;   // doors are closed for now
  for (let i = 0; i < room.props.length; i++) {
    const p = room.props[i];
    if (p.solid && Math.floor(p.x) === tx && Math.floor(p.y) === ty && !room.gone?.has(i)) return true;
  }
  return false;
}
