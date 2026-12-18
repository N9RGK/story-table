// Dungeon chunks: big, irregular stretches of dungeon built from a card and a seed, like rooms are.
// A chunk runs from the way in (east) to a break at the far end (west): a door or stairs where the party
// waits while the GM decides what comes next. Mostly one path, with an odd nook off to the side.
// Deterministic: every device builds the exact same chunk from the same card and seed.

import type { RoomCard, PropKind } from './cards';
import { T, rng, SOLID_PROPS } from './room';
import type { Room, Prop, MonsterSpawn } from './room';

const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export function buildChunk(card: RoomCard, seed: number): Room {
  const r = rng(seed);
  const [w, h] = card.size;
  const N = w * h;
  const tiles = new Uint8Array(N).fill(T.Wall);
  const deco = new Uint8Array(N);
  for (let i = 0; i < N; i++) deco[i] = Math.floor(r() * 256);
  const ri = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const inside = (x: number, y: number) => x >= 1 && y >= 1 && x < w - 1 && y < h - 1;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? T.Wall : tiles[y * w + x]);
  const set = (x: number, y: number, t: T) => { if (inside(x, y)) tiles[y * w + x] = t; };
  const isFloor = (x: number, y: number) => at(x, y) === T.Floor;
  const layout = card.layout || 'halls';

  // ---- 1. Carve the spaces
  const rect = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, T.Floor); };
  const oval = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) set(x, y, T.Floor);
  };
  const blob = (cx: number, cy: number, rw: number, rh: number) => {
    // A room is a few overlapping shapes, so it is never a plain box.
    const parts = ri(2, 3);
    for (let k = 0; k < parts; k++) {
      const ox = k === 0 ? 0 : ri(-Math.floor(rw / 3), Math.floor(rw / 3)), oy = k === 0 ? 0 : ri(-Math.floor(rh / 3), Math.floor(rh / 3));
      const sw = k === 0 ? rw : Math.max(4, Math.round(rw * (0.5 + r() * 0.4))), sh = k === 0 ? rh : Math.max(4, Math.round(rh * (0.5 + r() * 0.4)));
      if (r() < 0.5) rect(Math.round(cx + ox - sw / 2), Math.round(cy + oy - sh / 2), Math.round(cx + ox + sw / 2), Math.round(cy + oy + sh / 2));
      else oval(cx + ox, cy + oy, sw / 2 + 0.5, sh / 2 + 0.5);
    }
  };
  const corridor = (ax: number, ay: number, bx: number, by: number, width: number) => {
    const mx = Math.round(ax + (bx - ax) * (0.3 + r() * 0.4));
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + (x1 - x0) * i / (n || 1)), y = Math.round(y0 + (y1 - y0) * i / (n || 1));
        for (let dy = 0; dy < width; dy++) for (let dx = 0; dx < width; dx++) set(x + dx - (width >> 1), y + dy - (width >> 1), T.Floor);
      }
    };
    line(ax, ay, mx, ay); line(mx, ay, mx, by); line(mx, by, bx, by);
  };

  const centres: [number, number][] = [];
  let nook: { x: number; y: number } | undefined;
  /** A plank bridge (2 wide) between two points, only over open sky (never over island ground). */
  const bridgeLine = (ax: number, ay: number, bx: number, by: number) => {
    const mx = Math.round((ax + bx) / 2);
    const seg = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + (x1 - x0) * i / (n || 1)), y = Math.round(y0 + (y1 - y0) * i / (n || 1));
        for (let d = 0; d < 2; d++) {
          const bx2 = x0 === x1 ? x + d : x, by2 = x0 === x1 ? y : y + d;
          if (inside(bx2, by2) && tiles[by2 * w + bx2] === T.Wall) tiles[by2 * w + bx2] = T.Bridge;
        }
      }
    };
    seg(ax, ay, mx, ay); seg(mx, ay, mx, by); seg(mx, by, bx, by);
  };
  if (layout === 'islands') {
    // Cloud islands: floating patches of ground in the sky, joined by plank bridges (bonus islands come later).
    const n = Math.max(3, Math.round(w / 11)), seg = (w - 8) / n;
    for (let i = 0; i < n; i++) {
      const cx = Math.round(w - 5 - (i + 0.5) * seg), cy = Math.round(h / 2 + (r() - 0.5) * h * 0.4);
      centres.push([cx, cy]);
      blob(cx, cy, Math.max(6, Math.round(seg * (0.55 + r() * 0.25))), Math.max(5, Math.min(h - 8, ri(6, 10))));
    }
    oval(w - 4, centres[0][1], 2.6, 2.6); oval(3, centres[n - 1][1], 2.6, 2.6);       // landings at the way in and the way on
    smooth();
    bridgeLine(w - 4, centres[0][1], centres[0][0], centres[0][1]);
    for (let i = 0; i + 1 < n; i++) bridgeLine(centres[i][0], centres[i][1], centres[i + 1][0], centres[i + 1][1]);
    bridgeLine(centres[n - 1][0], centres[n - 1][1], 3, centres[n - 1][1]);
  } else if (layout === 'cave') {
    // A wandering cave: a digger walks west, carving, with wider chambers now and then.
    let x = w - 4, y = h >> 1, steps = 0;
    while (x > 3 && steps < w * 40) {
      steps++;
      const rad = r() < 0.4 ? 2 : 1;
      oval(x, y, rad + 0.6, rad + 0.6);
      if (steps % 18 === 0) { oval(x, y, ri(4, 6), ri(3, 5)); centres.push([x, y]); }
      const q = r();
      if (q < 0.42) x--; else if (q < 0.62) y--; else if (q < 0.82) y++; else if (q < 0.92) x++;
      y = Math.max(3, Math.min(h - 4, y)); x = Math.min(w - 4, x);
    }
    oval(3, y, 2.6, 2.6); oval(w - 4, h >> 1, 3.2, 3.2);
    for (let pass = 0; pass < 2; pass++) smooth();
  } else {
    const n = layout === 'throne' ? 1 : layout === 'lair' ? 2 : layout === 'tunnels' ? Math.max(3, Math.round(w / 14)) : Math.max(2, Math.round(w / 18));
    const seg = (w - 6) / n;
    for (let i = 0; i < n; i++) {
      const cx = Math.round(w - 3 - (i + 0.5) * seg);
      const cy = Math.round(h / 2 + (r() - 0.5) * h * (n === 1 ? 0 : 0.35));
      centres.push([cx, cy]);
      const big = layout === 'throne' || (layout === 'lair' && i === n - 1);
      const rw = layout === 'tunnels' ? ri(6, 9) : big ? Math.round(seg * 0.85) : Math.round(seg * (0.6 + r() * 0.25));
      const rh = layout === 'tunnels' ? ri(5, 8) : big ? h - 7 : Math.round(h * (0.4 + r() * 0.25));
      if (layout === 'throne') { rect(cx - (rw >> 1), cy - (rh >> 1), cx + (rw >> 1), cy + (rh >> 1)); oval(cx - (rw >> 1), cy, 4, rh / 3); }   // a grand hall with an apse
      else blob(cx, cy, Math.max(6, rw), Math.max(5, Math.min(h - 6, rh)));
    }
    for (let i = 0; i + 1 < n; i++) corridor(centres[i][0], centres[i][1], centres[i + 1][0], centres[i + 1][1], layout === 'tunnels' ? 2 : 3);
    // Entry and exit passages to the ends of the chunk.
    corridor(w - 3, centres[0][1], centres[0][0], centres[0][1], 3);
    corridor(centres[n - 1][0], centres[n - 1][1], 2, centres[n - 1][1], layout === 'tunnels' ? 2 : 3);
    roughen();
    smooth();
    // A side nook: a short dead end with something nice in it (one at most).
    if (n >= 2 && r() < 0.7) {
      const [cx, cy] = centres[ri(0, n - 1)];
      const up = cy > h / 2 ? -1 : 1;
      const ny = Math.max(3, Math.min(h - 4, cy + up * ri(6, 9)));
      corridor(cx, cy, cx + ri(-2, 2), ny, 2);
      oval(cx, ny, 2.5, 2);
      nook = { x: cx, y: ny };
    }
  }

  function smooth() {
    const next = tiles.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy) === T.Floor) n++;
      const i = y * w + x;
      if (tiles[i] === T.Wall && n >= 6) next[i] = T.Floor;
      else if (tiles[i] === T.Floor && n <= 2) next[i] = T.Wall;
    }
    tiles.set(next);
  }
  function roughen() {
    // Bites out of the walls and crumbled corners, so edges look worn rather than ruled.
    const edge: number[] = [];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      if (at(x, y) !== T.Wall) continue;
      if (DIRS4.some(([dx, dy]) => at(x + dx, y + dy) === T.Floor)) edge.push(y * w + x);
    }
    for (const i of edge) if (r() < 0.22) tiles[i] = T.Floor;
    // a few alcoves
    for (let k = 0; k < Math.round(w / 10); k++) {
      const i = edge[Math.floor(r() * edge.length)];
      if (i === undefined) break;
      const x = i % w, y = (i / w) | 0;
      rect(x - 1, y - 1, x + ri(0, 1), y + ri(0, 1));
    }
  }

  // Keep only what's reachable from the way in.
  const flood = (from: number, block: (i: number) => boolean) => {
    const dist = new Int32Array(N).fill(-1);
    const q = [from]; dist[from] = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi], x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (dist[j] < 0 && !block(j)) { dist[j] = dist[i] + 1; q.push(j); }
      }
    }
    return dist;
  };
  const extreme = (pick: (x: number, y: number) => number) => {
    let best = -1, bv = -Infinity;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (isFloor(x, y)) {
      const v = pick(x, y);
      if (v > bv) { bv = v; best = y * w + x; }
    }
    return best;
  };
  let entry = extreme((x, y) => x * 4 - Math.abs(y - h / 2));
  {
    const d = flood(entry, i => tiles[i] !== T.Floor && tiles[i] !== T.Bridge);
    for (let i = 0; i < N; i++) if ((tiles[i] === T.Floor || tiles[i] === T.Bridge) && d[i] < 0) tiles[i] = T.Wall;
  }
  entry = extreme((x, y) => x * 4 - Math.abs(y - h / 2));
  const exitI = extreme((x, y) => -x * 4 - Math.abs(y - h / 2));
  const ex = exitI % w, ey = (exitI / w) | 0, nx = entry % w, ny = (entry / w) | 0;
  // The way in: a doorway in the east wall behind the party. The way on: a door in the west wall, or stairs down.
  if (at(nx + 1, ny) === T.Wall && nx + 1 < w) tiles[ny * w + nx + 1] = T.Door;
  const exitKind = card.exitKind || 'door';
  let exitDoor: { x: number; y: number } | undefined;
  if (exitKind === 'door' && ex - 1 >= 0 && at(ex - 1, ey) === T.Wall) { tiles[ey * w + ex - 1] = T.Door; exitDoor = { x: ex - 1, y: ey }; }

  const walkable = (i: number) => tiles[i] === T.Floor || tiles[i] === T.Bridge;
  const props: Prop[] = [];
  const solidProp = new Uint8Array(N);
  const reserved = new Uint8Array(N);
  const reserve = (x: number, y: number, rad: number) => { for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) if (inside(x + dx, y + dy)) reserved[(y + dy) * w + x + dx] = 1; };
  reserve(nx, ny, 2); reserve(ex, ey, 1);
  const connected = () => {
    const d = flood(entry, i => !walkable(i) || !!solidProp[i]);
    for (let i = 0; i < N; i++) if (walkable(i) && !solidProp[i] && d[i] < 0) return false;
    return true;
  };
  // The main path from the way in to the way on (kept clear of obstacles so "forward" is always obvious).
  const onPath = new Uint8Array(N);
  {
    const d = flood(exitI, i => !walkable(i));
    let i = entry;
    while (i !== exitI && d[i] > 0) {
      onPath[i] = 1;
      const x = i % w, y = (i / w) | 0;
      let nextI = i;
      for (const [dx, dy] of DIRS4) { const j = (y + dy) * w + x + dx; if (d[j] >= 0 && d[j] < d[nextI]) nextI = j; }
      if (nextI === i) break;
      i = nextI;
    }
    onPath[exitI] = 1;
  }

  // ---- 2. Obstacles: a chasm with a bridge, holes, rocks, pillars
  const ob = card.obstacles || { rocks: 6, rubble: 4, holes: 2, chasm: false, pillars: 0 };
  if (ob.chasm) {
    const x0 = Math.round(w * (0.35 + r() * 0.3));
    const before = tiles.slice();
    for (let y = 1; y < h - 1; y++) {
      const wob = Math.round(Math.sin(y * 0.7 + seed % 7) * 0.9);
      for (const x of [x0 + wob, x0 + wob + 1]) if (isFloor(x, y)) tiles[y * w + x] = onPath[y * w + x] ? T.Bridge : T.Pit;
    }
    // widen the bridge to two planks so it's easy to cross
    for (let i = 0; i < N; i++) if (before[i] === T.Floor && tiles[i] === T.Bridge) {
      const x = i % w, y = (i / w) | 0;
      for (const yy of [y - 1, y + 1]) if (tiles[yy * w + x] === T.Pit && r() < 0.6) tiles[yy * w + x] = T.Bridge;
    }
    if (!connected()) tiles.set(before);
  }
  // A river: a winding band of flowing water across the way through, with a bridge where the path crosses
  // (and sometimes a second bridge), and any bit of land it cuts off joined back with another bridge.
  if (ob.river) {
    const before = tiles.slice();
    const x0 = Math.round(w * (0.3 + r() * 0.4)), ph = r() * 6.28, wide = r() < 0.5 ? 3 : 2;
    for (let y = 1; y < h - 1; y++) {
      const c = Math.round(x0 + Math.sin(y * 0.33 + ph) * 2.2 + Math.sin(y * 0.11 + ph * 2) * 1.5);
      const ww = wide + (Math.sin(y * 0.5 + ph) > 0.6 ? 1 : 0);
      for (let x = c; x < c + ww; x++) if (inside(x, y) && (tiles[y * w + x] === T.Floor || tiles[y * w + x] === T.Rock))
        tiles[y * w + x] = onPath[y * w + x] ? T.Bridge : T.Water;
    }
    // bridges two planks wide, so they're easy to cross
    for (let i = 0; i < N; i++) if (before[i] !== T.Bridge && tiles[i] === T.Bridge) {
      const x = i % w, y = (i / w) | 0;
      const side = tiles[(y + 1) * w + x] === T.Water ? y + 1 : tiles[(y - 1) * w + x] === T.Water ? y - 1 : -1;
      if (side > 0) tiles[side * w + x] = T.Bridge;
    }
    // sometimes a second crossing further along the river
    if (r() < 0.55) {
      const rows: number[] = [];
      for (let y = 2; y < h - 2; y++) { let n = 0; for (let x = 0; x < w; x++) if (tiles[y * w + x] === T.Water) n++; if (n >= 2 && ![...Array(9)].some((_, k) => { const yy = y - 4 + k; return yy > 0 && yy < h && tiles.slice(yy * w, yy * w + w).includes(T.Bridge); })) rows.push(y); }
      const y = rows[Math.floor(r() * rows.length)];
      if (y) for (let x = 0; x < w; x++) if (tiles[y * w + x] === T.Water) tiles[y * w + x] = T.Bridge;
    }
    // join any land the river cut off: a bridge across from the reachable side
    for (let tries = 0; tries < 6 && !connected(); tries++) {
      const d = flood(entry, i => !walkable(i) || !!solidProp[i]);
      const cut = new Uint8Array(N); for (let i = 0; i < N; i++) if (walkable(i) && d[i] < 0) cut[i] = 1;
      const prev = new Int32Array(N).fill(-2), q: number[] = [];
      for (let i = 0; i < N; i++) if (tiles[i] === T.Water && DIRS4.some(([dx, dy]) => { const j = i + dy * w + dx; return d[j] >= 0; })) { prev[i] = -1; q.push(i); }
      let hit = -1;
      for (let qi = 0; qi < q.length && hit < 0; qi++) {
        const i = q[qi];
        if (DIRS4.some(([dx, dy]) => cut[i + dy * w + dx])) { hit = i; break; }
        for (const [dx, dy] of DIRS4) { const j = i + dy * w + dx; if (j >= 0 && j < N && tiles[j] === T.Water && prev[j] === -2) { prev[j] = i; q.push(j); } }
      }
      if (hit < 0) break;
      for (let i = hit; i >= 0; i = prev[i]) tiles[i] = T.Bridge;
    }
    if (!connected()) tiles.set(before);
  }
  const tryPlace = (cells: [number, number][], t: T) => {
    const old = cells.map(([x, y]) => tiles[y * w + x]);
    if (cells.some(([x, y]) => !isFloor(x, y) || reserved[y * w + x] || onPath[y * w + x] || solidProp[y * w + x])) return false;
    for (const [x, y] of cells) tiles[y * w + x] = t;
    if (!connected()) { cells.forEach(([x, y], k) => { tiles[y * w + x] = old[k]; }); return false; }
    return true;
  };
  const floorCells = () => { const c: number[] = []; for (let i = 0; i < N; i++) if (tiles[i] === T.Floor && !reserved[i] && !solidProp[i]) c.push(i); return c; };
  const randomCell = (pred: (x: number, y: number) => boolean = () => true) => {
    const c = floorCells().filter(i => pred(i % w, (i / w) | 0));
    return c.length ? c[Math.floor(r() * c.length)] : -1;
  };
  const byWall = (x: number, y: number) => DIRS4.some(([dx, dy]) => at(x + dx, y + dy) === T.Wall);
  for (let k = 0; k < ob.holes; k++) {
    const i = randomCell((x, y) => !byWall(x, y)); if (i < 0) break;
    const x = i % w, y = (i / w) | 0;
    const big = r() < 0.4;
    tryPlace(big ? [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] : [[x, y]], T.Pit);
  }
  for (let k = 0; k < ob.rocks; k++) {
    const i = randomCell((x, y) => r() < 0.7 ? byWall(x, y) : true); if (i < 0) break;
    const x = i % w, y = (i / w) | 0;
    const cluster: [number, number][] = [[x, y]];
    for (let j = 0; j < ri(0, 2); j++) { const [dx, dy] = DIRS4[ri(0, 3)]; cluster.push([x + dx, y + dy]); }
    tryPlace(cluster, T.Rock);
  }
  // Pillars: rows down a throne room, scattered in halls.
  if (layout === 'throne' && centres.length) {
    const [cx, cy] = centres[0];
    for (let x = cx + 10; x > cx - 12; x -= 3) for (const y of [cy - 4, cy + 4]) tryPlace([[x, y]], T.Wall);
  }
  for (let k = 0; k < ob.pillars; k++) {
    const i = randomCell((x, y) => !byWall(x, y) && DIRS4.every(([dx, dy]) => isFloor(x + dx, y + dy))); if (i < 0) break;
    tryPlace([[i % w, (i / w) | 0]], T.Wall);
  }

  // ---- 3. Things to smash, light and find
  const put = (kind: PropKind, i: number) => {
    const x = i % w, y = (i / w) | 0;
    const p: Prop = { kind, x: x + 0.5, y: y + 0.5, solid: SOLID_PROPS[kind] };
    props.push(p);
    if (p.solid) { solidProp[i] = 1; if (!connected()) { solidProp[i] = 0; props.pop(); return false; } }
    reserved[i] = 1;
    return true;
  };
  const place = (kind: PropKind, pred: (x: number, y: number) => boolean, tries = 10) => {
    for (let t = 0; t < tries; t++) {
      const i = randomCell((x, y) => !onPath[y * w + x] && pred(x, y));
      if (i < 0) return false;
      if (put(kind, i)) return true;
    }
    return false;
  };
  let floorCount = 0; for (let i = 0; i < N; i++) if (tiles[i] === T.Floor) floorCount++;
  // Torches along the back walls, so every space is lit.
  for (let k = 0; k < Math.round(floorCount / 55); k++) place('torch', (x, y) => at(x, y - 1) === T.Wall || at(x - 1, y) === T.Wall);
  if (nook) { const i = randomCell((x, y) => Math.hypot(x - nook!.x, y - nook!.y) < 3); if (i >= 0) put('chest', i); }
  const objOrder = [...card.objects].sort((a, b) => Number(b.kind === 'chest' || b.kind === 'campfire') - Number(a.kind === 'chest' || a.kind === 'campfire'));
  for (const o of objOrder) for (let k = 0; k < o.count; k++) {
    if (o.kind === 'campfire' && centres.length) {
      const [cx, cy] = centres[k % centres.length];
      const i = randomCell((x, y) => Math.hypot(x - cx, y - cy) < 3 && !byWall(x, y));
      if (i >= 0 && put('campfire', i)) continue;
    }
    place(o.kind, (x, y) => o.kind === 'chest' || o.kind === 'barrel' || o.kind === 'crate' ? byWall(x, y) : true);
  }
  for (let k = 0; k < ob.rubble; k++) place('rubble', byWall);
  const clutterN = card.clutter === 'none' ? 0 : Math.round(floorCount / (card.clutter === 'lots' ? 16 : 30));
  for (let k = 0; k < clutterN; k++) place((['crate', 'pot', 'barrel', 'pot'] as PropKind[])[ri(0, 3)], (x, y) => r() < 0.75 ? byWall(x, y) : true);

  // Traps sit in the passages; puddles and mouse holes for atmosphere.
  const traps: Room['traps'] = [];
  for (let k = 0; k < (card.traps || 0); k++) {
    const i = randomCell((x, y) => Math.abs(x - nx) > 6 && !props.some(p => Math.floor(p.x) === x && Math.floor(p.y) === y));
    if (i >= 0) { traps.push({ x: i % w, y: (i / w) | 0 }); reserved[i] = 1; }
  }
  const ambient: Room['ambient'] = [];
  for (let k = 0; k < Math.max(1, Math.round(floorCount / 200)); k++) {
    const i = randomCell((x, y) => !byWall(x, y)); if (i >= 0) { ambient.push({ kind: 'puddle', x: i % w, y: (i / w) | 0 }); reserved[i] = 1; }
  }
  {
    const holes: number[] = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (at(x, y) === T.Wall && isFloor(x, y + 1) && at(x - 1, y) === T.Wall && at(x + 1, y) === T.Wall) holes.push(y * w + x);
    for (let k = 0; k < Math.min(3, holes.length); k++) { const i = holes[Math.floor(r() * holes.length)]; ambient.push({ kind: 'hole', x: i % w, y: (i / w) | 0 }); }
  }

  // ---- 4. Monsters, in groups that wake up as the party arrives; the boss by the way on.
  const free = (i: number) => walkable(i) && tiles[i] !== T.Bridge && !solidProp[i];
  const distIn = flood(entry, i => !walkable(i));
  let maxD = 1; for (let i = 0; i < N; i++) if (distIn[i] > maxD) maxD = distIn[i];
  const monsters: MonsterSpawn[] = [];
  const taken = new Uint8Array(N);
  const near = (cx: number, cy: number, rad: number) => {
    const c: number[] = [];
    for (let y = cy - rad; y <= cy + rad; y++) for (let x = cx - rad; x <= cx + rad; x++) {
      if (!inside(x, y)) continue;
      const i = y * w + x;
      if (free(i) && !taken[i] && distIn[i] > 7) c.push(i);
    }
    return c;
  };
  const order = [...card.creatures].sort((a, b) => Number(b.boss) - Number(a.boss));
  for (const m of order) {
    // Pick where this group lives: bosses near the far end, others anywhere past the entrance.
    let anchor = -1;
    for (let t = 0; t < 30 && anchor < 0; t++) {
      const i = Math.floor(r() * N);
      if (!free(i) || distIn[i] < 0) continue;
      const f = distIn[i] / maxD;
      if (m.boss ? f > 0.8 : f > 0.25 + r() * 0.1) anchor = i;
    }
    if (anchor < 0) { for (let i = 0; i < N; i++) if (free(i) && distIn[i] / maxD > (m.boss ? 0.7 : 0.3)) { anchor = i; break; } }
    if (anchor < 0) continue;
    const ax = anchor % w, ay = (anchor / w) | 0;
    for (let k = 0; k < m.count; k++) {
      const c = near(ax, ay, 2 + Math.ceil(k / 2));
      if (!c.length) break;
      const i = c[Math.floor(r() * c.length)];
      taken[i] = 1;
      monsters.push({ kind: m.kind, boss: m.boss, name: m.name, x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
    }
  }

  // Heroes start just inside the way in.
  const spawns: { x: number; y: number }[] = [];
  {
    const cand: number[] = [];
    for (let i = 0; i < N; i++) if (free(i) && distIn[i] >= 0 && distIn[i] <= 6) cand.push(i);
    cand.sort((a, b) => distIn[a] - distIn[b]);
    for (let k = 0; k < 8; k++) { const i = cand[Math.min(cand.length - 1, 1 + k)] ?? entry; spawns.push({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 }); }
  }

  if (layout === 'islands') {
    // Bonus islands out in the sky, with treasure: only a flyer (a broom, a carpet, a baby dragon) gets there.
    for (let k = 0, made = 0; k < 40 && made < 2; k++) {
      const cx = ri(4, w - 5), cy = ri(4, h - 5), rad = 2;
      let clear = true;
      for (let y = cy - rad - 2; y <= cy + rad + 2 && clear; y++) for (let x = cx - rad - 2; x <= cx + rad + 2; x++) if (!inside(x, y) || tiles[y * w + x] !== T.Wall) { clear = false; break; }
      if (!clear) continue;
      oval(cx, cy, rad + 0.4, rad);
      props.push({ kind: 'chest', x: cx + 0.5, y: cy + 0.5, solid: true, loot: made === 0 ? 'gear' : undefined });
      made++;
    }
    // Everything that isn't island or bridge is open sky (the outer edge stays a wall of cloud).
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (tiles[y * w + x] === T.Wall) tiles[y * w + x] = T.Pit;
    for (let i = ambient.length - 1; i >= 0; i--) if (ambient[i].kind === 'hole') ambient.splice(i, 1);   // no mouse holes in the sky
  }
  return crop({
    card, w, h, tiles, props, monsters, spawns, deco, plates: [], levers: [], blocks: [], keyProp: -1, traps, ambient,
    exit: { x: ex, y: ey, kind: exitKind, door: exitDoor },
  });
}

/** Trims solid rock around the edges, keeping one wall tile all round, so maps are only as big as they need. */
function crop(room: Room): Room {
  const { w, h } = room;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (room.tiles[y * w + x] !== T.Wall) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
  if (x1 < x0) return room;
  const nw = x1 - x0 + 1, nh = y1 - y0 + 1;
  const tiles = new Uint8Array(nw * nh), deco = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { tiles[y * nw + x] = room.tiles[(y + y0) * w + x + x0]; deco[y * nw + x] = room.deco[(y + y0) * w + x + x0]; }
  const mv = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: p.x - x0, y: p.y - y0 });
  return {
    ...room, w: nw, h: nh, tiles, deco,
    props: room.props.map(mv), monsters: room.monsters.map(mv), spawns: room.spawns.map(mv), traps: room.traps.map(mv), ambient: room.ambient.map(mv),
    exit: room.exit && { ...mv(room.exit), door: room.exit.door && mv(room.exit.door) },
  };
}
