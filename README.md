# Story Table

A silly tabletop adventure party game for games.julicher.net: the Game Master tells the story, the kids
play it on their tablets. See [PLAN.md](PLAN.md) for the design and milestones.

## Status: milestone 0

- Browsable list of open tables (auto-refreshing), or join with a 6-letter code
- Hero maker: name (with silly-name dice), 4 classes, 8 colours, saved on the device
- GM opens a table (public or code-only), sees the party, removes heroes, lets new heroes in or not,
  says captions to the table
- Network stability: seats are kept by hero, kids rejoin automatically after a dropped connection, and if
  the GM's connection drops the GM reopens the table and the kids find it again by its table id;
  heartbeat keeps quiet tables alive; every message is validated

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
