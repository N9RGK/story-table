// Dungeon chunks and plans: every chunk builds, is connected end to end, and plays.
import { buildRoom, T, solidAt } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { makeDungeon, makeChunk, respice, kindFromWords, CHUNK_KINDS } from '../src/game/dungeon';
import { World, SimEvent, Input } from '../src/game/sim';

let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

function reach(room: ReturnType<typeof buildRoom>) {
  const { w, h } = room, seen = new Uint8Array(w * h);
  const s = room.spawns[0]; const start = Math.floor(s.y) * w + Math.floor(s.x);
  const q = [start]; seen[start] = 1;
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j]) continue;
      if (solidAt(room, nx + 0.5, ny + 0.5)) continue;
      seen[j] = 1; q.push(j);
    }
  }
  return seen;
}

let good = 0, total = 0, monsters = 0, pits = 0, rocks = 0, bridges = 0, water = 0;
for (const theme of ['dungeon', 'cave', 'forest', 'desert', 'mountain', 'sky'] as const) for (const kind of CHUNK_KINDS) for (let seed = 1; seed <= 12; seed++) {
  total++;
  const card = makeChunk(kind, theme, 0.5, seed * 7919);
  const room = buildRoom(card, seed);
  const seen = reach(room);
  const ex = room.exit!;
  let floor = 0, unreached = 0;
  for (let i = 0; i < room.w * room.h; i++) {
    const t = room.tiles[i];
    if (t === T.Pit) pits++; if (t === T.Rock) rocks++; if (t === T.Bridge) bridges++; if (t === T.Water) water++;
    if ((t === T.Floor || t === T.Bridge) && !room.props.some(p => p.solid && Math.floor(p.y) * room.w + Math.floor(p.x) === i)) { floor++; if (!seen[i]) unreached++; }
  }
  const exitOk = !!ex && seen[ex.y * room.w + ex.x] === 1;
  const wanted = card.creatures.reduce((s, c) => s + c.count, 0);
  monsters += room.monsters.length;
  const spawnsOk = room.spawns.length === 8 && room.spawns.every(s => !solidAt(room, s.x, s.y));
  const bossOk = !card.creatures.some(c => c.boss) || room.monsters.some(m => m.boss);
  if (theme === 'sky' && unreached <= 60) unreached = 0;       // bonus islands out in the sky: only flyers get there (on purpose)
  if (exitOk && unreached === 0 && spawnsOk && bossOk && floor > 200 && room.monsters.length >= Math.min(wanted, 3)) good++;
  else console.log('  bad', theme, kind, seed, { exitOk, unreached, spawnsOk, bossOk, floor, m: room.monsters.length, wanted });
}
ok(good === total, `${good}/${total} chunks connected from the way in to the way on, with monsters placed`);
ok(pits > 0 && rocks > 0 && bridges > 0 && water > 0, `obstacles appear: ${pits} pit tiles, ${rocks} rocks, ${bridges} bridge planks, ${water} river tiles`);

// Rivers: every river crossing has water and a bridge; water stops walkers but not bats, arrows or mermaids.
{
  let ok1 = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const room = buildRoom(makeChunk('river', 'forest', 0.4, seed * 31), seed);
    const t = Array.from(room.tiles);
    if (t.includes(T.Water) && t.includes(T.Bridge)) ok1++;
  }
  ok(ok1 === 10, `river crossings always have a river and a bridge (${ok1}/10)`);
  const room = buildRoom(makeChunk('river', 'cave', 0.4, 77), 77);
  const i = Array.from(room.tiles).indexOf(T.Water), x = i % room.w + 0.5, y = ((i / room.w) | 0) + 0.5;
  ok(solidAt(room, x, y) && !solidAt(room, x, y, true) && !solidAt(room, x, y, false, true), 'water: solid to walkers, open to flyers and swimmers');
  ok(kindFromWords('a rushing river blocks the way!') === 'river', 'the GM saying "river" picks a river crossing');
  // Sky islands: bridges between islands, open sky all round, and treasure islands only flyers reach
  let bonus = 0, bridgesOk = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const sky = buildRoom(makeChunk('hall', 'sky', 0.4, seed * 13), seed);
    const t = Array.from(sky.tiles);
    if (t.includes(T.Bridge) && t.filter(x => x === T.Pit).length > t.length * 0.25) bridgesOk++;
    const seen = reach(sky);
    if (sky.props.some(p => p.kind === 'chest' && !seen[Math.floor(p.y) * sky.w + Math.floor(p.x)] && !seen[(Math.floor(p.y) + 1) * sky.w + Math.floor(p.x)])) bonus++;
  }
  ok(bridgesOk === 12, `sky islands: open sky with plank bridges between the islands (${bridgesOk}/12)`);
  ok(bonus >= 6, `most sky places have a treasure island only flyers can reach (${bonus}/12)`);
  const plan = makeDungeon('desert', 'long', 3), plan2 = makeDungeon('mountain', 'long', 3);
  ok(plan.chunks.every(c => c.card.theme === 'desert' && !c.card.obstacles?.river) && plan2.chunks.every(c => c.card.theme === 'mountain'), 'desert and mountain dungeons (no rivers in the desert)');
}

// Same card + seed builds the same chunk (every device must agree).
{
  const card = makeChunk('cave', 'cave', 0.3, 42);
  const a = buildRoom(card, 9), b = buildRoom(card, 9);
  ok(a.tiles.join() === b.tiles.join() && a.props.length === b.props.length && a.monsters.length === b.monsters.length, 'chunks are deterministic');
  const round = checkRoomCard(JSON.parse(JSON.stringify(card)));
  ok(JSON.stringify(round) === JSON.stringify(card), 'chunk cards survive the network check unchanged');
}

// Plans: entrance first, boss last, no kind twice in a row; re-spicing swaps one chunk.
{
  const p = makeDungeon('dungeon', 'medium', 5);
  ok(p.chunks.length === 5 && p.chunks[0].kind === 'entrance' && ['lair', 'throne'].includes(p.chunks[4].kind), 'a medium dungeon is entrance, 3 chunks, then the boss');
  ok(p.chunks.every((c, i) => i === 0 || c.kind !== p.chunks[i - 1].kind), 'no chunk kind twice in a row');
  const q = respice(p, 2, 'throne', 'The Goblin Throne');
  ok(q.chunks[2].kind === 'throne' && q.chunks[2].card.title === 'The Goblin Throne' && q.chunks[1] === p.chunks[1], 're-spice changes only that chunk');
  ok(kindFromWords('You push open the doors... it\'s the THRONE room!') === 'throne' && kindFromWords('a rickety rope bridge over a chasm') === 'chasm' && kindFromWords('hmm') === null, 'the GM\'s words pick a chunk kind');
}

// Walking to the far end raises the "exit" event once.
{
  const card = makeChunk('hall', 'dungeon', 0, 3);
  card.creatures = [];
  const room = buildRoom(card, 3);
  const w = new World(room, 3);
  w.addHero('h1', 'warrior');
  const h = w.heroes.get('h1')!;
  const ev: SimEvent[] = [];
  for (let i = 0; i < 5; i++) ev.push(...w.step());
  ok(!ev.some(e => e.k === 'exit'), 'no exit event at the start');
  h.x = room.exit!.x + 0.5; h.y = room.exit!.y + 0.5;
  for (let i = 0; i < 5; i++) ev.push(...w.step());
  ok(ev.filter(e => e.k === 'exit').length === 1, 'standing at the door or stairs raises one exit event');
}

// Arrows fly over pits; heroes can't walk into them.
{
  let found = false;
  for (let seed = 1; seed < 40 && !found; seed++) {
    const room = buildRoom(makeChunk('chasm', 'cave', 0.5, seed), seed);
    for (let i = 0; i < room.w * room.h && !found; i++) if (room.tiles[i] === T.Pit) {
      const x = i % room.w + 0.5, y = Math.floor(i / room.w) + 0.5;
      ok(solidAt(room, x, y) && !solidAt(room, x, y, true), 'a pit blocks walking but not flying');
      found = true;
    }
  }
  ok(found, 'found a chasm to test');
}

// Print one chunk as a picture, for a human eye.
{
  const room = buildRoom(makeChunk('chasm', 'dungeon', 0.5, 77), 77);
  const ch = ['.', '#', 'D', 'G', ' ', 'o', '='];
  const rows: string[] = [];
  for (let y = 0; y < room.h; y++) {
    let line = '';
    for (let x = 0; x < room.w; x++) {
      const m = room.monsters.find(m => Math.floor(m.x) === x && Math.floor(m.y) === y);
      const p = room.props.find(p => Math.floor(p.x) === x && Math.floor(p.y) === y);
      line += room.exit!.x === x && room.exit!.y === y ? 'X' : m ? (m.boss ? 'B' : 'm') : p ? p.kind[0] : room.spawns.some(s => Math.floor(s.x) === x && Math.floor(s.y) === y) ? '@' : ch[room.tiles[y * room.w + x]];
    }
    rows.push(line);
  }
  console.log(rows.join('\n'));
}
// Over the network: the GM runs a dungeon, kids build the same chunks, and move on at the break.
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  const until = async (f: () => boolean, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; };
  const gm = new GmSession({ table: 'Dungeon Test', gm: 'Dad', max: 4, public: false, url: URL });
  await gm.start();
  const kid = new KidSession({ id: 'pip000000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
  await kid.join({ code: gm.code });
  await until(() => gm.party.size === 1);
  let scenes = 0, exits = 0; kid.on('scene', () => scenes++); kid.on('event', (e: any) => { if (e.k === 'exit') exits++; });
  const plan = makeDungeon('cave', 'short', 99, 'Test Caves');
  gm.startDungeon(plan);
  ok(await until(() => scenes === 1 && !!kid.room && kid.room.w === gm.world!.room.w), 'the kid built the first chunk');
  ok(JSON.stringify(kid.room!.tiles) === JSON.stringify(gm.world!.room.tiles), 'kid chunk matches the GM chunk exactly');
  const ex = gm.world!.room.exit!, h = gm.world!.heroes.get('pip000000001')!;
  h.x = ex.x + 0.5; h.y = ex.y + 0.5;
  ok(await until(() => exits === 1), 'the kid hears that the way on was found');
  gm.respiceNext('throne', 'The Mushroom Throne');
  ok(gm.dungeon!.plan.chunks[1].card.title === 'The Mushroom Throne', 'the GM re-spiced the next part');
  // The breather: what everyone did, then the map; the room waits behind it.
  let trip: any = null; kid.on('travel', (t: any) => { trip = t; });
  h.gold += 7;
  gm.breatherMs = 20000;                                       // long: being ready is what ends it
  ok(gm.nextChunk() && !!gm.travel && scenes === 1, 'going on starts a breather first, not the next room');
  ok(await until(() => !!trip && trip.to === 1 && trip.route.length === plan.chunks.length && trip.route[1].title === 'The Mushroom Throne'), 'the kid gets the breather with the map of the dungeon');
  ok(trip?.sum.find((x: any) => x.id === 'pip000000001')?.gold === 7, 'and what each hero found in that room');
  const tickBefore = gm.world!.tick; await new Promise(r => setTimeout(r, 400));
  ok(gm.world!.tick === tickBefore, 'the old room stands still during the breather');
  gm.breatherMinMs = 600;
  kid.busy(true);                                              // opened My hero to change gear
  ok(await until(() => !!trip && (trip.busy || []).includes('pip000000001')), 'changing gear during the breather: everyone sees 🎒, and the countdown waits');
  kid.ready(true);
  await new Promise(r => setTimeout(r, 900));
  ok(scenes === 1, 'even "ready" doesn\'t go on while someone is still changing gear');
  kid.busy(false); kid.ready(true);
  ok(await until(() => !!trip && trip.ready.includes('pip000000001')), 'the kid says they\'re ready and everyone sees it');
  ok(await until(() => scenes === 2 && kid.room?.card.title === 'The Mushroom Throne', 5000), 'every hero ready: everyone moves on to the re-spiced chunk');
  ok(!gm.travel, 'the breather is over');
  ok(JSON.stringify(kid.room!.tiles) === JSON.stringify(gm.world!.room.tiles), 'and it matches too');
  // Someone watching: sees the scene and the state, isn't a hero, and leaves no trace.
  const watcher = new KidSession({ id: 'watch0000001', name: 'Grandma', cls: 'warrior', color: 'blue' }, URL, true);
  let wScenes = 0, wStates = 0;
  watcher.on('scene', () => wScenes++); watcher.on('state', () => wStates++);
  await watcher.join({ code: gm.code });
  ok(await until(() => wScenes === 1 && wStates > 5), 'a watcher sees the current room and live state');
  ok(gm.party.size === 1 && gm.watchers.size === 1 && [...gm.watchers.values()][0] === 'Grandma', 'a watcher is not a hero, but the GM sees who is watching');
  ok(JSON.stringify(watcher.room!.tiles) === JSON.stringify(gm.world!.room.tiles), 'the watcher builds the same map');
  watcher.leave();
  ok(await until(() => gm.watchers.size === 0), 'the watcher leaving is noticed');
  gm.stop(); kid.leave?.();
}

// The GM's page reloads mid-dungeon: the table is picked up again and the kid finds it by itself.
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const until = async (f: () => boolean, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
  const gm1 = new GmSession({ table: 'Reload Table', gm: 'Dad', max: 4, public: true, url: URL });
  await gm1.start();
  const kid = new KidSession({ id: 'reload000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
  await kid.join({ code: gm1.code });
  await until(() => gm1.party.size === 1);
  gm1.startDungeon(makeDungeon('cave', 'short', 5, 'Reload Caves'));
  gm1.nextChunk(0);                                            // straight in, no breather
  gm1.setQuest('Find the sock', ['Look']);
  gm1.giveXpAll(70);
  await until(() => !!kid.room);
  const saved = JSON.parse(JSON.stringify(gm1.saveState()));
  let rejoined = 0, scenes = 0; kid.on('rejoined', () => rejoined++); kid.on('scene', () => scenes++);
  (gm1 as any).stopped = true; clearInterval((gm1 as any).beat); (gm1 as any).clock.stop(); gm1.mp.close();   // the GM's page goes away (no goodbye)
  await new Promise(r => setTimeout(r, 1500));
  const gm2 = new GmSession({ ...saved.opts, url: URL });
  gm2.resume(saved);
  await gm2.start();                                           // ...and comes back with the saved table
  ok(gm2.tid === gm1.tid && gm2.dungeon?.index === 1 && gm2.table.quests?.[0]?.title === 'Find the sock', 'the table comes back with its id, dungeon place and quest');
  ok(await until(() => rejoined === 1 && gm2.party.get('reload000001')?.online === true, 20000), 'the kid finds the table again by itself');
  ok((gm2.party.get('reload000001')?.prog.xp || 0) >= 70, 'the hero keeps its XP');
  ok(await until(() => scenes >= 1 && kid.room?.card.title === gm2.scene?.card.title && JSON.stringify(kid.room!.tiles) === JSON.stringify(gm2.world!.room.tiles)), 'and is back in the same dungeon part');
  gm2.stop(); kid.leave();
}

// Pause and game speed: anyone can pause, the room stands still, the speed is sent to the kids.
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const until = async (f: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
  const gm = new GmSession({ table: 'Pause Table', gm: 'Dad', max: 4, public: false, url: URL });
  await gm.start();
  const a = new KidSession({ id: 'pause0000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
  await a.join({ code: gm.code });
  await until(() => gm.party.size === 1);
  gm.setPace('calm');
  gm.startScene(makeChunk('cave', 'cave', 0.3, 4));
  let snap: any = null; a.on('state', (s: any) => { snap = s; });
  ok(await until(() => snap?.v === 60), 'the kid is told the game speed (calm)');
  let pausedBy = ''; a.on('pause', (on: boolean, by: string) => { pausedBy = on ? by : ''; });
  a.pause(true);
  ok(await until(() => gm.paused && pausedBy === 'Pip' && snap?.pz === 1), 'a kid can pause the game for everyone');
  const t0 = gm.world!.tick, h = gm.world!.heroes.get('pause0000001')!, x0 = h.x;
  gm.world!.inputs.set(h.id, { mx: 1, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
  await new Promise(r => setTimeout(r, 500));
  ok(h.x === x0, 'nothing moves while paused');
  a.pause(false);
  ok(await until(() => !gm.paused && snap?.pz !== 1), 'and anyone can start it again');
  gm.setPace('zippy');
  ok(await until(() => snap?.v === 100), 'the GM can change the speed in the middle of a room');
  gm.stop(); a.leave();
}

// Changing names after joining: a hero, a watcher and the GM.
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const until = async (f: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
  const gm = new GmSession({ table: 'Name Table', gm: 'Dad', max: 4, public: false, url: URL });
  await gm.start();
  const a = new KidSession({ id: 'name00000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
  const b = new KidSession({ id: 'name00000002', name: 'Bo', cls: 'wizard', color: 'blue' }, URL);
  const w = new KidSession({ id: 'watch0000009', name: 'A watcher', cls: 'warrior', color: 'blue' }, URL, true);
  await a.join({ code: gm.code }); await b.join({ code: gm.code }); await w.join({ code: gm.code });
  a.rename('Sir Sparkles!!<script>');
  ok(await until(() => gm.party.get('name00000001')?.name === 'Sir Sparkles!!sc'), `the GM sees the new name (cleaned): "${gm.party.get('name00000001')?.name}"`);
  ok(await until(() => b.party.find(p => p.id === 'name00000001')?.name === gm.party.get('name00000001')?.name), 'the other kids see it too');
  w.rename('Grandma');
  ok(await until(() => [...gm.watchers.values()].includes('Grandma')), 'a watcher can change their name');
  let gmName = ''; a.on('gm', (g: string) => { gmName = g; });
  gm.renameGm('Uncle Joe');
  ok(await until(() => gmName === 'Uncle Joe' && a.gm === 'Uncle Joe'), 'the GM can change their name and every kid hears it');
  a.rename('');
  await new Promise(r => setTimeout(r, 200));
  ok(gm.party.get('name00000001')!.name.startsWith('Sir Sparkles'), 'an empty name is ignored');
  // reconnecting keeps the new name
  (a as any).mp.close();
  ok(await until(() => gm.party.get('name00000001')?.online === true && gm.party.get('name00000001')!.name.startsWith('Sir Sparkles'), 15000), 'after reconnecting the hero keeps its new name');
  gm.stop(); a.leave(); b.leave(); w.leave();
}

// A full table turns away a new hero (watchers don't count).
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const gm = new GmSession({ table: 'Tiny Table', gm: 'Dad', max: 1, public: false, url: URL });
  await gm.start();
  const a = new KidSession({ id: 'aaaa00000001', name: 'A', cls: 'ranger', color: 'green' }, URL);
  await a.join({ code: gm.code });
  const b = new KidSession({ id: 'bbbb00000001', name: 'B', cls: 'wizard', color: 'blue' }, URL);
  let why = '';
  try { await b.join({ code: gm.code }); } catch (e: any) { why = e.code; }
  ok(why === 'full', 'a second hero at a one-hero table is told it is full');
  const w = new KidSession({ id: 'watch0000002', name: 'Uncle', cls: 'warrior', color: 'blue' }, URL, true);
  let wOk = true; try { await w.join({ code: gm.code }); } catch { wOk = false; }
  ok(wOk, 'but someone can still watch');
  gm.stop(); a.leave(); w.leave();
}
if (fails) { console.log(`${fails} FAILED`); process.exit(1); } else { console.log('all passed'); process.exit(0); }
