// Draws a room and everyone in it, and (for kids) reads the controls: keyboard, or a touch joystick.
// Other bodies are drawn a little in the past, smoothly between the GM's updates; your own hero moves
// instantly on your screen (predicted with the same movement code) and is nudged to the GM's truth.

import type { Room } from '../game/room';
import { T } from '../game/room';
import { Input, NO_INPUT, Snapshot, SimEvent, stepHero } from '../game/sim';
import type { PartyMember } from '../net/protocol';
import { floorTile, wallTile, doorTile, propSprite, monsterSprite } from '../gfx/art';
import { heroSprite } from '../gfx/sprites';

const TILE = 16;
const INTERP_MS = 110;
const MAX_PIXELS = 1920 * 1080;

interface Effect { kind: 'text' | 'spark'; x: number; y: number; vx: number; vy: number; t: number; life: number; text?: string; color: string; }

export class RoomView {
  readonly el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private snaps: { at: number; s: Snapshot }[] = [];
  private me?: { x: number; y: number; face: number; moving: boolean };
  private input: Input = { ...NO_INPUT };
  private keys = new Set<string>();
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private effects: Effect[] = [];
  private raf = 0;
  private last = performance.now();
  private disposers: (() => void)[] = [];
  private stickEl?: HTMLDivElement;
  private knobEl?: HTMLDivElement;
  private waveUntil = 0;

  constructor(private room: Room, private opts: {
    party: () => PartyMember[];
    myHeroId?: string;                       // set for kids: enables controls and prediction
    onInput?: (inp: Input) => void;
  }) {
    this.el = document.createElement('div');
    this.el.className = 'room-view';
    this.cv = document.createElement('canvas');
    this.ctx = this.cv.getContext('2d')!;
    this.el.append(this.cv);
    if (opts.myHeroId) this.controls();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.el);
    this.disposers.push(() => ro.disconnect());
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  dispose() { cancelAnimationFrame(this.raf); for (const d of this.disposers) d(); this.el.remove(); }

  pushState(s: Snapshot) {
    this.snaps.push({ at: performance.now(), s });
    if (this.snaps.length > 30) this.snaps.shift();
    if (this.opts.myHeroId) {
      const h = s.h.find(h => h[0] === this.opts.myHeroId);
      if (h) {
        const sx = h[1] / 100, sy = h[2] / 100;
        if (!this.me) this.me = { x: sx, y: sy, face: h[3], moving: false };
        else {
          const err = Math.hypot(sx - this.me.x, sy - this.me.y);
          if (err > 1.5) { this.me.x = sx; this.me.y = sy; }                     // way off: snap
          else if (err > 0.05 && !this.me.moving) { this.me.x += (sx - this.me.x) * 0.3; this.me.y += (sy - this.me.y) * 0.3; }
          else if (err > 0.6) { this.me.x += (sx - this.me.x) * 0.1; this.me.y += (sy - this.me.y) * 0.1; }
        }
      }
    }
  }

  event(e: SimEvent) {
    if (e.kind === 'chest') {
      const p = this.room.props[e.i];
      if (!p) return;
      const who = this.opts.party().find(m => m.id === e.by)?.name || 'Someone';
      const silly = ['BURP!', 'Ta-daa!', 'Ooh, shiny!', '*chest sneezes*', 'Hello, gold!'][e.i % 5];
      this.fx({ kind: 'text', x: p.x, y: p.y - 0.8, vx: 0, vy: -0.6, t: 0, life: 1.8, text: silly, color: '#ffe066' });
      this.fx({ kind: 'text', x: p.x, y: p.y - 0.2, vx: 0, vy: -0.4, t: 0, life: 1.8, text: `${who} found treasure`, color: '#ffffff' });
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
        this.fx({ kind: 'spark', x: p.x, y: p.y - 0.3, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, t: 0, life: 0.9, color: i % 3 ? '#f2c14e' : '#ffffff' });
      }
    }
  }
  private fx(e: Effect) { this.effects.push(e); if (this.effects.length > 200) this.effects.shift(); }

  // ------------------------------------------------------------ controls

  private controls() {
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', ' '].includes(k)) {
        if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
        e.preventDefault();
        if (down) this.keys.add(k); else this.keys.delete(k);
        if (k === ' ' && down) this.wave();
      }
    };
    const kd = (e: KeyboardEvent) => onKey(e, true), ku = (e: KeyboardEvent) => onKey(e, false);
    const blur = () => this.keys.clear();
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
    this.disposers.push(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); });

    // Touch joystick: put a thumb down anywhere on the left two thirds of the room and drag.
    this.stickEl = document.createElement('div'); this.stickEl.className = 'stick';
    this.knobEl = document.createElement('div'); this.knobEl.className = 'knob';
    this.stickEl.append(this.knobEl);
    this.el.append(this.stickEl);
    const R = 48;
    const down = (e: PointerEvent) => {
      if (this.stick || e.pointerType === 'mouse' && e.button !== 0) return;
      const rect = this.el.getBoundingClientRect();
      if (e.clientX - rect.left > rect.width * 0.67 && e.pointerType !== 'mouse') return;
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      this.el.setPointerCapture?.(e.pointerId);
      Object.assign(this.stickEl!.style, { display: 'block', left: `${e.clientX - rect.left - R}px`, top: `${e.clientY - rect.top - R}px` });
      this.knobEl!.style.transform = 'translate(0px,0px)';
    };
    const move = (e: PointerEvent) => {
      if (!this.stick || e.pointerId !== this.stick.id) return;
      let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.stick.x = dx / R; this.stick.y = dy / R;
      this.knobEl!.style.transform = `translate(${dx}px,${dy}px)`;
    };
    const up = (e: PointerEvent) => {
      if (!this.stick || e.pointerId !== this.stick.id) return;
      this.stick = null; this.stickEl!.style.display = 'none';
    };
    this.el.addEventListener('pointerdown', down);
    this.el.addEventListener('pointermove', move);
    this.el.addEventListener('pointerup', up);
    this.el.addEventListener('pointercancel', up);

    const btn = document.createElement('button');
    btn.className = 'act-btn wave-btn'; btn.textContent = '👋'; btn.title = 'Wave (space)';
    btn.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.wave(); });
    this.el.append(btn);
  }

  private wave() { this.waveUntil = performance.now() + 300; }

  private readInput(): Input {
    let mx = 0, my = 0;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) mx -= 1;
    if (k.has('d') || k.has('arrowright')) mx += 1;
    if (k.has('w') || k.has('arrowup')) my -= 1;
    if (k.has('s') || k.has('arrowdown')) my += 1;
    if (this.stick) { mx = this.stick.x; my = this.stick.y; if (Math.hypot(mx, my) < 0.2) mx = my = 0; }
    return { mx, my, wave: performance.now() < this.waveUntil };
  }

  // ------------------------------------------------------------ drawing

  private scale = 3;
  private resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (r.width * r.height)));
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px';
    const fit = Math.min(this.cv.width / (this.room.w * TILE), this.cv.height / ((this.room.h + 0.6) * TILE));
    this.scale = fit >= 2 && Math.floor(fit) / fit > 0.85 ? Math.floor(fit) : fit;   // crisp whole-number pixels unless that wastes the screen
  }

  private frame(now: number) {
    this.raf = requestAnimationFrame(t => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.opts.myHeroId) {
      this.input = this.readInput();
      this.opts.onInput?.(this.input);
      if (this.me) stepHero(this.room, this.me, this.input, dt);
    }
    this.draw(now, dt);
  }

  private bodies(now: number) {
    // Interpolate between the two snapshots around (now - INTERP_MS).
    const target = now - INTERP_MS;
    const sn = this.snaps;
    if (!sn.length) return null;
    let a = sn[0], b = sn[sn.length - 1];
    for (let i = sn.length - 1; i > 0; i--) if (sn[i - 1].at <= target) { a = sn[i - 1]; b = sn[i]; break; }
    const f = b.at === a.at ? 1 : Math.max(0, Math.min(1, (target - a.at) / (b.at - a.at)));
    const lerp = (p: number, q: number) => (p + (q - p) * f) / 100;
    const heroes = b.s.h.map(hb => {
      const ha = a.s.h.find(h => h[0] === hb[0]) || hb;
      return { id: hb[0], x: lerp(ha[1], hb[1]), y: lerp(ha[2], hb[2]), face: hb[3], moving: !!hb[4], wave: hb[5] / 10 };
    });
    const monsters = b.s.m.map(mb => {
      const ma = a.s.m.find(m => m[0] === mb[0]) || mb;
      return { i: mb[0], x: lerp(ma[1], mb[1]), y: lerp(ma[2], mb[2]), face: mb[3] };
    });
    return { heroes, monsters, open: new Set(b.s.c) };
  }

  private draw(now: number, dt: number) {
    const { ctx, room } = this;
    const W = this.cv.width, H = this.cv.height, s = this.scale;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1b1428'; ctx.fillRect(0, 0, W, H);
    const ox = Math.round((W - room.w * TILE * s) / 2), oy = Math.round((H - room.h * TILE * s) / 2 + TILE * s * 0.3);
    const P = (x: number) => Math.round(x * TILE * s);
    const theme = room.card.theme;
    const frame = Math.floor(now / 250);

    // Ground and walls.
    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
      const t = room.tiles[y * room.w + x], v = room.deco[y * room.w + x];
      const img = t === T.Wall ? wallTile(theme, v, y + 1 < room.h && room.tiles[(y + 1) * room.w + x] !== T.Wall)
        : t === T.Door ? doorTile(theme) : floorTile(theme, v);
      ctx.drawImage(img, ox + P(x), oy + P(y), P(1), P(1));
    }

    // Everything that stands up, drawn back to front.
    const b = this.bodies(now);
    type D = { y: number; draw: () => void };
    const list: D[] = [];
    room.props.forEach((p, i) => list.push({ y: p.y, draw: () => {
      const img = propSprite(p.kind, b?.open.has(i) ?? false, frame);
      ctx.drawImage(img, ox + P(p.x - 0.5), oy + P(p.y - 0.75), P(1), P(1));
    } }));
    if (b) {
      for (const m of b.monsters) {
        const spec = room.monsters[m.i];
        if (!spec) continue;
        const size = spec.boss ? 1.5 : 1;
        list.push({ y: m.y, draw: () => {
          const img = monsterSprite(spec.kind, spec.boss, frame + m.i);
          const bob = spec.kind === 'bat' ? Math.sin(now / 150 + m.i) * 0.15 - 0.3 : 0;
          this.shadow(ox + P(m.x), oy + P(m.y + 0.15), P(0.35 * size));
          this.sprite(img, ox + P(m.x), oy + P(m.y - 0.55 * size + bob), P(size), m.face < 0);
          if (spec.boss && spec.name) this.label(spec.name, ox + P(m.x), oy + P(m.y - 0.6 * size - 0.05), '#ffd34d');
        } });
      }
      const party = this.opts.party();
      for (const h of b.heroes) {
        const mine = h.id === this.opts.myHeroId;
        const pos = mine && this.me ? this.me : h;
        const member = party.find(p => p.id === h.id);
        if (!member) continue;
        list.push({ y: pos.y, draw: () => {
          const moving = mine && this.me ? this.me.moving : h.moving;
          const hop = moving ? Math.abs(Math.sin(now / 90)) * 0.12 : 0;
          const squash = moving ? 1 + Math.sin(now / 45) * 0.04 : 1;
          this.shadow(ox + P(pos.x), oy + P(pos.y + 0.15), P(0.32));
          this.sprite(heroSprite(member.cls, member.color), ox + P(pos.x), oy + P(pos.y - 0.6 - hop), P(1), (mine && this.me ? this.me.face : h.face) < 0, squash);
          this.label(member.name, ox + P(pos.x), oy + P(pos.y - 0.62 - hop), mine ? '#ffe066' : '#ffffff');
          if (h.wave > 0) this.bubble(['Hi!', 'Hooray!', 'Yo!', 'Hee hee!'][h.id.charCodeAt(0) % 4], ox + P(pos.x), oy + P(pos.y - 1.05));
        } });
      }
    }
    list.sort((p, q) => p.y - q.y).forEach(d => d.draw());

    // Night: darkness with warm light around campfires, torches and heroes.
    if (room.card.night && b) {
      const dark = this.darkness(W, H);
      const g = dark.getContext('2d')!;
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(8,6,28,0.82)'; g.clearRect(0, 0, W, H); g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'destination-out';
      const light = (x: number, y: number, r: number) => {
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      };
      for (const p of room.props) if (p.kind === 'campfire' || p.kind === 'torch')
        light(ox + P(p.x), oy + P(p.y), P(p.kind === 'campfire' ? 3.6 + Math.sin(now / 120) * 0.15 : 2.2));
      for (const h of b.heroes) light(ox + P(h.x), oy + P(h.y - 0.4), P(1.5));
      ctx.drawImage(dark, 0, 0);
    }

    // Effects.
    for (const e of this.effects) {
      e.t += dt; e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.kind === 'spark') { e.vy += 6 * dt; ctx.fillStyle = e.color; ctx.fillRect(ox + P(e.x), oy + P(e.y), Math.max(2, s * 2), Math.max(2, s * 2)); }
      else { ctx.globalAlpha = Math.max(0, 1 - e.t / e.life); this.label(e.text!, ox + P(e.x), oy + P(e.y), e.color, 1.6); ctx.globalAlpha = 1; }
    }
    this.effects = this.effects.filter(e => e.t < e.life);
  }

  private darkCanvas?: HTMLCanvasElement;
  private darkness(W: number, H: number) {
    if (!this.darkCanvas || this.darkCanvas.width !== W || this.darkCanvas.height !== H) {
      this.darkCanvas = document.createElement('canvas'); this.darkCanvas.width = W; this.darkCanvas.height = H;
    }
    return this.darkCanvas;
  }

  private shadow(x: number, y: number, r: number) {
    const c = this.ctx;
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.beginPath(); c.ellipse(x, y, r, r * 0.4, 0, 0, Math.PI * 2); c.fill();
  }
  private sprite(img: CanvasImageSource, cx: number, top: number, size: number, flip: boolean, squash = 1) {
    const c = this.ctx;
    c.save();
    c.translate(cx, top + size);
    c.scale(flip ? -1 / squash : 1 / squash, squash);
    c.drawImage(img, -size / 2, -size, size, size);
    c.restore();
  }
  private label(text: string, x: number, y: number, color: string, big = 1) {
    const c = this.ctx;
    const px = Math.max(10, Math.round(this.scale * 4.2 * big));
    c.font = `800 ${px}px ui-rounded, system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'bottom';
    y = Math.max(px + 2, y);
    c.lineWidth = Math.max(2, px / 4); c.strokeStyle = 'rgba(20,12,30,0.9)';
    c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
  }
  private bubble(text: string, x: number, y: number) {
    const c = this.ctx;
    const px = Math.max(11, Math.round(this.scale * 4.5));
    c.font = `800 ${px}px ui-rounded, system-ui, sans-serif`;
    const w = c.measureText(text).width + px, h = px * 1.5;
    c.fillStyle = '#ffffff';
    c.beginPath(); c.roundRect(x - w / 2, y - h, w, h, px / 2); c.fill();
    c.beginPath(); c.moveTo(x - px / 3, y); c.lineTo(x, y + px / 2); c.lineTo(x + px / 3, y); c.fill();
    c.fillStyle = '#2b2140'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y - h / 2);
  }
}
