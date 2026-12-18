// A robot hero's brain: hunt the nearest monster it can reach, smash things, head for the way on,
// open puzzle gates by standing on plates, follow a living friend when it's a ghost, and give up on
// anything it gets stuck on. Plugs into the renderer as a Pilot, so it plays exactly like a keyboard would.
import type { Pilot, PilotState, PilotCmd } from '../play/pilot';
import type { Room } from '../game/room';
import { solidAt } from '../game/room';
import { HF, MF } from '../game/sim';

export class Autopilot implements Pilot {
  private target: { x: number; y: number } | null = null;
  private key = '';
  private path: number[] = [];
  private pathAt = 0; private lastX = 0; private lastY = 0; private stuckAt = 0; private pressAt = 0; private emoteAt = 0; private wander = 0;
  private ignore = new Map<string, number>();

  step({ now, room, heroId, me, snap: s }: PilotState): PilotCmd {
    const out: PilotCmd = { mx: 0, my: 0 };
    if (Math.hypot(me.x - this.lastX, me.y - this.lastY) > 0.3) { this.lastX = me.x; this.lastY = me.y; this.stuckAt = now; }
    if (now - this.stuckAt > 2500) {                    // stuck: give up on that target for a while and wander a bit
      if (this.key) this.ignore.set(this.key, now + 25000);
      this.wander = now + 2000; this.stuckAt = now; this.pathAt = 0;
    }
    const skip = (k: string) => (this.ignore.get(k) || 0) > now;
    if (now > this.pathAt) {
      this.pathAt = now + 400;
      const mine = s.h.find(h => h[0] === heroId);
      const ghost = !!mine && !!(mine[4] & HF.ghost);
      let goal: { x: number; y: number } | null = null, near = 99, key = '';
      if (ghost) {
        for (const h of s.h) if (h[0] !== heroId && !(h[4] & HF.ghost)) { const d = Math.hypot(h[1] / 100 - me.x, h[2] / 100 - me.y); if (d < near) { near = d; goal = { x: h[1] / 100, y: h[2] / 100 }; } }
      } else if (now > this.wander) {
        for (const m of s.m) {
          if (m[6] <= 0 || (m[5] & MF.disguised) || skip('m' + m[0])) continue;
          const d = Math.hypot(m[2] / 100 - me.x, m[3] / 100 - me.y);
          if (d < near && d < 12) { near = d; goal = { x: m[2] / 100, y: m[3] / 100 }; key = 'm' + m[0]; }
        }
        if (!goal) room.props.forEach((p, i) => {
          if (s.g.includes(i) || s.c.includes(i) || p.kind === 'torch' || p.kind === 'campfire' || p.kind === 'mushroom' || skip('p' + i)) return;
          const d = Math.hypot(p.x - me.x, p.y - me.y);
          if (d < near && d < 10) { near = d; goal = { x: p.x, y: p.y }; key = 'p' + i; }
        });
        if (!goal && room.exit) goal = { x: room.exit.x + 0.5, y: room.exit.y + 0.5 };
        if (!goal && room.gate && !s.z.o) for (const p of room.plates) { goal = { x: p.x + 0.5, y: p.y + 0.5 }; break; }
      }
      if (!goal) for (let t = 0; t < 30 && !goal; t++) {
        const x = Math.floor(Math.random() * room.w), y = Math.floor(Math.random() * room.h);
        if (!solidAt(room, x + 0.5, y + 0.5)) goal = { x: x + 0.5, y: y + 0.5 };
      }
      this.target = goal; this.key = key;
      this.path = goal ? findPath(room, me.x, me.y, goal.x, goal.y) : [];
      if (goal && key && ((!this.path.length && Math.hypot(goal.x - me.x, goal.y - me.y) > 1.5) || this.path.length > 40)) { this.ignore.set(key, now + 25000); this.pathAt = 0; }
    }
    let tx = this.target?.x, ty = this.target?.y;
    while (this.path.length) {
      const i = this.path[0], px = i % room.w + 0.5, py = Math.floor(i / room.w) + 0.5;
      if (Math.hypot(px - me.x, py - me.y) < 0.45 && this.path.length > 1) { this.path.shift(); continue; }
      tx = px; ty = py; break;
    }
    if (tx !== undefined && ty !== undefined) { const dx = tx - me.x, dy = ty - me.y, d = Math.hypot(dx, dy); if (d > 0.35) { out.mx = dx / d; out.my = dy / d; } }
    const reach = this.target ? Math.hypot(this.target.x - me.x, this.target.y - me.y) : 99;
    if (now > this.pressAt && (reach < 1.6 || Math.random() < 0.04)) {
      this.pressAt = now + 350 + Math.random() * 300;
      out.press = Math.random() < 0.75 ? 0 : 1 + Math.floor(Math.random() * 5);
    }
    if (now > this.emoteAt) { this.emoteAt = now + 15000 + Math.random() * 20000; if (Math.random() < 0.6) out.emote = Math.floor(Math.random() * 4); }
    return out;
  }
}

/** Shortest walk over tiles (breadth-first); tile indices from here to there, or [] if there's no way. */
export function findPath(room: Room, x0: number, y0: number, x1: number, y1: number): number[] {
  const { w, h } = room, N = w * h;
  const from = Math.floor(y0) * w + Math.floor(x0), to = Math.floor(y1) * w + Math.floor(x1);
  if (from < 0 || from >= N || to < 0 || to >= N) return [];
  const prev = new Int32Array(N).fill(-1); prev[from] = from;
  const q = [from];
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi]; if (i === to) break;
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || prev[j] >= 0) continue;
      if (j !== to && solidAt(room, nx + 0.5, ny + 0.5)) continue;
      prev[j] = i; q.push(j);
    }
  }
  if (prev[to] < 0) return [];
  const path: number[] = [];
  for (let i = to; i !== from; i = prev[i]) path.push(i);
  return path.reverse();
}
