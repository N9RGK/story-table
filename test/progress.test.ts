// Levels, gear, pockets, gifts and karma: the progress rules on their own, then over the network.
import { GmSession, KidSession } from '../src/net/session';
import { Hero, PartyMember } from '../src/net/protocol';
import {
  levelForXp, xpForLevel, upgradeChoices, checkProgress, statsOf, giveItem, wear, newProgress, gearPowers, ITEMS, ITEM, POCKET_ITEMS, SLOTS,
} from '../src/game/progress';
import { World } from '../src/game/sim';
import { buildRoom } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }

// --- rules
ok(levelForXp(0) === 1 && levelForXp(xpForLevel(2)) === 2 && levelForXp(xpForLevel(2) - 1) === 1 && levelForXp(1e9) === 20, 'experience turns into levels');
const c1 = upgradeChoices(2, 'abc').map(u => u.id), c2 = upgradeChoices(2, 'abc').map(u => u.id);
ok(c1.length === 4 && new Set(c1).size === 4 && c1.join() === c2.join(), 'four different upgrade choices, the same on every device');
{ const c5 = upgradeChoices(5, 'abc').map(u => u.id); ok(c5.length === 5 && new Set(c5).size === 5, 'five to choose from on every fifth level'); }
const bad = checkProgress({ xp: -5, picks: ['heart', 'nope'], gear: { hat: 'pads', shoes: 'iron-boots' }, bag: ['x'], pocket: ['rope', 'bomb'] }, 'ranger');
ok(bad.xp === 0 && bad.picks.length === 0 && !bad.gear.hat && bad.gear.shoes === 'iron-boots' && bad.bag.length === 0 && bad.pocket.join() === 'rope' && bad.pet === 'hawk',
  'saved progress from a device is checked (no fake items, no picks without levels, rangers keep their hawk)');
ok(SLOTS.join() === 'hat,shirt,shoes,weapon,trinket', 'five gear slots: hat, shirt, shoes, weapon, trinket');
ok(ITEMS.every(i => i.name.split(' ').length >= 2 && i.says.length > 20), `all ${ITEMS.length} gear items have flavourful names and descriptions`);
const p = newProgress('warrior');
giveItem(p, 'cone'); giveItem(p, 'viking'); giveItem(p, 'iron-boots');
ok(p.gear.hat === 'cone' && p.bag.includes('viking') && p.gear.shoes === 'iron-boots', 'new gear goes on if the slot is free, else into the bag');
wear(p, p.bag.indexOf('viking'));
ok(p.gear.hat === 'viking' && p.bag.includes('cone'), 'wearing from the bag swaps the old one into the bag');
ok(statsOf(p).hearts === 2 && gearPowers(p).map(g => g.id).join() === 'stomp', 'gear adds hearts, and the stomping boots add a STOMP button');

// --- gear powers and stats in the simulation
{
  const w = new World(buildRoom(checkRoomCard({ size: [12, 10], exits: ['S'], clutter: 'none', creatures: [{ kind: 'kobold', count: 3 }] }), 4), 4);
  w.addHero('s', 'warrior', 0, statsOf(p), false, gearPowers(p));
  const s = w.heroes.get('s')!;
  ok(s.maxHp === 8, 'two extra hearts from gear (6 + 2)');
  w.step();
  for (const m of w.monsters) { m.x = s.x + 1; m.y = s.y + (m.i - 1) * 0.5; m.state = 'recover'; m.t = 99; }
  w.inputs.set('s', { mx: 0, my: 0, a: [0, 0, 0, 0, 1, 0], e: [0, 0] });
  const ev = w.step();
  ok(ev.some(e => e.k === 'atk' && e.ab === 'stomp') && w.monsters.every(m => m.frozen > 0), 'STOMP dazes every monster around you');
  w.inputs.set('s', { mx: 0, my: 0, a: [0, 0, 0, 0, 2, 0], e: [0, 0] });
  ok(!w.step().some(e => e.k === 'atk'), 'and then it has to recharge');
}

// --- over the network
const sam: Hero = { id: 'sam000000002', name: 'Sam', cls: 'warrior', color: 'red', prog: { ...newProgress('warrior'), pocket: ['apple', 'rope'] } };
const evy: Hero = { id: 'evelyn000001', name: 'Evelyn', cls: 'ranger', color: 'purple' };
const gm = new GmSession({ table: 'Loot Test', gm: 'Dad', max: 5, public: false, url: URL });
await gm.start();
const a = new KidSession(sam, URL), b = new KidSession(evy, URL);
const moments: any[] = []; a.on('moment', (m: any) => moments.push(m));
await a.join({ code: gm.code }); await b.join({ code: gm.code });
await until(() => gm.party.size === 2);
const samP = () => a.party.find(m => m.id === sam.id)?.prog;
ok(gm.party.get(sam.id)!.prog.pocket.join() === 'apple,rope', 'the hero arrives with what they packed');
ok(gm.party.get(evy.id)!.prog.pet === 'hawk', 'the ranger arrives with a hawk');

gm.levelUp(sam.id);
ok(await until(() => moments.some(m => m.k === 'levelup' && m.id === sam.id && m.level === 2)), 'GM "Level up!" celebrates on every screen');
const choice = upgradeChoices(2, sam.id)[0].id;
a.pick(choice);
ok(await until(() => samP()?.picks.join() === choice), `Sam picks a reward (${choice}) and everyone's copy updates`);
a.pick(choice);
await wait(300);
ok(gm.party.get(sam.id)!.prog.picks.length === 1, 'no extra picks without another level');

gm.grant(sam.id, 'heart-necklace');
ok(await until(() => moments.some(m => m.k === 'loot' && m.item === 'heart-necklace' && m.where === 'worn') && samP()?.gear.trinket === 'heart-necklace'), 'the GM gives a trinket; it goes straight on (and gets the big reveal)');
a.gift({ slot: 'trinket' }, evy.id);
ok(await until(() => moments.some(m => m.k === 'gift' && m.to === evy.id) && b.party.find(m => m.id === evy.id)?.prog.gear.trinket === 'heart-necklace'), 'Sam gives it to Evelyn (a gift, no trading screens)');
a.usePocket(0);
ok(await until(() => moments.some(m => m.k === 'use' && m.item === 'apple' && m.eat) && samP()?.pocket.join() === 'rope'), 'Sam eats his apple');
a.usePocket(0);
ok(await until(() => moments.some(m => m.k === 'use' && m.item === 'rope' && !m.eat) && samP()?.pocket.join() === 'rope'), 'holding up the rope shows it to everyone (and keeps it)');

// Karma: a rough patch earns a helping hand on the dice.
gm.karma.set(sam.id, 3);
const r = gm.roll(sam.id, 'tricky', 0, '', 'try')!;
ok(r.bonus >= 2, `after a rough patch, a quiet +2 on the dice (bonus ${r.bonus})`);
gm.karma.set(sam.id, 0); gm.naughty(sam.id);
const r2 = gm.roll(sam.id, 'tricky', 0, '', 'try')!;
ok(r2.bonus < 0, `after being mean, the dice lean the other way (bonus ${r2.bonus})`);

// Saved on the kid's device: a new session brings the progress back.
const saved = a.party.find(m => m.id === sam.id)!.prog;
a.leave(); b.leave(); gm.stop();
const gm2 = new GmSession({ table: 'Next Week', gm: 'Mum', max: 5, public: false, url: URL });
await gm2.start();
const a2 = new KidSession({ ...sam, prog: saved }, URL);
await a2.join({ code: gm2.code });
ok(await until(() => gm2.party.get(sam.id)?.prog.picks.length === 1 && levelForXp(gm2.party.get(sam.id)!.prog.xp) === 2), 'next week, at a different table, Sam is still level 2 with his reward');
a2.leave(); gm2.stop();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
