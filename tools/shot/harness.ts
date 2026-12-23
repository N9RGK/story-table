// A screenshot harness: one room, a party, a few monsters, no network. Open harness.html?room=N&w=..&kid=1
import { buildRoom } from '../../src/game/room';
import { PRESET_ROOMS } from '../../src/game/cards';
import { makeChunk } from '../../src/game/dungeon';
import { World, snapshot } from '../../src/game/sim';
import { RoomView } from '../../src/play/view';
import { newProgress } from '../../src/game/progress';
import type { PartyMember } from '../../src/net/protocol';
import { heroPortrait } from '../../src/gfx/sprites';

const q = new URLSearchParams(location.search);
const lvl = q.get('level') ? Number(q.get('level')) : 0.5;
const card = q.get('chunk') ? { ...makeChunk(q.get('chunk') as any, (q.get('theme') || 'dungeon') as any, lvl, Number(q.get('seed') || 11)), level: lvl } : { ...PRESET_ROOMS[Number(q.get('room') || 0)] };
if (q.get('night')) (card as any).night = true;
const room = buildRoom(card as any, 7);
const world = new World(room, 7);
const mk = (id: string, name: string, cls: any, color: any, kind: any, gear: any = {}): PartyMember =>
  ({ id, name, cls, color, kind, peer: 1, online: true, gold: 12, prog: { ...newProgress(cls), gear, xp: 300 } });
const party: PartyMember[] = [
  mk('a', 'Evelyn', 'wizard', 'purple', 'elf', { hat: q.get('hats') ? 'crown' : undefined }),
  mk('b', 'Sam', 'warrior', 'red', 'human', { shirt: 'pads', shoes: 'iron-boots' }),
  mk('c', 'Pip', 'ranger', 'green', 'halfling', { shirt: 'red-cape' }),
  mk('d', 'Grub', 'barbarian', 'orange', 'orc', { hat: 'viking' }),
  mk('e', 'Ember', 'paladin', 'yellow', 'dragonkin', { weapon: 'fire-glow' }),
  mk('f', 'Nix', 'thief', 'blue', 'human', { hat: 'propeller' }),
  mk('g', 'Rosie', 'healer', 'pink', 'mermaid', { trinket: 'star-shard' }),
];
if (q.get('fly')) { party[0].prog.gear.trinket = 'flying-broom'; party[2].prog.gear.trinket = 'magic-carpet'; }   // riders (Evelyn, Pip)
for (const m of party) world.addHero(m.id, m.cls, m.gold, undefined, m.prog.pet === 'hawk', [], m.kind);
if (q.get('fly')) for (const id of ['a', 'c']) (world as any).heroes.get(id).flyT = 999;
if (q.get('dragon')) (world as any).heroes.get('e').dragon = 999;          // Ember the dragonkin, as a baby dragon
const view = new RoomView(room, { party: () => party, myHeroId: q.get('kid') ? 'b' : undefined });
document.getElementById('app')!.append(view.el);
// spread heroes around the spawn area
let n = 0;
for (const h of (world as any).heroes.values()) { const s = room.spawns[n % room.spawns.length]; h.x = s.x; h.y = s.y; n++; }
if (q.get('walk')) {      // move the party part way along, to show exploring
  const f = Number(q.get('walk'));
  const sp = room.spawns[0], ex = room.exit!;
  // find a walkable tile near the point f of the way from spawn to exit
  const tx = sp.x + (ex.x - sp.x) * f, ty = sp.y + (ex.y - sp.y) * f;
  let best = sp, bd = 1e9;
  for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) if (room.tiles[y * room.w + x] === 0) { const d = Math.hypot(x - tx, y - ty); if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; } }
  let k = 0; for (const h of (world as any).heroes.values()) { h.x = best.x + (k % 3) * 0.3; h.y = best.y + Math.floor(k / 3) * 0.3; k++; }
}
if (q.get('spread')) {    // friends far away (for the off-screen arrows): me at the start, the rest along the way to the exit
  const sp = room.spawns[0], ex = room.exit!, hs = [...(world as any).heroes.values()];
  const floorNear = (tx: number, ty: number) => { let best = sp, bd = 1e9; for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) if (room.tiles[y * room.w + x] === 0) { const d = Math.hypot(x - tx, y - ty); if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; } } return best; };
  hs.forEach((h: any, k: number) => { const f = h.id === 'b' ? 0 : [0.35, 0.65, 1, 0.5][k % 4]; const p = floorNear(sp.x + (ex.x - sp.x) * f, sp.y + (ex.y - sp.y) * f); h.x = p.x; h.y = p.y; });
}
if (q.get('wings')) {    // Ember the dragonkin: one on the floor, one flying over water or a pit
  const e = (world as any).heroes.get('e'), sp = room.spawns[0];
  let best: any = null, bd = 1e9;
  for (let y = 1; y < room.h - 1; y++) for (let x = 1; x < room.w - 1; x++) { const t = room.tiles[y * room.w + x]; if (t === 7 || t === 4) { const d = Math.hypot(x - sp.x, y - sp.y); if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; } } }
  if (best) { e.x = best.x; e.y = best.y; }
  (world as any).inputs.set('e', { mx: 0.01, my: 0, a: [0, 0, 0, 0, 0, 0], e: [0, 0] });
}
if (q.get('fight')) {   // monsters come to the heroes and start shooting and slamming
  const hs = [...(world as any).heroes.values()], c0 = hs[0];
  (world as any).monsters.forEach((m: any, k: number) => {
    m.state = 'chase'; m.shotT = Math.random() * 0.5; m.chargeT = 99;
    if (q.get('near')) { const a = k * 1.3; m.x = c0.x + Math.cos(a) * (m.boss ? 2.2 : 3.5 + (k % 3)); m.y = c0.y + Math.sin(a) * (m.boss ? 2.2 : 3.5 + (k % 3)); }
  });
  for (const h of (world as any).heroes.values()) h.inv = 999;
  for (let i = 0; i < Number(q.get('fight')); i++) { world.step(); for (const h of (world as any).heroes.values()) h.inv = 999; }
}
for (let i = 0; i < 4; i++) { world.step(); view.pushState(snapshot(world)); }
setInterval(() => { world.step(); view.pushState(snapshot(world)); }, 50);
(window as any).ready = true;
if (q.get('portraits')) {
  const row = document.createElement('div'); row.style.cssText = 'position:fixed;left:10px;top:10px;display:flex;gap:8px;background:#fff8;padding:8px;border-radius:12px';
  for (const m of party) row.append(heroPortrait(m.cls, m.color, 6, 0, m.prog.gear, m.kind));
  document.body.append(row);
}
