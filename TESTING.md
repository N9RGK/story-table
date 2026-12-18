# Testing Story Table

Three layers, from fastest to most real:

1. **Unit and network tests** (`npm test`): the simulation, map building, dungeons, progress, and real
   GM/kid sessions talking through a local relay. Runs in CI on every push.
2. **Robot soak tests** (`npm run soak`): a robot GM and robot heroes play real games in real browsers for
   minutes or hours, with dropped connections and reloads, while a checker confirms everyone stays in sync.
3. **People** (PLAYTEST.md): is it fun, can kids use it, do the voices work.

## The testkit (robots and telemetry)

Everything for layers 2 and 3's robots lives in `src/testkit/`, kept apart from the game on purpose:

```
 game (src/net, src/game, src/play)              testkit (src/testkit)
 ───────────────────────────────────             ─────────────────────────────────────────
 GmSession / KidSession  ── public events ──▶   telemetry.ts   listens, counts, stats box, window.__story
 GmSession public controls ◀── commands ────    gm-bot.ts      the robot GM (dungeon loop)
                                               crazy.ts       the crazy actions, one per control
 RoomView  ◀── Pilot hook (move + buttons) ──    autopilot.ts   the robot hero's brain
 main.ts (screens)  ── TestApp functions ──▶    kid-bot.ts     makes a robot hero, picks a table
                                               panel.ts       the lobby's ⚙️ Advanced box
                                               config.ts      ONE settings object for all of it
                                               index.ts       the only file the app imports
                                               off.ts         the same functions doing nothing
```

- **Independence.** The testkit only uses what any player or GM can do: the sessions' public events and
  controls, the renderer's `Pilot` hook (the same move and button presses a keyboard makes), and the app's
  own screens (lent through `TestApp`), so robots join and host exactly like people. The game imports
  nothing from the testkit except `index.ts`, and **`TESTKIT=0 npm run build` swaps in `off.ts`**, leaving
  every robot and the telemetry out of the shipped game (about 100 KB).
- **Configurability.** One `TestConfig` (`config.ts`) describes a whole test. It's built from a link, the
  Advanced box, or `tools/soak.mjs`, and `toQuery()` turns it back into a link, so "🔗 Copy test link"
  starts the exact same robot GM on any other device.
- **Repeatability.** `seed=` makes every choice the robot GM makes (dungeons, what's next, crazy actions)
  the same each run. Network timing and the robot heroes still vary, as real life does.

## Settings (link parameters)

| Parameter | Meaning | Default |
|---|---|---|
| `bot=gm` / `bot=kid` | This page becomes a robot GM / robot hero | (none) |
| `stats` | Show the stats box (on for robots) | off |
| `mode=crazy` | Preset: every crazy action on, parts time out after 60 s | normal |
| `seed=42` | Repeatable robot GM choices | random |
| `kids=3` | Robot GM starts when this many heroes have joined (0 = right away) | 1 |
| `start=manual` | Robot GM waits for its ▶ Start button (the default from the Advanced box) | (by `kids`) |
| `robots=3` | Robot heroes the robot GM adds itself, running inside its page | 0 |
| `length=short\|medium\|long` | Dungeon size | short |
| `theme=mixed\|dungeon\|cave\|forest` | Where the dungeons are | mixed |
| `part=240` | Seconds before the robot GM moves on if nobody reaches the door | 240 (crazy 60) |
| `respice=0.4` | Chance the robot GM changes what's next at each door | 0.4 |
| `xp=30` | XP for everyone at each door | 30 |
| `rooms=0` | Skip the preset room between dungeons | 1 |
| `every=2-6` | Crazy: seconds between random actions | 2-6 |
| `act.<name>=N` | Crazy: weight of one action, 0 = off (`say dice quest loot xp karma gate revive respice skip swap lock`) | crazy: all on |
| `code=ABCDEF` | Robot hero: table to join | newest public table |
| `name=Bot1`, `cls=wizard` | Robot hero's name and class | random |

Examples:
- `?bot=gm&mode=crazy&seed=7&act.lock=0` crazy, repeatable, but never locks the table
- `?bot=gm&kids=0&every=0.5-1&mode=crazy` crazy as fast as it goes, starting at once
- `?bot=kid&code=ABCDEF&cls=thief` a robot thief at table ABCDEF
- `?bot=gm&start=manual&robots=3` a robot GM with 3 robot heroes, waiting for you to join from another tab and press Start

## Playing alongside robots (one computer)

Lobby → ⚙️ Advanced → Robot Game Master: choose how many robot heroes it brings, leave "When I press Start",
and start it. Its screen shows a 🤖 panel: **🎮 Open a tab to play** (join the table there as yourself),
**➕ / ➖ Robot hero** at any time, and **▶ Start the adventure** when everyone's in. Robot heroes in the
GM's page join over the relay exactly like separate devices, using the same autopilot as on-screen robots.

## Tuning the look live (🎛️ Tune)

Press **F2** on any screen (or ⚙️ Advanced → 🎛️ Open the sliders, or switch on the floating 🎛️ button)
for sliders covering zoom, wall height, hero and monster size, names, hearts, health bars, speech bubbles,
torch glow, night and fog darkness, how far heroes see, the mini-map, and the size of menus, buttons, the
hearts-and-gold bar and story captions. Changes show instantly, mid-game, and are saved on that device.
Double-click a slider to put back its default. **📋 Copy** gives the changed values as JSON: paste them on
another device with **📥 Paste**, or send them over to make them the new defaults in `src/play/tune.ts`.
Every value lives in that one file (`TUNE_DEFS`); anything that reads `tune.x` updates live.

## Loading a new version mid-game

The GM's page saves its table every few seconds. Reload it (to pick up a new build) and the lobby offers
**🔁 Pick it up again**: same table, heroes, progress, quest and dungeon place, and kids' games find the
table by themselves within a few seconds (public tables; for a private one kids type the new code).
Kids can reload any time: they rejoin as the same hero. The room they were in starts again from the top.

## Robot soak script

```sh
npm run soak -- --kids 6 --minutes 30 --chaos --crazy --config "seed=42&act.say=0"
```

`--kids`, `--minutes`, `--chaos` (reloads and dropped connections), `--crazy`, `--config` (any settings
above, for the robot GM), `--url` (test a deployed site), `--headed` (watch), `--gm-elsewhere --code X`
(robot heroes only, at a table a person runs). Writes `soak-out/report.md` and a screenshot per player;
exits non-zero if anything went wrong. On GitHub: Actions > Soak > Run workflow.

## Adding to the testkit

- **A new crazy action:** add it to `ACTIONS` in `config.ts` (label and Crazy weight) and its code to
  `RUN` in `crazy.ts`, using only the GM session's public controls. The Advanced box, links and the
  soak script pick it up automatically, and `test/testkit.test.ts` runs every action against a real session.
- **A new thing to check in soak runs:** count it in `telemetry.ts` (from session events), then check it
  in `tools/soak.mjs`.
