// The testkit's settings and robot GM actions.
import { fromQuery, toQuery, PRESETS, ACTION_IDS, isCrazy, makeRng } from '../src/testkit/config';
import { RUN } from '../src/testkit/crazy';
import { findPath } from '../src/testkit/autopilot';
import { buildRoom } from '../src/game/room';
import { makeChunk } from '../src/game/dungeon';

let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const Q = (s: string) => new URLSearchParams(s);

// Settings: presets, link parameters, and links that reproduce a run.
{
  const n = fromQuery(Q('')), c = fromQuery(Q('mode=crazy'));
  ok(n.bot === null && !n.stats && !isCrazy(n), 'no parameters: no robot, no stats box, not crazy');
  ok(isCrazy(c) && ACTION_IDS.every(a => c.gm.crazy.actions[a] > 0) && c.gm.partTimeout === 60, 'the crazy preset switches every action on');
  const x = fromQuery(Q('bot=gm&mode=crazy&kids=3&length=long&theme=cave&seed=42&every=1-3&act.lock=0&act.say=9&part=90&respice=1&xp=0&rooms=0'));
  ok(x.bot === 'gm' && x.stats && x.gm.kids === 3 && x.gm.length === 'long' && x.gm.theme === 'cave' && x.seed === 42, 'link parameters set the robot GM');
  ok(x.gm.crazy.every[0] === 1 && x.gm.crazy.every[1] === 3 && x.gm.crazy.actions.lock === 0 && x.gm.crazy.actions.say === 9, 'each crazy action and the timing can be set');
  ok(x.gm.partTimeout === 90 && x.gm.respice === 1 && x.gm.xp === 0 && !x.gm.roomsBetween, 'pacing can be set');
  const back = fromQuery(Q(toQuery(x)));
  ok(JSON.stringify(back) === JSON.stringify(x), 'a copied test link starts exactly the same robot GM');
  const k = fromQuery(Q('bot=kid&code=abc-def&name=Zed&cls=wizard'));
  ok(k.bot === 'kid' && k.kid.code === 'ABCDEF' && k.kid.name === 'Zed' && k.kid.cls === 'wizard' && JSON.stringify(fromQuery(Q(toQuery(k)))) === JSON.stringify(k), 'robot hero settings round-trip too');
  const bad = fromQuery(Q('bot=hacker&kids=999&length=huge&theme=lava&cls=dragon&every=x&act.say=-5&respice=7'));
  ok(bad.bot === null && bad.gm.kids === 8 && bad.gm.length === 'short' && bad.gm.theme === 'mixed' && bad.kid.cls === 'random' && bad.gm.crazy.actions.say === 0 && bad.gm.respice === 1, 'nonsense settings are clamped or ignored');
  const a = makeRng(7), b = makeRng(7);
  ok(Array.from({ length: 5 }, a).join() === Array.from({ length: 5 }, b).join(), 'a seed repeats the same random choices');
  ok(JSON.stringify(PRESETS.normal()) !== JSON.stringify(PRESETS.crazy()), 'the presets differ');
}

// The robot hero can find its way through a generated dungeon.
{
  const room = buildRoom(makeChunk('chasm', 'cave', 0.5, 9), 9);
  const s = room.spawns[0], e = room.exit!;
  const path = findPath(room, s.x, s.y, e.x + 0.5, e.y + 0.5);
  ok(path.length > 10 && path[path.length - 1] === e.y * room.w + e.x, 'a path from the way in to the way on, across the chasm bridge');
}

// Every crazy action works against a real GM session (through a relay), with and without a dungeon running.
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const gm = new GmSession({ table: 'Crazy Test', gm: 'Bot', max: 4, public: false, url: URL });
  await gm.start();
  const kid = new KidSession({ id: 'crazykid0001', name: 'Kid', cls: 'warrior', color: 'red' }, URL);
  await kid.join({ code: gm.code });
  await new Promise(r => setTimeout(r, 300));
  const rng = makeRng(1);
  const failed: string[] = [];
  for (const phase of ['no room', 'dungeon']) {
    if (phase === 'dungeon') { const { makeDungeon } = await import('../src/game/dungeon'); gm.startDungeon(makeDungeon('dungeon', 'short', 3)); }
    for (const a of ACTION_IDS) for (let i = 0; i < 4; i++) try { RUN[a]({ gm, rng }); } catch (e: any) { failed.push(`${phase}/${a}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 300));
  }
  ok(failed.length === 0, 'all crazy actions run without errors' + (failed.length ? ': ' + failed.join('; ') : ''));
  await new Promise(r => setTimeout(r, 4500));        // let the delayed parts (dice, unlocking) finish
  ok(gm.party.size === 1 && kid.party.length === 1, 'the hero is still at the table afterwards');
  gm.stop(); kid.leave();
}
// Headless robot heroes (the robot GM's own robots): join through the relay and actually play.
{
  const { GmSession } = await import('../src/net/session');
  const { HeadlessRobot } = await import('../src/testkit/headless');
  const { PRESET_ROOMS } = await import('../src/game/cards');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const gm = new GmSession({ table: 'Robot Fill', gm: 'Bot', max: 8, public: false, url: URL });
  await gm.start();
  const robots = [new HeadlessRobot('random', URL), new HeadlessRobot('wizard', URL)];
  await Promise.all(robots.map(r => r.join(gm.code)));
  await new Promise(r => setTimeout(r, 300));
  ok(gm.party.size === 2 && robots[1].hero.cls === 'wizard', 'two robot heroes joined (one wizard, as asked)');
  gm.startScene(PRESET_ROOMS[0]);
  await new Promise(r => setTimeout(r, 400));
  const start = [...gm.world!.heroes.values()].map(h => [h.x, h.y]);
  await new Promise(r => setTimeout(r, 4000));
  const moved = [...gm.world!.heroes.values()].filter((h, i) => Math.hypot(h.x - start[i][0], h.y - start[i][1]) > 1).length;
  ok(moved === 2, `both robot heroes walk around by themselves (${moved} moved)`);
  for (const r of robots) r.leave();
  await new Promise(r => setTimeout(r, 500));
  ok([...gm.party.values()].every(p => !p.online), 'removing the robots takes them off the table');
  gm.stop();
}
if (fails) { console.log(`${fails} FAILED`); process.exit(1); } else { console.log('all passed'); process.exit(0); }
