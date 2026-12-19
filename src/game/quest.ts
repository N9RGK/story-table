// Quests: a main quest and side quests, each with a few goals that live IN the dungeon.
// The GM makes a quest (or picks a suggestion); its goals are laid into the rooms still to come (or this
// one): a thing to find, someone to beat, a place to get to, someone to rescue. Each goal shows in its room
// with a glowing marker and an arrow at the edge of the screen, and ticks itself off when a hero gets there
// (or the boss is beaten). Everyone gets stars and gold per goal, and a big cheer when the quest is done.
// 'story' goals are for things the game can't see ("make friends with the troll"): the GM ticks those.

import type { Room } from './room';

export const GOAL_KINDS = ['find', 'beat', 'reach', 'rescue', 'story'] as const;
export type GoalKind = typeof GOAL_KINDS[number];

/** Where a goal goes: a dungeon part (index), the room playing now (placed at once), the next room started,
 *  or a room with a certain title (story chapters). */
export type GoalWhere = { part: number } | { next: true } | { title: string } | { now: true };

export interface Goal {
  id: number;
  kind: GoalKind;
  text: string;               // the thing / person / place: "the golden spoon", "the Goblin Chief"
  icon: string;               // one emoji
  done: boolean;
  where?: GoalWhere;          // until it's placed
  placed?: string;            // title of the room it's in (once placed)
}
export interface Quest {
  id: number;
  title: string;
  main: boolean;              // the main quest (one at a time) or a side quest
  goals: Goal[];
  done: boolean;
}

/** Stars (XP) and gold for EVERY hero: per goal, and for a whole quest. */
export const QUEST_PRIZE = { goal: { xp: 10, gold: 2 }, main: { xp: 60, gold: 15 }, side: { xp: 30, gold: 8 } };
export const MAX_QUESTS = 4, MAX_GOALS = 4;

/** "Find the golden spoon", "Beat the Goblin Chief"... */
export function goalLine(g: Pick<Goal, 'kind' | 'text'>) {
  const t = g.text;
  switch (g.kind) {
    case 'find': return `Find ${t}`;
    case 'beat': return `Beat ${t}`;
    case 'reach': return `Get to ${t}`;
    case 'rescue': return `Rescue ${t}`;
    default: return t.charAt(0).toUpperCase() + t.slice(1);
  }
}

const ICON_WORDS: [RegExp, string][] = [
  [/lighthouse/, '🗼'], [/well/, '🪣'], [/tower/, '🗼'], [/door|gate/, '🚪'], [/tree/, '🌳'], [/statue/, '🗿'], [/throne/, '🪑'], [/bridge/, '🌉'],
  [/slime/, '🟢'], [/skeleton/, '💀'], [/rat\b/, '🐀'], [/bat\b/, '🦇'],
  [/spoon/, '🥄'], [/key/, '🗝️'], [/crown/, '👑'], [/gem|jewel|diamond|crystal/, '💎'], [/book|spell|scroll|map/, '📜'],
  [/sword|blade/, '🗡️'], [/egg/, '🥚'], [/cake|pie|cookie|snack/, '🥧'], [/cat|kitten/, '🐱'], [/dog|puppy/, '🐶'],
  [/ring/, '💍'], [/potion|bottle/, '🧪'], [/hat/, '🎩'], [/sock/, '🧦'], [/bell/, '🔔'], [/flower|rose/, '🌸'],
  [/coin|gold|treasure/, '💰'], [/teddy|bear|toy/, '🧸'], [/lamp|lantern|light/, '🏮'], [/shell/, '🐚'], [/apple/, '🍎'],

  [/prince|princess|king|queen/, '🤴'], [/baby|kid|child/, '👶'], [/wizard|witch/, '🧙'], [/goblin|kobold|troll|ogre/, '👹'],
];
export function guessIcon(kind: GoalKind, text: string) {
  const t = text.toLowerCase();
  for (const [re, ic] of ICON_WORDS) if (re.test(t)) return ic;
  return kind === 'find' ? '🌟' : kind === 'beat' ? '👹' : kind === 'reach' ? '🚩' : kind === 'rescue' ? '🧑' : '📜';
}

// ---------------------------------------------------------------- suggestions

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export interface QuestIdea { title: string; goals: { kind: GoalKind; text: string }[] }
const MAIN_IDEAS: QuestIdea[] = [
  { title: 'The Stolen Crown', goals: [{ kind: 'find', text: 'the royal map' }, { kind: 'beat', text: 'the Goblin Chief' }, { kind: 'find', text: 'the golden crown' }] },
  { title: 'Rescue the Baker', goals: [{ kind: 'reach', text: 'the old well' }, { kind: 'beat', text: 'Big Bad Bruno' }, { kind: 'rescue', text: 'Baker Bun' }] },
  { title: 'The Dragon Egg', goals: [{ kind: 'find', text: 'the egg basket' }, { kind: 'reach', text: 'the warm cave' }, { kind: 'find', text: 'the dragon egg' }] },
  { title: 'Light the Lighthouse', goals: [{ kind: 'find', text: 'the magic lantern' }, { kind: 'beat', text: 'the Slime Queen' }, { kind: 'reach', text: 'the lighthouse tower' }] },
  { title: 'The Wizard\'s Lost Hat', goals: [{ kind: 'rescue', text: 'Wizard Wobble' }, { kind: 'find', text: 'the spell book' }, { kind: 'find', text: 'the pointy hat' }] },
];
const SIDE_IDEAS: QuestIdea[] = [
  { title: 'The Missing Sock', goals: [{ kind: 'find', text: 'a smelly sock' }] },
  { title: 'Kitten in Trouble', goals: [{ kind: 'rescue', text: 'Mittens the kitten' }] },
  { title: 'Bully Bonk', goals: [{ kind: 'beat', text: 'Grumbletooth' }] },
  { title: 'Snack Time', goals: [{ kind: 'find', text: 'a cherry pie' }, { kind: 'find', text: 'a giant cookie' }] },
  { title: 'The Wishing Statue', goals: [{ kind: 'reach', text: 'the wishing statue' }] },
  { title: 'Lost Teddy', goals: [{ kind: 'find', text: 'a teddy bear' }] },
  { title: 'Shiny Things', goals: [{ kind: 'find', text: 'a blue gem' }, { kind: 'find', text: 'a red gem' }] },
];
export const suggestQuest = (main: boolean): QuestIdea => JSON.parse(JSON.stringify(pick(main ? MAIN_IDEAS : SIDE_IDEAS)));

// ---------------------------------------------------------------- checking what came over the network

const str = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '';
const ok = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const oneIcon = (v: unknown) => { const s = str(v, 16); return s ? [...s].slice(0, 3).join('') : '⭐'; };

export function checkQuests(v: unknown): Quest[] {
  if (!Array.isArray(v)) return [];
  const out: Quest[] = [];
  for (const q of v.slice(0, MAX_QUESTS) as any[]) {
    if (!q || !ok(q.id, 0, 1e9) || !Array.isArray(q.goals)) continue;
    const goals: Goal[] = [];
    for (const g of q.goals.slice(0, MAX_GOALS)) {
      if (!g || !ok(g.id, 0, 1e9) || !GOAL_KINDS.includes(g.kind)) continue;
      goals.push({ id: g.id, kind: g.kind, text: str(g.text, 60) || 'something', icon: oneIcon(g.icon), done: !!g.done,
        ...(typeof g.placed === 'string' ? { placed: str(g.placed, 60) } : {}) });
    }
    out.push({ id: q.id, title: str(q.title, 60) || 'A quest', main: !!q.main, goals, done: !!q.done });
  }
  return out;
}

// ---------------------------------------------------------------- goals in a room

/** A goal placed in a room: where it is, what it looks like. For 'beat', `m` is the monster's index. */
export interface QuestMark { g: number; kind: Exclude<GoalKind, 'story'>; x: number; y: number; icon: string; label: string; m?: number; }

export function checkMarks(v: unknown, room: Room): QuestMark[] {
  if (!Array.isArray(v)) return [];
  const out: QuestMark[] = [];
  for (const k of v.slice(0, 12) as any[]) {
    if (!k || !ok(k.g, 0, 1e9) || !['find', 'beat', 'reach', 'rescue'].includes(k.kind)) continue;
    if (typeof k.x !== 'number' || typeof k.y !== 'number' || !(k.x >= 0 && k.x <= room.w && k.y >= 0 && k.y <= room.h)) continue;
    out.push({ g: k.g, kind: k.kind, x: k.x, y: k.y, icon: oneIcon(k.icon), label: str(k.label, 60), ...(ok(k.m, 0, 999) ? { m: k.m } : {}) });
  }
  return out;
}

/** Good spots for goals: floor you can walk to from the start, far from it, apart from each other and
 *  from the way out. `taken` are spots already used. Returns tile centres. */
export function goalSpots(room: Room, n: number, walkable: (x: number, y: number) => boolean, taken: { x: number; y: number }[] = [], r = Math.random): { x: number; y: number }[] {
  const s = room.spawns[0] || { x: 1.5, y: 1.5 };
  const sx = Math.floor(s.x), sy = Math.floor(s.y);
  const dist = new Int32Array(room.w * room.h).fill(-1);
  const q = [sy * room.w + sx]; dist[q[0]] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % room.w, y = (i / room.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= room.w - 1 || ny >= room.h - 1) continue;
      const j = ny * room.w + nx; if (dist[j] >= 0 || !walkable(nx + 0.5, ny + 0.5)) continue;
      dist[j] = dist[i] + 1; q.push(j);
    }
  }
  const far = Math.max(...dist);
  const avoid = [...taken, ...(room.exit ? [{ x: room.exit.x + 0.5, y: room.exit.y + 0.5 }] : []), { x: s.x, y: s.y }];
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < n; k++) {
    let best: { x: number; y: number } | null = null, bestScore = -1;
    for (let tries = 0; tries < 400; tries++) {
      const i = Math.floor(r() * dist.length); if (dist[i] < 0) continue;
      const x = (i % room.w) + 0.5, y = ((i / room.w) | 0) + 0.5;
      const near = Math.min(99, ...[...avoid, ...out].map(p => Math.hypot(p.x - x, p.y - y)));
      if (near < 2) continue;
      const score = dist[i] / Math.max(1, far) + Math.min(near, 6) / 6 + r() * 0.3;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    if (best) out.push(best);
  }
  return out;
}
