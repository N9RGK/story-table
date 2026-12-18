// Draws a room and everyone in it, and (for kids) reads the controls: keyboard, or touch joystick and buttons.
// Other bodies are drawn a little in the past, smoothly between the GM's updates; your own hero moves
// instantly on your screen (predicted with the same movement code) and is nudged to the GM's truth.
// All the juice lives here: coin fountains, poofs, BONK!s, ghosts, banners and the end-of-room tally.

import type { Room } from '../game/room';
import { T } from '../game/room';
import {
  Input, Snapshot, SimEvent, stepHero, ABILITIES, EMOTES, SIM_KINDS, PROJ_KINDS, HF, MF, HeroState, YOINK, BREATH, KIND_PERKS,
} from '../game/sim';
import type { PartyMember } from '../net/protocol';
import { floorTile, wallTile, doorTile, propSprite, monsterSprite, hawkSprite, gateTile, plateTile, leverSprite, blockSprite, trapTile, puddleSprite, holeSprite, iceBlock, ashPile, skeletonFlash } from '../gfx/art';
import { statsOf, levelForXp, pendingPicks, gearPowers } from '../game/progress';
import { heroSprite } from '../gfx/sprites';
import { sfx, say as speak, Pri } from '../audio/audio';

const TILE = 16;
const INTERP_MS = 110;
const MAX_PIXELS = 1920 * 1080;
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
  private me?: { x: number; y: number; face: number; moving: boolean; dash: HeroState['dash']; ghost: boolean; speedMul: number };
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
    }
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.el);
    this.disposers.push(() => ro.disconnect());
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  dispose() { cancelAnimationFrame(this.raf); for (const d of this.disposers) d(); this.el.remove(); }

  private get counter() { return counters.get(this.opts.myHeroId!)!; }
  private member(id: string) { return this.opts.party().find(m => m.id === id); }

  pushState(s: Snapshot) {
    this.snaps.push({ at: performance.now(), s });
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
      if (!this.me) this.me = { x: sx, y: sy, face: mine[3], moving: false, dash: null, ghost: false, speedMul: 1 };
      else {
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
      sword: ['swing', 1], bonk: ['swing', 1.3], bash: ['whoosh', 0.8], dash: ['whoosh', 1.2], bow: ['arrow', 1], missile: ['zap', 1],
      fireball: ['whoosh', 0.6], frost: ['frost', 1], heal: ['heal', 1], bubble: ['pop', 0.8], blink: ['zap', 0.6],
      smite: ['swing', 0.8], rally: ['fanfare', 1.3], dazzle: ['zap', 1.8], chop: ['swing', 0.7], berserk: ['boom', 0.8], stab: ['swing', 1.6],
      vanish: ['whoosh', 1.4], toss: ['arrow', 1.3], yoink: ['pop', 1.6], breath: ['whoosh', 0.5],
    };
    switch (e.k) {
      case 'atk': {
        const snd = SOUND[e.ab]; if (snd) sfx(snd[0], mine(e.id) ? 1 : 0.6, snd[1]);
        const h = hp(e.id); if (!h) return;
        const ax = Number(e.ax) || 0, ay = Number(e.ay) || 0;
        if (e.ab === 'sword') this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life: 0.18, r: 1.3, spread: 1.3, color: '#ffffff' });
        else if (e.ab === 'bonk') this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life: 0.15, r: 1.0, spread: 1.0, color: '#ffd6f0' });
        else if (e.ab === 'bash') sparks(h.x, h.y, 8, ['#d8cfbd', '#a99f8e'], 2.5, 2);
        else if (e.ab === 'frost') for (let i = 0; i < 16; i++) {
          const a = Math.atan2(ay, ax) + (Math.random() - 0.5) * 1.4, s = 3 + Math.random() * 3;
          this.add({ kind: 'spark', x: h.x, y: h.y - 0.3, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: 0.5, color: i % 2 ? '#bff3ff' : '#ffffff', size: 1.4, grav: 0 });
        }
        else if (e.ab === 'heal') this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.6, r: 3, color: '#ff8fc8' });
        else if (e.ab === 'bubble') this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.6, r: 2.6, color: '#9fe7ff' });
        else if (e.ab === 'blink') sparks(h.x, h.y - 0.3, 12, ['#b48cff', '#ffffff'], 2, 0, 1.2);
        else if (e.ab === 'dash') sparks(h.x, h.y, 6, ['#ffffff', '#d8cfbd'], 1.5, 0);
        else if (e.ab === 'smite') { this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life: 0.22, r: 1.45, spread: 1.4, color: '#fff2b0' }); sparks(h.x + ax, h.y - 0.3 + ay, 6, ['#fff2b0', '#ffffff'], 2); }
        else if (e.ab === 'chop') this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life: 0.2, r: 1.4, spread: 1.5, color: '#ffd0b0' });
        else if (e.ab === 'stab') this.add({ kind: 'arc', x: h.x, y: h.y - 0.3, ax, ay, t: 0, life: 0.1, r: 1.0, spread: 0.6, color: '#e2e8f0' });
        else if (e.ab === 'rally') { this.add({ kind: 'ring', x: h.x, y: h.y - 0.2, t: 0, life: 0.7, r: 3.5, color: '#fff2b0' }); say(h.x, h.y - 1.3, 'FOR THE KINGDOM!', '#fff2b0', 1.3, 1.2); }
        else if (e.ab === 'dazzle') { this.flash = 0.12; this.add({ kind: 'ring', x: h.x, y: h.y - 0.4, t: 0, life: 0.4, r: 2.8, color: '#ffffff' }); say(h.x, h.y - 1.3, '✨ DAZZLE! ✨', '#ffffff', 1.3, 1); }
        else if (e.ab === 'berserk') { this.shake = 0.35; say(h.x, h.y - 1.8, 'RAAAAAAH!', '#ff6b4a', 2, 1.4); sparks(h.x, h.y - 0.5, 20, ['#ff6b4a', '#ffffff'], 4, 1, 1.5); }
        else if (e.ab === 'vanish') { sparks(h.x, h.y - 0.3, 22, ['#9a9aa8', '#cfcfcf', '#ffffff'], 2.5, -1, 1.8); say(h.x, h.y - 1.2, '*poof*', '#cfcfcf', 1.2, 0.9); }
        else if (e.ab === 'breath') for (let i = 0; i < 18; i++) {
          const a = Math.atan2(ay, ax) + (Math.random() - 0.5) * 1.0, sp = 3 + Math.random() * 3;
          this.add({ kind: 'spark', x: h.x, y: h.y - 0.4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.45, color: ['#ffd34d', '#ff7a2f', '#ff4040'][i % 3], size: 1.6, grav: -1 });
        }
        return;
      }
      case 'hit': {
        sfx('bonk', 0.8, e.i < 0 ? 0.7 : 0.9 + Math.random() * 0.3);
        if (e.i < 0) {                                   // a prop got whacked but didn't break yet
          const p = this.room.props[-1 - e.i]; if (p) sparks(p.x, p.y - 0.3, 5, ['#c48a4a', '#f2d29a'], 2.5);
          return;
        }
        const m = this.monsterPos(e.i); if (!m) return;
        if (Math.random() < 0.45) say(m.x + (Math.random() - 0.5) * 0.6, m.y - 1, HIT_WORDS[Math.floor(Math.random() * HIT_WORDS.length)], '#ffe066', 1.2, 0.7);
        sparks(m.x, m.y - 0.4, 6, ['#ffffff', '#ffe066'], 3);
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
      case 'defeat':
        sfx('pop'); sfx('babble', 0.6, 1.3);
        sparks(e.x, e.y - 0.3, 16, ['#ffffff', '#d8d0e8', '#b9aecf'], 2.5, -1, 1.6);
        say(e.x, e.y - 1, String(e.say || 'Ow!').slice(0, 20), '#ffffff', 1.3, 1.3);
        coins(e.x, e.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        return;
      case 'smash': {
        const p = this.room.props[e.p]; if (!p) return;
        sfx('smash', 1, p.kind === 'pot' ? 1.3 : 1);
        if (e.surprise === 'goblin') { sfx('babble', 0.9, 1.8); speak('A goblin! Catch it!', Pri.Chatter); }
        else if (e.surprise === 'chicken') sfx('bawk');
        else if (e.surprise === 'shower') { sfx('fanfare', 0.6, 1.5); speak('Jackpot!', Pri.Chatter); }
        const debris = p.kind === 'pot' ? ['#d9774a', '#a84e2e'] : p.kind === 'bush' ? ['#3f9446', '#5fbf5f'] : ['#c48a4a', '#9a6436', '#f2d29a'];
        sparks(p.x, p.y - 0.3, 14, debris, 3.5, 8, 1.4);
        coins(p.x, p.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        if (e.surprise === 'goblin') say(p.x, p.y - 1.2, 'EEK! A goblin!', '#a8ff8a', 1.5, 1.6);
        else if (e.surprise === 'chicken') say(p.x, p.y - 1.2, 'Bawk?', '#ffffff', 1.5, 1.4);
        else if (e.surprise === 'shower') { say(p.x, p.y - 1.2, 'JACKPOT!', '#ffe066', 1.9, 1.6); this.shake = 0.15; }
        return;
      }
      case 'chest': {
        const p = this.room.props[e.p]; if (!p) return;
        const who = this.member(e.by)?.name || 'Someone';
        sfx('burp'); speak(`${who} found treasure!`, Pri.Normal);
        say(p.x, p.y - 1.1, ['BURP!', 'Ta-daa!', 'Ooh, shiny!', '*chest sneezes*', 'Hello, gold!'][e.p % 5], '#ffe066', 1.6, 1.8);
        say(p.x, p.y - 0.5, `${who} found treasure!`, '#ffffff', 1.1, 1.8);
        sparks(p.x, p.y - 0.3, 14, ['#f2c14e', '#ffffff'], 3);
        coins(p.x, p.y, Number(e.coins) || 0, Array.isArray(e.to) ? e.to : []);
        return;
      }
      case 'boom':
        sfx('boom');
        this.add({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.35, r: 1.8, color: '#ffb347' });
        sparks(e.x, e.y, 26, ['#ffd34d', '#ff7a2f', '#ff4040', '#ffffff'], 5, 2, 1.8);
        say(e.x, e.y - 0.8, 'KABOOM!', '#ffb347', 1.8, 0.9);
        this.shake = Math.max(this.shake, 0.3);
        return;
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
        const t = this.room.traps[e.t]; if (!t) return;
        sfx('click', 0.8, 1.4); say(t.x + 0.5, t.y, 'Disarmed!', '#a8ffb0', 1.2, 1.2);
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
      case 'lever': { const l = this.room.levers[e.l]; sfx('click', 1, 0.5); if (l) say(l.x + 0.5, l.y - 0.5, 'CLUNK!', '#ffffff', 1.2, 0.9); return; }
      case 'plate': if (e.on > 0) sfx('click', 0.7, 1.2); if (e.on === e.of && e.of > 1) speak('All the plates are pressed!', Pri.Chatter); return;
      case 'push': sfx('smash', 0.4, 0.5); return;
      case 'gate': {
        sfx('fanfare'); this.shake = 0.2;
        const g = this.room.gate; if (g) sparks(g.x + 0.5, g.y + 0.5, 20, ['#ffe066', '#ffffff'], 3);
        this.showBanner('The gate opens!', 'Treasure awaits...', 2500);
        speak('The gate opens!', Pri.Important);
        return;
      }
      case 'locked': return;              // the GM's device checks pockets; a 'locked' moment comes back if there's no key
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
    return m ? { x: m[2] / 100, y: m[3] / 100, boss: !!(m[5] & MF.boss) } : null;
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
      } else if (down && !e.repeat && k in KEY_ABILITY) { e.preventDefault(); this.press(KEY_ABILITY[k]); }
      else if (down && !e.repeat && k in KEY_EMOTE) this.emote(KEY_EMOTE[k]);
    };
    const kd = (e: KeyboardEvent) => onKey(e, true), ku = (e: KeyboardEvent) => onKey(e, false);
    const blur = () => this.keys.clear();
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
    this.disposers.push(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); });

    // Touch joystick: put a thumb down anywhere on the left part of the room and drag.
    this.stickEl = document.createElement('div'); this.stickEl.className = 'stick';
    this.knobEl = document.createElement('div'); this.knobEl.className = 'knob';
    this.stickEl.append(this.knobEl);
    this.el.append(this.stickEl);
    const R = 48;
    const down = (e: PointerEvent) => {
      if (this.stick || (e.pointerType === 'mouse' && e.button !== 0)) return;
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
    const list: { i: number; icon: string; name: string; cd: number }[] = ABILITIES[me.cls].map((a, i) =>
      (me.cls === 'thief' && i === 2 && this.opts.steal ? { i, icon: YOINK.icon, name: YOINK.name, cd: YOINK.cd } : { i, icon: a.icon, name: a.name, cd: a.cd }));
    const extra = [...(me.kind === 'dragonkin' ? [BREATH] : []), ...gearPowers(me.prog)].slice(0, 2);
    extra.forEach((g, k) => list.push({ i: 4 + k, icon: g.icon, name: g.name, cd: g.cd }));
    return list;
  }
  private buildButtons() {
    const list = this.buttons();
    const key = list.map(b => b.i + b.icon).join();
    if (key === this.padKey || !this.pad) return;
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
        hold = setTimeout(() => speak(a.name, Pri.Normal), 500);           // hold a button to hear what it is
      });
      const release = () => { b.classList.remove('pressed'); clearTimeout(hold); };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointerleave', release);
      this.pad!.append(b);
      this.abilityBtns.push(b);
    });
  }

  private press(i: number) { this.counter.a[i] = (this.counter.a[i] + 1) % 1e6; }
  private emote(i: number) { this.counter.e = [i, (this.counter.e[1] + 1) % 1e6]; }

  private updateHud() {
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

  private readInput(): Input {
    let mx = 0, my = 0;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) mx -= 1;
    if (k.has('d') || k.has('arrowright')) mx += 1;
    if (k.has('w') || k.has('arrowup')) my -= 1;
    if (k.has('s') || k.has('arrowdown')) my += 1;
    if (this.stick) { mx = this.stick.x; my = this.stick.y; if (Math.hypot(mx, my) < 0.2) mx = my = 0; }
    const c = this.counter;
    return { mx, my, a: [...c.a], e: [c.e[0], c.e[1]] };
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
    this.scale = fit >= 2 && Math.floor(fit) / fit > 0.85 ? Math.floor(fit) : fit;
  }

  private frame(now: number) {
    this.raf = requestAnimationFrame(t => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.opts.myHeroId) {
      const input = this.readInput();
      this.opts.onInput?.(input);
      const f = this.myState?.flags || 0;
      if (this.me && !(f & (HF.frozen | HF.ash))) {
        const sm = this.me.speedMul; if (f & HF.slow) this.me.speedMul *= 0.45;
        if (f & HF.berserk) this.me.speedMul *= 1.25; else if (f & HF.scrawny) this.me.speedMul *= 0.75;
        stepHero(this.room, this.me, input, dt);
        this.me.speedMul = sm;
      } else if (this.me) this.me.moving = false;
    }
    this.draw(now, dt);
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

  private draw(now: number, dt: number) {
    const { ctx, room } = this;
    const W = this.cv.width, H = this.cv.height, s = this.scale;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1b1428'; ctx.fillRect(0, 0, W, H);
    this.shake = Math.max(0, this.shake - dt);
    const sh = this.shake > 0 ? this.shake * 30 * s / 3 : 0;
    const ox = Math.round((W - room.w * TILE * s) / 2 + (Math.random() - 0.5) * sh);
    const oy = Math.round((H - room.h * TILE * s) / 2 + TILE * s * 0.3 + (Math.random() - 0.5) * sh);
    const P = (x: number) => Math.round(x * TILE * s);
    const theme = room.card.theme;
    const frame = Math.floor(now / 250);

    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
      const t = room.tiles[y * room.w + x], v = room.deco[y * room.w + x];
      const img = t === T.Wall ? wallTile(theme, v, y + 1 < room.h && room.tiles[(y + 1) * room.w + x] !== T.Wall)
        : t === T.Door ? doorTile(theme) : t === T.Gate ? gateTile(theme, this.puzzle.o) : floorTile(theme, v);
      ctx.drawImage(img, ox + P(x), oy + P(y), P(1), P(1));
    }

    const b = this.bodies(now);
    const zs = this.snaps[this.snaps.length - 1]?.s.z;
    if (zs) this.puzzle = { o: !!zs.o, l: zs.l, b: zs.b, t: zs.t };
    // Floor things: plates, traps, puddles.
    const heldBy = (x: number, y: number) => this.puzzle.b.some(([bx, by]) => bx === x && by === y)
      || (b?.heroes.some(h => !(h.flags & HF.ghost) && Math.floor((h.id === this.opts.myHeroId && this.me ? this.me : h).x) === x
        && Math.floor((h.id === this.opts.myHeroId && this.me ? this.me : h).y) === y) ?? false);
    for (const p of room.plates) ctx.drawImage(plateTile(this.puzzle.o || heldBy(p.x, p.y)), ox + P(p.x), oy + P(p.y), P(1), P(1));
    const meM = this.opts.myHeroId ? this.member(this.opts.myHeroId) : undefined;
    const sharp = !this.opts.myHeroId || meM?.cls === 'thief' || !!(meM && KIND_PERKS[meM.kind || 'human'].see);   // the GM, thieves, elves and halflings spot traps
    room.traps.forEach((t, i) => {
      ctx.drawImage(trapTile(theme, !!this.puzzle.t[i]), ox + P(t.x), oy + P(t.y), P(1), P(1));
      if (sharp && !this.puzzle.t[i]) {
        ctx.strokeStyle = `rgba(255,224,102,${0.35 + 0.25 * Math.sin(now / 250)})`; ctx.lineWidth = Math.max(2, this.scale);
        ctx.strokeRect(ox + P(t.x) + 3, oy + P(t.y) + 3, P(1) - 6, P(1) - 6);
      }
    });
    for (const a of room.ambient) {
      // A puddle that grows an eye stalk now and then; a mouse hole a rat peeks out of.
      const cyc = ((now / 1000) + a.x * 3.7) % 9;
      if (a.kind === 'puddle') ctx.drawImage(puddleSprite(cyc < 6 ? 0 : cyc < 6.4 ? 1 : cyc > 8.2 && cyc < 8.4 ? 3 : cyc < 8.6 ? 2 : 1), ox + P(a.x), oy + P(a.y), P(1), P(1));
      else ctx.drawImage(holeSprite(cyc > 5 && cyc < 7.5), ox + P(a.x), oy + P(a.y), P(1), P(1));
    }
    type D = { y: number; draw: () => void };
    const list: D[] = [];
    room.props.forEach((p, i) => {
      if (b?.gone.has(i)) return;
      list.push({ y: p.y, draw: () => {
        const img = propSprite(p.kind, b?.open.has(i) ?? false, frame);
        ctx.drawImage(img, ox + P(p.x - 0.5), oy + P(p.y - 0.75), P(1), P(1));
      } });
    });
    room.levers.forEach((l, i) => list.push({ y: l.y + 0.5, draw: () => ctx.drawImage(leverSprite(!!this.puzzle.l[i]), ox + P(l.x), oy + P(l.y - 0.25), P(1), P(1)) }));
    for (const [bx, by] of this.puzzle.b) list.push({ y: by + 0.5, draw: () => ctx.drawImage(blockSprite(), ox + P(bx), oy + P(by - 0.25), P(1), P(1)) });
    this.drawn.clear();
    if (b) {
      for (const m of b.monsters) {
        const boss = !!(m.flags & MF.boss), tiny = !!(m.flags & MF.tiny);
        const size = boss ? 1.5 : tiny ? 0.6 : 1;
        const name = boss ? room.monsters[m.i]?.name : undefined;
        if (m.flags & MF.disguised) {           // a mimic pretending to be a chest (it breathes, very slightly)
          list.push({ y: m.y, draw: () => {
            const breathe = Math.sin(now / 700 + m.i) > 0.9 ? 1 : 0;
            ctx.drawImage(propSprite('chest', false, 0), ox + P(m.x - 0.5), oy + P(m.y - 0.75 - breathe * 0.04), P(1), P(1 + breathe * 0.04));
          } });
          continue;
        }
        list.push({ y: m.y, draw: () => {
          const img = monsterSprite(m.kind, boss, frame + m.i);
          const bob = m.kind === 'bat' ? Math.sin(now / 150 + m.i) * 0.15 - 0.3 : 0;
          const windup = !!(m.flags & MF.windup);
          const lean = windup ? Math.sin(now / 40) * 0.04 : 0;
          this.shadow(ox + P(m.x), oy + P(m.y + 0.15), P(0.35 * size));
          this.sprite(img, ox + P(m.x + lean), oy + P(m.y - 0.55 * size + bob), P(size), m.face < 0, 1, m.flags & MF.hit ? 'white' : m.flags & MF.frozen ? 'ice' : windup ? 'red' : '');
          if (windup) this.label('!', ox + P(m.x), oy + P(m.y - 0.6 * size - 0.15), '#ff5050', 1.6);
          if (m.flags & MF.flee && m.kind !== 'chicken' && frame % 4 < 2) this.label('Eek!', ox + P(m.x), oy + P(m.y - 0.7), '#a8ff8a', 0.9);
          if (name) this.label(name, ox + P(m.x), oy + P(m.y - 0.6 * size - 0.05), '#ffd34d');
          if (m.hp < m.maxHp && m.kind !== 'chicken') this.bar(ox + P(m.x), oy + P(m.y + 0.3), P(boss ? 1.2 : 0.7), m.hp / m.maxHp);
        } });
      }
      for (const p of b.projectiles) list.push({ y: p.y, draw: () => this.projectile(p, ox, oy, P, now) });
      const party = this.opts.party();
      for (const h of b.heroes) {
        const mine = h.id === this.opts.myHeroId;
        const pos = mine && this.me ? this.me : h;
        const member = party.find(p => p.id === h.id);
        if (!member) continue;
        this.drawn.set(h.id, { x: pos.x, y: pos.y });
        list.push({ y: pos.y, draw: () => this.hero(h, member, pos, mine, ox, oy, P, now) });
      }
    }
    list.sort((p, q) => p.y - q.y).forEach(d => d.draw());

    if (room.card.night && b) this.night(W, H, ox, oy, P, now, b.heroes, b.projectiles);
    this.effects(dt, ox, oy, P, s);
    if (now > this.sneezeAt) {                  // a torch that sneezes now and then
      this.sneezeAt = now + 18000 + Math.random() * 20000;
      const torches = room.props.filter((p, i) => p.kind === 'torch' && !room.gone?.has(i));
      const t = torches[Math.floor(Math.random() * torches.length)];
      if (t) { this.add({ kind: 'text', x: t.x, y: t.y - 1, vy: -0.4, t: 0, life: 1.2, text: 'ACHOO!', color: '#ffb347', size: 1.1 });
        for (let i = 0; i < 8; i++) this.add({ kind: 'spark', x: t.x, y: t.y - 0.6, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2, t: 0, life: 0.5, color: '#ffd34d', size: 1, grav: 3 });
        sfx('pop', 0.4, 2); }
    }
    if (this.flash > 0) { this.flash -= dt; ctx.fillStyle = `rgba(255,255,255,${Math.max(0, this.flash * 3)})`; ctx.fillRect(0, 0, W, H); }
  }

  private hero(h: HeroDraw, member: PartyMember, pos: { x: number; y: number }, mine: boolean, ox: number, oy: number, P: (x: number) => number, now: number) {
    const ctx = this.ctx;
    const ghost = !!(h.flags & HF.ghost);
    const moving = mine && this.me ? this.me.moving : !!(h.flags & HF.moving);
    const face = mine && this.me ? this.me.face : h.face;
    let hop = moving ? Math.abs(Math.sin(now / 90)) * 0.12 : 0, squash = moving ? 1 + Math.sin(now / 45) * 0.04 : 1, tilt = 0;
    const emoting = h.emoteT > 0;
    if (emoting && h.emote === 3) hop = Math.abs(Math.sin(now / 110)) * 0.6;                   // jump up and down
    if (emoting && h.emote === 2) { tilt = Math.sin(now / 120) * 0.25; hop = Math.abs(Math.sin(now / 120)) * 0.15; }   // dance
    if (emoting && h.emote === 1) { hop = 0.25 + Math.sin(now / 60) * 0.05; squash = 1.08; }   // cheer: arms up, stretch
    if (ghost) hop = 0.3 + Math.sin(now / 300) * 0.12;
    const fl = this.flourish.get(h.id);
    let size = member.kind === 'halfling' ? 0.85 : 1;
    if (member.kind === 'mermaid' && moving) { hop = Math.abs(Math.sin(now / 140)) * 0.35; squash = 1 + Math.sin(now / 70) * 0.12; }   // flop, flop
    if (h.flags & HF.berserk) size *= 1.5;
    else if (h.flags & HF.scrawny) size *= 0.7;
    if (fl) {
      const t = (now - fl.at) / 1000;
      if (t > 3) this.flourish.delete(h.id);
      else {
        if (t < 0.6) tilt = t / 0.6 * Math.PI * 2;                       // a happy spin
        hop = Math.max(hop, Math.sin(Math.min(1, t / 0.8) * Math.PI) * 0.6);
        if ((fl.cls === 'warrior' || fl.cls === 'barbarian') && t < 1.4) size = 1 + 0.8 * Math.sin(Math.min(1, t / 1.4) * Math.PI);   // grows huge for a moment
      }
    }
    if (!ghost) this.shadow(ox + P(pos.x), oy + P(pos.y + 0.15), P(0.32));
    if (h.flags & HF.shield) {
      ctx.strokeStyle = 'rgba(159,231,255,0.9)'; ctx.lineWidth = Math.max(2, this.scale);
      ctx.fillStyle = 'rgba(159,231,255,0.18)';
      ctx.beginPath(); ctx.arc(ox + P(pos.x), oy + P(pos.y - 0.25), P(0.62), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    const blink = h.flags & HF.inv && !ghost && Math.floor(now / 80) % 2 === 0;
    const sneaky = member.prog.gear.trinket === 'invis-ring';
    if (h.flags & HF.ash) {                    // zapped: skeleton flash, then a little pile of ash with blinking eyes
      const zap = this.zapAt.get(h.id) ?? now, t = (now - zap) / 1000;
      if (t < 0.5) { if (Math.floor(now / 70) % 2) ctx.drawImage(skeletonFlash(), ox + P(pos.x - 0.5), oy + P(pos.y - 1.1), P(1), P(1)); }
      else ctx.drawImage(ashPile(), ox + P(pos.x - 0.5), oy + P(pos.y - 0.85), P(1), P(1));
      this.label(member.name, ox + P(pos.x), oy + P(pos.y - 0.7), mine ? '#ffe066' : '#ffffff');
      return;
    }
    const idle = this.idleAntic(h.id, member, pos, moving, now);
    const vanished = !!(h.flags & HF.vanish) || idle === 'gone';
    ctx.globalAlpha = vanished ? (mine ? 0.35 : 0.12) : ghost ? 0.5 : blink ? 0.55 : sneaky ? 0.7 : 1;
    const frameN = Math.floor(now / 180);
    const slimed = !!(h.flags & HF.slow), iced = !!(h.flags & HF.frozen);
    const berserk = !!(h.flags & HF.berserk);
    this.sprite(heroSprite(member.cls, member.color, member.prog.gear, frameN, member.kind), ox + P(pos.x), oy + P(pos.y - 0.6 * size - hop), P(size), face < 0,
      iced ? 1 : squash, ghost ? 'ghost' : iced ? 'ice' : slimed ? 'slime' : berserk ? 'red' : '', iced ? 0 : tilt);
    if (berserk && Math.random() < 0.3) this.add({ kind: 'spark', x: pos.x + (Math.random() - 0.5) * 0.6, y: pos.y - 1.2 * size, vx: (Math.random() - 0.5), vy: -1.5, t: 0, life: 0.6, color: '#ffffff', size: 1.6, grav: -1 });
    ctx.globalAlpha = 1;
    if (iced) ctx.drawImage(iceBlock(), ox + P(pos.x - 0.55), oy + P(pos.y - 0.75), P(1.1), P(1.05));
    if (slimed && Math.floor(now / 300) % 3 === 0) this.add({ kind: 'spark', x: pos.x + (Math.random() - 0.5) * 0.5, y: pos.y - 0.2, vx: 0, vy: 1, t: 0, life: 0.5, color: '#6fdc6a', size: 1, grav: 2 });
    const uh = this.uhoh.get(h.id);
    if (uh && now - uh < 900) this.bubble('😬 uh-oh', ox + P(pos.x), oy + P(pos.y - 1.15));
    const lv = levelForXp(member.prog.xp);
    this.label(ghost ? `👻 ${member.name}` : `${member.name}${lv > 1 ? ' ★' + lv : ''}`, ox + P(pos.x), oy + P(pos.y - 0.62 * size - hop), mine ? '#ffe066' : '#ffffff');
    if (member.prog.pet === 'hawk' && !ghost) this.hawk(h.id, pos, ox, oy, P, now, fl);
    if (!mine && !ghost) this.pips(ox + P(pos.x), oy + P(pos.y + 0.32), h.hp, h.maxHp);
    if (ghost && h.revive > 0) {
      ctx.strokeStyle = '#a8ffb0'; ctx.lineWidth = Math.max(3, this.scale * 1.5);
      ctx.beginPath(); ctx.arc(ox + P(pos.x), oy + P(pos.y - 0.3), P(0.7), -Math.PI / 2, -Math.PI / 2 + (h.revive / 1.5) * Math.PI * 2); ctx.stroke();
    }
    if (emoting) {
      const words = EMOTE_WORDS[h.emote] || EMOTE_WORDS[0];
      this.bubble(words[h.id.charCodeAt(0) % words.length], ox + P(pos.x), oy + P(pos.y - 1.05 - hop));
    }
  }

  // Idle antics: stand still for a while and your hero does something silly.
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
    const say = (text: string, color = '#ffffff') => this.add({ kind: 'text', x: pos.x, y: pos.y - 1.1, vy: -0.3, t: 0, life: 2, text, color, size: 1.1 });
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
    else if (m.kind === 'dragonkin' && Math.random() < 0.5) { say('*sneezes a smoke ring*', '#cfcfcf'); for (let i = 0; i < 8; i++) this.add({ kind: 'spark', x: pos.x, y: pos.y - 0.7, vx: Math.cos(i) * 1.2, vy: Math.sin(i) * 1.2 - 0.5, t: 0, life: 0.8, color: '#9a9aa8', size: 1.3, grav: -0.5 }); }
    else if (m.kind === 'mermaid' && Math.random() < 0.5) say('💁 *flips hair*');
    else (by[m.cls] || (() => say('*yawns*')))();
    return '';
  }

  private hawk(id: string, pos: { x: number; y: number }, ox: number, oy: number, P: (x: number) => number, now: number, fl?: { at: number; cls: string }) {
    let x: number, y: number, flap = Math.floor(now / 120);
    const dive = this.hawkDive.get(id);
    const loops = fl && fl.cls === 'ranger' && now - fl.at < 2800;
    const cycle = (now / 1000 + id.charCodeAt(0)) % 10;
    if (dive && now - dive.at < 500) {
      const k = (now - dive.at) / 500, f = k < 0.5 ? k * 2 : (1 - k) * 2;      // swoop down and back
      x = pos.x + (dive.x - pos.x) * f; y = pos.y - 1.2 + (dive.y - 0.4 - (pos.y - 1.2)) * f;
    } else if (loops) {
      const a = now / 160; x = pos.x + Math.cos(a) * 1.7; y = pos.y - 1.3 + Math.sin(a) * 1.0;
    } else if (cycle > 7) { x = pos.x + 0.28; y = pos.y - 0.95; flap = 0; }      // landed on the shoulder
    else { const a = now / 650; x = pos.x + Math.cos(a) * 0.95; y = pos.y - 1.35 + Math.sin(a * 2) * 0.12; }
    this.ctx.drawImage(hawkSprite(flap), ox + P(x - 0.3), oy + P(y - 0.3), P(0.6), P(0.6));
  }

  private projectile(p: { kind: string; x: number; y: number; dx: number; dy: number }, ox: number, oy: number, P: (x: number) => number, now: number) {
    const ctx = this.ctx, x = ox + P(p.x), y = oy + P(p.y), s = this.scale;
    const a = Math.atan2(p.dy, p.dx);
    if (p.kind === 'arrow') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.fillStyle = '#6b4223'; ctx.fillRect(-5 * s, -0.5 * s, 9 * s, 1.2 * s);
      ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.moveTo(6 * s, 0); ctx.lineTo(3 * s, -2 * s); ctx.lineTo(3 * s, 2 * s); ctx.fill();
      ctx.fillStyle = '#ff6b6b'; ctx.fillRect(-6 * s, -1.5 * s, 2 * s, 3 * s);
      ctx.restore();
    } else if (p.kind === 'missile') {
      ctx.fillStyle = '#d7b8ff'; ctx.beginPath(); ctx.arc(x, y, 2.6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 1.3 * s, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.6) this.add({ kind: 'spark', x: p.x, y: p.y, vx: 0, vy: 0, t: 0, life: 0.3, color: '#b48cff', size: 1, grav: 0 });
    } else {
      const r = (4 + Math.sin(now / 50)) * s;
      ctx.fillStyle = 'rgba(255,122,47,0.45)'; ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff7a2f'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); ctx.fill();
      this.add({ kind: 'spark', x: p.x, y: p.y, vx: (Math.random() - 0.5), vy: -1, t: 0, life: 0.35, color: Math.random() < 0.5 ? '#ffd34d' : '#ff7a2f', size: 1.3, grav: -1 });
    }
  }

  private night(W: number, H: number, ox: number, oy: number, P: (x: number) => number, now: number, heroes: HeroDraw[], projectiles: { kind: string; x: number; y: number }[]) {
    const dark = this.darkness(W, H);
    const g = dark.getContext('2d')!;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(8,6,28,0.82)'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'destination-out';
    const light = (x: number, y: number, r: number) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    };
    this.room.props.forEach((p, i) => { if ((p.kind === 'campfire' || p.kind === 'torch') && !this.room.gone?.has(i))
      light(ox + P(p.x), oy + P(p.y), P(p.kind === 'campfire' ? 3.6 + Math.sin(now / 120) * 0.15 : 2.2)); });
    for (const h of heroes) { const d = this.drawn.get(h.id) || h; light(ox + P(d.x), oy + P(d.y - 0.4), P(1.5)); }
    for (const p of projectiles) if (p.kind !== 'arrow') light(ox + P(p.x), oy + P(p.y), P(p.kind === 'fireball' ? 2.2 : 1));
    for (const f of this.fx) if (f.kind === 'ring' || f.kind === 'coin') light(ox + P(f.x), oy + P(f.y), P(f.kind === 'ring' ? 2.5 : 0.4));
    this.ctx.drawImage(dark, 0, 0);
  }

  private effects(dt: number, ox: number, oy: number, P: (x: number) => number, s: number) {
    const ctx = this.ctx;
    for (const e of this.fx) {
      e.t += dt;
      if (e.t < 0) continue;
      switch (e.kind) {
        case 'spark':
          e.vy += e.grav * dt; e.x += e.vx * dt; e.y += e.vy * dt;
          ctx.globalAlpha = Math.max(0, 1 - e.t / e.life);
          ctx.fillStyle = e.color; const sz = Math.max(2, s * 1.6 * e.size);
          ctx.fillRect(ox + P(e.x) - sz / 2, oy + P(e.y) - sz / 2, sz, sz);
          ctx.globalAlpha = 1;
          break;
        case 'text':
          e.y += e.vy * dt;
          ctx.globalAlpha = Math.max(0, Math.min(1, 1.6 * (1 - e.t / e.life)));
          this.label(e.text, ox + P(e.x), oy + P(e.y), e.color, e.size * (e.t < 0.12 ? 0.6 + e.t * 3.3 : 1));
          ctx.globalAlpha = 1;
          break;
        case 'coin': {
          const target = this.drawn.get(e.to);
          if (e.t < 0.45 || !target) { e.vy += 9 * dt; e.x += e.vx * dt; e.y += e.vy * dt; e.vx *= 0.97; }
          else {
            const tx = target.x, ty = target.y - 0.5, d = Math.hypot(tx - e.x, ty - e.y);
            const sp = Math.min(d, (6 + e.t * 10) * dt);
            e.x += (tx - e.x) / (d || 1) * sp; e.y += (ty - e.y) / (d || 1) * sp;
            if (d < 0.15) { e.done = true; if (e.to === this.opts.myHeroId) sfx('coin', 0.5, 0.95 + Math.random() * 0.15); }
          }
          if (!target && e.t > 1.2) e.done = true;
          const spin = Math.abs(Math.sin(e.t * 12));
          const r = Math.max(2, s * 2.2);
          ctx.fillStyle = '#c08a24'; ctx.beginPath(); ctx.ellipse(ox + P(e.x), oy + P(e.y), r * Math.max(0.25, spin), r, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#f6d34a'; ctx.beginPath(); ctx.ellipse(ox + P(e.x), oy + P(e.y), r * Math.max(0.18, spin) * 0.7, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'ring':
          ctx.globalAlpha = Math.max(0, 1 - e.t / e.life);
          ctx.strokeStyle = e.color; ctx.lineWidth = Math.max(2, s * 1.5);
          ctx.beginPath(); ctx.arc(ox + P(e.x), oy + P(e.y), P(e.r * Math.min(1, e.t / e.life + 0.2)), 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        case 'arc': {
          const a = Math.atan2(e.ay, e.ax), k = e.t / e.life;
          ctx.globalAlpha = Math.max(0, 1 - k);
          ctx.strokeStyle = e.color; ctx.lineWidth = Math.max(3, s * 2.5);
          ctx.beginPath();
          ctx.arc(ox + P(e.x), oy + P(e.y), P(e.r * (0.7 + k * 0.3)), a - e.spread / 2 + k * 0.4, a + e.spread / 2 * (k * 1.2 - 0.2));
          ctx.stroke();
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

  private tints = new Map<CanvasImageSource, Map<string, HTMLCanvasElement>>();
  private tinted(img: HTMLCanvasElement, how: string) {
    let m = this.tints.get(img);
    if (!m) { m = new Map(); this.tints.set(img, m); }
    let c = m.get(how);
    if (!c) {
      c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = how === 'white' ? 'rgba(255,255,255,0.85)' : how === 'ice' ? 'rgba(140,220,255,0.55)' : how === 'red' ? 'rgba(255,60,60,0.35)'
        : how === 'slime' ? 'rgba(90,220,90,0.45)' : 'rgba(200,230,255,0.6)';
      g.fillRect(0, 0, c.width, c.height);
      m.set(how, c);
    }
    return c;
  }

  private shadow(x: number, y: number, r: number) {
    const c = this.ctx;
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.beginPath(); c.ellipse(x, y, r, r * 0.4, 0, 0, Math.PI * 2); c.fill();
  }
  private sprite(img: HTMLCanvasElement, cx: number, top: number, size: number, flip: boolean, squash = 1, tint = '', tilt = 0) {
    const c = this.ctx;
    c.save();
    c.translate(cx, top + size);
    if (tilt) c.rotate(tilt);
    c.scale(flip ? -1 / squash : 1 / squash, squash);
    c.drawImage(tint ? this.tinted(img, tint) : img, -size / 2, -size, size, size);
    c.restore();
  }
  private bar(x: number, y: number, w: number, f: number) {
    const c = this.ctx, h = Math.max(3, this.scale * 1.2);
    c.fillStyle = 'rgba(20,12,30,0.8)'; c.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    c.fillStyle = f > 0.5 ? '#6fdc6a' : f > 0.25 ? '#f6c94c' : '#ff6b6b'; c.fillRect(x - w / 2, y, w * Math.max(0, f), h);
  }
  private pips(x: number, y: number, hp: number, max: number) {
    const c = this.ctx, r = Math.max(2, this.scale * 0.9), gap = r * 2.6;
    for (let i = 0; i < max; i++) {
      c.fillStyle = i < hp ? '#ff6b6b' : 'rgba(255,255,255,0.25)';
      c.beginPath(); c.arc(x + (i - (max - 1) / 2) * gap, y, r, 0, Math.PI * 2); c.fill();
    }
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
    y = Math.max(h + 4, y);
    c.fillStyle = '#ffffff';
    c.beginPath(); c.roundRect(x - w / 2, y - h, w, h, px / 2); c.fill();
    c.beginPath(); c.moveTo(x - px / 3, y); c.lineTo(x, y + px / 2); c.lineTo(x + px / 3, y); c.fill();
    c.fillStyle = '#2b2140'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x, y - h / 2);
  }
}
