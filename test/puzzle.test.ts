// Quests, puzzles, traps and mimics.
import { GmSession, KidSession } from '../src/net/session';
import { Hero } from '../src/net/protocol';
import { World, SimEvent, Input } from '../src/game/sim';
import { buildRoom, T, solidAt } from '../src/game/room';
import { checkRoomCard, PRESET_ROOMS } from '../src/game/cards';
import { TableState } from '../src/game/challenge';
import { newProgress, levelForXp } from '../src/game/progress';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }
const run = (w: World, n: number) => { const ev: SimEvent[] = []; for (let i = 0; i < n; i++) ev.push(...w.step()); return ev; };
const input = (o: Partial<Input> = {}): Input => ({ mx: 0, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0], ...o });

// --- every puzzle preset builds properly on many seeds
const puzzles = PRESET_ROOMS.filter(c => c.puzzle);
let built = 0, total = 0;
for (const card of puzzles) for (let seed = 1; seed <= 60; seed++) {
  total++;
  const r = buildRoom(card, seed);
  const k = card.puzzle!.kind;
  const partsOk = k === 'plates' ? r.plates.length === card.puzzle!.count : k === 'levers' ? r.levers.length === card.puzzle!.count
    : k === 'block' ? r.blocks.length === 1 && r.plates.length === 1 : r.keyProp >= 0;
  const gateOk = !!r.gate && r.tiles[r.gate.y * r.w + r.gate.x] === T.Gate;
  const chests = r.props.filter(p => p.kind === 'chest' && p.x > r.gate!.x).length;
  if (partsOk && gateOk && chests >= 1) built++;
  else console.log('  bad', card.title, seed, { partsOk, gateOk, chests });
}
ok(built === total, `all ${puzzles.length} puzzle rooms build with a gate, their puzzle parts and treasure behind (${built}/${total})`);

const mk = (o: any, seed = 3) => { const w = new World(buildRoom(checkRoomCard({ size: [14, 10], exits: ['S'], clutter: 'none', ...o }), seed), seed); return w; };

// --- plates: everyone together
{
  const w = mk({ puzzle: { kind: 'plates', count: 2 } });
  w.addHero('a', 'warrior'); w.addHero('b', 'wizard');
  const [p1, p2] = w.room.plates;
  const a = w.heroes.get('a')!, b = w.heroes.get('b')!;
  a.x = p1.x + 0.5; a.y = p1.y + 0.5;
  let ev = run(w, 30);
  ok(!w.room.gateOpen && ev.some(e => e.k === 'plate' && e.on === 1), 'one plate pressed: the gate stays shut');
  b.x = p2.x + 0.5; b.y = p2.y + 0.5;
  ev = run(w, 30);
  ok(w.room.gateOpen && ev.some(e => e.k === 'gate'), 'both plates pressed together: the gate opens');
  ok(!solidAt(w.room, w.room.gate!.x + 0.5, w.room.gate!.y + 0.5), 'and you can walk through it');
}
// --- levers: whack them all
{
  const w = mk({ puzzle: { kind: 'levers', count: 3 } });
  w.addHero('a', 'warrior'); run(w, 1);
  const a = w.heroes.get('a')!;
  let n = 0;
  for (const l of w.room.levers) {
    a.x = l.x + 0.5 + (solidAt(w.room, l.x + 1.5, l.y + 0.5) ? -1 : 1); a.y = l.y + 0.5; a.ax = l.x + 0.5 - a.x; a.ay = 0;
    w.inputs.set('a', input({ a: [++n, 0, 0, 0, 0, 0] }));
    run(w, 12);
  }
  ok(w.levers.every(Boolean) && w.room.gateOpen, 'whacking all three levers opens the gate');
}
// --- block: push it onto the plate
{
  const w = mk({ puzzle: { kind: 'block', count: 1 } }, 7);
  w.addHero('a', 'warrior');
  const blk = w.room.blocks[0], plate = w.room.plates[0], a = w.heroes.get('a')!;
  a.x = blk.x - 0.5; a.y = blk.y + 0.5;
  w.inputs.set('a', input({ mx: 1 }));
  const ev = run(w, 80);
  ok(ev.filter(e => e.k === 'push').length >= 2 && w.room.blocks[0].x === plate.x, `pushing the block twice puts it on the plate (block at ${w.room.blocks[0].x}, plate at ${plate.x})`);
  ok(w.room.gateOpen, 'the block holds the plate down and the gate opens');
}
// --- traps: click, uh-oh, then something silly
{
  const seen = new Set<string>();
  for (let seed = 1; seed < 40; seed++) {
    const w = mk({ traps: 2 }, seed);
    w.addHero('a', 'healer');
    const a = w.heroes.get('a')!, t = w.room.traps[0];
    if (!t) continue;
    a.x = t.x + 0.5; a.y = t.y + 0.5; a.inv = 0;
    const ev = run(w, 20);
    const c = ev.find(e => e.k === 'click'), tr = ev.find(e => e.k === 'trap') as any;
    if (c && tr) seen.add(tr.trap);
    if (tr?.trap === 'ice') {
      ok(a.frozen > 0, 'ice freezes the hero');
      for (let k = 1; k <= 8 && a.frozen > 0; k++) { w.inputs.set('a', input({ a: [k, 0, 0, 0, 0, 0] })); w.step(); }
      ok(a.frozen <= 0, 'mashing buttons breaks out of the ice');
    }
  }
  ok(['spikes', 'ice', 'lightning', 'slime'].every(k => seen.has(k)), `traps go click, then: ${[...seen].join(', ')}`);
}
// --- mimics
{
  const w = mk({ creatures: [{ kind: 'mimic', count: 1 }] });
  w.addHero('a', 'warrior'); run(w, 1);
  const m = w.monsters[0], a = w.heroes.get('a')!;
  ok(m.state === 'disguised' && !w.cleared, 'a mimic sits pretending to be a chest');
  a.x = m.x - 1; a.y = m.y;
  const ev = run(w, 3);
  ok(ev.some(e => e.k === 'mimic') && m.state !== 'disguised', 'walk up to it: SURPRISE!');
  m.hp = 1; m.state = 'recover'; m.t = 99; a.x = m.x - 0.9; a.y = m.y; a.ax = 1; a.ay = 0;
  w.inputs.set('a', input({ a: [1, 0, 0, 0, 0, 0] }));
  const ev2 = run(w, 3);
  ok(ev2.some(e => e.k === 'defeat') && ev2.some(e => e.k === 'loot'), 'beat it and it coughs up treasure');
}

// --- over the network: the key gate and quests
const sam: Hero = { id: 'sam000000002', name: 'Sam', cls: 'warrior', color: 'red', prog: newProgress('warrior') };
const gm = new GmSession({ table: 'Puzzle Test', gm: 'Dad', max: 5, public: false, url: URL });
await gm.start();
const a = new KidSession(sam, URL);
const moments: any[] = []; a.on('moment', (m: any) => moments.push(m));
let st: TableState | null = null; a.on('table', (t: TableState) => st = t);
await a.join({ code: gm.code });
await until(() => gm.party.size === 1);

gm.startScene({ title: 'Key test', size: [13, 10], exits: ['S'], clutter: 'none', puzzle: { kind: 'key', count: 1 } });
await until(() => !!a.room);
const w = gm.world!, g = w.room.gate!, hero = w.heroes.get(sam.id)!;
let kidSeesOpen = false; a.on('state', (sn: any) => { if (sn.z?.o) kidSeesOpen = true; });
const bump = () => { hero.x = g.x - 0.5; hero.y = g.y + 0.5; hero.lockedT = 0; w.inputs.set(sam.id, input({ mx: 1 })); };
bump();
ok(await until(() => moments.some(m => m.k === 'locked')), 'no key: "It\'s locked! Find a key."');
// Smash the pot with the key in it.
const kp = w.room.props[w.room.keyProp];
w.inputs.set(sam.id, input());
await wait(100);
{ // stand beside the pot on an open side (heroes pop out of walls)
  const free = (x: number, y: number) => [[-.3, -.3], [.3, -.3], [-.3, .3], [.3, .3]].every(([p, q]) => !solidAt(w.room, x + p, y + q));
  const [dx, dy] = [[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]].find(([p, q]) => free(kp.x + p, kp.y + q)) || [-0.8, 0];
  hero.x = kp.x + dx; hero.y = kp.y + dy; hero.ax = -Math.sign(dx); hero.ay = -Math.sign(dy);
}
w.inputs.set(sam.id, input({ a: [1, 0, 0, 0, 0, 0] }));
ok(await until(() => gm.party.get(sam.id)!.prog.pocket.some(i => i.includes('key'))), 'smashing the right pot finds the key (into the pocket)');
bump();
ok(await until(() => !!w.room.gateOpen && kidSeesOpen), 'bump the gate with the key: it opens on every screen');
ok(!gm.party.get(sam.id)!.prog.pocket.some(i => i.includes('key')), 'and the key is used up');
gm.endScene();

gm.setQuest('Find Prince Pip', ['Find the cave', 'Rescue Pip']);
ok(await until(() => st?.quests?.[0]?.title === 'Find Prince Pip' && st.quests[0].goals.length === 2), 'a hand-ticked quest reaches the kids, with its goals');
const xp0 = gm.party.get(sam.id)!.prog.xp;
gm.toggleGoal(gm.quests[0].goals[0].id);
ok(await until(() => st?.quests?.[0]?.goals[0].done === true) && gm.party.get(sam.id)!.prog.xp > xp0, 'ticking a goal off shows on the scroll and gives experience');
gm.toggleGoal(gm.quests[0].goals[1].id);
ok(await until(() => st?.quests?.[0]?.done === true), 'quest complete!');

a.leave(); gm.stop();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
