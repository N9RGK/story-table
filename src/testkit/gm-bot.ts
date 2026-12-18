// The robot GM: waits for heroes, runs dungeons forever (sending the party on at each break, sometimes
// changing what's next, giving XP), plays a preset room between dungeons, and, if any crazy actions are
// switched on, does one of those every few seconds as well. Uses only the GM session's public controls.
import type { GmSession } from '../net/session';
import type { SimEvent } from '../game/sim';
import { PRESET_ROOMS, THEMES } from '../game/cards';
import { makeDungeon, CHUNK_KINDS } from '../game/dungeon';
import { TestConfig, ACTION_IDS, isCrazy, makeRng } from './config';
import { RUN } from './crazy';
import { STATS } from './telemetry';

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function runGmBot(gm: GmSession, cfg: TestConfig) {
  const g = cfg.gm, rng = makeRng(cfg.seed);
  const flags = { exit: false, cleared: false };
  gm.on('event', (e: SimEvent) => { if (e.k === 'exit') flags.exit = true; if (e.k === 'cleared') flags.cleared = true; });
  const online = () => [...gm.party.values()].filter(p => p.online).length;
  const until = async (f: () => boolean, ms: number) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await pause(250); } return false; };
  STATS.mode = isCrazy(cfg) ? 'crazy' : 'normal';
  STATS.note = `waiting for ${g.kids} hero(es)`;
  await until(() => online() >= g.kids, 60000);
  gm.beginAdventure();
  if (isCrazy(cfg)) crazyLoop(gm, cfg, makeRng(cfg.seed === null ? null : cfg.seed + 1));
  const lines = ['Welcome, brave heroes!', 'You hear something squeaking in the dark…', 'Smash everything! (Not each other.)', 'The torches flicker. Onward!'];
  for (let round = 1; ; round++) {
    gm.say(lines[round % lines.length]);
    const theme = g.theme === 'mixed' ? THEMES[round % THEMES.length] : g.theme;
    const plan = makeDungeon(theme, g.length, Math.floor(rng() * 2 ** 31), `Robot Dungeon ${round}`);
    gm.startDungeon(plan); STATS.dungeons++; STATS.chunks++;
    for (;;) {
      flags.exit = false; flags.cleared = false;
      STATS.note = `dungeon ${round}, part ${(gm.dungeon?.index ?? 0) + 1}/${plan.chunks.length}`;
      if (!await until(() => flags.exit, g.partTimeout * 1000)) STATS.note += ' (timed out; moving on)';
      await pause(3000);
      if (!gm.dungeon) break;                                      // a crazy action ended it
      if (rng() < g.respice) gm.respiceNext(CHUNK_KINDS[1 + Math.floor(rng() * (CHUNK_KINDS.length - 1))]);
      if (g.xp) gm.giveXpAll(g.xp);
      if (!gm.nextChunk()) break;
      STATS.chunks++;
    }
    await until(() => flags.cleared, 60000);
    gm.leaveDungeon(); gm.endScene();
    await pause(4000);
    if (g.roomsBetween) {
      gm.say('Phew! A quick room before the next dungeon.');
      flags.cleared = false;
      gm.startScene(PRESET_ROOMS[Math.floor(rng() * PRESET_ROOMS.length)]);
      await until(() => flags.cleared, 120000);
      gm.endScene();
      await pause(4000);
    }
  }
}

async function crazyLoop(gm: GmSession, cfg: TestConfig, rng: () => number) {
  const w = cfg.gm.crazy.actions, total = ACTION_IDS.reduce((n, a) => n + w[a], 0);
  const [lo, hi] = cfg.gm.crazy.every;
  for (;;) {
    await pause((lo + rng() * (hi - lo)) * 1000);
    let r = rng() * total;
    for (const a of ACTION_IDS) {
      if ((r -= w[a]) > 0) continue;
      try { RUN[a]({ gm, rng }); STATS.actions++; STATS.note = 'crazy: ' + a; } catch (e: any) { STATS.errors.push(`crazy ${a}: ${e.message}`); }
      break;
    }
  }
}
