// A screenshot harness: one room, a party, a few monsters, no network. Open harness.html?room=N&w=..&kid=1
import { buildRoom } from '../../src/game/room';
import { PRESET_ROOMS } from '../../src/game/cards';
import { World, snapshot } from '../../src/game/sim';
import { RoomView } from '../../src/play/view';
import { newProgress } from '../../src/game/progress';
import type { PartyMember } from '../../src/net/protocol';
import { heroPortrait } from '../../src/gfx/sprites';

const q = new URLSearchParams(location.search);
const card = { ...PRESET_ROOMS[Number(q.get('room') || 0)] };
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
for (const m of party) world.addHero(m.id, m.cls, m.gold, undefined, m.prog.pet === 'hawk', [], m.kind);
const view = new RoomView(room, { party: () => party, myHeroId: q.get('kid') ? 'b' : undefined });
document.getElementById('app')!.append(view.el);
// spread heroes around the spawn area
let n = 0;
for (const h of (world as any).heroes.values()) { const s = room.spawns[n % room.spawns.length]; h.x = s.x + (n % 3) * 0.7; h.y = s.y + Math.floor(n / 3) * 0.8; n++; }
for (let i = 0; i < 4; i++) { world.step(); view.pushState(snapshot(world)); }
setInterval(() => { world.step(); view.pushState(snapshot(world)); }, 50);
(window as any).ready = true;
if (q.get('portraits')) {
  const row = document.createElement('div'); row.style.cssText = 'position:fixed;left:10px;top:10px;display:flex;gap:8px;background:#fff8;padding:8px;border-radius:12px';
  for (const m of party) row.append(heroPortrait(m.cls, m.color, 6, 0, m.prog.gear, m.kind));
  document.body.append(row);
}
