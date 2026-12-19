// Story challenges and dice rolls: the talking parts of the game, like real tabletop play.
// A challenge needs some successes before 3 misses. Kids take turns (a spotlight), say what their hero
// does, the GM picks how hard it is, and a big d20 rolls on every screen. "Try anything" is a single roll.

export const DIFFS = { easy: 6, tricky: 10, wild: 15 } as const;
export type Diff = keyof typeof DIFFS;
export const MAX_MISSES = 3;

export interface Roll {
  id: number;                 // new id = new roll to animate
  hero: string;               // hero id
  diff: Diff;
  bonus: number;              // +2 for a clever or funny idea
  die: number;                // 1..20
  ok: boolean;
  what: string;               // what they tried (optional, for "try anything")
  kind: 'challenge' | 'try';
}

export interface Challenge {
  id: number;
  title: string;
  goal: string;
  need: number;               // successes needed
  wins: number;
  misses: number;
  turn: string | null;        // hero id in the spotlight
  done: '' | 'won' | 'lost';
  win: string;                // what happens on a win / loss (read out at the end)
  lose: string;
  cast?: string;              // who they're facing, drawn on the card (gfx/cast.ts), e.g. 'troll'
  prize?: { xp: number; gold: number };   // what everyone got at the end (shown in the celebration)
}

/** The session's quest (objective): a scroll at the top of every screen, with optional steps. */
export interface Quest { id: number; title: string; steps: { text: string; done: boolean }[]; done: boolean; }

/** The adventure is over: a "The End" screen on every screen, until the GM begins again. */
export interface Finale { id: number; title: string; }
export interface TableState { challenge: Challenge | null; roll: Roll | null; quest?: Quest | null; finale?: Finale | null; }

export function rollD20(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] % 20) + 1;
}

/** A natural 20 always works and a natural 1 always goes silly. */
export function succeeds(die: number, diff: Diff, bonus: number) {
  if (die === 20) return true;
  if (die === 1) return false;
  return die + bonus >= DIFFS[diff];
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : null);

export function checkTable(t: any): TableState | null {
  if (!t || typeof t !== 'object') return null;
  let challenge: Challenge | null = null, roll: Roll | null = null;
  if (t.challenge) {
    const c = t.challenge;
    const id = int(c.id, 0, 1e9), need = int(c.need, 1, 9), wins = int(c.wins, 0, 20), misses = int(c.misses, 0, 20);
    if (id === null || need === null || wins === null || misses === null) return null;
    challenge = { id, need, wins, misses, title: str(c.title, 60), goal: str(c.goal, 120), turn: typeof c.turn === 'string' ? c.turn.slice(0, 24) : null,
      done: c.done === 'won' || c.done === 'lost' ? c.done : '', win: str(c.win, 400), lose: str(c.lose, 400) };
    if (typeof c.cast === 'string' && /^[a-z]{1,16}$/.test(c.cast)) challenge.cast = c.cast;
    if (c.prize && typeof c.prize === 'object') { const xp = int(c.prize.xp, 0, 999), gold = int(c.prize.gold, 0, 999); if (xp !== null && gold !== null) challenge.prize = { xp, gold }; }
  }
  if (t.roll) {
    const r = t.roll;
    const id = int(r.id, 0, 1e9), die = int(r.die, 1, 20), bonus = int(r.bonus, -3, 10);
    if (id === null || die === null || bonus === null || typeof r.hero !== 'string' || !(r.diff in DIFFS)) return null;
    roll = { id, die, bonus, hero: r.hero.slice(0, 24), diff: r.diff, ok: !!r.ok, what: str(r.what, 120), kind: r.kind === 'try' ? 'try' : 'challenge' };
  }
  let quest: Quest | null = null;
  if (t.quest) {
    const q = t.quest, id = int(q.id, 0, 1e9);
    if (id === null || !Array.isArray(q.steps) || q.steps.length > 8) return null;
    quest = { id, title: str(q.title, 80), done: !!q.done, steps: q.steps.map((x: any) => ({ text: str(x?.text, 80), done: !!x?.done })) };
  }
  let finale: Finale | null = null;
  if (t.finale) { const id = int(t.finale.id, 0, 1e9); if (id !== null) finale = { id, title: str(t.finale.title, 80) }; }
  return { challenge, roll, quest, finale };
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const numberWord = (n: number) => NUMBER_WORDS[n] || String(n);
