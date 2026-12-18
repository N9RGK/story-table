// The crazy GM's actions. Each is one thing a real GM might do (or wouldn't), using only the GM session's
// public controls. Which ones run, and how often, comes from TestConfig.gm.crazy.
import type { GmSession } from '../net/session';
import { ITEMS } from '../game/progress';
import { DIFFS, Diff } from '../game/challenge';
import { PRESET_ROOMS } from '../game/cards';
import { CHUNK_KINDS } from '../game/dungeon';
import type { ActionId } from './config';

export interface Ctx { gm: GmSession; rng: () => number; }
const pick = <T,>(c: Ctx, a: readonly T[]) => a[Math.floor(c.rng() * a.length)];
const anyHero = (c: Ctx) => { const h = [...c.gm.party.values()].filter(p => p.online); return h.length ? pick(c, h) : undefined; };
const SILLY = ['A chicken walks past wearing a tiny hat.', 'The floor says "ouch".', 'Somebody sneezed. It was a skeleton.', 'BOOM! (Just kidding.)',
  'A wizard falls from the ceiling, apologises, and leaves.', 'Everyone hears dramatic music. Where is it coming from?', '🎺🎺🎺 Toot toot!',
  'The walls are made of cheese. No they aren\'t.', 'A very long announcement: ' + 'bla '.repeat(40), '¡Hola! 你好! Привет! 🐉✨', ''];

export const RUN: Record<ActionId, (c: Ctx) => void> = {
  say: c => c.gm.say(pick(c, SILLY)),
  dice: c => {
    const h = anyHero(c); if (!h) return;
    c.gm.startChallenge({ title: 'Jump the gap!', goal: 'Get everyone across', need: 2 });
    c.gm.spotlight(h.id);
    setTimeout(() => { c.gm.roll(h.id, pick(c, Object.keys(DIFFS)) as Diff, Math.floor(c.rng() * 6) - 2, 'jump'); setTimeout(() => c.gm.endChallenge(), 4000); }, 1500);
  },
  quest: c => {
    const q = c.gm.table.quest, r = c.rng();
    if (!q || r < 0.3) c.gm.setQuest('Find the ' + pick(c, ['orb', 'sock', 'prince', 'cake']), ['Look around', 'Ask a rat', 'Win']);
    else if (r < 0.55) c.gm.addQuestStep('Do a dance');
    else if (r < 0.9) c.gm.toggleQuestStep(Math.floor(c.rng() * q.steps.length));
    else c.gm.finishQuest();
  },
  loot: c => { const h = anyHero(c); if (h) c.gm.grant(h.id, pick(c, ITEMS).id); },
  xp: c => { if (c.rng() < 0.7) c.gm.giveXpAll(40 + Math.floor(c.rng() * 100)); else { const h = anyHero(c); if (h) c.gm.levelUp(h.id); } },
  karma: c => { const h = anyHero(c); if (h) c.gm.naughty(h.id); },
  gate: c => c.gm.openGate(),
  revive: c => c.gm.reviveAll(),
  respice: c => { if (c.gm.dungeon) c.gm.respiceNext(pick(c, CHUNK_KINDS.filter(k => k !== 'entrance'))); },
  skip: c => { if (c.gm.dungeon) c.gm.nextChunk(); },
  swap: c => { if (!c.gm.dungeon) c.gm.startScene(pick(c, PRESET_ROOMS)); },
  lock: c => { c.gm.setOpen(false); setTimeout(() => c.gm.setOpen(true), 4000); },
};
