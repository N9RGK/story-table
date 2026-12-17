import type { HeroClass } from '../net/protocol';

export interface ClassInfo { name: string; blurb: string; buttons: string[]; hearts: number; }

export const CLASS_INFO: Record<HeroClass, ClassInfo> = {
  warrior: { name: 'Warrior', blurb: 'Big and bonky. Easiest!', buttons: ['Sword swing', 'Shield bash'], hearts: 6 },
  ranger:  { name: 'Ranger',  blurb: 'Zippy, shoots from far away.', buttons: ['Bow shot', 'Dash'], hearts: 4 },
  healer:  { name: 'Healer',  blurb: 'Keeps everyone bouncing.', buttons: ['Staff bonk', 'Heal friend', 'Bubble'], hearts: 4 },
  wizard:  { name: 'Wizard',  blurb: 'Lots of spells, few hearts.', buttons: ['Magic missile', 'Fireball', 'Frost puff', 'Blink'], hearts: 3 },
};

const SILLY_TABLES = [
  'The Soggy Boot Tavern', 'The Wobbly Goblin', 'The Snoring Dragon', 'The Cheese Wizard\'s Den',
  'The Grumpy Mushroom', 'The Dancing Kobold', 'The Bubbling Teapot', 'The Sleepy Troll Bridge',
];
export const sillyTableName = () => SILLY_TABLES[Math.floor(Math.random() * SILLY_TABLES.length)];

const SILLY_NAMES = ['Sir Wiggles', 'Pip', 'Bonkers', 'Zap', 'Captain Muffin', 'Moss', 'Twinkle', 'Grub', 'Noodle', 'Biscuit'];
export const sillyHeroName = () => SILLY_NAMES[Math.floor(Math.random() * SILLY_NAMES.length)];
