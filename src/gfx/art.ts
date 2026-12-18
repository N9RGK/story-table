// Placeholder pixel art for rooms: theme tiles, props and monsters, all drawn from code at 16x16.
// Monsters are body + colours + accessories, so bosses are the same creature with a crown.

import { Grid, grid, px, rect, outline, outlineAny, toCanvas } from './pixel';
import type { Theme, PropKind } from '../game/cards';
import type { SimKind } from '../game/sim';

const C = {
  k: '#2a1d2e', white: '#ffffff', eye: '#2a1d2e', gold: '#f2c14e', goldD: '#c08a24', wood: '#9a6436', woodD: '#6b4223',
  red: '#e8484f', pink: '#ff8fb1', flameA: '#ffd34d', flameB: '#ff7a2f', flameC: '#ff4040',
};

// ---------------------------------------------------------------- tiles

interface ThemePal { floor: string[]; wallTop: string; wallFace: string; wallLine: string; door: string; }
const THEME: Record<Theme, ThemePal> = {
  dungeon: { floor: ['#5f5a78', '#58536f', '#655f80'], wallTop: '#8a83a8', wallFace: '#433c5a', wallLine: '#352f48', door: '#8a5a2e' },
  cave:    { floor: ['#7a5a42', '#71523c', '#80624a'], wallTop: '#a07c5c', wallFace: '#4a3328', wallLine: '#3a281f', door: '#5a3a20' },
  forest:  { floor: ['#5aa84f', '#529c48', '#62b257'], wallTop: '#2f7a3c', wallFace: '#245e30', wallLine: '#1b4a25', door: '#c9a26a' },
};

const tileCache = new Map<string, HTMLCanvasElement>();
function cached(key: string, make: () => HTMLCanvasElement) {
  let c = tileCache.get(key);
  if (!c) { c = make(); tileCache.set(key, c); }
  return c;
}

export function floorTile(theme: Theme, v: number): HTMLCanvasElement {
  const variant = v % 8;
  return cached(`f:${theme}:${variant}`, () => {
    const p = THEME[theme], g = grid();
    rect(g, 0, 0, 15, 15, p.floor[variant % 3]);
    const speck = p.floor[(variant + 1) % 3];
    if (theme === 'dungeon') {
      rect(g, 0, 0, 15, 0, p.floor[2]); rect(g, 0, 0, 0, 15, p.floor[2]);    // flagstone edges
      rect(g, 0, 15, 15, 15, p.floor[1]); rect(g, 15, 0, 15, 15, p.floor[1]);
      if (variant === 1) { px(g, 5, 6, '#4b4762'); px(g, 6, 7, '#4b4762'); px(g, 7, 7, '#4b4762'); }
    } else if (theme === 'cave') {
      for (let i = 0; i < 5; i++) px(g, (variant * 7 + i * 5) % 16, (variant * 3 + i * 7) % 16, speck);
      if (variant === 2) { rect(g, 9, 10, 10, 11, '#5e4433'); }
    } else {
      for (let i = 0; i < 4; i++) { const x = (variant * 5 + i * 4) % 15, y = (variant * 7 + i * 6) % 14; px(g, x, y, '#3f8a3a'); px(g, x + 1, y + 1, '#3f8a3a'); }
      if (variant === 3) { px(g, 4, 4, C.white); px(g, 3, 4, '#ffe066'); }
      if (variant === 5) { px(g, 11, 9, '#ff8fd8'); px(g, 12, 9, C.white); }
    }
    return toCanvas(g);
  });
}

export function wallTile(theme: Theme, v: number, openBelow: boolean): HTMLCanvasElement {
  const variant = v % 4;
  return cached(`w:${theme}:${variant}:${openBelow}`, () => {
    const p = THEME[theme], g = grid();
    if (theme === 'forest') {
      // A chunky tree canopy.
      rect(g, 0, 0, 15, 15, p.wallFace);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5 - (variant - 1.5), y - 6.5);
        if (d < 6.5) g[y][x] = d < 3.5 && x < 8 && y < 6 ? '#4fa25a' : p.wallTop;
      }
      if (openBelow) { rect(g, 6, 12, 9, 15, C.woodD); rect(g, 7, 12, 7, 15, C.wood); }
    } else {
      rect(g, 0, 0, 15, 15, p.wallTop);
      if (theme === 'dungeon') {
        for (let y = 2; y < 16; y += 4) rect(g, 0, y, 15, y, p.wallLine);
        for (let y = 0; y < 16; y += 4) { const off = (y / 4) % 2 ? 4 : 0; for (let x = off; x < 16; x += 8) rect(g, x, y, x, y + 1, p.wallLine); }
      } else {
        for (let i = 0; i < 6; i++) px(g, (variant * 5 + i * 3) % 16, (i * 5 + variant) % 16, p.wallFace);
      }
      if (openBelow) {
        rect(g, 0, 9, 15, 15, p.wallFace);
        rect(g, 0, 9, 15, 9, p.wallLine);
        if (theme === 'dungeon') for (let x = (variant % 2) * 4; x < 16; x += 8) rect(g, x, 10, x, 15, p.wallLine);
      }
    }
    return toCanvas(g);
  });
}

export function doorTile(theme: Theme): HTMLCanvasElement {
  return cached(`d:${theme}`, () => {
    const p = THEME[theme], g = grid();
    rect(g, 0, 0, 15, 15, p.floor[0]);
    rect(g, 2, 1, 13, 15, p.door); rect(g, 2, 1, 13, 1, C.woodD);
    for (let x = 5; x < 13; x += 3) rect(g, x, 2, x, 15, C.woodD);
    px(g, 11, 9, C.gold);
    return toCanvas(outline(g));
  });
}

// ---------------------------------------------------------------- props

export function propSprite(kind: PropKind, open: boolean, frame: number): HTMLCanvasElement {
  return cached(`p:${kind}:${open}:${frame % 2}`, () => {
    const g = grid();
    switch (kind) {
      case 'chest':
        rect(g, 2, 7, 13, 14, C.wood); rect(g, 2, 10, 13, 10, C.woodD); rect(g, 2, 7, 2, 14, C.woodD); rect(g, 13, 7, 13, 14, C.woodD);
        if (open) { rect(g, 3, 8, 12, 9, C.gold); px(g, 5, 8, C.white); rect(g, 2, 2, 13, 6, C.woodD); rect(g, 3, 3, 12, 5, C.wood); }
        else { rect(g, 2, 4, 13, 7, C.wood); rect(g, 3, 4, 12, 4, '#b47a48'); rect(g, 7, 8, 8, 10, C.gold); }
        break;
      case 'campfire': {
        rect(g, 2, 12, 13, 14, C.woodD); rect(g, 4, 11, 11, 12, C.wood);
        const f = frame % 2;
        rect(g, 5, 6 + f, 10, 11, C.flameB); rect(g, 6, 3 + f, 9, 9, C.flameB); rect(g, 7, 1 + f * 2, 8, 5, C.flameC);
        rect(g, 6, 8, 9, 11, C.flameA); rect(g, 7, 6 - f, 8, 9, C.flameA);
        break;
      }
      case 'barrel':
        rect(g, 4, 3, 11, 14, C.wood); rect(g, 3, 5, 12, 12, C.wood);
        rect(g, 3, 5, 12, 5, C.woodD); rect(g, 3, 12, 12, 12, C.woodD); rect(g, 6, 3, 9, 3, '#b47a48');
        break;
      case 'crate':
        rect(g, 2, 4, 13, 14, '#c48a4a'); rect(g, 2, 4, 13, 5, '#d9a560');
        rect(g, 2, 4, 2, 14, C.woodD); rect(g, 13, 4, 13, 14, C.woodD); rect(g, 2, 14, 13, 14, C.woodD); rect(g, 2, 9, 13, 9, C.woodD);
        for (let k = 0; k < 9; k++) { px(g, 3 + k, 13 - k, C.wood); px(g, 4 + k, 13 - k, C.wood); }
        break;
      case 'pot':
        rect(g, 5, 4, 10, 5, '#c0603a'); rect(g, 4, 6, 11, 13, '#d9774a'); rect(g, 3, 8, 12, 11, '#d9774a'); rect(g, 5, 14, 10, 14, '#a84e2e');
        rect(g, 4, 8, 11, 8, '#f2c14e'); px(g, 5, 9, '#ffb38a'); px(g, 5, 10, '#ffb38a');
        break;
      case 'mushroom':
        rect(g, 7, 9, 8, 13, '#f3e6cf'); rect(g, 4, 5, 11, 8, C.red); rect(g, 5, 4, 10, 4, C.red);
        px(g, 6, 6, C.white); px(g, 9, 5, C.white); px(g, 10, 7, C.white);
        break;
      case 'bush':
        rect(g, 2, 6, 13, 13, '#3f9446'); rect(g, 4, 4, 11, 14, '#3f9446'); rect(g, 4, 5, 7, 7, '#5fbf5f');
        px(g, 10, 9, '#ff6b8a'); px(g, 5, 11, '#ff6b8a');
        break;
      case 'torch': {
        rect(g, 7, 8, 8, 14, C.woodD); const f = frame % 2;
        rect(g, 6, 4 + f, 9, 7, C.flameB); rect(g, 7, 2 + f, 8, 6, C.flameA);
        break;
      }
    }
    return toCanvas(outline(g));
  });
}

// ---------------------------------------------------------------- monsters

function monsterGrid(kind: SimKind, boss: boolean, frame: number): Grid {
  const g = grid();
  const f = frame % 2;
  switch (kind) {
    case 'kobold': {
      const s = '#f08a3c', d = '#b85a22';
      rect(g, 4, 9, 10, 13, s); rect(g, 4, 13, 5, 14 - f, d); rect(g, 9, 13, 10, 14 - (1 - f), d);   // body + feet
      rect(g, 11, 11, 13, 12, s); px(g, 14, 10, s);                                                    // tail
      rect(g, 3, 3, 10, 8, s); rect(g, 1, 6, 3, 8, s); rect(g, 4, 2, 5, 2, d); rect(g, 8, 2, 9, 2, d); // head, snout, horns
      px(g, 5, 5, C.white); px(g, 8, 5, C.white); px(g, 5, 6, C.eye); px(g, 8, 6, C.eye); px(g, 1, 7, C.eye);
      rect(g, 12, 2, 12, 9, C.woodD); rect(g, 11, 0, 13, 1, '#cfd6e0');                                  // spear
      break;
    }
    case 'slime': {
      const s = '#6fdc6a', d = '#3fa84a';
      const top = 5 + f;
      rect(g, 3, top + 2, 12, 14, s); rect(g, 5, top, 10, top + 1, s); rect(g, 2, 11, 13, 14, s);
      rect(g, 2, 14, 13, 14, d); px(g, 5, top + 1, C.white); px(g, 6, top + 1, C.white);
      rect(g, 6, 9, 6, 10, C.eye); rect(g, 9, 9, 9, 10, C.eye); px(g, 7, 12, d); px(g, 8, 12, d);
      break;
    }
    case 'skeleton': {
      const b = '#f1ede4', d = '#b8b2a6';
      rect(g, 4, 1, 11, 7, b); rect(g, 5, 8, 10, 8, b); rect(g, 5, 4, 6, 5, C.eye); rect(g, 9, 4, 10, 5, C.eye); px(g, 7, 7, d); px(g, 8, 7, d);
      rect(g, 7, 9, 8, 13, b); rect(g, 5, 10, 10, 10, d); rect(g, 5, 12, 10, 12, d);
      rect(g, 3, 10 - f, 3, 12, b); rect(g, 12, 10 - (1 - f), 12, 12, b);
      rect(g, 6, 14, 6, 15, b); rect(g, 9, 14, 9, 15, b);
      break;
    }
    case 'goblin': {
      const s = '#7cc95a', d = '#4f9a3a', t = '#8a5a2e';
      rect(g, 4, 3, 11, 8, s); rect(g, 1, 4, 3, 5, s); rect(g, 12, 4, 14, 5, s); px(g, 0, 3, s); px(g, 15, 3, s);  // big ears
      px(g, 6, 5, C.white); px(g, 9, 5, C.white); px(g, 6, 6, C.eye); px(g, 9, 6, C.eye); rect(g, 6, 8, 9, 8, d); px(g, 7, 8, C.white);
      rect(g, 5, 9, 10, 13, t); rect(g, 5, 13, 10, 13, '#6b4223'); rect(g, 5, 14, 6, 14 + f, d); rect(g, 9, 14, 10, 15 - f, d);
      rect(g, 4, 10, 4, 12, s); rect(g, 11, 10, 11, 12, s);
      break;
    }
    case 'rat': {
      const s = '#9b95a8', d = '#6f6980';
      rect(g, 3, 9, 11, 13, s); rect(g, 1, 10, 3, 12, s); px(g, 0, 11, C.pink); px(g, 3, 9, C.pink); px(g, 4, 8, s);
      px(g, 2, 10, C.eye); rect(g, 12, 12, 14, 12, C.pink); px(g, 15, 11 - f, C.pink);
      rect(g, 4, 14, 4, 14, d); rect(g, 9, 14, 9, 14, d);
      break;
    }
    case 'bat': {
      const s = '#7a52b8', d = '#553484';
      rect(g, 6, 6, 9, 10, s); px(g, 6, 5, s); px(g, 9, 5, s); px(g, 7, 7, C.white); px(g, 8, 7, C.white); px(g, 7, 10, C.white);
      if (f) { rect(g, 1, 4, 5, 7, d); rect(g, 10, 4, 14, 7, d); px(g, 0, 3, d); px(g, 15, 3, d); }
      else { rect(g, 1, 8, 5, 10, d); rect(g, 10, 8, 14, 10, d); px(g, 0, 11, d); px(g, 15, 11, d); }
      break;
    }
    case 'chicken': {
      const w = '#fbf7ee', d = '#d8cfbd';
      rect(g, 4, 7, 11, 12, w); rect(g, 9, 4, 12, 8, w); rect(g, 3, 8, 4, 10, d);   // body, head, tail
      px(g, 11, 5, C.eye); rect(g, 13, 6, 14, 6, '#f5a623'); rect(g, 10, 3, 11, 3, C.red); px(g, 12, 7, C.red);
      rect(g, 6, 9, 8, 10, d);
      rect(g, 6, 13, 6, 14 - f, '#f5a623'); rect(g, 9, 13, 9, 14 - (1 - f), '#f5a623');
      break;
    }
  }
  if (boss) { rect(g, 4, 0, 11, 1, C.gold); px(g, 4, 0, C.goldD); px(g, 7, 0, C.red); px(g, 11, 0, C.goldD); }
  return outline(g);
}

export function monsterSprite(kind: SimKind, boss: boolean, frame: number): HTMLCanvasElement {
  return cached(`m:${kind}:${boss}:${frame % 2}`, () => toCanvas(monsterGrid(kind, boss, frame)));
}

// ---------------------------------------------------------------- pets

export function hawkSprite(frame: number): HTMLCanvasElement {
  return cached(`pet:hawk:${frame % 2}`, () => {
    const g = grid();
    const b = '#8a5a2e', l = '#e9d3a8', y = '#f2c14e';
    rect(g, 6, 6, 9, 10, b); rect(g, 7, 7, 8, 9, l);                 // body
    rect(g, 6, 3, 9, 5, b); px(g, 7, 4, '#ffffff'); px(g, 7, 4, C.eye); px(g, 10, 5, y); px(g, 10, 4, y);   // head, beak
    if (frame % 2) { rect(g, 1, 4, 5, 6, b); rect(g, 10, 4, 14, 6, b); px(g, 0, 3, b); px(g, 15, 3, b); }
    else { rect(g, 1, 8, 5, 9, b); rect(g, 10, 8, 14, 9, b); px(g, 0, 10, b); px(g, 15, 10, b); }
    rect(g, 7, 11, 8, 12, b); px(g, 6, 12, y); px(g, 9, 12, y);      // tail, feet
    return toCanvas(outline(g));
  });
}

// ---------------------------------------------------------------- puzzles, traps and atmosphere

export function gateTile(theme: Theme, open: boolean): HTMLCanvasElement {
  return cached(`gate:${theme}:${open}`, () => {
    const g = grid();
    rect(g, 0, 0, 15, 15, THEME[theme].floor[0]);
    rect(g, 0, 0, 1, 15, '#5a5470'); rect(g, 14, 0, 15, 15, '#5a5470');           // posts
    if (open) { rect(g, 2, 0, 13, 2, '#6b6980'); for (let x = 3; x < 13; x += 3) px(g, x, 3, '#6b6980'); }
    else {
      for (let x = 3; x < 13; x += 3) rect(g, x, 0, x, 15, '#8d93a6');
      rect(g, 2, 3, 13, 3, '#6b6980'); rect(g, 2, 11, 13, 11, '#6b6980');
      for (let x = 3; x < 13; x += 3) px(g, x, 15, '#cfd6e0');
    }
    return toCanvas(outline(g));
  });
}
export function plateTile(pressed: boolean): HTMLCanvasElement {
  return cached(`plate:${pressed}`, () => {
    const g = grid();
    rect(g, 2, 2, 13, 13, pressed ? '#5fbf5f' : '#9a94b0'); rect(g, 3, 3, 12, 12, pressed ? '#7fe07f' : '#b8b2cc');
    px(g, 7, 7, pressed ? '#ffffff' : '#6b6980'); px(g, 8, 8, pressed ? '#ffffff' : '#6b6980');
    return toCanvas(outline(g));
  });
}
export function leverSprite(on: boolean): HTMLCanvasElement {
  return cached(`lever:${on}`, () => {
    const g = grid();
    rect(g, 4, 11, 11, 14, '#6b6980'); rect(g, 5, 11, 10, 11, '#8d93a6');
    if (on) { for (let k = 0; k < 6; k++) px(g, 8 + k, 10 - k, C.woodD); rect(g, 13, 3, 14, 4, '#5fbf5f'); }
    else { for (let k = 0; k < 6; k++) px(g, 7 - k, 10 - k, C.woodD); rect(g, 1, 3, 2, 4, C.red); }
    return toCanvas(outline(g));
  });
}
export function blockSprite(): HTMLCanvasElement {
  return cached('block', () => {
    const g = grid();
    rect(g, 1, 2, 14, 14, '#8d93a6'); rect(g, 1, 2, 14, 4, '#b8bdcc'); rect(g, 1, 13, 14, 14, '#6b6980');
    px(g, 4, 7, '#6b6980'); px(g, 10, 9, '#6b6980'); px(g, 7, 11, '#6b6980');
    return toCanvas(outline(g));
  });
}
export function trapTile(theme: Theme, fired: boolean): HTMLCanvasElement {
  return cached(`trap:${theme}:${fired}`, () => {
    const g = grid();
    if (fired) {
      rect(g, 2, 2, 13, 13, '#4b4762');
      for (const [x, y] of [[4, 4], [8, 4], [12, 4], [6, 8], [10, 8], [4, 12], [8, 12], [12, 12]]) { px(g, x, y, '#e2e8f0'); px(g, x, y + 1, '#a9b4c4'); }
    } else {                                                // just a slightly odd tile, for sharp eyes
      px(g, 3, 3, 'rgba(0,0,0,0.25)'); px(g, 12, 3, 'rgba(0,0,0,0.25)'); px(g, 3, 12, 'rgba(0,0,0,0.25)'); px(g, 12, 12, 'rgba(0,0,0,0.25)');
      rect(g, 4, 4, 11, 4, 'rgba(0,0,0,0.12)'); rect(g, 4, 11, 11, 11, 'rgba(255,255,255,0.12)');
      return toCanvas(g);
    }
    return toCanvas(outline(g));
  });
}
export function puddleSprite(eye: number): HTMLCanvasElement {
  // eye: 0 none, 1 popping up, 2 up and looking, 3 blinking
  return cached(`puddle:${eye}`, () => {
    const g = grid();
    rect(g, 2, 10, 13, 13, '#3c7bd0'); rect(g, 1, 11, 14, 12, '#3c7bd0'); rect(g, 4, 10, 8, 10, '#7fb6ff');
    if (eye) {
      const top = eye === 1 ? 7 : 3;
      rect(g, 7, top + 3, 8, 11, '#6fdc6a');
      if (eye !== 3) { rect(g, 6, top, 9, top + 3, '#ffffff'); px(g, 8, top + 1, C.eye); px(g, 8, top + 2, C.eye); }
      else rect(g, 6, top + 2, 9, top + 2, '#6fdc6a');
    }
    return toCanvas(outline(g));
  });
}
export function holeSprite(rat: boolean): HTMLCanvasElement {
  return cached(`hole:${rat}`, () => {
    const g = grid();
    rect(g, 5, 10, 10, 15, '#1b1428'); rect(g, 6, 9, 9, 9, '#1b1428');
    if (rat) { rect(g, 6, 12, 9, 15, '#9b95a8'); px(g, 6, 11, '#ff8fb1'); px(g, 9, 11, '#ff8fb1'); px(g, 7, 13, C.eye); px(g, 8, 13, C.eye); px(g, 7, 15, '#ff8fb1'); }
    return toCanvas(g);
  });
}
export function iceBlock(): HTMLCanvasElement {
  return cached('ice', () => {
    const g = grid();
    rect(g, 1, 0, 14, 15, 'rgba(160,225,255,0.55)'); rect(g, 2, 1, 4, 5, 'rgba(255,255,255,0.7)'); rect(g, 12, 9, 13, 13, 'rgba(255,255,255,0.4)');
    return toCanvas(outlineAny(g, '#bfefff'));
  });
}
export function ashPile(): HTMLCanvasElement {
  return cached('ash', () => {
    const g = grid();
    rect(g, 3, 12, 12, 15, '#5a5470'); rect(g, 5, 10, 10, 11, '#6b6980'); px(g, 7, 9, '#6b6980');
    px(g, 5, 13, '#2a1d2e'); px(g, 9, 13, '#2a1d2e'); rect(g, 6, 14, 8, 14, '#2a1d2e');      // two blinking eyes in the ash
    return toCanvas(g);
  });
}
export function skeletonFlash(): HTMLCanvasElement {
  return cached('xray', () => {
    const g = grid();
    rect(g, 4, 2, 11, 8, '#ffffff'); rect(g, 5, 4, 6, 5, '#2a1d2e'); rect(g, 9, 4, 10, 5, '#2a1d2e');
    rect(g, 7, 9, 8, 13, '#ffffff'); rect(g, 5, 10, 10, 10, '#ffffff'); rect(g, 5, 12, 10, 12, '#ffffff'); rect(g, 6, 14, 6, 15, '#ffffff'); rect(g, 9, 14, 9, 15, '#ffffff');
    return toCanvas(g);
  });
}
