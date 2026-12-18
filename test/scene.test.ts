// Milestone 1: rooms over the network, against a local relay.
import { GmSession, KidSession } from '../src/net/session';
import { Hero } from '../src/net/protocol';
import { PRESET_ROOMS, checkRoomCard } from '../src/game/cards';
import { buildRoom, solidAt } from '../src/game/room';
import { Snapshot } from '../src/game/sim';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 10000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }

// Room building is deterministic and sane for every preset and many seeds.
let sane = true, same = true;
for (const card of PRESET_ROOMS) for (let seed = 1; seed < 200; seed++) {
  const a = buildRoom(card, seed), b = buildRoom(card, seed);
  if (a.tiles.join() !== b.tiles.join() || JSON.stringify(a.monsters) !== JSON.stringify(b.monsters)) same = false;
  const want = card.creatures.reduce((n, c) => n + c.count, 0);
  if (a.monsters.length !== want) { sane = false; console.log('  monsters missing', card.title, seed, a.monsters.length, want); break; }
  for (const m of a.monsters) if (solidAt(a, m.x, m.y)) { sane = false; console.log('  monster in a wall', card.title, seed); }
}
ok(same, 'rooms are identical on every device for the same card and seed');
ok(sane, 'every preset places all its monsters on open floor (995 rooms)');
let threw = 0;
for (const bad of [null, 'x', { creatures: [{ kind: 'dragon' }] }, { objects: [{ kind: 'nuke' }] }]) { try { checkRoomCard(bad); } catch { threw++; } }
ok(threw === 4, 'bad cards are refused with a message');
const clamped = checkRoomCard({ size: [999, -5], creatures: [{ kind: 'rat', count: 500 }, { kind: 'bat', count: 500 }] });
ok(clamped.size[0] === 22 && clamped.size[1] === 7 && clamped.creatures.reduce((n, c) => n + c.count, 0) <= 16, 'oversized cards are clamped');

const evelyn: Hero = { id: 'evelyn000001', name: 'Evelyn', cls: 'wizard', color: 'purple' };
const sam: Hero = { id: 'sam000000002', name: 'Sam', cls: 'warrior', color: 'red' };
const gm = new GmSession({ table: 'Scene Test', gm: 'Dad', max: 5, public: false, url: URL });
await gm.start();
const a = new KidSession(evelyn, URL), b = new KidSession(sam, URL);
await a.join({ code: gm.code }); await b.join({ code: gm.code });
await until(() => gm.party.size === 2);

let aState: Snapshot | null = null, aScene = false, events: any[] = [];
a.on('scene', () => aScene = true); a.on('state', (s: Snapshot) => aState = s); a.on('event', (e: any) => events.push(e));
let bEnded = false; b.on('endscene', () => bEnded = true);

gm.startScene({ ...PRESET_ROOMS[2], clutter: 'none' });    // Slimy cellar without extra clutter, so its chest always fits
ok(await until(() => aScene && !!a.room && a.room.w === 10), 'kids got the room and built it locally');
ok(await until(() => !!aState && aState.h.length === 2 && aState.m.length >= 9), 'kids get state with both heroes and the monsters');
const t0 = aState!.t; await wait(1000);
ok(aState!.t - t0 >= 15 && aState!.t - t0 <= 25, `state arrives about 20 times a second (${aState!.t - t0} ticks in 1 s)`);
ok(JSON.stringify(a.room!.tiles) === JSON.stringify(gm.world!.room.tiles), 'kid room matches the GM room exactly');

// Walk Evelyn toward the chest and check she moves and opens it.
const w = gm.world!;
for (const m of w.monsters) m.hp = 0;         // monsters fight back now: send them home so the walk test is calm
const chest = w.room.props.findIndex(p => p.kind === 'chest');
const start = { ...w.heroes.get(evelyn.id)! };
gm.setPace('zippy');                           // full speed, so a slow test machine still gets there in time
for (let i = 0; i < 600 && !events.some(e => e.k === 'chest'); i++) {
  const h = w.heroes.get(evelyn.id)!, p = w.room.props[chest];
  let mx = Math.sign(p.x - h.x), my = Math.sign(p.y - h.y);
  // wiggle around obstacles
  if (i % 40 > 30) { mx = (i % 80 > 40 ? 1 : -1); my = 0; }
  a.sendInput({ mx, my, a: [0, 0, 0, 0], e: [0, 0] });
  await wait(50);
}
const end = w.heroes.get(evelyn.id)!;
ok(Math.hypot(end.x - start.x, end.y - start.y) > 1, 'Evelyn moved with her inputs');
ok(events.some(e => e.k === 'chest' && e.by === evelyn.id), 'walking into the chest opened it, and everyone heard');
await wait(80);
a.sendInput({ mx: 0, my: 0, a: [0, 0, 0, 0], e: [2, 1] });
ok(await until(() => events.some(e => e.k === 'emote' && e.id === evelyn.id && e.e === 2)), 'dancing (an emote) works over the network');
await wait(80);                                 // the game sends inputs every frame; a test has to wait out the 20-a-second limit
a.sendInput({ mx: 0, my: 0, a: [1, 0, 0, 0], e: [2, 1] });
ok(await until(() => events.some(e => e.k === 'atk' && e.id === evelyn.id && e.ab === 'missile')), 'pressing a button casts a magic missile over the network');

// Rejoin mid-scene: drop Sam's connection; he comes back into the same room.
let bScene = 0; b.on('scene', () => bScene++);
(b.mp as any).ws.close();
ok(await until(() => bScene > 0 && !!b.room, 15000), 'Sam dropped and rejoined straight into the room');

// Garbage inputs are ignored safely.
(a as any).mp.send(0, new Uint8Array([10, ...new TextEncoder().encode('{"mx":1e309,"my":"left","wave":"yes"}')]));
await wait(200);
const hh = w.heroes.get(evelyn.id)!;
ok(Number.isFinite(hh.x) && Number.isFinite(hh.y), 'garbage inputs did not break the simulation');

gm.endScene();
ok(await until(() => bEnded && !a.room), 'end scene returns everyone to the story');

a.leave(); b.leave(); gm.stop();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
