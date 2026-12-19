// Milestone 2: the simulation on its own (no network): fighting, smashing, coins, ghosts, clearing.
import { World, ABILITIES, Input, SimEvent } from '../src/game/sim';
import { buildRoom, solidAt } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { CAMPAIGNS } from '../src/game/campaigns';

let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const card = (o: any) => checkRoomCard({ size: [12, 10], theme: 'dungeon', exits: ['S'], clutter: 'none', ...o });
const presses = new Map<string, Input>();
const press = (w: World, id: string, i: number, mx = 0, my = 0) => {
  const p = presses.get(id) || { mx: 0, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] as [number, number] };
  p.a = [...p.a]; p.a[i]++; p.mx = mx; p.my = my; presses.set(id, p); w.inputs.set(id, { ...p });
};
const run = (w: World, ticks: number) => { const ev: SimEvent[] = []; for (let i = 0; i < ticks; i++) ev.push(...w.step()); return ev; };

// --- a warrior bonks a kobold to bits
{
  const w = new World(buildRoom(card({ creatures: [{ kind: 'kobold', count: 1 }] }), 7), 7, { shared: true });
  w.addHero('sam', 'warrior'); w.addHero('evy', 'wizard');
  const sam = w.heroes.get('sam')!, k = w.monsters[0];
  k.x = sam.x + 0.9; k.y = sam.y; k.state = 'recover'; k.t = 99;
  run(w, 1);                                  // baseline inputs
  let ev: SimEvent[] = [];
  for (let n = 0; n < 6 && k.hp > 0; n++) { press(w, 'sam', 0); ev.push(...run(w, 10)); k.x = sam.x + 0.9; k.y = sam.y; k.kx = k.ky = 0; }
  ok(k.hp <= 0, 'the sword defeats a kobold in a couple of swings');
  const d = ev.find(e => e.k === 'defeat') as any;
  ok(d && d.coins === 3 && d.to.length === 2, 'defeat drops coins, shared to both heroes');
  ok(ev.some(e => e.k === 'cleared'), 'beating the last monster clears the room');
  ok(sam.bonks === 1, 'bonks are counted for bragging');
}

// --- smashing: barrels take two hits, crates one, coins fountain and are shared or not
for (const shared of [true, false]) {
  const room = buildRoom(card({ objects: [{ kind: 'crate', count: 3 }] }), 3);
  const w = new World(room, 3, { shared });
  w.addHero('sam', 'warrior'); w.addHero('evy', 'wizard');
  const sam = w.heroes.get('sam')!;
  run(w, 1);
  let smashed = 0;
  room.props.forEach((p, i) => {
    if (p.kind !== 'crate' || room.gone!.has(i)) return;
    // stand next to it on whichever side is open (heroes now pop out of walls, so don't stand in one)
    const free = (x: number, y: number) => [[-.3, -.3], [.3, -.3], [-.3, .3], [.3, .3]].every(([a, b]) => !solidAt(room, x + a, y + b));
    const [dx, dy] = [[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]].find(([a, b]) => free(p.x + a, p.y + b)) || [-0.8, 0];
    sam.x = p.x + dx; sam.y = p.y + dy; sam.ax = -Math.sign(dx); sam.ay = -Math.sign(dy);
    w.monsters.length = 0;
    press(w, 'sam', 0); const ev = run(w, 10);
    smashed += ev.filter(e => e.k === 'smash').length;          // one swing can catch two crates side by side
  });
  const evy = w.heroes.get('evy')!;
  const crates = room.props.filter(p => p.kind === 'crate').length;
  ok(crates >= 2 && smashed === crates && sam.smashes === crates, `smashed all ${crates} crates (${shared ? 'shared' : 'finders keepers'})`);
  ok(shared ? evy.gold > 0 || sam.gold > 0 : evy.gold === 0 && sam.gold > 0, shared ? 'shared loot: gold goes round' : 'finders keepers: the smasher keeps the gold');
  ok(room.gone!.size === crates, 'smashed props are gone and stop blocking');
}

// --- every class's buttons work and respect cooldowns
for (const cls of ['warrior', 'ranger', 'healer', 'wizard'] as const) {
  const w = new World(buildRoom(card({ creatures: [{ kind: 'skeleton', count: 2 }] }), 11), 11);
  w.addHero(cls, cls);
  run(w, 1);
  let used = 0;
  ABILITIES[cls].forEach((a, i) => { press(w, cls, i); const ev = run(w, 1); if (ev.some(e => e.k === 'atk' && e.ab === a.id)) used++; });
  press(w, cls, ABILITIES[cls].length - 1); const again = run(w, 1).some(e => e.k === 'atk');
  ok(used === ABILITIES[cls].length, `${cls}: all ${ABILITIES[cls].length} buttons fire`);
  ok(!again, `${cls}: pressing again too soon does nothing (cooldown)`);
}

// --- monsters fight back: hurt, ghost, revive by a friend, everyone bounces back
{
  const w = new World(buildRoom(card({ creatures: [{ kind: 'goblin', count: 1 }] }), 5), 5);
  w.addHero('a', 'wizard'); w.addHero('b', 'warrior');
  const a = w.heroes.get('a')!, b = w.heroes.get('b')!, g = w.monsters[0];
  b.x = 10.5; b.y = 1.5; b.inv = 0; a.inv = 0;
  let ev: SimEvent[] = [];
  for (let i = 0; i < 400 && !a.ghost; i++) { g.x = a.x + 0.6; g.y = a.y; ev.push(...w.step()); }
  ok(ev.some(e => e.k === 'hurt' && e.id === 'a') && a.ghost, 'the goblin chases, winds up, hits, and knocks out the wizard (a ghost)');
  g.hp = 0;    // goblin goes home
  b.x = a.x + 0.8; b.y = a.y;
  ev = run(w, 40);
  ok(!a.ghost && ev.some(e => e.k === 'rev' && e.id === 'a'), 'a friend standing next to a ghost brings them back');
  a.ghost = true; b.ghost = true;
  ev = run(w, 80);
  ok(!a.ghost && !b.ghost && ev.some(e => e.k === 'bounce'), 'if everyone is a ghost, the whole party bounces back');
}

// --- a fireball blows up a crowd and props
{
  const room = buildRoom(card({ creatures: [{ kind: 'rat', count: 4 }], objects: [{ kind: 'pot', count: 2 }] }), 9);
  const w = new World(room, 9);
  w.addHero('z', 'wizard');
  const z = w.heroes.get('z')!;
  run(w, 1);
  z.x = 3.5; z.y = 5.5;
  for (const m of w.monsters) { m.x = 6.5 + Math.random() * 0.4; m.y = 5.5 + Math.random() * 0.4; m.state = 'recover'; m.t = 99; }
  press(w, 'z', 1, 0, 0);
  const ev = run(w, 30);
  ok(ev.some(e => e.k === 'boom'), 'fireball goes KABOOM');
  ok(ev.filter(e => e.k === 'defeat').length >= 3, `the blast defeats a crowd of rats (${ev.filter(e => e.k === 'defeat').length})`);
}

// --- surprises from barrels: roll lots of smashes and see goblins, chickens and showers
{
  const seen = new Set<string>();
  for (let seed = 1; seed < 120; seed++) {
    const room = buildRoom(card({ objects: [{ kind: 'pot', count: 4 }] }), seed);
    const w = new World(room, seed);
    w.addHero('s', 'warrior'); run(w, 1);
    const s = w.heroes.get('s')!;
    room.props.forEach((p, i) => { if (p.kind !== 'pot') return; s.x = p.x - 0.8; s.y = p.y; s.ax = 1; s.ay = 0; press(w, 's', 0); for (const e of run(w, 10)) if (e.k === 'smash' && e.surprise) seen.add(e.surprise); });
  }
  ok(seen.has('goblin') && seen.has('chicken') && seen.has('shower'), `barrels sometimes hide surprises (${[...seen].join(', ')})`);
}

// --- the built-in campaign's rooms are all valid and playable
{
  let n = 0, good = 0;
  for (const c of CAMPAIGNS) for (const ch of c.chapters) for (const st of ch.steps) if (st.kind === 'room') {
    n++;
    try {
      const cardOk = checkRoomCard(st.card);
      const want = cardOk.creatures.reduce((t, m) => t + m.count, 0);
      let all = true;
      for (let seed = 1; seed < 30; seed++) if (buildRoom(cardOk, seed).monsters.length !== want) all = false;
      if (all) good++;
    } catch {}
  }
  ok(n >= 5 && good === n, `all ${n} campaign rooms are valid and place every monster`);
}

// --- never stuck: a hero put inside something solid pops out; bumping a corner slides around it
{
  const room = buildRoom(card({ objects: [{ kind: 'chest', count: 2 }] }), 11);
  const w = new World(room, 11, { shared: true });
  w.addHero('sam', 'warrior');
  const sam = w.heroes.get('sam')!, chest = room.props.find(p => p.kind === 'chest')!;
  sam.x = chest.x; sam.y = chest.y;
  w.inputs.set('sam', { mx: 0, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
  run(w, 2);
  ok(Math.abs(sam.x - chest.x) >= 0.69 || Math.abs(sam.y - chest.y) >= 0.69, 'a hero inside a chest pops out next to it');
  // walk straight at the chest, a little off-centre: the hero slides round instead of stopping dead
  let tries = 0, passed = 0;
  for (const off of [0.3, -0.3, 0.45, -0.45]) {
    const sx = chest.x - 1.6, sy = chest.y + off;
    const clear = (x: number, y: number) => [[-.3, -.3], [.3, -.3], [-.3, .3], [.3, .3]].every(([a, b]) => !solidAt(room, x + a, y + b));
    if (!clear(sx, sy) || !clear(chest.x + 1.4, chest.y + Math.sign(off) * 0.9) || !clear(chest.x, chest.y + Math.sign(off))) continue;
    tries++;
    sam.x = sx; sam.y = sy;
    w.inputs.set('sam', { mx: 1, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
    run(w, 30);
    if (sam.x > chest.x + 0.5) passed++;
  }
  ok(tries === 0 || passed === tries, `walking into a chest's corner slides around it (${passed}/${tries})`);
}

// --- dragonkin: turn into a baby dragon, fly over a pit, use dragon buttons, run out and change back
{
  const w = new World(buildRoom(card({ size: [14, 10] }), 4), 4, { shared: true });
  w.addHero('d', 'wizard', 0, undefined, false, [], 'dragonkin');
  const d = w.heroes.get('d')!;
  ok(d.gearPowers[0]?.id === ('dragon' as any), 'dragonkin come with a Dragon form button');
  run(w, 1);
  press(w, 'd', 4); let ev = run(w, 2);
  ok(d.dragon > 0 && ev.some(e => e.k === 'atk' && (e as any).ab === 'dragon'), 'pressing it: POOF, a baby dragon');
  // fly over a pit
  const r = w.room; const px = Math.floor(d.x) + 1, py = Math.floor(d.y);
  r.tiles[py * r.w + px] = 4;                               // T.Pit
  d.x = px - 0.6; d.y = py + 0.5;
  w.inputs.set('d', { mx: 1, my: 0, a: [...presses.get('d')!.a], e: [0, 0] });
  run(w, 10);
  ok(d.x > px + 1, 'a baby dragon flies over a pit');
  w.inputs.set('d', { mx: 0, my: 0, a: [...presses.get('d')!.a], e: [0, 0] });
  // dragon buttons: chomp a kobold
  w.monsters.length = 0;
  const k = (w as any).spawn('kobold', d.x + 0.9, d.y); k.state = 'recover'; k.t = 99;
  press(w, 'd', 0); ev = run(w, 3);
  ok(ev.some(e => e.k === 'atk' && (e as any).ab === 'chomp') && k.hp < 3, 'button 1 is Chomp while a dragon');
  press(w, 'd', 3); ev = run(w, 2);
  ok(ev.some(e => e.k === 'atk' && (e as any).ab === 'roar'), 'and there is a ROAR');
  // run out of time
  d.dragon = 0.06; ev = run(w, 3);
  ok(d.dragon === 0 && ev.some(e => e.k === 'atk' && (e as any).ab === 'undragon') && d.cd[4] > 5, 'when the time runs out: back to normal, and the button recharges');
  press(w, 'd', 0); ev = run(w, 3);
  ok(ev.some(e => e.k === 'atk' && (e as any).ab === 'missile'), 'and the wizard buttons are back');
}

// --- a flying broom: a FLY button, over a pit, floor traps don't go off, and landing puts you on solid ground
{
  const w = new World(buildRoom(card({ size: [14, 10] }), 5), 5, { shared: true });
  const { gearPowers, newProgress } = await import('../src/game/progress');
  const prog = newProgress('warrior'); prog.gear.trinket = 'flying-broom';
  w.addHero('b', 'warrior', 0, undefined, false, gearPowers(prog));
  const b = w.heroes.get('b')!;
  ok(b.gearPowers[0]?.id === 'fly', 'the flying broom gives a FLY button');
  presses.delete('b'); run(w, 1);
  press(w, 'b', 4); let ev = run(w, 2);
  ok(b.flyT > 0 && ev.some(e => e.k === 'atk' && (e as any).ab === 'fly'), 'press it: flying');
  const r = w.room, px = Math.floor(b.x) + 1, py = Math.floor(b.y);
  r.tiles[py * r.w + px] = 4; r.traps.push({ x: px + 1, y: py }); w.trapsFired.push(false);
  b.x = px - 0.6; b.y = py + 0.5;
  w.inputs.set('b', { mx: 1, my: 0, a: [...presses.get('b')!.a], e: [0, 0] });
  ev = run(w, 12);
  ok(b.x > px + 1 && !ev.some(e => e.k === 'click'), 'flies over the pit, and over a hidden trap without setting it off');
  w.inputs.set('b', { mx: 0, my: 0, a: [...presses.get('b')!.a], e: [0, 0] });
  b.x = px + 0.5; b.y = py + 0.5;                          // hovering right over the pit...
  b.flyT = 0.06; ev = run(w, 3);
  ok(b.flyT === 0 && ev.some(e => e.k === 'atk' && (e as any).ab === 'land') && !(Math.floor(b.x) === px && Math.floor(b.y) === py) && b.cd[4] > 4,
    '...and when it runs out you land on solid ground, and the button recharges');
}

// --- aiming with the mouse: the shot goes where you point (not at the nearest monster), with a little help
{
  const w = new World(buildRoom(card({ size: [16, 12], creatures: [{ kind: 'kobold', count: 2 }] }), 6), 6, { shared: true });
  w.addHero('m', 'wizard'); const m = w.heroes.get('m')!; m.x = 8; m.y = 6;
  const [near, far] = w.monsters;
  near.x = 9.5; near.y = 6; far.x = 8; far.y = 10.5;           // one close to the right, one further down
  for (const q of w.monsters) { q.state = 'recover'; q.t = 99; }
  presses.delete('m'); run(w, 1);
  press(w, 'm', 0); let ev = run(w, 1);
  const auto = ev.find(e => e.k === 'atk') as any;
  ok(auto && auto.ax > 0.9, 'no mouse: auto-aim at the nearest monster');
  run(w, 12);                                                  // the button comes back
  const p = presses.get('m')!; p.a = [...p.a]; p.a[0]++; w.inputs.set('m', { ...p, aim: [0.05, 1] });
  ev = run(w, 1);
  const aimed = ev.find(e => e.k === 'atk') as any;
  ok(aimed && aimed.ay > 0.99, 'pointing down at the far one: the missile goes there, not at the closer one');
}

// --- stranded (landed somewhere with no way back on foot): a rescue after a few seconds of trying
{
  const w = new World(buildRoom(card({ size: [16, 12] }), 8), 8, { shared: true });
  w.addHero('s', 'warrior'); const h = w.heroes.get('s')!;
  const r = w.room, ix = 12, iy = 6;
  for (let y = iy - 1; y <= iy + 1; y++) for (let x = ix - 1; x <= ix + 1; x++) if (x !== ix || y !== iy) r.tiles[y * r.w + x] = 4;   // an island in a pit
  h.x = ix + 0.5; h.y = iy + 0.5;
  w.inputs.set('s', { mx: 1, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
  run(w, 40); ok(Math.floor(h.x) === ix, 'not straight away');
  run(w, 40); ok(Math.floor(h.x) !== ix, 'after 3 seconds of trying, a hero cut off is rescued');
  h.x = 3.5; h.y = 6.5; w.inputs.set('s', { mx: -1, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
  run(w, 120); ok(h.x < 2.5, 'but just pushing on a wall (with a way back) does nothing');
}

console.log(fails ? `${fails} FAILED` : 'all passed');

process.exit(fails ? 1 : 0);
