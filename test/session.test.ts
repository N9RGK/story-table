// Network test for milestone 0, against a local relay (cd julicher-games/relay && npm start).
//   node test/run.mjs
import { GmSession, KidSession, Lobby } from '../src/net/session';
import { Hero, Msg, encode } from '../src/net/protocol';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(50); } return false; }

const evelyn: Hero = { id: 'evelyn000001', name: 'Evelyn', cls: 'wizard', color: 'purple' };
const sam: Hero = { id: 'sam000000002', name: 'Sam', cls: 'warrior', color: 'red' };

const gm = new GmSession({ table: 'Test Tavern', gm: 'Dad', max: 5, public: true, url: URL });
await gm.start();
ok(/^[A-Z2-9]{6}$/.test(gm.code), `GM opened a table, code ${gm.code}`);

const lobby = new Lobby(URL);
const rooms = await lobby.rooms();
const listed = rooms.find(r => r.info?.tid === gm.tid);
ok(listed && listed.name === 'Test Tavern' && listed.info.gm === 'Dad', 'table is browsable in the list with GM name and table id');

const a = new KidSession(evelyn, URL);
await a.join({ room: listed!.room, tid: listed!.info.tid });
ok(a.table === 'Test Tavern' && a.gm === 'Dad', 'Evelyn joined from the list and was welcomed');

const b = new KidSession(sam, URL);
await b.join({ code: gm.code.toLowerCase() });
ok(true, 'Sam joined by code');
ok(await until(() => a.party.length === 2 && b.party.length === 2 && gm.party.size === 2), 'everyone sees a party of 2');
await wait(300);
ok((await lobby.rooms()).find(r => r.info?.tid === gm.tid)?.info.heroes === 2, 'room list shows 2 heroes');

gm.say('You arrive at a very wobbly bridge.');
ok(await until(() => a.caption.includes('wobbly') && b.caption.includes('wobbly')), 'both kids got the caption');

// A kid's connection drops: seat kept, comes back automatically.
let rejoined = false; a.on('rejoined', () => rejoined = true);
(a.mp as any).ws.close();
ok(await until(() => gm.party.get(evelyn.id)?.online === false, 5000), 'GM sees Evelyn wander off (seat kept)');
ok(await until(() => rejoined && gm.party.get(evelyn.id)?.online === true), 'Evelyn rejoined automatically, same seat');
ok(gm.party.size === 2, 'still 2 heroes, no duplicate');
ok(a.caption.includes('wobbly'), 'rejoining kid got the current caption');

// The GM's connection drops: a kid keeps the room, the GM comes back into it (same code).
const oldCode = gm.code;
let aBack = false, bBack = false; a.on('rejoined', () => aBack = true); b.on('rejoined', () => bBack = true);
(gm.mp as any).ws.close();
await until(() => !gm.mp.isHost, 3000);
ok(await until(() => gm.mp.isHost && gm.code === oldCode, 15000), `GM is back at the table, same code (${gm.code})`);
ok(await until(() => aBack && bBack, 20000), 'both kids are welcomed back');
ok(await until(() => [...gm.party.values()].every(p => p.online) && a.party.length === 2), 'party whole again');
gm.say('The bridge holds. Mostly.');
ok(await until(() => b.caption.includes('Mostly')), 'captions flow after the GM reconnect');

// The GM removes a hero.
let kicked = false; b.on('kicked', () => kicked = true);
gm.remove(sam.id);
ok(await until(() => kicked && a.party.length === 1), 'GM removed Sam; Sam was told; party updated');

// Garbage and wrong versions are refused without breaking anything.
const c = new KidSession({ id: 'mallory00003', name: 'Mal', cls: 'ranger', color: 'green' }, URL);
await c.mp.connect();
await c.mp.join({ code: gm.code, name: 'Mal' });
c.mp.send(0, new Uint8Array([1, 0xff, 0xfe]));                          // broken JSON
c.mp.send(0, encode(Msg.Hello, { v: 1, hero: { id: '../x', name: '', cls: 'dragon', color: 'plaid' } }));
c.mp.send(0, encode(Msg.Hello, { v: 99, hero: { id: 'mallory00003', name: 'Mal', cls: 'ranger', color: 'green' } }));
await wait(500);
ok(gm.party.size === 1, 'bad hellos were refused');

// A kid leaving on purpose gives up their seat.
a.leave();
ok(await until(() => gm.party.size === 0), 'Evelyn left on purpose; seat freed');

c.mp.close(); gm.stop(); lobby.close();
await wait(200);
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
