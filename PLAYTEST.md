# Playtesting Story Table

## 0. Automated soak test (robots play, about 10 minutes, no people needed)

```sh
npm run soak                                   # bot GM + 4 bot kids in headless Chrome, 10 minutes, local relay
npm run soak -- --kids 6 --minutes 30 --chaos  # kids randomly reload or lose the network and come back
npm run soak -- --headed                       # watch the browsers play
npm run soak -- --url https://games.julicher.net/play/story-table/   # against the live site
```

A bot GM opens a table and runs dungeons forever: it sends the party on at every door or stairs, sometimes
changes what's next, gives XP, and plays a preset room between dungeons. Bot kids join, hunt monsters, smash
things, head for the way on, emote and level up. Every 5 seconds the script checks that every kid is in the
same place as the GM, built the identical map, is getting about 20 updates a second, and has no errors.
It writes `soak-out/report.md` with a timeline and a screenshot of every player, and exits with an error if
anything went wrong. (Frame rates in the report are low because many browsers share one computer.)

**On real devices:** on any computer, press **🤖 Robot** next to a table in the list (or next to "Join with
code") and that page becomes a robot hero at that table. **👀 Watch** joins without a hero, to see the whole
game and hear the story (grown-ups, siblings, or a screen for the room); up to 6 people can watch, and the
GM's screen shows who. For a robot GM, open **⚙️ Advanced** in the lobby: Normal, Crazy (does something random
every few seconds), or Custom (choose each action and the timing), how many heroes to wait for, and a seed to
make a run repeatable. **🔗 Copy test link** gives an address that starts the same robot GM on another
device. All settings are listed in TESTING.md. Each shows a green stats box in the corner
(it turns red if updates stop or an error happens). A real player can add `?stats` to see the same box.
Mix them: you as the real GM with `?stats`, and bot kids on spare computers, to fill the table.

## 1. Quick local stability check (before every release, about 30 minutes)

Two or three computers on the same Wi-Fi. On one of them, in this repo: `npm run playtest`, then open the
printed `http://192.168.x.x:8080/play/story-table/` address everywhere. (Next to the `julicher-games` folder.)

Pass if all of these work:

- [ ] GM opens a table; kids see it in the list and join; also join by typing the code
- [ ] Kids make heroes (try a mermaid or dragonkin if the GM allows them); hero pictures look right
- [ ] GM types in "Say something": it appears and is **spoken** on kids' screens (click the page first)
- [ ] Start a preset room: everyone moves smoothly, fights, smashes barrels, coins fly to the right hero
- [ ] A kid gets knocked out, becomes a ghost, and is brought back by standing next to a friend
- [ ] Puzzle room: plates or levers open the gate; the chest behind it opens
- [ ] Build a dungeon (Short): explore with fog of war and the mini-map; cross a chasm bridge
- [ ] Reach the door/stairs: everyone hears it; GM changes what's next ("it's the throne room!") and sends
      them through; everyone arrives in the same new place
- [ ] Beat the boss; level up and loot cards appear; gear shows on the hero
- [ ] Close a kid's browser tab and reopen it: they rejoin with the same hero, level and gold
- [ ] Turn a kid's Wi-Fi off for 10 seconds and back on: they reconnect
- [ ] 20 minutes of play with no freezes, stutters or errors

If something fails, note what happened just before, and send the GM's and the kid's browser console
(F12 → Console) if there are red lines.

## 2. A family session across houses (games.julicher.net)

- **One GM for everyone.** The GM opens the table on games.julicher.net; kids at both houses open the same
  site and join the table (it's in the list, or read out the code). Up to 8 heroes per table.
- **Hearing the GM:** the game speaks what the GM *types*, but the GM's own voice only reaches the other
  house over a call. Run a phone, Discord or video call between the houses, with the GM on speaker.
- **Each kid on their own computer**, keyboard recommended, sound on. Headphones help in a noisy room.
- **The GM's computer must stay on the page** the whole session (it is the host). Plug it in, turn off sleep.
- **A good first session:** 10 minutes of hero making and a silly preset room, then a Short dungeon,
  then the first chapter of The Missing Prince. About 60 to 90 minutes with breaks.
- **Hidden helpers for the GM:** the ✨/😕 counts on each hero card show who's had a rough time; the
  "😈" button quietly tips the dice against mean behaviour.

## Between rounds: tweak and update without stopping

- **Tune by eye:** press F2 for live sliders (sizes, text, light, buttons). See TESTING.md.
- **New version mid-session:** reload the GM page and press **🔁 Pick it up again**; kids come back by
  themselves. The room restarts, but heroes, levels, quest and dungeon progress carry on.

## 3. What to write down

Fun first: when did kids laugh, cheer or get bored? Then: anything confusing, anything that broke, which
class and kind each kid picked, how long rooms and dungeon parts took, and what they asked to do that the
game couldn't do yet. Those notes decide the next milestone.
