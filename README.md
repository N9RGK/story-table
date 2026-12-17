# Story Table

A silly tabletop adventure party game for games.julicher.net: the Game Master tells the story, the kids
play it on their tablets. See [PLAN.md](PLAN.md) for the design and milestones.

## Status: milestones 0 and 1 done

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
  Monsters only wander for now: fighting is milestone 2.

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
