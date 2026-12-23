// Draws a room and everyone in it, and (for kids) reads the controls: keyboard, or touch joystick and buttons.
// Other bodies are drawn a little in the past, smoothly between the GM's updates; your own hero moves
// instantly on your screen (predicted with the same movement code) and is nudged to the GM's truth.
// All the juice lives here: coin fountains, poofs, BONK!s, ghosts, banners and the end-of-room tally.

import { RANK, RANK_NAMES } from '../game/sim';
import { drawTime } from '../net/telemetry';
import type { QuestMark } from '../game/quest';
import { goalLine } from '../game/quest';
import type { Room } from '../game/room';
import { T } from '../game/room';
import type { Pilot } from './pilot';
import { tune, onTune } from './tune';
import {
  Input, Snapshot, SimEvent, stepHero, ABILITIES, EMOTES, SIM_KINDS, PROJ_KINDS, HF, MF, HeroState, YOINK, BREATH, KIND_PERKS, DRAGON_ABILITIES,
} from '../game/sim';
import type { PartyMember } from '../net/protocol';
import * as hd from '../gfx/hd';
import { applyOn } from '../game/mapdef';
import { blit } from '../gfx/hd';
import { statsOf, levelForXp, pendingPicks, gearPowers } from '../game/progress';
import { sfx, say as speak, Pri } from '../audio/audio';

const INTERP_MS = 110;
const MAX_PIXELS = 3840 * 2160;
const EMOTE_ICONS = ['👋', '🙌', '💃', '🦘'];
const EMOTE_WORDS = [['Hi!', 'Hello!', 'Yoo-hoo!'], ['Yay!', 'Woo!', 'Hooray!'], ['♪', '♫', '♪♫'], ['Boing!', 'Wheee!', 'Hup!']];
const HIT_WORDS = ['BONK!', 'POW!', 'WHACK!', 'BOP!', 'THWACK!', 'ZAP!'];

// Press counters live outside any one view, so a new room (or a rejoin) never re-sends an old press.
const counters = new Map<string, { a: number[]; e: [number, number] }>();

type Fx =
  | { kind: 'text'; x: number; y: number; vy: number; t: number; life: number; text: string; color: string; size: number }
  | { kind: 'spark'; x: number; y: number; vx: number; vy: number; t: number; life: number; color: string; size: number; grav: number }
  | { kind: 'coin'; x: number; y: number; vx: number; vy: number; t: number; to: string; done: boolean }
  | { kind: 'ring'; x: number; y: number; t: number; life: number; r: number; color: string }
  | { kind: 'arc'; x: number; y: number; ax: number; ay: number; t: number; life: number; r: number; spread: number; color: string };

interface HeroDraw { id: string; x: number; y: number; face: number; flags: number; hp: number; maxHp: number; emote: number; emoteT: number; revive: number; gold: number; cd: number[]; }

export class RoomView {
  readonly el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private snaps: { at: number; s: Snapshot }[] = [];
  private me?: { x: number; y: number; face: number; moving: boolean; dash: HeroState['dash']; ghost: boolean; speedMul: number; kind?: string; dragon?: number; flyT?: number };
  private myState?: HeroDraw;
  private keys = new Set<string>();
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private fx: Fx[] = [];
  private raf = 0;
  private last = performance.now();
  private disposers: (() => void)[] = [];
  private stickEl?: HTMLDivElement;
  private knobEl?: HTMLDivElement;
  private abilityBtns: HTMLButtonElement[] = [];
  private hud?: HTMLDivElement;
  private shake = 0;
  private drawn = new Map<string, { x: number; y: number }>();     // where heroes were drawn this frame (for coins)
  private banner?: HTMLDivElement;
  private hawkDive = new Map<string, { at: number; x: number; y: number }>();
  private puzzle: { o: boolean; l: number[]; b: [number, number][]; t: number[] } = { o: false, l: [], b: [], t: [] };
  private uhoh = new Map<string, number>();
  private zapAt = new Map<string, number>();
  private sneezeAt = performance.now() + 15000;
  private flourish = new Map<string, { at: number; cls: string }>();
  private flash = 0;
  onPickButton?: () => void;
  onBagButton?: () => void;

  constructor(private room: Room, private opts: {
    party: () => PartyMember[];
    myHeroId?: string;                       // set for kids: enables controls and prediction
    onInput?: (inp: Input) => void;
    shared?: boolean;
    steal?: boolean;                         // the table allows pickpocketing (thief's third button)
    pilot?: Pilot;                           // something else drives the hero (the testkit's robot heroes)
    watcher?: boolean;                       // watching without a hero: sees the map like the GM, but no GM secrets
  }) {
    this.el = document.createElement('div');
    this.el.className = 'room-view';
    this.cv = document.createElement('canvas');
    this.ctx = this.cv.getContext('2d')!;
    this.el.append(this.cv);
    room.gone = room.gone || new Set();
    if (opts.myHeroId) {
      if (!counters.has(opts.myHeroId)) counters.set(opts.myHeroId, { a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
      const c = counters.get(opts.myHeroId)!; while (c.a.length < 6) c.a.push(0);
      this.controls();
      this.hud = document.createElement('div');    // my hearts, gold, level and backpack, top left
      this.hud.className = 'hud';
      this.el.append(this.hud);
    }
    if (!opts.myHeroId) {                    // the GM can drag the map to look around; double-click to follow the party again
      let drag: { x: number; y: number; px: number; py: number } | null = null;
      const k = () => this.cv.width / Math.max(1, this.cv.clientWidth);
      this.cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y }; this.cv.setPointerCapture(e.pointerId); });
      this.cv.addEventListener('pointermove', e => { if (drag) { this.pan.x = drag.px - (e.clientX - drag.x) * k(); this.pan.y = drag.py - (e.clientY - drag.y) * k(); } });
      const end = () => { drag = null; };
      this.cv.addEventListener('pointerup', end); this.cv.addEventListener('pointercancel', end);
      this.cv.addEventListener('dblclick', () => { this.pan.x = 0; this.pan.y = 0; });
      this.cv.title = 'Drag to look around · double-click to follow the party';
    }
    this.offTune = onTune(k => { if (k === 'zoom' || k === 'sharpness') this.resize(); if (k === 'wallHeight' || k === 'zoom') this.floorCache = undefined; if (k === 'miniSize') this.miniDirty = true; });
    this.noZoom();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.el);
    this.disposers.push(() => ro.disconnect());
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  /** Tablets: while a room is up, the page must not zoom (a pinch or a double tap used to zoom in, and then every
   *  touch was taken as "move" so it couldn't be undone). Entering a room also snaps any zoom back to normal. */
  private noZoom() {
    const meta = document.querySelector('meta[name=viewport]') as HTMLMetaElement | null;
    const was = meta?.content;
    if (meta) meta.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';
    const stop = (e: Event) => e.preventDefault();
    let lastTap = 0;
    const dbl = (e: TouchEvent) => { const now = e.timeStamp; if (now - lastTap < 350 && e.touches.length <= 1) e.preventDefault(); lastTap = now; };
    const pinch = (e: TouchEvent) => { if (e.touches.length > 1 && !(e.target as HTMLElement)?.closest?.('.act-btn, .pad, .emotes')) e.preventDefault(); };
    document.addEventListener('gesturestart', stop as any, { passive: false } as any);
    document.addEventListener('gesturechange', stop as any, { passive: false } as any);
    document.addEventListener('touchend', dbl, { passive: false });
    document.addEventListener('touchmove', pinch, { passive: false });
    document.documentElement.classList.add('no-zoom');
    this.disposers.push(() => {
      if (meta && was != null) meta.content = was;
      document.removeEventListener('gesturestart', stop as any); document.removeEventListener('gesturechange', stop as any);
      document.removeEventListener('touchend', dbl); document.removeEventListener('touchmove', pinch);
      document.documentElement.classList.remove('no-zoom');
    });
  }

  private pauseEl?: HTMLElement;
  /** A big "paused" sign over the room. */
  private showPaused(by?: string) {
    if (!this.paused) { this.pauseEl?.remove(); this.pauseEl = undefined; return; }
    if (!this.pauseEl) { this.pauseEl = document.createElement('div'); this.pauseEl.className = 'paused-sign'; this.el.append(this.pauseEl); }
    this.pauseEl.innerHTML = '';
    const b = document.createElement('b'); b.textContent = '⏸ Paused';
    const small = document.createElement('small'); small.textContent = by ? `${by} paused the game` : 'Take a breather!';
    this.pauseEl.append(b, small);
  }
  pausedBy(by: string) { if (this.paused) this.showPaused(by); }

  dispose() { cancelAnimationFrame(this.raf); for (const d of this.disposers) d(); this.offTune?.(); this.el.remove(); }

  private get counter() { return counters.get(this.opts.myHeroId!)!; }
  private member(id: string) { return this.opts.party().find(m => m.id === id); }

  /** Game speed and pause, from the GM's latest update. */
  pace = 1;
  paused = false;
  private questDone = new Set<number>();
  private lunges = new Map<string, { at: number; ax: number; ay: number; spin?: boolean }>();

  pushState(s: Snapshot) {
    this.snaps.push({ at: performance.now(), s });
    if (s.x && this.room.wired) for (const id of s.x) if (Number.isInteger(id)) applyOn(this.room, id);   // gates and secret walls that opened
    if (s.qd) for (const g of s.qd) if (!this.questDone.has(g)) { this.questDone.add(g); this.questPop(g); }
    const v = Number(s.v); this.pace = Number.isFinite(v) && v > 0 ? Math.max(0.3, Math.min(1.5, v / 100)) : 1;
    const wasPaused = this.paused; this.paused = s.pz === 1;
    if (wasPaused !== this.paused) this.showPaused();
    if (this.snaps.length > 30) this.snaps.shift();
    if (this.opts.myHeroId) {                       // kids: keep collision in step for prediction (the GM's room is the real one)
      this.room.gone = new Set(s.g);
      this.room.gateOpen = !!s.z.o;
      this.room.blocks = s.z.b.map(([x, y]) => ({ x, y }));
    }
    const mine = this.opts.myHeroId ? s.h.find(h => h[0] === this.opts.myHeroId) : undefined;
    if (mine) {
      const sx = mine[1] / 100, sy = mine[2] / 100, flags = mine[4];
      this.myState = { id: mine[0], x: sx, y: sy, face: mine[3], flags, hp: mine[5], maxHp: mine[6], emote: mine[7], emoteT: mine[8] / 10, revive: mine[9] / 10, gold: mine[10], cd: mine[11] };
      if (!this.me) this.me = { x: sx, y: sy, face: mine[3], moving: false, dash: null, ghost: false, speedMul: 1, kind: this.member(mine[0])?.kind };
      else {
        this.me.kind = this.member(mine[0])?.kind;
        this.me.dragon = flags & HF.dragon ? 1 : 0;
        this.me.flyT = flags & HF.fly ? 1 : 0;
        this.me.ghost = !!(flags & HF.ghost);
        const mem = this.member(mine[0]);
        if (mem) this.me.speedMul = 1 + Math.max(-0.5, Math.min(0.6, statsOf(mem.prog).speed + (KIND_PERKS[mem.kind || 'human'].speed || 0)));
        const err = Math.hypot(sx - this.me.x, sy - this.me.y);
        if (err > 1.4 || flags & HF.dash) { this.me.x = sx; this.me.y = sy; }           // way off, or dashing: trust the GM
        else if (err > 0.05 && !this.me.moving) { this.me.x += (sx - this.me.x) * 0.3; this.me.y += (sy - this.me.y) * 0.3; }
        else if (err > 0.5) { this.me.x += (sx - this.me.x) * 0.12; this.me.y += (sy - this.me.y) * 0.12; }
      }
      this.updateHud();
    }
  }

  // ------------------------------------------------------------ events -> effects

  event(e: SimEvent) {
    const say = (x: number, y: number, text: string, color = '#ffffff', size = 1.4, life = 1.2) =>
      this.add({ kind: 'text', x, y, vy: -0.7, t: 0, life, text, color, size });
    const sparks = (x: number, y: number, n: number, colors: string[], speed = 3, grav = 6, size = 1) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
        this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.4, t: 0, life: 0.5 + Math.random() * 0.5,
          color: colors[i % colors.length], size, grav });
      }
    };
    const coins = (x: number, y: number, n: number, to: string[]) => {
      const show = Math.min(18, Math.max(1, n));
      for (let i = 0; i < show; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, s = 3 + Math.random() * 3;
        this.add({ kind: 'coin', x, y: y - 0.3, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: -i * 0.02, to: to[i % to.length] || '', done: false });
      }
    };
    const hp = (id: string) => this.drawn.get(id);
    const mine = (id: string) => id === this.opts.myHeroId;
    const SOUND: Record<string, [Parameters<typeof sfx>[0], number]> = {
      sword: ['slash', 1], bonk: ['bonkstaff', 1], bash: ['shield', 1], dash: ['dashwind', 1.1], bow: ['twang', 1], missile: ['missile', 1],
      fireball: ['fire', 1], frost: ['frost', 1], heal: ['chime', 1], bubble: ['bubbles', 1], blink: ['warp', 1],
      smite: ['smite', 1], rally: ['horn', 1], dazzle: ['dazzle', 1], chop: ['chop', 1], berserk: ['roar', 1], stab: ['shing', 1],
      vanish: ['poof', 1], toss: ['spin', 1], yoink: ['yoink', 1], breath: ['breath', 1],
      chomp: ['bonkstaff', 0.7], tailspin: ['spin', 0.7], roar: ['roar', 1.15], dragon: ['poof', 0.8], undragon: ['poof', 1.3],
      fly: ['dashwind', 0.9], land: ['pop', 0.8],
      stomp: ['boom', 1.3], flamering: ['fire', 1.3], moonshot: ['missile', 0.7], squeak: ['boing', 1.6], whirl: ['spin', 0.8],
    };
    switch (e.k) {
      case 'atk': {
        const snd = SOUND[e.ab]; if (snd) sfx(snd[0], mine(e.id) ? 1 : 0.6, snd[1]);
        const h = hp(e.id); if (!h) return;
        const ax = Number(e.ax) || 0, ay = Number(e.ay) || 0;
        const swing = (r: number, spread: number, color: string, life = 0.28) => {
          this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life, r, spread, color });
          const d = this.dirE(ax, ay);
          sparks(h.x + d.x * r * 0.55, h.y - 0.3 + d.y * r * 0.3, 7, [color, '#ffffff'], 3.2, 0, 0.9);
          if (mine(e.id)) this.shake = Math.max(this.shake, 0.06);
        };
        if (['sword', 'bonk', 'smite', 'chop', 'stab', 'chomp'].includes(e.ab)) this.lunges.set(e.id, { at: performance.now(), ax, ay });
        if (e.ab === 'tailspin') this.lunges.set(e.id, { at: performance.now(), ax, ay, spin: true });
        if (e.ab === 'sword') swing(1.65, 1.7, '#e8f4ff');
        else if (e.ab === 'bonk') swing(1.45, 1.4, '#ffb8e6');
        else if (e.ab === 'bash') sparks(h.x, h.y, 8, ['#d8cfbd', '#a99f8e'], 2.5, 2);
        else if (e.ab === 'frost') for (let i = 0; i < 16; i++) {
          const dd = this.dirE(ax, ay), a = Math.atan2(dd.y, dd.x) + (Math.random() - 0.5) * 1.4, s = 3 + Math.random() * 3;
          this.add({ kind: 'spark', x: h.x, y: h.y - 0.3, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: 0.5, color: i % 2 ? '#bff3ff' : '#ffffff', size: 1.4, grav: 0 });
        }
        else if (e.ab === 'heal') this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.6, r: 3, color: '#ff8fc8' });
        else if (e.ab === 'bubble') this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.6, r: 2.6, color: '#9fe7ff' });
        else if (e.ab === 'blink') sparks(h.x, h.y - 0.3, 12, ['#b48cff', '#ffffff'], 2, 0, 1.2);
        else if (e.ab === 'dash') sparks(h.x, h.y, 6, ['#ffffff', '#d8cfbd'], 1.5, 0);
        else if (e.ab === 'smite') { swing(1.7, 1.7, '#fff2b0', 0.32); sparks(h.x + this.dirE(ax, ay).x, h.y - 0.3 + this.dirE(ax, ay).y * 0.5, 10, ['#fff2b0', '#ffffff'], 3); }
        else if (e.ab === 'chop') swing(1.7, 1.9, '#ffb38a', 0.3);
        else if (e.ab === 'stab') swing(1.3, 0.9, '#dfe8ff', 0.2);
        else if (e.ab === 'rally') { this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.7, r: 3.5, color: '#fff2b0' }); say(h.x, h.y - 1.3, 'FOR THE KINGDOM!', '#fff2b0', 1.3, 1.2); }
        else if (e.ab === 'dazzle') { this.flash = 0.12; this.add({ kind: 'ring', x: h.x, y: h.y - 0.4, t: 0, life: 0.4, r: 2.8, color: '#ffffff' }); say(h.x, h.y - 1.3, '✨ DAZZLE! ✨', '#ffffff', 1.3, 1); }
        else if (e.ab === 'berserk') { this.shake = 0.35; say(h.x, h.y - 1.8, 'RAAAAAAH!', '#ff6b4a', 2, 1.4); sparks(h.x, h.y - 0.5, 20, ['#ff6b4a', '#ffffff'], 4, 1, 1.5); }
        else if (e.ab === 'vanish') { sparks(h.x, h.y - 0.3, 22, ['#9a9aa8', '#cfcfcf', '#ffffff'], 2.5, -1, 1.8); say(h.x, h.y - 1.2, '*poof*', '#cfcfcf', 1.2, 0.9); }
        else if (e.ab === 'dragon' || e.ab === 'undragon') {
          const into = e.ab === 'dragon';
          sparks(h.x, h.y - 0.4, 30, into ? ['#ff9f43', '#ffe066', '#7fe6a8', '#ffffff'] : ['#cfcfcf', '#ffffff'], 3.5, -1, 1.6);
          this.add({ kind: 'ring', x: h.x, y: h.y - 0.3, t: 0, life: 0.5, r: 2.2, color: into ? '#ffb347' : '#ffffff' });
          say(h.x, h.y - 1.6, into ? 'RAWR!' : '*poof*', into ? '#ffb347' : '#ffffff', into ? 1.8 : 1.1, 1.2);
          if (into) { this.shake = Math.max(this.shake, 0.2); sfx('roar', 0.7, 1.4); }
          const who = this.member(e.id);
          if (mine(e.id)) speak(into ? 'You\'re a baby dragon! Chomp, breathe fire, and fly over pits and water!' : 'Back to normal!', Pri.Normal);
          else if (into && who) speak(`${who.name} turned into a baby dragon!`, Pri.Chatter);
        }
        else if (e.ab === 'fly' || e.ab === 'land') {
          const up = e.ab === 'fly';
          sparks(h.x, h.y - 0.2, up ? 18 : 10, up ? ['#ffffff', '#bfe9ff', '#ffe066'] : ['#d8cfbd', '#ffffff'], up ? 2.5 : 1.5, up ? -2 : 2, 1.2);
          if (up) say(h.x, h.y - 1.6, 'Whoosh!', '#bfe9ff', 1.3, 1);
          if (mine(e.id)) speak(up ? 'You\'re flying! Over pits, rivers and sky.' : 'Landed!', Pri.Normal);
        }
        else if (e.ab === 'chomp') { swing(1.5, 1.5, '#ffe8c8', 0.24); say(h.x, h.y - 1.3, 'CHOMP!', '#ffe8c8', 1.2, 0.6); }
        else if (e.ab === 'tailspin') {
          // A whirlwind: two rings, a ring of green swooshes all the way round, leaves and dust flying out.
          this.shake = Math.max(this.shake, 0.2);
          this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.5, r: 2.4, color: '#7fe6a8' });
          this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.65, r: 3.0, color: '#ffffff' });
          for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax: Math.cos(a), ay: Math.sin(a), t: -k * 0.08, life: 0.35, r: 2.2, spread: 1.8, color: '#9fe7a8' }); }
          for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 3; this.add({ kind: 'spark', x: h.x, y: h.y - 0.3, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, t: 0, life: 0.55, color: ['#7fe6a8', '#ffffff', '#c9b48a'][i % 3], size: 1.5, grav: 1 }); }
          say(h.x, h.y - 1.7, 'SPIN!', '#9fe7a8', 1.6, 0.9);
        }
        else if (e.ab === 'roar') { this.shake = Math.max(this.shake, 0.35); this.add({ kind: 'ring', x: h.x, y: h.y - 0.5, t: 0, life: 0.6, r: 3.6, color: '#ffb347' }); say(h.x, h.y - 1.7, 'ROOOAR!', '#ff9f43', 1.8, 1.3); }
        else if (e.ab === 'breath') {
          // Dragon fire: a roaring cone of flame (lots of it, rolling out far), embers, smoke and a glow.
          const big = !!((this.snaps[this.snaps.length - 1]?.s.h.find(x => x[0] === e.id)?.[4] ?? 0) & HF.dragon);
          const dd = this.dirE(ax, ay), base = Math.atan2(dd.y, dd.x);
          const n = big ? 70 : 24, reach = big ? 1.5 : 1;
          for (let i = 0; i < n; i++) {
            const a = base + (Math.random() - 0.5) * (big ? 0.85 : 0.9), sp = (4 + Math.random() * 5) * reach;
            this.add({ kind: 'spark', x: h.x + dd.x * 0.4, y: h.y - 0.45 + dd.y * 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: -Math.random() * 0.25, life: 0.45 + Math.random() * 0.25,
              color: ['#fff3a0', '#ffd34d', '#ff9a2f', '#ff5a1f', '#e8321a'][i % 5], size: big ? 2.4 + Math.random() * 1.6 : 1.7, grav: -1.5 });
          }
          if (big) {
            for (let i = 0; i < 14; i++) { const a = base + (Math.random() - 0.5) * 0.7, sp = 2 + Math.random() * 2;
              this.add({ kind: 'spark', x: h.x + dd.x * 2.2, y: h.y - 0.6 + dd.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, t: -0.2 - Math.random() * 0.2, life: 0.9, color: 'rgba(90,80,80,0.6)', size: 3.2, grav: -2 }); }
            this.add({ kind: 'arc', x: h.x, y: h.y - 0.4, ax, ay, t: 0, life: 0.35, r: 4, spread: 0.9, color: '#ff9a2f' });
            this.shake = Math.max(this.shake, 0.25);
            say(h.x + dd.x * 1.5, h.y - 1.5, 'FWOOOSH!', '#ffb347', 1.7, 0.9);
          }
        }
        return;
      }
      case 'hit': {
        sfx('bonk', 0.8, e.i < 0 ? 0.7 : 0.9 + Math.random() * 0.3);
        if (e.i < 0) {                                   // a prop got whacked but didn't break yet
          const p = this.propE(-1 - e.i); if (p) sparks(p.x, p.y - 0.3, 5, ['#c48a4a', '#f2d29a'], 2.5);
          return;
        }
        const m = this.monsterPos(e.i); if (!m) return;
        if (Math.random() < 0.45) say(m.x + (Math.random() - 0.5) * 0.6, m.y - 1, HIT_WORDS[Math.floor(Math.random() * HIT_WORDS.length)], '#ffe066', 1.2, 0.7);
        sparks(m.x, m.y - 0.4, 12, ['#ffffff', '#ffe066', '#ffb347'], 4);
        this.add({ kind: 'ring', x: m.x, y: m.y - 0.4, t: 0, life: 0.18, r: 0.9, color: '#ffffff' });
        if (m.boss) this.shake = Math.max(this.shake, 0.15);
        return;
      }
      case 'hurt': { sfx('hurt', mine(e.id) ? 1 : 0.5); const h = hp(e.id); if (h) { say(h.x, h.y - 1.2, 'Ouch!', '#ff8a8a', 1.2, 0.8); sparks(h.x, h.y - 0.4, 6, ['#ff6b6b', '#ffffff'], 2.5); }
        if (e.id === this.opts.myHeroId) { this.shake = Math.max(this.shake, 0.2); this.flashHurt(); } return; }
      case 'ko': { sfx('ko'); if (mine(e.id)) speak('Oopsie! You\'re a ghost. Find a friend to bring you back!', Pri.Important);
        else speak(`${this.member(e.id)?.name || 'Someone'} is a ghost! Go and stand next to them!`, Pri.Normal);
        const h = hp(e.id); if (h) { say(h.x, h.y - 1.3, 'Oopsie!', '#cfe4ff', 1.5, 1.5); sparks(h.x, h.y - 0.4, 14, ['#ffffff', '#cfe4ff'], 2, -1, 1.3); } return; }
      case 'rev': { sfx('revive'); if (mine(e.id)) speak('You\'re back!', Pri.Normal); const h = hp(e.id); if (h) { say(h.x, h.y - 1.3, 'I\'m back!', '#a8ffb0', 1.4, 1.2); sparks(h.x, h.y - 0.4, 16, ['#ffe066', '#a8ffb0', '#ffffff'], 3); } return; }
      case 'heal': { if (mine(e.id)) sfx('heal', 0.6, 1.2); const h = hp(e.id); if (h) { say(h.x, h.y - 1.2, '+♥♥', '#ff8fc8', 1.2, 0.9); sparks(h.x, h.y - 0.4, 6, ['#ff8fc8'], 1.5, -2, 1.3); } return; }
      case 'defeat': {
        const d = this.E(e.x, e.y);
        sfx('pop'); sfx('babble', 0.6, 1.3);
        sparks(d.x, d.y - 0.3, 16, ['#ffffff', '#d8d0e8', '#b9aecf'], 2.5, -1, 1.6);
        say(d.x, d.y - 1, String(e.say || 'Ow!').slice(0, 20), '#ffffff', 1.3, 1.3);
        coins(d.x, d.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        return;
      }
      case 'smash': {
        const pr = this.room.props[e.p], p = this.propE(e.p); if (!pr || !p) return;
        sfx('smash', 1, pr.kind === 'pot' ? 1.3 : 1);
        if (e.surprise === 'goblin') { sfx('babble', 0.9, 1.8); speak('A goblin! Catch it!', Pri.Chatter); }
        else if (e.surprise === 'chicken') sfx('bawk');
        else if (e.surprise === 'shower') { sfx('fanfare', 0.6, 1.5); speak('Jackpot!', Pri.Chatter); }
        const debris = pr.kind === 'pot' ? ['#d9774a', '#a84e2e'] : pr.kind === 'bush' ? ['#3f9446', '#5fbf5f'] : ['#c48a4a', '#9a6436', '#f2d29a'];
        sparks(p.x, p.y - 0.3, 14, debris, 3.5, 8, 1.4);
        coins(p.x, p.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        if (e.surprise === 'goblin') say(p.x, p.y - 1.2, 'EEK! A goblin!', '#a8ff8a', 1.5, 1.6);
        else if (e.surprise === 'chicken') say(p.x, p.y - 1.2, 'Bawk?', '#ffffff', 1.5, 1.4);
        else if (e.surprise === 'shower') { say(p.x, p.y - 1.2, 'JACKPOT!', '#ffe066', 1.9, 1.6); this.shake = 0.15; }
        return;
      }
      case 'chest': {
        const p = this.propE(e.p); if (!p) return;
        const who = this.member(e.by)?.name || 'Someone';
        sfx('burp'); speak(`${who} found treasure!`, Pri.Normal);
        say(p.x, p.y - 1.1, ['BURP!', 'Ta-daa!', 'Ooh, shiny!', '*chest sneezes*', 'Hello, gold!'][e.p % 5], '#ffe066', 1.6, 1.8);
        say(p.x, p.y - 0.5, `${who} found treasure!`, '#ffffff', 1.1, 1.8);
        sparks(p.x, p.y - 0.3, 14, ['#f2c14e', '#ffffff'], 3);
        coins(p.x, p.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        return;
      }
      case 'boom': {
        const d = this.E(e.x, e.y);
        sfx('boom');
        this.add({ kind: 'ring', x: d.x, y: d.y, t: 0, life: 0.35, r: 1.8, color: '#ffb347' });
        sparks(d.x, d.y - 0.3, 26, ['#ffd34d', '#ff7a2f', '#ff4040', '#ffffff'], 5, 2, 1.8);
        say(d.x, d.y - 1, 'KABOOM!', '#ffb347', 1.8, 0.9);
        this.shake = Math.max(this.shake, 0.3);
        return;
      }
      case 'bawk': { sfx('bawk'); const m = this.monsterPos(e.i); if (m) { say(m.x, m.y - 1, 'BAWK!!', '#ffffff', 1.5, 1); sparks(m.x, m.y - 0.4, 8, ['#ffffff'], 2, 1, 1.2); } return; }
      case 'escape': { sfx('babble', 0.8, 1.8); const m = this.monsterPos(e.i); if (m) { say(m.x, m.y - 1, 'Byeee!', '#a8ff8a', 1.3, 1.2); sparks(m.x, m.y - 0.3, 10, ['#ffffff', '#d8d0e8'], 2, -1, 1.4); } return; }
      case 'emote': {
        sfx((['pop', 'cheer', 'pop', 'boing'] as const)[e.e] || 'pop', mine(e.id) ? 1 : 0.6, e.e === 2 ? 1.5 : 1);
        const h = hp(e.id); if (!h) return;
        if (e.e === 1) sparks(h.x, h.y - 1, 16, ['#ff6b8a', '#ffe066', '#6fdc6a', '#4a8cf0', '#b48cff'], 3.5, 5, 1.2);
        return;
      }
      case 'peck': {
        const m = this.monsterPos(e.i); if (!m) return;
        this.hawkDive.set(e.id, { at: performance.now(), x: m.x, y: m.y });
        sfx('arrow', 0.6, 1.6);
        setTimeout(() => sparks(m.x, m.y - 0.5, 6, ['#8a5a2e', '#e9d3a8'], 2, 3), 200);
        return;
      }
      case 'loot': return;               // celebrated by the 'loot' moment
      case 'scrawny': { const h = hp(e.id); if (h) { say(h.x, h.y - 1.1, '*puff puff* ...so tired', '#cfcfcf', 1.1, 1.6); sfx('ko', 0.4, 1.6); } return; }
      case 'yoink': {
        const m = this.monsterPos(e.i); const h = hp(e.id);
        if (m) { say(m.x, m.y - 1, 'YOINK!', '#ffe066', 1.3, 1); coins(m.x, m.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []); }
        if (h && mine(e.id)) speak('Yoink!', Pri.Chatter);
        return;
      }
      case 'disarm': {
        const t0 = this.room.traps[e.t]; if (!t0) return; const t = this.E(t0.x + 0.5, t0.y + 0.5);
        sfx('click', 0.8, 1.4); say(t.x, t.y - 0.6, 'Disarmed!', '#a8ffb0', 1.2, 1.2);
        if (mine(e.id)) speak('You found a trap and disarmed it. Sneaky!', Pri.Normal);
        return;
      }
      case 'click': {
        this.uhoh.set(e.id, performance.now());
        sfx('click', 1, 0.7);
        const who = this.member(e.id)?.name || 'Someone';
        speak(mine(e.id) ? 'Click... uh-oh!' : `Click! Uh-oh, ${who}!`, Pri.Normal);
        return;
      }
      case 'trap': {
        const h = hp(e.id); if (!h) return;
        if (e.trap === 'spikes') { sfx('hurt'); say(h.x, h.y - 1.3, 'BOING! Spikes!', '#ffffff', 1.4, 1.2); sparks(h.x, h.y, 8, ['#e2e8f0', '#a9b4c4'], 3, 6); }
        else if (e.trap === 'ice') { sfx('frost'); say(h.x, h.y - 1.3, 'BRRR! Frozen!', '#bff3ff', 1.4, 1.4); if (mine(e.id)) speak('You\'re frozen! Tap your buttons to break free, or get a friend to whack you out!', Pri.Important); }
        else if (e.trap === 'lightning') {
          this.zapAt.set(e.id, performance.now()); this.flash = 0.15; sfx('zap', 1, 0.5); sfx('boom', 0.6, 1.6);
          say(h.x, h.y - 1.4, 'ZZZAP!', '#ffe066', 1.8, 1.2);
          setTimeout(() => { const p = this.drawn.get(e.id) || h; this.add({ kind: 'text', x: p.x, y: p.y - 1, vy: -0.4, t: 0, life: 1.4, text: '*cough cough*', color: '#cfcfcf', size: 1.1 }); }, 2200);
          setTimeout(() => { const p = this.drawn.get(e.id) || h; sparks(p.x, p.y - 0.2, 12, ['#6b6980', '#9a94b0'], 2, 3, 1.2); this.add({ kind: 'text', x: p.x, y: p.y - 1.2, vy: -0.4, t: 0, life: 1.4, text: '*dusts off*', color: '#ffffff', size: 1.1 }); }, 2300);
        }
        else { sfx('burp', 0.7, 1.4); say(h.x, h.y - 1.3, 'SPLOOSH! Slimed!', '#a8ff8a', 1.4, 1.4); }
        return;
      }
      case 'unfreeze': { const h = hp(e.id); if (h) { sfx('smash', 0.6, 1.6); sparks(h.x, h.y - 0.4, 12, ['#bff3ff', '#ffffff'], 3, 5); } return; }
      case 'mimic': {
        const m = this.monsterPos(e.i); sfx('babble', 1, 0.6); this.shake = 0.2;
        if (m) say(m.x, m.y - 1.2, 'SURPRISE! A MIMIC!', '#ff8a8a', 1.5, 1.6);
        speak('Surprise! That chest is a mimic!', Pri.Important);
        return;
      }
      // ---- monsters that shoot, and bosses' moves
      case 'shoot': { const m = this.monsterPos(e.i); if (m) sfx(e.p === 'orb' ? 'zap' : e.p === 'goo' ? 'burp' : e.p === 'rock' ? 'whoosh' : 'twang', 0.55, e.p === 'orb' ? 0.7 : 1.2); return; }
      case 'slam': {
        const x = Number(e.x) || 0, y = Number(e.y) || 0, r = Number(e.r) || 2;
        sfx('boom', 0.9, 0.6); this.shake = Math.max(this.shake, 0.35);
        this.add({ kind: 'ring', x: x - 0.25, y: y - 0.25, t: 0, life: 0.45, r: r * 1.4, color: '#ff7a5a' });
        for (let k = 0; k < 30; k++) { const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 4; this.add({ kind: 'spark', x: x - 0.25, y: y - 0.25, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, t: 0, life: 0.5, color: ['#c9b48a', '#8a7a60', '#ffffff'][k % 3], size: 1.8, grav: 2 }); }
        const m = this.monsterPos(e.i); if (m) say(m.x, m.y - 1.6, 'SLAM!', '#ff8a6a', 1.7, 0.8);
        return;
      }
      case 'charge': { const m = this.monsterPos(e.i); sfx('roar', 0.7, 1.1); if (m) say(m.x, m.y - 1.7, 'CHAAARGE!', '#ff6b6b', 1.4, 1); return; }
      case 'volley': { const m = this.monsterPos(e.i); sfx('dazzle', 0.6, 0.6); if (m) say(m.x, m.y - 1.7, 'Watch out!', '#ff8ad0', 1.2, 0.9); return; }
      case 'angry': {
        const m = this.monsterPos(e.i); sfx('roar', 1, 0.7); this.shake = Math.max(this.shake, 0.3);
        if (m) { say(m.x, m.y - 1.8, 'GRRR! NOW I\'M ANGRY!', '#ff5050', 1.6, 1.8); sparks(m.x, m.y - 0.6, 24, ['#ff5050', '#ffb347', '#ffffff'], 4, 1); }
        speak('Uh oh, the boss is angry! It\'s faster now!', Pri.Important);
        return;
      }
      case 'summon': { const m = this.monsterPos(e.i); sfx('horn', 0.8, 0.7); if (m) say(m.x, m.y - 1.8, 'Minions! Help me!', '#ffd34d', 1.4, 1.4); speak('The boss called for help!', Pri.Normal); return; }
      case 'blink': {
        const a = this.E(Number(e.x) || 0, Number(e.y) || 0), b = this.E(Number(e.x2) || 0, Number(e.y2) || 0);
        sfx('poof', 0.8);
        for (const p of [a, b]) for (let k = 0; k < 16; k++) { const ang = Math.random() * Math.PI * 2; this.add({ kind: 'spark', x: p.x, y: p.y - 0.5, vx: Math.cos(ang) * 2.5, vy: Math.sin(ang) * 1.5, t: 0, life: 0.6, color: 'rgba(200,200,220,0.8)', size: 2.2, grav: -0.5 }); }
        say(b.x, b.y - 1.6, '*POOF*', '#e0e0ff', 1.2, 0.8);
        return;
      }
      case 'lever': { const l0 = this.room.levers[e.l]; sfx('click', 1, 0.5); const l = l0 && this.E(l0.x + 0.5, l0.y + 0.5); if (l) say(l.x, l.y - 0.8, 'CLUNK!', '#ffffff', 1.2, 0.9); return; }
      case 'plate': if (e.on > 0) sfx('click', 0.7, 1.2); if (e.on === e.of && e.of > 1) speak('All the plates are pressed!', Pri.Chatter); return;
      case 'push': sfx('smash', 0.4, 0.5); return;
      // ---- hand-made maps
      case 'story': case 'talk': {
        const t = this.room.wired?.byId.get(Number(e.t)); if (!t?.text) return;
        const at = this.E(t.x + 0.5, t.y + 0.5);
        if (e.k === 'story') {                         // the narrator: everyone hears it
          this.showBanner('📜', t.text, Math.min(9000, 2500 + t.text.length * 70));
          speak(t.text, Pri.Important); sfx('pop', 0.6, 0.8);
        } else {                                       // a sign or a person: a speech bubble; read aloud to whoever walked up
          this.talks.push({ text: t.text, x: at.x, y: at.y - (t.kind === 'npc' ? 1.5 : 1.0), until: performance.now() + Math.min(9000, 2500 + t.text.length * 70) });
          if (mine(String(e.id)) || !this.opts.myHeroId) speak(t.text, Pri.Normal);
          sfx('click', 0.5, t.kind === 'npc' ? 1.4 : 0.8);
        }
        return;
      }
      case 'tele': {
        sfx('warp');
        for (const id of [e.a, e.b]) { const t = this.room.wired?.byId.get(Number(id)); if (t) { const p = this.E(t.x + 0.5, t.y + 0.5); sparks(p.x, p.y - 0.3, 18, ['#b48cff', '#7fe6ff', '#ffffff'], 3, -1, 1.2); } }
        return;
      }
      case 'secret': {
        const t = this.room.wired?.byId.get(Number(e.t)); if (!t) return;
        const p = this.E(t.x + 0.5, t.y + 0.5);
        sfx('smash', 0.8, 0.7); sfx('chime', 0.6); this.shake = Math.max(this.shake, 0.25);
        sparks(p.x, p.y - 0.5, 28, ['#c9b79c', '#8a7a64', '#ffe066'], 4, 5);
        say(p.x, p.y - 1.3, 'A secret passage!', '#ffe066', 1.5, 2);
        if (!e.id || mine(String(e.id))) speak('A secret passage!', Pri.Important);
        return;
      }
      case 'ambush': {
        const t = this.room.wired?.byId.get(Number(e.t)); if (!t) return;
        const p = this.E(t.x + 0.5, t.y + 0.5);
        sfx('roar', 0.8); this.shake = Math.max(this.shake, 0.4);
        sparks(p.x, p.y - 0.3, 30, ['#ff6b4a', '#ffffff', '#ffb347'], 4, 2, 1.4);
        say(p.x, p.y - 1.6, 'AMBUSH!', '#ff6b4a', 2, 1.6);
        speak('Ambush!', Pri.Important);
        return;
      }
      case 'opened': {
        const t = this.room.wired?.byId.get(Number(e.t)); if (!t) return;
        const p = this.E(t.x + 0.5, t.y + 0.5);
        sfx('fanfare', 0.7); sparks(p.x, p.y - 0.6, 20, ['#ffe066', '#ffffff'], 3);
        say(p.x, p.y - 1.4, 'The gate opens!', '#ffe066', 1.3, 1.6);
        return;
      }
      case 'gate': {
        sfx('fanfare'); this.shake = 0.2;
        const g0 = this.room.gate, g = g0 && this.E(g0.x + 0.5, g0.y + 0.5); if (g) sparks(g.x, g.y - 0.6, 20, ['#ffe066', '#ffffff'], 3);
        this.showBanner('The gate opens!', 'Treasure awaits...', 2500);
        speak('The gate opens!', Pri.Important);
        return;
      }
      case 'locked': return;              // the GM's device checks pockets; a 'locked' moment comes back if there's no key
      case 'exit': {
        const ex = this.room.exit, who = this.member(e.id)?.name || 'Someone';
        sfx('fanfare', 0.6, 1.3);
        const what = ex?.kind === 'stairs' ? 'the stairs down' : 'the way on';
        this.showBanner(`${who} found ${what}!`, this.opts.myHeroId ? 'The Game Master will say what\'s next...' : 'Say what\'s next, then send them through', 4000);
        speak(`${who} found ${what}! Wait for the Game Master.`, Pri.Important);
        return;
      }
      case 'bounce': sfx('revive'); speak('Everyone bounces back! Try again!', Pri.Important); this.showBanner('Everyone bounces back!', 'Phew! Try again!', 2200); return;
      case 'cleared': sfx('fanfare'); this.showTally(Array.isArray(e.tally) ? e.tally : []); return;
    }
  }
  /** The big shiny level-up, different for each class. */
  levelUp(id: string, level: number) {
    const m = this.member(id), h = this.drawn.get(id);
    if (!m || !h) return false;
    const now = performance.now();
    this.flourish.set(id, { at: now, cls: m.cls });
    const txt = (x: number, y: number, text: string, color: string, size: number, life = 2) => this.add({ kind: 'text', x, y, vy: -0.5, t: 0, life, text, color, size });
    const burst = (x: number, y: number, colors: string[], n = 24, speed = 4, grav = 3) => {
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, s = speed * (0.7 + Math.random() * 0.5);
        this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: 0.9, color: colors[i % colors.length], size: 1.4, grav }); }
    };
    txt(h.x, h.y - 1.4, `LEVEL ${level}!`, '#ffe066', 2.6, 2.4);
    // Everyone sees it; the hero who levelled gets the whole screen lit up.
    for (let k = 0; k < 3; k++) this.add({ kind: 'ring', x: h.x, y: h.y - 0.3, t: -k * 0.18, life: 0.9, r: 3 + k * 1.2, color: ['#ffe066', '#ffffff', '#ff8fd8'][k] });
    for (let k = 0; k < 4; k++) setTimeout(() => { const p = this.drawn.get(id) || h; burst(p.x + (Math.random() - 0.5) * 3, p.y - 1 - Math.random() * 2, ['#ffe066', '#ffffff', '#ff6b8a', '#6fdc6a'], 22, 4, 4); sfx('pop', 0.5, 1 + k * 0.2); }, 300 + k * 250);
    if (id === this.opts.myHeroId) {
      this.flash = 0.25; this.shake = Math.max(this.shake, 0.3); sfx('cheer', 0.7);
      const banner = document.createElement('div'); banner.className = 'levelup-flash';
      const b = document.createElement('b'); b.textContent = `LEVEL ${level}!`; banner.append(b);
      this.el.append(banner); setTimeout(() => banner.remove(), 1900);
    }
    burst(h.x, h.y - 0.6, ['#ff6b8a', '#ffe066', '#6fdc6a', '#4a8cf0', '#b48cff', '#ffffff'], 36, 5, 6);   // confetti
    sfx('fanfare');
    if (m.cls === 'wizard') {                         // fireworks
      for (let k = 0; k < 6; k++) setTimeout(() => {
        const p = this.drawn.get(id) || h;
        const x = p.x + (Math.random() - 0.5) * 4, y = p.y - 2 - Math.random() * 2;
        burst(x, y, [['#ff6b8a', '#ffe066'], ['#7fe6ff', '#ffffff'], ['#b48cff', '#ff8fd8']][k % 3], 20, 3.5, 1.5);
        sfx('boom', 0.35, 2.2);
      }, 250 + k * 220);
      txt(h.x, h.y - 2.2, '✨ Fireworks! ✨', '#d7b8ff', 1.4, 2);
    } else if (m.cls === 'ranger') {                  // the hawk does victory loops
      txt(h.x, h.y - 2.2, 'SCREEEE!', '#e9d3a8', 1.5, 1.8);
      sfx('bawk', 0.6, 0.7);
    } else if (m.cls === 'paladin') {                 // a pillar of holy light
      for (let k = 0; k < 20; k++) this.add({ kind: 'spark', x: h.x + (Math.random() - 0.5) * 0.8, y: h.y - 0.3, vx: 0, vy: -4 - Math.random() * 3, t: -k * 0.04, life: 1, color: k % 2 ? '#fff2b0' : '#ffffff', size: 1.8, grav: 0 });
      txt(h.x, h.y - 2.2, '✨ BEHOLD! ✨', '#fff2b0', 1.6, 1.8); sfx('fanfare', 0.7, 1.5);
    } else if (m.cls === 'thief') {                   // vanish and reappear with a bow
      burst(h.x, h.y - 0.4, ['#9a9aa8', '#cfcfcf'], 26, 3, -1);
      txt(h.x, h.y - 2.2, '*poof* ...ta-da!', '#cfcfcf', 1.4, 1.8);
    } else if (m.cls === 'warrior' || m.cls === 'barbarian') {      // thunderclap and a big grow
      this.flash = 0.25; this.shake = 0.45; sfx('boom', 1, 0.7);
      txt(h.x, h.y - 2.2, '⚡ THUNDERCLAP! ⚡', '#ffffff', 1.6, 1.8);
    } else {                                          // hearts and flowers
      for (let k = 0; k < 14; k++) this.add({ kind: 'text', x: h.x + (Math.random() - 0.5) * 2.5, y: h.y - 0.3, vy: -0.8 - Math.random(), t: -k * 0.08, life: 1.6,
        text: k % 2 ? '♥' : '✿', color: k % 2 ? '#ff8fc8' : '#a8ffb0', size: 1.6 });
      sfx('heal', 1, 0.9);
    }
    return true;
  }

  private add(f: Fx) { this.fx.push(f); if (this.fx.length > 400) this.fx.shift(); }

  private monsterPos(i: number) {
    const s = this.snaps[this.snaps.length - 1]?.s;
    const m = s?.m.find(m => m[0] === i);
    return m ? { ...this.E(m[2] / 100, m[3] / 100), boss: !!(m[5] & MF.boss) } : null;
  }

  private flashHurt() {
    this.el.classList.remove('hurt'); void this.el.offsetWidth; this.el.classList.add('hurt');
  }

  private showBanner(title: string, sub: string, ms: number) {
    this.banner?.remove();
    const b = document.createElement('div');
    b.className = 'banner';
    b.innerHTML = `<b></b><small></small>`;
    (b.firstChild as HTMLElement).textContent = title; (b.lastChild as HTMLElement).textContent = sub;
    this.el.append(b);
    this.banner = b;
    setTimeout(() => b.remove(), ms);
  }

  private showTally(tally: [string, number, number, number][]) {
    this.banner?.remove();
    const b = document.createElement('div');
    b.className = 'banner tally';
    const t = document.createElement('b'); t.textContent = 'ROOM CLEARED!';
    b.append(t);
    const rows = tally.map(([id, gold, smashes, bonks]) => ({ name: this.member(id)?.name || '?', gold, smashes, bonks }))
      .sort((a, b) => b.smashes + b.bonks - (a.smashes + a.bonks));
    const top = rows[0];
    speak(rows.length > 1 && top ? `Room cleared! ${top.name} smashed the most!` : 'Room cleared! Well done!', Pri.Important);
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'tally-row';
      const silly = r === top && rows.length > 1 ? ' 👑' : '';
      row.textContent = `${r.name}${silly}: 💥 ${r.smashes} smashed · 👊 ${r.bonks} bonked · 🪙 ${r.gold}`;
      b.append(row);
    }
    const tap = document.createElement('small'); tap.textContent = 'Tap to close';
    b.append(tap);
    b.addEventListener('pointerdown', e => { e.stopPropagation(); b.remove(); });
    this.el.append(b);
    this.banner = b;
    setTimeout(() => b.remove(), 9000);
  }

  // ------------------------------------------------------------ controls

  private controls() {
    const KEY_ABILITY: Record<string, number> = { ' ': 0, j: 0, k: 1, l: 2, i: 3, u: 4, o: 5 };
    const KEY_EMOTE: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3 };
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
        e.preventDefault();
        if (down) this.keys.add(k); else this.keys.delete(k);
      } else if (k in KEY_ABILITY) {
        e.preventDefault();
        if (KEY_ABILITY[k] === 0) { if (down) { if (!e.repeat) this.press(0); this.held.add('key'); } else this.held.delete('key'); }
        else if (down && !e.repeat) this.press(KEY_ABILITY[k]);
      }
      else if (down && !e.repeat && k in KEY_EMOTE) this.emote(KEY_EMOTE[k]);
    };
    const kd = (e: KeyboardEvent) => onKey(e, true), ku = (e: KeyboardEvent) => onKey(e, false);
    const blur = () => { this.keys.clear(); this.held.clear(); };
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
    this.disposers.push(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); });

    // Touch joystick: put a thumb down anywhere on the left part of the room and drag.
    this.stickEl = document.createElement('div'); this.stickEl.className = 'stick';
    this.knobEl = document.createElement('div'); this.knobEl.className = 'knob';
    this.stickEl.append(this.knobEl);
    this.el.append(this.stickEl);
    const R = 48;
    // Mouse (computers): point to aim, left-click for button 1, right-click for button 2. The joystick is for touch.
    const mouseAim = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !this.me) return;
      const rect = this.cv.getBoundingClientRect(), k = this.cv.width / Math.max(1, rect.width);
      const px = (e.clientX - rect.left) * k, py = (e.clientY - rect.top) * k;
      const a = (px - this.ox) * 2 / this.T, b = (py - this.oy) * 4 / this.T;            // screen -> ground (inverse of sx/sy)
      const wx = (a + b) / 2 + 0.25, wy = (b - a) / 2 + 0.25;                           // + a nudge: people point at the body, not the feet
      this.mouse = { x: wx, y: wy, at: performance.now() };
    };
    this.cv.addEventListener('pointermove', mouseAim);
    this.cv.addEventListener('pointerleave', () => { this.mouse = null; });
    this.cv.addEventListener('contextmenu', e => { if (this.opts.myHeroId) e.preventDefault(); });
    this.cv.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || !this.opts.myHeroId) return;
      mouseAim(e);
      if (e.button === 0) { this.press(0); this.held.add('mouse'); } else if (e.button === 2) this.press(1);
      e.preventDefault();
    });
    const mouseUp = (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.button === 0) this.held.delete('mouse'); };
    addEventListener('pointerup', mouseUp);
    this.disposers.push(() => removeEventListener('pointerup', mouseUp));
    const down = (e: PointerEvent) => {
      if (this.stick || e.pointerType === 'mouse') return;                              // mice aim and click instead
      const rect = this.el.getBoundingClientRect();
      if (e.pointerType !== 'mouse' && e.clientX - rect.left > rect.width * 0.6) return;
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      try { this.el.setPointerCapture(e.pointerId); } catch {}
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
    // A lost release (a popup covering the room, the window losing focus, the mouse let go outside) must never
    // leave a "stand still" joystick behind: that used to freeze the hero until the next click.
    const drop = () => { if (this.stick) { this.stick = null; this.stickEl!.style.display = 'none'; } };
    const anyUp = (e: PointerEvent) => { if (this.stick && e.pointerId === this.stick.id) drop(); };
    const lost = (e: PointerEvent) => { if (this.stick && e.pointerId === this.stick.id) drop(); };
    const moved = (e: PointerEvent) => { if (this.stick && e.pointerId === this.stick.id && e.pointerType === 'mouse' && e.buttons === 0) drop(); };
    addEventListener('pointerup', anyUp, true); addEventListener('pointercancel', anyUp, true); addEventListener('pointermove', moved, true);
    this.el.addEventListener('lostpointercapture', lost);
    addEventListener('blur', drop);
    this.disposers.push(() => { removeEventListener('pointerup', anyUp, true); removeEventListener('pointercancel', anyUp, true); removeEventListener('pointermove', moved, true); removeEventListener('blur', drop); });

    // HUD: hearts and coins, ability buttons, emotes.
    this.pad = document.createElement('div');
    this.el.append(this.pad);
    this.buildButtons();
    const emotes = document.createElement('div'); emotes.className = 'emotes';
    const toggle = document.createElement('button'); toggle.className = 'emote-toggle'; toggle.textContent = '😀'; toggle.title = 'Emotes (1-4)';
    const menu = document.createElement('div'); menu.className = 'emote-menu'; menu.hidden = true;
    EMOTES.forEach((name, i) => {
      const b = document.createElement('button'); b.textContent = EMOTE_ICONS[i]; b.title = name;
      b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.emote(i); menu.hidden = true; speak(name, Pri.Chatter); });
      menu.append(b);
    });
    toggle.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); menu.hidden = !menu.hidden; });
    emotes.append(menu, toggle);
    this.el.append(emotes);
  }

  private pad?: HTMLDivElement;
  private padKey = '';
  /** The class's buttons, plus up to two from gear (Stomp, Ring of Fire...). Rebuilt when gear changes. */
  private buttons() {
    const me = this.member(this.opts.myHeroId!);
    if (!me) return [];
    const dragon = !!((this.myState?.flags || 0) & HF.dragon);
    const list: { i: number; icon: string; name: string; cd: number }[] = dragon
      ? DRAGON_ABILITIES.map((a, i) => ({ i, icon: a.icon, name: a.name, cd: a.cd }))                       // a baby dragon's own buttons
      : ABILITIES[me.cls].map((a, i) =>
        (me.cls === 'thief' && i === 2 && this.opts.steal ? { i, icon: YOINK.icon, name: YOINK.name, cd: YOINK.cd } : { i, icon: a.icon, name: a.name, cd: a.cd }));
    const extra = [...(me.kind === 'dragonkin' ? [BREATH] : []), ...gearPowers(me.prog)].slice(0, 2);
    extra.forEach((g, k) => list.push((g.id as string) === 'dragon' && dragon ? { i: 4 + k, icon: '🧑', name: 'Change back', cd: g.cd } : { i: 4 + k, icon: g.icon, name: g.name, cd: g.cd }));
    return list;
  }
  private buildButtons() {
    const list = this.buttons();
    const key = list.map(b => b.i + b.icon).join();
    if (key === this.padKey || !this.pad) return;
    const dragonNow = !!((this.myState?.flags || 0) & HF.dragon);
    const had = new Set(this.padKey ? this.padKey.split(',') : []), first = !this.padKey || dragonNow !== this.dragonWas;   // changing form isn't a "new button"
    this.dragonWas = dragonNow;
    this.padKey = key;
    this.pad.className = 'pad n' + list.length;
    this.pad.replaceChildren();
    this.abilityBtns = [];
    list.forEach((a, k) => {
      const b = document.createElement('button');
      b.className = 'act-btn a' + k + (a.i >= 4 ? ' gear' : ''); b.innerHTML = `<span>${a.icon}</span><i></i>`;
      b.title = `${a.name} (${['Space', 'K', 'L', 'I', 'U', 'O'][a.i]})`;
      b.dataset.slot = String(a.i); b.dataset.cd = String(a.cd);
      let hold: any;
      b.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault(); this.press(a.i); b.classList.add('pressed');
        if (a.i === 0) this.held.add('btn');                               // the basic attack keeps going while held
        else hold = setTimeout(() => speak(a.name, Pri.Normal), 500);      // hold another button to hear what it is
      });
      const release = () => { b.classList.remove('pressed'); clearTimeout(hold); if (a.i === 0) this.held.delete('btn'); };
      b.addEventListener('pointercancel', release);
      b.addEventListener('pointerup', release);
      b.addEventListener('pointerleave', release);
      this.pad!.append(b);
      this.abilityBtns.push(b);
      if (!first && !had.has(a.i + a.icon)) {                        // a brand-new button, mid-room: make a fuss
        b.classList.add('fresh');
        setTimeout(() => b.classList.remove('fresh'), 4000);
        sfx('fanfare', 0.5, 1.4);
        speak(`New button! ${a.name}!`, Pri.Important);
        const d = this.drawn.get(this.opts.myHeroId!);
        if (d) this.add({ kind: 'text', x: d.x, y: d.y - 1.6, vy: -0.4, t: 0, life: 2.2, text: `${a.icon} ${a.name}!`, color: '#ffe066', size: 1.4 });
      }
    });
  }

  private press(i: number) { this.counter.a[i] = (this.counter.a[i] + 1) % 1e6; if (i === 0) this.heldAt = performance.now(); }
  /** Held down right now: the basic attack button (by key, mouse or touch). It repeats as fast as it recharges. */
  private held = new Set<string>();
  private heldAt = 0;
  private emote(i: number) { this.counter.e = [i, (this.counter.e[1] + 1) % 1e6]; }

  private updateHud() {
    this.buildButtons();                         // new gear power or ability: its button appears right away (no-op if unchanged)
    const s = this.myState; if (!s || !this.hud) return;
    const hearts = '♥'.repeat(Math.max(0, s.hp)) + '♡'.repeat(Math.max(0, s.maxHp - s.hp));
    this.hud.innerHTML = '';
    const h = document.createElement('span'); h.className = 'hearts' + (s.flags & HF.ghost ? ' ghost' : ''); h.textContent = s.flags & HF.ghost ? '👻 find a friend!' : hearts;
    const g = document.createElement('span'); g.className = 'gold'; g.textContent = `🪙 ${s.gold}`;
    this.hud.append(h, g);
    const me = this.member(s.id);
    if (me) {
      const lv = document.createElement('span'); lv.className = 'gold'; lv.textContent = `★ ${levelForXp(me.prog.xp)}`;
      const bag = document.createElement('button'); bag.className = 'hud-btn'; bag.textContent = '🎒'; bag.title = 'My hero';
      bag.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.onBagButton?.(); });
      this.hud.append(lv, bag);
      if (pendingPicks(me.prog) > 0) {
        const pick = document.createElement('button'); pick.className = 'hud-btn pick'; pick.textContent = '⭐ Level up!';
        pick.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); this.onPickButton?.(); });
        this.hud.append(pick);
      }
    }
    const abilities = me ? ABILITIES[me.cls] : [];
    this.abilityBtns.forEach((b, i) => {
      const left = (s.cd[i] || 0) / 10, full = abilities[i]?.cd || 1;
      (b.lastChild as HTMLElement).style.height = `${Math.min(100, (left / full) * 100)}%`;
      b.disabled = !!(s.flags & HF.ghost);
    });
  }

  /** A pilot (a robot hero from the testkit) drives instead of the keyboard and touch controls. */
  private pilotInput(now: number): Input {
    const c = this.counter, me = this.me, s = this.snaps[this.snaps.length - 1]?.s;
    if (!me || !s || !this.opts.pilot) return { mx: 0, my: 0, a: [...c.a], e: [c.e[0], c.e[1]] };
    const cmd = this.opts.pilot.step({ now, room: this.room, heroId: this.opts.myHeroId!, me: { x: me.x, y: me.y }, snap: s });
    if (cmd.press !== undefined) this.press(cmd.press);
    if (cmd.emote !== undefined) this.emote(cmd.emote);
    const d = Math.hypot(cmd.mx, cmd.my), k = d > 1 ? 1 / d : 1;
    return { mx: cmd.mx * k, my: cmd.my * k, a: [...c.a], e: [c.e[0], c.e[1]] };
  }

  private readInput(): Input {
    if (this.held.size && performance.now() - this.heldAt > 110) this.press(0);
    let mx = 0, my = 0;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) mx -= 1;
    if (k.has('d') || k.has('arrowright')) mx += 1;
    if (k.has('w') || k.has('arrowup')) my -= 1;
    if (k.has('s') || k.has('arrowdown')) my += 1;
    // The joystick only takes over when it is actually pushed: the keyboard always works.
    if (this.stick && Math.hypot(this.stick.x, this.stick.y) >= 0.2) { mx = this.stick.x; my = this.stick.y; }
    // The screen is isometric: turn "up the screen" into "north-west in the world", and so on.
    const mag = Math.min(1, Math.hypot(mx, my));
    if (mag > 0) {
      const wx = (mx + 2 * my) / 2, wy = (2 * my - mx) / 2, d = Math.hypot(wx, wy) || 1;
      mx = wx / d * mag; my = wy / d * mag;
    }
    const c = this.counter;
    // Aim where the mouse points (if it moved in the last few seconds); otherwise auto-aim as before.
    let aim: [number, number] | undefined;
    if (this.mouse && this.me && performance.now() - this.mouse.at < 4000) {
      const dx = this.mouse.x - this.me.x, dy = this.mouse.y - this.me.y, l = Math.hypot(dx, dy);
      if (l > 0.4) aim = [dx / l, dy / l];
    }
    return { mx, my, a: [...c.a], e: [c.e[0], c.e[1]], ...(aim ? { aim } : {}) };
  }

  // ------------------------------------------------------------ drawing (isometric, full resolution)
  // World tiles are diamonds T wide and T/2 tall. Effects and labels live in "E space": screen-aligned units
  // of U pixels (about one hero tall), with up = -y, so "a little above someone's head" is simply y - 1.

  private T = 96;                 // tile width on screen, in canvas pixels
  private U = 77;                 // one E unit, in canvas pixels
  private ox = 0; private oy = 0; // where world (0, 0) lands on the canvas
  private cam?: { x: number; y: number };
  private pan = { x: 0, y: 0 };
  private offTune?: () => void;
  private floorCache?: { cv: HTMLCanvasElement; key: string; x0: number; y0: number };
  private wallKind?: Uint8Array;  // 0 none, 1 back (cached), 2 pillar, 3 low front wall, 4 back door
  private faceX = new Map<string, { sx: number; face: number }>();

  private E(wx: number, wy: number) { return { x: (wx - wy) * 0.5 * this.T / this.U, y: (wx + wy) * 0.25 * this.T / this.U }; }
  private dirE(ax: number, ay: number) { const x = (ax - ay), y = (ax + ay) / 2, d = Math.hypot(x, y) || 1; return { x: x / d, y: y / d }; }
  private propE(i: number) { const p = this.room.props[i]; return p ? this.E(p.x, p.y) : null; }
  private sx(wx: number, wy: number) { return this.ox + (wx - wy) * this.T / 2; }
  private sy(wx: number, wy: number) { return this.oy + (wx + wy) * this.T / 4; }
  private ex(x: number) { return this.ox + x * this.U; }
  private ey(y: number) { return this.oy + y * this.U; }
  private get WH() { return Math.round(this.T * tune.wallHeight); }

  private resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (r.width * r.height))) * Math.min(tune.sharpness, this.autoScale);
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px';
    const W = this.cv.width, H = this.cv.height, { w, h } = this.room;
    const fit = Math.min(W * 0.97 / ((w + h) / 2), H * 0.95 / ((w + h) / 4 + 1.15));
    // Small rooms fill the screen; big dungeons keep a comfortable size and the camera follows the party.
    this.T = Math.max(16, Math.floor(Math.min(fit * 1.0, H / 5.5)) & ~1);
    this.T = Math.max(this.T, Math.floor(Math.min(H / 11, W / 14)) & ~1);
    this.T = Math.max(16, Math.round(this.T * tune.zoom) & ~1);
    this.U = this.T * 0.8;
    this.floorCache = undefined;
  }

  private seenRev = 0;
  private mouse: { x: number; y: number; at: number } | null = null;      // where the mouse points, on the ground
  private dragonWas = false;
  private talks: { text: string; x: number; y: number; until: number }[] = [];   // speech bubbles over signs and people
  // ---- smooth on slower computers: watch the frame rate, and draw fewer pixels if it can't keep up
  private autoScale = 1;
  private ft = 16;                   // average milliseconds per frame
  private slowFor = 0; private fastFor = 0;
  private watchSpeed(ms: number) {
    if (!tune.autoSpeed || ms > 250) return;            // a hidden tab or a hiccup isn't "slow"
    this.ft += (ms - this.ft) * 0.05;
    if (this.ft > 24) { this.slowFor += ms; this.fastFor = 0; } else if (this.ft < 14) { this.fastFor += ms; this.slowFor = 0; } else { this.slowFor = 0; this.fastFor = 0; }
    if (this.slowFor > 1500 && this.autoScale > 0.4) { this.autoScale = Math.max(0.4, this.autoScale * 0.8); this.slowFor = 0; this.resize(); }
    else if (this.fastFor > 8000 && this.autoScale < 1) { this.autoScale = Math.min(1, this.autoScale / 0.85); this.fastFor = 0; this.resize(); }
  }

  private frame(now: number) {
    this.raf = requestAnimationFrame(t => this.frame(t));
    if (this.last) this.watchSpeed(now - this.last);
    if ((this.room.rev || 0) !== this.seenRev) {          // a secret wall opened: redraw the floor, walls and mini-map
      this.seenRev = this.room.rev || 0; this.floorCache = undefined; this.wallKind = undefined; this.miniDirty = true;
    }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.opts.myHeroId) {
      const input = this.opts.pilot ? this.pilotInput(now) : this.readInput();
      this.opts.onInput?.(input);
      const f = this.myState?.flags || 0;
      if (this.me && this.paused) this.me.moving = false;
      else if (this.me && !(f & (HF.frozen | HF.ash))) {
        const sm = this.me.speedMul; if (f & HF.slow) this.me.speedMul *= 0.45;
        if (f & HF.berserk) this.me.speedMul *= 1.25; else if (f & HF.scrawny) this.me.speedMul *= 0.75;
        stepHero(this.room, this.me, input, dt * this.pace);
        this.me.speedMul = sm;
      } else if (this.me) this.me.moving = false;
    }
    const d0 = performance.now();
    this.draw(now, dt);
    drawTime(performance.now() - d0);
  }

  private bodies(now: number) {
    const target = now - INTERP_MS;
    const sn = this.snaps;
    if (!sn.length) return null;
    let a = sn[0], b = sn[sn.length - 1];
    for (let i = sn.length - 1; i > 0; i--) if (sn[i - 1].at <= target) { a = sn[i - 1]; b = sn[i]; break; }
    const f = b.at === a.at ? 1 : Math.max(0, Math.min(1, (target - a.at) / (b.at - a.at)));
    const lerp = (p: number, q: number) => (p + (q - p) * f) / 100;
    const heroes: HeroDraw[] = b.s.h.map(hb => {
      const ha = a.s.h.find(h => h[0] === hb[0]) || hb;
      return { id: hb[0], x: lerp(ha[1], hb[1]), y: lerp(ha[2], hb[2]), face: hb[3], flags: hb[4], hp: hb[5], maxHp: hb[6], emote: hb[7], emoteT: hb[8] / 10, revive: hb[9] / 10, gold: hb[10], cd: hb[11] };
    });
    const monsters = b.s.m.map(mb => {
      const ma = a.s.m.find(m => m[0] === mb[0]) || mb;
      return { i: mb[0], kind: SIM_KINDS[mb[1]] || 'kobold', x: lerp(ma[2], mb[2]), y: lerp(ma[3], mb[3]), face: mb[4], flags: mb[5], hp: mb[6], maxHp: mb[7] };
    });
    const projectiles = b.s.p.map(pb => {
      const pa = a.s.p.find(p => p[0] === pb[0]) || pb;
      return { kind: PROJ_KINDS[pb[1]] || 'arrow', x: lerp(pa[2], pb[2]), y: lerp(pa[3], pb[3]), dx: pb[2] - pa[2], dy: pb[3] - pa[3] };
    });
    return { heroes, monsters, projectiles, open: new Set(b.s.c), gone: new Set(b.s.g) };
  }

  // ---- the map: which walls are tall, which are cut away so you can see in, which fade when you walk behind

  private tileAt(x: number, y: number) { const { w, h } = this.room; return x < 0 || y < 0 || x >= w || y >= h ? T.Wall : this.room.tiles[y * w + x]; }
  private open(x: number, y: number) { const t = this.tileAt(x, y); return t !== T.Wall && t !== T.Door; }
  private classifyWalls() {
    const { w, h } = this.room, k = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = this.tileAt(x, y);
      if (t !== T.Wall && t !== T.Door) continue;
      const behind = this.open(x - 1, y) || this.open(x, y - 1) || this.open(x - 1, y - 1);
      const front = this.open(x + 1, y) || this.open(x, y + 1) || this.open(x + 1, y + 1);
      if (t === T.Door) k[y * w + x] = behind ? 3 : 4;
      else k[y * w + x] = !behind && !front ? 0 : !behind ? 1 : !front ? 3 : 2;
    }
    this.wallKind = k;
  }

  /** Floor, and the walls nothing can ever stand behind, drawn once per size into one big picture. */
  private floorLayer() {
    const { room, T: Tw } = this, { w, h } = room, WH = this.WH;
    const key = `${Tw}:${room.card.theme}:${tune.wallHeight}`;
    if (this.floorCache?.key === key) return this.floorCache;
    if (!this.wallKind) this.classifyWalls();
    const x0 = h * Tw / 2 + 2, y0 = WH + Tw * 0.6;            // canvas position of world (0, 0)
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((w + h) * Tw / 2 + 4); cv.height = Math.ceil((w + h) * Tw / 4 + y0 + 4);
    const g = cv.getContext('2d')!;
    const theme = room.card.theme;
    const at = (x: number, y: number) => ({ x: x0 + (x - y) * Tw / 2, y: (x + y) * Tw / 4 + y0 });
    const order: [number, number][] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) order.push([x, y]);
    order.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
    const hole = (x: number, y: number) => { const t = this.tileAt(x, y); return t === T.Pit || t === T.Bridge || t === T.Water; };
    const wet = this.waterInfo();
    const ex = room.exit;
    for (const [x, y] of order) {                                 // the ground
      const t = this.tileAt(x, y), k = this.wallKind![y * w + x];
      if ((t === T.Wall || t === T.Door) && k === 0) continue;
      const plantPillar = k === 2 && (theme === 'desert' || (theme === 'mountain' && room.deco[y * w + x] % 3 !== 0));   // cacti and pines stand on the ground
      if (t === T.Wall && theme !== 'forest' && k !== 3 && !plantPillar) continue;
      const p = at(x, y);
      if (t === T.Water || (t === T.Bridge && wet.bridges.has(y * w + x))) { blit(g, hd.riverbed(theme, Tw), p.x, p.y); continue; }   // the water itself moves: drawn every frame
      if (t === T.Pit || t === T.Bridge) {
        blit(g, hd.pit(theme, Tw, !hole(x, y - 1), !hole(x - 1, y)), p.x, p.y);
        if (t === T.Bridge) blit(g, hd.bridge(Tw), p.x, p.y);
        continue;
      }
      if (ex && ex.kind === 'stairs' && ex.x === x && ex.y === y) { blit(g, hd.stairs(theme, Tw), p.x, p.y); continue; }
      blit(g, hd.floorTile(theme, room.deco[y * w + x], Tw), p.x, p.y);
    }
    // a soft dark edge where floor meets wall (ambient occlusion)
    g.save(); g.globalCompositeOperation = 'source-atop';
    for (const [x, y] of order) {
      if (!this.open(x, y) || hole(x, y)) continue;
      const p = at(x + 0.5, y + 0.5);
      const near = [[-1, 0], [0, -1], [1, 0], [0, 1]].filter(([dx, dy]) => !this.open(x + dx, y + dy));
      for (const [dx, dy] of near) {
        const q = at(x + 0.5 + dx * 0.5, y + 0.5 + dy * 0.5);
        const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, Tw * 0.5);
        gr.addColorStop(0, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(p.x + (q.x - p.x), q.y, Tw * 0.5, Tw * 0.25, 0, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    for (const [x, y] of order) {                                 // back walls and back doors
      const k = this.wallKind![y * w + x];
      if (k !== 1 && k !== 4) continue;
      const p = at(x, y);
      if (theme === 'forest' && k === 1) { const c = at(x + 0.5, y + 0.5); blit(g, hd.tree(Tw, room.deco[y * w + x], false), c.x, c.y); }
      else if (k === 4) { if (theme !== 'forest') blit(g, hd.doorBlock(theme, Tw, WH, this.open(x, y + 1) ? 'L' : 'R'), p.x, p.y); }
      else blit(g, hd.wallBlock(theme, room.deco[y * w + x], Tw, WH), p.x, p.y);
    }
    this.floorCache = { cv, key, x0, y0 };
    this.makeFog();
    return this.floorCache;
  }

  private camera(W: number, H: number, focus: { x: number; y: number } | null, dt: number) {
    const { w, h } = this.room, Tw = this.T;
    const mapW = (w + h) * Tw / 2, mapH = (w + h) * Tw / 4 + this.WH;
    // map-local centre (relative to world (0,0) on screen)
    let cx = (w - h) * Tw / 4, cy = (w + h) * Tw / 8 - this.WH / 2;
    if (mapW > W * 0.98 || mapH > H * 0.96) {
      if (focus) {
        const fx = (focus.x - focus.y) * Tw / 2, fy = (focus.x + focus.y) * Tw / 4 - Tw * 0.4;
        const lim = (v: number, c: number, half: number, span: number) => span <= half * 2 ? c : Math.max(c - span / 2 + half, Math.min(c + span / 2 - half, v));
        cx = lim(fx, cx, W / 2, mapW + Tw); cy = lim(fy, cy, H / 2, mapH + Tw);
      }
      if (!this.cam) this.cam = { x: cx, y: cy };
      const k = 1 - Math.exp(-dt * tune.camera);
      this.cam.x += (cx - this.cam.x) * k; this.cam.y += (cy - this.cam.y) * k;
    } else this.cam = { x: cx, y: cy };
    return this.cam;
  }

  private draw(now: number, dt: number) {
    const { ctx, room } = this;
    const W = this.cv.width, H = this.cv.height, Tw = this.T, U = this.U;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    const bgc = ({ forest: '#1d3a22', cave: '#1e150f', desert: '#3a2c18', mountain: '#1c222c', sky: '#7fc4f0' } as Record<string, string>)[room.card.theme] || '#141020';
    ctx.fillStyle = bgc; ctx.fillRect(0, 0, W, H);
    const b = this.bodies(now);
    const zs = this.snaps[this.snaps.length - 1]?.s.z;
    if (zs) this.puzzle = { o: !!zs.o, l: zs.l, b: zs.b, t: zs.t };

    // camera: follow my hero, or the middle of the party for the GM
    let focus: { x: number; y: number } | null = this.me ? { x: this.me.x, y: this.me.y } : null;
    if (!focus && b?.heroes.length) { const n = b.heroes.length; focus = { x: b.heroes.reduce((s, h) => s + h.x, 0) / n, y: b.heroes.reduce((s, h) => s + h.y, 0) / n }; }
    const cam = this.camera(W, H, focus, dt);
    this.shake = Math.max(0, this.shake - dt);
    const sh = this.shake > 0 ? this.shake * Tw * 0.25 * tune.shake : 0;
    this.ox = Math.round(W / 2 - cam.x - this.pan.x + (Math.random() - 0.5) * sh);
    this.oy = Math.round(H / 2 - cam.y - this.pan.y + (Math.random() - 0.5) * sh);
    const theme = room.card.theme;
    const frame = Math.floor(now / 150);

    if (room.card.theme === 'sky') this.skyBackdrop(ctx, W, H, now);       // blue sky and drifting clouds, seen between the islands
    const fl = this.floorLayer();
    ctx.drawImage(fl.cv, this.ox - fl.x0, this.oy - fl.y0);
    const w0 = room.w;
    if (b) this.explore(b.heroes, fl);

    this.drawWater(ctx, now, w0);

    // Floor things: plates, traps, puddles and mouse holes.
    const heroAt = (x: number, y: number) => b?.heroes.some(h => !(h.flags & HF.ghost) && Math.floor((h.id === this.opts.myHeroId && this.me ? this.me : h).x) === x
        && Math.floor((h.id === this.opts.myHeroId && this.me ? this.me : h).y) === y) ?? false;
    const heldBy = (x: number, y: number) => this.puzzle.b.some(([bx, by]) => bx === x && by === y) || heroAt(x, y);
    for (const p of room.plates) blit(ctx, hd.plate(Tw, this.puzzle.o || heldBy(p.x, p.y)), this.sx(p.x + 0.5, p.y + 0.5), this.sy(p.x + 0.5, p.y + 0.5));
    const meM = this.opts.myHeroId ? this.member(this.opts.myHeroId) : undefined;
    const sharp = (!this.opts.myHeroId && !this.opts.watcher) || meM?.cls === 'thief' || !!(meM && KIND_PERKS[meM.kind || 'human'].see);   // the GM, thieves, elves and halflings spot traps
    room.traps.forEach((t, i) => {
      const cx = this.sx(t.x + 0.5, t.y + 0.5), cy = this.sy(t.x + 0.5, t.y + 0.5);
      blit(ctx, hd.trapTile(Tw, !!this.puzzle.t[i]), cx, cy);
      if ((sharp || room.trapShow?.[i]) && !this.puzzle.t[i]) {
        ctx.strokeStyle = `rgba(255,224,102,${0.4 + 0.3 * Math.sin(now / 250)})`; ctx.lineWidth = Math.max(2, Tw * 0.025);
        ctx.setLineDash([Tw * 0.06, Tw * 0.05]);
        ctx.beginPath(); ctx.moveTo(cx, cy - Tw * 0.2); ctx.lineTo(cx + Tw * 0.4, cy); ctx.lineTo(cx, cy + Tw * 0.2); ctx.lineTo(cx - Tw * 0.4, cy); ctx.closePath(); ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    for (const a of room.ambient) {
      const cyc = ((now / 1000) + a.x * 3.7) % 9;
      const cx = this.sx(a.x + 0.5, a.y + 0.5), cy = this.sy(a.x + 0.5, a.y + 0.5);
      if (a.kind === 'puddle') blit(ctx, hd.puddle(Tw, cyc < 6 ? 0 : cyc < 6.4 ? 1 : cyc > 8.2 && cyc < 8.4 ? 3 : cyc < 8.6 ? 2 : 1), cx, cy);
      else this.mouseHole(this.sx(a.x + 0.5, a.y + 1), this.sy(a.x + 0.5, a.y + 1), cyc > 5 && cyc < 7.5);
    }
    if (room.exit && (!this.fogOn || this.explored?.[room.exit.y * w0 + room.exit.x])) {    // the way on: a soft pulsing glow
      const cx = this.sx(room.exit.x + 0.5, room.exit.y + 0.5), cy = this.sy(room.exit.x + 0.5, room.exit.y + 0.5);
      const pulse = 0.5 + 0.5 * Math.sin(now / 400);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Tw * 0.7);
      g.addColorStop(0, `rgba(255,214,90,${0.25 + 0.2 * pulse})`); g.addColorStop(1, 'rgba(255,214,90,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, Tw * 0.7, Tw * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    const wd = room.wired, gmEye = !this.opts.myHeroId && !this.opts.watcher;
    if (wd) for (const t of wd.things) {
      const cx = this.sx(t.x + 0.5, t.y + 0.5), cy = this.sy(t.x + 0.5, t.y + 0.5);
      if (this.fogOn && !this.explored?.[t.y * w0 + t.x]) continue;
      if (t.kind === 'teleport') {                     // a swirling magic circle
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Tw * 0.45);
        g.addColorStop(0, 'rgba(180,140,255,0.7)'); g.addColorStop(0.6, 'rgba(110,200,255,0.35)'); g.addColorStop(1, 'rgba(110,200,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, Tw * 0.45, Tw * 0.22, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(220,200,255,0.9)'; ctx.lineWidth = Math.max(2, Tw * 0.02);
        for (let k = 0; k < 3; k++) {
          const a0 = now / 500 + k * 2.1;
          ctx.beginPath(); ctx.ellipse(cx, cy, Tw * (0.18 + k * 0.08), Tw * (0.09 + k * 0.04), 0, a0, a0 + 1.6); ctx.stroke();
        }
        ctx.restore();
      } else if (gmEye && (t.kind === 'story' || t.kind === 'ambush') && !wd.on.has(t.id)) {   // only the GM sees where these are
        ctx.save(); ctx.setLineDash([Tw * 0.05, Tw * 0.04]); ctx.lineWidth = Math.max(2, Tw * 0.02);
        ctx.strokeStyle = t.kind === 'story' ? 'rgba(255,224,102,0.7)' : 'rgba(255,90,90,0.7)';
        ctx.beginPath(); ctx.ellipse(cx, cy, Tw * 0.38, Tw * 0.19, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        this.label(t.kind === 'story' ? '📜' : `⚠️ ${t.count || 1}× ${t.monster || ''}`, cx, cy - Tw * 0.05, t.kind === 'story' ? '#ffe066' : '#ff8a8a', 0.6);
      }
    }

    // Everything that stands up, sorted back to front.
    type D = { d: number; draw: () => void };
    const list: D[] = [];
    const k = this.wallKind!, { w } = room;
    const heroScreens = (b?.heroes || []).map(h => { const p = h.id === this.opts.myHeroId && this.me ? this.me : h; return { x: this.sx(p.x, p.y), y: this.sy(p.x, p.y), d: p.x + p.y }; });
    for (let y = 0; y < room.h; y++) for (let x = 0; x < w; x++) {
      const kind = k[y * w + x];
      if (kind === 2 || kind === 3) list.push({ d: x + y + 1, draw: () => {
        const px = this.sx(x, y), py = this.sy(x, y), low = kind === 3;
        const tall = low ? Tw * 0.2 : this.WH;
        // fade a tall wall when someone is hidden behind it
        const hidden = !low && heroScreens.some(s => s.d < x + y + 1 && Math.abs(s.x - px) < Tw * 0.6 && s.y < py + Tw * 0.5 && s.y > py - tall);
        const a = hidden ? 0.4 : 1;
        if (theme === 'forest') blit(ctx, hd.tree(Tw, room.deco[y * w + x], low), this.sx(x + 0.5, y + 0.5), this.sy(x + 0.5, y + 0.5), false, a);
        else if (theme === 'desert' && !low) blit(ctx, hd.cactus(Tw, room.deco[y * w + x]), this.sx(x + 0.5, y + 0.5), this.sy(x + 0.5, y + 0.5), false, a);
        else if (theme === 'mountain' && !low && room.deco[y * w + x] % 3 !== 0) blit(ctx, hd.pine(Tw, room.deco[y * w + x], false), this.sx(x + 0.5, y + 0.5), this.sy(x + 0.5, y + 0.5), false, a);
        else blit(ctx, hd.wallBlock(theme, room.deco[y * w + x], Tw, tall), px, py, false, a);
      } });
    }
    for (let y = 0; y < room.h; y++) for (let x = 0; x < w; x++) if (room.tiles[y * w + x] === T.Rock)
      list.push({ d: x + y + 1, draw: () => blit(ctx, hd.rock(theme, Tw, room.deco[y * w + x]), this.sx(x + 0.5, y + 0.5), this.sy(x + 0.5, y + 0.5)) });
    if (room.gate) { const g = room.gate; list.push({ d: g.x + g.y + 1, draw: () => blit(ctx, hd.gate(Tw, this.puzzle.o), this.sx(g.x + 0.5, g.y + 0.5), this.sy(g.x + 0.5, g.y + 0.5)) }); }
    room.props.forEach((p, i) => {
      if (b?.gone.has(i)) return;
      list.push({ d: p.x + p.y, draw: () => blit(ctx, hd.prop(p.kind, Tw, b?.open.has(i) ?? false, frame + i), this.sx(p.x, p.y), this.sy(p.x, p.y)) });
    });
    room.levers.forEach((l, i) => list.push({ d: l.x + l.y + 1, draw: () => blit(ctx, hd.prop('lever', Tw, !!this.puzzle.l[i], 0), this.sx(l.x + 0.5, l.y + 0.5), this.sy(l.x + 0.5, l.y + 0.5)) }));
    if (wd) for (const t of wd.things) {
      if (t.kind === 'gate') list.push({ d: t.x + t.y + 1, draw: () => blit(ctx, hd.gate(Tw, wd.on.has(t.id)), this.sx(t.x + 0.5, t.y + 0.5), this.sy(t.x + 0.5, t.y + 0.5)) });
      else if (t.kind === 'sign') list.push({ d: t.x + t.y + 1, draw: () => this.signPost(this.sx(t.x + 0.5, t.y + 0.5), this.sy(t.x + 0.5, t.y + 0.5), Tw) });
      else if (t.kind === 'npc') list.push({ d: t.x + t.y + 1, draw: () => {
        const S = Math.round(this.U * tune.heroSize);
        const look = { cls: 'healer' as const, color: (['teal', 'orange', 'purple', 'green'] as const)[t.id % 4], kind: (['halfling', 'human', 'elf', 'orc'] as const)[t.id % 4], gear: {} };
        const bob = Math.sin(now / 600 + t.id) * 0.02 * S;
        this.drawC(hd.hero(look, S, 0), this.sx(t.x + 0.5, t.y + 0.5), this.sy(t.x + 0.5, t.y + 0.5) + bob, { flip: t.id % 2 === 1 });
      } });
    }
    for (const [bx, by] of this.puzzle.b) list.push({ d: bx + by + 1, draw: () => blit(ctx, hd.prop('block', Tw, false, 0), this.sx(bx + 0.5, by + 0.5), this.sy(bx + 0.5, by + 0.5)) });
    this.drawn.clear();
    if (b) {
      for (const m of b.monsters) {
        const boss = !!(m.flags & MF.boss), tiny = !!(m.flags & MF.tiny);
        const rank = m.flags & MF.rank2 ? 2 : m.flags & MF.rank1 ? 1 : 0;
        const size = (boss ? 1.5 : tiny ? 0.6 : 1) * RANK[rank].size;
        const qm = room.quest?.find(k => k.kind === 'beat' && k.m === m.i);
        const name = qm ? `${qm.icon} ${qm.label}` : boss ? room.monsters[m.i]?.name : undefined;
        if (m.flags & MF.disguised) {           // a mimic pretending to be a chest (it breathes, very slightly)
          list.push({ d: m.x + m.y, draw: () => {
            const breathe = Math.sin(now / 700 + m.i) > 0.9 ? 1.04 : 1;
            this.drawC(hd.prop('chest', Tw, false, 0), this.sx(m.x, m.y), this.sy(m.x, m.y), { squash: breathe });
          } });
          continue;
        }
        list.push({ d: m.x + m.y, draw: () => {
          const fx = this.sx(m.x, m.y), fy = this.sy(m.x, m.y);
          const face = this.screenFace('m' + m.i, fx, m.face);
          const mS = Math.round(U * size * tune.monsterSize);
          const fly = m.kind === 'bat' ? U * (0.45 + Math.sin(now / 150 + m.i) * 0.12) : 0;
          const windup = !!(m.flags & MF.windup);
          const lean = windup ? Math.sin(now / 40) * U * 0.04 : 0;
          this.shadow(fx, fy, Tw * 0.2 * size * tune.monsterSize, fly ? tune.shadow * 0.5 : tune.shadow);
          const tint = m.flags & MF.hit ? 'white' : m.flags & MF.frozen ? 'ice' : windup ? 'red' : rank && !boss ? `rank${rank}` : '';
          if (rank === 2) {                                             // a champion: a dark glow at its feet
            ctx.save(); ctx.globalCompositeOperation = 'lighter';
            const pr = Tw * 0.32 * size * (1 + Math.sin(now / 300 + m.i) * 0.08);
            const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, pr); g.addColorStop(0, 'rgba(220,60,150,0.45)'); g.addColorStop(1, 'rgba(220,60,150,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(fx, fy, pr, pr * 0.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          }
          const moving = Math.floor(now / 140 + m.i);
          // A boss getting ready to slam: a red ring on the floor shows where it will land (get out of it!).
          if (m.flags & MF.slam) {
            const r = (m.flags & MF.angry ? 2.3 : 1.9) * Tw * 0.5 * Math.SQRT2, pulse = 0.5 + Math.sin(now / 70) * 0.25;
            ctx.save(); ctx.fillStyle = `rgba(255,40,40,${0.12 + pulse * 0.12})`; ctx.strokeStyle = `rgba(255,70,70,${0.6 + pulse * 0.3})`; ctx.lineWidth = Math.max(3, Tw * 0.04);
            ctx.beginPath(); ctx.ellipse(fx, fy, r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
          }
          if (m.flags & MF.angry) {                                      // angry: steam and a red glow
            ctx.save(); ctx.globalCompositeOperation = 'lighter';
            const g = ctx.createRadialGradient(fx, fy - mS * 0.5, 0, fx, fy - mS * 0.5, mS * 0.9); g.addColorStop(0, 'rgba(255,60,40,0.35)'); g.addColorStop(1, 'rgba(255,60,40,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, fy - mS * 0.5, mS * 0.9, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            if (Math.random() < 0.2) this.add({ kind: 'spark', x: m.x - 0.3, y: m.y - 0.3 - mS / U * 0.9, vx: (Math.random() - 0.5), vy: -1.5, t: 0, life: 0.6, color: 'rgba(255,255,255,0.7)', size: 1.6, grav: -1 });
          }
          const dash = !!(m.flags & MF.charge) && !windup;
          this.drawC(hd.monster(m.kind, boss, mS, moving), fx + lean, fy - fly, { flip: face < 0, tint: dash ? 'red' : tint });
          if (dash) for (let k = 1; k <= 3; k++) { ctx.strokeStyle = `rgba(255,255,255,${0.5 - k * 0.12})`; ctx.lineWidth = Math.max(2, U * 0.04); ctx.beginPath(); ctx.moveTo(fx - face * mS * (0.4 + k * 0.2), fy - mS * 0.3 * k); ctx.lineTo(fx - face * mS * (0.8 + k * 0.25), fy - mS * 0.3 * k); ctx.stroke(); }
          if (m.flags & MF.ranged) this.weapon(m.kind, fx + lean + face * mS * 0.22, fy - fly - mS * 0.42, mS, face, !!(m.flags & MF.aim), now);
          const top = fy - fly - mS * (m.kind === 'rat' || m.kind === 'slime' || m.kind === 'mimic' ? 0.55 : 0.95);
          if (rank) this.rankGear(rank, fx + lean, top + mS * 0.12, mS, face, now, m.i);
          if (windup) this.label(m.flags & MF.aim ? '🎯' : m.flags & MF.charge ? '!!' : m.flags & MF.volley ? '✴' : '!', fx, top - U * 0.05, '#ff5050', 1.6);
          if (m.flags & MF.flee && m.kind !== 'chicken' && frame % 6 < 3) this.label('Eek!', fx, top - U * 0.1, '#a8ff8a', 0.9);
          if (name) this.label(name, fx, top - U * 0.02, '#ffd34d');
          else if (rank && !windup) this.label(`${rank === 2 ? '★★' : '★'} ${RANK_NAMES[m.kind as keyof typeof RANK_NAMES][rank]}`, fx, top - U * 0.12, rank === 2 ? '#ff8ad0' : '#b8d4ff', 0.62);
          if (m.hp < m.maxHp && m.kind !== 'chicken') this.bar(fx, fy + Tw * 0.1, Tw * (boss ? 0.6 : 0.38), m.hp / m.maxHp);
        } });
      }
      for (const p of b.projectiles) list.push({ d: p.x + p.y, draw: () => this.projectile(p, now) });
      const party = this.opts.party();
      for (const h of b.heroes) {
        const mine = h.id === this.opts.myHeroId;
        const pos = mine && this.me ? this.me : h;
        const member = party.find(p => p.id === h.id);
        if (!member) continue;
        this.drawn.set(h.id, this.E(pos.x, pos.y));
        list.push({ d: pos.x + pos.y + 0.01, draw: () => this.hero(h, member, pos, mine, now) });
      }
    }
    list.sort((p, q) => p.d - q.d).forEach(d => d.draw());

    this.lights(now, b?.projectiles || []);
    if (this.fogOn && this.fog && tune.fog > 0) {
      ctx.save(); ctx.globalAlpha = tune.fog;
      ctx.drawImage(this.fog, 0, 0, this.fog.width, this.fog.height, this.ox - fl.x0, this.oy - fl.y0, fl.cv.width, fl.cv.height);
      ctx.restore();
    }
    if (room.exit && (!this.fogOn || this.explored?.[room.exit.y * w0 + room.exit.x]) && this.opts.myHeroId)
      this.label(room.exit.kind === 'stairs' ? '⬇ Stairs down' : '🚪 The way on', this.sx(room.exit.x + 0.5, room.exit.y + 0.5), this.sy(room.exit.x + 0.5, room.exit.y + 0.5) - Tw * 0.35, '#ffe08a', 0.85);
    if (room.card.night && b) this.night(W, H, now, b.heroes, b.projectiles);
    this.effects(dt);
    if (now > this.sneezeAt) {                  // a torch that sneezes now and then
      this.sneezeAt = now + 18000 + Math.random() * 20000;
      const torches = room.props.filter((p, i) => p.kind === 'torch' && !room.gone?.has(i));
      const t = torches[Math.floor(Math.random() * torches.length)];
      if (t) { const e = this.E(t.x, t.y);
        this.add({ kind: 'text', x: e.x, y: e.y - 1, vy: -0.4, t: 0, life: 1.2, text: 'ACHOO!', color: '#ffb347', size: 1.1 });
        for (let i = 0; i < 8; i++) this.add({ kind: 'spark', x: e.x, y: e.y - 0.6, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2, t: 0, life: 0.5, color: '#ffd34d', size: 1, grav: 3 });
        sfx('pop', 0.4, 2); }
    }
    // The aim: a little target where the mouse points, and a faint line from my hero to it.
    if (this.mouse && this.me && this.opts.myHeroId && performance.now() - this.mouse.at < 4000) {
      const hx = this.sx(this.me.x, this.me.y), hy = this.sy(this.me.x, this.me.y) - this.U * 0.45;
      const mx = this.sx(this.mouse.x - 0.25, this.mouse.y - 0.25), my = this.sy(this.mouse.x - 0.25, this.mouse.y - 0.25);
      const r = Math.max(8, this.T * 0.1);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,240,180,0.35)'; ctx.lineWidth = Math.max(1.5, this.T * 0.012); ctx.setLineDash([r * 0.6, r * 0.6]);
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(mx, my); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,230,120,0.9)'; ctx.lineWidth = Math.max(2, this.T * 0.018);
      ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.stroke();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(mx + dx * r * 0.5, my + dy * r * 0.5); ctx.lineTo(mx + dx * r * 1.5, my + dy * r * 1.5); ctx.stroke(); }
      ctx.restore();
    }
    this.drawMarks(ctx, now, b?.monsters);
    this.talks = this.talks.filter(t => t.until > now);
    for (const t of this.talks) this.bubble(t.text, this.ex(t.x), this.ey(t.y));
    ctx.drawImage(this.vignette(W, H), 0, 0);
    if (b) this.edgeArrows(ctx, b.heroes, W, H);
    this.questArrows(ctx, W, H, b?.monsters);
    if (this.flash > 0) { this.flash -= dt; ctx.fillStyle = `rgba(255,255,255,${Math.max(0, this.flash * 3)})`; ctx.fillRect(0, 0, W, H); }
  }

  // ---- quest goals (quest.ts): a column of golden light with the goal's picture bobbing in it

  private markAt(k: QuestMark, mons?: { i: number; x: number; y: number }[]) {
    if (k.kind === 'beat') { const m = mons?.find(x => x.i === k.m); return m ? { x: m.x, y: m.y } : null; }
    return { x: k.x, y: k.y };
  }
  private drawMarks(ctx: CanvasRenderingContext2D, now: number, mons?: { i: number; x: number; y: number }[]) {
    const marks = this.room.quest; if (!marks?.length) return;
    for (const k of marks) {
      if (this.questDone.has(k.g)) continue;
      const p = this.markAt(k, mons); if (!p) continue;
      const x = this.sx(p.x, p.y), y = this.sy(p.x, p.y), T = this.T, U = this.U;
      const bob = Math.sin(now / 380 + k.g) * U * 0.12, pulse = 1 + Math.sin(now / 300 + k.g) * 0.08;
      ctx.save();
      if (k.kind !== 'beat') {
        // the beam of light and the glowing ring on the floor
        const g = ctx.createLinearGradient(0, y - U * 2.6, 0, y);
        g.addColorStop(0, 'rgba(255,225,110,0)'); g.addColorStop(1, 'rgba(255,225,110,0.45)');
        ctx.fillStyle = g; ctx.fillRect(x - T * 0.16, y - U * 2.6, T * 0.32, U * 2.6);
        ctx.strokeStyle = `rgba(255,215,90,${0.6 + Math.sin(now / 250) * 0.25})`; ctx.lineWidth = Math.max(2, T * 0.03);
        ctx.beginPath(); ctx.ellipse(x, y, T * 0.36 * pulse, T * 0.18 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
        if (k.kind === 'rescue') {            // someone in a little cage, waving
          const cx = x, cy = y - U * 0.15;
          ctx.fillStyle = 'rgba(40,30,20,0.25)'; ctx.fillRect(cx - T * 0.22, cy - U * 0.95, T * 0.44, U * 0.95);
          ctx.font = `${Math.round(U * 0.75)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText(k.icon, cx, cy + bob * 0.3);
          ctx.strokeStyle = '#5a4630'; ctx.lineWidth = Math.max(2, T * 0.025);
          for (let i = 0; i <= 4; i++) { const bx = cx - T * 0.22 + i * T * 0.11; ctx.beginPath(); ctx.moveTo(bx, cy); ctx.lineTo(bx, cy - U * 0.95); ctx.stroke(); }
          ctx.beginPath(); ctx.moveTo(cx - T * 0.25, cy - U * 0.95); ctx.lineTo(cx + T * 0.25, cy - U * 0.95); ctx.stroke();
          if (Math.sin(now / 900 + k.g) > 0.6) this.bubble('Help!', x, y - U * 1.4);
        } else {
          ctx.font = `${Math.round(U * (k.kind === 'reach' ? 0.8 : 0.7) * pulse)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.shadowColor = 'rgba(255,220,100,0.9)'; ctx.shadowBlur = T * 0.15;
          ctx.fillText(k.icon, x, y - U * 0.35 + bob);
          ctx.shadowBlur = 0;
        }
        if (Math.random() < 0.15) this.add({ kind: 'spark', x: p.x - 0.25 + (Math.random() - 0.5) * 0.5, y: p.y - 0.25 + (Math.random() - 0.5) * 0.5, vx: 0, vy: -0.8, t: 0, life: 0.9, color: '#ffe066', size: 0.8 } as any);
      } else {
        // a boss to beat: a bouncing golden target above its head
        ctx.font = `bold ${Math.round(U * 0.55)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('🎯', x, y - U * 2.05 + bob);
      }
      ctx.restore();
      if (k.kind !== 'beat') this.label(`${goalLine({ kind: k.kind, text: k.label })}`, x, y - U * (k.kind === 'rescue' ? 1.15 : 1.25) + bob, '#ffe08a', 0.8);
    }
  }
  /** A goal done here: a burst of gold where it was. */
  private questPop(g: number) {
    const k = this.room.quest?.find(x => x.g === g); if (!k) return;
    const e = this.E(k.x - 0.25, k.y - 0.25);
    for (let i = 0; i < 40; i++) this.add({ kind: 'spark', x: e.x, y: e.y - 0.4, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 5, t: 0, life: 1.2, color: ['#ffe066', '#ffffff', '#ffb347'][i % 3], size: 1.4, grav: 4 } as any);
    this.add({ kind: 'text', x: e.x, y: e.y - 1, vy: -0.5, t: 0, life: 1.8, text: k.kind === 'rescue' ? 'Thank you!' : k.kind === 'beat' ? 'Beaten!' : k.kind === 'reach' ? 'Made it!' : 'Got it!', color: '#ffe066', size: 1.6 } as any);
    sfx('fanfare', 0.5, 1.3);
  }
  /** Goals off the screen get a gold star marker on the edge, pointing the way. */
  private questArrows(ctx: CanvasRenderingContext2D, W: number, H: number, mons?: { i: number; x: number; y: number }[]) {
    const marks = this.room.quest; if (!marks?.length || this.opts.watcher) return;
    const s = Math.max(14, this.T * 0.2), dpr = W / Math.max(1, this.cv.clientWidth || W);
    const L = s * 1.8, R = W - s * 1.8, Tp = Math.max(s * 1.8, 120 * dpr), B = H - Math.max(s * 2.2, 70 * dpr);
    const cx = (L + R) / 2, cy = (Tp + B) / 2;
    for (const k of marks) {
      if (this.questDone.has(k.g)) continue;
      const p = this.markAt(k, mons); if (!p) continue;
      const x = this.sx(p.x, p.y), y = this.sy(p.x, p.y) - this.U * 0.5;
      if (x > 0 && x < W && y > 0 && y < H) continue;
      const dx = x - cx, dy = y - cy;
      const t = Math.min((R - cx) / Math.max(1e-6, Math.abs(dx)), (B - cy) / Math.max(1e-6, Math.abs(dy)));
      const px = cx + dx * t, py = cy + dy * t, ang = Math.atan2(dy, dx);
      const pulse = 1 + Math.sin(performance.now() / 200) * 0.1;
      ctx.save(); ctx.translate(px, py);
      ctx.save(); ctx.rotate(ang); ctx.scale(pulse, pulse);
      ctx.beginPath(); ctx.moveTo(s * 1.7, 0); ctx.lineTo(s * 0.75, -s * 0.7); ctx.lineTo(s * 0.75, s * 0.7); ctx.closePath();
      ctx.fillStyle = '#ffd34d'; ctx.strokeStyle = '#5a3a00'; ctx.lineWidth = Math.max(2, s * 0.14); ctx.stroke(); ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.arc(0, 0, s * 1.05, 0, Math.PI * 2); ctx.fillStyle = '#fff3c4'; ctx.fill();
      ctx.lineWidth = Math.max(2, s * 0.2); ctx.strokeStyle = '#ffb000'; ctx.stroke();
      ctx.font = `${Math.round(s * 1.1)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(k.icon, 0, s * 0.08);
      ctx.restore();
    }
  }

  /** Friends who are off the screen get a marker on the edge, pointing their way, with their name and how far. */
  private edgeArrows(ctx: CanvasRenderingContext2D, heroes: HeroDraw[], W: number, H: number) {
    const k = tune.edgeArrows; if (!k) return;
    const s = Math.max(14, this.T * 0.22) * k, dpr = W / Math.max(1, this.cv.clientWidth || W);
    // keep clear of the hearts bar along the top and the buttons in the bottom corners
    const L = s * 1.8, R = W - s * 1.8, T = Math.max(s * 1.8, 120 * dpr), B = H - Math.max(s * 2.2, 70 * dpr);
    const cx = (L + R) / 2, cy = (T + B) / 2;
    const placed: { x: number; y: number }[] = [];
    for (const hd0 of heroes) {
      if (hd0.id === this.opts.myHeroId) continue;
      const x = this.sx(hd0.x, hd0.y), y = this.sy(hd0.x, hd0.y) - this.U * 0.5;
      if (x > -this.T * 0.3 && x < W + this.T * 0.3 && y > -this.U && y < H + this.U * 0.5) continue;   // on screen: no marker
      const dx = x - cx, dy = y - cy;
      const t = Math.min((R - cx) / Math.max(1e-6, Math.abs(dx)), (B - cy) / Math.max(1e-6, Math.abs(dy)));
      let px = cx + dx * t, py = cy + dy * t;
      // two friends the same way: slide along the edge so both markers show
      const alongX = Math.abs(py - T) < 1 || Math.abs(py - B) < 1;
      for (let n = 0; n < 8 && placed.some(p => Math.hypot(p.x - px, p.y - py) < s * 3.4); n++) {
        if (alongX) px = Math.max(L, Math.min(R, px + (px > cx ? -1 : 1) * s * 3.4)); else py = Math.max(T, Math.min(B, py + (py > cy ? -1 : 1) * s * 3.4));
      }
      placed.push({ x: px, y: py });
      const ang = Math.atan2(y - py, x - px);
      const m = this.member(hd0.id), color = m ? hd.HERO_COLORS[m.color] : '#ffffff', ghost = !!(hd0.flags & HF.ghost);
      const pulse = 1 + Math.sin(performance.now() / 260) * 0.06;
      ctx.save();
      ctx.translate(px, py);
      ctx.globalAlpha = ghost ? 0.6 : 0.95;
      // the pointer
      ctx.save(); ctx.rotate(ang); ctx.scale(pulse, pulse);
      ctx.beginPath(); ctx.moveTo(s * 1.55, 0); ctx.lineTo(s * 0.7, -s * 0.6); ctx.lineTo(s * 0.7, s * 0.6); ctx.closePath();
      ctx.fillStyle = color; ctx.strokeStyle = '#1a1226'; ctx.lineWidth = Math.max(2, s * 0.14); ctx.stroke(); ctx.fill();
      ctx.restore();
      // the bubble with their first letter (or a ghost)
      ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2);
      ctx.fillStyle = '#1a1226'; ctx.fill();
      ctx.lineWidth = Math.max(2, s * 0.18); ctx.strokeStyle = color; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `bold ${Math.round(s * 1.05)}px system-ui, sans-serif`;
      ctx.fillText(ghost ? '👻' : (m?.name || '?').slice(0, 1).toUpperCase(), 0, s * 0.05);
      // name and distance, on the side away from the edge
      const ly = py < H / 2 ? s * 1.9 : -s * 1.7;
      ctx.font = `bold ${Math.round(s * 0.62)}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(3, s * 0.2); ctx.strokeStyle = 'rgba(15,10,25,.85)';
      const label = m?.name || '';
      ctx.strokeText(label, 0, ly); ctx.fillText(label, 0, ly);
      ctx.restore();
    }
  }

  // ---- exploring: fog of war over places nobody has seen yet (kids only), and the mini-map

  private get fogOn() { return !!this.room.card.layout && !!this.opts.myHeroId; }
  private explored?: Uint8Array;
  private fog?: HTMLCanvasElement;
  private lastTile = new Map<string, number>();
  private static FOG = 0.25;               // the fog is drawn at quarter size: it's soft anyway, and big maps stay light
  private makeFog() {
    const fl = this.floorCache!; const k = RoomView.FOG;
    if (!this.explored) this.explored = new Uint8Array(this.room.w * this.room.h);
    if (!this.fogOn) return;
    this.fog = document.createElement('canvas');
    this.fog.width = Math.ceil(fl.cv.width * k); this.fog.height = Math.ceil(fl.cv.height * k);
    const g = this.fog.getContext('2d')!;
    g.fillStyle = '#07050c'; g.fillRect(0, 0, this.fog.width, this.fog.height);
    // redraw what was already explored (after a resize)
    const { w, h } = this.room;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.explored[y * w + x]) this.clearFog(x + 0.5, y + 0.5, 1.2);
    this.lastTile.clear();
  }
  private clearFog(wx: number, wy: number, rad: number) {
    if (!this.fog || !this.floorCache) return;
    const k = RoomView.FOG, Tw = this.T, fl = this.floorCache;
    const cx = (fl.x0 + (wx - wy) * Tw / 2) * k, cy = (fl.y0 + (wx + wy) * Tw / 4) * k;
    const rx = rad * Tw * 0.72 * k, ry = rx * 0.5 + this.WH * 0.5 * k;
    const g = this.fog.getContext('2d')!;
    g.save(); g.globalCompositeOperation = 'destination-out';
    g.translate(cx, cy - this.WH * 0.3 * k); g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, rx * 0.55, 0, 0, rx);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  private explore(heroes: HeroDraw[], _fl: unknown) {
    const { w, h } = this.room, R = tune.sight;
    if (!this.explored) this.explored = new Uint8Array(w * h);
    let changed = false;
    for (const hd0 of heroes) {
      const p = hd0.id === this.opts.myHeroId && this.me ? this.me : hd0;
      const key = Math.floor(p.y) * w + Math.floor(p.x);
      if (this.lastTile.get(hd0.id) === key) continue;
      this.lastTile.set(hd0.id, key);
      for (let y = Math.max(0, Math.floor(p.y - R)); y <= Math.min(h - 1, Math.ceil(p.y + R)); y++)
        for (let x = Math.max(0, Math.floor(p.x - R)); x <= Math.min(w - 1, Math.ceil(p.x + R)); x++)
          if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) <= R && !this.explored[y * w + x]) { this.explored[y * w + x] = 1; changed = true; }
      this.clearFog(p.x, p.y, R + 0.5);
    }
    if (changed) this.miniDirty = true;
    this.minimap(heroes);
  }

  private mini?: HTMLCanvasElement;
  private miniBase?: HTMLCanvasElement;
  private miniDirty = true;
  private miniAt = 0;
  private minimap(heroes: HeroDraw[]) {
    if (!this.room.card.layout) return;
    const now = performance.now();
    if (now - this.miniAt < 150) return;
    this.miniAt = now;
    const { w, h, tiles } = this.room;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (tune.miniSize <= 0) { if (this.mini) this.mini.hidden = true; return; }
    if (this.mini) this.mini.hidden = false;
    const cssW = Math.min(300, Math.max(180, this.el.clientWidth * 0.16)) * tune.miniSize;
    const mt = (cssW * dpr) / ((w + h) / 2);                // one tile's diamond width on the mini-map
    const W = Math.ceil((w + h) * mt / 2), H = Math.ceil((w + h) * mt / 4) + 2;
    if (!this.mini) {
      this.mini = document.createElement('canvas'); this.mini.className = 'minimap';
      this.el.append(this.mini);
    }
    if (this.mini.width !== W || this.mini.height !== H) { this.mini.width = W; this.mini.height = H; this.miniDirty = true; }
    this.mini.style.width = W / dpr + 'px'; this.mini.style.height = H / dpr + 'px';
    const X = (x: number, y: number) => (x - y) * mt / 2 + h * mt / 2, Y = (x: number, y: number) => (x + y) * mt / 4 + 1;
    const all = !this.fogOn;
    if (this.miniDirty || !this.miniBase) {
      this.miniDirty = false;
      this.miniBase = this.miniBase && this.miniBase.width === W && this.miniBase.height === H ? this.miniBase : document.createElement('canvas');
      this.miniBase.width = W; this.miniBase.height = H;
      const g = this.miniBase.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      const seen = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && (all || this.explored![y * w + x]);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const t = tiles[y * w + x];
        let col = '';
        if (t === T.Wall || t === T.Door) {
          if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen(x + dx, y + dy) && tiles[(y + dy) * w + x + dx] !== T.Wall)) continue;
          col = 'rgba(120,110,150,0.9)';
        } else {
          if (!seen(x, y)) continue;
          col = t === T.Pit ? (this.room.card.theme === 'sky' ? '#bfe3fb' : '#050308') : t === T.Water ? '#3a8ad0' : t === T.Rock ? '#8a84a0' : t === T.Bridge ? '#b98448' : this.explored![y * w + x] ? 'rgba(220,212,240,0.85)' : 'rgba(170,160,200,0.45)';
        }
        g.fillStyle = col;
        const cx = X(x + 0.5, y + 0.5), cy = Y(x + 0.5, y + 0.5);
        g.beginPath(); g.moveTo(cx, cy - mt / 4 - 0.3); g.lineTo(cx + mt / 2 + 0.3, cy); g.lineTo(cx, cy + mt / 4 + 0.3); g.lineTo(cx - mt / 2 - 0.3, cy); g.fill();
      }
    }
    const g = this.mini.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.drawImage(this.miniBase, 0, 0);
    const ex = this.room.exit;
    if (ex && (all || this.explored![ex.y * w + ex.x])) {
      g.fillStyle = '#ffd34d'; g.beginPath(); g.arc(X(ex.x + 0.5, ex.y + 0.5), Y(ex.x + 0.5, ex.y + 0.5), Math.max(3, mt * 0.6), 0, Math.PI * 2); g.fill();
    }
    if (!this.opts.myHeroId && !this.opts.watcher) {   // the GM sees where the monsters are
      const s = this.snaps[this.snaps.length - 1]?.s;
      for (const m of s?.m || []) { g.fillStyle = '#ff6b6b'; g.beginPath(); g.arc(X(m[2] / 100, m[3] / 100), Y(m[2] / 100, m[3] / 100), Math.max(1.5, mt * 0.35), 0, Math.PI * 2); g.fill(); }
    }
    const party = this.opts.party();
    for (const hd0 of heroes) {
      const p = hd0.id === this.opts.myHeroId && this.me ? this.me : hd0;
      const m = party.find(q => q.id === hd0.id);
      const mine = hd0.id === this.opts.myHeroId;
      g.fillStyle = m ? hd.HERO_COLORS[m.color] : '#fff';
      g.strokeStyle = '#ffffff'; g.lineWidth = mine ? 2 * dpr : dpr;
      g.beginPath(); g.arc(X(p.x, p.y), Y(p.x, p.y), Math.max(2.5, mt * (mine ? 0.9 : 0.65)), 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  /** Which way someone faces on screen: whichever way they last moved across it. */
  private screenFace(id: string, sx: number, worldFace: number) {
    const f = this.faceX.get(id);
    if (!f) { this.faceX.set(id, { sx, face: worldFace < 0 ? -1 : 1 }); return worldFace < 0 ? -1 : 1; }
    const d = sx - f.sx;
    if (Math.abs(d) > this.T * 0.01) { f.face = d < 0 ? -1 : 1; f.sx = sx; }
    return f.face;
  }

  private mouseHole(cx: number, cy: number, peek: boolean) {
    const c = this.ctx, Tw = this.T;
    c.fillStyle = '#120c18'; c.beginPath(); c.ellipse(cx, cy, Tw * 0.12, Tw * 0.05, 0, 0, Math.PI * 2); c.fill();
    if (peek) {
      c.fillStyle = '#9b95a8'; c.beginPath(); c.ellipse(cx, cy - Tw * 0.03, Tw * 0.07, Tw * 0.05, 0, Math.PI, 0); c.fill();
      for (const s of [-1, 1]) { c.fillStyle = '#fff'; c.beginPath(); c.arc(cx + s * Tw * 0.025, cy - Tw * 0.05, Tw * 0.014, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#ff8fb1'; c.beginPath(); c.arc(cx, cy - Tw * 0.025, Tw * 0.01, 0, Math.PI * 2); c.fill();
    }
  }

  private hero(h: HeroDraw, member: PartyMember, pos: { x: number; y: number }, mine: boolean, now: number) {
    const ctx = this.ctx, U = this.U, Tw = this.T;
    const ghost = !!(h.flags & HF.ghost);
    const moving = mine && this.me ? this.me.moving : !!(h.flags & HF.moving);
    let fx = this.sx(pos.x, pos.y), fy = this.sy(pos.x, pos.y);
    const E = this.E(pos.x, pos.y);
    const face = this.screenFace(h.id, fx, mine && this.me ? this.me.face : h.face);
    // An attack: the hero lunges into it (and a tail spin spins the whole dragon round).
    const lg = this.lunges.get(h.id);
    let spin = 0;
    if (lg) {
      const t = (now - lg.at) / 1000;
      if (t > 0.6) this.lunges.delete(h.id);
      else if (lg.spin) spin = Math.min(1, t / 0.55) * Math.PI * 4;
      else if (t < 0.18) { const k = Math.sin(t / 0.18 * Math.PI) * this.T * 0.16, d = this.dirE(lg.ax, lg.ay); fx += d.x * k; fy += d.y * k * 0.5; }
    }
    let hop = moving ? Math.abs(Math.sin(now / 90)) * 0.08 : 0, squash = moving ? 1 + Math.sin(now / 45) * 0.03 : 1 + Math.sin(now / 400) * 0.012, tilt = 0;
    const emoting = h.emoteT > 0;
    if (emoting && h.emote === 3) hop = Math.abs(Math.sin(now / 110)) * 0.5;
    if (emoting && h.emote === 2) { tilt = Math.sin(now / 120) * 0.25; hop = Math.abs(Math.sin(now / 120)) * 0.12; }
    if (emoting && h.emote === 1) { hop = 0.2 + Math.sin(now / 60) * 0.04; squash = 1.06; }
    if (ghost) hop = 0.3 + Math.sin(now / 300) * 0.1;
    if (spin) tilt = spin;
    const fl = this.flourish.get(h.id);
    let size = 1, grow = 1;
    if (member.kind === 'mermaid' && moving) { hop = Math.abs(Math.sin(now / 140)) * 0.3; squash = 1 + Math.sin(now / 70) * 0.12; }
    if (h.flags & HF.berserk) size = 1.5;
    else if (h.flags & HF.scrawny) size = 0.7;
    if (fl) {
      const t = (now - fl.at) / 1000;
      if (t > 3) this.flourish.delete(h.id);
      else {
        if (t < 0.6) tilt = t / 0.6 * Math.PI * 2;
        hop = Math.max(hop, Math.sin(Math.min(1, t / 0.8) * Math.PI) * 0.5);
        if ((fl.cls === 'warrior' || fl.cls === 'barbarian') && t < 1.4) grow = 1 + 0.8 * Math.sin(Math.min(1, t / 1.4) * Math.PI);
      }
    }
    const dragon = !!(h.flags & HF.dragon) && !ghost;
    const riding = !!(h.flags & HF.fly) && !ghost && !dragon;
    // Dragonkin have wings: over a pit, river or sky they spread them and fly (and they're always ready to).
    const winged = member.kind === 'dragonkin' && !dragon && !ghost;
    const tile = this.room.tiles[Math.floor(pos.y) * this.room.w + Math.floor(pos.x)];
    const overGap = winged && (tile === T.Pit || tile === T.Water);
    if (overGap && !riding) hop = 0.45 + Math.sin(now / 140 + h.id.charCodeAt(0)) * 0.08;
    if (dragon) hop = 0.35 + Math.sin(now / 160 + h.id.charCodeAt(0)) * 0.08;      // a baby dragon hovers, flapping
    if (riding) hop = 0.42 + Math.sin(now / 260 + h.id.charCodeAt(0)) * 0.06;      // floating on a broom or carpet
    const S = Math.round(U * size * tune.heroSize), lift = hop * U;
    if (!ghost) this.shadow(fx, fy, Tw * 0.2 * size * tune.heroSize * (1 - hop * 0.4), tune.shadow);
    if (h.flags & HF.shield) {
      const g = ctx.createRadialGradient(fx, fy - S * 0.5, S * 0.2, fx, fy - S * 0.5, S * 0.75);
      g.addColorStop(0, 'rgba(159,231,255,0.05)'); g.addColorStop(0.8, 'rgba(159,231,255,0.25)'); g.addColorStop(1, 'rgba(200,245,255,0.8)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(fx, fy - S * 0.5, S * 0.65, S * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    }
    const blink = h.flags & HF.inv && !ghost && Math.floor(now / 80) % 2 === 0;
    const sneaky = member.prog.gear.trinket === 'invis-ring';
    if (h.flags & HF.ash) {                    // zapped: a skeleton flash, then a little pile of ash with blinking eyes
      const zap = this.zapAt.get(h.id) ?? now, t = (now - zap) / 1000;
      if (t < 0.5) { if (Math.floor(now / 70) % 2) this.drawC(hd.monster('skeleton', false, S, 0), fx, fy, { tint: 'white' }); }
      else blit(ctx, hd.ashPile(S), fx, fy);
      this.label(member.name, fx, fy - S * 0.45, mine ? '#ffe066' : '#ffffff');
      return;
    }
    const idle = this.idleAntic(h.id, member, E, moving, now);
    const vanished = !!(h.flags & HF.vanish) || idle === 'gone';
    const alpha = vanished ? (mine ? 0.35 : 0.12) : ghost ? 0.5 : blink ? 0.55 : sneaky ? 0.7 : 1;
    const slimed = !!(h.flags & HF.slow), iced = !!(h.flags & HF.frozen), berserk = !!(h.flags & HF.berserk);
    const look = { cls: member.cls, color: member.color, kind: member.kind || 'human', gear: member.prog.gear };
    const cheer = emoting && h.emote === 1;
    const walk = moving && !iced ? Math.floor(now / 130) : 0;
    const mount = member.prog.gear.trinket === 'magic-carpet' ? 'carpet' : 'broom';
    if (riding) this.drawC(hd.mount(mount, S, Math.floor(now / 120) % 4), fx, fy - lift + S * 0.02, { flip: face < 0, alpha });
    if (winged) {
      const flying = overGap || riding, flapping = flying || (moving && Math.floor(now / 2000) % 3 === 0);
      this.drawC(hd.dragonWings(member.color, S, flapping ? Math.floor(now / (flying ? 90 : 140)) % 4 : 0, flapping), fx, fy - lift, { flip: face < 0, alpha, scale: grow });
    }
    const sprite = dragon ? hd.babyDragon(member.color, S, Math.floor(now / 90) % 4) : hd.hero(look, S, riding ? 0 : walk, cheer ? 'cheer' : '');
    this.drawC(sprite, fx, fy - lift, {
      flip: face < 0, squash: iced ? 1 : squash, tilt: iced ? 0 : tilt, scale: grow, alpha,
      tint: ghost ? 'ghost' : iced ? 'ice' : slimed ? 'slime' : berserk ? 'red' : '',
    });
    if (berserk && Math.random() < 0.3) this.add({ kind: 'spark', x: E.x + (Math.random() - 0.5) * 0.6, y: E.y - 1.2 * size, vx: (Math.random() - 0.5), vy: -1.5, t: 0, life: 0.6, color: '#ffffff', size: 1.6, grav: -1 });
    if (iced) blit(ctx, hd.iceBlock(S), fx, fy);
    if (slimed && Math.floor(now / 300) % 3 === 0) this.add({ kind: 'spark', x: E.x + (Math.random() - 0.5) * 0.5, y: E.y - 0.2, vx: 0, vy: 1, t: 0, life: 0.5, color: '#6fdc6a', size: 1, grav: 2 });
    const top = fy - lift - S * 1.02 * grow;
    const uh = this.uhoh.get(h.id);
    if (uh && now - uh < 900) this.bubble('😬 uh-oh', fx, top - U * 0.3);
    const lv = levelForXp(member.prog.xp);
    if (tune.names) this.label(ghost ? `👻 ${member.name}` : `${member.name}${lv > 1 ? ' ★' + lv : ''}`, fx, top, mine ? '#ffe066' : '#ffffff');
    if (member.prog.pet === 'hawk' && !ghost) this.hawk(h.id, E, now, fl);
    if (!ghost) this.pips(fx, fy + Tw * 0.13, h.hp, h.maxHp);
    if (ghost && h.revive > 0) {
      ctx.strokeStyle = '#a8ffb0'; ctx.lineWidth = Math.max(3, Tw * 0.04);
      ctx.beginPath(); ctx.ellipse(fx, fy, Tw * 0.4, Tw * 0.2, 0, -Math.PI / 2, -Math.PI / 2 + (h.revive / 1.5) * Math.PI * 2); ctx.stroke();
    }
    if (emoting) {
      const words = EMOTE_WORDS[h.emote] || EMOTE_WORDS[0];
      this.bubble(words[h.id.charCodeAt(0) % words.length], fx, top - U * 0.3);
    }
  }

  // Idle antics: stand still for a while and your hero does something silly. (pos is in E space)
  private still = new Map<string, number>();
  private anticAt = new Map<string, number>();
  private idleAntic(id: string, m: PartyMember, pos: { x: number; y: number }, moving: boolean, now: number): string {
    if (moving) { this.still.set(id, now); return ''; }
    const since = now - (this.still.get(id) ?? now);
    if (!this.still.has(id)) this.still.set(id, now);
    if (since < 4000) return '';
    const last = this.anticAt.get(id) ?? 0;
    if (m.kind === 'halfling' && (now - last) % 9000 > 6000 && (now - last) % 9000 < 7500) return 'gone';   // put the ring on... and vanish
    if (now - last < 8000) return '';
    this.anticAt.set(id, now);
    const say = (text: string, color = '#ffffff') => this.add({ kind: 'text', x: pos.x, y: pos.y - 1.5, vy: -0.3, t: 0, life: 2, text, color, size: 1.1 });
    const by: Record<string, () => void> = {
      wizard: () => say('🐇 *pulls a rabbit out of hat*'),
      warrior: () => say('✨ *polishes sword* ...handsome!'),
      ranger: () => say('🦅 Hey! That was my sandwich!'),
      healer: () => say('🌸 *picks a flower*', '#ffc0e0'),
      paladin: () => say('😁 *ding!* (teeth sparkle)', '#fff2b0'),
      barbarian: () => say('💪 *flexes* HNNNG!', '#ffb08a'),
      thief: () => say('🪙 *juggles coins*', '#ffe066'),
    };
    if (m.kind === 'halfling') say('💍 *fiddles with a ring*');
    else if (m.kind === 'dragonkin' && Math.random() < 0.5) { say('*sneezes a smoke ring*', '#cfcfcf'); for (let i = 0; i < 8; i++) this.add({ kind: 'spark', x: pos.x, y: pos.y - 0.8, vx: Math.cos(i) * 1.2, vy: Math.sin(i) * 1.2 - 0.5, t: 0, life: 0.8, color: '#9a9aa8', size: 1.3, grav: -0.5 }); }
    else if (m.kind === 'mermaid' && Math.random() < 0.5) say('💁 *flips hair*');
    else (by[m.cls] || (() => say('*yawns*')))();
    return '';
  }

  private hawk(id: string, pos: { x: number; y: number }, now: number, fl?: { at: number; cls: string }) {
    let x: number, y: number, flap = Math.floor(now / 120) % 2 === 0;
    const dive = this.hawkDive.get(id);
    const loops = fl && fl.cls === 'ranger' && now - fl.at < 2800;
    const cycle = (now / 1000 + id.charCodeAt(0)) % 10;
    if (dive && now - dive.at < 500) {
      const k = (now - dive.at) / 500, f = k < 0.5 ? k * 2 : (1 - k) * 2;
      x = pos.x + (dive.x - pos.x) * f; y = pos.y - 1.5 + (dive.y - 0.4 - (pos.y - 1.5)) * f;
    } else if (loops) { const a = now / 160; x = pos.x + Math.cos(a) * 1.7; y = pos.y - 1.6 + Math.sin(a) * 0.8; }
    else if (cycle > 7) { x = pos.x + 0.22; y = pos.y - 0.78; flap = false; }        // landed on the shoulder
    else { const a = now / 650; x = pos.x + Math.cos(a) * 0.95; y = pos.y - 1.6 + Math.sin(a * 2) * 0.12; }
    blit(this.ctx, hd.hawk(this.U * 0.55, flap), this.ex(x), this.ey(y));
  }

  /** A rank's gear on a monster's head: a steel helmet (tougher), glowing horns and eyes (champion). */
  private rankGear(rank: number, x: number, y: number, S: number, face: number, now: number, i: number) {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, y); ctx.scale(face, 1);
    ctx.lineJoin = 'round';
    if (rank === 1) {
      ctx.fillStyle = '#9fb3c8'; ctx.strokeStyle = '#2c3a4a'; ctx.lineWidth = Math.max(1.5, S * 0.025);
      ctx.beginPath(); ctx.moveTo(-S * 0.17, S * 0.02); ctx.quadraticCurveTo(-S * 0.17, -S * 0.17, 0, -S * 0.19); ctx.quadraticCurveTo(S * 0.17, -S * 0.17, S * 0.17, S * 0.02); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d8e4f0'; ctx.fillRect(-S * 0.17, -S * 0.01, S * 0.34, S * 0.04); ctx.strokeRect(-S * 0.17, -S * 0.01, S * 0.34, S * 0.04);
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.ellipse(-S * 0.06, -S * 0.12, S * 0.04, S * 0.025, -0.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(255,80,180,0.9)'; ctx.shadowBlur = S * 0.15;
      ctx.fillStyle = '#2a1020'; ctx.strokeStyle = '#ff9ad8'; ctx.lineWidth = Math.max(1.5, S * 0.02);
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(side * S * 0.08, -S * 0.08); ctx.quadraticCurveTo(side * S * 0.24, -S * 0.12, side * S * 0.2, -S * 0.32); ctx.quadraticCurveTo(side * S * 0.15, -S * 0.16, side * S * 0.02, -S * 0.1); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(255,120,200,${0.6 + Math.sin(now / 200 + i) * 0.3})`;
      ctx.beginPath(); ctx.arc(0, -S * 0.36, S * 0.03, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** What a shooting monster carries: a bow (skeletons), a sling (goblins), a spear (kobolds); slimes just puff up.
   *  When it's about to shoot, the bow is drawn back and glows. */
  private weapon(kind: string, x: number, y: number, S: number, face: number, aiming: boolean, now: number) {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, y); ctx.scale(face, 1);
    ctx.lineCap = 'round';
    if (aiming) { ctx.shadowColor = 'rgba(255,60,60,0.9)'; ctx.shadowBlur = S * 0.25; }
    if (kind === 'skeleton') {
      ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = Math.max(2, S * 0.045);
      ctx.beginPath(); ctx.arc(0, 0, S * 0.24, -1.2, 1.2); ctx.stroke();
      const pull = aiming ? -S * 0.12 : 0;
      ctx.strokeStyle = '#eee'; ctx.lineWidth = Math.max(1, S * 0.015);
      ctx.beginPath(); ctx.moveTo(Math.cos(-1.2) * S * 0.24, Math.sin(-1.2) * S * 0.24); ctx.lineTo(pull, 0); ctx.lineTo(Math.cos(1.2) * S * 0.24, Math.sin(1.2) * S * 0.24); ctx.stroke();
    } else if (kind === 'goblin') {
      const a = aiming ? now / 60 : 0.6;
      ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = Math.max(1.5, S * 0.025);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * S * 0.22, Math.sin(a) * S * 0.22 - S * 0.05); ctx.stroke();
      ctx.fillStyle = '#8b8177'; ctx.beginPath(); ctx.arc(Math.cos(a) * S * 0.22, Math.sin(a) * S * 0.22 - S * 0.05, S * 0.05, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'kobold') {
      const back = aiming ? -S * 0.12 : 0;
      ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = Math.max(2, S * 0.04);
      ctx.beginPath(); ctx.moveTo(back - S * 0.3, S * 0.08); ctx.lineTo(back + S * 0.3, -S * 0.12); ctx.stroke();
      ctx.fillStyle = '#cfd6e0'; ctx.beginPath(); ctx.moveTo(back + S * 0.4, -S * 0.15); ctx.lineTo(back + S * 0.28, -S * 0.18); ctx.lineTo(back + S * 0.3, -S * 0.08); ctx.fill();
    } else if (kind === 'slime' && aiming) {
      ctx.fillStyle = 'rgba(90,220,90,0.8)'; ctx.beginPath(); ctx.arc(S * 0.05, S * 0.1, S * (0.06 + Math.sin(now / 50) * 0.02), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  private projectile(p: { kind: string; x: number; y: number; dx: number; dy: number }, now: number) {
    const ctx = this.ctx, U = this.U, gx = this.sx(p.x, p.y), gy = this.sy(p.x, p.y), x = gx, y = gy - U * 0.45;
    const a = Math.atan2((p.dx + p.dy) / 2, p.dx - p.dy);
    const E = this.E(p.x, p.y);
    this.shadow(gx, gy, U * 0.1, 0.25);
    if (p.kind === 'bone' || p.kind === 'spear') {                 // a monster's arrow or spear: dark, with a red glow so you see it coming
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.shadowColor = 'rgba(255,60,60,0.9)'; ctx.shadowBlur = U * 0.25;
      const L = p.kind === 'spear' ? 0.45 : 0.32;
      ctx.strokeStyle = p.kind === 'spear' ? '#8a5a2b' : '#efe6d4'; ctx.lineWidth = U * 0.05; ctx.beginPath(); ctx.moveTo(-U * L, 0); ctx.lineTo(U * 0.22, 0); ctx.stroke();
      ctx.fillStyle = '#cfd6e0'; ctx.beginPath(); ctx.moveTo(U * 0.34, 0); ctx.lineTo(U * 0.18, -U * 0.08); ctx.lineTo(U * 0.18, U * 0.08); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.kind === 'rock' || p.kind === 'goo' || p.kind === 'orb') {
      const r = U * (p.kind === 'orb' ? 0.17 : p.kind === 'goo' ? 0.14 : 0.11);
      const col = p.kind === 'orb' ? ['#ff4d6d', '#ffd0dc', 'rgba(255,60,100,0.85)'] : p.kind === 'goo' ? ['#5fd35a', '#d6ffd0', 'rgba(90,220,90,0.7)'] : ['#8b8177', '#cfc6bb', 'rgba(255,80,60,0.55)'];
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3); g.addColorStop(0, col[2]); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = col[0]; ctx.strokeStyle = 'rgba(30,20,20,0.8)'; ctx.lineWidth = Math.max(1, U * 0.02);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col[1]; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();
      if (p.kind === 'orb' && Math.random() < 0.5) this.add({ kind: 'spark', x: E.x, y: E.y - 0.45, vx: 0, vy: 0, t: 0, life: 0.3, color: '#ff6b8a', size: 1.1, grav: 0 });
      return;
    }
    if (p.kind === 'arrow') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.strokeStyle = '#6b4223'; ctx.lineWidth = U * 0.035; ctx.beginPath(); ctx.moveTo(-U * 0.28, 0); ctx.lineTo(U * 0.2, 0); ctx.stroke();
      ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.moveTo(U * 0.3, 0); ctx.lineTo(U * 0.18, -U * 0.06); ctx.lineTo(U * 0.18, U * 0.06); ctx.fill();
      ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.moveTo(-U * 0.2, 0); ctx.lineTo(-U * 0.3, -U * 0.07); ctx.lineTo(-U * 0.34, 0); ctx.lineTo(-U * 0.3, U * 0.07); ctx.fill();
      ctx.restore();
    } else {
      const fire = p.kind !== 'missile';
      const r = U * (fire ? 0.16 + Math.sin(now / 50) * 0.015 : 0.1);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, fire ? 'rgba(255,200,80,0.9)' : 'rgba(215,184,255,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = fire ? '#ff7a2f' : '#b48cff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = fire ? '#fff0a0' : '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      if (fire) this.add({ kind: 'spark', x: E.x, y: E.y - 0.45, vx: (Math.random() - 0.5), vy: -1, t: 0, life: 0.35, color: Math.random() < 0.5 ? '#ffd34d' : '#ff7a2f', size: 1.3, grav: -1 });
      else if (Math.random() < 0.6) this.add({ kind: 'spark', x: E.x, y: E.y - 0.45, vx: 0, vy: 0, t: 0, life: 0.3, color: '#b48cff', size: 1, grav: 0 });
    }
  }

  /** Warm glows from fires and torches, and magic, added on top. */
  private lights(now: number, projectiles: { kind: string; x: number; y: number }[]) {
    const ctx = this.ctx, Tw = this.T;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, r: number, col: string, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col.replace('A', String(a))); g.addColorStop(1, col.replace('A', '0'));
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    };
    this.room.props.forEach((p, i) => {
      if ((p.kind !== 'campfire' && p.kind !== 'torch') || this.room.gone?.has(i)) return;
      const f = 1 + Math.sin(now / 90 + i) * 0.04 + Math.sin(now / 37 + i * 3) * 0.03;
      glow(this.sx(p.x, p.y), this.sy(p.x, p.y) - Tw * 0.2, Tw * (p.kind === 'campfire' ? 2.4 : 1.5) * f, 'rgba(255,150,60,A)', tune.torches);
    });
    for (const p of projectiles) if (p.kind !== 'arrow') glow(this.sx(p.x, p.y), this.sy(p.x, p.y), Tw * 0.9, p.kind === 'fireball' ? 'rgba(255,140,50,A)' : 'rgba(180,140,255,A)', 0.2);
    ctx.restore();
  }

  private night(W: number, H: number, now: number, heroes: HeroDraw[], projectiles: { kind: string; x: number; y: number }[]) {
    const dark = this.darkness(W, H), Tw = this.T;
    const g = dark.getContext('2d')!;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, W, H); g.fillStyle = `rgba(8,6,28,${tune.night})`; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'destination-out';
    const light = (x: number, y: number, r: number) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * 0.75, 0, 0, Math.PI * 2); g.fill();
    };
    this.room.props.forEach((p, i) => { if ((p.kind === 'campfire' || p.kind === 'torch') && !this.room.gone?.has(i))
      light(this.sx(p.x, p.y), this.sy(p.x, p.y), Tw * (p.kind === 'campfire' ? 2.6 + Math.sin(now / 120) * 0.1 : 1.6)); });
    for (const h of heroes) { const d = this.drawn.get(h.id); if (d) light(this.ex(d.x), this.ey(d.y - 0.5), Tw * 1.1); }
    for (const p of projectiles) if (p.kind !== 'arrow') light(this.sx(p.x, p.y), this.sy(p.x, p.y), Tw * (p.kind === 'fireball' ? 1.6 : 0.8));
    for (const f of this.fx) if (f.kind === 'ring' || f.kind === 'coin') light(this.ex(f.x), this.ey(f.y), Tw * (f.kind === 'ring' ? 1.8 : 0.3));
    this.ctx.drawImage(dark, 0, 0);
  }

  private effects(dt: number) {
    const ctx = this.ctx, U = this.U, Tw = this.T;
    for (const e of this.fx) {
      e.t += dt;
      if (e.t < 0) continue;
      switch (e.kind) {
        case 'spark': {
          e.vy += e.grav * dt; e.x += e.vx * dt; e.y += e.vy * dt;
          const a = Math.max(0, 1 - e.t / e.life), r = Math.max(1.5, U * 0.035 * e.size * tune.sparks);
          ctx.globalAlpha = a; ctx.fillStyle = e.color;
          ctx.beginPath(); ctx.arc(this.ex(e.x), this.ey(e.y), r, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          break;
        }
        case 'text':
          e.y += e.vy * dt;
          ctx.globalAlpha = Math.max(0, Math.min(1, 1.6 * (1 - e.t / e.life)));
          this.label(e.text, this.ex(e.x), this.ey(e.y), e.color, e.size * (e.t < 0.12 ? 0.6 + e.t * 3.3 : 1));
          ctx.globalAlpha = 1;
          break;
        case 'coin': {
          const target = this.drawn.get(e.to);
          if (e.t < 0.45 || !target) { e.vy += 9 * dt; e.x += e.vx * 0.6 * dt; e.y += e.vy * dt; e.vx *= 0.97; }
          else {
            const tx = target.x, ty = target.y - 0.5, d = Math.hypot(tx - e.x, ty - e.y);
            const sp = Math.min(d, (6 + e.t * 10) * dt);
            e.x += (tx - e.x) / (d || 1) * sp; e.y += (ty - e.y) / (d || 1) * sp;
            if (d < 0.15) { e.done = true; if (e.to === this.opts.myHeroId) sfx('coin', 0.5, 0.95 + Math.random() * 0.15); }
          }
          if (!target && e.t > 1.2) e.done = true;
          const spin = Math.abs(Math.sin(e.t * 12)), r = U * 0.075, x = this.ex(e.x), y = this.ey(e.y);
          ctx.fillStyle = '#b07a1a'; ctx.beginPath(); ctx.ellipse(x, y, r * Math.max(0.2, spin), r, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#f6d34a'; ctx.beginPath(); ctx.ellipse(x, y, r * Math.max(0.14, spin) * 0.72, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
          if (spin > 0.8) { ctx.fillStyle = '#fffbe0'; ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.18, 0, Math.PI * 2); ctx.fill(); }
          break;
        }
        case 'ring': {
          ctx.globalAlpha = Math.max(0, 1 - e.t / e.life);
          ctx.strokeStyle = e.color; ctx.lineWidth = Math.max(2, Tw * 0.03);
          const rx = e.r * Tw * 0.45 * Math.min(1, e.t / e.life + 0.2);
          ctx.beginPath(); ctx.ellipse(this.ex(e.x), this.ey(e.y), rx, rx * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'arc': {
          if (e.t < 0) break;                                    // waiting to start
          const d = this.dirE(e.ax, e.ay), a = Math.atan2(d.y * 2, d.x), k = e.t / e.life;
          const sweep = Math.min(1, k / 0.45), fade = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
          const r = e.r * Tw * 0.5 * (0.85 + k * 0.2);
          const a0 = a - e.spread / 2, a1 = a0 + e.spread * sweep;
          ctx.save(); ctx.translate(this.ex(e.x), this.ey(e.y)); ctx.scale(1, 0.5);
          ctx.lineCap = 'round';
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.45 * fade; ctx.strokeStyle = e.color; ctx.lineWidth = Math.max(8, Tw * 0.2);
          ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 0.95 * fade; ctx.lineWidth = Math.max(5, Tw * 0.1);
          ctx.beginPath(); ctx.arc(0, 0, r, a0, a1); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, Tw * 0.04);
          ctx.beginPath(); ctx.arc(0, 0, r, a0 + e.spread * sweep * 0.35, a1); ctx.stroke();
          ctx.restore();
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
    this.fx = this.fx.filter(e => (e.kind === 'coin' ? !e.done : e.t < e.life));
  }

  // ------------------------------------------------------------ little drawing helpers

  private darkCanvas?: HTMLCanvasElement;
  private darkness(W: number, H: number) {
    if (!this.darkCanvas || this.darkCanvas.width !== W || this.darkCanvas.height !== H) {
      this.darkCanvas = document.createElement('canvas'); this.darkCanvas.width = W; this.darkCanvas.height = H;
    }
    return this.darkCanvas;
  }
  private vig?: HTMLCanvasElement;
  private vigAt = -1;
  private vignette(W: number, H: number) {
    if (!this.vig || this.vig.width !== W || this.vig.height !== H || this.vigAt !== tune.vignette) {
      this.vigAt = tune.vignette;
      this.vig = document.createElement('canvas'); this.vig.width = W; this.vig.height = H;
      const g = this.vig.getContext('2d')!;
      const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${tune.vignette})`);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    return this.vig;
  }

  private tints = new Map<CanvasImageSource, Map<string, HTMLCanvasElement>>();
  private tinted(img: HTMLCanvasElement, how: string) {
    let m = this.tints.get(img);
    if (!m) { m = new Map(); this.tints.set(img, m); if (this.tints.size > 600) this.tints.clear(); }
    let c = m.get(how);
    if (!c) {
      c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      if (how === 'rank1' || how === 'rank2') {
        // A rank's colour: the monster's own shading, in steel blue (tougher) or a deep purple-red (champion).
        g.globalCompositeOperation = 'color';
        g.fillStyle = how === 'rank1' ? 'rgba(110,150,200,0.75)' : 'rgba(170,40,110,0.8)';
        g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(img, 0, 0);
        m.set(how, c);
        return c;
      }
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = how === 'white' ? 'rgba(255,255,255,0.85)' : how === 'ice' ? 'rgba(140,220,255,0.55)' : how === 'red' ? 'rgba(255,60,60,0.35)'
        : how === 'slime' ? 'rgba(90,220,90,0.45)' : 'rgba(200,230,255,0.6)';
      g.fillRect(0, 0, c.width, c.height);
      m.set(how, c);
    }
    return c;
  }

  /** Draw a cached sprite at its foot point, with optional flip, squash, tilt, grow and tint. */
  // ---- rivers: flowing water, foam along the banks, and bridges over the top
  private water?: { rev: number; tiles: { x: number; y: number; fx: number; fy: number; banks: number }[]; bridges: Set<number> };
  /** Which tiles are water, which way each flows (down the river's length), and which bridges cross water. */
  private waterInfo() {
    const room = this.room, rev = room.rev || 0;
    if (this.water && this.water.rev === rev) return this.water;
    const { w, h } = room, t = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? T.Wall : room.tiles[y * w + x]);
    const isW = (x: number, y: number) => t(x, y) === T.Water, wetish = (x: number, y: number) => isW(x, y) || t(x, y) === T.Bridge;
    const tiles: { x: number; y: number; fx: number; fy: number; banks: number }[] = [];
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isW(x, y)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const longY = maxY - minY >= maxX - minX;              // the river's overall direction
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!isW(x, y)) continue;
      const lr = wetish(x - 1, y) || wetish(x + 1, y), ud = wetish(x, y - 1) || wetish(x, y + 1);
      let fx = 0, fy = 0;
      if (ud && !lr) fy = 1; else if (lr && !ud) fx = 1; else if (longY) fy = 1; else fx = 1;
      // a bend: lean towards where the water goes next
      if (fy && isW(x + 1, y + 1) && !isW(x, y + 1)) fx = 0.6; if (fy && isW(x - 1, y + 1) && !isW(x, y + 1)) fx = -0.6;
      const banks = (wetish(x, y - 1) ? 0 : 1) | (wetish(x + 1, y) ? 0 : 2) | (wetish(x, y + 1) ? 0 : 4) | (wetish(x - 1, y) ? 0 : 8);
      tiles.push({ x, y, fx, fy, banks });
    }
    const bridges = new Set<number>();
    const seen = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {          // bridge pieces that touch water (or touch those)
      if (t(x, y) !== T.Bridge || seen[y * w + x]) continue;
      const comp: number[] = [], q = [y * w + x]; seen[y * w + x] = 1; let touches = false;
      while (q.length) {
        const i = q.pop()!, cx = i % w, cy = (i / w) | 0; comp.push(i);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy, tt = t(nx, ny);
          if (tt === T.Water) touches = true;
          if (tt === T.Bridge && !seen[ny * w + nx]) { seen[ny * w + nx] = 1; q.push(ny * w + nx); }
        }
      }
      if (touches) for (const i of comp) bridges.add(i);
    }
    this.water = { rev, tiles, bridges };
    return this.water;
  }

  private drawWater(ctx: CanvasRenderingContext2D, now: number, w0: number) {
    const info = this.waterInfo();
    if (!info.tiles.length && !info.bridges.size) return;
    const Tw = this.T, t = now / 1000, theme = this.room.card.theme;
    const deep = ({ cave: '#1f5a72', dungeon: '#23507a', desert: '#1f86a8', mountain: '#2a6fa8', forest: '#2a7a9a', sky: '#3a9ad8' } as Record<string, string>)[theme] || '#2a7a9a';
    const P = (x: number, y: number) => [this.sx(x, y), this.sy(x, y)] as const;
    const vis = (x: number, y: number) => !this.fogOn || !!this.explored?.[y * w0 + x];
    const dia = (x: number, y: number) => { const [ax, ay] = P(x, y), [bx, by] = P(x + 1, y), [cx, cy] = P(x + 1, y + 1), [dx, dy] = P(x, y + 1); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); ctx.closePath(); };
    const wetTiles = [...info.tiles, ...[...info.bridges].map(i => ({ x: i % this.room.w, y: (i / this.room.w) | 0, fx: 1, fy: 0, banks: 0 }))];
    ctx.save();
    for (const wt of wetTiles) {                                     // the water's body: deep colour, gently shimmering
      if (!vis(wt.x, wt.y)) continue;
      dia(wt.x, wt.y);
      ctx.fillStyle = deep; ctx.globalAlpha = 0.88; ctx.fill();
      ctx.globalAlpha = 0.08 + 0.06 * Math.sin(t * 1.6 + wt.x * 0.9 + wt.y * 0.6);
      ctx.fillStyle = '#bfe9ff'; ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.5, Tw * 0.018);
    for (const wt of info.tiles) {                                   // flowing streaks, moving downstream
      if (!vis(wt.x, wt.y)) continue;
      const L = Math.hypot(wt.fx, wt.fy) || 1, fx = wt.fx / L, fy = wt.fy / L;
      for (let k = 0; k < 2; k++) {
        const seed = (wt.x * 13 + wt.y * 7 + k * 5) % 10 / 10;
        const u = (t * 0.55 + seed) % 1;
        const ox = 0.25 + ((wt.x * 3 + k * 7) % 5) / 10, oy = 0.25 + ((wt.y * 5 + k * 3) % 5) / 10;
        // start position slides along the flow; the streak fades in and out
        const sx0 = wt.x + ox * (fx ? 0.3 : 1) + fx * (u * 0.7 - 0.1), sy0 = wt.y + oy * (fy ? 0.3 : 1) + fy * (u * 0.7 - 0.1);
        const [ax, ay] = P(sx0, sy0), [bx, by] = P(sx0 + fx * 0.28, sy0 + fy * 0.28);
        ctx.strokeStyle = `rgba(225,245,255,${0.55 * Math.sin(Math.PI * u)})`;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + bx) / 2 + Tw * 0.02, (ay + by) / 2 - Tw * 0.015, bx, by); ctx.stroke();
      }
      if ((wt.x * 31 + wt.y * 17 + Math.floor(t * 2)) % 23 === 0) { const [px, py] = P(wt.x + 0.5, wt.y + 0.5); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(px - 1.5, py - 1.5, 3, 3); }   // glints
      // foam where the water meets the bank
      if (wt.banks) {
        ctx.strokeStyle = `rgba(255,255,255,${0.45 + 0.2 * Math.sin(t * 3 + wt.x + wt.y)})`; ctx.lineWidth = Math.max(2, Tw * 0.03);
        const edge = (x1: number, y1: number, x2: number, y2: number) => { const [a, b] = P(x1, y1), [c, d] = P(x2, y2); ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
        const e = 0.06;
        if (wt.banks & 1) edge(wt.x, wt.y + e, wt.x + 1, wt.y + e);
        if (wt.banks & 2) edge(wt.x + 1 - e, wt.y, wt.x + 1 - e, wt.y + 1);
        if (wt.banks & 4) edge(wt.x, wt.y + 1 - e, wt.x + 1, wt.y + 1 - e);
        if (wt.banks & 8) edge(wt.x + e, wt.y, wt.x + e, wt.y + 1);
        ctx.lineWidth = Math.max(1.5, Tw * 0.018);
      }
    }
    ctx.restore();
    for (const i of info.bridges) {                                   // bridges float on top of it all
      const x = i % this.room.w, y = (i / this.room.w) | 0;
      if (vis(x, y)) blit(ctx, hd.bridge(Tw), this.sx(x, y), this.sy(x, y));
    }
  }

  /** The sky under the cloud islands: a soft gradient, and clouds drifting slowly past, far below (parallax). */
  private skyBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, now: number) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#9fd6f7'); g.addColorStop(0.6, '#c6e7fb'); g.addColorStop(1, '#eaf6ff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const t = now / 1000, Tw = this.T;
    for (let k = 0; k < 14; k++) {
      const sp = 6 + (k % 4) * 4, scale = 0.6 + (k % 5) * 0.25;
      const x = ((k * 397 + t * sp) % (W + Tw * 4)) - Tw * 2 + (this.ox * 0.25 % 200);
      const y = (k * 151) % H + (this.oy * 0.2 % 120);
      ctx.globalAlpha = 0.55 + (k % 3) * 0.12;
      ctx.fillStyle = '#ffffff';
      for (const [dx, dy, r] of [[0, 0, 0.5], [0.45, 0.1, 0.38], [-0.45, 0.12, 0.34], [0.15, -0.18, 0.36]]) {
        ctx.beginPath(); ctx.ellipse(x + dx * Tw * scale, y + dy * Tw * scale, r * Tw * scale, r * Tw * scale * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** A little wooden signpost (hand-made maps). */
  private signPost(x: number, y: number, Tw: number) {
    const ctx = this.ctx, s = Tw * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.35, s * 0.15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(x - s * 0.06, y - s * 1.1, s * 0.12, s * 1.1);
    ctx.fillStyle = '#b9864f'; ctx.strokeStyle = '#4a311c'; ctx.lineWidth = Math.max(2, s * 0.05);
    ctx.beginPath(); ctx.roundRect(x - s * 0.55, y - s * 1.35, s * 1.1, s * 0.6, s * 0.08); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(74,49,28,0.6)'; ctx.lineWidth = Math.max(1, s * 0.03);
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(x - s * 0.4, y - s * (1.22 - k * 0.15)); ctx.lineTo(x + s * (0.4 - k * 0.12), y - s * (1.22 - k * 0.15)); ctx.stroke(); }
    ctx.restore();
  }

  private drawC(c: { cv: HTMLCanvasElement; ax: number; ay: number }, x: number, y: number, o: { flip?: boolean; squash?: number; tilt?: number; scale?: number; tint?: string; alpha?: number } = {}) {
    const ctx = this.ctx, sq = o.squash ?? 1, sc = o.scale ?? 1;
    if ((o.alpha ?? 1) <= 0) return;
    const img = o.tint ? this.tinted(c.cv, o.tint) : c.cv;
    if (!o.flip && sq === 1 && !o.tilt && sc === 1 && (o.alpha ?? 1) === 1) { ctx.drawImage(img, Math.round(x - c.ax), Math.round(y - c.ay)); return; }
    ctx.save();
    ctx.globalAlpha *= o.alpha ?? 1;
    ctx.translate(x, y);
    if (o.tilt) ctx.rotate(o.tilt);
    ctx.scale((o.flip ? -1 : 1) * sc / sq, sc * sq);
    ctx.drawImage(img, -c.ax, -c.ay);
    ctx.restore();
  }
  private shadow(x: number, y: number, r: number, a = 0.3) {
    const c = this.ctx;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, r, r * 0.5, 0, 0, Math.PI * 2); c.fill();
  }
  private bar(x: number, y: number, w: number, f: number) {
    if (tune.barSize <= 0) return;
    w *= tune.barSize;
    const c = this.ctx, h = Math.max(3, this.T * 0.04 * tune.barSize);
    c.fillStyle = 'rgba(20,12,30,0.85)'; c.beginPath(); c.roundRect(x - w / 2 - 2, y - 2, w + 4, h + 4, h); c.fill();
    c.fillStyle = f > 0.5 ? '#6fdc6a' : f > 0.25 ? '#f6c94c' : '#ff6b6b'; c.beginPath(); c.roundRect(x - w / 2, y, w * Math.max(0, f), h, h / 2); c.fill();
  }
  /** Little hearts under a hero: full for each heart left, hollow for each one lost. */
  private pips(x: number, y: number, hp: number, max: number) {
    if (tune.heartSize <= 0) return;
    const c = this.ctx, r = Math.max(3, this.T * 0.032 * tune.heartSize), gap = r * 2.5;
    for (let i = 0; i < max; i++) {
      const cx = x + (i - (max - 1) / 2) * gap, cy = y;
      c.beginPath();
      c.moveTo(cx, cy + r * 0.85);
      c.bezierCurveTo(cx - r * 1.5, cy - r * 0.2, cx - r * 0.55, cy - r * 1.25, cx, cy - r * 0.4);
      c.bezierCurveTo(cx + r * 0.55, cy - r * 1.25, cx + r * 1.5, cy - r * 0.2, cx, cy + r * 0.85);
      c.closePath();
      c.lineWidth = Math.max(1.5, r * 0.35); c.strokeStyle = 'rgba(20,12,30,0.85)'; c.stroke();
      c.fillStyle = i < hp ? '#ff5d6c' : 'rgba(255,255,255,0.25)'; c.fill();
    }
  }
  private label(text: string, x: number, y: number, color: string, big = 1) {
    const c = this.ctx;
    const px = Math.max(10, Math.round(this.T * 0.17 * big * tune.nameSize));
    c.font = `800 ${px}px ui-rounded, "Nunito", system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'bottom';
    y = Math.max(px + 2, y);
    c.lineJoin = 'round';
    c.lineWidth = Math.max(3, px / 4.5); c.strokeStyle = 'rgba(20,12,30,0.9)';
    c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
  }
  private bubble(text: string, x: number, y: number) {
    const c = this.ctx;
    const px = Math.max(10, Math.round(this.T * 0.17 * tune.bubbleSize));
    c.font = `800 ${px}px ui-rounded, "Nunito", system-ui, sans-serif`;
    // wrap long lines (signs and people can say a sentence or two)
    const maxW = Math.max(px * 10, this.T * 3.2), lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (line && c.measureText(t).width > maxW) { lines.push(line); line = word; } else line = t;
    }
    if (line) lines.push(line);
    const lh = px * 1.2, w = Math.max(...lines.map(l => c.measureText(l).width)) + px, h = lines.length * lh + px * 0.5;
    y = Math.max(h + 4, y);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.roundRect(x - w / 2 + 3, y - h + 4, w, h, px / 2); c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.roundRect(x - w / 2, y - h, w, h, px / 2); c.fill();
    c.beginPath(); c.moveTo(x - px / 3, y); c.lineTo(x, y + px / 2); c.lineTo(x + px / 3, y); c.fill();
    c.fillStyle = '#2b2140'; c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, x, y - h + px * 0.25 + lh * (i + 0.5)));
  }

}
