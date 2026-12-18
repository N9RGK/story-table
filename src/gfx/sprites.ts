// Placeholder hero sprites, drawn as 16x16 pixel art from simple shapes plus an outline pass.
// Built from parts (body, head, class gear) the same way the paper-doll monsters will be.

import type { HeroClass, HeroColor, HeroKind } from '../net/protocol';
import type { Slot } from '../game/progress';
import { ITEM } from '../game/progress';

export type Gear = Partial<Record<Slot, string>>;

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

import { Grid, N, grid, px, rect, outline } from './pixel';

function heroGrid(cls: HeroClass, color: HeroColor, gear: Gear = {}, frame = 0, kind: HeroKind = 'human'): Grid {
  const [c, d] = HERO_COLORS[color];
  const g = grid();
  const robe = cls === 'wizard' || cls === 'healer';
  const shirt = gear.shirt ? ITEM.get(gear.shirt) : undefined;
  // A cape goes behind everything, and flutters.
  if (shirt && shirt.id.endsWith('cape')) {
    rect(g, 3, 10, 12, 14, shirt.color);
    if (frame % 2) { px(g, 2, 13, shirt.color); px(g, 2, 14, shirt.color); px(g, 13, 12, shirt.color); }
    else { px(g, 13, 13, shirt.color); px(g, 13, 14, shirt.color); px(g, 2, 12, shirt.color); }
    rect(g, 4, 15, 11, 15, shirt.color);
  }
  const skin = kind === 'orc' ? '#86c96a' : kind === 'dragonkin' ? '#5ec4a8' : P.skin;
  const hair = kind === 'elf' ? '#f2d97a' : kind === 'halfling' ? '#8a5a2e' : kind === 'dragonkin' ? '#3c8f7a' : P.hair;
  // Body and legs.
  if (kind === 'mermaid') {                          // a fish tail instead of legs
    rect(g, 5, 10, 10, 12, c); rect(g, 6, 13, 9, 13, '#3cc6b8'); rect(g, 7, 14, 8, 14, '#3cc6b8');
    if (frame % 2) { rect(g, 4, 15, 7, 15, '#2a9a8e'); rect(g, 8, 15, 11, 15, '#2a9a8e'); } else { rect(g, 5, 15, 10, 15, '#2a9a8e'); }
    px(g, 7, 13, '#7fe6d8'); px(g, 8, 14, '#7fe6d8');
  } else if (robe) { rect(g, 5, 10, 10, 14, c); rect(g, 5, 14, 10, 14, d); }
  else { rect(g, 5, 10, 10, 12, c); rect(g, 5, 12, 10, 12, d); rect(g, 6, 13, 7, 14, P.boot); rect(g, 9, 13, 10, 14, P.boot); }
  rect(g, 4, 10, 4, 11, c); rect(g, 11, 10, 11, 11, c);      // arms
  px(g, 4, 12, skin); px(g, 11, 12, skin);                    // hands
  if (cls === 'barbarian') { rect(g, 4, 10, 4, 11, skin); rect(g, 11, 10, 11, 11, skin); }   // bare arms
  // Big head.
  rect(g, 4, 3, 11, 9, skin); px(g, 4, 3, null as any); px(g, 11, 3, null as any); px(g, 4, 9, null as any); px(g, 11, 9, null as any);
  rect(g, 4, 3, 11, 4, hair); rect(g, 4, 5, 4, 6, hair); rect(g, 11, 5, 11, 6, hair);
  rect(g, 6, 6, 6, 7, P.eye); rect(g, 9, 6, 9, 7, P.eye); px(g, 6, 6, P.white);  px(g, 9, 6, P.white);
  px(g, 5, 8, P.cheek); px(g, 10, 8, P.cheek);
  // Kinds: little things that say who you are at a glance.
  if (kind === 'elf') { px(g, 3, 5, skin); px(g, 2, 4, skin); px(g, 12, 5, skin); px(g, 13, 4, skin); }
  if (kind === 'orc') { px(g, 6, 9, P.white); px(g, 9, 9, P.white); px(g, 6, 8, P.white); px(g, 9, 8, P.white); }
  if (kind === 'dragonkin') { px(g, 5, 2, '#f2e6c8'); px(g, 10, 2, '#f2e6c8'); px(g, 4, 1, '#f2e6c8'); px(g, 11, 1, '#f2e6c8'); px(g, 7, 7, '#3c8f7a'); px(g, 12, 13, skin); px(g, 13, 14, skin); }
  if (kind === 'halfling') { px(g, 4, 2, hair); px(g, 6, 2, hair); px(g, 9, 2, hair); px(g, 11, 2, hair); if (!robe) { px(g, 5, 14, '#c88a5a'); px(g, 11, 14, '#c88a5a'); } }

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
    case 'paladin':                                                 // big, brash and SHINY
      rect(g, 3, 1, 12, 4, P.gold); rect(g, 4, 1, 11, 1, '#fff2b0'); rect(g, 7, 0, 8, 0, '#e8484f'); px(g, 6, 0, '#e8484f'); px(g, 9, 0, '#e8484f');   // helm + plume
      rect(g, 2, 9, 4, 11, P.gold); rect(g, 11, 9, 13, 11, P.gold); px(g, 2, 9, '#fff2b0'); px(g, 13, 9, '#fff2b0');                                 // shoulders
      rect(g, 5, 10, 10, 11, '#fff2b0'); px(g, 7, 10, '#e8484f'); px(g, 8, 10, '#e8484f'); px(g, 7, 11, '#e8484f'); px(g, 8, 11, '#e8484f');          // shiny chest
      rect(g, 14, 2, 14, 10, P.steelL); rect(g, 13, 11, 15, 11, P.gold); px(g, 15, 1, '#ffffff');                                                   // big sword
      break;
    case 'barbarian':                                               // wild hair, fur, a big axe
      rect(g, 3, 2, 12, 4, '#c0602a'); rect(g, 2, 4, 3, 8, '#c0602a'); rect(g, 12, 4, 13, 8, '#c0602a'); px(g, 5, 1, '#c0602a'); px(g, 9, 1, '#c0602a');
      rect(g, 5, 12, 10, 12, '#8a6a4a'); px(g, 6, 12, '#5a4030'); px(g, 9, 12, '#5a4030');                                                           // fur belt
      rect(g, 13, 3, 13, 13, P.wood); rect(g, 14, 3, 15, 6, P.steel); px(g, 15, 3, P.steelL); rect(g, 12, 4, 12, 5, P.steel);                          // axe
      break;
    case 'thief':                                                   // hood, mask, dagger
      rect(g, 3, 2, 12, 4, '#3a3450'); rect(g, 3, 5, 3, 8, '#3a3450'); rect(g, 12, 5, 12, 8, '#3a3450');
      rect(g, 5, 6, 10, 6, '#2a1d2e'); px(g, 6, 6, P.white); px(g, 9, 6, P.white);                                                                     // eye mask
      rect(g, 5, 10, 10, 10, '#3a3450');
      rect(g, 12, 10, 12, 12, P.steelL); px(g, 12, 13, P.woodD);                                                                                     // dagger
      px(g, 4, 13, P.gold);                                                                                                                         // coin pouch
      break;
    case 'healer':
      rect(g, 4, 3, 11, 3, P.white); px(g, 7, 3, P.heart); px(g, 8, 3, P.heart);                                    // headband
      rect(g, 13, 5, 13, 14, P.wood); px(g, 12, 2, P.heart); px(g, 14, 2, P.heart); rect(g, 12, 3, 14, 3, P.heart); px(g, 13, 4, P.heart);
      rect(g, 7, 11, 8, 12, P.white); px(g, 7, 11, P.heart);
      break;
  }
  dressUp(g, cls, gear, robe);
  return outline(g);
}

/** Draws visible gear on top: hats, big shoulder pads, shoes, a glowing weapon, a trinket. Big and chunky so
 *  it reads at a glance on a tiny sprite. */
function dressUp(g: Grid, cls: HeroClass, gear: Gear, robe: boolean) {
  const hat = gear.hat && ITEM.get(gear.hat);
  if (hat) {
    rect(g, 4, 0, 11, 2, null as any);                       // clear class headgear above the head
    switch (hat.id) {
      case 'propeller': rect(g, 4, 2, 11, 4, '#4a8cf0'); px(g, 5, 3, '#e8484f'); px(g, 9, 3, '#f6d34a'); rect(g, 7, 1, 8, 1, P.k); rect(g, 4, 0, 11, 0, '#e8484f'); break;
      case 'chef': rect(g, 5, 0, 10, 3, '#ffffff'); rect(g, 4, 1, 11, 2, '#ffffff'); rect(g, 4, 4, 11, 4, '#e6e6e6'); break;
      case 'cone': rect(g, 7, 0, 8, 1, '#ff8a3c'); rect(g, 6, 2, 9, 2, '#ffffff'); rect(g, 5, 3, 10, 3, '#ff8a3c'); rect(g, 3, 4, 12, 4, '#ff8a3c'); break;
      case 'crown': rect(g, 4, 2, 11, 3, P.gold); px(g, 4, 1, P.gold); px(g, 7, 1, P.gold); px(g, 8, 1, P.gold); px(g, 11, 1, P.gold); px(g, 7, 2, '#e8484f'); break;
      case 'viking': rect(g, 4, 2, 11, 4, '#cfd6e0'); rect(g, 4, 4, 11, 4, '#9aa5b5'); px(g, 2, 1, '#fff6e0'); px(g, 3, 2, '#fff6e0'); px(g, 3, 3, '#fff6e0'); px(g, 13, 1, '#fff6e0'); px(g, 12, 2, '#fff6e0'); px(g, 12, 3, '#fff6e0'); break;
      case 'partyhat': rect(g, 7, 0, 8, 0, '#ffe066'); rect(g, 6, 1, 9, 1, '#ff8fd8'); rect(g, 5, 2, 10, 2, '#ff8fd8'); rect(g, 4, 3, 11, 3, '#ff8fd8'); px(g, 6, 2, '#4a8cf0'); px(g, 9, 3, '#5ec45a'); break;
      case 'froghat': rect(g, 4, 1, 11, 4, '#5ec45a'); rect(g, 4, 0, 6, 1, '#5ec45a'); rect(g, 9, 0, 11, 1, '#5ec45a'); px(g, 5, 0, '#ffffff'); px(g, 10, 0, '#ffffff'); px(g, 5, 1, P.k); px(g, 10, 1, P.k); break;
      default: rect(g, 4, 2, 11, 4, hat.color);
    }
  }
  const shirt = gear.shirt && ITEM.get(gear.shirt);
  if (shirt && !shirt.id.endsWith('cape')) {                // shoulder pads: HUGE
    rect(g, 1, 9, 4, 11, shirt.color); rect(g, 11, 9, 14, 11, shirt.color);
    rect(g, 1, 9, 4, 9, '#ffffff'); rect(g, 11, 9, 14, 9, '#ffffff');
    if (shirt.id === 'spiky') { px(g, 1, 8, '#e2e8f0'); px(g, 3, 8, '#e2e8f0'); px(g, 12, 8, '#e2e8f0'); px(g, 14, 8, '#e2e8f0'); }
  } else if (shirt) rect(g, 5, 10, 10, 10, shirt.color);    // cape clasp
  const shoes = gear.shoes && ITEM.get(gear.shoes);
  if (shoes) {
    if (robe) { rect(g, 5, 15, 7, 15, shoes.color); rect(g, 8, 15, 10, 15, shoes.color); }
    else { rect(g, 6, 13, 7, 14, shoes.color); rect(g, 9, 13, 10, 14, shoes.color); px(g, 5, 14, shoes.color); px(g, 11, 14, shoes.color); }
  }
  const weapon = gear.weapon && ITEM.get(gear.weapon);
  if (weapon) {                                             // sparkles where the weapon is
    const spots: Record<HeroClass, [number, number][]> = {
      warrior: [[14, 4], [12, 6], [14, 8]], ranger: [[0, 6], [0, 10], [1, 13]], healer: [[15, 3], [12, 6], [15, 6]], wizard: [[0, 2], [4, 3], [1, 6]],
      paladin: [[15, 3], [13, 5], [15, 8]], barbarian: [[15, 2], [14, 7], [12, 3]], thief: [[13, 9], [13, 11], [11, 11]],
    };
    for (const [x, y] of spots[cls]) px(g, x, y, weapon.color);
  }
  const trinket = gear.trinket && ITEM.get(gear.trinket);
  if (trinket) { px(g, 7, 10, trinket.color); px(g, 8, 10, trinket.color); }
}

const cache = new Map<string, HTMLCanvasElement>();
/** A 16x16 canvas of the hero; draw it scaled with image smoothing off. */
export function heroSprite(cls: HeroClass, color: HeroColor, gear: Gear = {}, frame = 0, kind: HeroKind = 'human'): HTMLCanvasElement {
  const caped = !!gear.shirt?.endsWith('cape') || kind === 'mermaid';
  const key = cls + ':' + color + ':' + kind + ':' + JSON.stringify(gear) + ':' + (caped ? frame % 2 : 0);
  let cv = cache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d')!;
  const g = heroGrid(cls, color, gear, frame, kind);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (g[y][x]) { ctx.fillStyle = g[y][x]!; ctx.fillRect(x, y, 1, 1); }
  cache.set(key, cv);
  return cv;
}

/** A canvas element showing a bouncing hero at `scale`x, for HTML screens. */
export function heroPortrait(cls: HeroClass, color: HeroColor, scale = 5, phase = Math.random() * 6, gear: Gear = {}, kind: HeroKind = 'human'): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = N * scale; cv.height = (N + 2) * scale;
  cv.className = 'portrait';
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const src0 = heroSprite(cls, color, gear, 0, kind), src1 = heroSprite(cls, color, gear, 1, kind);
  const draw = (t: number) => {
    if (!cv.isConnected && t > 1000) return;              // stop when removed from the page
    const bob = Math.round((Math.sin(t / 220 + phase) + 1) * 0.5) ;  // 0 or 1 pixel: a chunky retro hop
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.fillRect(4 * scale, (N + 0.5) * scale, 8 * scale, scale);
    ctx.drawImage(Math.floor(t / 300) % 2 ? src1 : src0, 0, (1 - bob) * scale, N * scale, N * scale);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return cv;
}
