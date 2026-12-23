// Staying together on the relay (julicher-games/docs/network-games.md, section 3): the host can change,
// rooms outlive their host, and the ledger gives a table its old join code back.
import { GmSession, KidSession } from '../src/net/session';
import { Meetpoint } from '../src/net/meetpoint';
import { APP, PROTO_VER } from '../src/net/protocol';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 10000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(40); } return false; }
const kidOf = (id: string, name: string) => new KidSession({ id, name, cls: 'ranger', color: 'green' }, URL);

// --- The GM drops: a kid keeps the room, the GM comes back into it, same code, everyone carries on.
const gm = new GmSession({ table: 'Relay Test', gm: 'Dad', max: 4, public: true, url: URL });
await gm.start();
const code = gm.code;
const a = kidOf('pip000000001', 'Pip'), b = kidOf('sam000000002', 'Sam');
await a.join({ code }); await b.join({ code });
ok(await until(() => [...gm.party.values()].filter(p => p.online).length === 2), 'two kids at the table');
let aWaiting = 0, aBack = 0; a.on('reconnecting', () => aWaiting++); a.on('rejoined', () => aBack++);
let bWaiting = 0, bBack = 0; b.on('reconnecting', () => bWaiting++); b.on('rejoined', () => bBack++);

gm.mp.close();                                                     // the GM's connection drops
ok(await until(() => a.mp.host !== -1 && a.mp.host !== 0 && b.mp.host === a.mp.host), 'the relay hands the room to a kid, who keeps it (not closed)');
ok(await until(() => aWaiting > 0 && bWaiting > 0), 'both kids are told the Game Master is away');
ok(await until(() => gm.code === code && gm.mp.isHost, 15000), 'the GM comes back into the same room and is given it back: same code');
ok(await until(() => aBack > 0 && bBack > 0), 'both kids are welcomed back by the GM');
ok(await until(() => [...gm.party.values()].filter(p => p.online).length === 2), '...and both are seated again');
gm.party.get('pip000000001')!.gold = 0;
gm.startScene({ type: 'room', title: 'After', size: [10, 8], theme: 'dungeon', exits: [], creatures: [], objects: [], clutter: 'none' } as any);
ok(await until(() => a.room?.card.title === 'After' && b.room?.card.title === 'After'), 'the game goes on: both kids get the next room');

// --- A kid who isn't really the GM can't take the room.
{
  const fake = new Meetpoint({ app: APP, ver: PROTO_VER, url: URL });
  await fake.connect();
  // (it can only join; it doesn't have the key, so nobody gives it anything)
  await fake.join({ code, name: 'Sneaky' });
  await wait(600);
  ok(gm.mp.isHost, 'someone else joining changes nothing');
  fake.close();
}

// --- Everyone drops at once: the GM hosts again and the ledger gives it the old code; kids rejoin by it.
a.mp.close(); b.mp.close(); gm.mp.close();
await until(() => !gm.mp.isHost); await wait(300);
ok(await until(() => gm.mp.isHost && gm.code === code, 20000), 'everyone dropped: the GM hosts again and gets the same code back');
ok(await until(() => [...gm.party.values()].filter(p => p.online).length === 2, 20000), 'the kids find it with the code they had');

// --- The GM goes quiet (a sleeping tab) while kids are playing: the relay moves the room to a kid, the kids
//     wait, and the GM takes it back when it wakes.
{
  let quietSeen = 0; a.mp.on('owner', (m: any) => { if (m.why === 'quiet') quietSeen++; });
  const kidInput = setInterval(() => { a.sendInput({ mx: Math.random() * 0.1, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] } as any); b.sendInput({ mx: 0, my: Math.random() * 0.1, a: [0, 0, 0, 0, 0, 0], e: [0, 0] } as any); }, 300);
  (gm as any).beat.stop(); (gm as any).clock.stop();             // the GM's tab falls asleep (frozen: nothing at all is sent)
  clearInterval((gm.mp as any).pinger); clearInterval((gm.mp as any).reporter);
  ok(await until(() => quietSeen > 0, 20000), 'the GM went quiet: the relay hands the room to a kid');
  (gm as any).beat.start(); (gm as any).clock.start();           // ...and wakes up
  ok(await until(() => gm.mp.isHost && gm.code === code, 15000), 'the GM wakes up and takes the room back, same code');
  await wait(1500);
  ok(gm.mp.isHost && [...gm.party.values()].filter(p => p.online).length === 2, 'and stays its host, with both kids seated');
  clearInterval(kidInput);
}

// --- "Let new heroes join" off: new heroes are turned away, heroes already here can always come back.
gm.setOpen(false);
const c = kidOf('new000000003', 'Newt');
let why = '';
await c.join({ code }).catch((e: any) => { why = e.code; });
ok(why === 'closed', 'closed to new heroes: a new hero is turned away kindly');
c.leave();
a.mp.close();
ok(await until(() => gm.party.get('pip000000001')?.online === false, 5000) && await until(() => !!gm.party.get('pip000000001')?.online, 15000), '...but a hero who was here gets back in (the room isn\'t locked)');
gm.setOpen(true);

// --- The GM closes the table: everyone is told (the room doesn't just pass to a kid).
let gone = 0; a.on('gone', () => gone++); b.on('gone', () => gone++);
gm.stop();
ok(await until(() => gone === 2), 'the GM closes the table: both kids are told, and go back to the lobby');

// --- Timed pings and telemetry don't upset anything.
{
  const mp = new Meetpoint({ app: APP, ver: PROTO_VER, url: URL });
  await mp.connect();
  (mp as any).ctl({ t: 'ping', ts: performance.now() });
  ok(await until(() => mp.rtt > 0, 3000), 'a timed ping measures the round trip');
  mp.close();
}

a.leave(); b.leave();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
