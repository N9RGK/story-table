// Built-in campaigns. A campaign is a list of chapters; each chapter is either narration the GM can read
// (and send to the table as a caption), a room to play, or a challenge the GM runs by talking.
// "The Missing Prince" is the first playtest campaign: a mix of smashing, fighting, talking and a twist.

import type { RoomCard, PropKind, Theme } from './cards';
import type { RoomMap, Thing } from './mapdef';
import type { GoalKind } from './quest';

export type Step =
  | { kind: 'say'; text: string }                                  // read aloud by the GM; tap to show it on every screen
  | { kind: 'room'; card: RoomCard; gm?: string }                  // a playable room, with a tip for the GM
  | { kind: 'challenge'; title: string; goal: string; need: number; ideas: string[]; win: string; lose: string; cast?: string }
  | { kind: 'choice'; prompt: string; options: { label: string; then: string }[] }
  | { kind: 'note'; text: string };                                // GM-only tip, never shown to kids

export interface Chapter { title: string; steps: Step[]; }
export interface Campaign { id: string; title: string; blurb: string; quest: string; questGoals?: { kind: GoalKind; text: string; at?: string }[]; chapters: Chapter[]; }

const room = (o: Partial<RoomCard> & Pick<RoomCard, 'title'>): RoomCard => ({
  type: 'room', size: [12, 10], theme: 'dungeon', night: false, exits: ['S'], creatures: [], objects: [], clutter: 'some', ...o,
});

/** A hand-drawn room for the story chapters (somewhere for the heroes to BE while the GM tells it).
 *  Tiles: . floor  # wall  O pit  R rock  = bridge  ~ water.   S start  D the way on (a door)
 *  Stuff: t torch  b barrel  p pot  c chest (coins)  B bush  f campfire
 *  People and words: letters a-z (not the ones above) are people, digits are signs, ! is a story spot:
 *  their words are in `say`. */
const PROP_CHAR: Record<string, PropKind> = { t: 'torch', b: 'barrel', p: 'pot', c: 'chest', B: 'bush', f: 'campfire' };
const drawn = (title: string, theme: Theme, rows: string[], say: Record<string, string>): RoomCard => {
  const w = rows[0].length, h = rows.length;
  const map: RoomMap = { v: 1, w, h, tiles: '', start: { x: 1, y: 1 }, exit: null, props: [], monsters: [], things: [], links: [] };
  let id = 1;
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    let tile = '.';
    if ('.#OR=~'.includes(ch)) tile = ch;
    else if (ch === 'S') map.start = { x, y };
    else if (ch === 'D') map.exit = { x, y, kind: 'door' };
    else if (PROP_CHAR[ch]) map.props.push({ kind: PROP_CHAR[ch], x, y, ...(ch === 'c' ? { loot: 'coins' as const } : {}) });
    else if (ch === '!') map.things.push({ id: id++, kind: 'story', x, y, text: say[ch], once: true } as Thing);
    else if (/[0-9]/.test(ch)) map.things.push({ id: id++, kind: 'sign', x, y, text: say[ch] } as Thing);
    else map.things.push({ id: id++, kind: 'npc', x, y, text: say[ch] || '...' } as Thing);
    map.tiles += tile;
  }));
  return { type: 'room', title, theme, night: false, size: [w, h], exits: [], creatures: [], objects: [], clutter: 'none', map };
};

const THRONE_ROOM = drawn('The Throne Room', 'dungeon', [
  '####################',
  '#t......pkqp......t#',
  '#..................#',
  '#..R....g..g....R..#',
  '#..................#',
  '#..R............R..#',
  '#..................#',
  '#..R....!.......R..#',
  '#..b............b..#',
  '#t.......S.......Dt#',
  '####################',
], {
  k: 'King Bumbleberry: "Heroes! My son, Prince Pip, has been carried off by KOBOLDS! Bring him home and you shall have a chest of gold. And a pie each."',
  q: 'Queen Clementine: "Pip is a good boy, really. He just likes adventures. Please be kind to him... and bring a spare sock."',
  g: 'Royal guard: "No running in the throne room. No smashing the royal pots. ...Oh, you already did."',
  '!': 'The royal trumpets go PARP! King Bumbleberry is pacing so fast his crown keeps falling off.',
});
const WOBBLY_BRIDGE = drawn('The Wobbly Bridge', 'mountain', [
  '##################',
  '#B......S.......B#',
  '#....1...........#',
  '#OOOOOOOO=OOOOOOO#',
  '#OOOOOOOO=OOOOOOO#',
  '#OOOOOOOO!OOOOOOO#',
  '#OOOOOOOO=OOOOOOO#',
  '#OOOOOOOO=OOOOOOO#',
  '#B..............B#',
  '#........D.......#',
  '##################',
], {
  '1': 'DANGER: Wobbly bridge. One hero at a time. Please do not jump. (Somebody has written "or DO" underneath.)',
  '!': 'Creeeak... a plank falls off. plip... plip... PLOP, far below. The bridge wobbles.',
});
const TROLL_BRIDGE = drawn('The Troll\'s Bridge', 'forest', [
  '##################',
  '#B......S.......B#',
  '#................#',
  '#.B.........B....#',
  '#.......y.z......#',
  '#~~~~~~~~=~~~~~~~#',
  '#~~~~~~~~=~~~~~~~#',
  '#~~~~~~~~=~~~~~~~#',
  '#.B.............B#',
  '#........D.......#',
  '##################',
], {
  y: 'The troll (in a dressing gown and fluffy slippers): "HALT! Nobody crosses my bridge without paying. One gold coin... or make me LAUGH."',
  z: 'A sign, held up by the troll: "TOLL: 1 gold OR 1 good joke. No refunds."',
});
const HOME_AGAIN = drawn('The Royal Feast', 'dungeon', [
  '####################',
  '#t......pkqp......t#',
  '#............r.....#',
  '#..c............c..#',
  '#.......bffb.......#',
  '#..c....bffb....c..#',
  '#..................#',
  '#..u............u..#',
  '#t.......S........t#',
  '####################',
], {
  k: 'King Bumbleberry: "You found him! You brought him home! A chest of gold for every hero, as promised. Go on, open them!"',
  q: 'Queen Clementine: "Thank you, heroes. Pip, you are grounded. ...After the feast."',
  r: 'Prince Pip: "Honestly, the kobolds were really nice. Can they come to the feast? They brought a bicycle bell."',
  u: 'A kobold (in its best hat): "Thank you for inviting us! We promise not to steal the spoons. Most of the spoons."',
});

export const MISSING_PRINCE: Campaign = {
  id: 'missing-prince',
  title: 'The Missing Prince',
  blurb: 'King Bumbleberry\'s son has been carried off by kobolds. Find Prince Pip and bring him home... if he wants to come.',
  quest: 'Find Prince Pip and bring him home',
  // Each goal waits in the room of its chapter (by the room's title), and ticks itself off there.
  questGoals: [
    { kind: 'find', text: 'kobold footprints', at: 'The Royal Pantry' },
    { kind: 'reach', text: 'the kobold cave door', at: 'The Together Gate' },
    { kind: 'rescue', text: 'Prince Pip', at: 'The Kobold King\'s Cave' },
    { kind: 'reach', text: 'the King and Queen', at: 'The Royal Feast' },
  ],
  chapters: [
    { title: '1. The Throne Room', steps: [
      { kind: 'say', text: 'The royal trumpets go PARP. King Bumbleberry is pacing so fast his crown keeps falling off. "Heroes! My son, Prince Pip, has been carried off by KOBOLDS!"' },
      { kind: 'say', text: '"They left this." He holds up a muddy drawing of a cave, a cage, and something that might be a crown. Or a sandwich. "Bring Pip home and you shall have a whole chest of gold. And a pie each."' },
      { kind: 'note', text: 'Let each kid say what their hero does when meeting the king (bow, wave, curtsy, steal a grape). If someone is rude to the king, the guards chase them around the throne room for a bit: it\'s funny, not a fight (yet).' },
      { kind: 'say', text: 'Quest: Find Prince Pip and bring him home!' },
      { kind: 'room', card: THRONE_ROOM, gm: 'No monsters: a place to meet the king. Kids walk up and press a button next to the King, the Queen or the guards to hear them talk. The door at the bottom right is the way out.' },
      { kind: 'note', text: 'Tap "Set the quest" at the top of the campaign: the quest scroll appears on every screen, with its steps. Tick steps off as they happen (each gives everyone a little experience).' },
    ] },
    { title: '2. Rats in the Royal Pantry', steps: [
      { kind: 'say', text: 'On your way out, the royal cook grabs your sleeve. "Please! Rats in the pantry! They\'ve eaten the jam, the cheese AND my shoes. Help me and I\'ll pack you snacks for the road."' },
      { kind: 'room', card: room({ title: 'The Royal Pantry', size: [12, 10], theme: 'dungeon', exits: ['S'], clutter: 'lots',
        creatures: [{ kind: 'rat', count: 6, boss: false }], objects: [{ kind: 'barrel', count: 3 }, { kind: 'torch', count: 2 }] }),
        gm: 'A practice room: lots to smash, easy fights. Let everyone learn their buttons and the emotes.' },
      { kind: 'say', text: 'The cook is SO happy she cries into her apron. She hands everyone a squashed sandwich. It\'s delicious. (Everyone is fully healed.)' },
    ] },
    { title: '3. The Wobbly Bridge', steps: [
      { kind: 'say', text: 'The road to the Kobold Hills crosses a deep gorge on a very old rope bridge. It sways. It creaks. A plank falls off and goes plip... plip... plop, far below.' },
      { kind: 'room', card: WOBBLY_BRIDGE, gm: 'Put them on the bridge, then run the challenge below while they stand there. (Fliers can just fly across: let them help the others!)' },
      { kind: 'challenge', title: 'Cross the Wobbly Bridge', goal: 'Get everyone across', need: 3,
        ideas: ['Hold hands and go slowly', 'Wizard floats people across', 'Ranger ties a safety rope', 'Warrior fixes the planks', 'Sing a calm song so nobody panics', 'Just run REALLY fast'],
        win: 'Everyone makes it across, and the bridge does a little victory wobble.',
        lose: 'SNAP! Everyone drops into the river, gets washed downstream, and climbs out soggy, with a fish in someone\'s hat. (Everyone loses a heart, but you\'re across.)' },
    ] },
    { title: '4. Campfire Ambush', steps: [
      { kind: 'say', text: 'Night falls. You make camp in the woods and toast the cook\'s sandwiches. Then... rustle. Rustle rustle. Little yellow eyes in the bushes.' },
      { kind: 'room', card: room({ title: 'Campfire Ambush', size: [14, 11], theme: 'forest', night: true, exits: ['W', 'E'], clutter: 'some',
        creatures: [{ kind: 'kobold', count: 4, boss: false }], objects: [{ kind: 'campfire', count: 1 }, { kind: 'bush', count: 5 }] }),
        gm: 'Kobold scouts. When they\'re beaten, one drops a scrap of paper.' },
      { kind: 'say', text: 'The scrap of paper says, in very bad writing: "BIG CAVE. PRINCE IN CAGE. KING SAYS: GET MORE SHINY."' },
    ] },
    { title: '5. Side quest: The Goblin Picnic', steps: [
      { kind: 'say', text: 'In a sunny meadow, four goblins are having a picnic. They have a checked blanket, tiny teacups, and a VERY big cake. The biggest goblin, Big Greg, waves at you.' },
      { kind: 'choice', prompt: 'What do the heroes do?', options: [
        { label: 'Say hello and join the picnic', then: 'The goblins are delighted. Over cake, Big Greg says the kobolds have been acting weird ever since their king found "a sparkly hat". He gives you a key: "Back door of kobold cave. Don\'t tell anyone." (Skip the fight; the party gets the Secret Key.)' },
        { label: 'Charge in and fight!', then: 'Big Greg drops his teacup. "RUDE!" Play the Goblin Picnic room. Afterwards, a goblin sulkily admits the kobold king found "a sparkly hat" and won\'t stop wearing it.' },
        { label: 'Sneak past', then: 'Run a quick challenge (need 2 successes). If it works, you overhear the goblins gossiping about the kobold king\'s "sparkly hat". If not, a goblin spots you and offers you cake anyway.' },
      ] },
      { kind: 'room', card: room({ title: 'Goblin Picnic', size: [13, 10], theme: 'forest', exits: ['S'], clutter: 'lots',
        creatures: [{ kind: 'goblin', count: 3, boss: false }, { kind: 'goblin', count: 1, boss: true, name: 'Big Greg' }],
        objects: [{ kind: 'chest', count: 1 }, { kind: 'bush', count: 3 }] }),
        gm: 'Only if they chose to fight.' },
    ] },
    { title: '6. The Troll Under the Bridge', steps: [
      { kind: 'say', text: 'The path to the Kobold Hills crosses one more bridge. Under it lives a troll in a dressing gown and fluffy slippers. "HALT!" he booms. "Nobody crosses my bridge without paying. One gold coin... or make me laugh."' },
      { kind: 'room', card: TROLL_BRIDGE, gm: 'The troll stands by his bridge. Kids can talk to him; then run the challenge below (the dance emote is great here).' },
      { kind: 'challenge', title: 'Make the Troll Laugh', goal: 'Three good laughs', need: 3, cast: 'troll',
        ideas: ['Tell a joke', 'Do a silly dance (use the dance emote!)', 'Pull a funny face', 'Tickle him (risky)', 'Pay him in buttons'],
        win: 'The troll laughs so hard he falls in the river. "Go on, go on," he giggles, "you\'ve earned it."',
        lose: 'The troll is not amused. Everyone pays one gold coin. He gives you a receipt.' },
    ] },
    { title: '7. The Slimy Back Door', steps: [
      { kind: 'say', text: 'At the bottom of the Kobold Hills is a small, slimy door. (If you have the goblins\' Secret Key, it opens with a click. If not, someone has to squeeze through the cat flap.)' },
      { kind: 'room', card: room({ title: 'The Slimy Cellar', size: [12, 9], theme: 'dungeon', exits: ['S'], clutter: 'lots',
        creatures: [{ kind: 'slime', count: 4, boss: false }, { kind: 'bat', count: 2, boss: false }, { kind: 'mimic', count: 1, boss: false }],
        objects: [{ kind: 'torch', count: 3 }], puzzle: { kind: 'key', count: 1 }, traps: 2 }),
        gm: 'A locked gate, and the key is hidden in one of the pots (unless they brought the goblins\' Secret Key: if so, give them a key with Rewards → Give). Watch out for the two click-traps, and the "chest" that isn\'t a chest.' },
      { kind: 'say', text: 'Deeper in, a big iron gate blocks the tunnel. On the floor in front of it are two big stone plates, and carved above the gate: "TOGETHER".' },
      { kind: 'room', card: room({ title: 'The Together Gate', size: [14, 10], theme: 'cave', exits: ['S'], clutter: 'some',
        creatures: [{ kind: 'kobold', count: 2, boss: false }], objects: [{ kind: 'mushroom', count: 3 }], puzzle: { kind: 'plates', count: 2 }, traps: 1 }),
        gm: 'Two heroes must stand on the two plates at the same time. If they\'re stuck, hint ("TOGETHER..."), or use 🔓 Open the gate.' },
    ] },
    { title: '8. The Kobold King', steps: [
      { kind: 'say', text: 'The biggest cave is full of shiny junk: spoons, buttons, a bicycle bell. On a throne made of pots sits the Kobold King, wearing a crown that glows a sneaky purple. In a cage behind him... Prince Pip.' },
      { kind: 'room', card: room({ title: 'The Kobold King\'s Cave', size: [14, 12], theme: 'cave', exits: ['S', 'N'], clutter: 'some',
        creatures: [{ kind: 'kobold', count: 5, boss: false }, { kind: 'kobold', count: 1, boss: true, name: 'Kobold King' }],
        objects: [{ kind: 'chest', count: 2 }, { kind: 'mushroom', count: 4 }] }),
        gm: 'The boss fight. When the king is beaten, his glowing crown pops off and rolls away.' },
      { kind: 'say', text: 'The crown pops off and rolls away, fizzing. The Kobold King blinks. "Huh? Where am I? Why am I wearing a bicycle bell?" He was being CONTROLLED! The crown has a tag inside: "Property of Grizelda the Grumpy Wizard. If found, please return to the tower."' },
    ] },
    { title: '9. The Twist: Pip Doesn\'t Want to Go', steps: [
      { kind: 'note', text: 'This happens right where they are: stay in the Kobold King\'s Cave from chapter 8 (don\'t end the room).' },
      { kind: 'say', text: 'You open the cage. Prince Pip folds his arms. "I\'m not going home. Here I\'m the Kobold Prince! I get to eat with my hands and nobody makes me wear itchy tights."' },
      { kind: 'challenge', title: 'Convince Prince Pip', goal: 'Three good reasons', need: 3,
        ideas: ['Your dad misses you', 'There\'s pie at home', 'Bring the kobolds with you!', 'You can still be a little bit wild', 'Promise to talk to the king about the tights'],
        win: 'Pip grins. "Okay. But the kobolds come too." The kobolds cheer.',
        lose: 'Pip runs around the cave and has to be caught (a little chase), then gives up, giggling, and comes along.' },
    ] },
    { title: '10. Home Again', steps: [
      { kind: 'say', text: 'Back at the castle, King Bumbleberry hugs Pip so hard his crown falls off again. The kobolds are invited to a feast. Someone brings the bicycle bell.' },
      { kind: 'room', card: HOME_AGAIN, gm: 'The feast! No monsters. A chest of gold for every hero (up to 4 chests: add more with Rewards if needed), and the King, Queen, Pip and kobolds to talk to.' },
      { kind: 'say', text: 'Everyone gets a chest of gold, a pie, and the title "Friend of the Kingdom". Everybody levels up! (Use the dance emote!)' },
      { kind: 'note', text: 'Hook for next time: the purple crown is missing from the royal treasury. And far away, in a tall crooked tower, Grizelda the Grumpy Wizard taps her fingers...' },
    ] },
  ],
};

export const CAMPAIGNS: Campaign[] = [MISSING_PRINCE];
