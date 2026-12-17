// Placeholder hero sprites, drawn as 16x16 pixel art from simple shapes plus an outline pass.
// Built from parts (body, head, class gear) the same way the paper-doll monsters will be.

import type { HeroClass, HeroColor } from '../net/protocol';

const HERO_COLORS: Record<HeroColor, [string, string]> = {
  red: ['#e8484f', '#a8283a'], orange: ['#f4913a', '#b85a22'], yellow: ['#f6d34a', '#c09a28'],
  green: ['#5ec45a', '#2f8a44'], teal: ['#3cc6b8', '#1f8580'], blue: ['#4a8cf0', '#2c55b0'],
  purple: ['#9b62e0', '#6436a8'], pink: ['#f17bc0', '#b84a8c'],
};
export const colorSwatch = (c: HeroColor) => HERO_COLORS[c][0];

const P = {
  k: '#2a1d2e', skin: '#f6c7a0', cheek: '#f08f8f', eye: '#2a1d2e', hair: '#7a4a2a',
  steel: '#a9b4c4', steelL: '#e2e8f0', gold: '#f2c14e', wood: '#9a6436', woodD: '#6b4223',
  white: '#ffffff', orb: '#7fe6ff', heart: '#ff5d8f', boot: '#5a3a28',
};

type Grid = (string | null)[][];
const N = 16;

function grid(): Grid { return Array.from({ length: N }, () => Array<string | null>(N).fill(null)); }
function px(g: Grid, x: number, y: number, c: string) { if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = c; }
function rect(g: Grid, x0: number, y0: number, x1: number, y1: number, c: string) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(g, x, y, c);
}
function outline(g: Grid) {
  const out = grid();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (g[y][x]) { out[y][x] = g[y][x]; continue; }
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy]?.[x + dx]);
    if (near) out[y][x] = P.k;
  }
  return out;
}

function heroGrid(cls: HeroClass, color: HeroColor): Grid {
  const [c, d] = HERO_COLORS[color];
  const g = grid();
  const robe = cls === 'wizard' || cls === 'healer';
  // Body and legs.
  if (robe) { rect(g, 5, 10, 10, 14, c); rect(g, 5, 14, 10, 14, d); }
  else { rect(g, 5, 10, 10, 12, c); rect(g, 5, 12, 10, 12, d); rect(g, 6, 13, 7, 14, P.boot); rect(g, 9, 13, 10, 14, P.boot); }
  rect(g, 4, 10, 4, 11, c); rect(g, 11, 10, 11, 11, c);      // arms
  px(g, 4, 12, P.skin); px(g, 11, 12, P.skin);                // hands
  // Big head.
  rect(g, 4, 3, 11, 9, P.skin); px(g, 4, 3, null as any); px(g, 11, 3, null as any); px(g, 4, 9, null as any); px(g, 11, 9, null as any);
  rect(g, 4, 3, 11, 4, P.hair); rect(g, 4, 5, 4, 6, P.hair); rect(g, 11, 5, 11, 6, P.hair);
  rect(g, 6, 6, 6, 7, P.eye); rect(g, 9, 6, 9, 7, P.eye); px(g, 6, 6, P.white);  px(g, 9, 6, P.white);
  px(g, 5, 8, P.cheek); px(g, 10, 8, P.cheek);

  switch (cls) {
    case 'warrior':
      rect(g, 4, 2, 11, 4, P.steel); rect(g, 4, 2, 11, 2, P.steelL); px(g, 7, 1, P.gold); px(g, 8, 1, P.gold);
      rect(g, 3, 4, 3, 6, P.steel); rect(g, 12, 4, 12, 6, P.steel);
      rect(g, 13, 4, 13, 10, P.steelL); rect(g, 12, 11, 14, 11, P.gold); rect(g, 13, 12, 13, 13, P.woodD);  // sword
      rect(g, 1, 9, 3, 12, d); px(g, 2, 10, P.gold);                                                         // shield
      break;
    case 'wizard':
      rect(g, 3, 3, 12, 3, d); rect(g, 5, 2, 10, 2, c); rect(g, 6, 1, 9, 1, c); rect(g, 8, 0, 9, 0, c);
      px(g, 7, 2, P.gold);
      rect(g, 5, 8, 10, 10, P.white); px(g, 5, 8, P.skin); px(g, 10, 8, P.skin); rect(g, 7, 11, 8, 11, P.white);  // beard
      rect(g, 2, 5, 2, 14, P.wood); rect(g, 1, 3, 3, 4, P.orb);                                                     // staff
      break;
    case 'ranger':
      rect(g, 3, 2, 12, 4, d); rect(g, 3, 5, 3, 8, d); rect(g, 12, 5, 12, 8, d); px(g, 13, 3, d); px(g, 14, 4, d);  // hood
      for (let y = 6; y <= 13; y++) px(g, y < 8 || y > 11 ? 2 : 1, y, P.wood);                                      // bow
      rect(g, 3, 6, 3, 13, P.white);
      break;
    case 'healer':
      rect(g, 4, 3, 11, 3, P.white); px(g, 7, 3, P.heart); px(g, 8, 3, P.heart);                                    // headband
      rect(g, 13, 5, 13, 14, P.wood); px(g, 12, 2, P.heart); px(g, 14, 2, P.heart); rect(g, 12, 3, 14, 3, P.heart); px(g, 13, 4, P.heart);
      rect(g, 7, 11, 8, 12, P.white); px(g, 7, 11, P.heart);
      break;
  }
  return outline(g);
}

const cache = new Map<string, HTMLCanvasElement>();
/** A 16x16 canvas of the hero; draw it scaled with image smoothing off. */
export function heroSprite(cls: HeroClass, color: HeroColor): HTMLCanvasElement {
  const key = cls + ':' + color;
  let cv = cache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d')!;
  const g = heroGrid(cls, color);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (g[y][x]) { ctx.fillStyle = g[y][x]!; ctx.fillRect(x, y, 1, 1); }
  cache.set(key, cv);
  return cv;
}

/** A canvas element showing a bouncing hero at `scale`x, for HTML screens. */
export function heroPortrait(cls: HeroClass, color: HeroColor, scale = 5, phase = Math.random() * 6): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = N * scale; cv.height = (N + 2) * scale;
  cv.className = 'portrait';
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const src = heroSprite(cls, color);
  const draw = (t: number) => {
    if (!cv.isConnected && t > 1000) return;              // stop when removed from the page
    const bob = Math.round((Math.sin(t / 220 + phase) + 1) * 0.5) ;  // 0 or 1 pixel: a chunky retro hop
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.fillRect(4 * scale, (N + 0.5) * scale, 8 * scale, scale);
    ctx.drawImage(src, 0, (1 - bob) * scale, N * scale, N * scale);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return cv;
}
