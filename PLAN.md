# Story Table: planning doc

*Working title. A kids' tabletop adventure game for games.julicher.net, where the GM narrates and the world
builds itself.*

Status: milestones 0, 1, 2, 2e (voice and sound) 2f (challenges and dice) 2b (levels, gear, hats, the hawk) 2d (quests, puzzles, traps) and 2h (more heroes) built · Last updated 2026-12-17

---

## 1. The idea in one paragraph

A grown-up GM runs a pen-and-paper style adventure for kids around a table. As the GM talks, a GM-only app
listens, turns the narration into small **cards** (a room, a journey, an item, a creature), and shows each
one for a quick confirm. On confirm, every kid's tablet or computer shows it: a short animation of the party
crossing a river, or a little battle map where they all grab their devices and fight kobolds with swords and
fireballs in real time. Everything confirmed is saved into a **campaign**, which doubles as a storybook of
what happened and can be replayed later, with or without the GM.

## 2. Who uses it

| Role | Device | What they do |
|---|---|---|
| **GM** (parent, aunt, uncle) | Laptop or tablet, with mic | Preps rooms during the week, narrates live, confirms cards, hosts the online room |
| **Kids** (players) | Tablet, phone or computer | Join with a code, control one simple character, play the rooms and fights |
| **Kid GM** (later) | Any device | Replays a saved campaign: picks the next room from a list and hits go, no AI |

Target age: playable by a 5 or 6 year old, still fun for teens. Every action must work by touch.

## 2a. The feel: a party game

This is a **party game first**: maximum fun, never a slog. A high silliness coefficient throughout.

- **Short and punchy.** Fights last a few minutes. No grinding, no menus to manage, no reading walls of text.
- **Silly by default.** Kobolds that trip over their own spears, a chest that burps when opened, a wizard's
  fireball that sometimes comes out as a very angry chicken (rarely, and harmless). Wobbly, squashy
  animations; goofy sound effects; creatures with funny idle animations.
- **Failure is funny, not punishing.** Knocked-out characters become a little ghost that floats around
  cheering until revived. Nobody sits out for long.
- **Simple to pick up, room to show off.** A 5-year-old can mash the sword button and have a great time;
  a teenager can dodge, combo abilities and protect the little ones.
- **Generic fantasy, our own take.** Knights, wizards, goblins, kobolds, slimes, skeletons, dragons:
  classic D&D-ish types, drawn in our own cute style, never copied from any game.
- **The GM can lean into the silly.** The AI should play along when the GM narrates something absurd
  ("the dragon is wearing a tiny hat") and pick the closest goofy option from the catalog.

## 3. Core decisions so far

These came out of the first planning conversation.

1. **Two builds from one codebase.** The **kids' build** is the plain game: it only draws rooms, scenes and
   characters from parts it already has, and talks only to the site's relay. The **GM build** adds the AI,
   the mic, prep tools and the campaign editor.
2. **The AI lives only on the GM's device.** Kids never talk to the AI. The kids' build has no AI and no
   network access beyond the relay.
3. **Kids don't speak to the game.** They talk to the GM like at a real table ("Evelyn opens the chest!").
   The GM repeats the decision in the narration, and that's what the AI hears.
4. **Everything goes through a confirm card.** Speech recognition will mishear, so nothing reaches the kids
   until the GM confirms. The GM can amend by voice ("actually, make it three kobolds") before confirming.
5. **The card is the heart of the system.** Prep during the week and live play make the same cards.
   A campaign is an ordered list of cards plus the session log.
6. **Campaigns and characters persist.** Kids keep their characters across sessions; adventures can be
   replayed; each session becomes a storybook chapter.

## 4. How it fits games.julicher.net

From the repo docs (`docs/network-games.md`, `docs/browser-play.md`):

- **Relay (Meetpoint):** one WebSocket per player, rooms with six-letter codes, binary frames up to 2 MB,
  host is peer 0. Nothing is stored; **if the host drops, the room closes**. No reconnect support.
- **Browser build rules:** served at `/play/<id>/`, relative paths only, nothing loaded from other sites,
  `fetch` only to its own origin (`connect-src 'self' ws: wss:`), no `eval`, hashed JS file names because of
  Cloudflare caching, fill the window, 44 px touch targets, sound starts after first tap.
- **Acceptance rules:** original work, family friendly, no network except the relay.

Consequences for us:

- **The GM is the host (peer 0) and the source of truth.** The GM device holds the campaign and runs the
  real game simulation; kids send inputs and draw what the host sends. This also fits "room closes if host
  leaves": the session lives on the GM device, and the GM can re-host and kids rejoin by code.
- **The kids' build fits the site's rules as they are.**
- **The GM build's AI calls don't fit the site's browser rules** (fetch to an AI service is blocked by the
  page's policy, and the rules say no network besides the relay). Options, to pick in section 12:
  - (a) GM build is a **desktop download** (no browser policy applies), listed on the site as a download;
  - (b) the site adds a **small AI endpoint on its own origin** (a same-origin proxy the brother runs), and
    the rules get a GM-tool exception;
  - (c) GM build is **hosted somewhere else** and only the kids' build is on the site.
- **Decided (2026-12-17): the GM build lives on games.julicher.net too**, at its own play page. We code
  first and update the site before release. What the site needs, which is more than the rules text:
  - A **same-origin AI endpoint** (e.g. `/v1/ai/...`) that the site runs and that calls the AI and
    speech-to-text services. The page's policy already allows `fetch` to its own origin, so the browser
    policy needn't loosen, and API keys stay on the server instead of in the page.
  - The **acceptance rules** updated to allow that endpoint for GM tools.
  - Probably some **access control or spending limit** on the endpoint so strangers can't run up the
    AI bill (a GM passphrase or per-room limit).
- **Connecting the GM's own AI (Anthropic first, others later).** Checked 2026-12-17:
  - A Claude **Pro/Max subscription can't be used** to power a third-party app. Anthropic's terms forbid
    using consumer-plan sign-in tokens in other tools, and they now bill such traffic as extra usage anyway.
  - The sanctioned route is **Claude Platform OAuth "Linked billing"** (beta): the site registers an
    OAuth app in the Claude Console; the GM clicks "Link your Claude organization", approves on
    `auth.claude.com` and can set a monthly spend cap; the site's back end then calls Claude billed to
    the GM's organization. Requirements: the GM's Claude organization must have **API billing** (prepaid
    Console credits or invoiced), not just a subscription; the site's back end needs an OpenID Connect
    identity for Workload Identity Federation (no client secrets); until the app is published only listed
    test users can link. Docs: platform.claude.com/docs/en/manage-claude/oauth-apps/overview
  - Plan: one **AI provider interface** in the endpoint with three ways to pay, added in this order:
    1. **Site key** (development, and family use): the brother's API key on the server, behind a GM
       passphrase and a monthly cap.
    2. **Bring your own key**: a GM pastes an Anthropic API key, kept on their device and passed through
       the endpoint per request, never stored on the server.
    3. **Linked billing**: "Link your Claude organization" button, for GMs outside the family.
    Other providers (OpenAI, Google) plug into the same interface later.
  - "Sign in with Claude" (identity only) could also be the GM's login to the site, separate from billing.
  - During development we run our own copy of that endpoint locally next to `relay/` and
    `tools/preview.mjs`, so nothing on the live site changes until we're ready.
- Saving happens **on the GM's device** (browser storage plus export/import of a campaign file), since the
  relay stores nothing. Kids' devices keep a copy of their own character so they can bring it to another GM.

## 5. The cards

All cards are small JSON objects. The AI **picks from the built-in library first**, and when nothing fits it
**creates new content as data** (a sprite sheet plus stats built from fixed behaviours), never code. The kids'
build only ever draws data, so it stays simple and safe. See section 5a.

| Card | Made from narration like | Shows the kids |
|---|---|---|
| `travel` | "You spend two days following the river into the mountains" | A short vignette: party walking, crossing a river, climbing |
| `room` | "You open the door: five kobolds and their king guard a chest" | A playable map with creatures and objects |
| `item` | "Inside, Evelyn finds a lightning wand" | Item pops into a character's inventory |
| `change` | "The king flees through a back door" / "everyone heals up at camp" | Edits the current scene or characters |
| `scene-text` | Anything else worth remembering | Nothing live; goes into the storybook |

### Confirm card (GM screen)

> **Room:** Kobold den · 12 × 12 squares
> 5 kobolds · 1 kobold king (boss) · 1 chest (locked) · 1 door north
> **[Confirm]**  [Edit]  [Discard]

Voice amendments edit the pending card. Confirm sends it to the kids and appends it to the campaign.

### Draft schema (to refine in milestone 1)

```json
{ "type": "room", "id": "r-0007", "title": "Kobold den",
  "size": [12, 12], "theme": "cave",
  "exits": [{ "side": "N", "to": null }],
  "creatures": [{ "kind": "kobold", "count": 5 },
                { "kind": "kobold", "boss": true, "name": "Kobold King" }],
  "objects":   [{ "kind": "chest", "locked": true, "contains": null }],
  "goal": "defeat-all" }

{ "type": "item", "to": "evelyn",
  "item": { "name": "Lightning Wand", "base": "wand", "effect": "zap",
            "power": 2, "charges": 3 } }

{ "type": "travel", "scenes": ["river-crossing", "mountain-climb"],
  "caption": "Two days up the river into the Grey Peaks" }
```

## 5a. Monsters and tiles: a big library, plus making new ones on the fly

We want both: a large built-in library so most narration "just works" instantly and offline, and on-the-fly
creation for whatever the GM dreams up ("a giant cheese golem").

### Layer 1: built-in library (instant, offline, works for a kid GM)

- **Monsters as paper dolls, not single drawings.** Each monster = body type (biped, quadruped, blob,
  flyer, snake, giant) + head + colour palette + accessories (hats, crowns, weapons, armour bits) + size
  (tiny, normal, big, boss). A few dozen parts give thousands of combinations: "kobold king" is the kobold
  body plus a crown plus boss size. Animations are per body type, so every combination already walks,
  attacks, gets hit and falls over.
- **Hand-made base set** for the classics: slime, rat, bat, kobold, goblin, skeleton, zombie, spider,
  wolf, orc, ogre, ghost, mimic, imp, troll, dragon (small and huge). Aim for 30 or so by release, grown
  over time.
- **Behaviours from a fixed set**, combined by parameters: chase, keep distance and shoot, charge, hop,
  swarm, guard a spot, summon, split when hit, flee when low, steal and run. Stats are a few numbers
  (hearts, speed, damage, attack range) with safe limits.
- **Tiles as themed sets**: cave, castle, forest, crypt, sewer, swamp, snow, lava, town, ship, wizard tower.
  Each set: floor, wall, door, water/pit, decorations, and props (chest, barrel, table, bookshelf,
  campfire, statue, lever). Rooms are generated from the card (size, theme, exits, features) by a
  procedural room builder, so the GM never draws maps.

### Layer 2: created on the fly (GM device only, needs the AI)

- When the library has no good match, the AI makes a **new monster**: it picks the nearest body type and
  behaviours and generates new **pixel-art frames** in the game's palette and size. Two possible ways,
  to try both early:
  - **AI draws pixels directly** (small grids, e.g. 24 × 24, fixed palette), with frames derived from the
    body type's animation template. Cheap, fits the retro style.
  - **Image model, then pixelate**: generate a picture, then downscale, cut out and snap to the palette.
    Prettier, but less consistent.
- New **tiles and props** the same way (a "candy cave" theme, a "cheese golem's kitchen").
- The confirm card shows a **preview of the new sprite**; the GM can say "make it greener" or "give it a
  tiny hat" before confirming.
- Created content is **saved into the campaign** and travels to the kids with the room card (a sprite sheet
  is small enough for one relay frame). Good creations can be promoted into the GM's personal library for
  future campaigns.
- Kid GM replays use whatever the campaign already contains, so they still need no AI.

### Safety and consistency

- Created content is data only: images in a fixed palette and size, numbers within limits, behaviours from
  the fixed list. Nothing executes.
- The GM confirm step also covers "is this picture OK for kids".

## 6. Characters (deliberately tiny)

- Name, look (body, hair, colour, from a sprite kit), class, hearts, **2 to 4 abilities at most**, inventory
  of up to 4 items. Very little detail: no stats screens, no numbers a 5-year-old has to read.
- Each ability is one big button. Simple classes have fewer buttons, so the youngest kids can pick those.
- Starting classes:

  | Class | Abilities | Good for |
  |---|---|---|
  | **Warrior** | Big sword swing, shield bash | Youngest players: two buttons, lots of hearts |
  | **Ranger** | Bow shot, dash/roll | Kids who like moving around |
  | **Healer** | Staff bonk, heal friend, bubble shield | Kids who like helping |
  | **Wizard** | Magic missile, fireball, frost puff, blink | Older kids: four buttons, few hearts |

  Four classes is enough to start; more later (rogue, bard...). Items can add one temporary button
  (the lightning wand adds "Zap" with 3 charges).
- Hearts, not hit points: 3 to 6 hearts. A downed character is "knocked out" and revived by a friend or at
  the end of the fight. **No permanent death.**
- Levels are simple: after a chapter, pick one upgrade (an extra heart, a stronger ability, a new ability).

## 6a. Depth without the slog (ideas borrowed from bigger RPGs, kept silly)

Same few buttons for little kids; more to discover for older ones.

- **Things react to each other (combos).** Fireball a puddle → a cloud of steam that hides everyone.
  Frost a puddle → ice, and kobolds slip over. Fire + oil barrel → BOOM. Shove a barrel down the stairs.
  Bush + fire → a crackling bush the monsters won't walk through. Kids find these by messing about;
  teens start planning them. Built as a small table of "element meets surface" rules, so the AI and the
  wizard can place puddles, oil and ice in rooms.
- **Smash everything (Lego-game loop).** Barrels, crates, pots, bushes and fences break when hit and burst
  into a fountain of coins that **collect automatically** (no fiddly pickups). The room builder scatters
  plenty of breakables in every room by default, so there's always something to whack, even mid-fight. Sometimes a barrel pops out
  a tiny goblin who shrieks and runs away, a shower of coins, a confused chicken, or a hat.
- **Shared loot (a tick box on the GM's "Open a table" screen, on by default for mixed ages).** Gold from smashing and chests is shared
  out to the whole party; each kid still gets **smash points** for bragging rights, shown at the end of a
  room ("Sam: 47 barrels! Evelyn: 12 barrels and one very surprised goblin"). Off = whoever grabs it.
- **"Try anything!"** A kid says "I want to lasso the Goblin King with my belt." The GM taps *Try
  anything*, picks who and how hard (easy / tricky / wild), and a big dice rolls on every screen. High
  roll: it works (the GM narrates, or the AI makes it happen if it maps to an effect). Low roll: something
  silly happens instead (the belt falls down). That's the real tabletop magic.
- **Pets.** Little companions that follow, help a bit and are mostly adorable: the Ranger's **hawk** circles
  overhead and now and then lands on their shoulder (and dive-pecks enemies); also a cat, a frog, a tiny
  dragon, a slime that thinks it's a dog. The Ranger **starts with** the hawk; other pets are found, won
  or given by the GM.
- **Silly hats that do things.** A propeller beanie (run a bit faster), a chef's hat (healing snacks drop
  from barrels), a traffic cone (monsters find you less scary... or more?), a crown (shiny, and that's it).
  Hats are visible and swappable; they make great chest and barrel prizes.
- **Gear you can see.** Upgrades show on the tiny super-deformed sprite and read at a glance: flowing
  capes (animated), huge shoulder pads, glowing swords, a bigger wizard hat, sparkly boots. Each piece
  gives one simple bonus (an extra heart, more damage, a longer dash) and goes into one of a few slots:
  head (hats), shoulders, cape, weapon, feet. Paper-doll parts, same system as the monsters.
- **Emotes.** Kids' buttons for **wave, cheer, dance, jump up and down**, and maybe a silly pose. Work
  anywhere: in rooms, in the story view, after beating the boss.
- **Levels with a big shiny level-up.** Lots of flash: confetti, a fanfare, a glow, the hero does a little
  spin, and everyone's screen shows it. Each class (and pet) gets its own flourish: the Wizard's fireworks
  spell out the new level, the Ranger's hawk does victory loops around them, the Warrior lifts their sword
  to a thunderclap and grows huge for a second, the Healer bursts into hearts and flowers. Gear and hats
  join in (a cape that flaps dramatically). Experience is **automatic** (defeating monsters, finishing rooms, smashing, opening
  chests, a good "try anything") **plus GM control**: the GM can give one hero bonus experience, give
  the whole party some, or just say "level up!" for someone. With shared loot on, experience is shared too, so
  the whole party levels up together (one big celebration, nobody left behind); a hero who falls behind,
  such as a newcomer, gets a catch-up boost until they're level with the others. Each level: pick one upgrade from 2 or 3
  big picture cards (another heart, a stronger ability, a new ability up to the class's limit, a pet trick).
- **Make-your-own hero.** Besides the four ready-made classes, a kid describes the hero they want ("a cat
  wizard who turns invisible"), the GM repeats what they agree to with the **Character** button, and it
  becomes a playable hero right away: look from paper-doll parts (or a new sprite), and abilities picked
  from the ability list, kept to 2 to 4 buttons and the usual limits.

## 6a-2. Gear details, pockets, gifts and hidden karma

- **Slots kept few:** hat, shirt (armour, capes, shoulder pads), shoes, weapon, and one trinket (a ring, a
  necklace, a rubber duck... anything).
- **Everything has flavour:** not "boots" but Shiny Dancing Shoes, Stomping Iron Boots, Fluffy Bunny
  Slippers, Tattered Smelly Rags, a Giant Shiny Crown. Each has a spoken one-line description.
- **The big reveal:** a tiny sprite can't show much, so finding gear pops up a big picture of it with its
  name, read aloud, and the hero shown wearing it, with "Put it on!" or "Keep it". (The big pictures are
  emoji stand-ins for now; proper large pixel-art illustrations of each item are a later art pass.)
- **Gear with a button:** some gear adds an extra button with its own cooldown (Stomp, Ring of Fire,
  Moonbeam, Squeak, Whirl). All cooldowns and strengths sit in one table to tune in playtesting.
- **Pocket:** a tiny inventory (6) for found or packed things: rope, apples, a key, a mouse in a box, a
  whistle, a torch, a tickly feather, an egg. When making a hero, kids pack two things. Food can be eaten
  for hearts; anything else can be "held up" so the GM sees it ("Evelyn holds up a rope!") and uses it in
  puzzles and challenges. The GM sees everyone's pockets.
- **Gifts, not trades:** kids can give any item to a friend (no trade screens).
- **Hidden karma:** the game quietly notices who's having a rough time (knocked out, bad rolls, missing
  out on loot) and makes something nice happen to them soon: a sparkly bonus item when someone else opens
  a chest, a quiet +2 on their next dice roll. Never shown. Later: if gear can break, that counts too.
  It works both ways: being mean (attacking the shopkeeper again and again) makes that hero's dice lean
  the other way a little for the next few rolls. The GM can quietly mark it (😈 on their party card);
  once friendly NPCs exist, attacking them will count automatically.
- **The shape of a session (a guideline, not a rule):** in general, more smiles than tears. Most sessions
  give each kid a setback or two and more than one moment of feeling powerful and awesome, but variety
  matters, and a story can end on a downbeat or a cliffhanger. The GM's party cards quietly count each kid's big moments (✨: level-ups, cool
  loot, a natural 20, bonking a boss) and setbacks (😕: knocked out, failed rolls), so the GM can see at
  a glance who still needs their moment and steer it their way. Karma does the same thing automatically.

## 6b. Quests, puzzles, traps, atmosphere and the monster list

- **Quests (session objectives).** The GM sets a quest with a **Quest** button ("Find the Glimmer Jewel",
  "Search for the Moon Orb", "Rescue the prince"), optionally with steps ("get the key", "open the tower").
  Kids see it as a little scroll at the top of the screen they can tap any time; a gentle reminder pops up
  now and then ("Psst... the orb!"). Kids can wander off and do other things; nothing forces them back.
  Finishing it sets off a big party celebration and a storybook entry. The AI and the kid GM wizard can
  suggest quests that fit the setting.
- **Puzzle rooms.** Played like the fight rooms (run around together), but about figuring things out:
  pressure plates that open gates while someone stands on them (teamwork: one holds, others go through),
  levers and switches, push-the-block-onto-the-plate, light all the torches, hit the gongs in the order
  painted on the wall, a key hidden in a pot that opens a locked door, a bridge that appears when every
  hero stands on a coloured tile. Built from a small set of parts (plate, lever, gate, block, key, door,
  torch, gong) the room builder, the AI and the wizard can combine.
- **Traps: silly, never instantly deadly.** A plate goes *click*, everyone freezes, and an "uh-oh" 😬
  pops up over whoever stepped on it. Then: spikes pop up (lose a heart, comic hop), an ice blast freezes
  them in a block for a couple of seconds (friends can whack them free), a net drops, a bucket of slime
  tips over them, or a **lightning bolt**: a cartoon zap, a skeleton x-ray flash, they collapse into a
  little pile of ash... and climb back out coughing and dusting themselves off. Plus **mimics**: a treasure
  chest that sprouts teeth and legs and chases you (it drops extra treasure when beaten). Traps can be
  spotted by a sharp-eyed kid (a slightly odd floor tile) and disarmed or avoided.
- **Atmosphere (ambient critters and gags).** Little things that make kids point and yell "did you see
  that?": a puddle where an eye stalk pops up, blinks and ducks back in; a rat that peeks out of a hole
  and scurries off; a torch that sneezes; a skull on a shelf that turns to watch you; a ghost that waves
  and vanishes; mushrooms that wiggle when you walk past; bats that flap away when you get close. They
  don't fight; they just make rooms feel alive. Each theme gets its own set.
- **The monster list** (each built from paper-doll parts, all our own cute take):
  - **Kobolds** (have them), **slimes**, **bats**, **goblins**.
  - **Rats**, plus **giant rats** that are the size of a pony and very proud of it.
  - **Skeletons** in kinds: sword, axe, **archer** (shoots from range), **sorcerer** (slow magic bolts,
    raises a skeleton now and then).
  - **Orcs**: our own hunched, scrappy, sneaky kind with crooked teeth and mismatched armour (not the big
    muscly heroic type).
  - **Ogres** (big, slow, smash the floor), **giants** (huge, step carefully).
  - **Dragons**: small ones to fight (tiny wings, hiccup fire). And one **really big dragon** that isn't a
    fight: it poses a riddle or a puzzle; get it wrong and it goes *FOOM*, leaving the party sooty,
    smoking and blinking (no harm done), and they can try again.
  - **People**: city guards (blow a whistle, chase you, give up when out of breath), bandits, a grumpy
    wizard, pirates for ship rooms. Guards and other people don't have to be fought: they can be talked
    to, sneaked past, or bribed with gold.
  - **Mimics** (chests and barrels that bite).
  - **More people**: the **king's guards** (anger the king and you have to fight your way out, or run),
    bandits, and an **evil wizard in a tower** who summons **elemental golems**: fire golems (leave
    burning footprints), water golems (splash and soak, put out fires), lightning golems (zap chains
    between metal things), plus stone golems.
  - **Other classics**: **trolls** under bridges that keep healing until you use fire; **owlbears**
    (half owl, half bear, hoots and hugs too hard); a wobbly **jelly cube** that swallows things (you can
    see coins and the odd boot floating inside, and it drops them all when popped); slow, groany
    **zombies**; **harpies**; a floating **grumpy eyeball** with a monocle (our own creature).
  - **Animals**: wolves and **dire wolves**, boars, giant spiders (cute, fuzzy), bears. **Bats** can be
    plain ambient, attack in swarms, all flap away at once, or swirl together into a (silly) vampire.

- **NPCs emote over the top.** People in the world show how they feel, big and obvious, so even a
  5-year-old reads it instantly: annoy the king and he folds his arms with a little storm cloud raining
  over his head; please him and hearts float up; a scared shopkeeper shakes with sweat drops; a sleepy
  guard has a bubble of Zzz; a confused troll has spinning question marks. Moods last a while and change
  how they treat the party (prices, help, or calling the guards), and they feed the hidden karma.
  The full classic cartoon set, each with its own little sound: the surprised jump with arms and legs
  spread (and a "!"), the embarrassed sweat drop, the anger vein and steam from the ears, the swirly dizzy
  stars, the lightbulb idea, the heart eyes, the gloomy rain cloud, the "..." of awkward silence, the
  question mark. Heroes can use the same ones as emotes, and monsters get them too (a goblin who spots
  you jumps with a "!" before running off).
- **Taming, eggs and secret finds.** Any ordinary animal (wolf, boar, bear, owlbear cub, giant rat), and
  baby dragons (whelps), can
  be tamed instead of fought: feed it, be gentle, or win a "try anything" roll, and it becomes a pet.
  **Eggs** are special finds: a speckled egg behind a waterfall or at the back of a chest wobbles in your
  backpack for a room or two, then hatches into a baby pet (a baby dragon, a griffin chick, a tiny owlbear)
  that follows you around. Mostly cosmetic, with a small helpful trick. Rooms can hide **secrets and
  easter eggs**: a cracked wall that opens, a hidden switch, a golden barrel, a sleeping cat that gives
  you a hat if you wave at it. Finding one feels special, and the storybook remembers who found it.

## 6d. Story challenges (skill challenges) and the playtest campaign

- **Story challenges** for the talking parts between rooms, like real tabletop play: crossing a wobbly
  bridge, making a troll laugh, convincing a stubborn prince. The GM taps **Challenge**, names it, and
  sets how many successes are needed (usually 3) before 3 misses. The challenge shows on every screen
  (spoken, with a picture). Kids take turns (the game puts a spotlight on whose turn it is); each says
  what their hero does, the GM picks easy / tricky / wild, and a big dice rolls on every screen. Clever or
  funny ideas can get a bonus. Win: something great. Lose: something silly, never a dead end (everyone
  gets soaked but still gets across). Built on the same dice as "Try anything". Until that exists, the
  GM runs them by voice with a real dice, using the campaign's prompts.
- **The Missing Prince** (built in, for playtesting; GM screen → Campaign). King Bumbleberry's son, Prince
  Pip, has been carried off by kobolds. Ten chapters mixing everything: a practice smashing room (rats in
  the royal pantry), a bridge challenge, a night campfire ambush, a side quest (the goblin picnic: talk,
  fight or sneak), a troll who must be made to laugh, a slimy back door, the Kobold King boss... and two
  twists: the king was being controlled by a glowing crown belonging to Grizelda the Grumpy Wizard, and
  Prince Pip doesn't want to go home. Ends with a feast, a level-up for everyone, and a hook for the
  next adventure. Each step has read-aloud text the GM can show on every screen, rooms to start with
  one tap, and GM tips. Puzzle rooms and traps get added to it as those stages are built.

## 6c. Voice: playable without reading

Some players are 5 or 6 and shaky on reading, so **everything important is spoken as well as shown**,
and nothing needs reading to play:
- **Spoken text.** The game reads its own words aloud: captions the GM types, the quest, banners ("Room
  cleared!"), the tally, item and level-up cards, trap "uh-oh"s, button names when held. Uses the
  browser's built-in speech (no network needed), with a choice of a few voices and a speed; each kid's
  device can turn it on or off and set the volume. The GM's live narration is already spoken by the GM.
- **Pictures, not words.** Buttons are big icons; choices (level-up picks, hats, emotes) are pictures with
  spoken names; numbers are shown as pips or piles of coins where possible.
- **Sound effects and character voices.** Every action has a sound (BONK, coin jingle, chest burp, the
  click of a trap); monsters have little voice barks ("Hee hee!", "Grumble"); heroes say short lines on
  emotes ("Hooray!") in a chosen voice.
- **Later: recorded voices.** The GM (or a grown-up at home) can record short lines for their campaign,
  e.g. the evil wizard's laugh.


## 6e. More heroes: classes and kinds (ideas from the 2026-12-17 call)

Every class must play and look clearly different: no "fighter, warrior and guard" that all feel the same.
Each gets a strong role, a silhouette you can tell apart at a glance, 2 to 4 buttons, and its own idle
antics and level-up flourish.

- **Already built:** Warrior, Ranger (with hawk), Healer, Wizard.
- **Paladin:** the Warrior's opposite in feel: extra big, extra brash, extra SHINY. Gleaming armour, a
  booming voice, a heroic pose button that rallies friends (small shield for everyone nearby), a holy
  smite. Never sneaks.
- **Barbarian:** a **Berserk** button: they hulk up, go red and steaming, huge and extra strong for a few
  seconds... then shrink into a scrawny, puffing little guy who's weak for a while.
- **Thief / rogue:** sneaking, picking locks, finding traps, a smoke-puff vanish. Stealing from people is
  a **GM-controlled option**: off for little kids, on for older ones (with consequences: guards, grumpy
  shopkeepers, karma).
- **Kinds (ancestry), separate from class, each with a small perk and lots of personality:**
  - **Halfling:** small and clever, a bonus on puzzles; secrets glow faintly for them (or they get a
    **Find secret** button). Idle: pulls a ring out of their pocket, fiddles with it, now and then puts it
    on and vanishes, then pops back. (Just an idle gag, not an item they keep.)
  - **Elf:** pointy ears, sharp eyes, graceful; spots hidden things a little sooner.
  - **Orc:** big and tusky; townsfolk NPCs cower and hide until the orc steps away (and warm up as they
    get to know them). Strong, a bit clumsy.
  - **Dragonkin:** scaly, with a fire-breath button (and accidental sneezes of smoke).
  - **Silly options the GM can allow or not:** e.g. a **mermaid** who has to flop around everywhere on
    land (very slow, very funny, great in water rooms).
- **Unlocks:** some advanced classes and kinds (Dragonkin, Barbarian...) can be unlocked by getting a
  hero to level 5, to give kids something to aim for. To tune in playtesting.
- **The GM decides what's allowed:** on "Open a table", the GM ticks which classes and kinds are
  available this session (e.g. no thieves, no mermaids), and can turn on "older kids" options.
- **Idle "bored" animations for everyone:** when a hero stands still for a while they do something
  silly, by class and kind: the wizard pulls a rabbit out of their hat, the warrior polishes their sword
  and admires their reflection, the ranger's hawk steals their snack, the healer picks a flower, the
  barbarian flexes, the halfling plays with that ring, the dragonkin sneezes smoke rings.

## 7. Play scenes on the kids' devices

1. **Lobby:** enter the code the GM reads out, pick or make a character.
2. **Story view (default):** the GM's current caption, party portraits, and travel vignettes as they come.
3. **Room / battle:** isometric map (Diablo-style), real-time; the camera follows the party through big dungeons. Virtual stick and 2 to 3 big action buttons on touch;
   WASD/arrows and keys on a keyboard. Monsters use simple behaviours (chase, keep distance, guard, flee
   when low). Fights are short: a few minutes.
4. **Loot moment:** item card flies to the chosen kid's inventory.
5. **Back to story view** when the room's goal is met or the GM ends the scene.

The GM can pause, end the scene, drop in a creature, or hand out an item at any time.

## 7a. Travel scenes: two looks

When the GM narrates a journey, the kids' screens alternate between two kinds of animation:
- **The map.** A hand-drawn-style map where a dotted line crawls from place to place (with a little
  party marker bobbing along), for the big jumps: "three days north to the Kobold Hills". Places
  visited stay marked, so the map grows into a record of the campaign.
- **Side view.** A side-on scene of the party's little sprites crossing terrain, for the fun bits:
  wading a river (hats floating off), hopping stepping stones, climbing a mountain on a rope, trudging
  through snow, sheltering from a storm under one tiny umbrella, sailing, a night around the campfire.
  Built from layered scrolling backgrounds and the heroes' own sprites, gear and pets.
The Narrate button picks which fits from what the GM says; the GM can also choose by hand.

## 8. The GM build

- **Prep mode (offline-capable for editing):** build a campaign by typing or talking ideas; the AI drafts
  cards; the GM arranges them into chapters. Hand editing of every card without AI.
- **Session mode:** host a room, show the join code, push-to-talk or always-listening mic, a live transcript,
  the pending card queue, the prepared next cards, and the party's status.
- **Pipeline:** mic → speech to text → short rolling transcript → AI with a strict card schema (structured
  output) and the catalog list → pending card → GM confirm → broadcast and save.
- **Mode buttons tell the AI what the GM is describing** (big buttons on the GM screen, tap then talk):
  - **Narrate** → silly travel animations of whatever is described ("many days over streams and creeks,
    fighting storms" → wading, hopping stones, umbrellas blowing inside out).
  - **Encounter** → builds a room/battle ("that night kobolds jump out of the woods around your campfire"
    → forest clearing at night, campfire in the middle, kobolds at the edges).
  - **Item / Chest** → makes loot and who gets it.
  - **Character** → builds or changes a kid's hero from what the GM relays ("she wants to be a cat wizard
    who can turn invisible" → hero card with look and abilities, kept within the class limits).
  - **Monster** → makes or changes a creature on its own (for the library, or dropped into the current room).
  - **Setting / Map** → builds or changes a place without starting a fight (a town square, the world map).
  - Possibly **NPC** (a talking shopkeeper, a grumpy troll) later. The list is open: add buttons as we
    find needs.
  **Follow-up actions on a card.** Once a card is recognised, its pop-up offers buttons to flesh it out,
  chosen to fit what it is. Each one pulls from the stored library first and only asks the AI when
  nothing fits:
  - Any **setting**: *Tile set* (dungeon → stone floors, torches, doors), *Suggest monsters* (a list that
    fits: dungeon → skeletons, rats, slimes; swamp → frogs, bog trolls), *Add treasure*, *Add a trap*.
  - A **town**: *Suggest NPCs* (shopkeeper, hat maker, boot vendor, nervous guard), *Places* (inn, market,
    the evil king's castle on the hill), *Rumours* (hooks for the next adventure).
  - A **monster**: *Make a boss version*, *Make it sillier*, *Give it a minion*.
  - A **character**: *Suggest abilities* (kept to the class's 2 to 4 buttons), *Change look*.
  Tapping a suggestion adds it to the card; confirm sends the whole thing.
  The buttons are also the **off switch for AI cost**: speech-to-text runs on the device, and the AI only
  sees text while a button is lit (or when a follow-up is tapped), so a session costs pennies.
  **No-tokens fallback:** the GM keeps a normal Claude chat open with the prompt pack's starter prompt,
  narrates there, and copies the card block Claude replies with into the GM app ("Paste cards"). One copy
  and paste per card: fine for prep, workable live. A person copying is fine; scripting or scraping the
  chat window is not (subscription terms).
  Each button just sets the card type, so the AI never has to guess intent, and the same buttons drive the
  no-AI wizard (tap Encounter → pick place, monsters, extras). Narration with no button pressed is only
  captioned and logged.
- The AI should **only act on clear moments** ("you open the door and see...", "she finds..."), not every
  sentence. The prompt includes the current scene, party names and recent cards so "she" resolves to Evelyn.

## 9. Network protocol (sketch)

Host-authoritative over Meetpoint. `app=story-table`, `ver=dev` while developing.

| Type byte | Direction | Payload |
|---|---|---|
| `HELLO` | kid → host | protocol version, character (or character id) |
| `PARTY` | host → all | everyone's character summary |
| `SCENE` | host → all | the confirmed card (story, travel, or room) plus a random seed |
| `INPUT` | kid → host | stick direction, buttons, tick number (about 20 a second) |
| `STATE` | host → all | positions, hearts, monster states (about 15 to 20 a second, batched) |
| `EVENT` | host → all | item given, someone knocked out, room cleared, caption |
| `SNAPSHOT` | host → one | full state for a kid who (re)joins mid-scene |

Rooms are built on each device from the card and seed, so only small state updates travel.

## 9a. Staying connected: smooth reconnects and handing off the host

Goal (the bar set by the Iron Hills playtest): a dropped connection should be something the kids barely
notice. Built so far: kids rejoin automatically into the same seat and the same room; if the GM drops,
the GM's device reopens the table and kids find it again by its table id. That still pauses the game
while the GM's device reconnects, and loses anything that happened in between. Plan:

1. **Separate "host device" from "GM".** The host is just the device running the simulation (peer 0 on
   the relay). The GM is a role with its own controls, which can be on any device. GM controls travel as
   messages to the host, like kids' inputs. Normally the GM's device is also the host.
2. **A deputy host, always warm.** The host picks a deputy (the device with the steadiest connection,
   ideally a laptop or a tablet on the charger) and sends it a compact full save of the session every few
   seconds (party, gold, campaign position, current room card + seed + snapshot). Small: a few KB.
3. **Planned handoff.** The GM can tap "Hand off hosting" (e.g. before their phone goes to sleep): the
   deputy opens the new room with the same table id, everyone (GM included) moves across automatically,
   and the game carries on from the exact state.
4. **Unplanned drop.** If the host vanishes, the deputy takes over from its last copy (at most a few
   seconds old) and re-hosts; kids rejoin by table id as they already do. The GM's device rejoins as a
   normal peer and **gets its GM role back** by proving it's the GM (a secret GM key made when the table
   was opened and kept on the GM's device), then can take hosting back or leave it with the deputy.
5. **Best of all: a small relay change** (it's the brother's server, so this is a request to him, and his
   Iron Hills reconnect fix may already be most of it): when the host's connection drops, keep the room
   open for ~30 seconds and let the host **resume** it with a resume token, so nobody else's connection
   is touched at all. Kids' sockets stay up; the game just freezes for a moment and continues. Any player
   could resume their own seat the same way. Steps 1 to 4 still matter for a host that never comes back.
6. Test it hard: scripted tests that drop the host, the deputy, and kids at the worst moments (mid-fight,
   mid-handoff), plus real tablets switching Wi-Fi and locking their screens.

## 10. Campaign and storybook

- **Campaign file** (`.json`, exportable): characters, catalog version, chapters → ordered cards (prepared
  and live), plus the session log.
- **Storybook:** each session is a chapter: date, who played, the GM's captions, a snapshot picture of each
  room, loot found, bosses beaten. Kids can flip through it in the kids' build.
- **Replay:** load a campaign and play its rooms again. A **kid GM** uses the same GM screen minus the AI:
  pick the next card, tap go.
- **Kid GM wizard (no AI, offline, built only from stored content).** Once the library and campaigns hold
  enough rooms and monsters, a kid can run a game with a few big taps instead of narration:
  1. **What's next?** New encounter · Journey · Treasure · Surprise me!
  2. **Where?** Cave · Camp · Dungeon · Forest · Castle... (big picture buttons, from the tile themes)
  3. **Who's there?** Monster picture buttons, then **how many** (1 to 6, or "a boss!")
  4. **Anything else?** Chest · Trap · Friendly NPC · Nothing
  5. **Go!** The room builder makes the room from those answers, exactly as it does from a GM card.
  Every step has a "Surprise me" button and sensible defaults; difficulty scales to the party automatically
  so a kid GM can't accidentally make an impossible fight. The wizard just makes the same cards as the AI,
  so everything it builds goes into the storybook too. It is the same GM screen, with the mic and AI
  hidden, so it works in the kids' build and on the site with no AI endpoint at all.
- **Prompt pack: make campaigns in any Claude chat, play offline.** A set of ready-made prompts plus the
  card/campaign schema. A GM pastes their ideas into a normal Claude chat (their own subscription is fine
  here, since it's just them using Claude) or an API session, and gets back a campaign file: rooms,
  monsters (paper-doll parts and new pixel sprites as data), items, travel scenes and captions. The GM
  imports the file; the game validates it strictly (schema, limits, palette, sizes) and shows a preview of
  every room and creature before use. Then it plays fully offline: no AI endpoint needed at the table.
  This is the first way AI content reaches the game, ahead of the live AI endpoint.
- **Moving a campaign** to another device: export file, or the GM sends it to a kid over the relay
  (it fits in a 2 MB frame).

## 10a. Procedural dungeons (whole dungeons, not just rooms)

Asked for on 2026-12-18: not just rooms but whole dungeons, generated by code. Dan's design notes:

- **Mostly linear.** A dungeon is a path from the entrance to the end, with only a few short branches and
  dead ends (a side room with treasure, a secret nook). Kids always know roughly where "forward" is.
- **Built from chunks of a regular size.** Each chunk is a room or a short run of rooms and tunnels.
  Chunks are separated by a **break**: a door, stairs down, a rope bridge, a collapsed tunnel to squeeze
  through, a portcullis. The game holds the party at each break until the GM is happy.
- **The GM can change what's next at every break.** The saved dungeon might say the next chunk is "another
  tunnel", but if the GM narrates "you push open the doors... it's the throne room!", the game re-spices
  that chunk on the spot: same size and shape budget, new layout and contents (throne, guards, a king).
  So the dungeon card is a **plan**, not a script. The kid GM wizard does the same with buttons.
- **Rooms tend to be large.** Big open halls with room to run, smash and dodge, not cramped corridors.
- **Rooms are irregular.** Few plain rectangles: rooms are unions of overlapping shapes, with bites taken
  out of the walls, alcoves, rounded or crumbling corners, ragged cave edges, steps up and down, and a
  chasm or rubble pile that changes how the space is used. Each room still has a clear way in and out.
- **Obstacles, not just pillars:** rocks and boulders, piles of rubble (some smashable, with coins),
  holes, and chasms you have to go around or jump over at a narrow point (fall in: a silly "AAAA... *bonk*"
  and you climb out a few steps back, a little dusty). Water and lava pools later, for combos.
- **Layouts per theme:** dungeon halls and vaults, crooked caves (cellular automata), forest clearings
  joined by paths, and later town streets and castles.
- **Contents by rules, tuned by the GM:** monsters per chunk, smashables along walls, torches on walls,
  puzzle gates guarding treasure, traps in tunnels, a boss chunk at the end, secrets for halflings and
  elves to find.
- **Fog of war and a mini-map** that fills in as the party explores. The camera follows the party.
- **Saves:** the dungeon plan, seed, any GM re-spices, and what's been cleared go into the campaign.
- **Network:** devices are sent the card and seed for each chunk and build it themselves; the map itself is
  never sent. Snapshots only cover the party's chunk, so big dungeons stay cheap.

## 11. Tech plan (proposal)

- **TypeScript**, plain **HTML Canvas 2D**, no engine. Small, loads fast on phones, fits the site's rules.
- Build with **esbuild** (or Vite) producing hashed file names; output folder zipped for `play.url`.
- Shared code: card schema and validation, catalogs, room generator, simulation, protocol.
- Kids' build = shared + client UI. GM build = shared + simulation host + GM UI + AI and speech module.
- **Art (changed 2026-12-18): isometric, high resolution, for gaming PCs.** The main target is gaming PCs
  on HD and 4K monitors, not tablets (tablets still work). Diablo-style isometric view: tall back walls,
  low cut-away front walls, pillars that fade when a hero walks behind them. Everything is drawn in code
  from smooth shapes at the screen's real resolution (up to 4K), then cached, so it is sharp at any size.
  Still bright, cute and silly: chunky outlines, soft shading, big readable silhouettes, warm torch light.
  The game itself still runs on the tile grid; only the drawing is isometric (`src/gfx/hd.ts`, `src/play/view.ts`).
- Test locally with `relay/` and `tools/preview.mjs` from the julicher-games repo, several browser tabs
  plus a real tablet.

## 11a. Art upgrade roadmap (less cartoon, step by step)

Dan, 2026-12-18: the isometric art is better, but **too cartoon**. It stays as it is for playtesting and
development; the look gets upgraded in steps, each one shippable, so the game is never broken by art work.
The game logic never changes for art: the simulation runs on the tile grid, and only the drawing changes.

**Target look (Dan, 2026-12-18): still chibi and super-deformed, but prettier and richer, not plain.**
Keep the big heads, short bodies and cute faces (about 2 to 2.5 heads tall). What changes is the finish,
so it reads as polished, collectible-figure chibi rather than flat clip-art:
- **Faces:** bigger eyes with coloured irises, two highlights and a darker upper lash line; eyebrows that
  move with mood; several mouth shapes (grin, O, gritted teeth, smug); blush and freckles; per-kind details.
- **Hair and headgear:** volume and locks instead of a single cap shape, highlights and strand lines,
  a few styles per kind to pick from; hats and helmets with rivets, trim, dents and sheen.
- **Clothes and gear:** layers (tunic over shirt, belt with buckle and pouches, cuffs, boots with laces),
  stitching and fabric folds, metal with a bright specular edge, wood grain, gems that glint.
- **Shading:** soft form shading and a rim light from the scene's lights, a contact shadow, ambient
  occlusion where parts meet; thinner, coloured line art (a darker shade of the fill) instead of thick
  black outlines.
- **Silhouettes:** each class instantly recognisable from its outline alone (the paladin's huge plume and
  pauldrons, the wizard's tall bent hat, the barbarian's wild hair and fur), and props that exaggerate the
  class (oversized sword, giant spellbook).
- **Monsters:** the same cute-but-detailed finish: kobolds with scales and scrappy armour, skeletons with
  cracked, yellowed bone, slimes that are glossy and see-through with things floating inside.
- **Places:** chibi characters stand in richly textured, well-lit places (steps A1 to A3), like a diorama.
Good reference points for this mix: Ragnarok Online, Dragon Quest Builders, Ni no Kuni, Trove,
Cult of the Lamb. The silliness stays in the drawing as well as in the animation and sound.

**How each step is judged:** before/after screenshots from the harness (`tools/shot`) at 1080p and 4K, the
same rooms every time. The budget is a steady 60 fps at 4K on a mid-range gaming PC (GTX 1660 / RX 6600
class) and 60 fps at 1080p on integrated graphics. A **Graphics** setting (Classic / High) keeps the current
renderer as a fallback for tablets and slow machines.

| Step | What | Result |
|---|---|---|
| A0 | **Art seams** | One drawing interface per category (ground, walls, props, characters, monsters, effects, lights), so each can be swapped on its own; a Classic/High switch; harness shots of every room, monster and hero for comparison |
| A1 | **Light and shadow** | A real light map: coloured lights, flicker, light falloff on walls and floor, soft shadows cast by walls, pillars and characters, ambient occlusion in corners, darker unexplored areas. The biggest jump for the least work, and it carries into every later step |
| A2 | **Materials** | Thinner, coloured outlines; floors and walls get texture (worn flagstones, mortar, cracks, moss, damp, packed dirt, roots) generated at load or from licensed texture sets, with per-tile variation so nothing repeats; muted, natural palette with colour saved for heroes, loot and magic |
| A3 | **Set dressing** | Decals and clutter that make places feel lived in: cobwebs, bones, broken crates, chains, banners, scorch marks, drips, glowing mushrooms, dust in the light; the new obstacles (rocks, rubble, holes, chasms) drawn to the same standard |
| A4 | **Effects** | A particle system with additive glow, bloom on bright things, proper fire, frost, lightning, smoke, sparks and hit flashes; screen shake and hit-stop tuned; spell effects that light up the room |
| A5 | **Pipeline decision (spike), Ragnarok-style** | Prototype the same room two ways and pick: (a) **pre-rendered sprites** from 3D models rendered headless in Blender to 8-direction sprite sheets at 2 or 3 resolutions (Diablo II style), or (b) **real-time 3D** with WebGL (e.g. three.js) and a fixed isometric camera (Diablo III/IV style). Compare looks, speed, download size, and how easy it is to add new monsters and gear |
| A6 | **Characters** | Polished chibi heroes (faces, hair, layered clothes, shading, as above), 8 facing directions, proper walk, run, attack, cast, hurt, knocked-out and emote animations; gear shows on the body (hats, capes, pads, shoes, weapons) through attachment points; kinds (elf, orc, dragonkin, halfling, mermaid) as body variants |
| A7 | **Monsters** | The same treatment for monsters, starting with the ones in the playtest campaign (kobolds, goblins, skeletons, slimes, rats, bats, mimic), then the wider list (section 6b). Ties into the paper-doll library (section 5a) |
| A8 | **Interface** | Menus, cards, dice, loot reveal and HUD restyled to match: carved and gilded frames, parchment, item art instead of emoji |

**Where art comes from:** models and textures from clearly licensed sources (CC0 sets such as Quaternius
and KayKit, to be checked one by one), commissioned work, or generated and then cleaned up by hand.
Every asset gets a licence note in the repo. No ripped or look-alike art from existing games.

**Decided (2026-12-18): closest to Ragnarok Online, and the main Dragon Quest games** (the numbered series,
not Builders). From Dragon Quest we take the feel, not the designs: clean, confident shapes, bright
friendly colour, expressive faces, and monsters that are cute and funny but still look like they could
bite. Everything stays our own: no look-alikes of Dragon Quest or Ragnarok characters or monsters (for
example, our slime must never become a teardrop with a pointed top), since those designs are protected.
That sets the direction for A5:
- **Characters and monsters stay 2D sprites**, chibi, hand-painted look, shown in 8 directions (front,
  back, sides and diagonals) with Ragnarok-style poses: idle bob, walk, attack, cast, hit, sit, emotes.
  They're drawn at HD and 4K sizes, so no pixel look. Gear and hats layer on as separate sprite parts
  (Ragnarok's headgear is a good model: silly hats are part of the fun there too).
- **Places become textured 3D-looking diorama scenes:** soft painted textures on floors and walls, real
  height (steps, ledges, chasms), lit by the scene's lights. A5 now picks between: (a) keep the 2D
  isometric renderer and paint the environment with lit textures, or (b) a WebGL 3D environment with the 2D
  character sprites standing in it as billboards (this is exactly how Ragnarok does it, and it allows a
  gently rotating or zooming camera later).
- **Where character sprites come from:** drawn in code (today's method, upgraded), or painted sheets from
  an artist or an image model and cleaned up, or rendered from 3D chibi models with a painted shader.
  Try one hero (the warrior) all three ways before committing.

**Updated (Dan, 2026-12-18, later): aim between today's look and Stardew Valley, keeping the high
resolution.** This narrows the Ragnarok/Dragon Quest decision above toward something cosier and more
hand-made. From Stardew Valley we take the feel, not the designs or the pixels:
- **Warm, cosy, hand-crafted:** every surface looks painted by a person, with a soft, slightly
  desaturated earthy base (moss greens, warm stone, honey wood) and bright colour kept for heroes, loot,
  magic and food. Nothing glossy or plastic.
- **Pixel-art discipline, at HD size:** clean readable shapes, a limited palette per material, crisp
  1-to-2-pixel-equivalent dark outlines in a deep colour (never pure black), dithered or stepped shading
  rather than smooth gradients. Drawn at 1080p and 4K sizes, so it reads as "painted pixel art", never
  blurry upscaled pixels.
- **Texture everywhere:** grass tufts, wood grain, stone chips, cobbles, flowers and pebbles scattered
  on floors; walls with visible bricks, beams and plaster. Lots of small cosy detail (barrels, sacks,
  lanterns, plants in pots) instead of empty floors.
- **Characters:** stay chibi (about 2 heads tall), with Stardew-style simple faces (dot or small oval
  eyes, tiny mouths, rosy cheeks) and clear clothes colours; less exaggerated than today's big-eye style.
  Gear still layers on top.
- **Lighting:** warm lantern and fire glow, gentle day and night tint, soft shadows; cosy rather than
  dramatic. Steps A1 (light) and A2 (materials) carry most of the change.
- Still our own designs only: no Stardew characters, crops, tiles or UI copied or imitated closely.

**Places (2026-12-18):** five tilesets now: dungeon, caves, forest, desert (sand, sandstone strata, cacti) and
mountain (granite with snow caps, snowy pines, stony ground). Flowing rivers (an animated water tile with foam at
the banks, bridges over it) run through caves, forests and mountains, and there's a River crossing chunk kind.
The Cosy look should give rivers reflections, ripples round anything standing in them, and little waterfalls
where a river meets a ledge.

**Flying (2026-12-18):** dragonkin turn into baby dragons (their own buttons, 15 s, then a recharge); a rare
Flying Broom and Magic Carpet give anyone a Fly button; flyers cross pits, rivers and open sky and don't set off
floor traps. A sixth place, ☁️ Sky islands: floating islands joined by plank bridges, with bonus treasure
islands only flyers reach.

**Later phase (Dan): ships.** A boat as the room itself, sailing (the river or sea scrolling past) while it's
attacked: boarders climbing over the rails, things in the water, a kraken's tentacles. And flying airships in
the sky place, attacked by sky pirates and bats, with the crew defending the deck. Builds on rivers, flying and
the sky islands; likely needs a "moving backdrop" room kind and monsters that arrive over the edges.

**Rolling it out in parallel: players pick the style.** The new look ships alongside the current one,
not instead of it:
- A **Look** setting on each device (Classic / Cosy), saved per device, switchable any time, even in the
  middle of a room. The GM's screen and each kid's screen can use different looks at the same table,
  because the look only changes drawing: the map, the simulation and the network are identical.
- This is step A0 (art seams) done first: one drawing interface per category (ground, walls, props,
  heroes, monsters, effects, interface), with a Classic set (today's code) and a Cosy set filled in step by
  step. Anything the Cosy set hasn't drawn yet falls back to Classic, so Cosy can ship early and improve
  every week.
- The harness (`tools/shot`) gets `look=classic|cosy` so every room, hero and monster is compared side by
  side, and the playtests ask kids which they like better.

## 12. Open questions (need answers before or during milestone 1)

1. **Name** of the game (and its permanent site id).
2. ~~Where the GM build runs~~ **Decided:** on the site, through a same-origin AI endpoint (section 4).
   AI paid by site key first, then bring-your-own-key, then Claude Linked billing (section 4).
   Still open: does the brother's Anthropic account have API billing (Console credits), not just a
   subscription? That's needed for the site key and for registering the OAuth app.
3. **Which AI and speech services**, and who holds the API key: each GM brings their own, or the site's?
   Browser speech recognition, or a speech-to-text service?
4. **Real-time fights for all ages?** Or a turn-based option for the youngest players? (Leaning
   real-time, with an "easy" toggle per kid: more hearts, auto-aim.)
4a. ~~Top-down or isometric?~~ **Decided:** isometric, high resolution, gaming PCs first (section 11).
4b. **How new sprites get made:** AI drawing pixels directly, or an image model then pixelated? Try both in
   a quick experiment before milestone 6a.
5. **How many kids per session** to design for: 2 to 5?
6. **Art:** who draws the sprites, or do we start with a free-to-use pack with a clear license?
7. **Kids' downloads:** browser only at first, or Mac/Windows builds too?

## 13. Milestones

| # | Milestone | Done when |
|---|---|---|
| 0 ✅ | **Skeleton** | Build pipeline, kids' and GM builds load in the preview server; GM hosts, kids join by code, see each other's names |
| 1 ✅ | **One room, hand-written** | A room card in JSON becomes a tile map; 2+ kids run around in it, host-authoritative |
| 2 ✅ | **Fighting and smashing** | Sword, fireball, bow, heal; kobolds chase and attack; hearts, knock-outs (cheering ghosts), room cleared; breakable barrels and crates with coin fountains (auto-collect, shared loot option, smash points); emotes (wave, cheer, dance, jump) |
| 2b ✅ | **Levels, gear, hats, pets** | Automatic experience plus GM awards, shiny level-up and upgrade picks; visible gear slots (capes, shoulder pads...), silly hats with small effects; the Ranger's hawk and a few pets |
| 2h ✅ | **More heroes** | Paladin, Barbarian (berserk), Thief (GM toggle); kinds: halfling, elf, orc, dragonkin, (mermaid); GM chooses allowed classes; level-5 unlocks; idle antics |
| 2g | **Host handoff** | GM role separate from host; warm deputy with periodic saves; planned and unplanned handoff; GM key to reclaim; ask the relay for host resume |
| 2f ✅ | **Challenges and dice** | Story challenges with turns, spotlight and on-screen dice; "Try anything" uses the same dice |
| 2e ✅ | **Voice and sound** | Spoken text everywhere (browser speech), sound effects, monster barks, per-device voice settings |
| 2d ✅ | **Quests, puzzles and traps** | Quest scroll and reminders; plates, levers, gates, blocks, keys; click-uh-oh traps (spikes, ice, lightning to ash pile), mimics; ambient critters |
| 2c | **Combos and try anything** | Puddles, oil, ice and their reactions with fire and frost; the GM's "Try anything" dice roll |
| 2i ✅ | **Isometric HD look** | Diablo-style isometric renderer at full resolution up to 4K, all-new drawn-in-code art for heroes, gear, monsters, props, walls and floors; torch light; camera follows the party; GM screen with a big map and a side panel |
| 2j 🟡 | **Procedural dungeons** (first pass built 2026-12-18: chunks, breaks, re-spice, obstacles, fog, mini-map) | Mostly linear dungeons built from regular-size chunks with breaks (doors, stairs, bridges); the GM re-spices the next chunk at each break; big, irregular rooms with rocks, rubble, holes and chasms; fog of war and a mini-map (section 10a) |
| A0–A8 | **Art upgrade** | Less cartoon, step by step: light and shadow, materials, set dressing, effects, 2D-vs-3D decision, characters, monsters, interface (section 11a) |
| 2a | **Library foundations** | Paper-doll monster system (body types, parts, palettes, sizes), behaviour set, procedural room builder, first 3 tile themes and 10 monsters |
| 3 | **GM console, no AI** | Card editor and library, confirm queue, push rooms, give items, pause/end scene |
| 4 | **Campaign and storybook** | Save/load/export campaigns, characters persist, chapter log with room pictures |
| 5 | **Travel vignettes** | 5 or 6 short animated scenes (river, mountains, forest, town, camp, cave mouth) |
| 5a | **Prompt pack** | Prompts + schema doc; a campaign made in a Claude chat imports, validates, previews and plays offline |
| 6 | **AI from typed narration** | GM types a sentence, gets a correct pending card; amend by typing |
| 6a | **Making monsters and tiles** | AI creates a new monster/tile set as data with a preview; it plays in a room and saves into the campaign |
| 7 | **Voice** | Live mic, transcript, voice amendments, sensible moments only |
| 8 | **Kid GM and polish** | Kid GM wizard (encounter → place → monsters → extras → go, no AI), replay saved campaigns, phone and tablet testing, How to play, submit to the site |

Milestones 0 to 4 make a complete game with no AI at all. That's on purpose: it proves the fun first, and the
AI then only has to produce cards the game already understands.

## 14. Risks

- **Speech in a noisy room of excited kids.** Push-to-talk as the default may be safer than always-on.
- **AI picks wrong or slowly.** The confirm card covers mistakes; prepared cards cover slowness.
- **Host drops mid-fight.** Room closes; keep the scene state on the GM device so re-hosting resumes it.
- **Scope.** Real-time multiplayer on touch screens is the hardest part; build it first (milestones 1 and 2).
