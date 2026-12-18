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

let good = 0, total = 0, monsters = 0, pits = 0, rocks = 0, bridges = 0;
for (const theme of ['dungeon', 'cave', 'forest'] as const) for (const kind of CHUNK_KINDS) for (let seed = 1; seed <= 12; seed++) {
  total++;
  const card = makeChunk(kind, theme, 0.5, seed * 7919);
  const room = buildRoom(card, seed);
  const seen = reach(room);
  const ex = room.exit!;
  let floor = 0, unreached = 0;
  for (let i = 0; i < room.w * room.h; i++) {
    const t = room.tiles[i];
    if (t === T.Pit) pits++; if (t === T.Rock) rocks++; if (t === T.Bridge) bridges++;
    if ((t === T.Floor || t === T.Bridge) && !room.props.some(p => p.solid && Math.floor(p.y) * room.w + Math.floor(p.x) === i)) { floor++; if (!seen[i]) unreached++; }
  }
  const exitOk = !!ex && seen[ex.y * room.w + ex.x] === 1;
  const wanted = card.creatures.reduce((s, c) => s + c.count, 0);
  monsters += room.monsters.length;
  const spawnsOk = room.spawns.length === 8 && room.spawns.every(s => !solidAt(room, s.x, s.y));
  const bossOk = !card.creatures.some(c => c.boss) || room.monsters.some(m => m.boss);
  if (exitOk && unreached === 0 && spawnsOk && bossOk && floor > 200 && room.monsters.length >= Math.min(wanted, 3)) good++;
  else console.log('  bad', theme, kind, seed, { exitOk, unreached, spawnsOk, bossOk, floor, m: room.monsters.length, wanted });
}
ok(good === total, `${good}/${total} chunks connected from the way in to the way on, with monsters placed`);
ok(pits > 0 && rocks > 0 && bridges > 0, `obstacles appear: ${pits} pit tiles, ${rocks} rocks, ${bridges} bridge planks`);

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
  gm.nextChunk();
  ok(await until(() => scenes === 2 && kid.room?.card.title === 'The Mushroom Throne'), 'everyone moves on to the re-spiced chunk');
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
  gm1.nextChunk();
  gm1.setQuest('Find the sock', ['Look']);
  gm1.giveXpAll(70);
  await until(() => !!kid.room);
  const saved = JSON.parse(JSON.stringify(gm1.saveState()));
  let rejoined = 0, scenes = 0; kid.on('rejoined', () => rejoined++); kid.on('scene', () => scenes++);
  gm1.stop();                                                  // the GM's page goes away
  await new Promise(r => setTimeout(r, 1500));
  const gm2 = new GmSession({ ...saved.opts, url: URL });
  gm2.resume(saved);
  await gm2.start();                                           // ...and comes back with the saved table
  ok(gm2.tid === gm1.tid && gm2.dungeon?.index === 1 && gm2.table.quest?.title === 'Find the sock', 'the table comes back with its id, dungeon place and quest');
  ok(await until(() => rejoined === 1 && gm2.party.get('reload000001')?.online === true, 20000), 'the kid finds the table again by itself');
  ok((gm2.party.get('reload000001')?.prog.xp || 0) >= 70, 'the hero keeps its XP');
  ok(await until(() => scenes >= 1 && kid.room?.card.title === gm2.scene?.card.title && JSON.stringify(kid.room!.tiles) === JSON.stringify(gm2.world!.room.tiles)), 'and is back in the same dungeon part');
  gm2.stop(); kid.leave();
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
