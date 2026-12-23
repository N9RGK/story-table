# Maintaining Story Table

For whoever runs releases (Joseph, from the first big playtest on). Everything here works without AI keys,
accounts or secrets: the game is static files plus the site's Meetpoint relay.

- **Design and plan:** [PLAN.md](PLAN.md): what the game is, decisions made, milestones, what's next.
- **How it works:** the architecture whiteboard Dan shares with you (three boxes: GM computer = host and
  the one true copy of the game; the relay just forwards; kids' computers send button presses and draw).
- **Playtesting:** [PLAYTEST.md](PLAYTEST.md): the checklist before a release and for family sessions.
- **Testing:** [TESTING.md](TESTING.md): tests, robot soak runs, and how the testkit is put together.

## Setup

Node 22. Put this repo next to `julicher-games` (the tests and the local playtest use its relay and preview server):

```
some-folder/
  julicher-games/     git clone https://github.com/n9wxu/julicher-games
  story-table/        this repo
```

```sh
npm ci
npm run build          # dist/ (protocol "dev", not minified)
npm test               # needs the relay running: (cd ../julicher-games/relay && npm install && node server.mjs)
npm run playtest       # builds, starts the relay and preview server, prints LAN addresses to open
npm run soak           # robots play for 10 minutes and check everyone stays in sync (see PLAYTEST.md)
```

CI (`.github/workflows/ci.yml`) type-checks, builds and runs every test, including real network sessions
through a relay, on each push and pull request.

## Where things are

| Folder / file | What it does |
|---|---|
| `src/main.ts` | All screens: lobby, hero maker, kid table, GM console (rooms, dungeons, quests, dice, rewards) |
| `src/net/` | `meetpoint.ts` relay client; `protocol.ts` message types and checks; `session.ts` GM host (`GmSession`) and kid client (`KidSession`); `clock.ts` steady 20 Hz ticker |
| `src/game/sim.ts` | The simulation: movement, abilities, monsters, puzzles, traps, snapshots, events |
| `src/game/cards.ts` | Room cards: the small JSON every room is built from, and `checkRoomCard` which clamps anything |
| `src/game/room.ts`, `chunk.ts` | Build a room / a dungeon chunk from card + seed. **Deterministic**: every device builds the same map |
| `src/game/dungeon.ts` | Dungeon plans: chunk kinds, `makeDungeon`, `respice` (change what's next) |
| `src/game/progress.ts`, `classes.ts`, `challenge.ts`, `campaigns.ts` | Levels and gear; classes and kinds; dice and challenges; the Missing Prince campaign |
| `src/play/view.ts` | The isometric renderer, effects, controls, fog of war, mini-map |
| `src/gfx/hd.ts` | All art, drawn in code at screen resolution and cached |
| `src/audio/audio.ts` | Speech (browser voices) and synthesized sound effects |
| `web/index.html` | The page and all CSS |
| `test/` | Test suites (`npm test`) |
| `tools/playtest.mjs`, `tools/release.mjs`, `tools/soak.mjs`, `tools/shot/` | Local playtest, release builder, robot soak test, screenshot harness |
| `src/testkit/` | Robots and telemetry for system testing, kept separate from the game (see TESTING.md). `TESTKIT=0` leaves it out of a build |
| `site/story-table.jpg` | The picture on games.julicher.net |

## Releasing a new version

1. Make sure `main` is green in CI, `npm run soak -- --chaos` passes, and you've done the quick checks in PLAYTEST.md.
2. Decide if the **relay protocol** changes (below). If it does, bump `storyTable.protocol` in `package.json`.
3. Bump `version` in `package.json`, commit and push. Then start the release, either way:
   - on GitHub: **Actions → Release → Run workflow**, type the version (`0.2.0`) and a one-line note, or
   - from a terminal: `git tag -a v0.2.0 -m "Chasms you can fall into. Saved dungeons." && git push origin main v0.2.0`

   The **Release** workflow builds `story-table-web.zip`, writes `game.json` with the right address, size
   and checksum, and attaches the zip, `game.json` and `story-table.jpg` to a GitHub release. (Same thing
   locally: `npm run release -- 0.2.0 "notes"` makes them in `release/`.)
4. In `julicher-games`: copy the release's `game.json` and `story-table.jpg` into `games/story-table/`, then
   ```sh
   node tools/validate.mjs games/story-table --fetch
   node tools/fetch.mjs games/story-table      # prints the publish.mjs commands
   ```
   and publish as usual. Never re-upload a different zip under the same tag; make a new version instead.

## The relay protocol version (important)

(Now at 13: the relay's host handover and ledger; 12 quests in the dungeon; 11 dragon form, flying and sky islands; 10 rivers, desert and mountain; 9 hand-made maps.)


Kids and the GM only meet in the relay if they use the same `ver`. Bump `storyTable.protocol` (1 → 2) when an
old kid build and a new GM build could disagree, which in practice means any change to:

- message types or their contents (`src/net/protocol.ts`, `session.ts`, snapshot or event shapes in `sim.ts`)
- **map building**: `room.ts`, `chunk.ts`, `dungeon.ts`, `rng`, or card defaults in `cards.ts`. Kids build
  maps themselves from card + seed, so if the builder changes, an old kid build draws a different map
  from the GM's (walls in the wrong place). This is the easy one to forget.
- movement code shared for prediction (`stepHero`, `moveBody`, `solidAt`)

Art, sound, menus and GM-only screens don't need a bump. When in doubt, bump: the only cost is that
everyone needs to reload the page. Add each new number to `network.versions` (the release script does).

## Staying together on the relay

Story Table follows the relay's rules in `julicher-games/docs/network-games.md` (section 3):

- **The host can change.** Nothing assumes the GM is peer 0: `Meetpoint.host` follows the room's owner
  (`hosted`, `welcome.host`, `owner`), and kids send what's for the GM to it.
- **The GM drops or reloads:** the relay hands the room to a kid, who just keeps it (kids see "waiting for the
  Game Master"). The GM's session names the table in the relay's ledger (`game: {id: table id, key}`); the key
  is a secret only the GM has, saved with the table on the GM's device. Hosting again answers `game-live`, so
  the GM joins its old room and sends `Claim {key}`; the kid keeping it checks the key against the hash the GM
  gave out in `Welcome.tag` and hands the room back with `give`. Same code, nothing for anyone to type.
- **The GM goes quiet** (a frozen or sleeping tab): the GM hosts with `quiet: 10000` and says "still here"
  every 2 seconds from a worker clock, so a tab that's merely in the background keeps the room. If it truly
  freezes, the relay moves the room to a kid (`owner`, `why:"quiet"`), kids see "waiting for the Game Master",
  and when the GM wakes it sends `Claim` to the kid and gets the room back.
- **Everyone drops at once:** the room closes, the ledger keeps its code for 3 minutes, the GM hosts again
  and gets the old code back; kids keep trying that code (`away` until then).
- **The GM closes the table:** it sends `Closing` first, since the room no longer closes when its host leaves.
- **"Let new heroes join" off** is kept by the GM (it answers new heroes with `Reject closed`), not with the
  relay's `lock`, which would also stop a dropped kid (or the GM) getting back in.
- **Telemetry:** every 10 seconds each page sends `tm` with its round trip (timed `ping`s), bytes waiting,
  game step and drawing times (p50/p95), frames a second, reconnects, whether it hosts, and the build. The relay
  also sends the host `perf` scores; Story Table ignores them, since the GM has to host.

`test/relay.test.ts` checks all of this against a local relay.

## Map uploads (the Map Maker's ⬆ Upload button)

Kids and GMs design dungeons in the **🗺️ Map Maker** (works offline; saved in the browser on that device).
**⬆ Upload** sends a dungeon to the site, and **📚 Library → 🌐 From the site** lets anyone copy uploaded
dungeons onto their own device, so a map made at one house can be played at the other.

The game talks to three URLs on its own site (same origin, so the existing CSP already allows it):

| Request | Body / answer |
|---|---|
| `POST /v1/maps` | `{ "kind": "story-table-dungeon", "v": 1, "dungeon": {...} }` → `201 { "id": "..." }` (`413` too big, `429` too many) |
| `GET /v1/maps` | newest first: `[{ "id", "name", "by", "rooms", "at" }]` |
| `GET /v1/maps/<id>` | `{ "id", "at", "dungeon" }` |

`server/maps-server.mjs` is a working implementation with no dependencies. Two ways to use it:

1. **In front of the relay (no relay changes):** run it with `PORT=3401 RELAY=127.0.0.1:3400 DIR=/srv/story-table-maps`
   and point the site's `/v1/` proxy at port 3401 instead of 3400. It answers `/v1/maps` itself and passes
   everything else (WebSockets included) straight through to the relay. `npm run playtest` runs it this way.
2. **Inside the relay:** import `handleMaps(req, res)` from it and call it first in the relay's HTTP handler
   (it returns `true` when it handled the request).

Uploads are JSON files in `DIR`, one per dungeon; delete one to take it down. Limits: 1.5 MB per upload,
20 uploads per address per hour (`MAX_BYTES`, `PER_HOUR`). The server only sanity-checks the shape: every
device checks a map strictly again (sizes, counts, text, links) before it's used, so a bad file can't break
a game. Text in maps is limited to letters and punctuation (no `<` or `>`), but uploads are not moderated:
if the list becomes public beyond family, add a way to hide entries.

## Limits worth knowing

- One table holds the GM plus up to 8 heroes (the relay allows 32; the GM screen offers 2 to 8).
- The relay closes a room 10 minutes after its last message; the GM sends a heartbeat every minute.
- If every player drops at once, the relay keeps the table's code for 3 minutes (the ledger).
- If the GM's page reloads, the table closes and the GM must re-open it; kids rejoin with their heroes
  (heroes, levels, gear and gold live on each kid's own computer). Dungeon progress is not saved yet.
- Voice is the browser's built-in speech. It needs a click on the page first (browsers require it).

## Security

No secrets anywhere in this repo. Every network message is size-checked and validated (`check*` functions)
before use, so a broken or hostile client can't crash the host. The page follows the site's rules: relative
paths, no `eval`, `connect-src 'self'`. The planned AI helper (PLAN.md section 4) must go through a
same-site endpoint on the server so no key ever reaches a browser.
