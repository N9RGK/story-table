// Hero progress: experience, levels, upgrade picks, gear, hats and pets.
// Everything a hero carries between sessions lives in HeroProgress, saved on the kid's own device too,
// so they can bring their hero to any table.

import type { HeroClass } from '../net/protocol';

// ------------------------------------------------------------------ items

// Kept to a few slots so it stays simple: hat, shirt (armour, capes, shoulder pads), shoes, weapon, and a trinket.
export const SLOTS = ['hat', 'shirt', 'shoes', 'weapon', 'trinket'] as const;
export type Slot = typeof SLOTS[number];

export interface Stats { hearts: number; power: number; speed: number; haste: number; luck: number; regen: number; sneak: number; }
export const NO_STATS: Stats = { hearts: 0, power: 0, speed: 0, haste: 0, luck: 0, regen: 0, sneak: 0 };

/** Some gear gives an extra button. Cooldowns are here so they're easy to tune in playtesting. */
export interface GearPower { id: 'stomp' | 'flamering' | 'moonshot' | 'squeak' | 'whirl' | 'fly'; name: string; icon: string; cd: number; }
export interface Item { id: string; name: string; slot: Slot; icon: string; says: string; stats: Partial<Stats>; color: string; rare?: boolean; power?: GearPower; }
const I = (id: string, name: string, slot: Slot, icon: string, color: string, says: string, stats: Partial<Stats>, rare = false, power?: GearPower): Item =>
  ({ id, name, slot, icon, color, says, stats, rare, power });

export const ITEMS: Item[] = [
  // Silly hats.
  I('propeller', 'Whirly Propeller Beanie', 'hat', '🧢', '#4a8cf0', 'Whirrrr! You zoom along, and get a WHIRL button to spin through monsters.', { speed: 0.1 }, false,
    { id: 'whirl', name: 'Whirl', icon: '🌀', cd: 4 }),
  I('chef', 'Puffy Chef\'s Hat', 'hat', '👨‍🍳', '#ffffff', 'It smells of fresh bread. Every now and then, a heart comes back.', { regen: 1 }),
  I('cone', 'Traffic Cone of Confusion', 'hat', '🚧', '#ff8a3c', 'It\'s a hat now. Monsters are VERY confused. One more heart.', { hearts: 1 }),
  I('crown', 'Giant Shiny Crown', 'hat', '👑', '#f2c14e', 'Enormous, golden and dazzling. It does absolutely nothing else. Perfect.', {}, true),
  I('viking', 'Horned Viking Helmet', 'hat', '🪖', '#cfd6e0', 'Big curly horns! You feel brave. One more heart.', { hearts: 1 }),
  I('partyhat', 'Sparkly Party Hat', 'hat', '🥳', '#ff8fd8', 'Every day is a party! Your dice feel luckier.', { luck: 1 }),
  I('froghat', 'Hoppy Frog Hat', 'hat', '🐸', '#5ec45a', 'Ribbit! It blinks at people. Your buttons come back quicker.', { haste: 1 }),
  // Shirts: armour, shoulder pads and capes, all big and easy to see.
  I('pads', 'ENORMOUS Shoulder Pads', 'shirt', '🛡️', '#a9b4c4', 'So big you can hardly fit through doors. One more heart.', { hearts: 1 }),
  I('spiky', 'Spiky Hedgehog Pads', 'shirt', '🦔', '#6b6980', 'Pointy, prickly, and very cool. You hit harder.', { power: 1 }),
  I('golden-pads', 'Gleaming Golden Pauldrons', 'shirt', '✨', '#f2c14e', 'They shine like two little suns. Two more hearts.', { hearts: 2 }, true),
  I('red-cape', 'Swooshy Hero Cape', 'shirt', '🦸', '#e8484f', 'It flaps dramatically even when there\'s no wind. You run faster.', { speed: 0.1 }),
  I('star-cape', 'Cape of the Night Sky', 'shirt', '🌌', '#4b3a9e', 'Tiny stars twinkle in it. Your dice feel luckier.', { luck: 1 }),
  I('royal-cape', 'Royal Velvet Cape', 'shirt', '🟣', '#9b62e0', 'Purple, fluffy, and fit for a king. Quicker buttons.', { haste: 1 }, true),
  I('rags', 'Tattered Smelly Rags', 'shirt', '🧥', '#8a7a62', 'Holey, patched and a bit stinky. Monsters don\'t notice you as quickly.', { sneak: 1 }),
  I('knight-shirt', 'Clinky Chainmail Shirt', 'shirt', '🦺', '#cfd6e0', 'Jingle jangle! One more heart.', { hearts: 1 }),
  // Weapons (a glow on whatever you carry).
  I('glow', 'Moonbeam Glow', 'weapon', '🌙', '#7fe6ff', 'Your weapon glows silvery blue, like moonlight. You hit harder, and get a MOONBEAM button.', { power: 1 }, false,
    { id: 'moonshot', name: 'Moonbeam', icon: '🌙', cd: 3 }),
  I('fire-glow', 'Dragon-Fire Flames', 'weapon', '🔥', '#ff7a2f', 'Your weapon bursts into roaring dragon fire! You hit harder, and get a FIRE RING button.', { power: 1 }, true,
    { id: 'flamering', name: 'Ring of Fire', icon: '🔥', cd: 9 }),
  // Shoes.
  I('sparkle-boots', 'Shiny Dancing Shoes', 'shoes', '👠', '#ff8fd8', 'Twinkle twinkle! They make you want to dance. You run faster.', { speed: 0.12 }),
  I('bouncy-boots', 'Boing-Boing Boots', 'shoes', '🥾', '#5ec45a', 'Springs in the soles! Boing! Quicker buttons.', { haste: 1 }),
  I('fluffy-slippers', 'Fluffy Bunny Slippers', 'shoes', '🐰', '#ffffff', 'Silent, soft and floppy-eared. Monsters don\'t hear you coming.', { sneak: 1 }),
  I('iron-boots', 'Stomping Iron Boots', 'shoes', '🥾', '#a9b4c4', 'STOMP. STOMP. CLANK. Gives you a STOMP button that knocks back and dazes monsters around you!', { hearts: 1 }, false,
    { id: 'stomp', name: 'Stomp', icon: '🦶', cd: 5 }),
  // Trinkets: anything at all.
  I('lucky-ring', 'Four-Leaf Clover Ring', 'trinket', '🍀', '#5ec45a', 'A tiny clover is trapped inside. Luckier dice!', { luck: 1 }),
  I('heart-necklace', 'Beating Heart Locket', 'trinket', '💗', '#ff6b8a', 'It goes thump-thump, softly. Now and then, a heart comes back.', { regen: 1 }),
  I('rubber-duck', 'Rubber Duck of Power', 'trinket', '🦆', '#f6d34a', 'SQUEAK. Gives you a SQUEAK button: monsters get such a fright they run away for a moment!', {}, false,
    { id: 'squeak', name: 'Squeak', icon: '🦆', cd: 8 }),
  I('pocket-watch', 'Wizard\'s Pocket Watch', 'trinket', '⏱️', '#cfd6e0', 'Its hands spin backwards. Tick tock, quicker buttons.', { haste: 1 }),
  I('star-shard', 'Piece of a Fallen Star', 'trinket', '⭐', '#ffe066', 'Warm, glowing, and humming a tune. Two more hearts.', { hearts: 2 }, true),
  I('invis-ring', 'Ring of Nearly Invisible', 'trinket', '👻', '#bfe3ff', 'You go a bit see-through. Monsters take longer to notice you.', { sneak: 1 }, true),
  // Things to fly on: a FLY button, to soar over pits, rivers and the sky between cloud islands.
  I('flying-broom', 'Flying Broom', 'trinket', '🧹', '#c99a5e', 'Hop on and FLY! Soar over pits, rivers and the sky between islands.', {}, true,
    { id: 'fly', name: 'Fly', icon: '🧹', cd: 1 }),
  I('magic-carpet', 'Magic Carpet', 'trinket', '🧞', '#b04ad8', 'A carpet that floats! Get a FLY button to sail over pits, rivers and sky.', {}, true,
    { id: 'fly', name: 'Fly', icon: '🧞', cd: 1 }),
];
export const ITEM = new Map(ITEMS.map(i => [i.id, i]));
export const itemName = (id: string) => ITEM.get(id)?.name || POCKET.get(id)?.name || id;
export const itemIcon = (id: string) => ITEM.get(id)?.icon || POCKET.get(id)?.icon || '❓';

/** A random item: rare ones are rarer. */
export function randomItem(r: () => number): Item {
  const pool = ITEMS.flatMap(i => (i.rare ? [i] : [i, i, i]));
  return pool[Math.floor(r() * pool.length)];
}

// ------------------------------------------------------------------ pocket items (a tiny inventory)
// Not gear: things you find or pack, to use in puzzles and challenges ("Did anyone bring a rope?"),
// to eat, or to give to a friend. Kept to 6 so there's nothing to manage.

export const POCKET_SIZE = 6;
export interface PocketItem { id: string; name: string; icon: string; says: string; eat?: number; }
export const POCKET_ITEMS: PocketItem[] = [
  { id: 'rope', name: 'Rope', icon: '🪢', says: 'A long, strong rope. Good for climbing and tying things.' },
  { id: 'apple', name: 'Apple', icon: '🍎', says: 'Crunchy! Eat it to get a heart back.', eat: 1 },
  { id: 'cheese', name: 'Smelly Cheese', icon: '🧀', says: 'Very smelly. Rats love it. Or eat it for a heart.', eat: 1 },
  { id: 'cookie', name: 'Giant Cookie', icon: '🍪', says: 'Eat it to get two hearts back!', eat: 2 },
  { id: 'mouse', name: 'Mouse in a Box', icon: '🐭', says: 'A small, brave mouse. Fits through tiny holes.' },
  { id: 'torch', name: 'Torch', icon: '🔦', says: 'Lights up dark places.' },
  { id: 'chalk', name: 'Chalk', icon: '🖍️', says: 'For drawing arrows so you don\'t get lost. Or silly faces.' },
  { id: 'whistle', name: 'Whistle', icon: '📯', says: 'Very loud. Animals come running. So do guards.' },
  { id: 'mirror', name: 'Little Mirror', icon: '🪞', says: 'Look around corners. Bounce light. Admire yourself.' },
  { id: 'key', name: 'Old Key', icon: '🗝️', says: 'An old key. It must open something.' },
  { id: 'gold-key', name: 'Golden Key', icon: '🔑', says: 'A golden key! It must open something important.' },
  { id: 'map', name: 'Scrap of Map', icon: '🗺️', says: 'Part of a map. X marks... something.' },
  { id: 'feather', name: 'Tickly Feather', icon: '🪶', says: 'Very tickly. Good for trolls.' },
  { id: 'egg', name: 'Speckled Egg', icon: '🥚', says: 'It wobbles. Something is inside!' },
];
export const POCKET = new Map(POCKET_ITEMS.map(i => [i.id, i]));
/** What a kid can pack when making a hero (pick two). */
export const PACKABLE = ['rope', 'apple', 'mouse', 'torch', 'chalk', 'whistle', 'mirror', 'cheese'];

// ------------------------------------------------------------------ pets

export const PETS = ['hawk'] as const;
export type PetKind = typeof PETS[number];

// ------------------------------------------------------------------ levels and upgrades

export const MAX_LEVEL = 20;
/** Total experience needed to reach a level (level 1 = 0). */
export const xpForLevel = (level: number) => 50 * (level - 1) * level / 2;
export function levelForXp(xp: number) { let l = 1; while (l < MAX_LEVEL && xp >= xpForLevel(l + 1)) l++; return l; }

export interface Upgrade { id: string; name: string; icon: string; says: string; stats: Partial<Stats>; }
export const UPGRADES: Upgrade[] = [
  { id: 'heart', name: 'Another heart', icon: '❤️', says: 'One more heart, forever!', stats: { hearts: 1 } },
  { id: 'power', name: 'Stronger hits', icon: '💪', says: 'Your hits get stronger!', stats: { power: 1 } },
  { id: 'haste', name: 'Quicker buttons', icon: '⚡', says: 'Your buttons come back quicker!', stats: { haste: 1 } },
  { id: 'luck', name: 'Lucky dice', icon: '🍀', says: 'Your dice rolls get a little luckier!', stats: { luck: 1 } },
  { id: 'speed', name: 'Zoomy feet', icon: '👟', says: 'You run faster!', stats: { speed: 0.1 } },
  { id: 'regen', name: 'Healing sprout', icon: '🌱', says: 'Your hearts slowly grow back by themselves!', stats: { regen: 1 } },
  { id: 'sneak', name: 'Sneaky steps', icon: '🐾', says: 'Monsters notice you later. Shhh!', stats: { sneak: 1 } },
  { id: 'lion', name: 'Lion heart', icon: '🦁', says: 'Brave and tough: a heart, and a little healing too!', stats: { hearts: 1, regen: 0.5 } },
  { id: 'mighty', name: 'Mighty muscles', icon: '🔨', says: 'Huge hits! (You\'re a tiny bit slower.)', stats: { power: 1.5, speed: -0.05 } },
  { id: 'whirl', name: 'Whirlwind', icon: '🌪️', says: 'Quick buttons AND quick feet!', stats: { haste: 0.6, speed: 0.06 } },
  { id: 'clover', name: 'Four-leaf clover', icon: '☘️', says: 'Luck and a spring in your step!', stats: { luck: 1, speed: 0.04 } },
];
export const UPGRADE = new Map(UPGRADES.map(u => [u.id, u]));

/** How many rewards to choose from at a level: four, and five on every fifth level. */
export const choiceCount = (level: number) => (level % 5 === 0 ? 5 : 4);
/** The choices for a level-up, different each level but the same on every device. */
export function upgradeChoices(level: number, heroId: string): Upgrade[] {
  let h = level * 7919;
  for (const ch of heroId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const list = [...UPGRADES];
  const out: Upgrade[] = [];
  while (out.length < Math.min(list.length + out.length, choiceCount(level))) { out.push(list.splice(h % list.length, 1)[0]); h = (h * 1103515245 + 12345) >>> 0; }
  return out;
}

// ------------------------------------------------------------------ the saved progress

export interface HeroProgress {
  xp: number;
  picks: string[];                       // upgrade ids, one per level after the first
  gear: Partial<Record<Slot, string>>;   // item ids worn
  bag: string[];                         // gear item ids carried
  pocket: string[];                      // pocket item ids (rope, apple, key...)
  pet?: PetKind;
}
export const newProgress = (cls: HeroClass): HeroProgress => ({ xp: 0, picks: [], gear: {}, bag: [], pocket: [], pet: cls === 'ranger' ? 'hawk' : undefined });

export function checkProgress(p: any, cls: HeroClass): HeroProgress {
  const out = newProgress(cls);
  if (!p || typeof p !== 'object') return out;
  if (Number.isInteger(p.xp) && p.xp >= 0) out.xp = Math.min(p.xp, xpForLevel(MAX_LEVEL));
  const level = levelForXp(out.xp);
  if (Array.isArray(p.picks)) out.picks = p.picks.filter((x: any) => UPGRADE.has(x)).slice(0, level - 1);
  if (p.gear && typeof p.gear === 'object') for (const s of SLOTS) { const it = ITEM.get(p.gear[s]); if (it && it.slot === s) out.gear[s] = it.id; }
  if (Array.isArray(p.bag)) out.bag = p.bag.filter((x: any) => ITEM.has(x)).slice(0, 12);
  if (Array.isArray(p.pocket)) out.pocket = p.pocket.filter((x: any) => POCKET.has(x)).slice(0, POCKET_SIZE);
  if (cls === 'ranger') out.pet = 'hawk';
  return out;
}

/** The extra buttons a hero's gear gives (at most two). */
export function gearPowers(p: HeroProgress): GearPower[] {
  return SLOTS.map(s => p.gear[s] && ITEM.get(p.gear[s]!)?.power).filter((x): x is GearPower => !!x).slice(0, 2);
}

export function statsOf(p: HeroProgress): Stats {
  const s = { ...NO_STATS };
  const add = (st: Partial<Stats>) => { for (const k of Object.keys(st) as (keyof Stats)[]) s[k] += st[k] || 0; };
  for (const id of p.picks) { const u = UPGRADE.get(id); if (u) add(u.stats); }
  for (const id of Object.values(p.gear)) { const it = ITEM.get(id!); if (it) add(it.stats); }
  return s;
}

export const pendingPicks = (p: HeroProgress) => Math.max(0, levelForXp(p.xp) - 1 - p.picks.length);

/** Puts gear on (if the slot is free) or in the bag; pocket items go in the pocket. */
export function giveItem(p: HeroProgress, id: string): 'worn' | 'bag' | 'pocket' | 'full' {
  if (POCKET.has(id)) { if (p.pocket.length >= POCKET_SIZE) return 'full'; p.pocket.push(id); return 'pocket'; }
  const it = ITEM.get(id);
  if (!it) return 'full';
  if (!p.gear[it.slot]) { p.gear[it.slot] = id; return 'worn'; }
  if (p.bag.length >= 12) return 'full';
  p.bag.push(id);
  return 'bag';
}

/** Takes an item off a hero (from the bag, or worn) to give to a friend. Returns the item id, or null. */
export function takeItem(p: HeroProgress, from: { bag?: number; slot?: Slot; pocket?: number }): string | null {
  if (from.slot && p.gear[from.slot]) { const id = p.gear[from.slot]!; delete p.gear[from.slot]; return id; }
  if (from.pocket !== undefined && Number.isInteger(from.pocket) && from.pocket >= 0 && from.pocket < p.pocket.length) return p.pocket.splice(from.pocket, 1)[0];
  if (from.bag !== undefined && Number.isInteger(from.bag) && from.bag >= 0 && from.bag < p.bag.length) return p.bag.splice(from.bag, 1)[0];
  return null;
}

/** Swaps an item from the bag onto the hero (what was worn goes into the bag). */
export function wear(p: HeroProgress, bagIndex: number) {
  const id = p.bag[bagIndex];
  const it = id && ITEM.get(id);
  if (!it) return false;
  p.bag.splice(bagIndex, 1);
  const old = p.gear[it.slot];
  p.gear[it.slot] = id;
  if (old) p.bag.push(old);
  return true;
}
