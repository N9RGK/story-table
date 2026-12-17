// The room simulation. The GM's device runs it for real; kids run the same movement code to predict
// their own hero so it feels instant, and are corrected by the GM's state updates.

import { Room, rng, solidAt } from './room';
import type { MonsterKind } from './cards';

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
export const HERO_SPEED = 4.2;     // tiles per second
export const HERO_R = 0.3;         // collision half-size in tiles

export interface Input { mx: number; my: number; wave: boolean; }
export const NO_INPUT: Input = { mx: 0, my: 0, wave: false };

export interface HeroState { id: string; x: number; y: number; face: number; moving: boolean; wave: number; }
export interface MonsterState { i: number; kind: MonsterKind; boss: boolean; name?: string; x: number; y: number; face: number; tx: number; ty: number; wait: number; }
export interface ChestState { i: number; open: boolean; }

function blocked(room: Room, x: number, y: number, r: number) {
  return solidAt(room, x - r, y - r) || solidAt(room, x + r, y - r) || solidAt(room, x - r, y + r) || solidAt(room, x + r, y + r);
}

/** Moves a body with collision, sliding along walls. Shared by the GM and the kids' prediction. */
export function moveBody(room: Room, b: { x: number; y: number }, dx: number, dy: number, r: number) {
  if (dx && !blocked(room, b.x + dx, b.y, r)) b.x += dx;
  if (dy && !blocked(room, b.x, b.y + dy, r)) b.y += dy;
}

export function stepHero(room: Room, h: { x: number; y: number; face: number; moving: boolean }, inp: Input, dt: number) {
  let { mx, my } = inp;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  h.moving = len > 0.15;
  if (!h.moving) return;
  if (Math.abs(mx) > 0.2) h.face = mx < 0 ? -1 : 1;
  moveBody(room, h, mx * HERO_SPEED * dt, my * HERO_SPEED * dt, HERO_R);
}

/** Finds the nearest free spot to (x, y) for a body of half-size r. */
export function freeSpot(room: Room, x: number, y: number, r = HERO_R) {
  if (!blocked(room, x, y, r)) return { x, y };
  for (let rad = 1; rad < Math.max(room.w, room.h); rad++)
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const nx = Math.floor(x) + dx + 0.5, ny = Math.floor(y) + dy + 0.5;
      if (!blocked(room, nx, ny, r)) return { x: nx, y: ny };
    }
  return { x, y };
}

export type SimEvent =
  | { kind: 'chest'; i: number; by: string }
  | { kind: 'wave'; by: string };

export class World {
  heroes = new Map<string, HeroState>();
  inputs = new Map<string, Input>();
  monsters: MonsterState[];
  chests: ChestState[];
  tick = 0;
  private r: () => number;

  constructor(public room: Room, seed: number) {
    this.r = rng(seed ^ 0x5eed);
    this.monsters = room.monsters.map((m, i) => ({ i, kind: m.kind, boss: m.boss, name: m.name, x: m.x, y: m.y, face: 1, tx: m.x, ty: m.y, wait: 0 }));
    this.chests = room.props.map((p, i) => ({ i, open: false })).filter(c => room.props[c.i].kind === 'chest');
  }

  addHero(id: string) {
    if (this.heroes.has(id)) return;
    const s = this.room.spawns[this.heroes.size % this.room.spawns.length];
    const p = freeSpot(this.room, s.x, s.y);
    this.heroes.set(id, { id, x: p.x, y: p.y, face: 1, moving: false, wave: 0 });
  }
  removeHero(id: string) { this.heroes.delete(id); this.inputs.delete(id); }

  step(): SimEvent[] {
    const ev: SimEvent[] = [];
    this.tick++;
    for (const h of this.heroes.values()) {
      const inp = this.inputs.get(h.id) || NO_INPUT;
      stepHero(this.room, h, inp, DT);
      if (h.wave > 0) h.wave = Math.max(0, h.wave - DT);
      if (inp.wave && h.wave === 0) { h.wave = 1.2; ev.push({ kind: 'wave', by: h.id }); }
      // Bump into a closed chest to open it.
      for (const c of this.chests) {
        const p = this.room.props[c.i];
        if (!c.open && Math.abs(p.x - h.x) < 0.95 && Math.abs(p.y - h.y) < 0.95) { c.open = true; ev.push({ kind: 'chest', i: c.i, by: h.id }); }
      }
    }
    // Monsters just mill about for now (fighting comes in milestone 2).
    for (const m of this.monsters) {
      if (m.wait > 0) { m.wait -= DT; continue; }
      const dx = m.tx - m.x, dy = m.ty - m.y, d = Math.hypot(dx, dy);
      if (d < 0.1) {
        m.wait = 0.5 + this.r() * 2;
        const a = this.r() * Math.PI * 2, dist = 0.5 + this.r() * 2;
        m.tx = m.x + Math.cos(a) * dist; m.ty = m.y + Math.sin(a) * dist;
        continue;
      }
      const sp = (m.kind === 'bat' ? 2.5 : m.kind === 'slime' ? 0.9 : 1.4) * DT;
      const ox = m.x, oy = m.y;
      moveBody(this.room, m, (dx / d) * Math.min(sp, d), (dy / d) * Math.min(sp, d), m.boss ? 0.45 : 0.3);
      if (Math.abs(dx) > 0.05) m.face = dx < 0 ? -1 : 1;
      if (m.x === ox && m.y === oy) { m.tx = m.x; m.ty = m.y; }     // bumped into something: pick another spot
    }
    return ev;
  }
}

// ---- compact state snapshots sent GM -> kids (positions in 1/100 tile)

export interface Snapshot {
  t: number;
  h: [string, number, number, number, number, number][];   // id, x, y, face, moving, wave*10
  m: [number, number, number, number][];                    // index, x, y, face
  c: number[];                                              // indexes of open chests
}
const q = (v: number) => Math.round(v * 100);

export function snapshot(w: World): Snapshot {
  return {
    t: w.tick,
    h: [...w.heroes.values()].map(h => [h.id, q(h.x), q(h.y), h.face, h.moving ? 1 : 0, Math.round(h.wave * 10)]),
    m: w.monsters.map(m => [m.i, q(m.x), q(m.y), m.face]),
    c: w.chests.filter(c => c.open).map(c => c.i),
  };
}

/** Validates a snapshot from the network. */
export function checkSnapshot(s: any, room: Room): Snapshot | null {
  if (!s || !Number.isInteger(s.t) || !Array.isArray(s.h) || !Array.isArray(s.m) || !Array.isArray(s.c)) return null;
  const inRoom = (x: any, y: any) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= room.w * 100 && y <= room.h * 100;
  if (s.h.length > 32 || s.m.length > 64 || s.c.length > 64) return null;
  for (const h of s.h) if (!Array.isArray(h) || typeof h[0] !== 'string' || !inRoom(h[1], h[2])) return null;
  for (const m of s.m) if (!Array.isArray(m) || !Number.isInteger(m[0]) || !inRoom(m[1], m[2])) return null;
  return s as Snapshot;
}
