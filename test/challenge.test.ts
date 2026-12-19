// Story challenges and dice, over the network against a local relay.
import { GmSession, KidSession, CHALLENGE_PRIZE } from '../src/net/session';
import { Hero } from '../src/net/protocol';
import { succeeds, checkTable, TableState } from '../src/game/challenge';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }

ok(succeeds(20, 'wild', 0) && !succeeds(1, 'easy', 10), 'a 20 always works, a 1 always goes silly');
ok(succeeds(6, 'easy', 0) && !succeeds(5, 'easy', 0) && succeeds(8, 'tricky', 2) && !succeeds(14, 'wild', 0), 'easy 6+, tricky 10+, wild 15+, bonus counts');
ok(checkTable({ roll: { id: 1, die: 99, bonus: 0, hero: 'x', diff: 'easy' } }) === null && checkTable({ challenge: { id: 'x' } }) === null, 'bad dice and challenge messages are refused');

const evelyn: Hero = { id: 'evelyn000001', name: 'Evelyn', cls: 'wizard', color: 'purple' };
const sam: Hero = { id: 'sam000000002', name: 'Sam', cls: 'warrior', color: 'red' };
const gm = new GmSession({ table: 'Dice Test', gm: 'Dad', max: 5, public: false, url: URL });
await gm.start();
const a = new KidSession(evelyn, URL), b = new KidSession(sam, URL);
await a.join({ code: gm.code }); await b.join({ code: gm.code });
await until(() => gm.party.size === 2);

let aT: TableState | null = null; a.on('table', (t: TableState) => aT = t);
gm.startChallenge({ title: 'Cross the Wobbly Bridge', goal: 'Get everyone across', need: 2, win: 'Hooray', lose: 'Splash' });
ok(await until(() => aT?.challenge?.title === 'Cross the Wobbly Bridge' && aT.challenge.need === 2), 'kids see the challenge');
ok(aT!.challenge!.turn === evelyn.id, 'the first hero gets the spotlight');
gm.spotlight(sam.id);
ok(await until(() => aT?.challenge?.turn === sam.id), 'the GM moves the spotlight to Sam');

const xpBefore = [...gm.party.values()].map(p => p.prog.xp), goldBefore = [...gm.party.values()].map(p => p.gold);
let rolls = 0;
while (!gm.table.challenge!.done && rolls < 10) {
  const who = gm.table.challenge!.turn!;
  const r = gm.roll(who, 'tricky', 0)!;
  rolls++;
  ok(r.die >= 1 && r.die <= 20 && r.ok === succeeds(r.die, 'tricky', 0), `roll ${rolls}: ${r.die} for ${who === sam.id ? 'Sam' : 'Evelyn'} → ${r.ok ? 'works' : 'oops'}`);
  if (!gm.table.challenge!.done) ok(gm.table.challenge!.turn !== who, 'the spotlight moves on');
}
const c = gm.table.challenge!;
ok((c.done === 'won' && c.wins === 2) || (c.done === 'lost' && c.misses === 3), `the challenge ends properly (${c.done}: ${c.wins} wins, ${c.misses} misses)`);
ok(await until(() => aT?.challenge?.done === c.done && aT.roll?.id === gm.table.roll!.id), 'kids see the final roll and the ending');
{
  const prize = c.done === 'won' ? CHALLENGE_PRIZE.won : CHALLENGE_PRIZE.lost;
  const ps = [...gm.party.values()];
  // (rolls themselves give a little XP too, so: at least the prize)
  ok(ps.every((p, i) => p.prog.xp >= xpBefore[i] + prize.xp && p.gold === goldBefore[i] + prize.gold), `EVERY hero gets the prize (${c.done}: +${prize.xp} XP, +${prize.gold} gold)`);
  ok(aT?.challenge?.prize?.xp === prize.xp, 'and the kids are told what it was (for the celebration)');
}

// A rejoining kid gets the challenge as it stands.
let bT: TableState | null = null; b.on('table', (t: TableState) => bT = t);
(b.mp as any).ws.close();
ok(await until(() => bT?.challenge?.id === c.id, 15000), 'a kid who rejoins sees the challenge as it stands');

gm.endChallenge();
const r = gm.roll(evelyn.id, 'wild', 2, 'lasso the Goblin King with a belt', 'try')!;
ok(await until(() => aT?.roll?.id === r.id && aT.roll.kind === 'try' && aT.roll.what.includes('lasso') && !aT.challenge), 'a "try anything" roll reaches everyone');

// The GM wraps the adventure up: "The End" on every screen, then a new adventure clears it.
gm.beginAdventure();
gm.endAdventure();
ok(await until(() => !!aT?.finale && aT.finale.title === ''), 'End the adventure: every screen gets "The End"');
ok(gm.status === 'gathering', '...and the table is no longer "playing"');
gm.beginAdventure();
ok(await until(() => !aT?.finale), 'beginning a new adventure takes "The End" away');

a.leave(); b.leave(); gm.stop();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
