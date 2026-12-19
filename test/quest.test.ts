// Quests: main and side quests whose goals are laid into the dungeon, and tick themselves off.
import { GmSession, KidSession } from '../src/net/session';
import { makeDungeon, makeChunk } from '../src/game/dungeon';
import { World } from '../src/game/sim';
import { buildRoom, solidAt } from '../src/game/room';
import { checkRoomCard } from '../src/game/cards';
import { goalSpots, checkQuests, goalLine, guessIcon, QUEST_PRIZE, suggestQuest } from '../src/game/quest';
import type { TableState } from '../src/game/challenge';
import { CAMPAIGNS } from '../src/game/campaigns';

const URL = process.env.RELAY_URL || 'ws://127.0.0.1:3400/v1/ws';
let fails = 0;
const ok = (c: any, m: string) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(30); } return false; }

// --- the pieces
ok(goalLine({ kind: 'find', text: 'the golden spoon' }) === 'Find the golden spoon' && goalLine({ kind: 'beat', text: 'the Goblin Chief' }) === 'Beat the Goblin Chief', 'goals read nicely');
ok(guessIcon('find', 'the golden spoon') === '🥄' && guessIcon('find', 'a thing') === '🌟', 'goals get a picture from their words');
ok(checkQuests([{ id: 1, title: 'x', goals: [{ id: 2, kind: 'nope', text: 'x' }, { id: 3, kind: 'find', text: 'y' }] }, { id: 'bad' }])[0].goals.length === 1, 'bad quests and goals from the network are dropped');
ok(suggestQuest(true).goals.length >= 2 && suggestQuest(false).goals.length >= 1, 'suggestions: main quests have a few goals, side quests one or two');

// spots: walkable, reachable, apart, away from the start
for (let seed = 1; seed <= 30; seed++) {
  const card = checkRoomCard(makeChunk('cave', seed % 2 ? 'cave' : 'forest', 0.4, seed));
  const room = buildRoom(card, seed);
  const spots = goalSpots(room, 3, (x, y) => !solidAt(room, x, y));
  const s0 = room.spawns[0];
  if (spots.length !== 3 || spots.some(p => solidAt(room, p.x, p.y) || Math.hypot(p.x - s0.x, p.y - s0.y) < 2)) { ok(false, `goal spots in room ${seed}`); break; }
  if (seed === 30) ok(true, 'goal spots: 30 rooms, always on open floor you can walk to, away from the start');
}

// the simulation: walk onto a goal, beat a quest boss
{
  const room = buildRoom(checkRoomCard({ type: 'room', title: 'T', size: [14, 10], theme: 'dungeon', exits: [], creatures: [], objects: [], clutter: 'none' }), 3);
  const w = new World(room, 3);
  w.addHero('h', 'warrior');
  const h = w.heroes.get('h')!;
  w.addMark({ g: 7, kind: 'find', x: 10.5, y: 5.5, icon: '🥄', label: 'Golden spoon' });
  const boss = w.addMark({ g: 8, kind: 'beat', x: 4.5, y: 7.5, icon: '👹', label: 'Goblin Chief' }, 'goblin');
  ok(w.monsters[boss.m!]?.boss && w.monsters[boss.m!].name === 'Goblin Chief', 'a "beat" goal brings its boss, by name');
  let ev = w.step();
  ok(!ev.some(e => e.k === 'quest'), 'nothing done yet');
  h.x = 10.4; h.y = 5.6; ev = w.step();
  ok(ev.some(e => e.k === 'quest' && e.g === 7 && e.id === 'h'), 'walking onto the spoon finds it');
  ev = w.step(); ok(!ev.some(e => e.k === 'quest'), '...only once');
  w.monsters[boss.m!].hp = 0; ev = w.step();
  ok(ev.some(e => e.k === 'quest' && e.g === 8), 'beating the boss ticks the goal');
}

// --- over the network, in a dungeon
const gm = new GmSession({ table: 'Quest Test', gm: 'Dad', max: 4, public: false, url: URL });
await gm.start();
const kid = new KidSession({ id: 'pip000000001', name: 'Pip', cls: 'ranger', color: 'green' }, URL);
await kid.join({ code: gm.code });
await until(() => gm.party.size === 1);
let T: TableState | null = null; kid.on('table', (t: TableState) => T = t);
let scenes = 0; kid.on('scene', () => scenes++);

gm.startDungeon(makeDungeon('cave', 'short', 21, 'Quest Caves'));
ok(await until(() => scenes === 1), 'a dungeon starts');
const parts = gm.dungeon!.plan.chunks.length;
gm.newQuest({ title: 'The Stolen Crown', main: true, goals: [{ kind: 'find', text: 'the royal map' }, { kind: 'beat', text: 'the Goblin Chief' }, { kind: 'reach', text: 'the old well' }] });
ok(await until(() => T?.quests?.[0]?.title === 'The Stolen Crown' && T.quests[0].main), 'the kid sees the new main quest');
const q = gm.quests[0];
ok(q.goals.every((g, i) => g.where && 'part' in g.where && g.where.part === Math.min(parts - 1, 1 + i)), `in a dungeon, goals are spread through the rooms still to come (parts ${q.goals.map(g => (g.where as any)?.part).join(', ')})`);

gm.newQuest({ title: 'Lost Teddy', main: false, goals: [{ kind: 'find', text: 'a teddy bear' }], where: 'here' });
ok(await until(() => (kid.room?.quest?.length ?? 0) === 1 && kid.room!.quest![0].icon === '🧸'), 'a side quest "here": its goal appears in the room on the kid\'s screen at once');
ok(T!.quests!.length === 2 && T!.quests![0].main, 'two quests, the main one first');
const xp0 = gm.party.get('pip000000001')!.prog.xp, gold0 = gm.party.get('pip000000001')!.gold;
const mk = gm.world!.marks[0], hero = gm.world!.heroes.get('pip000000001')!;
hero.x = mk.x; hero.y = mk.y;
ok(await until(() => !!T?.quests?.find(x => x.title === 'Lost Teddy')?.done), 'walking to the teddy finishes the side quest');
const p = gm.party.get('pip000000001')!;
ok(p.prog.xp >= xp0 + QUEST_PRIZE.goal.xp + QUEST_PRIZE.side.xp, 'stars for the goal and the quest');
ok(gm.world!.heroes.get('pip000000001')!.gold >= gold0 + QUEST_PRIZE.goal.gold + QUEST_PRIZE.side.gold, 'and gold, straight into the room');

// go on through the dungeon: goals turn up in their parts
for (let part = 1; part < parts; part++) {
  gm.nextChunk(0);
  ok(await until(() => scenes === part + 1), `part ${part + 1} starts`);
  const want = gm.quests[0].goals.filter(g => g.placed === gm.scene!.card.title).length;
  ok(want > 0 && kid.room!.quest!.length === want, `part ${part + 1}: ${want} goal(s) of the main quest are in this room, on the kid's screen too`);
  for (const m of [...gm.world!.marks]) {
    if (m.kind === 'beat') gm.world!.monsters[m.m!].hp = 0;
    else { const h2 = gm.world!.heroes.get('pip000000001')!; h2.x = m.x; h2.y = m.y; }
    await wait(200);
  }
}
ok(await until(() => !!T?.quests?.[0]?.done), 'every goal done: the main quest is complete');

// A goal done by the GM by hand, and taken back.
gm.newQuest({ title: 'Make a friend', main: false, goals: [{ kind: 'story', text: 'make friends with the troll' }] });
await until(() => T?.quests?.some(x => x.title === 'Make a friend') ?? false);
const sg = gm.quests.find(x => x.title === 'Make a friend')!.goals[0];
ok(sg.kind === 'story' && !sg.where, '"other" goals aren\'t put in a room: the GM ticks them');
gm.toggleGoal(sg.id);
ok(await until(() => !!T?.quests?.find(x => x.title === 'Make a friend')?.done), 'the GM ticks it: done');

// Story quests: goals wait for the chapter room with their title.
const camp = CAMPAIGNS[0];
gm.leaveDungeon(); gm.endScene();
gm.newQuest({ title: camp.quest, main: true, goals: camp.questGoals! });
const pantry = camp.chapters.flatMap(c => c.steps).find((s: any) => s.kind === 'room' && s.card.title === 'The Royal Pantry') as any;
gm.startScene(pantry.card);
ok(await until(() => scenes >= parts + 1 && kid.room?.card.title === 'The Royal Pantry' && kid.room.quest?.length === 1), 'story quest: the footprints goal turns up in the Royal Pantry chapter');

kid.leave(); gm.stop();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
