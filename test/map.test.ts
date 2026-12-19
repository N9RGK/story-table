// Hand-made maps (the Map Maker): checking, building, and every kind of trigger and effect.
import { buildRoom, solidAt, T } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { World, SimEvent, Input, snapshot } from '../src/game/sim';
import { checkMap, blankMap, roomToMap, applyOn, RoomMap } from '../src/game/mapdef';
import { makeChunk } from '../src/game/dungeon';
import { CAMPAIGNS } from '../src/game/campaigns';

let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const run = (w: World, ticks: number) => { const ev: SimEvent[] = []; for (let i = 0; i < ticks; i++) ev.push(...w.step()); return ev; };
const stand = (w: World, id: string, x: number, y: number) => { const h = w.heroes.get(id)!; h.x = x + 0.5; h.y = y + 0.5; };
const input = (mx = 0, my = 0): Input => ({ mx, my, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
const room = (m: RoomMap) => buildRoom(checkRoomCard({ title: 'Test map', theme: 'dungeon', map: m }), 1);

// --- checking
{
  let threw = false; try { checkMap({ w: 3, h: 3, tiles: '.........' }); } catch { threw = true; }
  ok(threw, 'too-small maps are refused with a message');
  const m = blankMap(12, 10);
  const bad = { ...m, tiles: m.tiles.replace(/^./, '.'), things: [{ id: 1, kind: 'story', x: 3, y: 3, text: '<script>hi</script>' }, { id: 1, kind: 'plate', x: 4, y: 4 }, { id: 2, kind: 'dragon', x: 4, y: 4 }],
    links: [[1, 1], [1, 99]], props: [{ kind: 'chest', x: 0, y: 0 }] };
  const c = checkMap(bad);
  ok(c.tiles[0] === '#' && c.things.length === 1 && !c.things[0].text!.includes('<') && c.links.length === 0 && c.props.length === 0,
    'checking walls the edge, drops duplicates, bad kinds, bad links, edge props and HTML');
  const card = checkRoomCard({ title: 'Mine', map: m });
  ok(JSON.stringify(checkRoomCard(JSON.parse(JSON.stringify(card)))) === JSON.stringify(card), 'a map card survives the network check unchanged');
  const a = room(m), b = room(m);
  ok(a.tiles.join() === b.tiles.join() && a.deco.join() === b.deco.join() && a.spawns.length === 8, 'maps build the same everywhere, with 8 start spots');
}

// --- a generated room turns into an editable map and back
{
  const gen = buildRoom(makeChunk('hall', 'dungeon', 0.4, 7), 7);
  const m = checkMap(roomToMap(gen));
  const r = room(m);
  ok(r.w === gen.w && r.monsters.length === gen.monsters.length && r.props.length === gen.props.length && !!r.exit, 'Generate room: a generated chunk becomes an editable map with everything in it');
}

// --- plates (teamwork) open a gate; a lever opens a secret wall; keys open locked gates
{
  const m = blankMap(16, 10);
  m.things = [
    { id: 1, kind: 'plate', x: 3, y: 3 }, { id: 2, kind: 'plate', x: 3, y: 6 }, { id: 3, kind: 'gate', x: 8, y: 5 },
    { id: 4, kind: 'lever', x: 5, y: 2 }, { id: 5, kind: 'secret', x: 10, y: 0 + 1 },
    { id: 6, kind: 'gate', x: 12, y: 5, locked: true },
  ];
  m.tiles = m.tiles.split('').map((c, i) => (i === 1 * 16 + 10 ? '#' : c)).join('');
  m.links = [[1, 3], [2, 3], [4, 5]];
  const r = room(m);
  const w = new World(r, 1);
  w.addHero('a', 'warrior'); w.addHero('b', 'wizard');
  ok(solidAt(r, 8.5, 5.5) && solidAt(r, 10.5, 1.5), 'a closed gate and a secret wall are solid');
  stand(w, 'a', 3, 3); stand(w, 'b', 1, 1); run(w, 20);
  ok(!r.wired!.on.has(3), 'one plate is not enough: the gate waits for teamwork');
  stand(w, 'b', 3, 6); const ev = run(w, 20);
  ok(r.wired!.on.has(3) && !solidAt(r, 8.5, 5.5) && ev.some(e => e.k === 'opened'), 'both plates held together: the gate opens');
  // lever: whack it (the warrior's sword) from beside it
  const a = w.heroes.get('a')!; a.x = 4.6; a.y = 2.5; a.ax = 1; a.ay = 0;
  w.inputs.set('a', { ...input(), a: [1, 0, 0, 0, 0, 0] }); run(w, 15);
  ok(r.wired!.on.has(5) && r.tiles[1 * 16 + 10] === T.Floor, 'whacking the lever opens the secret wall linked to it');
  // locked gate: bump it
  w.inputs.set('a', input()); stand(w, 'a', 11, 5); w.inputs.set('a', input(1, 0));
  const ev2 = run(w, 10);
  ok(ev2.some(e => e.k === 'locked' && (e as any).g === 6), 'bumping a locked gate asks for a key (the GM\'s device checks pockets)');
  w.openThing(6); run(w, 1);
  ok(!solidAt(r, 12.5, 5.5), 'and with a key it opens');
  const snap = snapshot(w);
  const kidRoom = room(m);
  for (const id of snap.x || []) applyOn(kidRoom, id);
  ok(!solidAt(kidRoom, 8.5, 5.5) && kidRoom.tiles[1 * 16 + 10] === T.Floor && (kidRoom.rev || 0) > 0, 'kids\' copies open the same gates and walls from the snapshot');
}

// --- secret walls can be found by leaning on them; thieves are quicker
{
  const m = blankMap(12, 10);
  m.things = [{ id: 1, kind: 'secret', x: 6, y: 0 + 4 }];
  m.tiles = m.tiles.split('').map((c, i) => (i === 4 * 12 + 6 ? '#' : c)).join('');
  const r = room(m), w = new World(r, 1);
  w.addHero('t', 'thief'); stand(w, 't', 5, 4); w.inputs.set('t', input(1, 0));
  run(w, 4); ok(!r.wired!.on.has(1), 'not straight away');
  const ev = run(w, 10);
  ok(r.wired!.on.has(1) && ev.some(e => e.k === 'secret'), 'a thief leaning on a secret wall finds it quickly');
}

// --- story tripwire springs an ambush; signs talk; teleporters carry you over
{
  const m = blankMap(20, 12);
  m.monsters = [];
  m.things = [
    { id: 1, kind: 'story', x: 6, y: 6, text: 'You hear growling...' }, { id: 2, kind: 'ambush', x: 12, y: 6, monster: 'kobold', count: 3 },
    { id: 3, kind: 'sign', x: 4, y: 3, text: 'Beware!' },
    { id: 4, kind: 'teleport', x: 3, y: 9 }, { id: 5, kind: 'teleport', x: 16, y: 9 },
    { id: 6, kind: 'trap', x: 10, y: 3, trap: 'ice', hidden: false }, { id: 7, kind: 'plate', x: 10, y: 5 },
  ];
  m.links = [[1, 2], [7, 6]];
  const r = room(m), w = new World(r, 1);
  w.addHero('a', 'ranger');
  ok(w.monsters.length === 0 && solidAt(r, 4.5, 3.5), 'ambushers are hidden at first; signs are solid');
  stand(w, 'a', 6, 6); const ev = run(w, 3);
  ok(ev.some(e => e.k === 'story' && (e as any).t === 1) && ev.some(e => e.k === 'ambush') && w.monsters.filter(q => q.hp > 0).length === 3,
    'stepping on the story spot reads it out and springs the ambush linked to it');
  stand(w, 'a', 6, 6); ok(!run(w, 3).some(e => e.k === 'story'), 'a story spot speaks once');
  w.monsters.length = 0;
  stand(w, 'a', 5, 3); ok(run(w, 2).some(e => e.k === 'talk' && (e as any).t === 3), 'walking up to a sign reads it');
  stand(w, 'a', 3, 9); const ev2 = run(w, 2);
  const h = w.heroes.get('a')!;
  ok(ev2.some(e => e.k === 'tele') && Math.hypot(h.x - 16.5, h.y - 9.5) < 1.5, 'a teleporter carries you to its partner');
  ok(!run(w, 10).some(e => e.k === 'tele'), 'and you don\'t bounce straight back');
  stand(w, 'a', 10, 4); w.heroes.get('a')!.x = 10.5; w.heroes.get('a')!.y = 3.6;
  // plate fires the ice trap next to it, hitting whoever is beside the trap
  const h2 = w.heroes.get('a')!; h2.x = 10.5; h2.y = 4.2;
  w.addHero('b', 'warrior'); stand(w, 'b', 10, 5);
  const ev3 = run(w, 20);
  ok(ev3.some(e => e.k === 'trap' && (e as any).trap === 'ice'), 'a plate fires the ice trap it\'s linked to');
}

// --- water painted in the Map Maker
{
  const m = blankMap(14, 10);
  m.tiles = m.tiles.split('').map((c, i) => (i % 14 === 7 && c === '.' ? '~' : c)).join('');
  const r = room(m), w = new World(r, 1);
  ok(r.tiles[1 * 14 + 7] === T.Water && solidAt(r, 7.5, 3.5), 'painted water is a river that blocks walking');
  w.addHero('m', 'healer', 0, undefined, false, [], 'mermaid'); w.addHero('k', 'warrior');
  for (const id of ['m', 'k']) { const h = w.heroes.get(id)!; h.x = 6.0; h.y = id === 'm' ? 3.5 : 6.5; w.inputs.set(id, input(1, 0)); }
  run(w, 30);
  ok(w.heroes.get('m')!.x > 8 && w.heroes.get('k')!.x < 7, 'a mermaid swims across; a warrior can\'t');
}

// --- loot chosen by the map maker
{
  const m = blankMap(12, 10);
  m.props = [{ kind: 'chest', x: 6, y: 5, loot: 'gear' }, { kind: 'pot', x: 3, y: 3, loot: 'key' }];
  const r = room(m), w = new World(r, 1);
  ok(r.keyProp === 1, 'a pot can hide the key');
  w.addHero('a', 'warrior'); const h = w.heroes.get('a')!; h.x = 5.0; h.y = 5.5; h.ax = 1; h.ay = 0;
  w.inputs.set('a', input(1, 0));
  const ev = run(w, 10);
  ok(ev.some(e => e.k === 'chest') && ev.some(e => e.k === 'loot'), 'a chest set to "gear" always has gear');
}

// --- over the network: a GM plays a hand-made dungeon; the kid gets the same rooms, and the same gates open
{
  const { GmSession, KidSession } = await import('../src/net/session');
  const { toPlan, checkDungeon } = await import('../src/editor/model');
  const { suggest, completeRoom, checkRoom } = await import('../src/editor/suggest');
  const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
  const until = async (f: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
  const m1 = roomToMap(buildRoom(makeChunk('hall', 'dungeon', 0.3, 11), 11));
  completeRoom(m1, 'dungeon', 5);
  const m2 = blankMap(20, 14); m2.things = [{ id: 1, kind: 'lever', x: 4, y: 4 }, { id: 2, kind: 'gate', x: 10, y: 7 }]; m2.links = [[1, 2]];
  const d = checkDungeon({ name: 'Test Keep', theme: 'dungeon', rooms: [{ title: 'Hall', kind: 'hall', map: m1 }, { title: 'Gatehouse', kind: 'vault', map: m2 }] });
  ok(d.rooms.length === 2 && checkRoom(d.rooms[1].map).length === 0, 'a two-room dungeon from the Map Maker checks out');
  const gm = new GmSession({ table: 'Map Table', gm: 'Dad', max: 4, public: false, url: URL });
  await gm.start();
  const kid = new KidSession({ id: 'mapkid000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
  await kid.join({ code: gm.code });
  await until(() => gm.party.size === 1);
  gm.startDungeon(toPlan(d));
  ok(await until(() => !!kid.room && kid.room.w === m1.w), 'the kid gets the hand-made room');
  ok(JSON.stringify(Array.from(kid.room!.tiles)) === JSON.stringify(Array.from(gm.world!.room.tiles)) && kid.room!.wired?.things.length === gm.world!.room.wired?.things.length,
    'tile for tile and thing for thing, the same as the GM\'s');
  gm.nextChunk(0);
  ok(await until(() => kid.room?.card.title === 'Gatehouse'), 'on to the second hand-made room');
  let open = false; kid.on('state', (s: any) => { if (s.x?.includes(2)) open = true; });
  gm.world!.openThing(2);
  ok(await until(() => open), 'when the gate opens on the GM\'s device, the kid is told');
  gm.stop(); kid.leave();
  ok(suggest(blankMap(10, 8), 'puzzle', 'dungeon', 1).ok === false, 'suggestions explain when there\'s no room for an idea');
}


// --- every chapter of the story has somewhere to be, and its hand-drawn rooms are sound
for (const c of CAMPAIGNS) for (const ch of c.chapters) {
  const rooms = ch.steps.filter(st => st.kind === 'room') as any[];
  ok(rooms.length > 0 || ch.steps.some(st => st.kind === 'note' && /stay in/i.test(st.text)), `${c.title} / ${ch.title}: has a room to play (or stays in the last one)`);
  for (const st of rooms) {
    const card = checkRoomCard(JSON.parse(JSON.stringify(st.card)));
    const room = buildRoom(card, 1);
    if (!st.card.map) continue;
    const m = st.card.map as RoomMap;
    const said = m.things.filter(t => t.kind === 'npc' || t.kind === 'sign' || t.kind === 'story');
    ok(said.length && said.every(t => (t.text || '').length > 5 && (t.text || '').length <= 200), `  ${card.title}: everyone has something to say (and it fits)`);
    // can you walk from the start to everyone you can talk to, and to the way on?
    const seen = new Set<number>(), q = [m.start.y * m.w + m.start.x]; seen.add(q[0]);
    while (q.length) { const i = q.pop()!, x = i % m.w, y = (i / m.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = (y + dy) * m.w + x + dx; if (!seen.has(j) && !solidAt(room, x + dx + 0.5, y + dy + 0.5)) { seen.add(j); q.push(j); } } }
    const near = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]].some(([dx, dy]) => seen.has((y + dy) * m.w + x + dx));
    for (const t of said) if (!near(t.x, t.y)) console.log('     cut off:', t.kind, t.x, t.y);
    ok(said.every(t => near(t.x, t.y)) && (!m.exit || near(m.exit.x, m.exit.y)), `  ${card.title}: you can walk to everyone and to the way on`);
  }
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
