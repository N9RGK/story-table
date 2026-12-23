// The room simulation. The GM's device runs it for real; kids run the same movement code to predict
// their own hero so it feels instant, and are corrected by the GM's state updates.
//
// Milestone 2: abilities, monsters that fight back, hearts, ghost knock-outs, breakables and coins.

import type { QuestMark } from './quest';
import { Room, rng, solidAt, T } from './room';
import { applyOn } from './mapdef';
import type { Thing } from './mapdef';
import type { MonsterKind } from './cards';
import type { HeroClass, HeroKind } from '../net/protocol';
import { Stats, NO_STATS, randomItem, ITEMS, POCKET_ITEMS, GearPower } from './progress';

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
export const HERO_SPEED = 4.2;     // tiles per second
export const HERO_R = 0.3;
/** Game speeds the GM can choose. Everything (heroes, monsters, timers) runs at this fraction of full speed. */
export const PACES = { calm: 0.6, normal: 0.75, zippy: 1 } as const;
export type PaceName = keyof typeof PACES;         // collision half-size in tiles

// ------------------------------------------------------------------ inputs

/** a: press counters per button (a press = the counter going up): 0-3 class buttons, 4-5 gear buttons.
 *  e: [emote, counter]. */
export const BUTTONS = 6;
export interface Input { mx: number; my: number; a: number[]; e: [number, number]; aim?: [number, number]; }   // aim: where the mouse points (a direction), if it does
export const NO_INPUT: Input = { mx: 0, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] };

export const EMOTES = ['wave', 'cheer', 'dance', 'jump'] as const;

// ------------------------------------------------------------------ classes and abilities

export type AbilityId = 'sword' | 'bash' | 'bow' | 'dash' | 'bonk' | 'heal' | 'bubble' | 'missile' | 'fireball' | 'frost' | 'blink'
  | 'smite' | 'rally' | 'dazzle' | 'chop' | 'berserk' | 'stab' | 'vanish' | 'toss' | 'yoink' | 'breath'
  | 'dragon' | 'undragon' | 'chomp' | 'tailspin' | 'roar' | 'land'
  | GearPower['id'];
export interface Ability { id: AbilityId; name: string; icon: string; cd: number; }
const A = (id: AbilityId, name: string, icon: string, cd: number): Ability => ({ id, name, icon, cd });
export const ABILITIES: Record<HeroClass, Ability[]> = {
  // The first button is always the basic attack: quick, and it keeps going while you hold it down.
  warrior: [A('sword', 'Sword swing', '⚔️', 0.32), A('bash', 'Shield bash', '🛡️', 2.5)],
  ranger:  [A('bow', 'Bow shot', '🏹', 0.3), A('dash', 'Dash', '💨', 1.8)],
  healer:  [A('bonk', 'Staff bonk', '🪄', 0.34), A('heal', 'Heal friends', '💖', 6), A('bubble', 'Bubble', '🫧', 10)],
  wizard:  [A('missile', 'Magic missile', '✨', 0.3), A('fireball', 'Fireball', '🔥', 2.5), A('frost', 'Frost puff', '❄️', 3), A('blink', 'Blink', '🌀', 3)],
  paladin: [A('smite', 'Shining smite', '🌟', 0.38), A('rally', 'Rally', '📣', 9), A('dazzle', 'Dazzle', '😎', 7)],
  barbarian: [A('chop', 'Axe chop', '🪓', 0.38), A('berserk', 'BERSERK!', '😤', 14)],
  thief:   [A('stab', 'Quick stab', '🗡️', 0.22), A('vanish', 'Vanish', '💨', 8), A('toss', 'Toss dagger', '🔪', 1.2)],
};
/** The thief's third button when the GM allows stealing. */
export const YOINK = A('yoink', 'Pickpocket', '🫳', 4);
/** The dragonkin's own button, which comes with their kind: turn into a baby dragon (and back). */
export const BREATH: GearPower = { id: 'dragon', name: 'Dragon form', icon: '🐉', cd: 1 } as unknown as GearPower;
/** How long dragon form lasts, and how long the button takes to come back after changing back. */
export const DRAGON_TIME = 15, DRAGON_RECHARGE = 10;
/** Flying on a broom or carpet: how long, and the recharge after landing. */
export const FLY_TIME = 14, FLY_RECHARGE = 8;
/** A baby dragon's buttons (instead of the hero's class buttons, while in dragon form). */
export const DRAGON_ABILITIES: Ability[] = [
  { id: 'chomp', name: 'Chomp', icon: '🦷', cd: 0.3 }, { id: 'breath', name: 'Fire breath', icon: '🔥', cd: 1.6 },
  { id: 'tailspin', name: 'Tail spin', icon: '🌀', cd: 2.5 }, { id: 'roar', name: 'ROAR', icon: '📢', cd: 6 },
];
export const MAX_HP: Record<HeroClass, number> = { warrior: 6, ranger: 4, healer: 4, wizard: 3, paladin: 7, barbarian: 6, thief: 4 };
/** Small perks that come with each kind. */
export const KIND_PERKS: Record<HeroKind, Partial<Stats> & { see?: boolean }> = {
  human: {}, halfling: { luck: 1, see: true }, elf: { speed: 0.05, see: true }, orc: { hearts: 1 }, dragonkin: {}, mermaid: { speed: -0.45 },
};

// ------------------------------------------------------------------ monsters

export const SIM_KINDS = ['kobold', 'slime', 'skeleton', 'goblin', 'rat', 'bat', 'chicken', 'mimic'] as const;
export type SimKind = typeof SIM_KINDS[number];
interface MStats { hp: number; speed: number; range: number; windup: number; coins: number; }
const STATS: Record<SimKind, MStats> = {
  kobold:   { hp: 3, speed: 1.8, range: 0.85, windup: 0.5, coins: 3 },
  slime:    { hp: 2, speed: 1.1, range: 0.75, windup: 0.6, coins: 2 },
  skeleton: { hp: 4, speed: 1.5, range: 0.9, windup: 0.55, coins: 4 },
  goblin:   { hp: 3, speed: 2.1, range: 0.85, windup: 0.45, coins: 4 },
  rat:      { hp: 1, speed: 2.6, range: 0.65, windup: 0.4, coins: 1 },
  bat:      { hp: 1, speed: 2.8, range: 0.7, windup: 0.4, coins: 1 },
  chicken:  { hp: 99, speed: 2.4, range: 0, windup: 0, coins: 0 },
  mimic:    { hp: 5, speed: 2.0, range: 0.9, windup: 0.5, coins: 15 },
};
/** Monsters come in three ranks, and you can SEE which: a plain one, a tougher one (armour, a steel-blue look,
 *  a bit bigger) and a champion (a glowing purple-red look, horns, bigger still), each with its own name. Deeper
 *  into a dungeon (`level` 0 in its first room, up to 1 in its last) the tougher ranks turn up more and more. */
export const RANK = [
  { hp: 1, speed: 1, windup: 1, dmg: 1, coins: 1, size: 1 },
  { hp: 1.8, speed: 1.1, windup: 0.9, dmg: 1, coins: 2, size: 1.15 },
  { hp: 2.8, speed: 1.2, windup: 0.8, dmg: 2, coins: 3, size: 1.3 },
] as const;
export const RANK_NAMES: Record<SimKind, [string, string, string]> = {
  kobold: ['Kobold', 'Kobold Brute', 'Kobold Champion'],
  slime: ['Slime', 'Big Slime', 'Lava Slime'],
  skeleton: ['Skeleton', 'Armored Skeleton', 'Bone Knight'],
  goblin: ['Goblin', 'Goblin Warrior', 'Goblin Warlord'],
  rat: ['Rat', 'Giant Rat', 'Plague Rat'],
  bat: ['Bat', 'Vampire Bat', 'Fire Bat'],
  chicken: ['Chicken', 'Chicken', 'Chicken'],
  mimic: ['Mimic', 'Big Mimic', 'Mega Mimic'],
};
/** The rank of a new monster this deep in: none of the tougher ones in the first room. */
function pickRank(level: number, r: () => number): 0 | 1 | 2 {
  const x = r();
  if (x < Math.max(0, level - 0.4) * 0.9) return 2;
  if (x < Math.min(0.75, level * 0.85)) return 1;
  return 0;
}
/** Monsters that shoot: some skeletons are archers, goblins sling rocks, kobolds throw spears, slimes spit.
 *  They keep their distance, flash before they fire, and their shots fly straight (so you can dodge). */
const RANGED: Partial<Record<SimKind, { chance: number; shot: ProjKind; reach: number; windup: number; speed: number }>> = {
  skeleton: { chance: 0.45, shot: 'bone', reach: 6.5, windup: 0.7, speed: 6.5 },
  goblin:   { chance: 0.35, shot: 'rock', reach: 6, windup: 0.6, speed: 7 },
  kobold:   { chance: 0.3, shot: 'spear', reach: 6, windup: 0.7, speed: 6.5 },
  slime:    { chance: 0.3, shot: 'goo', reach: 5, windup: 0.8, speed: 4.8 },
};
/** A boss has more health with more heroes (worked out again as heroes come and go, while it's not yet hurt),
 *  so a big party doesn't knock it over in seconds. Other monsters stay the same. */
const hpScale = (boss: boolean, heroes: number) => boss ? 1 + 0.35 * Math.max(0, heroes - 1) : 1;
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const SILLY_DEFEAT = ['Ow!', 'Nooo!', 'I\'ll be back!', 'Not fair!', 'Mommy!', 'Bleh!', '*poof*', 'Oof!'];

// ------------------------------------------------------------------ state

export interface HeroState {
  id: string; cls: HeroClass; x: number; y: number; face: number; ax: number; ay: number; moving: boolean;
  hp: number; maxHp: number; inv: number; shield: number; ghost: boolean; revive: number;
  cd: number[]; seen: number[]; seenE: number; emote: number; emoteT: number;
  dash: { t: number; vx: number; vy: number } | null;
  gold: number; smashes: number; bonks: number;
  stats: Stats; speedMul: number; hawk: boolean; hawkT: number; regenT: number; gearPowers: GearPower[];
  frozen: number; ash: number; slow: number; trapT: number; pushT: number; lockedT: number;
  kind: HeroKind; berserk: number; scrawny: number; vanish: number; steal: boolean;
  dragon: number;                // seconds left as a baby dragon (dragonkin), 0 = normal
  flyT: number;                  // seconds left flying on a broom or carpet
  stuckT: number;                // seconds spent trying to move without moving (see unstick)
}
export interface MonsterState {
  i: number; kind: SimKind; boss: boolean; tiny: boolean; name?: string; x: number; y: number; face: number;
  hp: number; maxHp: number; state: 'wander' | 'chase' | 'windup' | 'recover' | 'flee' | 'disguised' | 'charge';
  t: number; tx: number; ty: number; hitT: number; frozen: number; kx: number; ky: number; life: number;
  baseHp: number;
  rank: 0 | 1 | 2;               // plain, tougher, champion (see RANK): shown on screen
  ranged?: ProjKind;             // a monster that shoots (see RANGED)
  atk: number;                   // what the windup is for: 0 a swing, 1 a boss slam, 2 a boss charge, 3 a boss volley, 4 a shot
  shotT: number;                 // until the next shot / volley
  chargeT: number;               // a boss: until the next charge
  cx: number; cy: number;        // a charge's direction
  angry: boolean;                // a boss below half health: faster, and its windups are shorter
  calls: number;                 // a boss: how many times it has called for help (at 2/3 and 1/3 health)
  stuckT: number; px: number; py: number; pt: number;   // getting stuck: how long, and where it was at the last check
  hitBy: Set<string>;            // a charge hits each hero once
}
export interface Projectile { id: number; kind: ProjKind; x: number; y: number; vx: number; vy: number; owner: string; life: number; dmg?: number; }
export const PROJ_KINDS = ['arrow', 'missile', 'fireball', 'bone', 'rock', 'goo', 'orb', 'spear'] as const;
export type ProjKind = typeof PROJ_KINDS[number];
/** Shots fired by monsters (they hurt heroes, not monsters). */
export const MONSTER_SHOTS: ReadonlySet<ProjKind> = new Set(['bone', 'rock', 'goo', 'orb', 'spear']);

export type SimEvent =
  | { k: 'atk'; id: string; ab: AbilityId; ax: number; ay: number }
  | { k: 'hit'; i: number; d: number }
  | { k: 'hurt'; id: string }
  | { k: 'ko'; id: string }
  | { k: 'rev'; id: string }
  | { k: 'defeat'; i: number; x: number; y: number; coins: number; to: string[]; by: string; say: string }
  | { k: 'smash'; p: number; coins: number; to: string[]; by: string; surprise: string }
  | { k: 'chest'; p: number; coins: number; to: string[]; by: string }
  | { k: 'boom'; x: number; y: number }
  | { k: 'heal'; id: string }
  | { k: 'bawk'; i: number }
  | { k: 'escape'; i: number }
  | { k: 'emote'; id: string; e: number }
  | { k: 'bounce' }
  | { k: 'cleared'; tally: [string, number, number, number][] }
  | { k: 'loot'; id: string; item: string }
  | { k: 'peck'; id: string; i: number }
  | { k: 'click'; id: string; t: number }
  | { k: 'trap'; id: string; t: number; trap: 'spikes' | 'ice' | 'lightning' | 'slime' }
  | { k: 'unfreeze'; id: string }
  | { k: 'mimic'; i: number }
  | { k: 'lever'; l: number }
  | { k: 'plate'; on: number; of: number }
  | { k: 'push'; b: number }
  | { k: 'gate' }
  | { k: 'locked'; id: string; g?: number }
  | { k: 'scrawny'; id: string }
  | { k: 'yoink'; id: string; i: number; coins: number; to: string[] }
  | { k: 'disarm'; id: string; t: number }
  | { k: 'exit'; id: string }
  // hand-made maps: t is a thing id (the words live in each device's own copy of the map)
  | { k: 'story'; t: number; id?: string }
  | { k: 'talk'; t: number; id: string }
  | { k: 'tele'; id: string; a: number; b: number }
  | { k: 'secret'; t: number; id?: string }
  | { k: 'ambush'; t: number }
  | { k: 'opened'; t: number }
  | { k: 'quest'; g: number; id?: string }
  | { k: 'shoot'; i: number; p: ProjKind }
  | { k: 'slam'; i: number; x: number; y: number; r: number }
  | { k: 'charge'; i: number }
  | { k: 'volley'; i: number }
  | { k: 'angry'; i: number }
  | { k: 'summon'; i: number }
  | { k: 'blink'; i: number; x: number; y: number; x2: number; y2: number };

export const EVENT_KINDS = new Set(['exit', 'atk', 'hit', 'hurt', 'ko', 'rev', 'defeat', 'smash', 'chest', 'boom', 'heal', 'bawk', 'escape', 'emote', 'bounce', 'cleared', 'loot', 'peck', 'click', 'trap', 'unfreeze', 'mimic', 'lever', 'plate', 'push', 'gate', 'locked', 'scrawny', 'yoink', 'disarm', 'story', 'talk', 'tele', 'secret', 'ambush', 'opened', 'quest', 'shoot', 'slam', 'charge', 'volley', 'angry', 'summon', 'blink']);

// ------------------------------------------------------------------ movement (shared with prediction)

function blocked(room: Room, x: number, y: number, r: number, fly = false, swim = false) {
  return solidAt(room, x - r, y - r, fly, swim) || solidAt(room, x + r, y - r, fly, swim) || solidAt(room, x - r, y + r, fly, swim) || solidAt(room, x + r, y + r, fly, swim);
}

/** Moves a body with collision, sliding along walls. With `assist`, a body that bumps the corner of a chest,
 *  rock or wall is nudged sideways around it (like most action games), so nobody snags on edges. */
export function moveBody(room: Room, b: { x: number; y: number }, dx: number, dy: number, r: number, fly = false, assist = false, swim = false) {
  // Split big moves so fast things can't pass through walls.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.25));
  let hit = false;
  for (let s = 0; s < steps; s++) {
    const sx = dx / steps, sy = dy / steps;
    if (sx) {
      if (!blocked(room, b.x + sx, b.y, r, fly, swim)) b.x += sx;
      else { hit = true; if (assist && Math.abs(sy) < Math.abs(sx) * 0.5) slideAround(room, b, sx, 0, r, fly, swim); }
    }
    if (sy) {
      if (!blocked(room, b.x, b.y + sy, r, fly, swim)) b.y += sy;
      else { hit = true; if (assist && Math.abs(sx) < Math.abs(sy) * 0.5) slideAround(room, b, 0, sy, r, fly, swim); }
    }
  }
  return hit;
}

/** Blocked going (sx, sy): look a little to each side for an opening and drift toward the nearer one. */
function slideAround(room: Room, b: { x: number; y: number }, sx: number, sy: number, r: number, fly: boolean, swim = false) {
  const len = Math.abs(sx || sy);
  for (let off = 0.05; off <= 0.5; off += 0.05)
    for (const sgn of [1, -1]) {
      const ox = sx ? 0 : off * sgn, oy = sx ? off * sgn : 0;
      if (!blocked(room, b.x + ox + sx, b.y + oy + sy, r, fly, swim) && !blocked(room, b.x + ox, b.y + oy, r, fly, swim)) {
        const n = Math.min(len, off);
        const nx = b.x + (sx ? 0 : n * sgn), ny = b.y + (sx ? n * sgn : 0);
        if (!blocked(room, nx, ny, r, fly, swim)) { b.x = nx; b.y = ny; }
        return;
      }
    }
}

export function stepHero(room: Room, h: { x: number; y: number; face: number; moving: boolean; dash?: HeroState['dash']; ghost?: boolean; speedMul?: number; kind?: string; dragon?: number; flyT?: number },
  inp: { mx: number; my: number }, dt: number) {
  const swim = h.kind === 'mermaid';                    // mermaids swim in rivers (and are quick in the water)
  // A baby dragon, a broom or carpet, or a dragonkin on their own wings: over pits, rivers and sky.
  const fly = (h.dragon || 0) > 0 || (h.flyT || 0) > 0 || h.kind === 'dragonkin';
  if (h.dash) {
    moveBody(room, h, h.dash.vx * dt, h.dash.vy * dt, HERO_R, fly, false, swim);
    h.dash.t -= dt;
    if (h.dash.t <= 0) h.dash = null;
    h.moving = true;
    return;
  }
  // Somehow inside something solid (a spawn on a crate, a block pushed onto us): pop out to the nearest free spot.
  if (blocked(room, h.x, h.y, HERO_R, fly, swim)) { const f = freeSpot(room, h.x, h.y); h.x = f.x; h.y = f.y; }
  let { mx, my } = inp;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  h.moving = len > 0.15;
  if (!h.moving) return;
  if (Math.abs(mx) > 0.2) h.face = mx < 0 ? -1 : 1;
  const inWater = swim && room.tiles[Math.floor(h.y) * room.w + Math.floor(h.x)] === T.Water;
  const sp = HERO_SPEED * (h.speedMul ?? 1) * (h.ghost ? 0.8 : 1) * (inWater ? 1.9 : 1) * ((h.dragon || 0) > 0 ? 1.2 : fly ? 1.15 : 1);
  moveBody(room, h, mx * sp * dt, my * sp * dt, HERO_R, fly, true, swim);
}

/** Finds the nearest free spot to (x, y) for a body of half-size r. */
export function freeSpot(room: Room, x: number, y: number, r = HERO_R) {
  if (!blocked(room, x, y, r)) return { x, y };
  for (let rad = 1; rad < Math.max(room.w, room.h); rad++)
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const nx = Math.floor(x) + dx + 0.5, ny = Math.floor(y) + dy + 0.5;
      if (!blocked(room, nx, ny, r)) return { x: nx, y: ny };
    }
  return { x, y };
}

// ------------------------------------------------------------------ the world

const BREAKABLE = new Set(['barrel', 'crate', 'pot', 'bush', 'rubble']);

export class World {
  /** How fast the game runs: 1 = full speed. The GM picks it (younger kids like it calmer). Changes live. */
  pace = 1;                    // the table sets this (see PACES)
  get dt() { return DT * this.pace; }
  heroes = new Map<string, HeroState>();
  inputs = new Map<string, Input>();
  monsters: MonsterState[] = [];
  projectiles: Projectile[] = [];
  propHp: number[];
  opened = new Set<number>();       // chests
  tick = 0;
  cleared = false;
  exitReached = false;            // dungeon chunks: someone has reached the door or stairs at the far end
  private nextProj = 1;
  /** How far into a dungeon this room is (0..1): monster ranks turn up more as it grows (see RANK). */
  get level() { return Math.max(0, Math.min(1, this.room.card.level ?? 0)); }
  private allGhostT = 0;
  levers: boolean[];
  trapsFired: boolean[];
  pending: { at: number; id: string; t: number }[] = [];     // traps that have clicked and are about to go off
  private platesHeldT = 0;
  private lastPlates = -1;
  private r: () => number;
  private ev: SimEvent[] = [];
  /** Quest goals in this room (see quest.ts) and the ones done. */
  get marks(): QuestMark[] { return this.room.quest ||= []; }
  marksDone = new Set<number>();

  constructor(public room: Room, seed: number, public opts: { shared: boolean } = { shared: true }) {
    this.r = rng(seed ^ 0x5eed);
    room.gone = new Set();
    room.monsters.forEach(m => this.spawn(m.kind, m.x, m.y, { boss: m.boss, name: m.name }));
    this.propHp = room.props.map(p => (BREAKABLE.has(p.kind) ? (p.kind === 'barrel' || p.kind === 'rubble' ? 2 : 1) : 0));
    this.cleared = !this.hostiles().length;
    room.gateOpen = false;
    room.blocks = room.blocks.map(b => ({ ...b }));
    this.levers = room.levers.map(() => false);
    this.trapsFired = room.traps.map(() => false);
  }

  private spawn(kind: SimKind, x: number, y: number, o: { boss?: boolean; name?: string; tiny?: boolean; flee?: boolean } = {}) {
    const st = STATS[kind], lv = this.level;
    const rank = o.tiny || kind === 'chicken' ? 0 : o.boss ? (lv >= 0.7 ? 2 : lv >= 0.35 ? 1 : 0) : pickRank(lv, this.r);
    const base = o.boss ? (st.hp * 4 + 2) * (1 + 0.5 * lv) : o.tiny ? 1 : st.hp * RANK[rank].hp;
    const hp = o.tiny ? 1 : Math.round(base * hpScale(!!o.boss, this.heroes.size));
    const rg = RANGED[kind];
    const f = freeSpot(this.room, x, y, o.boss ? 0.45 : 0.3);            // never inside a wall
    const m: MonsterState = {
      i: this.monsters.length, kind, boss: !!o.boss, tiny: !!o.tiny, name: o.name, x: f.x, y: f.y, face: 1, hp, maxHp: hp, baseHp: base,
      state: o.flee ? 'flee' : kind === 'mimic' ? 'disguised' : 'wander', t: this.r() * 1.5, tx: f.x, ty: f.y, hitT: 0, frozen: 0, kx: 0, ky: 0, life: o.flee ? 7 : 1e9,
      rank,
      ...(rg && !o.boss && !o.tiny && this.r() < rg.chance * (0.3 + 0.7 * lv) ? { ranged: rg.shot } : {}),
      atk: 0, shotT: 1 + this.r() * 1.5, chargeT: 3, cx: 0, cy: 0, angry: false, calls: 0, stuckT: 0, px: f.x, py: f.y, pt: 0, hitBy: new Set(),
    };
    this.monsters.push(m);
    return m;
  }
  /** Heroes came or went: monsters nobody has hurt yet get the health that fits the party. */
  private rescale() {
    const n = this.heroes.size;
    for (const m of this.monsters) if (m.hp > 0 && m.hp === m.maxHp && !m.tiny && m.kind !== 'chicken') { m.maxHp = m.hp = Math.round(m.baseHp * hpScale(m.boss, n)); }
  }

  private hostiles() { return this.monsters.filter(m => m.hp > 0 && m.kind !== 'chicken' && !m.tiny); }   // a hidden mimic still counts

  addHero(id: string, cls: HeroClass, gold = 0, stats: Stats = NO_STATS, hawk = false, powers: GearPower[] = [], kind: HeroKind = 'human', steal = false) {
    if (this.heroes.has(id)) { const h = this.heroes.get(id)!; h.kind = kind; h.steal = steal; this.setStats(id, stats, powers); return; }
    const s = this.room.spawns[this.heroes.size % this.room.spawns.length];
    const p = freeSpot(this.room, s.x, s.y);
    this.heroes.set(id, {
      id, cls, x: p.x, y: p.y, face: 1, ax: 1, ay: 0, moving: false, hp: MAX_HP[cls], maxHp: MAX_HP[cls], inv: 1.5, shield: 0,
      ghost: false, revive: 0, cd: [0, 0, 0, 0, 0, 0], seen: [-1, -1, -1, -1, -1, -1], seenE: -1, emote: 0, emoteT: 0, dash: null,
      gold, smashes: 0, bonks: 0, stats: { ...NO_STATS }, speedMul: 1, hawk, hawkT: 2, regenT: 0, gearPowers: [],
      frozen: 0, ash: 0, slow: 0, trapT: 0, pushT: 0, lockedT: 0,
      kind: 'human', berserk: 0, scrawny: 0, vanish: 0, steal: false, dragon: 0, flyT: 0, stuckT: 0,
    });
    const h = this.heroes.get(id)!; h.kind = kind; h.steal = steal;
    this.setStats(id, stats, powers);
    h.hp = h.maxHp;
    this.rescale();
  }

  /** Applies a hero's upgrades and gear. */
  setStats(id: string, stats: Stats, powers?: GearPower[]) {
    const h = this.heroes.get(id);
    if (!h) return;
    if (powers) h.gearPowers = (h.kind === 'dragonkin' ? [BREATH, ...powers] : powers).slice(0, 2);
    const before = h.maxHp;
    const perk = KIND_PERKS[h.kind] || {};
    h.stats = { ...stats };
    for (const k of Object.keys(h.stats) as (keyof Stats)[]) h.stats[k] += (perk as any)[k] || 0;
    h.maxHp = MAX_HP[h.cls] + Math.max(0, Math.min(10, h.stats.hearts));
    if (h.maxHp > before) h.hp += h.maxHp - before;
    h.hp = Math.min(h.hp, h.maxHp);
    h.speedMul = 1 + Math.max(-0.5, Math.min(0.6, h.stats.speed));
  }

  /** Eating an apple and the like. */
  heal(id: string, n: number) {
    const h = this.heroes.get(id);
    if (!h || h.ghost) return;
    h.hp = Math.min(h.maxHp, h.hp + n);
    this.ev.push({ k: 'heal', id });
  }
  removeHero(id: string) { this.heroes.delete(id); this.inputs.delete(id); this.rescale(); }

  // ---------------------------------------------------------------- GM powers
  openGate() { if (this.room.gate && !this.room.gateOpen) { this.room.gateOpen = true; this.ev.push({ k: 'gate' }); } }
  reviveAll() { for (const h of this.heroes.values()) { if (h.ghost) this.ev.push({ k: 'rev', id: h.id }); h.ghost = false; h.hp = h.maxHp; h.inv = 1.5; } }

  // ---------------------------------------------------------------- one tick
  step(): SimEvent[] {
    this.tick++;
    const ev = this.ev;
    this.ev = [];
    for (const h of this.heroes.values()) this.stepHero(h, ev);
    this.stepPuzzle(ev);
    if (this.room.wired) this.stepWired(ev);
    this.stepTraps(ev);
    this.stepProjectiles(ev);
    for (const m of this.monsters) if (m.hp > 0) this.stepMonster(m, ev);
    this.separate();
    this.revives(ev);
    if (!this.cleared && this.monsters.length && !this.hostiles().length) {
      this.cleared = true;
      for (const h of this.heroes.values()) { if (h.ghost) ev.push({ k: 'rev', id: h.id }); h.ghost = false; h.hp = h.maxHp; }
      ev.push({ k: 'cleared', tally: [...this.heroes.values()].map(h => [h.id, h.gold, h.smashes, h.bonks]) });
    }
    this.stepQuest(ev);
    const ex = this.room.exit;
    if (ex && !this.exitReached) for (const h of this.heroes.values()) {
      if (!h.ghost && Math.hypot(h.x - (ex.x + 0.5), h.y - (ex.y + 0.5)) < 0.8) { this.exitReached = true; ev.push({ k: 'exit', id: h.id }); break; }
    }
    return ev;
  }

  /** Adds a quest goal to this room (at a spot from goalSpots). A 'beat' goal brings its boss. */
  addMark(mk: QuestMark, foe: SimKind = 'goblin'): QuestMark {
    if (mk.kind === 'beat') {
      const m = this.spawn(foe, mk.x, mk.y, { boss: true, name: mk.label });
      mk = { ...mk, m: m.i };
      this.cleared = false;
    }
    this.marks.push(mk);
    return mk;
  }
  private stepQuest(ev: SimEvent[]) {
    for (const mk of this.marks) {
      if (this.marksDone.has(mk.g)) continue;
      if (mk.kind === 'beat') {
        const m = this.monsters[mk.m ?? -1];
        if (!m || m.hp <= 0) { this.marksDone.add(mk.g); ev.push({ k: 'quest', g: mk.g }); }
        else { mk.x = m.x; mk.y = m.y; }
        continue;
      }
      for (const h of this.heroes.values()) {
        if (h.ghost || Math.hypot(h.x - mk.x, h.y - mk.y) > (mk.kind === 'reach' ? 1.1 : 0.85)) continue;
        this.marksDone.add(mk.g); ev.push({ k: 'quest', g: mk.g, id: h.id }); break;
      }
    }
  }

  private stepHero(h: HeroState, ev: SimEvent[]) {
    const inp = this.inputs.get(h.id) || NO_INPUT;
    h.inv = Math.max(0, h.inv - this.dt); h.shield = Math.max(0, h.shield - this.dt);
    h.emoteT = Math.max(0, h.emoteT - this.dt);
    for (let i = 0; i < BUTTONS; i++) h.cd[i] = Math.max(0, h.cd[i] - this.dt);
    if (h.stats.regen > 0 && !h.ghost && h.hp < h.maxHp) {
      h.regenT += this.dt * h.stats.regen;
      if (h.regenT >= 10) { h.regenT = 0; h.hp++; ev.push({ k: 'heal', id: h.id }); }
    }
    if (h.hawk && !h.ghost) {                // the Ranger's hawk dive-pecks the nearest monster now and then
      h.hawkT -= this.dt;
      if (h.hawkT <= 0) {
        h.hawkT = 3.5;
        let best: MonsterState | null = null, bd = 4.5;
        for (const m of this.monsters) if (m.hp > 0 && m.kind !== 'chicken' && !m.tiny) { const d = Math.hypot(m.x - h.x, m.y - h.y); if (d < bd) { bd = d; best = m; } }
        if (best) { ev.push({ k: 'peck', id: h.id, i: best.i }); this.damage(best, 1, h, 0, 0, 0, ev); }
      }
    }
    if (inp.aim && Math.hypot(inp.aim[0], inp.aim[1]) > 0.3) { const l = Math.hypot(inp.aim[0], inp.aim[1]); h.ax = inp.aim[0] / l; h.ay = inp.aim[1] / l; }   // the mouse aims
    else if (Math.hypot(inp.mx, inp.my) > 0.3) { const l = Math.hypot(inp.mx, inp.my); h.ax = inp.mx / l; h.ay = inp.my / l; }
    h.slow = Math.max(0, h.slow - this.dt); h.lockedT = Math.max(0, h.lockedT - this.dt); h.vanish = Math.max(0, h.vanish - this.dt);
    if (h.berserk > 0) { h.berserk -= this.dt; if (h.berserk <= 0) { h.scrawny = 4; ev.push({ k: 'scrawny', id: h.id }); } }
    else if (h.scrawny > 0) h.scrawny = Math.max(0, h.scrawny - this.dt);
    const stuck = h.frozen > 0 || h.ash > 0;
    if (h.frozen > 0) { h.frozen -= this.dt; if (h.frozen <= 0) ev.push({ k: 'unfreeze', id: h.id }); }
    if (h.ash > 0) h.ash -= this.dt;
    const before = { x: h.x, y: h.y };
    if (!stuck) {
      const sm = h.speedMul; if (h.slow > 0) h.speedMul *= 0.45;
      if (h.berserk > 0) h.speedMul *= 1.25; else if (h.scrawny > 0) h.speedMul *= 0.75;
      stepHero(this.room, h, inp, this.dt);
      h.speedMul = sm;
      this.pushBlocks(h, inp, before, ev);
      this.tryGate(h, inp, ev);
    } else h.moving = false;
    // Trying to walk but going nowhere, somewhere with no way back on foot (landed on a treasure island, boxed in by
    // pits)? After 3 seconds, a gentle rescue to the nearest spot that's connected to the way in.
    if (!stuck && !h.dash && h.dragon <= 0 && h.flyT <= 0 && Math.hypot(inp.mx, inp.my) > 0.5 && Math.hypot(h.x - before.x, h.y - before.y) < 0.004) {
      h.stuckT += this.dt;
      if (h.stuckT > 3) { h.stuckT = 0; if (this.unstick(h.id, true)) ev.push({ k: 'atk', id: h.id, ab: 'blink', ax: 0, ay: 0 }); }
    } else h.stuckT = 0;

    // Emotes: work any time, even as a ghost.
    if (h.seenE < 0) h.seenE = inp.e[1];
    else if (inp.e[1] !== h.seenE) {
      h.seenE = inp.e[1];
      if (inp.e[0] >= 0 && inp.e[0] < EMOTES.length) { h.emote = inp.e[0]; h.emoteT = 1.6; ev.push({ k: 'emote', id: h.id, e: inp.e[0] }); }
    }
    // Dragon form runs out: back to normal, and the button recharges.
    if (h.dragon > 0) { h.dragon -= this.dt; if (h.dragon <= 0 || h.ghost) this.undragon(h, ev); }
    if (h.flyT > 0) { h.flyT -= this.dt; if (h.flyT <= 0 || h.ghost) this.land(h, ev); }
    // Abilities: a press is the counter going up. The first input just sets the baseline.
    const abilities = h.dragon > 0 ? DRAGON_ABILITIES : ABILITIES[h.cls];
    for (let i = 0; i < BUTTONS; i++) {
      const gp = i >= 4 ? h.gearPowers[i - 4] : undefined;
      if (i >= abilities.length && !gp) continue;
      const ab = gp ? { id: gp.id, cd: gp.cd } : (h.cls === 'thief' && i === 2 && h.steal && !h.dragon ? YOINK : abilities[i]);
      const c = inp.a[i] ?? 0;
      if (h.seen[i] < 0) { h.seen[i] = c; continue; }
      if (c === h.seen[i]) continue;
      h.seen[i] = c;
      if (h.frozen > 0) { h.frozen -= 0.35; if (h.frozen <= 0) ev.push({ k: 'unfreeze', id: h.id }); continue; }   // mash to break out of the ice
      if (h.ghost || h.ash > 0 || h.cd[i] > 0) continue;
      h.cd[i] = ab.cd * Math.max(0.45, 1 - 0.12 * h.stats.haste);
      h.emoteT = 0;
      if (ab.id === 'dragon') { if (h.dragon > 0) this.undragon(h, ev); else this.becomeDragon(h, i, ev); continue; }
      if (ab.id === 'fly') { if (h.flyT > 0) this.land(h, ev); else { h.flyT = FLY_TIME; h.cd[i] = 0.6; ev.push({ k: 'atk', id: h.id, ab: 'fly', ax: 0, ay: 0 }); } continue; }
      this.use(h, ab.id as AbilityId, ev);
    }
    // Bump a closed chest to open it.
    if (!h.ghost) this.room.props.forEach((p, i) => {
      if (p.kind === 'chest' && !this.opened.has(i) && Math.abs(p.x - h.x) < 0.95 && Math.abs(p.y - h.y) < 0.95) this.openChest(i, h, ev);
    });
  }

  private aimAt(h: HeroState, range: number) {
    // Aiming with the mouse: that way, nudged onto a monster close to where you're pointing (a little help).
    const aim = this.inputs.get(h.id)?.aim;
    if (aim && Math.hypot(aim[0], aim[1]) > 0.3) {
      const l = Math.hypot(aim[0], aim[1]), ax = aim[0] / l, ay = aim[1] / l;
      let best: MonsterState | null = null, bestAng = 0.62;                     // about 35 degrees either side: generous
      for (const m of this.monsters) {
        if (m.hp <= 0 || m.kind === 'chicken') continue;
        const dx = m.x - h.x, dy = m.y - h.y, d = Math.hypot(dx, dy);
        if (d > range * 1.5 || d < 0.01) continue;
        const ang = Math.acos(Math.max(-1, Math.min(1, (dx * ax + dy * ay) / d)));
        if (ang < bestAng) { bestAng = ang; best = m; }
      }
      if (best) { const d = Math.hypot(best.x - h.x, best.y - h.y) || 1; return { ax: (best.x - h.x) / d, ay: (best.y - h.y) / d }; }
      return { ax, ay };
    }
    // Kid-friendly auto-aim (touch screens and keyboards): the best monster in range, counting the ones in
    // front of you (the way you're facing or moving) as closer, otherwise straight ahead.
    let best: MonsterState | null = null, bd = Infinity;
    for (const m of this.monsters) {
      if (m.hp <= 0 || m.kind === 'chicken') continue;
      const dx = m.x - h.x, dy = m.y - h.y, d = Math.hypot(dx, dy);
      if (d > range * 1.25) continue;
      const ahead = d > 0.01 ? (dx * h.ax + dy * h.ay) / d : 1;          // 1 = straight ahead, -1 = behind
      const score = d * (1.35 - 0.35 * ahead) - (m.boss ? 0.3 : 0);
      if (score < bd) { bd = score; best = m; }
    }
    if (best) { const d = Math.hypot(best.x - h.x, best.y - h.y) || 1; return { ax: (best.x - h.x) / d, ay: (best.y - h.y) / d }; }
    return { ax: h.ax, ay: h.ay };
  }

  /** Dragonkin: POOF, a baby dragon. Its own buttons come straight away. */
  private becomeDragon(h: HeroState, slot: number, ev: SimEvent[]) {
    h.dragon = DRAGON_TIME; h.inv = Math.max(h.inv, 0.8);
    for (let k = 0; k < 4; k++) h.cd[k] = 0;
    h.cd[slot] = 0.6;                                              // a moment before you can change back
    ev.push({ k: 'atk', id: h.id, ab: 'dragon', ax: 0, ay: 0 });
  }
  private undragon(h: HeroState, ev: SimEvent[]) {
    h.dragon = 0;
    for (let k = 0; k < 4; k++) h.cd[k] = 0;
    const slot = h.gearPowers.findIndex(g => (g.id as string) === 'dragon');
    if (slot >= 0) h.cd[4 + slot] = DRAGON_RECHARGE * Math.max(0.45, 1 - 0.12 * h.stats.haste);
    // landed over a pit or a river? hop to the nearest dry ground
    if (h.flyT <= 0 && blocked(this.room, h.x, h.y, HERO_R, false, h.kind === 'mermaid')) { const f = freeSpot(this.room, h.x, h.y); h.x = f.x; h.y = f.y; }
    ev.push({ k: 'atk', id: h.id, ab: 'undragon', ax: 0, ay: 0 });
  }

  /** Landing from a broom or carpet (time's up, or pressed again): onto solid ground, and the button recharges. */
  private land(h: HeroState, ev: SimEvent[]) {
    h.flyT = 0;
    const slot = h.gearPowers.findIndex(g => g.id === 'fly');
    if (slot >= 0) h.cd[4 + slot] = FLY_RECHARGE * Math.max(0.45, 1 - 0.12 * h.stats.haste);
    if (h.dragon <= 0 && blocked(this.room, h.x, h.y, HERO_R, false, h.kind === 'mermaid')) { const f = freeSpot(this.room, h.x, h.y); h.x = f.x; h.y = f.y; }
    ev.push({ k: 'atk', id: h.id, ab: 'land', ax: 0, ay: 0 });
  }

  /** Hit strength: base + power, pumped up while berserk, weedy while scrawny (never below 1). */
  private dmg(h: HeroState, base: number) { return Math.max(1, base + h.stats.power + (h.berserk > 0 ? 2 : 0) - (h.scrawny > 0 ? 1 : 0)); }

  private use(h: HeroState, id: AbilityId, ev: SimEvent[]) {
    const melee = ['sword', 'bonk', 'bash', 'frost', 'smite', 'chop', 'stab', 'yoink', 'breath', 'chomp'].includes(id);
    const { ax, ay } = this.aimAt(h, melee ? 2.8 : 8);
    if (Math.abs(ax) > 0.2) h.face = ax < 0 ? -1 : 1;
    // Basic swings hop you toward a monster that's just out of reach, so they land (much easier to aim).
    if (['sword', 'bonk', 'smite', 'chop', 'stab', 'chomp'].includes(id) && !h.dash) {
      let near = Infinity;
      for (const m of this.monsters) if (m.hp > 0 && m.kind !== 'chicken') {
        const dx = m.x - h.x, dy = m.y - h.y, d = Math.hypot(dx, dy);
        if (d > 0.01 && (dx * ax + dy * ay) / d > 0.8) near = Math.min(near, d);
      }
      if (near > 1.05 && near < 2.8) { const v = Math.min(9, (near - 0.9) / 0.14); h.dash = { t: 0.14, vx: ax * v, vy: ay * v }; }
    }
    ev.push({ k: 'atk', id: h.id, ab: id, ax: Math.round(ax * 100) / 100, ay: Math.round(ay * 100) / 100 });
    switch (id) {
      case 'sword': this.arc(h, ax, ay, 1.6, 85, 2 + h.stats.power, 0.7, 0, ev); break;
      case 'bonk': this.arc(h, ax, ay, 1.45, 75, 1 + h.stats.power, 0.6, 0, ev); break;
      case 'frost': this.arc(h, ax, ay, 2.6, 45, 1 + h.stats.power, 0.2, 2.2, ev); break;
      case 'bash':
        h.dash = { t: 0.2, vx: ax * 9, vy: ay * 9 }; h.inv = Math.max(h.inv, 0.3);
        this.arc(h, ax, ay, 2.0, 35, 1 + h.stats.power, 1.4, 0.8, ev);
        break;
      case 'dash': h.dash = { t: 0.2, vx: ax * 12, vy: ay * 12 }; h.inv = Math.max(h.inv, 0.35); break;
      case 'bow': this.shoot(h, 'arrow', ax, ay, 11, 0.8); break;
      case 'missile': this.shoot(h, 'missile', ax, ay, 8, 0.9); break;
      case 'fireball': this.shoot(h, 'fireball', ax, ay, 6, 1.1); break;
      case 'blink': {
        let best = { x: h.x, y: h.y };
        for (let d = 0.5; d <= 3; d += 0.25) {
          const x = h.x + ax * d, y = h.y + ay * d;
          if (!blocked(this.room, x, y, HERO_R)) best = { x, y };
        }
        h.x = best.x; h.y = best.y; h.inv = Math.max(h.inv, 0.4);
        break;
      }
      case 'heal':
        for (const o of this.heroes.values()) if (Math.hypot(o.x - h.x, o.y - h.y) < 3) {
          if (o.ghost) { o.ghost = false; o.hp = 2; o.inv = 1; ev.push({ k: 'rev', id: o.id }); }
          else o.hp = Math.min(o.maxHp, o.hp + 2);
          ev.push({ k: 'heal', id: o.id });
        }
        break;
      case 'bubble':
        for (const o of this.heroes.values()) if (!o.ghost && Math.hypot(o.x - h.x, o.y - h.y) < 2.6) o.shield = 3;
        break;
      // Paladin.
      case 'smite': this.arc(h, ax, ay, 1.65, 85, this.dmg(h, 2), 0.9, 0, ev); break;
      case 'rally':
        for (const o of this.heroes.values()) if (!o.ghost && Math.hypot(o.x - h.x, o.y - h.y) < 3.5) { o.shield = Math.max(o.shield, 2.5); o.hp = Math.min(o.maxHp, o.hp + 1); }
        break;
      case 'dazzle':
        for (const m of this.monsters) if (m.hp > 0 && Math.hypot(m.x - h.x, m.y - h.y) < 2.8) { m.frozen = Math.max(m.frozen, m.boss ? 0.6 : 1.4); if (m.state === 'disguised') m.state = 'chase'; }
        break;
      // Barbarian.
      case 'chop': this.arc(h, ax, ay, 1.65, 90, this.dmg(h, 2), 1.0, 0, ev); break;
      case 'berserk': h.berserk = 5; h.scrawny = 0; h.inv = Math.max(h.inv, 0.5); break;
      // Thief.
      case 'stab': this.arc(h, ax, ay, 1.3, 65, this.dmg(h, 1), 0.3, 0, ev); break;
      case 'vanish': h.vanish = 3; h.inv = Math.max(h.inv, 0.5); break;
      case 'toss': this.shoot(h, 'arrow', ax, ay, 12, 0.6); break;
      case 'yoink': {
        let best: MonsterState | null = null, bd = 1.4;
        for (const m of this.monsters) if (m.hp > 0 && m.kind !== 'chicken' && m.state !== 'disguised') { const d = Math.hypot(m.x - h.x, m.y - h.y); if (d < bd) { bd = d; best = m; } }
        if (best) { const coins = 2 + Math.floor(this.r() * 4); ev.push({ k: 'yoink', id: h.id, i: best.i, coins, to: this.give(coins, h) }); }
        break;
      }
      // Dragonkin.
      case 'breath': if (h.dragon > 0) this.arc(h, ax, ay, 4.2, 42, this.dmg(h, 3), 1.2, 0, ev); else this.arc(h, ax, ay, 2.6, 35, this.dmg(h, 1), 0.4, 0, ev); break;
      // Baby dragon.
      case 'chomp': this.arc(h, ax, ay, 1.5, 80, this.dmg(h, 2), 0.6, 0, ev); break;
      case 'tailspin': h.inv = Math.max(h.inv, 0.5); this.arc(h, 1, 0, 2.3, 180, this.dmg(h, 2), 2.4, 0.4, ev); break;
      case 'roar':
        for (const m of this.monsters) if (m.hp > 0 && Math.hypot(m.x - h.x, m.y - h.y) < 3.5) {
          m.frozen = Math.max(m.frozen, m.boss ? 0.5 : 1.2); if (m.state === 'disguised') m.state = 'chase';
          const d = Math.hypot(m.x - h.x, m.y - h.y) || 1; m.kx = (m.x - h.x) / d * 3; m.ky = (m.y - h.y) / d * 3;
        }
        for (const o of this.heroes.values()) if (!o.ghost && Math.hypot(o.x - h.x, o.y - h.y) < 3.5) o.shield = Math.max(o.shield, 1.5);
        break;
      // Gear buttons.
      case 'stomp': this.arc(h, 1, 0, 2.2, 180, 1, 1.8, 1.2, ev); break;          // all around: knock back and daze
      case 'whirl': h.dash = { t: 0.25, vx: ax * 8, vy: ay * 8 }; h.inv = Math.max(h.inv, 0.3); this.arc(h, 1, 0, 1.5, 180, 1 + h.stats.power, 1, 0, ev); break;
      case 'flamering':
        ev.push({ k: 'boom', x: Math.round(h.x * 100) / 100, y: Math.round(h.y * 100) / 100 });
        this.arc(h, 1, 0, 2.4, 180, 2 + h.stats.power, 1.5, 0, ev);
        break;
      case 'moonshot': this.shoot(h, 'missile', ax, ay, 10, 1.0); break;
      case 'squeak':
        for (const m of this.monsters) if (m.hp > 0 && !m.boss && Math.hypot(m.x - h.x, m.y - h.y) < 4) { m.state = 'flee'; m.life = 2.5; }
        break;
    }
  }

  /** Hits monsters and breakables in a cone in front of a hero. */
  private arc(h: HeroState, ax: number, ay: number, reach: number, halfAngle: number, dmg: number, push: number, freeze: number, ev: SimEvent[]) {
    const cos = Math.cos(halfAngle * Math.PI / 180);
    const inCone = (x: number, y: number, extra = 0) => {
      const dx = x - h.x, dy = y - h.y, d = Math.hypot(dx, dy);
      return d < reach + extra && (d < 0.45 || (dx * ax + dy * ay) / d >= cos);
    };
    for (const m of this.monsters) if (m.hp > 0 && inCone(m.x, m.y, m.boss ? 0.4 : 0.15)) this.damage(m, dmg, h, ax * push, ay * push, freeze, ev);
    this.room.levers.forEach((l, i) => { if (inCone(l.x + 0.5, l.y + 0.5, 0.3)) this.flipLever(i, ev); });
    for (const o of this.heroes.values()) if (o !== h && o.frozen > 0 && inCone(o.x, o.y, 0.2)) {     // whack a frozen friend free
      o.frozen -= 1; if (o.frozen <= 0) { o.frozen = 0; ev.push({ k: 'unfreeze', id: o.id }); }
    }
    this.room.props.forEach((p, i) => { if (inCone(p.x, p.y, 0.2)) this.hitProp(i, h, ev); });
  }

  private shoot(h: HeroState, kind: Projectile['kind'], ax: number, ay: number, speed: number, life: number) {
    this.projectiles.push({ id: this.nextProj++ & 0xffff, kind, x: h.x + ax * 0.4, y: h.y - 0.2 + ay * 0.4, vx: ax * speed, vy: ay * speed, owner: h.id, life });
  }

  private stepProjectiles(ev: SimEvent[]) {
    const keep: Projectile[] = [];
    for (const p of this.projectiles) {
      p.life -= this.dt;
      if (MONSTER_SHOTS.has(p.kind)) {                               // a monster's shot: straight on, hurts heroes
        const wall = moveBody(this.room, p, p.vx * this.dt, p.vy * this.dt, 0.08, true);
        let hit = wall || p.life <= 0;
        if (!hit) for (const h of this.heroes.values()) {
          if (h.ghost || Math.hypot(h.x - p.x, h.y - 0.2 - p.y) > 0.42) continue;
          this.hurt(h, p.dmg ?? 1, p.vx, p.vy, ev); hit = true; break;
        }
        if (p.kind === 'goo' && hit && !wall) for (const h of this.heroes.values()) if (Math.hypot(h.x - p.x, h.y - p.y) < 0.8) h.slow = Math.max(h.slow, 1.5);   // sticky
        if (!hit) keep.push(p);
        continue;
      }
      {                                // a homing curve: strong for magic, a gentle nudge for arrows and fireballs
        const pull = p.kind === 'missile' ? 0.25 : 0.12, reach = p.kind === 'missile' ? 4 : 2.5;
        let best: MonsterState | null = null, bd = reach;
        for (const m of this.monsters) if (m.hp > 0 && m.kind !== 'chicken' && m.state !== 'disguised') {
          const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy);
          if (d < bd && (dx * p.vx + dy * p.vy) > 0) { bd = d; best = m; }        // only ones still ahead of it
        }
        if (best) {
          const sp = Math.hypot(p.vx, p.vy), d = Math.hypot(best.x - p.x, best.y - p.y) || 1;
          p.vx += ((best.x - p.x) / d * sp - p.vx) * pull; p.vy += ((best.y - p.y) / d * sp - p.vy) * pull;
        }
      }
      const owner = this.heroes.get(p.owner);
      const hitWall = moveBody(this.room, p, p.vx * this.dt, p.vy * this.dt, 0.08, true);
      let hit = hitWall || p.life <= 0;
      if (!hit) for (const m of this.monsters) {
        if (m.hp > 0 && Math.hypot(m.x - p.x, m.y - 0.2 - p.y) < (m.boss ? 0.85 : 0.62)) {
          if (p.kind !== 'fireball' && owner) this.damage(m, 1 + owner.stats.power, owner, p.vx * 0.05, p.vy * 0.05, 0, ev);
          hit = true; break;
        }
      }
      if (!hit && owner) this.room.levers.forEach((l, i) => {
        if (!hit && Math.abs(l.x + 0.5 - p.x) < 0.5 && Math.abs(l.y + 0.5 - p.y) < 0.5) { this.flipLever(i, ev); hit = true; }
      });
      if (!hit && owner) this.room.props.forEach((pr, i) => {
        if (!hit && this.propHp[i] > 0 && !this.room.gone!.has(i) && Math.abs(pr.x - p.x) < 0.5 && Math.abs(pr.y - p.y) < 0.5) {
          if (p.kind !== 'fireball') this.hitProp(i, owner, ev); hit = true;
        }
      });
      if (hit && p.kind === 'fireball' && owner) {
        ev.push({ k: 'boom', x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
        for (const m of this.monsters) if (m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) < 1.7) {
          const d = Math.hypot(m.x - p.x, m.y - p.y) || 1;
          this.damage(m, 3 + owner.stats.power, owner, (m.x - p.x) / d, (m.y - p.y) / d, 0, ev);
        }
        this.room.props.forEach((pr, i) => { if (Math.hypot(pr.x - p.x, pr.y - p.y) < 1.7) this.hitProp(i, owner, ev); });
      }
      if (!hit) keep.push(p);
    }
    this.projectiles = keep;
  }

  private damage(m: MonsterState, dmg: number, by: HeroState, kx: number, ky: number, freeze: number, ev: SimEvent[]) {
    if (m.kind === 'chicken') {
      if (m.state !== 'flee') { m.state = 'flee'; m.life = 3; ev.push({ k: 'bawk', i: m.i }); }
      m.kx += kx; m.ky += ky;
      return;
    }
    if (m.state === 'disguised') { m.state = 'chase'; ev.push({ k: 'mimic', i: m.i }); }
    m.hp -= dmg; m.hitT = 0.2;
    const heavy = m.boss ? 0.35 : 1;
    m.kx += kx * 4 * heavy; m.ky += ky * 4 * heavy;
    if (freeze) m.frozen = Math.max(m.frozen, freeze * (m.boss ? 0.5 : 1));
    if (m.state === 'wander') m.state = 'chase';
    if (m.state === 'windup' && !m.boss) { m.state = 'recover'; m.t = 0.3; }      // a good hit interrupts
    ev.push({ k: 'hit', i: m.i, d: dmg });
    if (m.boss && m.hp > 0) {
      if (!m.angry && m.hp <= m.maxHp / 2) { m.angry = true; ev.push({ k: 'angry', i: m.i }); }
      // At two-thirds and one-third health a boss calls for help (two of its own kind, not bosses).
      if ((m.calls === 0 && m.hp <= m.maxHp * 2 / 3) || (m.calls === 1 && m.hp <= m.maxHp / 3)) {
        m.calls++;
        const kind = m.kind === 'mimic' ? 'kobold' : m.kind;
        for (let k = 0; k < 2; k++) {
          const a = this.r() * Math.PI * 2;
          const f = freeSpot(this.room, m.x + Math.cos(a) * 1.3, m.y + Math.sin(a) * 1.3, 0.3);
          const h = this.spawn(kind, f.x, f.y); h.state = 'chase'; h.t = 0.4;
        }
        ev.push({ k: 'summon', i: m.i });
      }
    }
    if (m.hp <= 0) {
      by.bonks++;
      const coins = m.tiny ? 6 : STATS[m.kind].coins * (m.boss ? 8 : RANK[m.rank].coins);
      ev.push({ k: 'defeat', i: m.i, x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100, coins, to: this.give(coins, by), by: by.id,
        say: m.kind === 'mimic' ? 'Chomp... nooo!' : SILLY_DEFEAT[Math.floor(this.r() * SILLY_DEFEAT.length)] });
      if (m.kind === 'mimic') ev.push({ k: 'loot', id: by.id, item: randomItem(this.r).id });      // mimics are full of treasure
    }
  }

  /** Hands out coins: shared between everyone, or to the hero who earned them. Returns who got some. */
  private give(coins: number, by: HeroState): string[] {
    const hs = [...this.heroes.values()];
    if (!this.opts.shared || hs.length < 2) { by.gold += coins; return [by.id]; }
    const each = Math.floor(coins / hs.length);
    let rest = coins - each * hs.length;
    for (const h of hs) h.gold += each;
    by.gold += rest; rest = 0;
    return hs.map(h => h.id);
  }

  private hitProp(i: number, h: HeroState, ev: SimEvent[]) {
    const p = this.room.props[i];
    if (p.kind === 'chest') { if (!this.opened.has(i)) this.openChest(i, h, ev); return; }
    if (this.propHp[i] <= 0 || this.room.gone!.has(i)) return;
    if (--this.propHp[i] > 0) { ev.push({ k: 'hit', i: -1 - i, d: 1 }); return; }
    this.room.gone!.add(i);
    h.smashes++;
    if (i === this.room.keyProp) ev.push({ k: 'loot', id: h.id, item: this.room.card.theme === 'forest' ? 'key' : 'gold-key' });
    else if (p.loot === 'gear') ev.push({ k: 'loot', id: h.id, item: randomItem(this.r).id });
    else if (p.loot === 'pocket') ev.push({ k: 'loot', id: h.id, item: POCKET_ITEMS[Math.floor(this.r() * POCKET_ITEMS.length)].id });
    const roll = p.loot && p.loot !== 'coins' ? 1 : this.r();          // loot chosen by the map maker: no random surprise as well
    let surprise = '', coins = 1 + Math.floor(this.r() * 3);
    if (roll < 0.08) { surprise = 'goblin'; const g = this.spawn('goblin', p.x, p.y, { tiny: true, flee: true }); g.t = 0; }
    else if (roll < 0.14) { surprise = 'chicken'; this.spawn('chicken', p.x, p.y); }
    else if (roll < 0.19) { surprise = 'shower'; coins = 15; }
    else if (roll < 0.22) {                   // a hat in a barrel!
      surprise = 'hat';
      const hats = ITEMS.filter(it => it.slot === 'hat' && !it.rare);
      ev.push({ k: 'loot', id: h.id, item: hats[Math.floor(this.r() * hats.length)].id });
    }
    else if (roll < 0.27) { surprise = 'snack'; ev.push({ k: 'loot', id: h.id, item: this.r() < 0.5 ? 'apple' : 'cheese' }); }
    ev.push({ k: 'smash', p: i, coins, to: this.give(coins, h), by: h.id, surprise });
  }

  private openChest(i: number, h: HeroState, ev: SimEvent[]) {
    this.opened.add(i);
    const loot = this.room.props[i].loot;
    const coins = loot === 'coins' ? 30 + Math.floor(this.r() * 21) : 10 + Math.floor(this.r() * 11);
    ev.push({ k: 'chest', p: i, coins, to: this.give(coins, h), by: h.id });
    if (loot === 'key' || i === this.room.keyProp) { ev.push({ k: 'loot', id: h.id, item: this.room.card.theme === 'forest' ? 'key' : 'gold-key' }); return; }
    const roll = loot === 'gear' ? 0 : loot === 'pocket' ? 0.5 : loot === 'coins' ? 1 : this.r();
    if (roll < 0.45) ev.push({ k: 'loot', id: h.id, item: randomItem(this.r).id });                  // gear!
    else if (roll < 0.75) ev.push({ k: 'loot', id: h.id, item: POCKET_ITEMS[Math.floor(this.r() * POCKET_ITEMS.length)].id });
  }

  private stepMonster(m: MonsterState, ev: SimEvent[]) {
    const base = STATS[m.kind], rk = RANK[m.rank];
    const st = { ...base, speed: base.speed * rk.speed, windup: base.windup * rk.windup };
    m.hitT = Math.max(0, m.hitT - this.dt);
    const R = m.boss ? 0.45 : 0.3;
    if (m.kx || m.ky) {
      moveBody(this.room, m, m.kx * this.dt, m.ky * this.dt, R, m.kind === 'bat');
      m.kx *= 0.75; m.ky *= 0.75;
      if (Math.abs(m.kx) + Math.abs(m.ky) < 0.05) m.kx = m.ky = 0;
    }
    if (m.frozen > 0) { m.frozen -= this.dt; return; }
    if (m.state === 'disguised') {                     // a mimic pretending to be a chest, until someone gets close
      for (const h of this.heroes.values()) if (!h.ghost && Math.hypot(h.x - m.x, h.y - m.y) < 1.25) { m.state = 'chase'; ev.push({ k: 'mimic', i: m.i }); break; }
      return;
    }

    // Runaways (tiny goblins) and startled chickens.
    if (m.state === 'flee') {
      m.life -= this.dt;
      const near = this.nearestHero(m, 99);
      let dx = this.r() - 0.5, dy = this.r() - 0.5;
      if (near) { const d = Math.hypot(m.x - near.x, m.y - near.y) || 1; dx = (m.x - near.x) / d + dx * 0.6; dy = (m.y - near.y) / d + dy * 0.6; }
      const l = Math.hypot(dx, dy) || 1;
      moveBody(this.room, m, dx / l * st.speed * 1.2 * this.dt, dy / l * st.speed * 1.2 * this.dt, R, m.kind === 'bat');
      if (Math.abs(dx) > 0.1) m.face = dx < 0 ? -1 : 1;
      if (m.life <= 0) {
        if (m.tiny) { m.hp = 0; ev.push({ k: 'escape', i: m.i }); }      // runaway goblins vanish
        else { m.state = m.kind === 'chicken' ? 'wander' : 'chase'; m.life = 1e9; }
      }
      return;
    }

    const target = m.kind === 'chicken' ? null : this.nearestHero(m, m.state === 'wander' ? 6.5 : m.boss ? 30 : 11);
    const fly = m.kind === 'bat';
    if (m.state === 'wander') {
      if (target) { m.state = 'chase'; return; }
      if (m.t > 0) { m.t -= this.dt; return; }
      const dx = m.tx - m.x, dy = m.ty - m.y, d = Math.hypot(dx, dy);
      if (d < 0.1) {
        m.t = 0.5 + this.r() * 2;
        const a = this.r() * Math.PI * 2, dist = 0.5 + this.r() * 2;
        m.tx = m.x + Math.cos(a) * dist; m.ty = m.y + Math.sin(a) * dist;
        return;
      }
      const sp = st.speed * 0.6 * this.dt;
      if (moveBody(this.room, m, (dx / d) * Math.min(sp, d), (dy / d) * Math.min(sp, d), R, fly)) { m.tx = m.x; m.ty = m.y; }
      if (Math.abs(dx) > 0.05) m.face = dx < 0 ? -1 : 1;
      return;
    }
    if (m.state === 'charge') { this.stepCharge(m, R, ev); return; }
    if (!target) { m.state = 'wander'; m.t = 1; m.tx = m.x; m.ty = m.y; return; }
    const dx = target.x - m.x, dy = target.y - m.y, d = Math.hypot(dx, dy) || 1;
    if (Math.abs(dx) > 0.05) m.face = dx < 0 ? -1 : 1;
    const range = st.range + (m.boss ? 0.45 : 0);
    const quick = m.angry ? 0.7 : 1;
    if (m.boss) this.bossTimers(m);
    m.shotT -= this.dt;
    if (m.state === 'chase') {
      const sees = this.clear(m.x, m.y, target.x, target.y, true);      // a shot could get there (over pits and water)
      const path = this.steer(m, target, fly);
      // A boss picks its move: slam up close, charge from a distance, a ring of magic when it can't reach you.
      if (m.boss && m.hp > 0) {
        if (d < range + 0.5) { this.windup(m, 1, 0.85 * quick); return; }
        if (m.chargeT <= 0 && d > 2.5 && d < 8 && this.clear(m.x, m.y, target.x, target.y, fly)) {
          m.cx = dx / d; m.cy = dy / d; m.chargeT = (m.angry ? 4.5 : 6.5) + 3 * (1 - this.level); this.windup(m, 2, 0.75 * quick); ev.push({ k: 'charge', i: m.i }); return;
        }
        if (m.shotT <= 0 && sees && (d > 3 || !path)) { m.shotT = (m.angry ? 3.5 : 5.5) + 2.5 * (1 - this.level); this.windup(m, 3, 0.8 * quick); ev.push({ k: 'volley', i: m.i }); return; }
      } else if (m.ranged) {
        const rg = RANGED[m.kind]!;
        if (sees && d <= rg.reach) {
          if (m.shotT <= 0) { this.windup(m, 4, rg.windup); return; }
          if (d < 2.3) {                                              // too close: back off a little
            const away = 0.75 * st.speed * this.dt;
            moveBody(this.room, m, -dx / d * away, -dy / d * away, R, fly);
          } else {                                                    // else sidestep, so it's harder to hit
            const side = Math.sin(this.tick * 0.05 + m.i * 2) * 0.35 * st.speed * this.dt;
            moveBody(this.room, m, -dy / d * side, dx / d * side, R, fly);
          }
          this.watchStuck(m, false, target, fly, ev);
          return;
        }
      } else if (d < range) { this.windup(m, 0, st.windup * (m.boss ? 1.4 : 1)); return; }
      if (!path) {                                                   // no way to walk to anyone: wait (a shooter still shoots)
        if (!m.boss && !m.ranged) { m.state = 'wander'; m.t = 1.5; m.tx = m.x; m.ty = m.y; }
        else if (!sees) this.watchStuck(m, true, target, fly, ev);   // shut in, can't even see anyone: pop out
        return;
      }
      let sp = st.speed * (m.boss ? (m.angry ? 1.15 : 0.9) : 1);
      if (m.kind === 'slime') sp *= (Math.sin(this.tick * 0.5 + m.i) > 0 ? 1.8 : 0.1);   // hop, hop
      let vx = path.x, vy = path.y;
      if (fly && path.direct) { vx += Math.sin(this.tick * 0.7 + m.i * 3) * 0.9; vy += Math.cos(this.tick * 0.6 + m.i) * 0.9; }
      const l = Math.hypot(vx, vy) || 1;
      if (moveBody(this.room, m, vx / l * sp * this.dt, vy / l * sp * this.dt, R, fly)) {
        if (path.direct) moveBody(this.room, m, -vy / l * sp * this.dt * (m.i % 2 ? 1 : -1), vx / l * sp * this.dt * (m.i % 2 ? 1 : -1), R, fly);   // slide along it
        else {                                                         // caught on a corner: line up with our square first
          const cx = Math.floor(m.x) + 0.5 - m.x, cy = Math.floor(m.y) + 0.5 - m.y, cl = Math.hypot(cx, cy);
          if (cl > 0.02) moveBody(this.room, m, cx / cl * Math.min(cl, sp * this.dt), cy / cl * Math.min(cl, sp * this.dt), R, fly);
        }
      }
      this.watchStuck(m, true, target, fly, ev);
    } else if (m.state === 'windup') {
      m.t -= this.dt;
      if (m.t <= 0) this.strike(m, target, d, dx, dy, range, ev);
    } else if (m.state === 'recover') {
      m.t -= this.dt;
      if (m.t <= 0) m.state = 'chase';
    }
  }

  private windup(m: MonsterState, atk: number, t: number) { m.state = 'windup'; m.atk = atk; m.t = t; }

  /** The end of a windup: the hit, the slam, the charge, the volley or the shot. */
  private strike(m: MonsterState, target: HeroState, d: number, dx: number, dy: number, range: number, ev: SimEvent[]) {
    m.state = 'recover'; m.t = m.boss ? (m.angry ? 0.45 : 0.7) : 0.7;
    switch (m.atk) {
      case 0:                                                        // a swing
        if (d < range + 0.35) this.hurt(target, m.boss ? 2 : RANK[m.rank].dmg, dx / d, dy / d, ev);
        break;
      case 1: {                                                      // a boss slam: everyone close by
        const r = 1.9 + (m.angry ? 0.4 : 0);
        ev.push({ k: 'slam', i: m.i, x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100, r });
        for (const h of this.heroes.values()) { const hd = Math.hypot(h.x - m.x, h.y - m.y); if (hd < r) this.hurt(h, hd < range + 0.3 ? 2 : 1, h.x - m.x, h.y - m.y, ev); }
        break;
      }
      case 2: m.state = 'charge'; m.t = 0.6; m.hitBy.clear(); break;
      case 3: {                                                      // a boss volley: a ring of magic, and one right at you
        const n = (m.angry ? 10 : 6) + Math.round(this.level * 2), off = this.r() * Math.PI;
        for (let k = 0; k < n; k++) { const a = off + k / n * Math.PI * 2; this.mShoot(m, 'orb', Math.cos(a), Math.sin(a), 4.2, 1); }
        this.mShoot(m, 'orb', dx / d, dy / d, 5.5, 1);
        ev.push({ k: 'shoot', i: m.i, p: 'orb' });
        break;
      }
      case 4: {                                                      // a shot, straight at where you are now
        const rg = RANGED[m.kind]!;
        this.mShoot(m, rg.shot, dx / d, dy / d, rg.speed, RANK[m.rank].dmg);
        ev.push({ k: 'shoot', i: m.i, p: rg.shot });
        m.shotT = 1.6 + this.r() * 0.9; m.t = 0.35;
        break;
      }
    }
  }
  private mShoot(m: MonsterState, kind: ProjKind, ux: number, uy: number, speed: number, dmg: number) {
    this.projectiles.push({ id: this.nextProj++ & 0xffff, kind, x: m.x + ux * 0.4, y: m.y - 0.2 + uy * 0.3, vx: ux * speed, vy: uy * speed, owner: 'm:' + m.i, life: 2.2, dmg });
  }
  /** A boss charging in a straight line: hurts whoever it runs into, stops at a wall. */
  private stepCharge(m: MonsterState, R: number, ev: SimEvent[]) {
    m.t -= this.dt;
    const sp = STATS[m.kind].speed * (m.angry ? 4.6 : 4);
    const hitWall = moveBody(this.room, m, m.cx * sp * this.dt, m.cy * sp * this.dt, R, m.kind === 'bat');
    for (const h of this.heroes.values()) if (!m.hitBy.has(h.id) && Math.hypot(h.x - m.x, h.y - m.y) < R + 0.45) { m.hitBy.add(h.id); this.hurt(h, 2, m.cx, m.cy, ev); }
    if (hitWall || m.t <= 0) { m.state = 'recover'; m.t = hitWall ? 1.1 : 0.6; }          // bonk: a moment to hit back
  }
  /** A boss's clocks, and what happens at half, two-thirds and one-third health. */
  private bossTimers(m: MonsterState) {
    m.chargeT -= this.dt;
  }

  /** Walks the room from each hero outwards (cached a moment), so monsters find their way round walls, pits and
   *  water instead of walking into them. Returns the way to go, or null if there's no way to that hero. */
  private flows = new Map<string, { tick: number; at: number; dist: Int16Array }>();
  private flowFrom(h: HeroState, fly: boolean) {
    const room = this.room, at = Math.floor(h.y) * room.w + Math.floor(h.x), key = h.id + (fly ? ':f' : '');
    const c = this.flows.get(key);
    if (c && c.at === at && this.tick - c.tick < 12) return c.dist;
    const dist = c?.dist && c.dist.length === room.w * room.h ? c.dist : new Int16Array(room.w * room.h);
    dist.fill(-1);
    const q = new Int32Array(room.w * room.h); let qh = 0, qt = 0;
    if (at >= 0 && at < dist.length) { dist[at] = 0; q[qt++] = at; }
    while (qh < qt) {
      const i = q[qh++], x = i % room.w, y = (i / room.w) | 0;
      for (const [ddx, ddy] of DIRS4) {
        const nx = x + ddx, ny = y + ddy; if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h) continue;
        const j = ny * room.w + nx; if (dist[j] >= 0 || solidAt(room, nx + 0.5, ny + 0.5, fly)) continue;
        dist[j] = dist[i] + 1; q[qt++] = j;
      }
    }
    this.flows.set(key, { tick: this.tick, at, dist });
    return dist;
  }
  private steer(m: MonsterState, h: HeroState, fly: boolean): { x: number; y: number; direct: boolean } | null {
    const dx = h.x - m.x, dy = h.y - m.y, d = Math.hypot(dx, dy) || 1;
    if (d < 3 && this.clear(m.x, m.y, h.x, h.y, fly, m.boss ? 0.42 : 0.28)) return { x: dx / d, y: dy / d, direct: true };
    const dist = this.flowFrom(h, fly), room = this.room;
    const mx = Math.floor(m.x), my = Math.floor(m.y), here = dist[my * room.w + mx];
    if (this.clear(m.x, m.y, h.x, h.y, fly, m.boss ? 0.42 : 0.28) && here >= 0) return { x: dx / d, y: dy / d, direct: true };
    let best = -1, bx = 0, by = 0;
    for (const [ddx, ddy] of DIRS8) {
      const nx = mx + ddx, ny = my + ddy; if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h) continue;
      if (ddx && ddy && (dist[my * room.w + nx] < 0 || dist[ny * room.w + mx] < 0)) continue;     // no cutting corners
      const v = dist[ny * room.w + nx];
      if (v >= 0 && (best < 0 || v < best)) { best = v; bx = nx; by = ny; }
    }
    if (best < 0 || (here >= 0 && best >= here && here > 0)) {
      if (here === 0) return { x: dx / d, y: dy / d, direct: true };
      if (best < 0) return null;
    }
    const tx = bx + 0.5 - m.x, ty = by + 0.5 - m.y, tl = Math.hypot(tx, ty) || 1;
    return { x: tx / tl, y: ty / tl, direct: false };
  }
  /** Nothing solid on the straight line between two points (with a little width either side). */
  private clear(x0: number, y0: number, x1: number, y1: number, fly: boolean, w = 0) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 0.25);
    const px = d ? -(y1 - y0) / d * w : 0, py = d ? (x1 - x0) / d * w : 0;
    for (let k = 1; k < n; k++) {
      const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n;
      if (solidAt(this.room, x, y, fly) || (w && (solidAt(this.room, x + px, y + py, fly) || solidAt(this.room, x - px, y - py, fly)))) return false;
    }
    return true;
  }
  /** A monster trying to go somewhere but not getting anywhere: a boss pops out of it (with a puff of smoke),
   *  a little monster tries another way. */
  private watchStuck(m: MonsterState, moving: boolean, h: HeroState, fly: boolean, ev: SimEvent[]) {
    m.pt += this.dt;
    if (m.pt < 0.75) return;
    const moved = Math.hypot(m.x - m.px, m.y - m.py);
    m.pt = 0; m.px = m.x; m.py = m.y;
    if (!moving || moved > 0.3) { m.stuckT = 0; return; }
    m.stuckT += 0.75;
    if (m.stuckT < (m.boss ? 1.5 : 3)) return;
    m.stuckT = 0;
    // Walk a few steps along the way to the hero, and appear there.
    const dist = this.flowFrom(h, fly), room = this.room;
    let x = Math.floor(m.x), y = Math.floor(m.y);
    for (let step = 0; step < 4; step++) {
      let best = dist[y * room.w + x], bx = x, by = y;
      for (const [ddx, ddy] of DIRS4) { const nx = x + ddx, ny = y + ddy; const v = dist[ny * room.w + nx]; if (v >= 0 && (best < 0 || v < best)) { best = v; bx = nx; by = ny; } }
      if (bx === x && by === y) break;
      x = bx; y = by;
    }
    if (dist[y * room.w + x] < 0) { const s = room.spawns[0]; x = Math.floor(s.x); y = Math.floor(s.y); }      // lost: back towards the heroes' way in
    const f = freeSpot(room, x + 0.5, y + 0.5, m.boss ? 0.45 : 0.3);
    if (m.boss) ev.push({ k: 'blink', i: m.i, x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100, x2: Math.round(f.x * 100) / 100, y2: Math.round(f.y * 100) / 100 });
    m.x = f.x; m.y = f.y; m.px = m.x; m.py = m.y;
  }

  private nearestHero(m: MonsterState, within: number) {
    let best: HeroState | null = null, bd = within;
    for (const h of this.heroes.values()) {
      if (h.ghost || h.vanish > 0) continue;
      const d = Math.hypot(h.x - m.x, h.y - m.y) * (m.state === 'wander' ? 1 + 0.6 * h.stats.sneak : 1);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  private hurt(h: HeroState, dmg: number, kx: number, ky: number, ev: SimEvent[]) {
    if (h.ghost || h.inv > 0 || h.dash) return;
    if (h.shield > 0) { h.shield = Math.max(0, h.shield - 1); return; }
    h.hp = Math.max(0, h.hp - dmg); h.inv = 1.1;
    const l = Math.hypot(kx, ky) || 1;
    moveBody(this.room, h, kx / l * 0.5, ky / l * 0.5, HERO_R);
    ev.push({ k: 'hurt', id: h.id });
    if (h.hp <= 0) { h.ghost = true; h.revive = 0; ev.push({ k: 'ko', id: h.id }); }
  }

  private separate() {
    const ms = this.monsters.filter(m => m.hp > 0);
    for (let a = 0; a < ms.length; a++) for (let b = a + 1; b < ms.length; b++) {
      const p = ms[a], q = ms[b], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      const want = (p.boss || q.boss) ? 0.9 : 0.6;
      if (d > 0 && d < want) {
        const push = (want - d) / 2 * 0.5;
        moveBody(this.room, p, -dx / d * push, -dy / d * push, 0.3);
        moveBody(this.room, q, dx / d * push, dy / d * push, 0.3);
      }
    }
  }

  // ---------------------------------------------------------------- puzzles

  private flipLever(i: number, ev: SimEvent[]) {
    if (this.levers[i]) return;
    this.levers[i] = true;
    ev.push({ k: 'lever', l: i });
    if (this.room.wired) { const t = this.room.wired.things.filter(x => x.kind === 'lever')[i]; if (t) this.fire(t.id, ev); }
    if (this.levers.length && this.levers.every(Boolean)) this.openGate();
  }

  /** Walking into a block for a moment shoves it one tile, if there's room. */
  private pushBlocks(h: HeroState, inp: Input, before: { x: number; y: number }, ev: SimEvent[]) {
    if (!this.room.blocks.length) return;
    const dx = Math.abs(inp.mx) > 0.6 ? Math.sign(inp.mx) : 0, dy = Math.abs(inp.my) > 0.6 && !dx ? Math.sign(inp.my) : 0;
    const pushing = (dx || dy) && Math.hypot(h.x - before.x, h.y - before.y) < 0.02;
    const bi = pushing ? this.room.blocks.findIndex(b => Math.floor(h.x + dx * (HERO_R + 0.35)) === b.x && Math.floor(h.y + dy * (HERO_R + 0.35)) === b.y) : -1;
    if (bi < 0) { h.pushT = 0; return; }
    h.pushT += this.dt;
    if (h.pushT < 0.3) return;
    h.pushT = 0;
    const b = this.room.blocks[bi], nx = b.x + dx, ny = b.y + dy;
    const t = this.room.tiles[ny * this.room.w + nx];
    if (t !== T.Floor) return;
    if (this.room.blocks.some(o => o.x === nx && o.y === ny)) return;
    if (this.room.props.some((p, i) => p.solid && !this.room.gone!.has(i) && Math.floor(p.x) === nx && Math.floor(p.y) === ny)) return;
    if (this.monsters.some(m => m.hp > 0 && Math.floor(m.x) === nx && Math.floor(m.y) === ny)) return;
    b.x = nx; b.y = ny;
    ev.push({ k: 'push', b: bi });
  }

  /** Bumping a locked gate: the GM's device checks pockets for a key (see the session). */
  private tryGate(h: HeroState, inp: Input, ev: SimEvent[]) {
    const g = this.room.gate;
    if (!g || this.room.gateOpen || this.room.card.puzzle?.kind !== 'key' || h.lockedT > 0) return;
    if (Math.abs(h.x - (g.x - 0.5)) < 0.45 && Math.abs(h.y - (g.y + 0.5)) < 0.6 && inp.mx > 0.5) { h.lockedT = 1.5; ev.push({ k: 'locked', id: h.id }); }
  }

  private stepPuzzle(ev: SimEvent[]) {
    const r = this.room;
    if (!r.gate || r.gateOpen || !r.plates.length) return;
    let on = 0;
    for (const p of r.plates) {
      const held = r.blocks.some(b => b.x === p.x && b.y === p.y)
        || [...this.heroes.values()].some(h => !h.ghost && Math.floor(h.x) === p.x && Math.floor(h.y) === p.y);
      if (held) on++;
    }
    if (on !== this.lastPlates) { this.lastPlates = on; ev.push({ k: 'plate', on, of: r.plates.length }); }
    // All plates held together for a moment opens the gate for good (teamwork!).
    this.platesHeldT = on === r.plates.length ? this.platesHeldT + this.dt : 0;
    if (this.platesHeldT > 0.8) this.openGate();
  }

  // ---------------------------------------------------------------- traps: click... uh-oh...

  private stepTraps(ev: SimEvent[]) {
    const r = this.room;
    for (const h of this.heroes.values()) {
      if (h.ghost || h.dash || h.dragon > 0 || h.flyT > 0) continue;   // flyers don't touch the floor
      r.traps.forEach((t, i) => {
        if (this.trapsFired[i] || Math.floor(h.x) !== t.x || Math.floor(h.y) !== t.y) return;
        this.trapsFired[i] = true;
        if (h.cls === 'thief') { ev.push({ k: 'disarm', id: h.id, t: i }); return; }      // thieves know a trap when they see one
        ev.push({ k: 'click', id: h.id, t: i });
        this.pending.push({ at: this.tick + 14, id: h.id, t: i });         // a beat for everyone to go "uh-oh"
      });
    }
    const due = this.pending.filter(p => p.at <= this.tick);
    this.pending = this.pending.filter(p => p.at > this.tick);
    for (const p of due) {
      const h = this.heroes.get(p.id);
      if (!h || h.ghost) continue;
      const kinds = ['spikes', 'ice', 'lightning', 'slime'] as const;
      const want = this.room.trapKinds?.[p.t];
      const trap = want && want !== 'random' ? want : kinds[Math.floor(this.r() * kinds.length)];
      ev.push({ k: 'trap', id: h.id, t: p.t, trap });
      if (trap === 'spikes') { h.inv = 0; this.hurt(h, 1, 0, -1, ev); }
      else if (trap === 'ice') h.frozen = 2.5;
      else if (trap === 'lightning') { h.ash = 2.2; h.inv = 0; this.hurt(h, 1, 0, 0, ev); }
      else h.slow = 4;
    }
  }

  // ---------------------------------------------------------------- hand-made maps: triggers, links and effects
  // Triggers: plates (stood on, or a block on it), levers, story spots (walked onto), signs and people (talked to).
  // Effects: gates open, secret walls open, traps go off, ambushes jump out, story spots are read aloud.
  // A gate wired only to plates is teamwork: it opens when all of those plates are held down together.

  private plateWas = new Map<number, boolean>();
  private gateHeldT = new Map<number, number>();
  private storyDone = new Set<number>();
  private talkAt = new Map<string, number>();
  private teleLock = new Map<string, number>();       // hero -> the teleporter they arrived on (until they step off)
  private searchT = new Map<string, number>();
  private trapRearm = new Map<number, number>();

  /** Effects that have happened (open gates and secret walls, sprung ambushes...), for snapshots. */
  wiredOn() { return this.room.wired ? [...this.room.wired.on] : []; }

  private inbound(id: number) { return this.room.wired!.links.filter(l => l[1] === id).map(l => this.room.wired!.byId.get(l[0])!).filter(Boolean); }
  private platesOnly(id: number) { const ins = this.inbound(id); return ins.length > 0 && ins.every(t => t.kind === 'plate'); }
  private standingOn(t: Thing) {
    return [...this.heroes.values()].find(h => !h.ghost && Math.floor(h.x) === t.x && Math.floor(h.y) === t.y);
  }

  /** A trigger fired: everything it's linked to happens. */
  private fire(from: number, ev: SimEvent[], by?: HeroState) {
    const wd = this.room.wired!;
    for (const [a, b] of wd.links) if (a === from) {
      const t = wd.byId.get(b); if (!t) continue;
      if (t.kind === 'gate' && this.platesOnly(t.id) && wd.byId.get(a)?.kind === 'plate') continue;   // teamwork rule below
      this.effect(t, ev, by);
    }
  }

  /** Moves a hero to the nearest spot you can walk to from the way in (the GM's Unstick button, and the automatic
   *  rescue). With onlyIfCutOff, does nothing for a hero who could walk back anyway (just pushing on a wall).
   *  Returns true if the hero moved. */
  unstick(id: string, onlyIfCutOff = false): boolean {
    const h = this.heroes.get(id); if (!h) return false;
    const room = this.room, { w } = room, N = w * room.h;
    const open = (i: number) => !solidAt(room, (i % w) + 0.5, ((i / w) | 0) + 0.5);
    const seen = new Uint8Array(N), q: number[] = [];
    for (const s of room.spawns) { const i = Math.floor(s.y) * w + Math.floor(s.x); if (i >= 0 && i < N && !seen[i] && open(i)) { seen[i] = 1; q.push(i); } }
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi], x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= room.h || seen[j] || !open(j)) continue;
        seen[j] = 1; q.push(j);
      }
    }
    const here = Math.floor(h.y) * w + Math.floor(h.x);
    if (onlyIfCutOff && seen[here]) return false;
    let best = -1, bd = Infinity;
    for (const i of q) { const d = Math.hypot((i % w) + 0.5 - h.x, ((i / w) | 0) + 0.5 - h.y); if (d < bd && !blocked(room, (i % w) + 0.5, ((i / w) | 0) + 0.5, HERO_R)) { bd = d; best = i; } }
    if (best < 0) return false;
    h.x = (best % w) + 0.5; h.y = ((best / w) | 0) + 0.5; h.inv = Math.max(h.inv, 1); h.frozen = 0; h.ash = 0;
    return true;
  }

  /** Makes a thing's effect happen (also used by the GM, and by keys on locked gates). */
  openThing(id: number) { const t = this.room.wired?.byId.get(id); if (t) this.effect(t, this.ev); }

  private effect(t: Thing, ev: SimEvent[], by?: HeroState) {
    const wd = this.room.wired!;
    if (t.kind === 'gate' || t.kind === 'secret') {
      if (applyOn(this.room, t.id)) ev.push(t.kind === 'gate' ? { k: 'opened', t: t.id } : { k: 'secret', t: t.id, id: by?.id });
    } else if (t.kind === 'ambush') {
      if (wd.on.has(t.id)) return;
      applyOn(this.room, t.id);
      const n = t.boss ? 1 : Math.max(1, Math.min(8, t.count || 3));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, d = n === 1 ? 0 : 0.9;
        const f = freeSpot(this.room, t.x + 0.5 + Math.cos(a) * d, t.y + 0.5 + Math.sin(a) * d, 0.3);
        const m = this.spawn(t.monster || 'goblin', f.x, f.y, { boss: !!t.boss });
        m.state = 'chase'; m.t = 0.3;
      }
      this.cleared = false;
      ev.push({ k: 'ambush', t: t.id });
    } else if (t.kind === 'trap') {
      const i = this.room.wired!.things.filter(x => x.kind === 'trap').indexOf(t);
      if (i < 0 || (this.trapRearm.get(i) || 0) > this.tick) return;
      this.trapRearm.set(i, this.tick + 40);
      const near = [...this.heroes.values()].filter(h => !h.ghost && Math.hypot(h.x - (t.x + 0.5), h.y - (t.y + 0.5)) < 1.4);
      ev.push({ k: 'click', id: by?.id || near[0]?.id || '', t: i });
      for (const h of near) this.pending.push({ at: this.tick + 10, id: h.id, t: i });
    } else if (t.kind === 'story') {
      if (t.once !== false && this.storyDone.has(t.id)) return;
      this.storyDone.add(t.id);
      if (t.text) ev.push({ k: 'story', t: t.id, id: by?.id });
    }
  }

  private stepWired(ev: SimEvent[]) {
    const wd = this.room.wired!;
    const heroes = [...this.heroes.values()].filter(h => !h.ghost);
    let platesOn = 0, platesAll = 0, plateChanged = false;
    for (const t of wd.things) {
      if (t.kind === 'plate') {
        platesAll++;
        const who = this.standingOn(t);
        const held = !!who || this.room.blocks.some(b => b.x === t.x && b.y === t.y);
        if (held) platesOn++;
        if (held !== !!this.plateWas.get(t.id)) { plateChanged = true; this.plateWas.set(t.id, held); if (held) this.fire(t.id, ev, who); }
      } else if (t.kind === 'story') {
        const who = this.standingOn(t);
        const was = this.plateWas.get(t.id);
        if (!!who !== !!was) { this.plateWas.set(t.id, !!who); if (who) { this.effect(t, ev, who); this.fire(t.id, ev, who); } }
      } else if (t.kind === 'sign' || t.kind === 'npc') {
        for (const h of heroes) {
          if (Math.hypot(h.x - (t.x + 0.5), h.y - (t.y + 0.5)) > 1.2) continue;
          const key = h.id + ':' + t.id, last = this.talkAt.get(key) ?? -1e9;
          if (this.tick - last < 20 * 8) { this.talkAt.set(key, this.tick); continue; }   // still standing there: don't repeat
          this.talkAt.set(key, this.tick);
          if (t.text) ev.push({ k: 'talk', t: t.id, id: h.id });
          this.fire(t.id, ev, h);
        }
      } else if (t.kind === 'gate' && !wd.on.has(t.id) && this.platesOnly(t.id)) {
        const all = this.inbound(t.id).every(p => !!this.standingOn(p) || this.room.blocks.some(b => b.x === p.x && b.y === p.y));
        const held = all ? (this.gateHeldT.get(t.id) || 0) + this.dt : 0;
        this.gateHeldT.set(t.id, held);
        if (held > 0.6) this.effect(t, ev);
      } else if (t.kind === 'teleport') {
        for (const h of heroes) {
          const on = Math.floor(h.x) === t.x && Math.floor(h.y) === t.y;
          if (this.teleLock.get(h.id) === t.id) { if (!on) this.teleLock.delete(h.id); continue; }
          if (!on || h.dash) continue;
          const to = this.partner(t); if (!to) continue;
          const f = freeSpot(this.room, to.x + 0.5, to.y + 0.5);
          h.x = f.x; h.y = f.y; h.inv = Math.max(h.inv, 0.6);
          this.teleLock.set(h.id, to.id);
          ev.push({ k: 'tele', id: h.id, a: t.id, b: to.id });
        }
      }
    }
    if (plateChanged && platesAll) ev.push({ k: 'plate', on: platesOn, of: platesAll });
    // Secret walls: lean on one for a moment to find it (thieves find them fast). Locked gates: bump with a key.
    for (const h of heroes) {
      const inp = this.inputs.get(h.id) || NO_INPUT;
      const l = Math.hypot(inp.mx, inp.my);
      if (l < 0.5) { this.searchT.delete(h.id); continue; }
      const px = Math.floor(h.x + inp.mx / l * (HERO_R + 0.25)), py = Math.floor(h.y + inp.my / l * (HERO_R + 0.25));
      const t = wd.things.find(x => x.x === px && x.y === py && (x.kind === 'secret' || (x.kind === 'gate' && x.locked)) && !wd.on.has(x.id));
      if (!t) { this.searchT.delete(h.id); continue; }
      if (t.kind === 'gate') {
        if (h.lockedT <= 0) { h.lockedT = 1.5; ev.push({ k: 'locked', id: h.id, g: t.id }); }
        continue;
      }
      const s = (this.searchT.get(h.id) || 0) + this.dt;
      this.searchT.set(h.id, s);
      if (s >= (h.cls === 'thief' ? 0.35 : 1.2)) { this.searchT.delete(h.id); this.effect(t, ev, h); }
    }
  }

  /** Where a teleporter goes: the one it's linked to, or else its pair (1st with 2nd, 3rd with 4th...). */
  private partner(t: Thing): Thing | undefined {
    const wd = this.room.wired!;
    for (const [a, b] of wd.links) {
      if (a === t.id) { const o = wd.byId.get(b); if (o?.kind === 'teleport') return o; }
    }
    for (const [a, b] of wd.links) if (b === t.id) { const o = wd.byId.get(a); if (o?.kind === 'teleport') return o; }
    const all = wd.things.filter(x => x.kind === 'teleport');
    const i = all.indexOf(t);
    return all[i ^ 1];
  }

  private revives(ev: SimEvent[]) {
    const hs = [...this.heroes.values()];
    const ghosts = hs.filter(h => h.ghost);
    if (!ghosts.length) { this.allGhostT = 0; return; }
    // A friend standing next to a ghost brings them back.
    for (const g of ghosts) {
      const friend = hs.some(h => !h.ghost && Math.hypot(h.x - g.x, h.y - g.y) < 1.3);
      g.revive = friend ? g.revive + this.dt : Math.max(0, g.revive - this.dt * 0.5);
      if (g.revive >= 1.5) { g.ghost = false; g.hp = Math.ceil(g.maxHp / 2); g.inv = 1.5; g.revive = 0; ev.push({ k: 'rev', id: g.id }); }
    }
    // Everyone's a ghost: after a moment the whole party bounces back.
    if (ghosts.length === hs.length) {
      this.allGhostT += this.dt;
      if (this.allGhostT > 3) {
        this.allGhostT = 0;
        for (const h of hs) { h.ghost = false; h.hp = h.maxHp; h.inv = 2; const s = freeSpot(this.room, this.room.spawns[0].x, this.room.spawns[0].y); h.x = s.x; h.y = s.y; }
        ev.push({ k: 'bounce' });
      }
    } else this.allGhostT = 0;
  }
}

// ------------------------------------------------------------------ snapshots GM -> kids (positions in 1/100 tile)

export interface Snapshot {
  t: number;
  // id, x, y, face, flags, hp, maxHp, emote, emoteT*10, revive*10, gold, cd0..cd3 (tenths)
  h: [string, number, number, number, number, number, number, number, number, number, number, number[]][];
  // index, kind, x, y, face, flags, hp, maxHp
  m: [number, number, number, number, number, number, number, number][];
  p: [number, number, number, number][];     // projectile id, kind, x, y
  g: number[];                               // gone (smashed) prop indexes
  c: number[];                               // open chests
  z: { o: number; l: number[]; b: [number, number][]; t: number[] };   // puzzle: gate open, levers flipped, block tiles, traps fired
  v?: number;                                // game pace in hundredths (kids predict their own hero at this speed)
  x?: number[];                              // hand-made maps: things whose effect has happened (open gates, secret walls...)
  pz?: number;                               // 1 while the game is paused
  qd?: number[];                             // quest goals done in this room
}
export const HF = { moving: 1, ghost: 2, inv: 4, shield: 8, dash: 16, frozen: 32, ash: 64, slow: 128, berserk: 256, scrawny: 512, vanish: 1024, dragon: 2048, fly: 4096 };
export const MF = { hit: 1, windup: 2, frozen: 4, boss: 8, tiny: 16, flee: 32, disguised: 64,
  slam: 128, charge: 256, angry: 512, ranged: 1024, volley: 2048, aim: 4096, rank1: 8192, rank2: 16384 };
const q = (v: number) => Math.round(v * 100);

export function snapshot(w: World): Snapshot {
  return {
    t: w.tick,
    h: [...w.heroes.values()].map(h => [h.id, q(h.x), q(h.y), h.face,
      (h.moving ? HF.moving : 0) | (h.ghost ? HF.ghost : 0) | (h.inv > 0 ? HF.inv : 0) | (h.shield > 0 ? HF.shield : 0) | (h.dash ? HF.dash : 0)
      | (h.frozen > 0 ? HF.frozen : 0) | (h.ash > 0 ? HF.ash : 0) | (h.slow > 0 ? HF.slow : 0)
      | (h.berserk > 0 ? HF.berserk : 0) | (h.scrawny > 0 ? HF.scrawny : 0) | (h.vanish > 0 ? HF.vanish : 0) | (h.dragon > 0 ? HF.dragon : 0) | (h.flyT > 0 ? HF.fly : 0),
      h.hp, h.maxHp, h.emote, Math.round(h.emoteT * 10), Math.round(h.revive * 10), h.gold, h.cd.map(c => Math.ceil(c * 10))]),
    m: w.monsters.filter(m => m.hp > 0).map(m => [m.i, SIM_KINDS.indexOf(m.kind), q(m.x), q(m.y), m.face,
      (m.hitT > 0 ? MF.hit : 0) | (m.state === 'windup' ? MF.windup : 0) | (m.frozen > 0 ? MF.frozen : 0) | (m.boss ? MF.boss : 0)
      | (m.tiny ? MF.tiny : 0) | (m.state === 'flee' ? MF.flee : 0) | (m.state === 'disguised' ? MF.disguised : 0)
      | (m.state === 'windup' && m.atk === 1 ? MF.slam : 0) | ((m.state === 'windup' && m.atk === 2) || m.state === 'charge' ? MF.charge : 0)
      | (m.angry ? MF.angry : 0) | (m.ranged ? MF.ranged : 0) | (m.state === 'windup' && m.atk === 3 ? MF.volley : 0) | (m.state === 'windup' && m.atk === 4 ? MF.aim : 0) | (m.rank === 1 ? MF.rank1 : m.rank === 2 ? MF.rank2 : 0),
      Math.max(0, m.hp), m.maxHp]),
    p: w.projectiles.map(p => [p.id, PROJ_KINDS.indexOf(p.kind), q(p.x), q(p.y)]),
    g: [...w.room.gone!],
    c: [...w.opened],
    z: { o: w.room.gateOpen ? 1 : 0, l: w.levers.map(v => (v ? 1 : 0)), b: w.room.blocks.map(b => [b.x, b.y] as [number, number]), t: w.trapsFired.map(v => (v ? 1 : 0)) },
    v: Math.round(w.pace * 100),
    ...(w.room.wired ? { x: w.wiredOn() } : {}),
    ...(w.marks.length ? { qd: [...w.marksDone] } : {}),
  };
}

/** Validates a snapshot from the network. */
export function checkSnapshot(s: any, room: { w: number; h: number; props: unknown[] }): Snapshot | null {
  if (!s || !Number.isInteger(s.t) || !Array.isArray(s.h) || !Array.isArray(s.m) || !Array.isArray(s.p) || !Array.isArray(s.g) || !Array.isArray(s.c)) return null;
  const inRoom = (x: any, y: any) => Number.isFinite(x) && Number.isFinite(y) && x >= -100 && y >= -100 && x <= room.w * 100 + 100 && y <= room.h * 100 + 100;
  if (s.h.length > 32 || s.m.length > 96 || s.p.length > 200 || s.g.length > 200 || s.c.length > 64) return null;
  for (const h of s.h) if (!Array.isArray(h) || h.length < 12 || typeof h[0] !== 'string' || !inRoom(h[1], h[2]) || !Array.isArray(h[11])
    || !h.slice(3, 11).every((v: any) => Number.isFinite(v))) return null;
  for (const m of s.m) if (!Array.isArray(m) || !Number.isInteger(m[0]) || !Number.isInteger(m[1]) || m[1] < 0 || m[1] >= SIM_KINDS.length || !inRoom(m[2], m[3])) return null;
  for (const p of s.p) if (!Array.isArray(p) || !Number.isInteger(p[1]) || p[1] < 0 || p[1] >= PROJ_KINDS.length || !inRoom(p[2], p[3])) return null;
  if (!s.g.every((i: any) => Number.isInteger(i) && i >= 0 && i < room.props.length)) return null;
  if (!s.c.every((i: any) => Number.isInteger(i) && i >= 0 && i < room.props.length)) return null;
  const z = s.z;
  if (!z || !Array.isArray(z.l) || !Array.isArray(z.b) || !Array.isArray(z.t) || z.l.length > 8 || z.b.length > 8 || z.t.length > 16) return null;
  if (!z.b.every((b: any) => Array.isArray(b) && Number.isInteger(b[0]) && Number.isInteger(b[1]) && b[0] >= 0 && b[1] >= 0 && b[0] < room.w && b[1] < room.h)) return null;
  if (s.qd !== undefined && !(Array.isArray(s.qd) && s.qd.length <= 12 && s.qd.every((i: any) => Number.isInteger(i)))) return null;
  return s as Snapshot;
}

/** Light check of an event from the network: known kind, and an object. The view treats fields defensively. */
export function checkEvent(e: any): SimEvent | null {
  return e && typeof e === 'object' && typeof e.k === 'string' && EVENT_KINDS.has(e.k) ? e as SimEvent : null;
}
