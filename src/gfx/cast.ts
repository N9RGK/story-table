// Story challenge scenes: a picture of who (or what) the heroes are facing, with the whole party lined up in
// front of it. The character's face changes as the challenge goes (a grumpy troll starts to crack a smile...).
// Drawn with plain canvas shapes, like the rest of the hand-made art, at the screen's sharpness.

export const CASTS = ['troll'] as const;
export type Cast = typeof CASTS[number];
/** How the character feels: before anything, getting there, the heroes won, the heroes lost. */
export type Mood = 'grump' | 'smirk' | 'laugh' | 'smug';

export const W = 520, H = 230;

export function moodFor(wins: number, need: number, done: '' | 'won' | 'lost'): Mood {
  if (done === 'won') return 'laugh';
  if (done === 'lost') return 'smug';
  return wins > 0 && wins >= need / 3 ? 'smirk' : 'grump';
}

/** The backdrop and the character, as a canvas (CSS size W×H, drawn at the screen's pixel ratio). */
export function drawCast(cast: Cast, mood: Mood): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  c.width = W * dpr; c.height = H * dpr;
  c.className = 'cast-bg';
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  if (cast === 'troll') trollScene(g, mood);
  return c;
}

const ell = (g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); };
const fillLine = (g: CanvasRenderingContext2D, fill: string, line = '#2a1d17', lw = 2.5) => { g.fillStyle = fill; g.fill(); g.strokeStyle = line; g.lineWidth = lw; g.stroke(); };

function trollScene(g: CanvasRenderingContext2D, mood: Mood) {
  // Sky, far hills.
  let gr = g.createLinearGradient(0, 0, 0, 140); gr.addColorStop(0, '#8fd0f4'); gr.addColorStop(1, '#d8f0fb');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = '#9cc77a'; g.beginPath(); g.moveTo(0, 120); g.quadraticCurveTo(120, 70, 260, 112); g.quadraticCurveTo(390, 80, W, 108); g.lineTo(W, 150); g.lineTo(0, 150); g.fill();
  // A puffy cloud.
  g.fillStyle = 'rgba(255,255,255,0.9)'; for (const [x, y, r] of [[70, 34, 16], [92, 28, 20], [116, 36, 14], [430, 22, 12], [448, 18, 15], [466, 24, 11]]) { ell(g, x, y, r, r * 0.8); g.fill(); }
  // The river.
  gr = g.createLinearGradient(0, 138, 0, 186); gr.addColorStop(0, '#4fa7d8'); gr.addColorStop(1, '#2f7fb8');
  g.fillStyle = gr; g.fillRect(0, 138, W, 50);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
  for (const [x, y] of [[30, 150], [120, 170], [210, 156], [300, 176], [470, 150], [400, 166]]) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 4, x + 20, y); g.quadraticCurveTo(x + 30, y + 4, x + 40, y); g.stroke(); }
  // The old stone bridge, with its dark arch (the troll's front door).
  g.fillStyle = '#9a8f84'; g.fillRect(150, 52, W - 150, 22);
  g.fillStyle = '#b5aa9e'; g.fillRect(150, 46, W - 150, 8);
  g.strokeStyle = '#5e554d'; g.lineWidth = 2; g.strokeRect(150, 46, W - 150, 28);
  for (let x = 160; x < W; x += 26) { g.beginPath(); g.moveTo(x, 54); g.lineTo(x, 74); g.stroke(); }
  g.fillStyle = '#8d8277'; g.beginPath(); g.moveTo(230, 74); g.lineTo(230, 150); g.lineTo(260, 150); g.quadraticCurveTo(350, 40, 440, 150); g.lineTo(470, 150); g.lineTo(470, 74); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#1e2430'; g.beginPath(); g.moveTo(262, 150); g.quadraticCurveTo(350, 44, 438, 150); g.closePath(); g.fill();
  // Stones on the pillars.
  g.strokeStyle = 'rgba(60,52,46,0.6)'; g.lineWidth = 1.5;
  for (const x0 of [232, 442]) for (let y = 84; y < 148; y += 14) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + 26, y); g.stroke(); }
  // The near bank, where everyone stands.
  g.fillStyle = '#6fae4e'; g.beginPath(); g.moveTo(0, 186); g.quadraticCurveTo(260, 176, W, 188); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  g.fillStyle = '#5c9a3f'; for (let x = 6; x < W; x += 17) { g.beginPath(); g.moveTo(x, 190); g.lineTo(x + 3, 182); g.lineTo(x + 6, 190); g.fill(); }
  // A TOLL sign.
  g.fillStyle = '#7a5230'; g.fillRect(488, 150, 6, 48);
  g.save(); g.translate(491, 150); g.rotate(-0.08);
  g.fillStyle = '#e8c98a'; g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; g.fillRect(-26, -20, 52, 24); g.strokeRect(-26, -20, 52, 24);
  g.fillStyle = '#5a3a1e'; g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('TOLL', 0, -3);
  g.restore();
  troll(g, 350, 212, mood);
}

/** The troll from under the bridge: big, grey-green, in a dressing gown and fluffy pink slippers. Feet at (x, y). */
function troll(g: CanvasRenderingContext2D, x: number, y: number, mood: Mood) {
  const skin = '#86a36a', skinDark = '#5f7d4c', gown = '#7b4fa0', gownDark = '#5b3780';
  const laughing = mood === 'laugh';
  g.save();
  if (laughing) { g.translate(x, y); g.rotate(-0.05); g.translate(-x, -y); }
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.22)'; ell(g, x, y + 2, 62, 9); g.fill();
  // Legs (stubby) and fluffy slippers.
  g.fillStyle = skin; g.fillRect(x - 30, y - 30, 18, 26); g.fillRect(x + 12, y - 30, 18, 26);
  for (const sx of [x - 24, x + 24]) {
    ell(g, sx, y - 6, 24, 11); fillLine(g, '#f4a6c8', '#a55a7c');
    g.fillStyle = '#ffd3e6'; for (let i = -2; i <= 2; i++) { ell(g, sx + i * 8, y - 14, 6, 5); g.fill(); }
  }
  // The dressing gown (a big pear), with stripes and a belt.
  g.beginPath(); g.moveTo(x - 46, y - 26); g.quadraticCurveTo(x - 70, y - 100, x - 40, y - 128); g.lineTo(x + 40, y - 128); g.quadraticCurveTo(x + 70, y - 100, x + 46, y - 26); g.closePath();
  fillLine(g, gown, '#2a1d17', 3);
  g.save(); g.clip();
  g.strokeStyle = gownDark; g.lineWidth = 6; for (let sx = x - 60; sx < x + 70; sx += 18) { g.beginPath(); g.moveTo(sx, y - 130); g.lineTo(sx + 8, y - 20); g.stroke(); }
  g.restore();
  // The gown opens at the front: a hairy green tummy.
  g.beginPath(); g.moveTo(x - 10, y - 126); g.quadraticCurveTo(x - 22, y - 80, x - 6, y - 50); g.lineTo(x + 6, y - 50); g.quadraticCurveTo(x + 22, y - 80, x + 10, y - 126); g.closePath(); fillLine(g, skin, '#2a1d17', 2);
  g.fillStyle = '#f2d45a'; g.fillRect(x - 48, y - 74, 96, 9); g.strokeStyle = '#2a1d17'; g.lineWidth = 2; g.strokeRect(x - 48, y - 74, 96, 9);
  ell(g, x + 4, y - 69, 7, 6); fillLine(g, '#f2d45a');
  // Arms.
  const arm = (pts: number[], w = 15) => { g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#2a1d17'; g.lineWidth = w + 5; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); g.strokeStyle = gown; g.lineWidth = w; g.stroke(); };
  const hand = (hx: number, hy: number) => { ell(g, hx, hy, 11, 10); fillLine(g, skin); };
  if (mood === 'grump') {            // arms folded, very cross
    arm([x - 52, y - 118, x - 46, y - 92, x + 20, y - 96]); hand(x + 24, y - 96);
    arm([x + 52, y - 118, x + 46, y - 86, x - 20, y - 88]); hand(x - 24, y - 88);
  } else if (mood === 'smirk') {     // one hand on hip, one scratching his chin
    arm([x - 52, y - 118, x - 72, y - 92, x - 50, y - 78]); hand(x - 48, y - 78);
    arm([x + 52, y - 118, x + 62, y - 140, x + 30, y - 150]); hand(x + 26, y - 150);
  } else if (mood === 'laugh') {     // holding his tummy, rocking with laughter
    arm([x - 52, y - 118, x - 60, y - 84, x - 24, y - 62]); hand(x - 20, y - 62);
    arm([x + 52, y - 118, x + 60, y - 84, x + 24, y - 62]); hand(x + 20, y - 62);
  } else {                           // hand out for the coin
    arm([x - 52, y - 118, x - 46, y - 92, x + 20, y - 96]); hand(x + 24, y - 96);
    arm([x + 52, y - 118, x + 70, y - 96, x + 96, y - 98]); hand(x + 98, y - 100);
    ell(g, x + 98, y - 114, 9, 9); fillLine(g, '#f6c94c', '#8a6a1a', 2);
  }
  // The head: big and lumpy, with ears.
  const hx = x, hy = y - 152;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(hx + s * 34, hy - 6); g.lineTo(hx + s * 60, hy - 22); g.lineTo(hx + s * 38, hy + 10); g.closePath(); fillLine(g, skin); }
  ell(g, hx, hy, 40, 36); fillLine(g, skin, '#2a1d17', 3);
  g.fillStyle = skinDark; for (const [dx, dy, r] of [[-22, -18, 4], [18, -24, 3], [26, 6, 3]]) { ell(g, hx + dx, hy + dy, r, r); g.fill(); }
  // A few hairs and a nightcap.
  g.strokeStyle = '#2a1d17'; g.lineWidth = 2; for (const dx of [-6, 0, 6]) { g.beginPath(); g.moveTo(hx + dx, hy - 35); g.lineTo(hx + dx * 1.6, hy - 46); g.stroke(); }
  g.beginPath(); g.moveTo(hx - 30, hy - 22); g.quadraticCurveTo(hx, hy - 60, hx + 30, hy - 22); g.quadraticCurveTo(hx + 50, hy - 40, hx + 58, hy - 14); g.quadraticCurveTo(hx + 30, hy - 32, hx - 30, hy - 22); fillLine(g, '#5fa0d8', '#2a1d17', 2);
  ell(g, hx + 60, hy - 12, 6, 6); fillLine(g, '#ffffff');
  // Eyes and brows.
  const eye = (ex: number, s: number) => {
    if (laughing) { g.strokeStyle = '#2a1d17'; g.lineWidth = 3; g.beginPath(); g.arc(ex, hy - 4, 6, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); return; }
    ell(g, ex, hy - 4, 7, 6); fillLine(g, '#fffbe8', '#2a1d17', 2);
    ell(g, ex + (mood === 'smirk' ? 2 * s : 0), hy - 3, 3, 3); g.fillStyle = '#2a1d17'; g.fill();
    // Brows: down in the middle when cross, one raised when smirking.
    g.lineWidth = 5; g.lineCap = 'round'; g.beginPath();
    if (mood === 'grump' || mood === 'smug') { g.moveTo(ex - 9 * s, hy - 18); g.lineTo(ex + 7 * s, hy - 11); }
    else if (s < 0) { g.moveTo(ex - 9, hy - 16); g.lineTo(ex + 7, hy - 15); }
    else { g.moveTo(ex - 7, hy - 20); g.quadraticCurveTo(ex, hy - 26, ex + 9, hy - 19); }
    g.stroke();
  };
  eye(hx - 15, 1); eye(hx + 15, -1);
  // The nose: big and round.
  ell(g, hx, hy + 8, 13, 11); fillLine(g, '#9bb87c', '#2a1d17', 2.5);
  g.fillStyle = skinDark; ell(g, hx - 5, hy + 12, 2.5, 2); g.fill(); ell(g, hx + 5, hy + 12, 2.5, 2); g.fill();
  // The mouth (with two little tusks).
  g.strokeStyle = '#2a1d17'; g.lineWidth = 3; g.lineCap = 'round';
  const tusk = (tx: number, ty: number) => { g.beginPath(); g.moveTo(tx - 3, ty); g.lineTo(tx, ty - 9); g.lineTo(tx + 3, ty); g.closePath(); fillLine(g, '#fffbe8', '#2a1d17', 1.5); };
  if (mood === 'grump' || mood === 'smug') {
    g.beginPath(); g.moveTo(hx - 16, hy + 28); g.quadraticCurveTo(hx, hy + (mood === 'smug' ? 22 : 20), hx + 16, hy + 28); g.stroke();
    if (mood === 'smug') { g.beginPath(); g.moveTo(hx + 16, hy + 28); g.lineTo(hx + 20, hy + 24); g.stroke(); }
    tusk(hx - 11, hy + 26); tusk(hx + 11, hy + 26);
  } else if (mood === 'smirk') {
    g.beginPath(); g.moveTo(hx - 16, hy + 25); g.quadraticCurveTo(hx + 4, hy + 30, hx + 18, hy + 20); g.stroke();
    tusk(hx - 10, hy + 26); tusk(hx + 10, hy + 27);
  } else {
    g.beginPath(); g.moveTo(hx - 18, hy + 20); g.quadraticCurveTo(hx, hy + 48, hx + 18, hy + 20); g.closePath(); fillLine(g, '#7a2430');
    ell(g, hx, hy + 32, 8, 5); g.fillStyle = '#e06a7a'; g.fill();
    tusk(hx - 11, hy + 24); tusk(hx + 11, hy + 24);
    // Happy tears and HA HA.
    g.fillStyle = '#7fd0ff'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(hx + s * 24, hy + 2); g.quadraticCurveTo(hx + s * 32, hy + 14, hx + s * 26, hy + 18); g.quadraticCurveTo(hx + s * 18, hy + 12, hx + s * 24, hy + 2); g.fill(); }
    g.fillStyle = '#fff'; g.strokeStyle = '#2a1d17'; g.lineWidth = 4; g.font = '900 22px system-ui, sans-serif'; g.textAlign = 'center';
    for (const [tx, ty, t] of [[hx - 78, hy - 30, 'HA'], [hx + 76, hy - 30, 'HA!'], [hx - 64, hy + 4, 'ho']] as [number, number, string][]) { g.strokeText(t, tx, ty); g.fillText(t, tx, ty); }
  }
  // Steam from his ears when he's cross.
  if (mood === 'grump') { g.fillStyle = 'rgba(255,255,255,0.8)'; for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { ell(g, hx + s * (66 + i * 6), hy - 30 - i * 9, 5 + i * 2, 4 + i * 2); g.fill(); } }
  g.restore();
}
