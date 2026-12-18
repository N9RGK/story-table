// More heroes: new classes, kinds, table rules.
import { GmSession, KidSession } from '../src/net/session';
import { Hero, checkRules } from '../src/net/protocol';
import { World, SimEvent, Input, ABILITIES, MAX_HP } from '../src/game/sim';
import { buildRoom } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { NO_STATS, newProgress } from '../src/game/progress';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }
const run = (w: World, n: number) => { const ev: SimEvent[] = []; for (let i = 0; i < n; i++) ev.push(...w.step()); return ev; };
const room = (o: any = {}, seed = 5) => new World(buildRoom(checkRoomCard({ size: [12, 10], exits: ['S'], clutter: 'none', ...o }), seed), seed);
let presses = 0;
const press = (w: World, id: string, i: number) => { const a = [0, 0, 0, 0, 0, 0]; a[i] = ++presses; w.inputs.set(id, { mx: 0, my: 0, a, e: [0, 0] }); };
const near = (w: World, h: any, d = 0.9) => { for (const m of w.monsters) { m.x = h.x + d; m.y = h.y; m.kx = m.ky = 0; m.state = 'recover'; m.t = 99; } };

ok(['paladin', 'barbarian', 'thief'].every(c => ABILITIES[c as 'thief'].length >= 2 && ABILITIES[c as 'thief'].length <= 4), 'the new classes have 2 to 4 buttons each');
ok(MAX_HP.paladin === 7 && MAX_HP.thief === 4, 'the paladin is the tank (7 hearts)');

// Paladin: rally shields friends; dazzle stuns everything nearby.
{
  const w = room({ creatures: [{ kind: 'kobold', count: 3 }] });
  w.addHero('p', 'paladin'); w.addHero('f', 'wizard'); run(w, 1);
  const p = w.heroes.get('p')!, f = w.heroes.get('f')!;
  f.x = p.x + 1; f.y = p.y;
  press(w, 'p', 1); run(w, 1);
  ok(f.shield > 0 && p.shield > 0, 'Rally: a shield bubble for everyone nearby');
  near(w, p, 1.5);
  press(w, 'p', 2); run(w, 1);
  ok(w.monsters.every(m => m.frozen > 0), 'Dazzle: every monster nearby is stunned');
}
// Barbarian: berserk hits much harder, then goes scrawny.
{
  const w = room({ creatures: [{ kind: 'skeleton', count: 1 }] });
  w.addHero('b', 'barbarian'); run(w, 1);
  const b = w.heroes.get('b')!, m = w.monsters[0];
  near(w, b); m.hp = 50; b.ax = 1; b.ay = 0;
  press(w, 'b', 0); run(w, 1);
  const normal = 50 - m.hp;
  press(w, 'b', 1); run(w, 1);
  ok(b.berserk > 0, 'BERSERK!');
  m.hp = 50; near(w, b); run(w, 12);
  press(w, 'b', 0); run(w, 1);
  const angry = 50 - m.hp;
  ok(angry >= normal + 2, `berserk hits much harder (${normal} → ${angry})`);
  run(w, 110);
  ok(b.berserk <= 0 && b.scrawny > 0, '...then they go all scrawny and puffed out');
}
// Thief: vanish (monsters lose you), disarm traps, pickpocket only if allowed.
{
  const w = room({ creatures: [{ kind: 'goblin', count: 1 }], traps: 1 });
  w.addHero('t', 'thief'); run(w, 1);
  const t = w.heroes.get('t')!, g = w.monsters[0];
  press(w, 't', 1); run(w, 1);
  g.x = t.x + 3; g.y = t.y; g.state = 'wander'; g.t = 0;
  run(w, 10);
  ok(t.vanish > 0 && g.state === 'wander', 'Vanish: *poof*, and the goblin can\'t find you');
  const trap = w.room.traps[0];
  t.x = trap.x + 0.5; t.y = trap.y + 0.5;
  const ev = run(w, 20);
  ok(ev.some(e => e.k === 'disarm') && !ev.some(e => e.k === 'trap'), 'thieves disarm traps instead of setting them off');
  near(w, t);
  press(w, 't', 2); const toss = run(w, 1);
  ok(toss.some(e => e.k === 'atk' && e.ab === 'toss') && !toss.some(e => e.k === 'yoink'), 'with stealing off, the third button tosses a dagger');
  const w2 = room({ creatures: [{ kind: 'goblin', count: 1 }] });
  w2.addHero('t', 'thief', 0, NO_STATS, false, [], 'human', true); run(w2, 1);
  near(w2, w2.heroes.get('t')!);
  press(w2, 't', 2); const y = run(w2, 1);
  ok(y.some(e => e.k === 'yoink') && w2.heroes.get('t')!.gold > 0, 'with stealing on (older kids), it\'s a pickpocket: YOINK!');
}
// Kinds.
{
  const w = room({ creatures: [{ kind: 'rat', count: 2 }] });
  w.addHero('o', 'warrior', 0, NO_STATS, false, [], 'orc');
  w.addHero('m', 'warrior', 0, NO_STATS, false, [], 'mermaid');
  w.addHero('d', 'warrior', 0, NO_STATS, false, [], 'dragonkin');
  w.addHero('h', 'warrior');
  run(w, 1);
  ok(w.heroes.get('o')!.maxHp === MAX_HP.warrior + 1, 'orcs get an extra heart');
  ok(w.heroes.get('m')!.speedMul < 0.7, 'mermaids flop slowly on land');
  const d = w.heroes.get('d')!;
  ok((d.gearPowers[0]?.id as string) === 'dragon', 'dragonkin get a Dragon form button');
  press(w, 'd', 4); run(w, 1);
  ok(d.dragon > 0, 'and turn into a baby dragon');
  near(w, d, 1.2); d.ax = 1; d.ay = 0;
  press(w, 'd', 1); const ev = run(w, 1);
  ok(ev.some(e => e.k === 'atk' && e.ab === 'breath') && ev.some(e => e.k === 'hit'), 'whose fire breath scorches what\'s in front of them');
}

// Table rules over the network.
const gm = new GmSession({ table: 'Rules Test', gm: 'Dad', max: 5, public: true, url: URL,
  rules: checkRules({ classes: ['warrior', 'wizard', 'ranger', 'healer', 'paladin', 'barbarian'], kinds: ['human', 'elf', 'halfling'], steal: false }) });
await gm.start();
const thief: Hero = { id: 'thief0000001', name: 'Sly', cls: 'thief', color: 'purple', prog: newProgress('thief') };
const elf: Hero = { id: 'elf000000002', name: 'Lia', cls: 'ranger', color: 'green', kind: 'elf', prog: newProgress('ranger') };
const a = new KidSession(thief, URL);
let err: any = null;
try { await a.join({ code: gm.code }); } catch (e) { err = e; }
ok(err?.code === 'not-allowed', 'a thief is turned away when the GM has thieves switched off');
a.leave();
const b = new KidSession(elf, URL);
await b.join({ code: gm.code });
ok(b.rules.classes.includes('paladin') && !b.rules.classes.includes('thief') && b.rules.kinds.includes('elf'), 'kids get the table\'s rules when they join');
ok(await until(() => gm.party.get(elf.id)?.kind === 'elf'), 'an elf ranger is welcome (and stays an elf)');
const listed = (await (await import('../src/net/session')).makeMeetpoint(URL));
await listed.connect();
const rooms = await listed.list();
ok(rooms.find(r => r.info?.tid === gm.tid)?.info.rules?.kinds.join() === 'human,halfling,elf', 'the table list shows which heroes are allowed');
listed.close();
// Halfling luck on the dice.
const hal: Hero = { id: 'half00000003', name: 'Pip', cls: 'healer', color: 'yellow', kind: 'halfling', prog: newProgress('healer') };
const c = new KidSession(hal, URL);
await c.join({ code: gm.code });
await until(() => gm.party.size === 2);
const r = gm.roll(hal.id, 'tricky', 0, '', 'try')!;
ok(r.bonus === 1, 'halflings are a little bit lucky (+1)');
b.leave(); c.leave(); gm.stop();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
