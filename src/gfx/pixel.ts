// Tiny pixel-art helpers: draw into a grid with shapes, add a dark outline, turn into a canvas.

export const OUTLINE = '#2a1d2e';
export type Grid = (string | null)[][];
export const N = 16;

export function grid(): Grid { return Array.from({ length: N }, () => Array<string | null>(N).fill(null)); }
export function px(g: Grid, x: number, y: number, c: string) { if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = c; }
export function rect(g: Grid, x0: number, y0: number, x1: number, y1: number, c: string) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(g, x, y, c);
}
export function outline(g: Grid) {
  const out = grid();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (g[y][x]) { out[y][x] = g[y][x]; continue; }
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy]?.[x + dx]);
    if (near) out[y][x] = OUTLINE;
  }
  return out;
}


export function gridN(w: number, h: number): Grid { return Array.from({ length: h }, () => Array<string | null>(w).fill(null)); }
export function outlineAny(g: Grid, color = OUTLINE): Grid {
  const h = g.length, w = g[0].length, out = gridN(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g[y][x]) { out[y][x] = g[y][x]; continue; }
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy]?.[x + dx])) out[y][x] = color;
  }
  return out;
}
export function toCanvas(g: Grid): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = g[0].length; cv.height = g.length;
  const ctx = cv.getContext('2d')!;
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) if (g[y][x]) { ctx.fillStyle = g[y][x]!; ctx.fillRect(x, y, 1, 1); }
  return cv;
}
