import type { HeroClass } from '../net/protocol';

export interface ClassInfo { name: string; blurb: string; buttons: string[]; hearts: number; }

export const CLASS_INFO: Record<HeroClass, ClassInfo> = {
  warrior: { name: 'Warrior', blurb: 'Big and bonky. Easiest!', buttons: ['Sword swing', 'Shield bash'], hearts: 6 },
  ranger:  { name: 'Ranger',  blurb: 'Zippy, shoots from far away.', buttons: ['Bow shot', 'Dash'], hearts: 4 },
  healer:  { name: 'Healer',  blurb: 'Keeps everyone bouncing.', buttons: ['Staff bonk', 'Heal friend', 'Bubble'], hearts: 4 },
  wizard:  { name: 'Wizard',  blurb: 'Lots of spells, few hearts.', buttons: ['Magic missile', 'Fireball', 'Frost puff', 'Blink'], hearts: 3 },
  paladin: { name: 'Paladin', blurb: 'Big, brash and SHINY. Protects friends.', buttons: ['Shining smite', 'Rally', 'Dazzle'], hearts: 7 },
  barbarian: { name: 'Barbarian', blurb: 'RAAAH! Goes berserk... then goes scrawny.', buttons: ['Axe chop', 'BERSERK!'], hearts: 6 },
  thief: { name: 'Thief', blurb: 'Sneaky! Finds traps, vanishes in smoke.', buttons: ['Quick stab', 'Vanish', 'Toss dagger'], hearts: 4 },
};

import type { HeroKind } from '../net/protocol';
export interface KindInfo { name: string; blurb: string; icon: string; }
export const KIND_INFO: Record<HeroKind, KindInfo> = {
  human:     { name: 'Human', blurb: 'Just a regular hero. Nothing wrong with that!', icon: '🙂' },
  halfling:  { name: 'Halfling', blurb: 'Small and clever. Spots traps and secrets, and gets a bit of luck.', icon: '🍄' },
  elf:       { name: 'Elf', blurb: 'Pointy ears, sharp eyes. Spots traps and runs a bit faster.', icon: '🧝' },
  orc:       { name: 'Orc', blurb: 'Big tusks, big heart. One extra heart. Townsfolk are a bit scared of you!', icon: '💪' },
  dragonkin: { name: 'Dragonkin', blurb: 'Scaly, with horns. Can turn into a BABY DRAGON that flies, chomps and breathes fire!', icon: '🐉' },
  mermaid:   { name: 'Mermaid', blurb: 'Has to flop around everywhere on land. Very slow. Very funny.', icon: '🧜' },
};

const SILLY_TABLES = [
  'The Soggy Boot Tavern', 'The Wobbly Goblin', 'The Snoring Dragon', 'The Cheese Wizard\'s Den',
  'The Grumpy Mushroom', 'The Dancing Kobold', 'The Bubbling Teapot', 'The Sleepy Troll Bridge',
];
export const sillyTableName = () => SILLY_TABLES[Math.floor(Math.random() * SILLY_TABLES.length)];

const SILLY_NAMES = ['Sir Wiggles', 'Pip', 'Bonkers', 'Zap', 'Captain Muffin', 'Moss', 'Twinkle', 'Grub', 'Noodle', 'Biscuit'];
export const sillyHeroName = () => SILLY_NAMES[Math.floor(Math.random() * SILLY_NAMES.length)];
