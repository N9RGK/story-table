# Story Table

A silly tabletop adventure party game for games.julicher.net: the Game Master tells the story, the kids
play it on their tablets. See [PLAN.md](PLAN.md) for the design and milestones, [PLAYTEST.md](PLAYTEST.md) for playtesting, [TESTING.md](TESTING.md) for tests and robots, and [MAINTAINING.md](MAINTAINING.md) for building and releasing.

## Status: milestones 0, 1, 2, voice/sound, challenges/dice, levels/gear, quests/puzzles/traps, more heroes, the isometric HD look, and a first pass at procedural dungeons done

The look: a Diablo-style isometric view drawn in code at full screen resolution (up to 4K), made for gaming PCs. Dungeons: the GM builds one (theme + length), the party explores big generated chunks with fog of war and a mini-map, and at each door or stairs the GM can change what's next (PLAN.md section 10a).

Screenshots without a network: `node tools/shot/build.mjs`, serve `test/.out/shot/` and open `harness.html?room=3` (add `&night=1`, `&kid=1`), or a dungeon chunk with `harness.html?chunk=chasm&theme=cave&seed=4`.

- Browsable list of open tables (auto-refreshing), or join with a 6-letter code
- Hero maker: name (with silly-name dice), 4 classes, 8 colours, saved on the device
- GM opens a table (public or code-only), sees the party, removes heroes, lets new heroes in or not,
  says captions to the table
- Network stability: seats are kept by hero, kids rejoin automatically after a dropped connection, and if
  the GM's connection drops the GM reopens the table and the kids find it again by its table id;
  heartbeat keeps quiet tables alive; every message is validated
- Rooms (milestone 1): the GM starts a room from 5 presets or a hand-written room card (JSON). Every device
  builds the same room from the card and a seed (3 themes: dungeon, cave, forest; night lighting; props;
  6 monster types, bosses with crowns and names). The GM's device runs the game at 20 ticks a second (on a
  worker clock that keeps going in a background tab) and sends positions to the kids. Kids move with the
  keyboard (WASD/arrows, space to wave) or a touch joystick, see their own hero move instantly, and see
  everyone else smoothly. Bump a chest to open it (it burps). Kids who rejoin mid-room land straight in it.
- Fighting and smashing (milestone 2): every class has its 2 to 4 big buttons (Warrior: sword, shield bash;
  Ranger: bow, dash; Healer: bonk, heal friends, bubble; Wizard: magic missile, fireball, frost puff, blink),
  with kid-friendly auto-aim and cooldown dials. Monsters chase, wind up (a red flash and a "!"), and hit;
  bosses are tougher and splash. Hearts; at zero you become a little ghost until a friend stands next to
  you (or everyone bounces back if the whole party is ghosts). Barrels, crates, pots and bushes smash into
  coin fountains that fly to you; sometimes a tiny goblin runs out, a chicken, or a jackpot. Shared loot
  (set when opening a table) splits gold between everyone; smash and bonk counts are kept for bragging
  in the "Room cleared!" tally. Emotes: wave, cheer, dance, jump (1-4 or the 😀 button). The GM can
  revive everyone. Keys: arrows/WASD move, Space/J first button, K, L, I the others.
- Voice and sound: the game reads its words aloud with the browser's built-in speech (GM captions,
  welcomes, hero choices, ghosts, treasure, "Room cleared!" and who smashed most; hold any button to hear
  its name), and every action has a synthesised sound effect (no sound files). The 🔊 button sets read
  aloud, sounds, voice, speed and volume per device; reading aloud is off by default on the GM's device.
- The Missing Prince: a 10-chapter playtest campaign on the GM screen.
- Story challenges and dice: the GM starts a challenge (or taps "Start this challenge" in the campaign),
  passes the spotlight, picks easy (6+), tricky (10+) or wild (15+), adds +2 for a clever or funny idea, and
  a big d20 tumbles on every screen and is read aloud. Stars for successes, splashes for misses; 3 misses
  and something silly happens. "Try anything" is a single roll for any wild idea. A 20 always works, a 1
  always goes silly.
- Levels and gear: experience comes automatically (monsters, smashing, chests, rooms cleared, good rolls),
  shared with catch-up, and the GM can give XP, level someone up, or give any item. Level-ups are big and
  class-flavoured (wizard fireworks, the ranger's hawk doing victory loops, the warrior's thunderclap and
  grow, the healer's hearts and flowers), then the kid picks one of three rewards. Gear in five slots (hat,
  shirt, shoes, weapon, trinket), every piece with a flavourful name, a spoken description, a big reveal
  and a visible change on the sprite; some gear adds its own button (Stomp, Ring of Fire, Moonbeam,
  Squeak, Whirl). A small pocket (rope, apple, key, mouse in a box...) with two things packed when making
  a hero; eat food, hold things up for the GM, give anything to a friend. The Ranger's hawk circles,
  perches and dive-pecks. Hidden karma helps kids after a rough patch (and nudges the other way after
  mean behaviour the GM marks), and the GM's party cards count each kid's big moments and setbacks.
  Progress is saved on each kid's device and carried to any table.
- Quests, puzzles and traps: the GM sets a quest (or taps "Set the quest" in the campaign) and a scroll
  appears on every kid's screen, read aloud on tap, with steps to tick off and a gentle reminder every few
  minutes. Puzzle rooms put a gate across the far end with treasure behind it: stand on all the plates
  together, whack every lever, push the block onto the plate, or find the key hidden in a pot and bump the
  locked gate (the GM can always open it). Hidden traps go *click*, an "uh-oh" pops up, then spikes, an
  ice block (mash buttons or get a friend to whack you free), a lightning bolt (skeleton flash, a pile of
  ash, then "*cough cough*, *dusts off*") or a bucket of slime. Mimics pretend to be chests until you get
  close, and drop treasure. Little critters: a puddle that grows an eye stalk and blinks, a rat peeking
  out of a mouse hole, torches that sneeze. Four new puzzle rooms, and The Missing Prince now has a key
  gate with a mimic and a "TOGETHER" plate gate.
- More heroes: the Paladin (big, brash and shiny: smite, Rally shields friends, Dazzle stuns), the
  Barbarian (axe chop, BERSERK: huge, red and steaming for a few seconds, then scrawny and puffed out) and
  the Thief (quick stab, Vanish in smoke so monsters lose you, disarms traps instead of setting them off,
  and a Pickpocket button only if the GM allows stealing; otherwise a thrown dagger). Kinds, separate from
  class: human, halfling (+1 luck, spots traps, fiddles with a ring and vanishes when idle), elf (spots
  traps, a bit faster), orc (+1 heart), dragonkin (fire-breath button) and mermaid (flops slowly on land;
  off unless the GM allows it). The GM chooses which classes and kinds are allowed at the table, whether
  thieves can steal, and whether the Paladin, Barbarian and Dragonkin must be unlocked by having a hero at
  level 5. Every class and kind does silly things when left standing around.

## Playtest at home

On the computer that will run the table (a Mac or PC on the same Wi-Fi as the tablets):

```sh
cd story-table
rm -rf node_modules && npm install      # first time on this computer
npm run playtest
```

It builds the game, starts the relay and the preview server, and prints two addresses: one for this
computer, and one (`http://<this computer's address>:8080/play/story-table/`) to type into each tablet's
browser. The GM opens the table on any device; kids tap the table in the list. Leave the terminal running
during play; Ctrl+C stops it. It needs your brother's julicher-games repo next to this folder (the script
says how to get it if it's missing).

## Build and run

Needs Node.js 22+ and a checkout of julicher-games next to this folder for the relay and preview server.

```sh
npm install
node build.mjs                                   # dist/ (protocol "dev")
(cd ../julicher-games/relay && npm install && npm start) &
node ../julicher-games/tools/preview.mjs dist story-table   # http://localhost:8080/play/story-table/
node test/run.mjs                                # network test against the local relay
npx tsc -p .                                     # type check
```

Release build: `VER=1 node build.mjs --zip` gives `story-table-web.zip` with `index.html` at the top.
