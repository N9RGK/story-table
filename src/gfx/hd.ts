// HD art: everything is drawn from shapes at the exact size the screen needs (up to 4K), then cached,
// so it stays crisp on big monitors and fast on tablets. Cute, bright, chunky shapes with soft shading.
// All sprites are drawn around a "foot point" (0, 0) on the ground; up is negative y.

import type { HeroClass, HeroColor, HeroKind } from '../net/protocol';
import type { Theme, PropKind } from '../game/cards';
import type { SimKind } from '../game/sim';
import type { Slot } from '../game/progress';
import { ITEM } from '../game/progress';

export type Gear = Partial<Record<Slot, string>>;
type C2 = CanvasRenderingContext2D;

// ------------------------------------------------------------------ colours

export const HERO_COLORS: Record<HeroColor, string> = {
  red: '#e8484f', orange: '#f4913a', yellow: '#f6c94c', green: '#4fbf5a', teal: '#2fbfb0', blue: '#4a86ec', purple: '#9660e0', pink: '#f07bbf',
};
function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour. */
export function shade(c: string, amt: number): string {
  const [r, g, b] = hex(c);
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
const INK = '#2a1d2e';

// ------------------------------------------------------------------ caching

interface Cached { cv: HTMLCanvasElement; ax: number; ay: number; }
const cache = new Map<string, Cached>();
let cacheBytes = 0;
/** Draws once into an offscreen canvas (w x h, anchor at ax, ay) and reuses it. */
export function cached(key: string, w: number, h: number, ax: number, ay: number, draw: (g: C2) => void): Cached {
  let c = cache.get(key);
  if (c) return c;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h));
  const g = cv.getContext('2d')!;
  g.translate(ax, ay);
  g.lineJoin = 'round'; g.lineCap = 'round';
  draw(g);
  c = { cv, ax, ay };
  cache.set(key, c);
  cacheBytes += cv.width * cv.height * 4;
  if (cacheBytes > 400e6) { cache.clear(); cacheBytes = 0; }     // a resize to a new size: start fresh
  return c;
}
export function blit(ctx: C2, c: Cached, x: number, y: number, flip = false, alpha = 1) {
  if (alpha <= 0) return;
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * alpha;
  if (flip) { ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1); ctx.drawImage(c.cv, -c.ax, -c.ay); ctx.restore(); }
  else ctx.drawImage(c.cv, Math.round(x - c.ax), Math.round(y - c.ay));
  ctx.globalAlpha = a;
}

// ------------------------------------------------------------------ shape helpers

function ell(g: C2, x: number, y: number, rx: number, ry: number) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2); }
function rr(g: C2, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function poly(g: C2, pts: number[]) { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); }
/** Fill with a top-lit gradient and a soft dark outline: the house style. */
function paint(g: C2, color: string, lw: number, top = 0.25, bottom = -0.25, y0 = -1, y1 = 1, stroke = true) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, shade(color, top)); gr.addColorStop(1, shade(color, bottom));
  g.fillStyle = gr; g.fill();
  if (stroke) { g.strokeStyle = 'rgba(42,29,46,0.85)'; g.lineWidth = lw; g.stroke(); }
}
function flat(g: C2, color: string, lw = 0) { g.fillStyle = color; g.fill(); if (lw) { g.strokeStyle = 'rgba(42,29,46,0.85)'; g.lineWidth = lw; g.stroke(); } }
function shine(g: C2, x: number, y: number, rx: number, ry: number, a = 0.55) { ell(g, x, y, rx, ry); g.fillStyle = `rgba(255,255,255,${a})`; g.fill(); }

// ------------------------------------------------------------------ ground and walls (iso)
// T = tile width on screen. A tile is a diamond T wide and T/2 tall.

interface ThemePal { floor: string; floor2: string; wallTop: string; wallL: string; wallR: string; line: string; }
export const THEME: Record<Theme, ThemePal> = {
  dungeon: { floor: '#6a6585', floor2: '#5d5878', wallTop: '#9b94bb', wallL: '#5b5474', wallR: '#4a4462', line: '#3d3854' },
  cave:    { floor: '#8a6a4e', floor2: '#7c5e44', wallTop: '#a9876a', wallL: '#6e523d', wallR: '#5b4331', line: '#4a3627' },
  forest:  { floor: '#62b257', floor2: '#58a54e', wallTop: '#3f9a4c', wallL: '#2f7a3c', wallR: '#276833', line: '#1f5229' },
  desert:  { floor: '#e2c48c', floor2: '#d9b97f', wallTop: '#efcf96', wallL: '#c99a5e', wallR: '#b3864e', line: '#9a6c3c' },
  mountain:{ floor: '#8b9486', floor2: '#7f897a', wallTop: '#f2f5fa', wallL: '#6f7684', wallR: '#5c6370', line: '#474d59' },
  sky:     { floor: '#7cc86a', floor2: '#72bd60', wallTop: '#ffffff', wallL: '#e3ebf7', wallR: '#cdd9ec', line: '#aab8d0' },
};

function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** A floor tile (diamond), anchored at its top corner. */
export function floorTile(theme: Theme, variant: number, T: number) {
  const v = variant % 8, H = T / 2;
  return cached(`fl:${theme}:${v}:${T}`, T + 2, H + 2, T / 2 + 1, 1, g => {
    const p = THEME[theme], r = rng(v * 977 + 13);
    poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]);
    g.fillStyle = v % 2 ? p.floor : p.floor2; g.fill();
    g.save(); g.clip();
    if (theme === 'dungeon') {
      // flagstones: a cross of mortar lines and a few chips
      g.strokeStyle = 'rgba(40,34,60,0.45)'; g.lineWidth = Math.max(1, T / 60);
      g.beginPath(); g.moveTo(-T / 4, H / 4); g.lineTo(T / 4, 3 * H / 4); g.moveTo(T / 4, H / 4); g.lineTo(-T / 4, 3 * H / 4); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(-T / 2 + 2, H / 2); g.lineTo(0, 2); g.lineTo(T / 2 - 2, H / 2); g.stroke();
      if (v === 3) { g.strokeStyle = 'rgba(30,25,45,0.5)'; g.beginPath(); g.moveTo(-T * 0.1, H * 0.45); g.lineTo(T * 0.02, H * 0.55); g.lineTo(T * 0.12, H * 0.5); g.stroke(); }
    } else if (theme === 'cave') {
      for (let i = 0; i < 7; i++) { ell(g, (r() - 0.5) * T * 0.8, r() * H, T * (0.02 + r() * 0.03), T * (0.01 + r() * 0.015)); g.fillStyle = r() < 0.5 ? 'rgba(60,40,25,0.35)' : 'rgba(255,220,180,0.15)'; g.fill(); }
    } else if (theme === 'desert') {
      // wind ripples in the sand, a few pebbles, now and then a bleached bone or a tuft of dry grass
      g.strokeStyle = 'rgba(160,110,60,0.28)'; g.lineWidth = Math.max(1, T / 70);
      for (let k = 0; k < 3; k++) {
        const y = H * (0.25 + k * 0.25) + (r() - 0.5) * H * 0.08;
        g.beginPath(); g.moveTo(-T * 0.4, y + H * 0.06);
        g.bezierCurveTo(-T * 0.15, y - H * 0.08, T * 0.1, y + H * 0.1, T * 0.4, y - H * 0.04); g.stroke();
      }
      g.strokeStyle = 'rgba(255,245,220,0.25)';
      g.beginPath(); g.moveTo(-T * 0.35, H * 0.42); g.bezierCurveTo(-T * 0.1, H * 0.3, T * 0.1, H * 0.52, T * 0.35, H * 0.4); g.stroke();
      for (let i = 0; i < 4; i++) { ell(g, (r() - 0.5) * T * 0.7, r() * H * 0.8 + H * 0.1, T * 0.012, T * 0.007); g.fillStyle = r() < 0.5 ? 'rgba(140,95,55,0.5)' : 'rgba(255,240,210,0.5)'; g.fill(); }
      if (v === 5) {                             // dry grass
        const x = (r() - 0.5) * T * 0.4, y = H * 0.6;
        g.strokeStyle = '#b39250'; g.lineWidth = Math.max(1, T / 80);
        for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + k * T * 0.012, y - T * 0.05); g.stroke(); }
      }
    } else if (theme === 'mountain') {
      // stony ground: flat slabs, gravel, a patch of hardy grass, and a dusting of snow on some tiles
      g.strokeStyle = 'rgba(50,56,66,0.35)'; g.lineWidth = Math.max(1, T / 70);
      g.beginPath(); g.moveTo(-T * 0.3, H * 0.35); g.lineTo(-T * 0.05, H * 0.5); g.lineTo(T * 0.2, H * 0.38); g.moveTo(-T * 0.05, H * 0.5); g.lineTo(0, H * 0.85); g.stroke();
      for (let i = 0; i < 8; i++) { ell(g, (r() - 0.5) * T * 0.8, r() * H, T * (0.01 + r() * 0.015), T * (0.006 + r() * 0.008)); g.fillStyle = r() < 0.5 ? 'rgba(60,64,72,0.45)' : 'rgba(200,205,212,0.35)'; g.fill(); }
      if (v % 3 === 1) for (let i = 0; i < 5; i++) {          // grass
        const x = (r() - 0.5) * T * 0.6, y = r() * H * 0.7 + H * 0.15;
        g.strokeStyle = r() < 0.5 ? '#5f8a4a' : '#86a85e'; g.lineWidth = Math.max(1, T / 75);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - T * 0.01, y - T * 0.03); g.moveTo(x, y); g.lineTo(x + T * 0.01, y - T * 0.03); g.stroke();
      }
      if (v === 2 || v === 7) {                  // snow
        ell(g, (r() - 0.5) * T * 0.3, H * 0.5, T * 0.2, T * 0.07); g.fillStyle = 'rgba(245,248,255,0.75)'; g.fill();
        ell(g, (r() - 0.5) * T * 0.3 + T * 0.12, H * 0.62, T * 0.08, T * 0.03); g.fillStyle = 'rgba(245,248,255,0.6)'; g.fill();
      }
    } else {
      for (let i = 0; i < 9; i++) {           // grass tufts
        const x = (r() - 0.5) * T * 0.8, y = r() * H * 0.9 + H * 0.05;
        g.strokeStyle = r() < 0.5 ? '#3f8a3a' : '#7fcf6a'; g.lineWidth = Math.max(1, T / 70);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - T * 0.01, y - T * 0.03); g.moveTo(x, y); g.lineTo(x + T * 0.012, y - T * 0.035); g.stroke();
      }
      if (v === 3 || v === 6) {                // a little flower
        const x = (r() - 0.5) * T * 0.5, y = H * 0.5;
        for (let k = 0; k < 5; k++) { ell(g, x + Math.cos(k * 1.26) * T * 0.015, y + Math.sin(k * 1.26) * T * 0.008, T * 0.012, T * 0.008); g.fillStyle = v === 3 ? '#ffffff' : '#ff8fd8'; g.fill(); }
        ell(g, x, y, T * 0.008, T * 0.005); g.fillStyle = '#ffe066'; g.fill();
      }
    }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1;
    poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]); g.stroke();
  });
}

/** A wall block: a raised diamond with two visible faces. Anchored at the top corner of its ground diamond. */
export function wallBlock(theme: Theme, variant: number, T: number, height: number) {
  const H = T / 2, WH = height;
  return cached(`wall:${theme}:${variant % 4}:${T}:${Math.round(WH)}`, T + 4, H + WH + 4, T / 2 + 2, WH + 2, g => {
    const p = THEME[theme];
    if (theme === 'sky') {                        // a bank of fluffy cloud instead of a wall
      const r = rng(variant * 19 + 5), puffs = 6;
      for (let k = 0; k < puffs; k++) {
        const f = k / (puffs - 1), x = (f - 0.5) * T * 0.8 + (r() - 0.5) * T * 0.1;
        const y = H / 2 - WH * (0.25 + r() * 0.55) + Math.abs(f - 0.5) * H * 0.4;
        const rad = T * (0.16 + r() * 0.1);
        ell(g, x, y + rad * 0.15, rad, rad * 0.85); g.fillStyle = p.wallR; g.fill();
        ell(g, x - rad * 0.12, y, rad * 0.92, rad * 0.8); g.fillStyle = k % 2 ? p.wallL : '#f7faff'; g.fill();
        ell(g, x - rad * 0.3, y - rad * 0.3, rad * 0.35, rad * 0.22); g.fillStyle = 'rgba(255,255,255,0.9)'; g.fill();
      }
      return;
    }
    // left face (+y side), right face (+x side), top
    poly(g, [-T / 2, H / 2, 0, H, 0, H - WH, -T / 2, H / 2 - WH]); g.fillStyle = p.wallL; g.fill();
    poly(g, [0, H, T / 2, H / 2, T / 2, H / 2 - WH, 0, H - WH]); g.fillStyle = p.wallR; g.fill();
    poly(g, [0, -WH, T / 2, H / 2 - WH, 0, H - WH, -T / 2, H / 2 - WH]); g.fillStyle = p.wallTop; g.fill();
    // texture on the faces
    g.save();
    if (theme === 'dungeon') {
      g.strokeStyle = p.line; g.lineWidth = Math.max(1, T / 80);
      const rows = Math.max(2, Math.round(WH / (T * 0.14)));
      for (let i = 1; i < rows; i++) {
        const y = -WH + (WH / rows) * i;
        g.beginPath(); g.moveTo(-T / 2, H / 2 + y); g.lineTo(0, H + y); g.lineTo(T / 2, H / 2 + y); g.stroke();
        const off = i % 2 ? 0.25 : 0.5;
        for (const s of [-1, 1]) {
          const x = s * T / 2 * off, yy = (s < 0 ? H / 2 + (H / 2) * (1 - off) : H / 2 + (H / 2) * (1 - off)) + y;
          g.beginPath(); g.moveTo(x, yy); g.lineTo(x, yy - WH / rows); g.stroke();
        }
      }
    } else if (theme === 'cave') {
      const r = rng(variant * 31 + 7);
      for (let i = 0; i < 6; i++) {
        const s = r() < 0.5 ? -1 : 1, fx = r() * 0.8 + 0.1, fy = r() * 0.8 + 0.1;
        const x = s * T / 2 * fx, y = (H / 2 + (H / 2) * (1 - fx)) - WH * fy;
        ell(g, x, y, T * 0.06, T * 0.04); g.fillStyle = 'rgba(40,25,15,0.3)'; g.fill();
        ell(g, x - T * 0.01, y - T * 0.01, T * 0.04, T * 0.025); g.fillStyle = 'rgba(255,220,180,0.12)'; g.fill();
      }
    } else if (theme === 'desert') {
      // sandstone: soft horizontal bands of colour, and a few wind-carved hollows
      const bands = Math.max(3, Math.round(WH / (T * 0.1)));
      for (let i = 1; i < bands; i++) {
        const y = -WH + (WH / bands) * i;
        g.strokeStyle = i % 2 ? 'rgba(150,95,45,0.35)' : 'rgba(255,230,180,0.25)'; g.lineWidth = Math.max(1, T / (i % 2 ? 70 : 110));
        g.beginPath(); g.moveTo(-T / 2, H / 2 + y); g.lineTo(0, H + y); g.lineTo(T / 2, H / 2 + y); g.stroke();
      }
      const r = rng(variant * 41 + 3);
      for (let i = 0; i < 3; i++) {
        const sd = r() < 0.5 ? -1 : 1, fx = r() * 0.6 + 0.2, fy = r() * 0.6 + 0.25;
        ell(g, sd * T / 2 * fx, (H / 2 + (H / 2) * (1 - fx)) - WH * fy, T * 0.05, T * 0.03); g.fillStyle = 'rgba(120,75,35,0.3)'; g.fill();
      }
    } else if (theme === 'mountain') {
      // granite: cracks and lichen on the faces; the top is snow (in the palette), with a drift over the edge
      const r = rng(variant * 37 + 11);
      g.strokeStyle = 'rgba(40,44,52,0.45)'; g.lineWidth = Math.max(1, T / 80);
      for (let i = 0; i < 4; i++) {
        const sd = r() < 0.5 ? -1 : 1, fx = r() * 0.7 + 0.15, fy = r() * 0.5 + 0.3;
        const x = sd * T / 2 * fx, y = (H / 2 + (H / 2) * (1 - fx)) - WH * fy;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + sd * T * 0.03, y + WH * 0.12); g.lineTo(x + sd * T * 0.01, y + WH * 0.22); g.stroke();
      }
      for (let i = 0; i < 2; i++) { const sd = r() < 0.5 ? -1 : 1, fx = r() * 0.6 + 0.2; ell(g, sd * T / 2 * fx, (H / 2 + (H / 2) * (1 - fx)) - WH * (0.2 + r() * 0.4), T * 0.03, T * 0.02); g.fillStyle = 'rgba(160,190,110,0.45)'; g.fill(); }
      // snow drifting down over the top edges
      g.fillStyle = '#f2f5fa';
      for (const sd of [-1, 1]) {
        g.beginPath(); g.moveTo(sd * T / 2, H / 2 - WH); g.lineTo(0, H - WH);
        for (let k = 0; k <= 6; k++) { const f = k / 6, x = sd * T / 2 * (1 - f), y = H / 2 - WH + (H / 2) * f + WH * (0.05 + 0.06 * Math.abs(Math.sin(k * 1.9 + variant))); g.lineTo(x, y); }
        g.closePath(); g.fill();
      }
    }
    g.restore();
    // edges
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = Math.max(1, T / 90);
    g.beginPath(); g.moveTo(-T / 2, H / 2 - WH); g.lineTo(0, H - WH); g.lineTo(T / 2, H / 2 - WH); g.stroke();
    g.strokeStyle = 'rgba(30,20,40,0.6)';
    poly(g, [0, -WH, T / 2, H / 2 - WH, T / 2, H / 2, 0, H, -T / 2, H / 2, -T / 2, H / 2 - WH]); g.stroke();
  });
}

/** A wall block with a wooden door on the face that looks into the room ('L' faces +y, 'R' faces +x). */
export function doorBlock(theme: Theme, T: number, height: number, face: 'L' | 'R') {
  const H = T / 2, WH = height;
  return cached(`door:${theme}:${T}:${Math.round(WH)}:${face}`, T + 4, H + WH + 4, T / 2 + 2, WH + 2, g => {
    const base = wallBlock(theme, 0, T, height);
    g.drawImage(base.cv, -base.ax, -base.ay);
    // the face runs from (s*T/2, H/2) to (0, H) at the ground; work in that face's skewed frame
    const s = face === 'L' ? -1 : 1;
    g.save();
    g.transform(s * T / 2, -H / 2, 0, 1, 0, H);      // u: 0 at the inner corner -> 1 at the outer corner; v: screen y
    const arch = (u0: number, u1: number, top: number) => { g.beginPath(); g.moveTo(u0, 0); g.lineTo(u0, -top); g.quadraticCurveTo((u0 + u1) / 2, -top - WH * 0.18, u1, -top); g.lineTo(u1, 0); g.closePath(); };
    arch(0.22, 0.78, WH * 0.6); g.fillStyle = '#4a3020'; g.fill();
    arch(0.27, 0.73, WH * 0.56);
    const gr = g.createLinearGradient(0, -WH, 0, 0); gr.addColorStop(0, '#b07a44'); gr.addColorStop(1, '#7a4f2a'); g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(60,35,20,0.7)'; g.lineWidth = 0.02;
    for (const u of [0.38, 0.5, 0.62]) { g.beginPath(); g.moveTo(u, 0); g.lineTo(u, -WH * 0.62); g.stroke(); }
    g.fillStyle = '#f6c94c'; g.beginPath(); g.ellipse(0.66, -WH * 0.28, 0.025, WH * 0.03, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  });
}

/** Something to fly on, drawn under a hero (anchored at the hero's feet): a broom, or a magic carpet that ripples. */
export function mount(kind: 'broom' | 'carpet', S: number, frame: number): Cached {
  return cached(`mount:${kind}:${S}:${frame}`, S * 2.2, S * 0.9, S * 1.1, S * 0.45, g => {
    const lw = Math.max(1.5, S * 0.03);
    // a soft glow underneath, so it reads as floating
    ell(g, 0, S * 0.22, S * 0.5, S * 0.12); g.fillStyle = 'rgba(190,230,255,0.35)'; g.fill();
    if (kind === 'broom') {
      g.save(); g.translate(0, -S * 0.22); g.rotate(-0.08);                       // at seat height: the hero sits astride it
      rr(g, -S * 0.75, -S * 0.06, S * 1.25, S * 0.08, S * 0.04); paint(g, '#9a6a3a', lw, 0.2, -0.3, -S * 0.06, S * 0.02);   // handle
      // bristles at the back, swishing
      const sw = [0, 0.03, 0.06, 0.03][frame] * S;
      g.beginPath(); g.moveTo(-S * 0.72, -S * 0.08); g.lineTo(-S * 1.05, -S * 0.2 + sw); g.lineTo(-S * 1.08, S * 0.12 + sw); g.lineTo(-S * 0.72, S * 0.04); g.closePath();
      paint(g, '#e0b45a', lw, 0.25, -0.3, -S * 0.2, S * 0.12);
      g.strokeStyle = 'rgba(140,90,30,0.6)'; g.lineWidth = lw * 0.6;
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-S * 0.75, -S * 0.04 + k * S * 0.025); g.lineTo(-S * 1.05, -S * 0.15 + k * S * 0.08 + sw); g.stroke(); }
      rr(g, -S * 0.76, -S * 0.09, S * 0.07, S * 0.14, S * 0.02); flat(g, '#7a3e8a', lw * 0.6);                         // a band
      g.restore();
    } else {
      // a purple carpet with gold trim, rippling at the edges
      const wave = (u: number) => Math.sin(u * 6 + frame * 1.6) * S * 0.035;
      g.beginPath();
      for (let k = 0; k <= 10; k++) { const u = k / 10, x = -S * 0.62 + u * S * 1.24; k ? g.lineTo(x, -S * 0.1 + wave(u)) : g.moveTo(x, -S * 0.1 + wave(u)); }
      for (let k = 10; k >= 0; k--) { const u = k / 10, x = -S * 0.62 + u * S * 1.24; g.lineTo(x, S * 0.1 + wave(u + 0.3)); }
      g.closePath(); paint(g, '#8a3ab8', lw, 0.25, -0.3, -S * 0.12, S * 0.12);
      g.strokeStyle = '#ffd34d'; g.lineWidth = lw * 1.1;
      g.beginPath(); for (let k = 0; k <= 10; k++) { const u = k / 10, x = -S * 0.58 + u * S * 1.16; k ? g.lineTo(x, -S * 0.06 + wave(u)) : g.moveTo(x, -S * 0.06 + wave(u)); } g.stroke();
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(sx * S * 0.62, -S * 0.06 + k * S * 0.06); g.lineTo(sx * S * 0.7, -S * 0.04 + k * S * 0.06 + wave(k)); g.strokeStyle = '#ffd34d'; g.lineWidth = lw * 0.7; g.stroke(); }   // tassels
      ell(g, 0, 0, S * 0.12, S * 0.05); g.fillStyle = 'rgba(255,211,77,0.7)'; g.fill();
    }
  });
}

/** A baby dragon (a dragonkin hero in dragon form), about S tall, facing right, anchored at the feet (it hovers:
 *  the view lifts it). frame 0..3 flaps the wings. Scales in the hero's colour, with a cream belly. */
/** A dragonkin's wings, drawn behind the hero: folded when walking, spread and flapping when flying.
 *  frame 0..3 is the flap; anchor at the feet like a hero sprite (facing right). */
export function dragonWings(color: HeroColor, S: number, frame: number, open: boolean): Cached {
  return cached(`dwings:${color}:${S}:${frame}:${open ? 1 : 0}`, S * 2.6, S * 2.4, S * 1.3, S * 1.9, g => {
    const lw = Math.max(1.5, S * 0.035);
    const base = HERO_COLORS[color], dark = 'rgba(40,20,10,0.75)';
    // up = how high the wing tips are (a flap goes up and down); folded wings sit tucked up behind the shoulders
    const up = open ? [1, 0.6, 0.15, 0.6][frame] : 0.75;
    for (const side of [-1, 1] as const) {               // -1: the far wing (smaller, darker), drawn first
      const k = side < 0 ? 0.85 : 1;
      const rx = -S * 0.08 + side * S * 0.05, ry = -S * 0.66;           // the shoulders
      const reach = S * (open ? 0.95 : 0.55) * k;                        // how far back
      const tipX = rx - reach, tipY = ry - S * (0.25 + up * 0.7) * k;    // the top claw
      const elbowX = rx - reach * 0.35, elbowY = tipY - S * 0.12 * k;
      // three finger tips along the bottom edge, scalloped between
      const f1 = { x: tipX + reach * 0.05, y: ry + S * (open ? 0.05 : -0.05) };
      const f2 = { x: rx - reach * 0.55, y: ry + S * (open ? 0.12 : 0.02) };
      const f3 = { x: rx - reach * 0.15, y: ry + S * 0.08 };
      g.beginPath(); g.moveTo(rx, ry);
      g.quadraticCurveTo(elbowX, elbowY, tipX, tipY);
      g.quadraticCurveTo(tipX + reach * 0.12, (tipY + f1.y) / 2, f1.x, f1.y);
      g.quadraticCurveTo((f1.x + f2.x) / 2, (f1.y + f2.y) / 2 - S * 0.14, f2.x, f2.y);
      g.quadraticCurveTo((f2.x + f3.x) / 2, (f2.y + f3.y) / 2 - S * 0.12, f3.x, f3.y);
      g.quadraticCurveTo(rx - S * 0.02, ry + S * 0.02, rx, ry);
      g.closePath();
      paint(g, base, lw, side < 0 ? -0.05 : 0.3, side < 0 ? -0.5 : -0.2, tipY, ry + S * 0.15);
      g.strokeStyle = dark; g.lineWidth = lw * 1.2;
      g.beginPath(); g.moveTo(rx, ry); g.quadraticCurveTo(elbowX, elbowY, tipX, tipY); g.stroke();       // the arm bone
      g.lineWidth = lw * 0.75;
      for (const f of [f1, f2, f3]) { g.beginPath(); g.moveTo(elbowX, elbowY + S * 0.05); g.lineTo(f.x, f.y); g.stroke(); }   // finger bones
      ell(g, tipX, tipY, S * 0.045, S * 0.045); g.fillStyle = '#f2e6c8'; g.fill(); g.strokeStyle = dark; g.lineWidth = lw * 0.6; g.stroke();
    }
  });
}

export function babyDragon(color: HeroColor, S: number, frame: number): Cached {
  return cached(`bdragon:${color}:${S}:${frame}`, S * 2.0, S * 1.95, S * 1.0, S * 1.7, g => {
    const lw = Math.max(1.5, S * 0.03);
    const base = HERO_COLORS[color], dark = shade(base, -0.3), belly = '#fbe6b8';
    const flap = [0, 0.5, 1, 0.5][frame];
    // wings behind the body
    for (const [side, lift0] of [[-1, 0.1], [1, 0]] as const) {
      const wx = side * S * 0.12, wy = -S * 0.7, span = S * (0.55 - lift0 * 0.2), up = S * (0.15 + flap * 0.45);
      g.beginPath(); g.moveTo(wx, wy);
      g.quadraticCurveTo(wx - S * 0.15, wy - up - S * 0.25, wx - span * 0.8, wy - up);
      g.lineTo(wx - span * 0.65, wy - up * 0.35); g.lineTo(wx - span * 0.45, wy - up * 0.55);
      g.lineTo(wx - span * 0.3, wy - up * 0.1); g.closePath();
      paint(g, base, lw, side < 0 ? 0.05 : 0.3, side < 0 ? -0.45 : -0.2, wy - up - S * 0.2, wy);     // the far wing a shade darker
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = lw * 0.6;
      g.beginPath(); g.moveTo(wx, wy); g.lineTo(wx - span * 0.65, wy - up * 0.35); g.moveTo(wx, wy); g.lineTo(wx - span * 0.45, wy - up * 0.55); g.stroke();
    }
    // tail curling behind, with a little arrow tip
    g.beginPath(); g.moveTo(-S * 0.15, -S * 0.3); g.quadraticCurveTo(-S * 0.6, -S * 0.25, -S * 0.62, -S * 0.55);
    g.lineWidth = S * 0.11; g.lineCap = 'round'; g.strokeStyle = dark; g.stroke(); g.lineWidth = S * 0.08; g.strokeStyle = base; g.stroke();
    poly(g, [-S * 0.62, -S * 0.72, -S * 0.72, -S * 0.52, -S * 0.52, -S * 0.55]); flat(g, dark, lw * 0.6);
    // little feet
    for (const fx of [-S * 0.12, S * 0.14]) { ell(g, fx, -S * 0.04, S * 0.1, S * 0.06); flat(g, dark, lw); }
    // round body and belly
    ell(g, 0, -S * 0.36, S * 0.3, S * 0.3); paint(g, base, lw, 0.3, -0.3, -S * 0.66, -S * 0.06);
    ell(g, S * 0.06, -S * 0.32, S * 0.17, S * 0.21); g.fillStyle = belly; g.fill();
    g.strokeStyle = 'rgba(180,140,80,0.5)'; g.lineWidth = lw * 0.5;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(-S * 0.06, -S * (0.2 + k * 0.1)); g.lineTo(S * 0.18, -S * (0.2 + k * 0.1)); g.stroke(); }
    // stubby arms
    ell(g, S * 0.25, -S * 0.38, S * 0.07, S * 0.05); flat(g, base, lw * 0.8);
    // the big head
    const hx = S * 0.12, hy = -S * 0.86, hr = S * 0.3;
    ell(g, hx, hy, hr * 1.05, hr * 0.92); paint(g, base, lw, 0.3, -0.3, hy - hr, hy + hr);
    ell(g, hx + hr * 0.75, hy + hr * 0.25, hr * 0.42, hr * 0.32); paint(g, base, lw, 0.25, -0.3, hy, hy + hr * 0.6);   // snout
    ell(g, hx + hr * 0.95, hy + hr * 0.12, hr * 0.05, hr * 0.04); g.fillStyle = dark; g.fill();                       // nostril
    // horns and a little crest
    for (const [ox, k] of [[-0.35, 1], [0.15, 0.85]] as const) { poly(g, [hx + hr * ox, hy - hr * 0.75, hx + hr * (ox - 0.15), hy - hr * (1.3 * k + 0.2), hx + hr * (ox + 0.2), hy - hr * 0.8]); paint(g, '#f2e6c8', lw * 0.7, 0.2, -0.2, hy - hr * 1.5, hy - hr * 0.7); }
    for (let k = 0; k < 3; k++) { poly(g, [hx - hr * (0.7 + k * 0.15), hy - hr * (0.45 - k * 0.3), hx - hr * (1.05 + k * 0.12), hy - hr * (0.35 - k * 0.32), hx - hr * (0.78 + k * 0.15), hy - hr * (0.2 - k * 0.3)]); flat(g, dark); }
    // big shiny eye and a happy mouth
    ell(g, hx + hr * 0.2, hy - hr * 0.1, hr * 0.26, hr * 0.3); g.fillStyle = '#ffffff'; g.fill();
    ell(g, hx + hr * 0.27, hy - hr * 0.05, hr * 0.15, hr * 0.2); g.fillStyle = '#2b2140'; g.fill();
    ell(g, hx + hr * 0.22, hy - hr * 0.15, hr * 0.06, hr * 0.07); g.fillStyle = '#ffffff'; g.fill();
    g.strokeStyle = dark; g.lineWidth = lw * 0.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(hx + hr * 0.55, hy + hr * 0.4); g.quadraticCurveTo(hx + hr * 0.8, hy + hr * 0.55, hx + hr * 1.05, hy + hr * 0.38); g.stroke();
    ell(g, hx + hr * 0.25, hy + hr * 0.35, hr * 0.12, hr * 0.07); g.fillStyle = 'rgba(255,120,150,0.45)'; g.fill();   // blush
  });
}

/** A cactus (desert pillars), anchored at the ground centre of its tile. */
export function cactus(T: number, variant: number) {
  return cached(`cactus:${variant % 4}:${T}`, T * 1.0, T * 1.4, T * 0.5, T * 1.25, g => {
    const r = rng(variant * 17 + 9), lw = Math.max(1.5, T * 0.012);
    ell(g, 0, 0, T * 0.26, T * 0.11); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fill();
    const green = ['#4f9a4a', '#5aa652', '#468f44'][variant % 3];
    const trunkH = T * (0.9 + r() * 0.25), tw = T * 0.11;
    const limb = (x0: number, y0: number, dir: number, len: number, up: number) => {
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + dir * len, y0); g.lineTo(x0 + dir * len, y0 - up);
      g.lineWidth = tw * 1.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = shade(green, -0.25); g.stroke();
      g.lineWidth = tw * 1.1; g.strokeStyle = green; g.stroke();
    };
    if (variant % 4 !== 3) limb(0, -trunkH * 0.45, -1, T * 0.16, T * 0.22);
    if (variant % 2 === 0) limb(0, -trunkH * 0.6, 1, T * 0.14, T * 0.18);
    rr(g, -tw, -trunkH, tw * 2, trunkH, tw); paint(g, green, lw, 0.3, -0.35, -trunkH, 0);
    g.strokeStyle = 'rgba(30,70,30,0.45)'; g.lineWidth = Math.max(1, T / 120);
    for (const x of [-tw * 0.45, 0, tw * 0.45]) { g.beginPath(); g.moveTo(x, -trunkH + tw); g.lineTo(x, -T * 0.04); g.stroke(); }
    g.fillStyle = 'rgba(255,255,230,0.8)';
    for (let i = 0; i < 10; i++) { const y = -trunkH * (0.1 + r() * 0.8), x = (r() - 0.5) * tw * 1.8; g.fillRect(x, y, Math.max(1, T / 140), Math.max(1, T / 140)); }
    if (variant % 3 === 0) { ell(g, 0, -trunkH - T * 0.02, T * 0.045, T * 0.035); flat(g, '#ff7aa8', lw * 0.6); ell(g, 0, -trunkH - T * 0.02, T * 0.015, T * 0.012); g.fillStyle = '#ffe066'; g.fill(); }
  });
}

/** A snowy pine (mountain pillars and tree lines), anchored at the ground centre of its tile. */
export function pine(T: number, variant: number, low: boolean) {
  const s = low ? 0.55 : 1;
  return cached(`pine:${variant % 4}:${T}:${low}`, T * 1.1, T * 1.7 * s + T * 0.3, T * 0.55, T * 1.7 * s, g => {
    const r = rng(variant * 29 + 7), lw = Math.max(1.5, T * 0.012);
    ell(g, 0, 0, T * 0.3, T * 0.13); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fill();
    rr(g, -T * 0.05, -T * 0.25 * s, T * 0.1, T * 0.25 * s, T * 0.02); paint(g, '#7a4e2a', lw, 0.15, -0.3, -T * 0.25 * s, 0);
    const greens = ['#2f6f4a', '#2a6442', '#357a52'];
    for (let k = 0; k < 3; k++) {
      const y0 = -T * (0.2 + k * 0.42) * s, wdt = T * (0.42 - k * 0.1) * (0.9 + r() * 0.2), ht = T * 0.62 * s;
      g.beginPath(); g.moveTo(-wdt, y0); g.lineTo(0, y0 - ht); g.lineTo(wdt, y0); g.quadraticCurveTo(0, y0 + T * 0.06, -wdt, y0); g.closePath();
      paint(g, greens[(variant + k) % 3], lw, 0.25, -0.3, y0 - ht, y0);
      // snow on the branches
      g.beginPath(); g.moveTo(-wdt * 0.55, y0 - ht * 0.42); g.lineTo(0, y0 - ht); g.lineTo(wdt * 0.6, y0 - ht * 0.4);
      g.quadraticCurveTo(wdt * 0.1, y0 - ht * 0.28, -wdt * 0.55, y0 - ht * 0.42); g.closePath(); g.fillStyle = 'rgba(245,248,255,0.92)'; g.fill();
    }
  });
}

/** A tree (forest walls), anchored at the ground centre of its tile. */
export function tree(T: number, variant: number, low: boolean) {
  const s = low ? 0.55 : 1;
  return cached(`tree:${variant % 4}:${T}:${low}`, T * 1.3, T * 1.5 * s + T * 0.3, T * 0.65, T * 1.5 * s, g => {
    const r = rng(variant * 13 + 1);
    ell(g, 0, 0, T * 0.32, T * 0.14); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fill();
    if (!low) { rr(g, -T * 0.06, -T * 0.45, T * 0.12, T * 0.45, T * 0.03); paint(g, '#8a5a2e', T * 0.012, 0.15, -0.3, -T * 0.45, 0); }
    const greens = ['#4fae57', '#3f9a4c', '#5cbf63', '#43a34f'];
    const cy = low ? -T * 0.2 : -T * 0.85, rad = T * (low ? 0.3 : 0.42);
    const blobs = [[0, 0, 1], [-0.45, 0.25, 0.7], [0.45, 0.22, 0.72], [-0.1, -0.4, 0.75], [0.3, -0.3, 0.6]];
    for (const [bx, by, br] of blobs) {
      ell(g, bx * rad, cy + by * rad, rad * br * 0.75, rad * br * 0.7);
      paint(g, greens[Math.floor(r() * greens.length)], T * 0.012, 0.25, -0.3, cy - rad, cy + rad);
    }
    for (let i = 0; i < 4; i++) shine(g, (r() - 0.6) * rad, cy - rad * (0.2 + r() * 0.4), rad * 0.12, rad * 0.07, 0.25);
    if (variant % 4 === 1 && !low) for (let i = 0; i < 3; i++) { ell(g, (r() - 0.5) * rad * 1.2, cy + (r() - 0.3) * rad, T * 0.025, T * 0.025); flat(g, '#e8484f', T * 0.006); }
  });
}

// ------------------------------------------------------------------ floor things

export function plate(T: number, pressed: boolean) {
  const H = T / 2;
  return cached(`plate:${T}:${pressed}`, T, H, T / 2, H / 2, g => {
    poly(g, [0, -H * 0.36, T * 0.36, 0, 0, H * 0.36, -T * 0.36, 0]); g.fillStyle = pressed ? '#3fa84a' : '#4b4664'; g.fill();
    poly(g, [0, -H * 0.3 + (pressed ? H * 0.06 : 0), T * 0.3, pressed ? H * 0.06 : -H * 0.03, 0, H * 0.3, -T * 0.3, pressed ? H * 0.06 : -H * 0.03]);
    g.fillStyle = pressed ? '#7fe07f' : '#b8b2cc'; g.fill();
    g.strokeStyle = 'rgba(30,20,40,0.6)'; g.lineWidth = Math.max(1, T / 90); g.stroke();
    ell(g, 0, pressed ? H * 0.05 : -H * 0.02, T * 0.06, H * 0.06); g.fillStyle = pressed ? '#ffffff' : '#8d87a8'; g.fill();
  });
}
export function trapTile(T: number, fired: boolean) {
  const H = T / 2;
  return cached(`trap:${T}:${fired}`, T, H * 2, T / 2, H * 1.5, g => {
    if (!fired) {
      poly(g, [0, -H * 0.3, T * 0.3, 0, 0, H * 0.3, -T * 0.3, 0]);
      g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = Math.max(1, T / 120); g.stroke();
      return;
    }
    poly(g, [0, -H * 0.35, T * 0.35, 0, 0, H * 0.35, -T * 0.35, 0]); g.fillStyle = '#3a3550'; g.fill();
    for (const [x, y] of [[0, -0.18], [-0.16, 0], [0.16, 0], [0, 0.18], [0, 0]]) {
      const sx = x * T, sy = y * H;
      poly(g, [sx - T * 0.03, sy, sx, sy - T * 0.14, sx + T * 0.03, sy]);
      const gr = g.createLinearGradient(0, sy - T * 0.14, 0, sy); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#8d93a6');
      g.fillStyle = gr; g.fill();
    }
  });
}
export function puddle(T: number, eye: number) {
  return cached(`puddle:${T}:${eye}`, T * 0.8, T * 0.7, T * 0.4, T * 0.5, g => {
    ell(g, 0, 0, T * 0.3, T * 0.11); g.fillStyle = '#3c7bd0'; g.fill();
    ell(g, -T * 0.06, -T * 0.02, T * 0.12, T * 0.04); g.fillStyle = 'rgba(160,210,255,0.6)'; g.fill();
    if (!eye) return;
    const top = eye === 1 ? -T * 0.14 : -T * 0.34;
    g.strokeStyle = '#4fbf5a'; g.lineWidth = T * 0.04; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(T * 0.04, top / 2, 0, top); g.stroke();
    ell(g, 0, top, T * 0.07, T * 0.07); paint(g, '#ffffff', T * 0.01, 0, -0.1, top - T * 0.07, top + T * 0.07);
    if (eye === 3) { g.strokeStyle = INK; g.lineWidth = T * 0.012; g.beginPath(); g.moveTo(-T * 0.05, top); g.lineTo(T * 0.05, top); g.stroke(); }
    else { ell(g, T * 0.015, top + T * 0.01, T * 0.03, T * 0.035); g.fillStyle = INK; g.fill(); shine(g, T * 0.025, top - T * 0.005, T * 0.01, T * 0.01, 0.9); }
  });
}

// ------------------------------------------------------------------ props (standing things), anchored at ground centre

export function prop(kind: PropKind | 'lever' | 'block', T: number, state: boolean, frame: number): Cached {
  const f = frame % 4;
  const animated = kind === 'campfire' || kind === 'torch';
  return cached(`prop:${kind}:${T}:${state}:${animated ? f : 0}`, T * 1.1, T * 1.3, T * 0.55, T * 1.05, g => {
    const lw = Math.max(1.5, T * 0.014);
    const shadow = (rx = 0.26) => { ell(g, 0, 0, T * rx, T * rx * 0.42); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fill(); };
    switch (kind) {
      case 'chest': {
        shadow(0.3);
        const w = T * 0.5, h = T * 0.26, y = -h;
        rr(g, -w / 2, y, w, h, T * 0.03); paint(g, '#a86a36', lw, 0.15, -0.25, y, 0);
        for (const x of [-w * 0.3, w * 0.3]) { g.fillStyle = '#d8b04a'; g.fillRect(x - T * 0.015, y, T * 0.03, h); }
        if (state) {                               // opened and looted: lid thrown back, nothing left inside
          rr(g, -w / 2, y - T * 0.2, w, T * 0.14, T * 0.03); paint(g, '#8a5428', lw, 0.1, -0.2, y - T * 0.2, y - T * 0.06);
          ell(g, 0, y + T * 0.01, w * 0.44, T * 0.055); g.fillStyle = '#2a170b'; g.fill();          // the dark, empty inside
          ell(g, 0, y + T * 0.025, w * 0.36, T * 0.03); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fill();
          g.strokeStyle = 'rgba(220,220,230,0.35)'; g.lineWidth = Math.max(1, T / 160);               // a wisp of cobweb
          g.beginPath(); g.moveTo(-w * 0.38, y - T * 0.005); g.quadraticCurveTo(-w * 0.28, y + T * 0.015, -w * 0.22, y - T * 0.005); g.stroke();
        } else {
          g.beginPath(); g.moveTo(-w / 2, y); g.quadraticCurveTo(0, y - T * 0.16, w / 2, y); g.closePath(); paint(g, '#b8783e', lw, 0.25, -0.1, y - T * 0.12, y);
          rr(g, -T * 0.035, y - T * 0.02, T * 0.07, T * 0.08, T * 0.015); flat(g, '#f6c94c', lw * 0.7);
        }
        break;
      }
      case 'barrel': {
        shadow(0.22);
        const w = T * 0.36, h = T * 0.46;
        g.beginPath(); g.moveTo(-w * 0.42, 0); g.quadraticCurveTo(-w * 0.62, -h / 2, -w * 0.42, -h); g.lineTo(w * 0.42, -h); g.quadraticCurveTo(w * 0.62, -h / 2, w * 0.42, 0); g.closePath();
        paint(g, '#a8703c', lw, 0.2, -0.3, -h, 0);
        for (const y of [-h * 0.2, -h * 0.8]) { g.strokeStyle = '#5a4030'; g.lineWidth = T * 0.03; g.beginPath(); g.moveTo(-w * 0.5, y); g.quadraticCurveTo(0, y + T * 0.02, w * 0.5, y); g.stroke(); }
        ell(g, 0, -h, w * 0.42, T * 0.05); flat(g, '#c89060', lw * 0.7);
        break;
      }
      case 'crate': {
        shadow(0.28);
        const s = T * 0.2;                         // a little iso cube
        poly(g, [-s * 1.4, -s * 0.7, 0, 0, 0, -s * 1.8, -s * 1.4, -s * 2.5]); flat(g, '#b8803e', lw);
        poly(g, [0, 0, s * 1.4, -s * 0.7, s * 1.4, -s * 2.5, 0, -s * 1.8]); flat(g, '#9a6a32', lw);
        poly(g, [0, -s * 1.8, s * 1.4, -s * 2.5, 0, -s * 3.2, -s * 1.4, -s * 2.5]); flat(g, '#d9a560', lw);
        g.strokeStyle = '#6b4223'; g.lineWidth = lw * 1.4;
        g.beginPath(); g.moveTo(-s * 1.4, -s * 0.7); g.lineTo(0, -s * 1.8); g.moveTo(0, 0); g.lineTo(s * 1.4, -s * 2.5); g.stroke();
        break;
      }
      case 'pot': {
        shadow(0.2);
        const h = T * 0.36;
        g.beginPath(); g.moveTo(-T * 0.08, -h); g.quadraticCurveTo(-T * 0.26, -h * 0.55, -T * 0.12, 0); g.lineTo(T * 0.12, 0); g.quadraticCurveTo(T * 0.26, -h * 0.55, T * 0.08, -h); g.closePath();
        paint(g, '#d9774a', lw, 0.25, -0.3, -h, 0);
        g.strokeStyle = '#f6c94c'; g.lineWidth = T * 0.02; g.beginPath(); g.moveTo(-T * 0.18, -h * 0.5); g.quadraticCurveTo(0, -h * 0.42, T * 0.18, -h * 0.5); g.stroke();
        ell(g, 0, -h, T * 0.09, T * 0.03); flat(g, '#8a3a22', lw * 0.7);
        shine(g, -T * 0.08, -h * 0.65, T * 0.025, T * 0.05, 0.4);
        break;
      }
      case 'mushroom': {
        shadow(0.14);
        rr(g, -T * 0.035, -T * 0.16, T * 0.07, T * 0.16, T * 0.03); paint(g, '#f3e6cf', lw, 0.1, -0.2, -T * 0.16, 0);
        g.beginPath(); g.ellipse(0, -T * 0.16, T * 0.14, T * 0.1, 0, Math.PI, 0); g.closePath(); paint(g, '#e8484f', lw, 0.25, -0.2, -T * 0.26, -T * 0.16);
        for (const [x, y] of [[-0.06, -0.2], [0.05, -0.22], [0.0, -0.18]]) { ell(g, x * T, y * T, T * 0.018, T * 0.013); g.fillStyle = '#fff'; g.fill(); }
        break;
      }
      case 'bush': {
        shadow(0.28);
        for (const [x, y, r] of [[-0.12, -0.14, 0.16], [0.12, -0.15, 0.15], [0, -0.26, 0.16], [0, -0.1, 0.16]]) {
          ell(g, x * T, y * T, r * T, r * T * 0.9); paint(g, '#4fa856', lw, 0.25, -0.25, (y - r) * T, (y + r) * T);
        }
        for (const [x, y] of [[-0.12, -0.2], [0.1, -0.12], [0.03, -0.3]]) { ell(g, x * T, y * T, T * 0.025, T * 0.025); flat(g, '#ff6b8a'); }
        break;
      }
      case 'torch': {
        rr(g, -T * 0.025, -T * 0.42, T * 0.05, T * 0.42, T * 0.02); paint(g, '#6b4223', lw, 0.2, -0.2, -T * 0.42, 0);
        flame(g, 0, -T * 0.44, T * 0.11, f);
        break;
      }
      case 'campfire': {
        shadow(0.32);
        for (const a of [-0.5, 0.5, 0]) { g.save(); g.rotate(a); rr(g, -T * 0.24, -T * 0.05, T * 0.48, T * 0.07, T * 0.03); paint(g, '#7a4a22', lw, 0.2, -0.3, -T * 0.05, T * 0.02); g.restore(); }
        for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; ell(g, Math.cos(a) * T * 0.27, Math.sin(a) * T * 0.11, T * 0.05, T * 0.035); flat(g, '#8d93a6', lw * 0.6); }
        flame(g, 0, -T * 0.04, T * 0.24, f);
        break;
      }
      case 'lever': {
        rr(g, -T * 0.12, -T * 0.08, T * 0.24, T * 0.1, T * 0.02); paint(g, '#6b6980', lw, 0.2, -0.2, -T * 0.08, T * 0.02);
        const a = state ? 0.6 : -0.6;
        g.save(); g.translate(0, -T * 0.06); g.rotate(a);
        rr(g, -T * 0.015, -T * 0.3, T * 0.03, T * 0.3, T * 0.015); paint(g, '#8a5a2e', lw, 0.2, -0.2, -T * 0.3, 0);
        ell(g, 0, -T * 0.32, T * 0.045, T * 0.045); flat(g, state ? '#5fdc5f' : '#e8484f', lw);
        g.restore();
        break;
      }
      case 'rubble': {
        shadow(0.34);
        const rr2 = rng(7);
        const stones: [number, number, number][] = [];
        for (let i = 0; i < 9; i++) stones.push([(rr2() - 0.5) * T * 0.5, -rr2() * T * 0.08, T * (0.05 + rr2() * 0.06)]);
        stones.sort((a, b) => a[1] - b[1]);
        for (const [x, y, rad] of stones) {
          g.beginPath(); g.ellipse(x, y - rad * 0.6, rad * 1.2, rad * 0.9, rr2() * 0.6, 0, Math.PI * 2);
          paint(g, rr2() < 0.3 ? '#a0705a' : '#8d8a9c', lw * 0.8, 0.25, -0.3, y - rad * 1.5, y);
        }
        rr(g, -T * 0.12, -T * 0.2, T * 0.16, T * 0.07, T * 0.01); paint(g, '#9a6a4a', lw * 0.8, 0.2, -0.2, -T * 0.2, -T * 0.13);   // a broken brick on top
        break;
      }
      case 'block': {
        shadow(0.32);
        const s = T * 0.24;
        poly(g, [-s * 1.4, -s * 0.7, 0, 0, 0, -s * 1.8, -s * 1.4, -s * 2.5]); flat(g, '#7d8296', lw);
        poly(g, [0, 0, s * 1.4, -s * 0.7, s * 1.4, -s * 2.5, 0, -s * 1.8]); flat(g, '#666a7e', lw);
        poly(g, [0, -s * 1.8, s * 1.4, -s * 2.5, 0, -s * 3.2, -s * 1.4, -s * 2.5]); flat(g, '#a9adbf', lw);
        break;
      }
    }
  });
}

function flame(g: C2, x: number, y: number, r: number, f: number) {
  const wob = [0, 0.06, -0.04, 0.03][f] * r;
  const glow = g.createRadialGradient(x, y - r * 0.5, 0, x, y - r * 0.5, r * 2.2);
  glow.addColorStop(0, 'rgba(255,200,80,0.45)'); glow.addColorStop(1, 'rgba(255,150,40,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(x, y - r * 0.5, r * 2.2, 0, Math.PI * 2); g.fill();
  const layer = (s: number, col: string) => {
    g.beginPath(); g.moveTo(x - r * s, y);
    g.quadraticCurveTo(x - r * s * 1.1, y - r * s * 1.2, x + wob, y - r * s * 2.2);
    g.quadraticCurveTo(x + r * s * 1.1, y - r * s * 1.2, x + r * s, y);
    g.closePath(); g.fillStyle = col; g.fill();
  };
  layer(1, '#ff6a2a'); layer(0.7, '#ffa43a'); layer(0.4, '#fff0a0');
}

/** The puzzle gate: iron bars, anchored at the ground centre of its tile. Drawn across the room's x line. */
export function gate(T: number, open: boolean) {
  return cached(`gate:${T}:${open}`, T * 1.2, T * 1.6, T * 0.6, T * 1.3, g => {
    const H = T / 2, WH = T * 0.95, lw = Math.max(1.5, T * 0.014);
    // posts at the two ends of the tile edge (runs along y in the world: screen direction (-1, 0.5))
    const ends = [[T / 4, -H / 4], [-T / 4, H / 4]];
    for (const [x, y] of ends) { rr(g, x - T * 0.035, y - WH, T * 0.07, WH, T * 0.02); paint(g, '#6b6980', lw, 0.25, -0.2, y - WH, y); }
    const drop = open ? WH * 0.85 : 0;
    g.strokeStyle = '#8d93a6'; g.lineWidth = T * 0.03;
    for (let i = 1; i < 6; i++) {
      const k = i / 6, x = T / 4 - (T / 2) * k, y = -H / 4 + (H / 2) * k;
      g.beginPath(); g.moveTo(x, y - WH + 2); g.lineTo(x, y - drop - T * 0.02); g.stroke();
    }
    g.strokeStyle = '#5a5470'; g.lineWidth = T * 0.035;
    for (const lift of [WH * 0.2, WH * 0.7]) {
      if (lift < drop) continue;
      g.beginPath(); g.moveTo(T / 4, -H / 4 - lift); g.lineTo(-T / 4, H / 4 - lift); g.stroke();
    }
  });
}

// ------------------------------------------------------------------ characters

export interface Look { cls: HeroClass; color: HeroColor; kind: HeroKind; gear: Gear; }

const SKIN: Record<HeroKind, string> = { human: '#f6c7a0', halfling: '#f2bf96', elf: '#f8d6b8', orc: '#86c96a', dragonkin: '#4fc0a2', mermaid: '#f6c7a0' };
const HAIR: Record<HeroKind, string> = { human: '#7a4a2a', halfling: '#9a5a2a', elf: '#f2d97a', orc: '#2a2a2a', dragonkin: '#2f8a72', mermaid: '#e8484f' };

/** A hero, about S tall, facing right, anchored at the feet. frame: 0..3 walk cycle. */
export function hero(look: Look, S: number, frame: number, pose: '' | 'cheer' = ''): Cached {
  const key = `hero:${look.cls}:${look.color}:${look.kind}:${JSON.stringify(look.gear)}:${Math.round(S)}:${frame % 4}:${pose}`;
  return cached(key, S * 1.6, S * 1.45, S * 0.8, S * 1.25, g => drawHero(g, look, S, frame % 4, pose));
}

function drawHero(g: C2, L: Look, S: number, f: number, pose: string) {
  const c = HERO_COLORS[L.color], skin = SKIN[L.kind], hair = HAIR[L.kind];
  const lw = Math.max(1.5, S * 0.022);
  const small = L.kind === 'halfling' ? 0.88 : 1;
  g.scale(small, small);
  const step = [0, 1, 0, -1][f];
  const robe = L.cls === 'wizard' || L.cls === 'healer';
  const shirt = L.gear.shirt ? ITEM.get(L.gear.shirt) : undefined;
  const cape = shirt && shirt.id.endsWith('cape') ? shirt : undefined;
  const pads = shirt && ['pads', 'spiky', 'golden-pads'].includes(shirt.id) ? shirt : undefined;
  const tunic = shirt && !cape && !pads ? shirt : undefined;
  const headY = -S * 0.66, headR = S * 0.27;

  // Cape (behind)
  if (cape) {
    g.beginPath(); g.moveTo(-S * 0.14, -S * 0.5);
    g.quadraticCurveTo(-S * 0.3 - step * S * 0.03, -S * 0.2, -S * 0.26 - step * S * 0.04, -S * 0.02);
    g.lineTo(S * 0.12, -S * 0.04); g.lineTo(S * 0.12, -S * 0.5); g.closePath();
    paint(g, cape.color, lw, 0.15, -0.3, -S * 0.5, 0);
  }
  // Dragonkin tail
  if (L.kind === 'dragonkin') {
    g.beginPath(); g.moveTo(-S * 0.1, -S * 0.16); g.quadraticCurveTo(-S * 0.38, -S * 0.12, -S * 0.42, -S * 0.3 - step * S * 0.02);
    g.lineWidth = S * 0.07; g.strokeStyle = shade(skin, -0.1); g.stroke();
    poly(g, [-S * 0.47, -S * 0.34, -S * 0.36, -S * 0.32, -S * 0.42, -S * 0.24]); flat(g, '#f2e6c8');
  }
  // Legs (or tail)
  if (L.kind === 'mermaid') {
    g.beginPath(); g.moveTo(-S * 0.12, -S * 0.3); g.quadraticCurveTo(-S * 0.16, -S * 0.08, 0, -S * 0.04); g.quadraticCurveTo(S * 0.16, -S * 0.08, S * 0.12, -S * 0.3); g.closePath();
    paint(g, '#2fbfb0', lw, 0.25, -0.25, -S * 0.3, 0);
    poly(g, [0, -S * 0.05, -S * 0.16, S * 0.02, -S * 0.04, -S * 0.01, 0, S * 0.03, S * 0.04, -S * 0.01, S * 0.16, S * 0.02]); paint(g, '#1f9a8e', lw, 0.2, -0.2, -S * 0.05, S * 0.03);
    for (let i = 0; i < 3; i++) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = lw * 0.6; g.beginPath(); g.arc(0, -S * 0.22 + i * S * 0.05, S * 0.05, 0.3, Math.PI - 0.3); g.stroke(); }
  } else if (!robe) {
    const shoes = L.gear.shoes ? ITEM.get(L.gear.shoes)?.color : undefined;
    for (const side of [-1, 1]) {
      const x = side * S * 0.07, lift = side === 1 ? Math.max(0, step) : Math.max(0, -step);
      rr(g, x - S * 0.045, -S * 0.2 - lift * S * 0.03, S * 0.09, S * 0.17, S * 0.03); paint(g, L.cls === 'thief' ? '#3a3450' : '#5a4a6a', lw, 0.15, -0.2, -S * 0.2, 0);
      ell(g, x + S * 0.02, -S * 0.03 - lift * S * 0.03, S * (L.kind === 'halfling' ? 0.075 : 0.06), S * 0.04); paint(g, shoes || (L.kind === 'halfling' ? skin : '#5a3a28'), lw, 0.2, -0.2, -S * 0.07, 0);
    }
  }
  // Body
  const bodyTop = -S * 0.5, bodyBot = robe ? -S * 0.02 : -S * 0.17;
  g.beginPath();
  g.moveTo(-S * 0.13, bodyTop); g.lineTo(S * 0.13, bodyTop);
  g.quadraticCurveTo(S * (robe ? 0.24 : 0.17), (bodyTop + bodyBot) / 2, S * (robe ? 0.2 : 0.15), bodyBot);
  g.lineTo(-S * (robe ? 0.2 : 0.15), bodyBot);
  g.quadraticCurveTo(-S * (robe ? 0.24 : 0.17), (bodyTop + bodyBot) / 2, -S * 0.13, bodyTop);
  g.closePath();
  const bodyCol = tunic ? tunic.color : L.cls === 'paladin' ? '#f6d470' : L.cls === 'thief' ? '#4a4260' : L.cls === 'barbarian' ? '#8a6a4a' : c;
  paint(g, bodyCol, lw, 0.25, -0.3, bodyTop, bodyBot);
  if (tunic?.id === 'knight-shirt') { g.save(); g.clip(); g.strokeStyle = 'rgba(80,90,110,0.5)'; g.lineWidth = lw * 0.5; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(-S * 0.2 + (i % 4) * S * 0.12, bodyTop + S * 0.05 + Math.floor(i / 4) * S * 0.12, S * 0.05, 0, Math.PI); g.stroke(); } g.restore(); }
  if (tunic?.id === 'rags') for (const [px, py, col] of [[-0.06, -0.4, '#c9b48a'], [0.07, -0.32, '#6a5a48']] as [number, number, string][]) { rr(g, px * S, py * S, S * 0.07, S * 0.06, 2); flat(g, col, lw * 0.5); }
  if (L.cls === 'barbarian') { rr(g, -S * 0.16, -S * 0.25, S * 0.32, S * 0.06, S * 0.02); flat(g, c, lw * 0.7); }     // a coloured sash
  else { rr(g, -S * 0.15, -S * 0.27, S * 0.3, S * 0.045, S * 0.02); flat(g, shade(bodyCol, -0.35)); }            // belt
  if (L.cls === 'paladin') { ell(g, 0, -S * 0.38, S * 0.06, S * 0.07); flat(g, c, lw * 0.6); shine(g, -S * 0.06, -S * 0.44, S * 0.03, S * 0.05, 0.6); }
  if (L.cls === 'healer') { rr(g, -S * 0.02, -S * 0.44, S * 0.04, S * 0.12, 2); flat(g, '#fff'); rr(g, -S * 0.06, -S * 0.4, S * 0.12, S * 0.04, 2); flat(g, '#fff'); }
  // Trinket
  const trink = L.gear.trinket ? ITEM.get(L.gear.trinket) : undefined;
  if (trink) { g.strokeStyle = '#d8b04a'; g.lineWidth = lw * 0.6; g.beginPath(); g.arc(0, -S * 0.5, S * 0.07, 0.4, Math.PI - 0.4); g.stroke(); ell(g, 0, -S * 0.42, S * 0.025, S * 0.025); flat(g, trink.color, lw * 0.5); }
  // Arms
  const armCol = L.cls === 'barbarian' ? skin : shade(bodyCol, -0.08);
  for (const side of [-1, 1]) {
    const swing = side * step * S * 0.02;
    const ax = side * S * 0.17, ay = -S * 0.46;
    const hx = pose === 'cheer' ? side * S * 0.22 : side * S * 0.2 + swing, hy = pose === 'cheer' ? -S * 0.72 : -S * 0.28;
    g.lineWidth = S * 0.075; g.strokeStyle = 'rgba(42,29,46,0.85)'; g.beginPath(); g.moveTo(ax, ay); g.lineTo(hx, hy); g.stroke();
    g.lineWidth = S * 0.05; g.strokeStyle = armCol; g.beginPath(); g.moveTo(ax, ay); g.lineTo(hx, hy); g.stroke();
    ell(g, hx, hy, S * 0.035, S * 0.035); flat(g, skin, lw * 0.6);
  }
  // Shoulder pads
  if (pads) {
    const big = pads.id === 'pads' ? 1.45 : pads.id === 'golden-pads' ? 1.25 : 1.05;
    for (const side of [-1, 1]) {
      const px = side * S * (0.17 + 0.03 * big);
      ell(g, px, -S * 0.48, S * 0.11 * big, S * 0.075 * big); paint(g, pads.color, lw, 0.45, -0.25, -S * 0.48 - S * 0.075 * big, -S * 0.48 + S * 0.075 * big);
      shine(g, px - S * 0.03, -S * 0.5 - S * 0.03 * big, S * 0.03 * big, S * 0.015 * big, 0.7);
      if (pads.id === 'spiky') for (const k of [-1, 0, 1]) { poly(g, [px + k * S * 0.05 - S * 0.015, -S * 0.53, px + k * S * 0.05, -S * 0.61, px + k * S * 0.05 + S * 0.015, -S * 0.53]); flat(g, '#e2e8f0', lw * 0.4); }
    }
  } else if (L.cls === 'paladin') {
    for (const side of [-1, 1]) { ell(g, side * S * 0.16, -S * 0.48, S * 0.09, S * 0.06); paint(g, '#f6d470', lw, 0.45, -0.2, -S * 0.54, -S * 0.42); }
  }

  // Head
  ell(g, 0, headY, headR, headR * 0.95); paint(g, skin, lw, 0.18, -0.12, headY - headR, headY + headR);
  if (L.kind === 'elf') for (const side of [-1, 1]) { poly(g, [side * headR * 0.85, headY - headR * 0.05, side * headR * 1.45, headY - headR * 0.5, side * headR * 0.95, headY + headR * 0.25]); paint(g, skin, lw, 0.15, -0.1, headY - headR, headY); }
  // hair
  g.beginPath(); g.ellipse(0, headY - headR * 0.15, headR * 1.02, headR * 0.86, 0, Math.PI * 1.02, Math.PI * 1.98); g.closePath();
  paint(g, hair, lw, 0.25, -0.2, headY - headR, headY);
  if (L.kind === 'halfling') for (let i = 0; i < 5; i++) { ell(g, -headR * 0.8 + i * headR * 0.4, headY - headR * 0.75, headR * 0.2, headR * 0.18); paint(g, hair, lw * 0.6, 0.25, -0.2, headY - headR, headY - headR * 0.5); }
  // face
  const ey = headY + headR * 0.08;
  for (const side of [-1, 1]) {
    const ex = side * headR * 0.36 + headR * 0.12;
    ell(g, ex, ey, headR * 0.15, headR * 0.2); g.fillStyle = INK; g.fill();
    shine(g, ex - headR * 0.04, ey - headR * 0.07, headR * 0.06, headR * 0.07, 0.95);
    ell(g, ex + headR * 0.02, ey + headR * 0.32, headR * 0.12, headR * 0.07); g.fillStyle = 'rgba(255,110,130,0.35)'; g.fill();
  }
  g.strokeStyle = INK; g.lineWidth = lw * 0.8; g.beginPath(); g.arc(headR * 0.12, ey + headR * 0.3, headR * 0.14, 0.2, Math.PI - 0.2); g.stroke();
  if (L.kind === 'orc') for (const side of [-1, 1]) { poly(g, [side * headR * 0.25 + headR * 0.1 - headR * 0.06, ey + headR * 0.42, side * headR * 0.25 + headR * 0.1, ey + headR * 0.2, side * headR * 0.25 + headR * 0.1 + headR * 0.06, ey + headR * 0.42]); flat(g, '#fffbe8', lw * 0.5); }
  if (L.kind === 'dragonkin') for (const side of [-1, 1]) { poly(g, [side * headR * 0.45, headY - headR * 0.7, side * headR * 0.75, headY - headR * 1.35, side * headR * 0.7, headY - headR * 0.6]); paint(g, '#f2e6c8', lw * 0.7, 0.2, -0.2, headY - headR * 1.35, headY - headR * 0.6); }

  // Class headgear (hats replace it)
  const hat = L.gear.hat ? ITEM.get(L.gear.hat) : undefined;
  if (hat) drawHat(g, hat.id, hat.color, headY, headR, lw);
  else drawClassHead(g, L.cls, c, headY, headR, lw);
  if (L.cls === 'thief' && !hat) { rr(g, -headR * 0.42, ey - headR * 0.18, headR * 1.2, headR * 0.3, headR * 0.12); g.fillStyle = 'rgba(30,22,40,0.92)'; g.fill(); for (const side of [-1, 1]) { const ex = side * headR * 0.36 + headR * 0.12; ell(g, ex, ey - headR * 0.03, headR * 0.09, headR * 0.09); g.fillStyle = '#fff'; g.fill(); } }

  // Weapon
  const glow = L.gear.weapon ? ITEM.get(L.gear.weapon)?.color : undefined;
  drawWeapon(g, L.cls, S, lw, glow, pose === 'cheer');
}

function drawClassHead(g: C2, cls: HeroClass, c: string, hy: number, hr: number, lw: number) {
  switch (cls) {
    case 'warrior':
      g.beginPath(); g.ellipse(0, hy - hr * 0.1, hr * 1.06, hr * 0.92, 0, Math.PI * 1.0, Math.PI * 2.0); g.closePath(); paint(g, '#b8c0d0', lw, 0.4, -0.25, hy - hr, hy);
      rr(g, -hr * 1.06, hy - hr * 0.16, hr * 2.12, hr * 0.16, hr * 0.06); paint(g, '#9aa5b5', lw, 0.3, -0.2, hy - hr * 0.16, hy);
      ell(g, 0, hy - hr * 0.98, hr * 0.12, hr * 0.12); flat(g, '#f6c94c', lw * 0.6);
      break;
    case 'paladin': {
      g.beginPath(); g.ellipse(0, hy - hr * 0.1, hr * 1.1, hr * 0.98, 0, Math.PI * 1.0, Math.PI * 2.0); g.closePath(); paint(g, '#f6d470', lw, 0.45, -0.2, hy - hr, hy);
      shine(g, -hr * 0.4, hy - hr * 0.62, hr * 0.25, hr * 0.12, 0.6);
      // big plume
      g.beginPath(); g.moveTo(0, hy - hr * 0.95); g.quadraticCurveTo(-hr * 0.8, hy - hr * 2.0, -hr * 1.2, hy - hr * 1.1); g.quadraticCurveTo(-hr * 0.5, hy - hr * 1.3, 0, hy - hr * 0.95);
      paint(g, '#e8484f', lw, 0.25, -0.2, hy - hr * 2, hy - hr);
      break;
    }
    case 'wizard': {
      g.beginPath(); g.ellipse(0, hy - hr * 0.55, hr * 1.35, hr * 0.32, 0, 0, Math.PI * 2); paint(g, shade(c, -0.15), lw, 0.15, -0.25, hy - hr * 0.8, hy - hr * 0.3);
      g.beginPath(); g.moveTo(-hr * 0.75, hy - hr * 0.6); g.quadraticCurveTo(-hr * 0.2, hy - hr * 1.6, hr * 0.7, hy - hr * 2.2); g.quadraticCurveTo(hr * 0.35, hy - hr * 1.4, hr * 0.75, hy - hr * 0.6); g.closePath();
      paint(g, c, lw, 0.25, -0.25, hy - hr * 2.2, hy - hr * 0.6);
      starAt(g, hr * 0.05, hy - hr * 1.1, hr * 0.16);
      // a white beard
      g.beginPath(); g.moveTo(-hr * 0.55, hy + hr * 0.4); g.quadraticCurveTo(hr * 0.1, hy + hr * 1.55, hr * 0.75, hy + hr * 0.4); g.quadraticCurveTo(hr * 0.1, hy + hr * 0.75, -hr * 0.55, hy + hr * 0.4); paint(g, '#ffffff', lw, 0, -0.15, hy, hy + hr * 1.5);
      break;
    }
    case 'ranger':
      g.beginPath(); g.ellipse(0, hy, hr * 1.12, hr * 1.06, 0, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(hr * 0.6, hy + hr * 0.2); g.quadraticCurveTo(0, hy - hr * 0.5, -hr * 0.6, hy + hr * 0.2); g.closePath();
      paint(g, shade(c, -0.2), lw, 0.2, -0.25, hy - hr, hy + hr);
      g.beginPath(); g.moveTo(-hr * 0.9, hy - hr * 0.5); g.quadraticCurveTo(-hr * 1.6, hy - hr * 0.7, -hr * 1.5, hy - hr * 0.1); paint(g, shade(c, -0.25), lw, 0.1, -0.2, hy - hr, hy);
      break;
    case 'healer':
      rr(g, -hr * 1.0, hy - hr * 0.6, hr * 2.0, hr * 0.26, hr * 0.12); paint(g, '#ffffff', lw, 0, -0.1, hy - hr * 0.6, hy - hr * 0.34);
      heartAt(g, hr * 0.1, hy - hr * 0.47, hr * 0.18);
      break;
    case 'barbarian':
      for (let i = 0; i < 7; i++) { const a = Math.PI * (1.05 + i * 0.15); ell(g, Math.cos(a) * hr * 0.95, hy - hr * 0.1 + Math.sin(a) * hr * 0.9, hr * 0.3, hr * 0.26); paint(g, '#c0602a', lw * 0.7, 0.3, -0.2, hy - hr * 1.3, hy); }
      break;
    case 'thief':
      g.beginPath(); g.ellipse(0, hy - hr * 0.05, hr * 1.1, hr * 1.02, 0, Math.PI * 0.95, Math.PI * 2.05); g.closePath(); paint(g, '#3a3450', lw, 0.2, -0.25, hy - hr, hy);
      break;
  }
}

function drawHat(g: C2, id: string, color: string, hy: number, hr: number, lw: number) {
  switch (id) {
    case 'propeller':
      g.beginPath(); g.ellipse(0, hy - hr * 0.25, hr * 1.02, hr * 0.85, 0, Math.PI, Math.PI * 2); g.closePath(); paint(g, '#4a86ec', lw, 0.3, -0.2, hy - hr, hy);
      for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(0, hy - hr * 1.12, hr * 0.15, hr * 0.15, 0, k * Math.PI / 2, k * Math.PI / 2 + Math.PI / 2); g.lineTo(0, hy - hr * 1.12); flat(g, ['#e8484f', '#f6c94c', '#4fbf5a', '#e8484f'][k]); }
      rr(g, -hr * 0.04, hy - hr * 1.15, hr * 0.08, hr * 0.25, 2); flat(g, INK);
      g.beginPath(); g.ellipse(0, hy - hr * 1.2, hr * 0.7, hr * 0.1, 0, 0, Math.PI * 2); paint(g, '#e8484f', lw * 0.7, 0.2, -0.2, hy - hr * 1.3, hy - hr * 1.1);
      break;
    case 'chef':
      rr(g, -hr * 0.7, hy - hr * 1.3, hr * 1.4, hr * 0.85, hr * 0.2); paint(g, '#ffffff', lw, 0, -0.12, hy - hr * 1.3, hy - hr * 0.45);
      for (const x of [-0.5, 0, 0.5]) { ell(g, x * hr, hy - hr * 1.35, hr * 0.38, hr * 0.32); paint(g, '#ffffff', lw, 0, -0.1, hy - hr * 1.7, hy - hr * 1.0); }
      rr(g, -hr * 0.85, hy - hr * 0.55, hr * 1.7, hr * 0.28, hr * 0.1); paint(g, '#f2f2f2', lw, 0, -0.1, hy - hr * 0.55, hy - hr * 0.27);
      break;
    case 'cone':
      poly(g, [-hr * 0.95, hy - hr * 0.45, 0, hy - hr * 2.3, hr * 0.95, hy - hr * 0.45]); paint(g, '#ff8a3c', lw, 0.2, -0.2, hy - hr * 2.3, hy - hr * 0.45);
      g.save(); poly(g, [-hr * 0.95, hy - hr * 0.45, 0, hy - hr * 2.3, hr * 0.95, hy - hr * 0.45]); g.clip();
      g.fillStyle = '#ffffff'; g.fillRect(-hr, hy - hr * 1.5, hr * 2, hr * 0.28); g.restore();
      rr(g, -hr * 1.2, hy - hr * 0.55, hr * 2.4, hr * 0.22, hr * 0.06); paint(g, '#ff7a2a', lw, 0.2, -0.2, hy - hr * 0.55, hy - hr * 0.33);
      break;
    case 'crown':
      poly(g, [-hr * 0.9, hy - hr * 0.5, -hr * 0.9, hy - hr * 1.45, -hr * 0.45, hy - hr * 1.0, 0, hy - hr * 1.6, hr * 0.45, hy - hr * 1.0, hr * 0.9, hy - hr * 1.45, hr * 0.9, hy - hr * 0.5]);
      paint(g, '#f6c94c', lw, 0.45, -0.25, hy - hr * 1.6, hy - hr * 0.5);
      for (const [x, col] of [[-0.45, '#e8484f'], [0, '#4a86ec'], [0.45, '#4fbf5a']] as [number, string][]) { ell(g, x * hr, hy - hr * 0.75, hr * 0.12, hr * 0.12); flat(g, col, lw * 0.5); }
      shine(g, -hr * 0.55, hy - hr * 1.05, hr * 0.12, hr * 0.25, 0.7);
      break;
    case 'viking':
      g.beginPath(); g.ellipse(0, hy - hr * 0.15, hr * 1.06, hr * 0.92, 0, Math.PI, Math.PI * 2); g.closePath(); paint(g, '#b8c0d0', lw, 0.4, -0.25, hy - hr, hy);
      for (const side of [-1, 1]) {
        g.beginPath(); g.moveTo(side * hr * 0.8, hy - hr * 0.55); g.quadraticCurveTo(side * hr * 1.7, hy - hr * 0.8, side * hr * 1.5, hy - hr * 1.8);
        g.quadraticCurveTo(side * hr * 1.35, hy - hr * 1.0, side * hr * 0.75, hy - hr * 0.85); g.closePath(); paint(g, '#fff4dc', lw, 0.1, -0.25, hy - hr * 1.8, hy - hr * 0.5);
      }
      break;
    case 'partyhat':
      poly(g, [-hr * 0.7, hy - hr * 0.6, 0.1 * hr, hy - hr * 2.1, hr * 0.8, hy - hr * 0.6]); paint(g, '#ff8fd8', lw, 0.25, -0.2, hy - hr * 2.1, hy - hr * 0.6);
      for (const [x, y, col] of [[-0.2, -0.95, '#4a86ec'], [0.3, -1.2, '#f6c94c'], [0.05, -1.55, '#4fbf5a']] as [number, number, string][]) { ell(g, x * hr, hy + y * hr, hr * 0.09, hr * 0.09); flat(g, col); }
      ell(g, 0.1 * hr, hy - hr * 2.15, hr * 0.16, hr * 0.16); flat(g, '#ffe066', lw * 0.6);
      break;
    case 'froghat':
      g.beginPath(); g.ellipse(0, hy - hr * 0.3, hr * 1.04, hr * 0.85, 0, Math.PI, Math.PI * 2); g.closePath(); paint(g, '#4fbf5a', lw, 0.3, -0.2, hy - hr * 1.1, hy - hr * 0.3);
      for (const side of [-1, 1]) {
        ell(g, side * hr * 0.5, hy - hr * 1.05, hr * 0.3, hr * 0.3); paint(g, '#4fbf5a', lw, 0.3, -0.2, hy - hr * 1.35, hy - hr * 0.75);
        ell(g, side * hr * 0.5, hy - hr * 1.07, hr * 0.18, hr * 0.18); flat(g, '#ffffff');
        ell(g, side * hr * 0.52, hy - hr * 1.05, hr * 0.09, hr * 0.11); flat(g, INK);
      }
      break;
    default:
      g.beginPath(); g.ellipse(0, hy - hr * 0.3, hr, hr * 0.8, 0, Math.PI, Math.PI * 2); g.closePath(); paint(g, color, lw, 0.3, -0.2, hy - hr, hy);
  }
}

function drawWeapon(g: C2, cls: HeroClass, S: number, lw: number, glow: string | undefined, up: boolean) {
  const hx = S * 0.2, hy = up ? -S * 0.72 : -S * 0.28;
  g.save(); g.translate(hx, hy);
  if (glow) { const gr = g.createRadialGradient(0, -S * 0.2, 0, 0, -S * 0.2, S * 0.35); gr.addColorStop(0, glow + 'aa'); gr.addColorStop(1, glow + '00'); g.fillStyle = gr; g.beginPath(); g.arc(0, -S * 0.2, S * 0.35, 0, Math.PI * 2); g.fill(); }
  switch (cls) {
    case 'warrior': case 'paladin': {
      const big = cls === 'paladin' ? 1.35 : 1;
      g.rotate(0.25);
      rr(g, -S * 0.03 * big, -S * 0.42 * big, S * 0.06 * big, S * 0.38 * big, S * 0.02); paint(g, '#e2e8f0', lw, 0.4, -0.15, -S * 0.42 * big, 0);
      rr(g, -S * 0.09 * big, -S * 0.04, S * 0.18 * big, S * 0.04, S * 0.015); flat(g, '#f6c94c', lw * 0.7);
      rr(g, -S * 0.02, 0, S * 0.04, S * 0.08, 2); flat(g, '#6b4223', lw * 0.6);
      if (cls === 'paladin') shine(g, -S * 0.005, -S * 0.4, S * 0.012, S * 0.1, 0.9);
      if (cls === 'warrior') { g.restore(); g.save(); g.translate(-S * 0.24, -S * 0.32); ell(g, 0, 0, S * 0.11, S * 0.14); paint(g, shade('#4a86ec', -0.1), lw, 0.3, -0.2, -S * 0.14, S * 0.14); ell(g, 0, 0, S * 0.04, S * 0.05); flat(g, '#f6c94c'); }
      break;
    }
    case 'barbarian':
      g.rotate(0.35);
      rr(g, -S * 0.025, -S * 0.5, S * 0.05, S * 0.56, 2); paint(g, '#8a5a2e', lw, 0.2, -0.2, -S * 0.5, 0);
      g.beginPath(); g.moveTo(0, -S * 0.5); g.quadraticCurveTo(S * 0.28, -S * 0.52, S * 0.24, -S * 0.3); g.quadraticCurveTo(S * 0.12, -S * 0.36, 0, -S * 0.32); g.closePath();
      paint(g, '#c8cede', lw, 0.4, -0.2, -S * 0.5, -S * 0.3);
      break;
    case 'thief':
      g.rotate(0.5);
      rr(g, -S * 0.02, -S * 0.2, S * 0.04, S * 0.17, S * 0.015); paint(g, '#e2e8f0', lw, 0.4, -0.1, -S * 0.2, 0);
      rr(g, -S * 0.05, -S * 0.03, S * 0.1, S * 0.03, 2); flat(g, '#6b6980');
      break;
    case 'ranger':
      g.translate(-S * 0.42, -S * 0.05);
      g.beginPath(); g.arc(0, -S * 0.2, S * 0.24, -1.2, 1.2); g.lineWidth = S * 0.04; g.strokeStyle = '#8a5a2e'; g.stroke();
      g.beginPath(); g.moveTo(Math.cos(-1.2) * S * 0.24, -S * 0.2 + Math.sin(-1.2) * S * 0.24); g.lineTo(Math.cos(1.2) * S * 0.24, -S * 0.2 + Math.sin(1.2) * S * 0.24);
      g.lineWidth = lw * 0.6; g.strokeStyle = '#ffffff'; g.stroke();
      break;
    case 'healer':
      rr(g, -S * 0.02, -S * 0.62, S * 0.04, S * 0.66, 2); paint(g, '#b8783e', lw, 0.2, -0.2, -S * 0.62, 0);
      heartAt(g, 0, -S * 0.66, S * 0.08);
      break;
    case 'wizard':
      g.translate(-S * 0.42, 0);
      rr(g, -S * 0.02, -S * 0.66, S * 0.04, S * 0.7, 2); paint(g, '#8a5a2e', lw, 0.2, -0.2, -S * 0.66, 0);
      { const gr = g.createRadialGradient(0, -S * 0.7, 0, 0, -S * 0.7, S * 0.12); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, '#7fe6ff'); gr.addColorStop(1, 'rgba(127,230,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(0, -S * 0.7, S * 0.12, 0, Math.PI * 2); g.fill(); }
      break;
  }
  g.restore();
}

function starAt(g: C2, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  g.closePath(); g.fillStyle = '#ffe066'; g.fill();
}
function heartAt(g: C2, x: number, y: number, r: number) {
  g.beginPath(); g.moveTo(x, y + r * 0.9);
  g.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.6, y - r * 1.3, x, y - r * 0.4);
  g.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  g.fillStyle = '#ff5d8f'; g.fill();
}

// ------------------------------------------------------------------ monsters (facing right, anchored at feet)

export function monster(kind: SimKind, boss: boolean, S: number, frame: number): Cached {
  const f = frame % 4;
  return cached(`mon:${kind}:${boss}:${Math.round(S)}:${f}`, S * 1.6, S * 1.6, S * 0.8, S * 1.35, g => drawMonster(g, kind, S, f, boss));
}

function eyes(g: C2, x: number, y: number, r: number, gap: number, angry = false) {
  for (const s of [-1, 1]) {
    ell(g, x + s * gap, y, r, r * 1.15); flat(g, '#ffffff');
    ell(g, x + s * gap + r * 0.25, y + r * 0.1, r * 0.55, r * 0.7); flat(g, INK);
    shine(g, x + s * gap + r * 0.05, y - r * 0.3, r * 0.22, r * 0.22, 0.95);
    if (angry) { g.strokeStyle = INK; g.lineWidth = r * 0.35; g.beginPath(); g.moveTo(x + s * gap - r, y - r * 1.4 - (s > 0 ? 0 : r * 0.4)); g.lineTo(x + s * gap + r, y - r * 1.4 - (s > 0 ? r * 0.4 : 0)); g.stroke(); }
  }
}

function drawMonster(g: C2, kind: SimKind, S: number, f: number, boss: boolean) {
  const lw = Math.max(1.5, S * 0.024), step = [0, 1, 0, -1][f], bob = Math.abs(step) * S * 0.02;
  switch (kind) {
    case 'kobold': {
      const c = '#f08a3c';
      g.beginPath(); g.moveTo(-S * 0.15, -S * 0.2); g.quadraticCurveTo(-S * 0.42, -S * 0.15, -S * 0.45, -S * 0.32 - step * S * 0.02); g.lineWidth = S * 0.07; g.strokeStyle = shade(c, -0.15); g.stroke();
      for (const side of [-1, 1]) { rr(g, side * S * 0.08 - S * 0.04, -S * 0.18 - (side * step > 0 ? S * 0.03 : 0), S * 0.08, S * 0.18, S * 0.03); paint(g, shade(c, -0.2), lw, 0.1, -0.2, -S * 0.18, 0); }
      ell(g, 0, -S * 0.3 - bob, S * 0.17, S * 0.16); paint(g, c, lw, 0.25, -0.25, -S * 0.46, -S * 0.14);
      ell(g, S * 0.02, -S * 0.27 - bob, S * 0.1, S * 0.1); g.fillStyle = shade(c, 0.35); g.fill();
      ell(g, S * 0.05, -S * 0.58 - bob, S * 0.2, S * 0.17); paint(g, c, lw, 0.25, -0.2, -S * 0.75, -S * 0.41);
      ell(g, S * 0.24, -S * 0.54 - bob, S * 0.1, S * 0.07); paint(g, c, lw, 0.2, -0.2, -S * 0.61, -S * 0.47);
      for (const side of [-1, 1]) { poly(g, [S * 0.05 + side * S * 0.1, -S * 0.72 - bob, S * 0.05 + side * S * 0.16, -S * 0.86 - bob, S * 0.05 + side * S * 0.18, -S * 0.7 - bob]); flat(g, '#f2e6c8', lw * 0.6); }
      eyes(g, S * 0.07, -S * 0.6 - bob, S * 0.04, S * 0.07, true);
      g.save(); g.translate(S * 0.24, -S * 0.3); g.rotate(-0.25);
      rr(g, -S * 0.015, -S * 0.5, S * 0.03, S * 0.62, 2); paint(g, '#8a5a2e', lw * 0.7, 0.2, -0.2, -S * 0.5, S * 0.1);
      poly(g, [-S * 0.04, -S * 0.5, 0, -S * 0.62, S * 0.04, -S * 0.5]); flat(g, '#e2e8f0', lw * 0.6); g.restore();
      break;
    }
    case 'slime': {
      const sq = [1, 1.08, 1, 0.92][f];
      g.beginPath(); g.moveTo(-S * 0.3 * sq, 0); g.quadraticCurveTo(-S * 0.32 * sq, -S * 0.42 / sq, 0, -S * 0.48 / sq); g.quadraticCurveTo(S * 0.32 * sq, -S * 0.42 / sq, S * 0.3 * sq, 0); g.closePath();
      const gr = g.createLinearGradient(0, -S * 0.5, 0, 0); gr.addColorStop(0, 'rgba(140,240,130,0.95)'); gr.addColorStop(1, 'rgba(60,170,70,0.95)');
      g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(30,90,40,0.9)'; g.lineWidth = lw; g.stroke();
      shine(g, -S * 0.12, -S * 0.32 / sq, S * 0.06, S * 0.09, 0.6);
      eyes(g, S * 0.02, -S * 0.26 / sq, S * 0.045, S * 0.08);
      g.strokeStyle = INK; g.lineWidth = lw * 0.7; g.beginPath(); g.arc(S * 0.02, -S * 0.16 / sq, S * 0.05, 0.3, Math.PI - 0.3); g.stroke();
      break;
    }
    case 'skeleton': {
      const b = '#f1ede4';
      for (const side of [-1, 1]) { g.lineWidth = S * 0.05; g.strokeStyle = INK; g.beginPath(); g.moveTo(side * S * 0.06, -S * 0.25); g.lineTo(side * S * 0.08 + (side * step) * S * 0.03, 0); g.stroke(); g.lineWidth = S * 0.03; g.strokeStyle = b; g.stroke(); }
      for (let i = 0; i < 3; i++) { rr(g, -S * 0.12, -S * 0.46 + i * S * 0.07, S * 0.24, S * 0.035, S * 0.02); flat(g, b, lw * 0.6); }
      rr(g, -S * 0.02, -S * 0.5, S * 0.04, S * 0.26, 2); flat(g, b, lw * 0.6);
      for (const side of [-1, 1]) { g.lineWidth = S * 0.05; g.strokeStyle = INK; g.beginPath(); g.moveTo(side * S * 0.12, -S * 0.46); g.lineTo(side * S * 0.2, -S * 0.3 + side * step * S * 0.03); g.stroke(); g.lineWidth = S * 0.03; g.strokeStyle = b; g.stroke(); }
      ell(g, S * 0.02, -S * 0.68 - bob, S * 0.2, S * 0.18); paint(g, b, lw, 0.1, -0.2, -S * 0.86, -S * 0.5);
      rr(g, -S * 0.08, -S * 0.56 - bob, S * 0.2, S * 0.08, S * 0.03); paint(g, b, lw * 0.8, 0.1, -0.2, -S * 0.56, -S * 0.48);
      for (const side of [-1, 1]) { ell(g, S * 0.04 + side * S * 0.08, -S * 0.68 - bob, S * 0.055, S * 0.06); flat(g, INK); ell(g, S * 0.05 + side * S * 0.08, -S * 0.68 - bob, S * 0.018, S * 0.018); flat(g, '#ff6b6b'); }
      break;
    }
    case 'goblin': {
      const c = '#7cc95a';
      for (const side of [-1, 1]) { rr(g, side * S * 0.07 - S * 0.04, -S * 0.16 - (side * step > 0 ? S * 0.03 : 0), S * 0.08, S * 0.16, S * 0.03); paint(g, shade(c, -0.25), lw, 0.1, -0.2, -S * 0.16, 0); }
      rr(g, -S * 0.15, -S * 0.42 - bob, S * 0.3, S * 0.28, S * 0.08); paint(g, '#a06a3a', lw, 0.2, -0.25, -S * 0.42, -S * 0.14);
      ell(g, S * 0.02, -S * 0.6 - bob, S * 0.21, S * 0.18); paint(g, c, lw, 0.25, -0.2, -S * 0.78, -S * 0.42);
      for (const side of [-1, 1]) { poly(g, [side * S * 0.15, -S * 0.66 - bob, side * S * 0.42, -S * 0.78 - bob, side * S * 0.18, -S * 0.54 - bob]); paint(g, c, lw, 0.2, -0.2, -S * 0.8, -S * 0.5); }
      eyes(g, S * 0.04, -S * 0.63 - bob, S * 0.045, S * 0.075);
      g.strokeStyle = INK; g.lineWidth = lw * 0.8; g.beginPath(); g.moveTo(-S * 0.04, -S * 0.5 - bob); g.quadraticCurveTo(S * 0.05, -S * 0.46 - bob, S * 0.13, -S * 0.5 - bob); g.stroke();
      poly(g, [S * 0.01, -S * 0.5 - bob, S * 0.03, -S * 0.46 - bob, S * 0.05, -S * 0.5 - bob]); flat(g, '#fff');
      break;
    }
    case 'rat': {
      const c = '#9b95a8';
      g.beginPath(); g.moveTo(-S * 0.2, -S * 0.08); g.quadraticCurveTo(-S * 0.45, -S * 0.05, -S * 0.5, -S * 0.2 + step * S * 0.02); g.lineWidth = S * 0.025; g.strokeStyle = '#ff8fb1'; g.stroke();
      ell(g, -S * 0.02, -S * 0.13, S * 0.24, S * 0.13); paint(g, c, lw, 0.25, -0.25, -S * 0.26, 0);
      ell(g, S * 0.2, -S * 0.16, S * 0.12, S * 0.1); paint(g, c, lw, 0.25, -0.2, -S * 0.26, -S * 0.06);
      ell(g, S * 0.33, -S * 0.15, S * 0.025, S * 0.025); flat(g, '#ff8fb1');
      for (const x of [0.12, 0.22]) { ell(g, S * x, -S * 0.27, S * 0.05, S * 0.06); paint(g, c, lw * 0.7, 0.2, -0.2, -S * 0.33, -S * 0.21); ell(g, S * x, -S * 0.27, S * 0.025, S * 0.035); flat(g, '#ffb8cc'); }
      ell(g, S * 0.23, -S * 0.19, S * 0.022, S * 0.026); flat(g, INK);
      break;
    }
    case 'bat': {
      const c = '#7a52b8', up = f % 2 === 0;
      for (const side of [-1, 1]) {
        g.beginPath(); g.moveTo(side * S * 0.08, -S * 0.5);
        g.quadraticCurveTo(side * S * 0.3, up ? -S * 0.8 : -S * 0.4, side * S * 0.45, up ? -S * 0.72 : -S * 0.36);
        g.quadraticCurveTo(side * S * 0.32, up ? -S * 0.58 : -S * 0.42, side * S * 0.08, -S * 0.42); g.closePath();
        paint(g, shade(c, -0.15), lw, 0.15, -0.2, -S * 0.8, -S * 0.36);
      }
      ell(g, 0, -S * 0.48, S * 0.13, S * 0.13); paint(g, c, lw, 0.25, -0.2, -S * 0.61, -S * 0.35);
      for (const side of [-1, 1]) { poly(g, [side * S * 0.04, -S * 0.58, side * S * 0.1, -S * 0.7, side * S * 0.12, -S * 0.56]); flat(g, c, lw * 0.6); }
      eyes(g, 0, -S * 0.5, S * 0.035, S * 0.05);
      poly(g, [-S * 0.03, -S * 0.42, -S * 0.015, -S * 0.38, 0, -S * 0.42]); flat(g, '#fff'); poly(g, [S * 0.01, -S * 0.42, S * 0.025, -S * 0.38, S * 0.04, -S * 0.42]); flat(g, '#fff');
      break;
    }
    case 'chicken': {
      for (const side of [-1, 1]) { g.lineWidth = S * 0.025; g.strokeStyle = '#f5a623'; g.beginPath(); g.moveTo(side * S * 0.05, -S * 0.12); g.lineTo(side * S * 0.06 + side * step * S * 0.02, 0); g.stroke(); }
      ell(g, -S * 0.02, -S * 0.22, S * 0.17, S * 0.13); paint(g, '#fbf7ee', lw, 0.1, -0.15, -S * 0.35, -S * 0.09);
      ell(g, S * 0.12, -S * 0.38, S * 0.09, S * 0.09); paint(g, '#fbf7ee', lw, 0.1, -0.15, -S * 0.47, -S * 0.29);
      poly(g, [S * 0.2, -S * 0.39, S * 0.28, -S * 0.37, S * 0.2, -S * 0.34]); flat(g, '#f5a623', lw * 0.5);
      for (const x of [0.08, 0.12, 0.16]) { ell(g, S * x, -S * 0.48, S * 0.03, S * 0.035); flat(g, '#e8484f'); }
      ell(g, S * 0.15, -S * 0.4, S * 0.018, S * 0.022); flat(g, INK);
      ell(g, -S * 0.06, -S * 0.22, S * 0.08, S * 0.05); paint(g, '#e6dfcd', lw * 0.6, 0, -0.1, -S * 0.27, -S * 0.17);
      break;
    }
    case 'mimic': {
      const open = 0.12 + (f % 2) * 0.08;
      for (const side of [-1, 1]) { g.lineWidth = S * 0.05; g.strokeStyle = '#6b4223'; g.beginPath(); g.moveTo(side * S * 0.12, -S * 0.1); g.lineTo(side * S * 0.2 + side * step * S * 0.04, 0); g.stroke(); }
      rr(g, -S * 0.26, -S * 0.32, S * 0.52, S * 0.24, S * 0.04); paint(g, '#a86a36', lw, 0.15, -0.25, -S * 0.32, -S * 0.08);
      g.save(); g.translate(-S * 0.26, -S * 0.32); g.rotate(-open * 2);
      rr(g, 0, -S * 0.14, S * 0.52, S * 0.14, S * 0.04); paint(g, '#b8783e', lw, 0.25, -0.1, -S * 0.14, 0);
      g.restore();
      for (let i = 0; i < 6; i++) { const x = -S * 0.22 + i * S * 0.085; poly(g, [x, -S * 0.32, x + S * 0.03, -S * 0.25, x + S * 0.06, -S * 0.32]); flat(g, '#fffbe8'); }
      g.beginPath(); g.moveTo(S * 0.05, -S * 0.3); g.quadraticCurveTo(S * 0.3, -S * 0.2, S * 0.26, -S * 0.08); g.lineWidth = S * 0.05; g.strokeStyle = '#e8487a'; g.stroke();
      eyes(g, -S * 0.02, -S * 0.42 - open * S, S * 0.04, S * 0.07, true);
      break;
    }
  }
  if (boss) {                               // a crown, of course
    const y = kind === 'slime' ? -S * 0.5 : kind === 'rat' ? -S * 0.34 : kind === 'chicken' ? -S * 0.52 : -S * 0.8;
    poly(g, [-S * 0.12, y, -S * 0.12, y - S * 0.12, -S * 0.06, y - S * 0.06, 0, y - S * 0.15, S * 0.06, y - S * 0.06, S * 0.12, y - S * 0.12, S * 0.12, y]);
    paint(g, '#f6c94c', lw, 0.45, -0.25, y - S * 0.15, y);
    ell(g, 0, y - S * 0.04, S * 0.02, S * 0.02); flat(g, '#e8484f');
  }
}

/** The ranger's hawk, about S wide. */
export function hawk(S: number, flap: boolean) {
  return cached(`hawk:${Math.round(S)}:${flap}`, S * 1.4, S * 1.2, S * 0.7, S * 0.7, g => {
    const c = '#8a5a2e', lw = Math.max(1, S * 0.03);
    for (const side of [-1, 1]) {
      g.beginPath(); g.moveTo(side * S * 0.08, -S * 0.1);
      g.quadraticCurveTo(side * S * 0.35, flap ? -S * 0.45 : 0, side * S * 0.6, flap ? -S * 0.35 : S * 0.05);
      g.quadraticCurveTo(side * S * 0.3, flap ? -S * 0.15 : S * 0.1, side * S * 0.06, S * 0.05); g.closePath();
      paint(g, c, lw, 0.2, -0.2, -S * 0.45, S * 0.1);
    }
    ell(g, 0, 0, S * 0.12, S * 0.16); paint(g, '#e9d3a8', lw, 0.1, -0.2, -S * 0.16, S * 0.16);
    ell(g, S * 0.04, -S * 0.2, S * 0.1, S * 0.09); paint(g, c, lw, 0.2, -0.2, -S * 0.29, -S * 0.11);
    poly(g, [S * 0.12, -S * 0.22, S * 0.22, -S * 0.18, S * 0.12, -S * 0.15]); flat(g, '#f6c94c');
    ell(g, S * 0.07, -S * 0.22, S * 0.02, S * 0.02); flat(g, INK);
  });
}

export function iceBlock(S: number) {
  return cached(`ice:${Math.round(S)}`, S * 0.9, S * 1.1, S * 0.45, S * 1.02, g => {
    rr(g, -S * 0.36, -S * 0.98, S * 0.72, S * 0.98, S * 0.08);
    g.fillStyle = 'rgba(170,230,255,0.5)'; g.fill(); g.strokeStyle = 'rgba(220,250,255,0.9)'; g.lineWidth = Math.max(2, S * 0.025); g.stroke();
    shine(g, -S * 0.2, -S * 0.75, S * 0.06, S * 0.18, 0.6);
  });
}
export function ashPile(S: number) {
  return cached(`ash:${Math.round(S)}`, S, S * 0.5, S * 0.5, S * 0.4, g => {
    g.beginPath(); g.ellipse(0, 0, S * 0.3, S * 0.18, 0, Math.PI, 0); g.closePath(); paint(g, '#6b6980', Math.max(1, S * 0.02), 0.15, -0.2, -S * 0.18, 0);
    for (const s of [-1, 1]) { ell(g, s * S * 0.07, -S * 0.07, S * 0.025, S * 0.03); flat(g, '#ffffff'); ell(g, s * S * 0.07, -S * 0.065, S * 0.012, S * 0.016); flat(g, INK); }
  });
}

/** A little animated hero picture for menus, crisp at any screen density. cssW x cssH in CSS pixels. */
export function portrait(look: Look, cssW: number, cssH: number, phase = Math.random() * 6): HTMLCanvasElement {
  const dpr = Math.max(2, Math.min(3, devicePixelRatio || 1));
  const cv = document.createElement('canvas');
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
  cv.className = 'portrait';
  const g = cv.getContext('2d')!;
  const S = Math.round(cv.height * 0.74);
  const fx = cv.width / 2, fy = cv.height * 0.92;
  const draw = (t: number) => {
    if (!cv.isConnected && t > 1000) return;
    const bob = Math.abs(Math.sin(t / 260 + phase)) * S * 0.04;
    g.clearRect(0, 0, cv.width, cv.height);
    const sh = g.createRadialGradient(fx, fy, 0, fx, fy, S * 0.3);
    sh.addColorStop(0, 'rgba(0,0,0,0.25)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.beginPath(); g.ellipse(fx, fy, S * 0.3, S * 0.12, 0, 0, Math.PI * 2); g.fill();
    blit(g, hero(look, S, 0), fx, fy - bob);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return cv;
}

/** A boulder (or two) sitting on a tile, anchored at the tile's ground centre. */
export function rock(theme: Theme, T: number, variant: number) {
  return cached(`rock:${theme}:${T}:${variant % 6}`, T * 1.1, T * 1.0, T * 0.55, T * 0.75, g => {
    const r = rng(variant * 53 + 5), lw = Math.max(1.5, T * 0.014);
    const base = theme === 'forest' ? '#8d93a0' : theme === 'cave' ? '#9a7c62' : theme === 'desert' ? '#c98e56' : theme === 'mountain' ? '#7d8594' : '#8a86a0';
    ell(g, 0, 0, T * 0.4, T * 0.17); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fill();
    const n = 1 + (variant % 3 === 0 ? 1 : 0) + (variant % 5 === 0 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const ox = k === 0 ? 0 : (r() - 0.5) * T * 0.4, oy = k === 0 ? 0 : r() * T * 0.06, sc = k === 0 ? 1 : 0.55;
      const rw = T * 0.3 * sc, rh = T * (0.3 + r() * 0.15) * sc;
      g.beginPath();
      g.moveTo(ox - rw, oy);
      g.bezierCurveTo(ox - rw * 1.1, oy - rh * 0.8, ox - rw * 0.4, oy - rh * 1.25, ox + rw * 0.1, oy - rh * 1.2);
      g.bezierCurveTo(ox + rw * 0.8, oy - rh * 1.15, ox + rw * 1.15, oy - rh * 0.5, ox + rw, oy);
      g.closePath();
      paint(g, base, lw, 0.3, -0.35, oy - rh * 1.2, oy);
      g.strokeStyle = 'rgba(40,30,40,0.35)'; g.lineWidth = lw * 0.7;
      g.beginPath(); g.moveTo(ox - rw * 0.2, oy - rh * 0.9); g.lineTo(ox, oy - rh * 0.55); g.lineTo(ox + rw * 0.25, oy - rh * 0.6); g.stroke();
      shine(g, ox - rw * 0.35, oy - rh * 0.85, rw * 0.22, rh * 0.12, 0.3);
      if (theme === 'mountain') { ell(g, ox + rw * 0.05, oy - rh * 1.08, rw * 0.55, rh * 0.18); g.fillStyle = 'rgba(245,248,255,0.9)'; g.fill(); }
      else if (theme === 'desert') { /* bare, sun-baked */ }
      else if (theme === 'forest' || r() < 0.3) { ell(g, ox + rw * 0.1, oy - rh * 1.1, rw * 0.4, rh * 0.15); g.fillStyle = 'rgba(90,170,80,0.55)'; g.fill(); }
    }
  });
}

/** Stairs going down, drawn into a floor tile (anchored at the tile's top corner, like floorTile). */
export function stairs(theme: Theme, T: number) {
  const H = T / 2;
  return cached(`stairs:${theme}:${T}`, T + 2, H + 2, T / 2 + 1, 1, g => {
    const p = THEME[theme];
    poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]); g.fillStyle = '#0c0912'; g.fill();
    g.save(); poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]); g.clip();
    for (let k = 0; k < 5; k++) {        // steps descending towards the far (north-west) corner
      const f = k / 5, f2 = (k + 0.55) / 5;
      const a = (u: number, v: number) => [(u - v) * T / 2, (u + v) * H / 2];
      const [x1, y1] = a(f, 0), [x2, y2] = a(f, 1), [x3, y3] = a(f2, 1), [x4, y4] = a(f2, 0);
      poly(g, [x1, y1 + k * H * 0.12, x2, y2 + k * H * 0.12, x3, y3 + k * H * 0.12, x4, y4 + k * H * 0.12]);
      g.fillStyle = shade(p.floor, -0.15 - k * 0.12); g.fill();
    }
    g.restore();
    g.strokeStyle = shade(p.wallTop, 0.1); g.lineWidth = Math.max(2, T / 40);
    poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]); g.stroke();
  });
}

/** Wooden planks over a chasm, anchored at the tile's top corner. Planks run along the world's x direction. */
export function bridge(T: number) {
  const H = T / 2;
  return cached(`bridge:${T}`, T + 2, H + T * 0.2, T / 2 + 1, 1, g => {
    const a = (u: number, v: number): [number, number] => [(u - v) * T / 2, (u + v) * H / 2];
    for (let k = 0; k < 4; k++) {
      const v0 = 0.08 + k * 0.23, v1 = v0 + 0.19;
      const pts = [...a(-0.02, v0), ...a(1.02, v0), ...a(1.02, v1), ...a(-0.02, v1)];
      poly(g, pts); g.fillStyle = k % 2 ? '#a8743e' : '#b98448'; g.fill();
      g.strokeStyle = 'rgba(60,35,20,0.6)'; g.lineWidth = Math.max(1, T / 90); g.stroke();
      // a thin side to the planks
      const [x1, y1] = a(1.02, v0), [x2, y2] = a(1.02, v1);
      poly(g, [x1, y1, x2, y2, x2, y2 + T * 0.04, x1, y1 + T * 0.04]); g.fillStyle = '#6b4223'; g.fill();
    }
    // rope rails at both edges
    g.strokeStyle = '#d8c08a'; g.lineWidth = Math.max(1.5, T / 70);
    for (const v of [0.04, 0.98]) { const [x1, y1] = a(0, v), [x2, y2] = a(1, v); g.beginPath(); g.moveTo(x1, y1 - T * 0.12); g.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - T * 0.06, x2, y2 - T * 0.12); g.stroke(); }
  });
}

/** The bed under a river tile (the moving water is drawn over it every frame). Anchored at the top corner. */
export function riverbed(theme: Theme, T: number) {
  const H = T / 2;
  return cached(`bed:${theme}:${T}`, T + 2, H + 2, T / 2 + 1, 1, g => {
    poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]);
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0d2a3a'); gr.addColorStop(1, '#16405a');
    g.fillStyle = gr; g.fill();
  });
}

/** A pit or chasm tile: a drop into darkness, with cliff faces on the far sides. Anchored at the top corner. */
export function pit(theme: Theme, T: number, farY: boolean, farX: boolean) {
  const H = T / 2;
  return cached(`pit:${theme}:${T}:${farY}:${farX}`, T + 2, H + 2, T / 2 + 1, 1, g => {
    const p = THEME[theme];
    const dia = () => poly(g, [0, 0, T / 2, H / 2, 0, H, -T / 2, H / 2]);
    if (theme === 'sky') {                        // open sky: see-through, with the island's earthy underside hanging down
      g.save(); dia(); g.clip();
      const D = T * 0.5, earth = (a: number) => `rgba(122,86,56,${a})`;
      if (farY) { poly(g, [0, 0, T / 2, H / 2, T / 2, H / 2 + D, 0, D]); const f = g.createLinearGradient(0, 0, 0, D + H / 2); f.addColorStop(0, earth(1)); f.addColorStop(1, earth(0)); g.fillStyle = f; g.fill();
        g.strokeStyle = '#5fae52'; g.lineWidth = Math.max(2, T / 40); g.beginPath(); g.moveTo(0, 0); g.lineTo(T / 2, H / 2); g.stroke(); }
      if (farX) { poly(g, [-T / 2, H / 2, 0, 0, 0, D, -T / 2, H / 2 + D]); const f = g.createLinearGradient(0, 0, 0, D + H / 2); f.addColorStop(0, earth(0.9)); f.addColorStop(1, earth(0)); g.fillStyle = f; g.fill();
        g.strokeStyle = '#5fae52'; g.lineWidth = Math.max(2, T / 40); g.beginPath(); g.moveTo(-T / 2, H / 2); g.lineTo(0, 0); g.stroke(); }
      g.restore();
      return;
    }
    dia();
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#000000'); gr.addColorStop(1, '#120d1a');
    g.fillStyle = gr; g.fill();
    g.save(); dia(); g.clip();
    const D = T * 0.42;
    // cliff below the far edges: the ground there drops away, so we see its face
    if (farY) {   // edge from top corner (0,0) to right corner (T/2, H/2)
      poly(g, [0, 0, T / 2, H / 2, T / 2, H / 2 + D, 0, D]);
      const f = g.createLinearGradient(0, 0, 0, D + H / 2); f.addColorStop(0, p.wallR); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fill();
    }
    if (farX) {   // edge from left corner (-T/2, H/2) to top corner (0,0)
      poly(g, [-T / 2, H / 2, 0, 0, 0, D, -T / 2, H / 2 + D]);
      const f = g.createLinearGradient(0, 0, 0, D + H / 2); f.addColorStop(0, p.wallL); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fill();
    }
    g.restore();
  });
}
