// Monsters: finding their way round things, shooting, ranks that get tougher deeper in, and bosses' moves.
import { World, RANK, MF, snapshot } from '../src/game/sim';
import { buildRoom, T } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { makeChunk } from '../src/game/dungeon';

let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const card = (o: any) => checkRoomCard({ type: 'room', title: 'T', theme: 'dungeon', exits: [], objects: [], clutter: 'none', creatures: [], ...o });
const NONE = { mx: 0, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] };
const run = (w: World, n: number) => { const ev: any[] = []; for (let i = 0; i < n; i++) ev.push(...w.step()); return ev; };
const mon = (w: World, kind: any, x: number, y: number, o: any = {}) => (w as any).spawn(kind, x, y, o);

// --- A boss behind a wall walks round it (it used to walk into it and stay there).
{
  const room = buildRoom(card({ size: [16, 12] }), 1);
  for (let y = 1; y < 9; y++) room.tiles[y * room.w + 8] = T.Wall;          // a wall down the middle with a gap at the bottom
  const w = new World(room, 1);
  w.addHero('h', 'warrior'); const h = w.heroes.get('h')!; h.x = 12.5; h.y = 3.5; h.inv = 999;
  const b = mon(w, 'goblin', 4.5, 3.5, { boss: true, name: 'Big Bob' }); b.state = 'chase'; b.chargeT = 99; b.shotT = 99;
  for (let i = 0; i < 20 * 12; i++) { w.step(); if (Math.hypot(b.x - h.x, b.y - h.y) < 2.5) break; h.inv = 999; }
  ok(Math.hypot(b.x - h.x, b.y - h.y) < 2.5, `a boss behind a wall finds the way round (got to ${b.x.toFixed(1)},${b.y.toFixed(1)})`);
}
// --- ...and round a pit, and a little monster too.
{
  const room = buildRoom(card({ size: [16, 12] }), 2);
  for (let y = 2; y < 10; y++) for (let x = 6; x < 10; x++) room.tiles[y * room.w + x] = T.Pit;
  const w = new World(room, 2);
  w.addHero('h', 'warrior'); const h = w.heroes.get('h')!; h.x = 12.5; h.y = 6.5; h.inv = 999;
  const k = mon(w, 'kobold', 3.5, 6.5); k.state = 'chase'; k.ranged = undefined;
  for (let i = 0; i < 20 * 12; i++) { w.step(); h.inv = 999; if (Math.hypot(k.x - h.x, k.y - h.y) < 1.5) break; }
  ok(Math.hypot(k.x - h.x, k.y - h.y) < 1.5, 'a kobold goes round a pit to get to you');
}
// --- A boss wedged somewhere it can't get out of pops free (with a puff of smoke).
{
  const room = buildRoom(card({ size: [16, 12] }), 3);
  // A little box of rocks around the boss, open only at a corner it can't fit through.
  for (const [x, y] of [[3, 2], [4, 2], [5, 2], [3, 3], [5, 3], [3, 4], [4, 4], [5, 4]]) room.tiles[y * room.w + x] = T.Rock ?? T.Wall;
  const w = new World(room, 3);
  w.addHero('h', 'warrior'); const h = w.heroes.get('h')!; h.x = 12.5; h.y = 8.5; h.inv = 999;
  const b = mon(w, 'skeleton', 4.5, 3.5, { boss: true }); b.state = 'chase'; b.x = 4.5; b.y = 3.5;
  let blink = false;
  for (let i = 0; i < 20 * 10 && !blink; i++) { blink = w.step().some((e: any) => e.k === 'blink'); h.inv = 999; }
  ok(blink && !(Math.floor(b.x) === 4 && Math.floor(b.y) === 3), 'a boss shut in pops out and comes after you');
}
// --- Shooters: they keep their distance, flash, then shoot; the shot hurts heroes (not monsters), and walls stop it.
{
  const room = buildRoom(card({ size: [18, 10] }), 4);
  const w = new World(room, 4);
  w.addHero('h', 'warrior'); const h = w.heroes.get('h')!; h.x = 13.5; h.y = 5.5; h.inv = 0;
  const s = mon(w, 'skeleton', 5.5, 5.5); s.ranged = 'bone'; s.state = 'chase'; s.shotT = 0;
  const other = mon(w, 'rat', 9.5, 4.5); other.state = 'recover'; other.t = 99;
  let aimed = false, shot = false, hurt = false;
  for (let i = 0; i < 20 * 4 && !hurt; i++) {
    const ev = w.step();
    if (snapshot(w).m.find(m => m[0] === s.i)?.[5]! & MF.aim) aimed = true;
    if (ev.some((e: any) => e.k === 'shoot' && e.i === s.i)) shot = true;
    if (ev.some((e: any) => e.k === 'hurt' && e.id === 'h')) hurt = true;
    other.state = 'recover'; other.t = 99;
  }
  ok(aimed && shot && hurt, 'an archer aims (you can see it), shoots, and the arrow hits');
  ok(other.hp === other.maxHp, 'monsters\' shots don\'t hurt other monsters');
  ok(Math.hypot(s.x - h.x, s.y - h.y) > 3, 'it shoots from a distance');
  // a wall in the way: no hit
  const w2 = new World(buildRoom(card({ size: [18, 10] }), 4), 4);
  for (let y = 1; y < 9; y++) w2.room.tiles[y * w2.room.w + 9] = T.Wall;
  w2.addHero('h', 'warrior'); const h2 = w2.heroes.get('h')!; h2.x = 13.5; h2.y = 5.5;
  const s2 = mon(w2, 'skeleton', 5.5, 5.5); s2.ranged = 'bone'; s2.state = 'chase'; s2.shotT = 0;
  (w2 as any).mShoot(s2, 'bone', 1, 0, 6.5, 1);
  const ev2 = run(w2, 30);
  ok(!ev2.some((e: any) => e.k === 'hurt'), 'a wall stops a shot');
}
// --- Ranks: none of the tough ones in a dungeon's first room, more and more deeper in; tougher, and you can tell.
{
  const count = (level: number) => {
    const r = [0, 0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const c = { ...checkRoomCard(makeChunk('hall', 'dungeon', level, seed)), level };
      const w = new World(buildRoom(c, seed), seed);
      for (const m of w.monsters) if (!m.boss && !m.tiny && m.kind !== 'chicken') r[m.rank]++;
    }
    return r;
  };
  const first = count(0), mid = count(0.5), last = count(1);
  ok(first[1] === 0 && first[2] === 0, `the first room: all plain monsters (${first.join('/')})`);
  ok(mid[1] > 0 && last[2] > mid[2] && (last[1] + last[2]) / (last[0] + last[1] + last[2]) > 0.5, `deeper in, more tough ones and champions (middle ${mid.join('/')}, last ${last.join('/')})`);
  const w = new World(buildRoom({ ...card({ size: [12, 10] }), level: 1 }, 5), 5);
  const a = mon(w, 'skeleton', 3.5, 3.5); a.rank = 0;
  const champ = (w as any).spawn('skeleton', 6.5, 3.5);
  ok(RANK[2].hp > RANK[1].hp && RANK[1].hp > 1 && RANK[2].dmg === 2, 'tougher ranks have more health, and champions hit for 2');
  const flags = snapshot(w).m.find(m => m[0] === champ.i)![5];
  ok(champ.rank === 0 || (flags & (champ.rank === 2 ? MF.rank2 : MF.rank1)), 'the rank goes to the screen with the monster');
}
// --- Bosses: a slam you can see coming hurts everyone close; angry at half health; calls for help.
{
  const w = new World(buildRoom({ ...card({ size: [14, 10] }), level: 1 }, 6), 6);
  w.addHero('a', 'warrior'); w.addHero('b', 'ranger');
  const A = w.heroes.get('a')!, B = w.heroes.get('b')!;
  const boss = mon(w, 'kobold', 6.5, 5.5, { boss: true, name: 'Chief' }); boss.state = 'chase'; boss.chargeT = 99; boss.shotT = 99;
  A.x = 7.4; A.y = 5.5; B.x = 6.5; B.y = 6.9; A.inv = B.inv = 0;
  let sawRing = false, slam = false;
  for (let i = 0; i < 40 && !slam; i++) { const ev = w.step(); if (snapshot(w).m.find(m => m[0] === boss.i)![5] & MF.slam) sawRing = true; slam = ev.some((e: any) => e.k === 'slam'); }
  ok(sawRing && slam && A.hp < A.maxHp && B.hp < B.maxHp, 'a boss slam: the ring shows first, then everyone close is hurt');
  const ev: any[] = [];
  (w as any).damage(boss, Math.ceil(boss.maxHp * 0.6), A, 0, 0, 0, ev);
  ok(ev.some(e => e.k === 'angry') && boss.angry, 'at half health the boss gets angry');
  ok(ev.some(e => e.k === 'summon') && w.monsters.filter(m => !m.boss && m.hp > 0).length === 2, 'and calls for help (two of its own kind)');
  const before = w.monsters.length;
  (w as any).damage(boss, 1, A, 0, 0, 0, ev);
  ok(w.monsters.length === before, '...only at two-thirds and one-third, not every hit');
}
// --- A boss can't reach you (you're flying over a pit): it throws magic instead.
{
  const room = buildRoom({ ...card({ size: [16, 12] }), level: 1 }, 7);
  for (let y = 1; y < 11; y++) for (let x = 7; x < 9; x++) room.tiles[y * room.w + x] = T.Pit;
  const w = new World(room, 7);
  w.addHero('h', 'warrior'); const h = w.heroes.get('h')!; h.x = 12.5; h.y = 5.5;
  const boss = mon(w, 'goblin', 3.5, 5.5, { boss: true }); boss.state = 'chase'; boss.chargeT = 99; boss.shotT = 0;
  let volley = false;
  for (let i = 0; i < 60 && !volley; i++) volley = w.step().some((e: any) => e.k === 'shoot' && e.p === 'orb');
  ok(volley && w.projectiles.filter(p => p.kind === 'orb').length >= 6, 'a boss that can\'t reach you throws a ring of magic');
}

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
