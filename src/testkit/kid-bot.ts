// Robot heroes: make a hero (per browser tab, so a reload rejoins as the same hero), find a table, and play
// it with the Autopilot. The app's own join screens do the joining; this only decides where and as whom.
import { Lobby } from '../net/session';
import { DEFAULT_RULES, ADVANCED_CLASSES, ADVANCED_KINDS, COLORS, newId, checkRules } from '../net/protocol';
import type { Hero, TableRules } from '../net/protocol';
import { newProgress } from '../game/progress';
import { sillyHeroName } from '../game/classes';
import type { TestConfig } from './config';
import { STATS } from './telemetry';

export type Target = { room?: string; code?: string; tid?: string; table: string; rules?: TableRules };
export interface KidApp { heroes(): Hero[]; saveHero(h: Hero): void; kidTable(hero: Hero, target: Target): void; }

export function robotHero(app: KidApp, cfg: TestConfig): Hero {
  const saved = app.heroes().find(x => x.id === sessionStorage.getItem('st.robotHero'));
  if (saved) return saved;
  const classes = DEFAULT_RULES.classes.filter(c => !ADVANCED_CLASSES.includes(c)), kinds = DEFAULT_RULES.kinds.filter(k => !ADVANCED_KINDS.includes(k));
  const cls = cfg.kid.cls === 'random' ? classes[Math.floor(Math.random() * classes.length)] : cfg.kid.cls;
  const hero: Hero = { id: newId(), name: cfg.kid.name || sillyHeroName(), cls, color: COLORS[Math.floor(Math.random() * COLORS.length)],
    kind: kinds[Math.floor(Math.random() * kinds.length)], prog: newProgress(cls), gold: 0 };
  app.saveHero(hero);
  sessionStorage.setItem('st.robotHero', hero.id);
  return hero;
}

/** Joins the given table, the configured code, or the newest public table (waiting until one appears). */
export async function startRobotKid(app: KidApp, cfg: TestConfig, target?: Target) {
  const hero = robotHero(app, cfg);
  if (target) return app.kidTable(hero, target);
  if (cfg.kid.code) return app.kidTable(hero, { code: cfg.kid.code, table: 'table ' + cfg.kid.code });
  const lobby = new Lobby();
  STATS.note = 'looking for a table…';
  for (;;) {
    try {
      const r = (await lobby.rooms()).sort((a, b) => a.age - b.age)[0];
      if (r) {
        lobby.close();
        const info = r.info || {};
        return app.kidTable(hero, { room: r.room, tid: info.tid, table: r.name, rules: info.rules ? checkRules(info.rules) : undefined });
      }
    } catch { /* no server yet: keep trying */ }
    await new Promise(res => setTimeout(res, 2000));
  }
}
