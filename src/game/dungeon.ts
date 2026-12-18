// Dungeon plans: a mostly straight run of chunks from the entrance to the boss. Each chunk ends at a break
// (a door or stairs), and at every break the GM can keep what's planned next or "re-spice" it:
// narrate "it's the throne room!" and the next chunk is rebuilt as a throne room on the spot.
// A plan is just a list of chunk cards, so it saves, sends and validates like any room card.

import type { RoomCard, Theme, MonsterKind, Layout } from './cards';
import { checkRoomCard } from './cards';
import { rng } from './room';

export const CHUNK_KINDS = ['entrance', 'hall', 'tunnels', 'cave', 'chasm', 'river', 'nest', 'vault', 'throne', 'lair'] as const;
export type ChunkKind = typeof CHUNK_KINDS[number];

export const CHUNK_INFO: Record<ChunkKind, { name: string; icon: string; words: string[] }> = {
  entrance: { name: 'Entrance', icon: '🚪', words: ['entrance', 'gate', 'way in', 'start'] },
  hall:     { name: 'Great hall', icon: '🏛️', words: ['hall', 'room', 'chamber', 'library', 'kitchen', 'feast'] },
  tunnels:  { name: 'Tunnels', icon: '🕳️', words: ['tunnel', 'passage', 'corridor', 'sewer', 'maze', 'mine'] },
  cave:     { name: 'Cavern', icon: '🪨', words: ['cave', 'cavern', 'grotto', 'clearing', 'woods'] },
  chasm:    { name: 'Chasm crossing', icon: '🌉', words: ['chasm', 'bridge', 'pit', 'cliff', 'canyon', 'abyss'] },
  river:    { name: 'River crossing', icon: '🌊', words: ['river', 'stream', 'creek', 'ford', 'waterfall', 'rapids', 'lake'] },
  nest:     { name: 'Monster nest', icon: '🪺', words: ['nest', 'den', 'lair of', 'swarm', 'hive'] },
  vault:    { name: 'Treasure vault', icon: '💰', words: ['vault', 'treasure', 'treasury', 'hoard', 'gold'] },
  throne:   { name: 'Throne room', icon: '👑', words: ['throne', 'king', 'queen', 'court', 'royal'] },
  lair:     { name: 'Boss lair', icon: '🐉', words: ['boss', 'lair', 'dragon', 'final', 'arena'] },
};

/** Guesses a chunk kind from the GM's words ("you push open the doors... it's the throne room!"). */
export function kindFromWords(text: string): ChunkKind | null {
  const t = text.toLowerCase();
  for (const k of ['throne', 'vault', 'river', 'chasm', 'lair', 'nest', 'tunnels', 'cave', 'hall', 'entrance'] as ChunkKind[])
    if (CHUNK_INFO[k].words.some(w => t.includes(w))) return k;
  return null;
}

const FOES: Record<Theme, MonsterKind[]> = {
  dungeon: ['kobold', 'skeleton', 'rat', 'slime', 'bat'],
  cave: ['bat', 'slime', 'kobold', 'goblin', 'rat'],
  forest: ['goblin', 'rat', 'bat', 'kobold', 'slime'],
  desert: ['goblin', 'skeleton', 'rat', 'bat', 'kobold'],
  mountain: ['goblin', 'bat', 'kobold', 'skeleton', 'slime'],
  sky: ['bat', 'goblin', 'slime', 'kobold', 'bat'],
};
const BOSS_NAMES: Partial<Record<MonsterKind, string[]>> = {
  kobold: ['The Kobold King', 'Big Chief Snout'], skeleton: ['Sir Rattlebones', 'The Bone Baron'], goblin: ['The Goblin Queen', 'Grabnose the Great'],
  slime: ['The Wobbly One', 'King Gloop'], rat: ['The Rat Emperor'], bat: ['Countess Flappington'],
};

export interface DungeonPlan {
  title: string;
  theme: Theme;
  /** What kind each chunk is (the GM's view), and its card (what gets built). */
  chunks: { kind: ChunkKind; title: string; card: RoomCard }[];
}

/** Makes the card for one chunk. `depth` (0..1) makes later chunks a little tougher. */
export function makeChunk(kind: ChunkKind, theme: Theme, depth: number, seed: number, title?: string): RoomCard {
  const r = rng(seed);
  const foes = FOES[theme];
  const pickFoe = () => foes[Math.floor(r() * foes.length)];
  const n = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1) + depth * 2);
  const L: Record<ChunkKind, Layout> = { entrance: 'halls', hall: 'halls', tunnels: 'tunnels', cave: 'cave', chasm: 'cave', river: 'cave', nest: 'cave', vault: 'halls', throne: 'throne', lair: 'lair' };
  const size: Record<ChunkKind, [number, number]> = {
    entrance: [40, 26], hall: [48, 30], tunnels: [54, 30], cave: [50, 32], chasm: [46, 30], river: [50, 30], nest: [44, 30], vault: [40, 26], throne: [40, 30], lair: [46, 32],
  };
  const a = pickFoe(), b = pickFoe();
  const creatures: RoomCard['creatures'] = [];
  const objects: RoomCard['objects'] = [];
  const obstacles = { rocks: 6, rubble: 4, holes: 2, chasm: false, pillars: 0, river: false };
  let traps = 0, clutter: RoomCard['clutter'] = 'some', night = false, exitKind: RoomCard['exitKind'] = r() < 0.5 ? 'door' : 'stairs';
  switch (kind) {
    case 'entrance': creatures.push({ kind: 'rat', count: n(2, 3), boss: false }, { kind: 'bat', count: n(1, 2), boss: false }); objects.push({ kind: 'chest', count: 1 }); obstacles.rubble = 6; break;
    case 'hall': creatures.push({ kind: a, count: n(3, 4), boss: false }, { kind: b, count: n(2, 4), boss: false }); objects.push({ kind: 'chest', count: 1 }, { kind: 'campfire', count: 1 }); obstacles.pillars = 8; break;
    case 'tunnels': creatures.push({ kind: a, count: n(3, 5), boss: false }, { kind: 'rat', count: n(2, 3), boss: false }); traps = 3; obstacles.rocks = 4; obstacles.holes = 1; clutter = 'lots'; break;
    case 'cave': creatures.push({ kind: 'bat', count: n(2, 4), boss: false }, { kind: a, count: n(2, 4), boss: false }); obstacles.rocks = 14; obstacles.holes = 4; objects.push({ kind: 'mushroom', count: 4 }, { kind: 'chest', count: 1 }); clutter = 'none'; break;
    case 'chasm': creatures.push({ kind: 'bat', count: n(3, 4), boss: false }, { kind: a, count: n(2, 3), boss: false }); obstacles.chasm = theme !== 'forest'; obstacles.river = theme === 'forest'; obstacles.rocks = 8; obstacles.holes = 3; break;
    case 'river': creatures.push({ kind: 'bat', count: n(2, 3), boss: false }, { kind: a, count: n(3, 4), boss: false }); obstacles.river = true; obstacles.rocks = 8; obstacles.holes = 0; objects.push({ kind: 'chest', count: 1 }); break;
    case 'nest': creatures.push({ kind: a, count: n(6, 8), boss: false }, { kind: 'rat', count: n(3, 5), boss: false }); obstacles.rubble = 8; clutter = 'lots'; break;
    case 'vault': creatures.push({ kind: 'mimic', count: 1, boss: false }, { kind: a, count: n(2, 3), boss: false }); objects.push({ kind: 'chest', count: 4 }, { kind: 'torch', count: 3 }); traps = 4; obstacles.pillars = 4; break;
    case 'throne': {
      const king = theme === 'forest' || theme === 'mountain' ? 'goblin' : r() < 0.5 ? 'kobold' : 'skeleton';
      creatures.push({ kind: king, count: 1, boss: true, name: (BOSS_NAMES[king] || ['The King'])[Math.floor(r() * 2) % (BOSS_NAMES[king] || ['x']).length] }, { kind: king, count: n(4, 6), boss: false });
      objects.push({ kind: 'chest', count: 2 }, { kind: 'torch', count: 4 }); obstacles.rocks = 0; obstacles.holes = 0; obstacles.rubble = 2; clutter = 'none'; exitKind = 'door';
      break;
    }
    case 'lair': {
      const big = r() < 0.5 ? a : b;
      creatures.push({ kind: big, count: 1, boss: true, name: (BOSS_NAMES[big] || ['The Big Boss'])[0] }, { kind: pickFoe(), count: n(3, 5), boss: false });
      objects.push({ kind: 'chest', count: 3 }, { kind: 'campfire', count: 1 }); obstacles.rubble = 8; obstacles.rocks = 6; exitKind = 'stairs';
      break;
    }
  }
  // In the sky every place is a run of cloud islands (no walls to fill with pillars, and no rivers or chasms).
  if (theme === 'sky') { obstacles.chasm = false; obstacles.river = false; obstacles.pillars = 0; obstacles.holes = 0; exitKind = 'stairs'; }
  // Caves, forests and mountains often have a river running through (rolled last, so other rooms stay the same).
  if (['cave', 'forest', 'mountain'].includes(theme) && ['cave', 'hall', 'tunnels', 'nest', 'entrance'].includes(kind) && r() < (theme === 'cave' ? 0.3 : 0.4)) obstacles.river = true;
  return checkRoomCard({
    type: 'room', title: title || CHUNK_INFO[kind].name, theme, night, size: size[kind], exits: ['E'], creatures, objects, clutter, traps,
    layout: theme === 'sky' ? 'islands' : L[kind], exitKind, obstacles,
  });
}

/** A fresh dungeon plan: an entrance, a few chunks in the middle (no kind twice in a row), and a boss at the end. */
export function makeDungeon(theme: Theme, length: 'short' | 'medium' | 'long', seed: number, title = 'The Dungeon'): DungeonPlan {
  const r = rng(seed);
  const middle = length === 'short' ? 1 : length === 'medium' ? 3 : 5;
  const pool: ChunkKind[] = theme === 'desert' ? ['hall', 'tunnels', 'cave', 'chasm', 'nest', 'vault'] : theme === 'sky' ? ['hall', 'cave', 'nest', 'vault', 'chasm'] : ['hall', 'tunnels', 'cave', 'chasm', 'river', 'nest', 'vault'];
  const kinds: ChunkKind[] = ['entrance'];
  for (let i = 0; i < middle; i++) {
    let k: ChunkKind;
    do k = pool[Math.floor(r() * pool.length)]; while (k === kinds[kinds.length - 1]);
    kinds.push(k);
  }
  kinds.push(r() < 0.5 ? 'lair' : 'throne');
  return {
    title, theme,
    chunks: kinds.map((k, i) => ({ kind: k, title: CHUNK_INFO[k].name, card: makeChunk(k, theme, i / Math.max(1, kinds.length - 1), Math.floor(r() * 2 ** 31)) })),
  };
}

/** The GM changes what's next: same place in the dungeon, new kind (and an optional new name). */
export function respice(plan: DungeonPlan, index: number, kind: ChunkKind, title?: string): DungeonPlan {
  const depth = index / Math.max(1, plan.chunks.length - 1);
  const chunks = plan.chunks.slice();
  chunks[index] = { kind, title: title || CHUNK_INFO[kind].name, card: makeChunk(kind, plan.theme, depth, Math.floor(Math.random() * 2 ** 31), title) };
  return { ...plan, chunks };
}
