import { checkMap } from './mapdef';
import type { RoomMap } from './mapdef';
// Room cards: the small JSON descriptions every room is built from (GM presets, the kid GM wizard,
// the prompt pack and later the AI all produce these). Everything is checked and clamped here,
// so a hand-written or AI-written card can never make the game misbehave.

export const THEMES = ['dungeon', 'cave', 'forest', 'desert', 'mountain', 'sky'] as const;
export type Theme = typeof THEMES[number];
export const MONSTERS = ['kobold', 'slime', 'skeleton', 'goblin', 'rat', 'bat', 'mimic'] as const;
export type MonsterKind = typeof MONSTERS[number];
export const PROPS = ['chest', 'campfire', 'barrel', 'crate', 'pot', 'mushroom', 'bush', 'torch', 'rubble'] as const;
export type PropKind = typeof PROPS[number];
export type Side = 'N' | 'S' | 'E' | 'W';

export interface RoomCard {
  type: 'room';
  title: string;
  size: [number, number];
  theme: Theme;
  night: boolean;
  exits: Side[];
  creatures: { kind: MonsterKind; count: number; boss: boolean; name?: string }[];
  objects: { kind: PropKind; count: number }[];
  /** How many smashable barrels, crates and pots the builder scatters around, on top of `objects`. */
  clutter: 'none' | 'some' | 'lots';
  /** A puzzle: a gate across the far end of the room, with treasure behind it, and a way to open it. */
  puzzle?: { kind: PuzzleKind; count: number };
  /** Hidden click-uh-oh traps on the floor. */
  traps?: number;
  /** How far into a dungeon this room is, 0 (the first) to 1 (the last): monsters get tougher as you go. */
  level?: number;
  /** A dungeon chunk instead of a single box room: big, irregular, explored with the camera following.
   *  It ends at a break (a door or stairs) where the GM decides what comes next. See dungeon.ts. */
  layout?: Layout;
  exitKind?: ExitKind;
  obstacles?: { rocks: number; rubble: number; holes: number; chasm: boolean; pillars: number; river?: boolean };
  /** A hand-made room from the Map Maker: every tile, thing and link drawn by someone (see mapdef.ts). */
  map?: RoomMap;
}

export const LAYOUTS = ['halls', 'tunnels', 'cave', 'throne', 'vault', 'lair', 'islands'] as const;
export type Layout = typeof LAYOUTS[number];
export const EXIT_KINDS = ['door', 'stairs'] as const;
export type ExitKind = typeof EXIT_KINDS[number];

export const PUZZLES = ['plates', 'levers', 'block', 'key'] as const;
export type PuzzleKind = typeof PUZZLES[number];

export const MAX_MONSTERS = 16;
export const MAX_CHUNK_MONSTERS = 28;
const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '';

/** Turns anything into a valid RoomCard, or throws with a message a GM can read. */
const lvl = (c: any) => typeof c.level === 'number' && c.level >= 0 && c.level <= 1 ? { level: Math.round(c.level * 100) / 100 } : {};

export function checkRoomCard(c: any): RoomCard {
  if (!c || typeof c !== 'object') throw new Error('A room card must be a JSON object.');
  if (c.map) {                                   // a hand-made room: the map says it all
    const map = checkMap(c.map);
    return { type: 'room', title: str(c.title, 40) || 'A room', theme: THEMES.includes(c.theme) ? c.theme : 'dungeon', night: !!c.night,
      size: [map.w, map.h], exits: [], creatures: [], objects: [], clutter: 'none', layout: LAYOUTS.includes(c.layout) ? c.layout : 'halls', map, ...lvl(c) };
  }
  if (c.type !== undefined && c.type !== 'room') throw new Error('That card is not a room.');
  const theme: Theme = THEMES.includes(c.theme) ? c.theme : 'dungeon';
  const size = Array.isArray(c.size) ? c.size : [12, 10];
  const exits: Side[] = Array.isArray(c.exits) ? [...new Set<Side>(c.exits.filter((s: any) => ['N', 'S', 'E', 'W'].includes(s)))] : ['S'];
  let total = 0;
  const layout: Layout | undefined = LAYOUTS.includes(c.layout) ? c.layout : undefined;
  const maxM = layout ? MAX_CHUNK_MONSTERS : MAX_MONSTERS;
  const creatures: RoomCard['creatures'] = [];
  for (const m of Array.isArray(c.creatures) ? c.creatures.slice(0, 8) : []) {
    if (!m || !MONSTERS.includes(m.kind)) throw new Error(`Unknown monster "${str(m?.kind, 20)}". Try: ${MONSTERS.join(', ')}.`);
    const boss = !!m.boss;
    const count = Math.min(boss ? 1 : clamp(m.count, 1, layout ? 12 : 8, 1), maxM - total);
    if (count <= 0) break;
    total += count;
    creatures.push({ kind: m.kind, count, boss, name: str(m.name, 24) || undefined });
  }
  const objects: RoomCard['objects'] = [];
  for (const o of Array.isArray(c.objects) ? c.objects.slice(0, 8) : []) {
    if (!o || !PROPS.includes(o.kind)) throw new Error(`Unknown object "${str(o?.kind, 20)}". Try: ${PROPS.join(', ')}.`);
    objects.push({ kind: o.kind, count: clamp(o.count, 1, 6, 1) });
  }
  return {
    type: 'room', title: str(c.title, 40) || 'A room', theme, night: !!c.night,
    size: layout ? [clamp(size[0], 24, 64, 44), clamp(size[1], 16, 44, 28)] : [clamp(size[0], 7, 22, 12), clamp(size[1], 7, 16, 10)],
    exits: exits.length ? exits : ['S' as Side], creatures, objects,
    clutter: c.clutter === 'none' || c.clutter === 'lots' ? c.clutter : 'some',
    puzzle: c.puzzle && PUZZLES.includes(c.puzzle.kind) ? { kind: c.puzzle.kind, count: clamp(c.puzzle.count, 1, 4, 2) } : undefined,
    traps: clamp(c.traps, 0, 8, 0) || undefined,
    ...lvl(c),
    ...(layout ? {
      layout,
      exitKind: EXIT_KINDS.includes(c.exitKind) ? c.exitKind : 'door',
      obstacles: {
        rocks: clamp(c.obstacles?.rocks, 0, 30, 6), rubble: clamp(c.obstacles?.rubble, 0, 20, 4),
        holes: clamp(c.obstacles?.holes, 0, 12, 2), chasm: !!c.obstacles?.chasm, pillars: clamp(c.obstacles?.pillars, 0, 24, 0),
        ...(c.obstacles?.river ? { river: true } : {}),
      },
    } : {}),
  };
}

export const PRESET_ROOMS: RoomCard[] = [
  { type: 'room', title: 'Kobold den', size: [12, 12], theme: 'cave', night: false, exits: ['S', 'N'],
    creatures: [{ kind: 'kobold', count: 5, boss: false }, { kind: 'kobold', count: 1, boss: true, name: 'Kobold King' }],
    objects: [{ kind: 'chest', count: 1 }, { kind: 'mushroom', count: 4 }], clutter: 'some' },
  { type: 'room', title: 'Campfire ambush', size: [14, 11], theme: 'forest', night: true, exits: ['W', 'E'],
    creatures: [{ kind: 'kobold', count: 4, boss: false }],
    objects: [{ kind: 'campfire', count: 1 }, { kind: 'bush', count: 5 }], clutter: 'some' },
  { type: 'room', title: 'Slimy cellar', size: [10, 9], theme: 'dungeon', night: false, exits: ['S'],
    creatures: [{ kind: 'slime', count: 6, boss: false }, { kind: 'rat', count: 3, boss: false }],
    objects: [{ kind: 'barrel', count: 4 }, { kind: 'chest', count: 1 }, { kind: 'torch', count: 3 }], clutter: 'lots' },
  { type: 'room', title: 'Skeleton hall', size: [16, 10], theme: 'dungeon', night: false, exits: ['S', 'N', 'E'],
    creatures: [{ kind: 'skeleton', count: 4, boss: false }, { kind: 'bat', count: 3, boss: false }],
    objects: [{ kind: 'torch', count: 4 }, { kind: 'chest', count: 2 }], clutter: 'some' },
  { type: 'room', title: 'Smashing warehouse', size: [14, 11], theme: 'dungeon', night: false, exits: ['S'],
    creatures: [{ kind: 'rat', count: 4, boss: false }],
    objects: [{ kind: 'crate', count: 6 }, { kind: 'chest', count: 1 }, { kind: 'torch', count: 2 }], clutter: 'lots' },
  { type: 'room', title: 'The Plate Puzzle', size: [14, 10], theme: 'dungeon', night: false, exits: ['S'],
    creatures: [{ kind: 'rat', count: 2, boss: false }], objects: [{ kind: 'torch', count: 3 }], clutter: 'some',
    puzzle: { kind: 'plates', count: 2 }, traps: 2 },
  { type: 'room', title: 'The Lever Cave', size: [14, 11], theme: 'cave', night: false, exits: ['S'],
    creatures: [{ kind: 'bat', count: 3, boss: false }, { kind: 'mimic', count: 1, boss: false }], objects: [{ kind: 'mushroom', count: 3 }], clutter: 'some',
    puzzle: { kind: 'levers', count: 3 }, traps: 2 },
  { type: 'room', title: 'Push the Block', size: [13, 10], theme: 'dungeon', night: false, exits: ['S'],
    creatures: [], objects: [{ kind: 'torch', count: 2 }], clutter: 'some', puzzle: { kind: 'block', count: 1 }, traps: 1 },
  { type: 'room', title: 'Who Has the Key?', size: [13, 10], theme: 'forest', night: false, exits: ['S'],
    creatures: [{ kind: 'goblin', count: 2, boss: false }], objects: [{ kind: 'bush', count: 3 }], clutter: 'lots', puzzle: { kind: 'key', count: 1 }, traps: 2 },
  { type: 'room', title: 'Goblin picnic', size: [13, 10], theme: 'forest', night: false, exits: ['S'],
    creatures: [{ kind: 'goblin', count: 3, boss: false }, { kind: 'goblin', count: 1, boss: true, name: 'Big Greg' }],
    objects: [{ kind: 'chest', count: 1 }, { kind: 'bush', count: 3 }, { kind: 'barrel', count: 2 }], clutter: 'lots' },
];
