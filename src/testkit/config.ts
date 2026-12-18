// The testkit's one settings object. Every way of starting a robot (lobby buttons, the Advanced box, a link,
// tools/soak.mjs) builds a TestConfig, so a test run is described by its settings alone and can be repeated
// on any device by sharing its link (toQuery).
//
// Link parameters (all optional):
//   bot=gm|kid      start a robot GM or a robot hero on this page           stats       show the stats box
//   mode=normal|crazy   a preset (below)                                     seed=123    repeat the GM's choices exactly
//   kids=3          robot GM: start when this many heroes are in            length=short|medium|long   dungeon size
//   start=manual    robot GM: wait for the Start button instead              robots=3    robot GM: add 3 robot heroes itself
//   theme=mixed|dungeon|cave|forest|desert|mountain                                       part=240    seconds before the GM moves on anyway
//   respice=0.4     chance the GM changes what's next at each break         xp=30       XP for everyone at each break
//   rooms=1         play a preset room between dungeons (0 = no)
//   every=2-6       crazy: seconds between random actions                   act.say=5   crazy: weight of one action (0 = off)
//   code=ABCDEF     robot hero: table to join (else the newest public one)  name=Bot1   cls=wizard   robot hero's name and class

import type { Theme } from '../game/cards';
import { THEMES } from '../game/cards';
import { CLASSES, HeroClass } from '../net/protocol';

/** Everything the crazy GM can do, with how often (relative weights) the Crazy preset does each. */
export const ACTIONS = {
  say:      { label: 'Talk nonsense (long text, emoji, other alphabets)', weight: 5 },
  dice:     { label: 'Start a challenge and roll the dice', weight: 3 },
  quest:    { label: 'Set, extend, tick and finish quests', weight: 4 },
  loot:     { label: 'Give a random hero random gear', weight: 3 },
  xp:       { label: 'Hand out XP and level-ups', weight: 3 },
  karma:    { label: 'Nudge the hidden karma (mean and sad)', weight: 1 },
  gate:     { label: 'Open puzzle gates', weight: 2 },
  revive:   { label: 'Revive everyone', weight: 2 },
  respice:  { label: 'Change what\'s next in the dungeon', weight: 2 },
  skip:     { label: 'Skip to the next dungeon part early', weight: 1 },
  swap:     { label: 'Swap to a different room mid-fight', weight: 1 },
  lock:     { label: 'Lock the table for a few seconds', weight: 1 },
} as const;
export type ActionId = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[];

export interface TestConfig {
  bot: 'gm' | 'kid' | null;
  stats: boolean;
  seed: number | null;
  gm: {
    /** When the adventure starts: when someone presses Start on the robot GM's screen, or when `kids` heroes are in. */
    start: 'manual' | 'heroes'; kids: number;
    /** Robot heroes the robot GM adds itself (they run inside its page, no extra devices needed). */
    robots: number;
    length: 'short' | 'medium' | 'long'; theme: Theme | 'mixed';
    partTimeout: number; respice: number; xp: number; roomsBetween: boolean;
    crazy: { every: [number, number]; actions: Record<ActionId, number> };
  };
  kid: { code: string; name: string; cls: HeroClass | 'random' };
}

const noActions = () => Object.fromEntries(ACTION_IDS.map(a => [a, 0])) as Record<ActionId, number>;
const crazyActions = () => Object.fromEntries(ACTION_IDS.map(a => [a, ACTIONS[a].weight])) as Record<ActionId, number>;

export const PRESETS = {
  normal: (): TestConfig => ({
    bot: null, stats: false, seed: null,
    gm: { start: 'heroes', kids: 1, robots: 0, length: 'short', theme: 'mixed', partTimeout: 240, respice: 0.4, xp: 30, roomsBetween: true,
      crazy: { every: [2, 6], actions: noActions() } },
    kid: { code: '', name: '', cls: 'random' },
  }),
  crazy: (): TestConfig => {
    const c = PRESETS.normal();
    c.gm.partTimeout = 60; c.gm.crazy.actions = crazyActions();
    return c;
  },
};
export type PresetName = keyof typeof PRESETS;
export const isCrazy = (c: TestConfig) => ACTION_IDS.some(a => c.gm.crazy.actions[a] > 0);

const num = (v: string | null, lo: number, hi: number, d: number) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

/** Reads a TestConfig from link parameters (location.search), on top of a preset. */
export function fromQuery(q: URLSearchParams): TestConfig {
  const c = PRESETS[q.get('mode') === 'crazy' ? 'crazy' : 'normal']();
  const b = q.get('bot'); c.bot = b === 'gm' || b === 'kid' ? b : null;
  c.stats = c.bot !== null || q.has('stats');
  c.seed = q.has('seed') ? Math.floor(num(q.get('seed'), 0, 2 ** 31 - 1, 0)) : null;
  const g = c.gm;
  g.kids = Math.round(num(q.get('kids'), 0, 8, g.kids));
  if (q.get('start') === 'manual') g.start = 'manual';
  g.robots = Math.round(num(q.get('robots'), 0, 8, g.robots));
  const len = q.get('length'); if (len === 'short' || len === 'medium' || len === 'long') g.length = len;
  const th = q.get('theme'); if (th === 'mixed' || THEMES.includes(th as Theme)) g.theme = th as Theme | 'mixed';
  g.partTimeout = num(q.get('part'), 10, 3600, g.partTimeout);
  g.respice = num(q.get('respice'), 0, 1, g.respice);
  g.xp = Math.round(num(q.get('xp'), 0, 1000, g.xp));
  if (q.has('rooms')) g.roomsBetween = q.get('rooms') !== '0';
  const every = (q.get('every') || '').split('-').map(Number);
  if (every.length && every.every(n => Number.isFinite(n) && n > 0)) g.crazy.every = [Math.min(...every), Math.max(...every)] as [number, number];
  for (const a of ACTION_IDS) if (q.has('act.' + a)) g.crazy.actions[a] = num(q.get('act.' + a), 0, 100, 0);
  c.kid.code = (q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  c.kid.name = (q.get('name') || '').slice(0, 16);
  const cls = q.get('cls'); if (cls && CLASSES.includes(cls as HeroClass)) c.kid.cls = cls as HeroClass;
  return c;
}

/** The link parameters that reproduce this config (only what differs from its preset). */
export function toQuery(c: TestConfig): string {
  const crazy = isCrazy(c);
  const base = PRESETS[crazy ? 'crazy' : 'normal']();
  const p = new URLSearchParams();
  if (c.bot) p.set('bot', c.bot);
  if (crazy) p.set('mode', 'crazy');
  if (c.seed !== null) p.set('seed', String(c.seed));
  if (c.stats && !c.bot) p.set('stats', '');
  const g = c.gm, bg = base.gm;
  if (c.bot === 'gm') {
    if (g.start === 'manual') p.set('start', 'manual');
    else if (g.kids !== bg.kids) p.set('kids', String(g.kids));
    if (g.robots !== bg.robots) p.set('robots', String(g.robots));
    if (g.length !== bg.length) p.set('length', g.length);
    if (g.theme !== bg.theme) p.set('theme', g.theme);
    if (g.partTimeout !== bg.partTimeout) p.set('part', String(g.partTimeout));
    if (g.respice !== bg.respice) p.set('respice', String(g.respice));
    if (g.xp !== bg.xp) p.set('xp', String(g.xp));
    if (g.roomsBetween !== bg.roomsBetween) p.set('rooms', g.roomsBetween ? '1' : '0');
    if (crazy && g.crazy.every.join('-') !== bg.crazy.every.join('-')) p.set('every', g.crazy.every.join('-'));
    for (const a of ACTION_IDS) if (g.crazy.actions[a] !== bg.crazy.actions[a]) p.set('act.' + a, String(g.crazy.actions[a]));
  }
  if (c.bot === 'kid') {
    if (c.kid.code) p.set('code', c.kid.code);
    if (c.kid.name) p.set('name', c.kid.name);
    if (c.kid.cls !== 'random') p.set('cls', c.kid.cls);
  }
  return p.toString().replace(/=(&|$)/g, '$1');
}

/** A small seeded random number generator, so a seeded robot GM makes the same choices every run. */
export function makeRng(seed: number | null): () => number {
  if (seed === null) return Math.random;
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
