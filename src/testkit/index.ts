// The testkit: robot GMs, robot heroes and telemetry for system testing. It is a separate layer: it only
// uses the game's public pieces (sessions, rooms, the renderer's Pilot hook) and the few app functions the
// app hands it (TestApp). The game never depends on it, and building with TESTKIT=0 swaps this file for
// off.ts (same functions, doing nothing), so the robots aren't shipped at all.
//
// Configuration: config.ts (one TestConfig, from a link, the Advanced box or tools/soak.mjs).
import type { GmSession, KidSession } from '../net/session';
import type { Hero } from '../net/protocol';
import type { Pilot } from '../play/pilot';
import { fromQuery, TestConfig } from './config';
import { STATS, observe, startTelemetry } from './telemetry';
import { Autopilot } from './autopilot';
import { runGmBot, control } from './gm-bot';
import { startRobotKid, Target, KidApp } from './kid-bot';
import { advancedPanel as panel } from './panel';
import { installTuner, openTuner, showTuneButton, tuneButtonOn } from './tune-panel';

export const ENABLED = true;          // the build swaps in off.ts when TESTKIT=0

/** What the app lends the testkit: its own screens, so robots join and host exactly like people do. */
export interface TestApp extends KidApp {
  gmTable(opts: { table: string; gm: string; max: number; public: boolean; shared?: boolean; rules?: any }): void;
  lobbyScreen(): void;
}

let cfg: TestConfig = fromQuery(new URLSearchParams(location.search));
let app: TestApp | null = null;
if (ENABLED && cfg.stats) startTelemetry(true);
if (ENABLED && typeof document !== 'undefined') installTuner();

/** True on a robot's page (its own settings restart it, so the app doesn't offer to resume it). */
export function isRobotPage() { return ENABLED && cfg.bot !== null; }

/** Called once at startup. Returns true if a robot took over this page (so the app skips the lobby). */
export function boot(a: TestApp): boolean {
  app = a;
  if (!ENABLED || !cfg.bot) return false;
  if (cfg.bot === 'gm') startRobotGm(cfg); else { robotBanner(true); startRobotKid(a, cfg); }
  return true;
}

export function startRobotGm(c: TestConfig) {
  if (!ENABLED || !app) return;
  cfg = { ...c, bot: 'gm', stats: true };
  startTelemetry(true);
  const crazy = Object.values(cfg.gm.crazy.actions).some(w => w > 0);
  app.gmTable({ table: (crazy ? 'Crazy Robot Table ' : 'Robot Table ') + Math.floor(Math.random() * 900 + 100), gm: crazy ? 'Wild Botty' : 'Botty',
    max: 8, public: true, shared: true });
}
export function startRobotKid2(target: Target) {
  if (!ENABLED || !app) return;
  cfg = { ...cfg, bot: 'kid', stats: true };
  robotBanner(true);
  startTelemetry(true);
  startRobotKid(app, cfg, target);
}

/** The GM screen calls this with its session: telemetry, and the robot GM if this page is one.
 *  Returns the robot GM's control panel (start, add robot heroes, open a tab to play), to show on the screen. */
export function attachGm(session: GmSession): HTMLElement[] {
  if (!ENABLED) return [];
  if (cfg.stats) observe(session, 'gm');
  if (cfg.bot !== 'gm') return [];
  runGmBot(session, cfg);
  return [robotGmPanel(session)];
}

function robotGmPanel(gm: GmSession): HTMLElement {
  const box = document.createElement('div');
  box.className = 'robot-gm-panel';
  const btn = (label: string, title: string, on: () => void, cls = 'btn') => { const b = document.createElement('button'); b.className = cls; b.type = 'button'; b.textContent = label; b.title = title; b.onclick = on; return b; };
  const render = () => {
    const heroes = [...gm.party.values()].filter(p => p.online);
    const robots = control.robots.length, people = heroes.length - heroes.filter(h => control.robots.some(r => r.hero.id === h.id)).length;
    const head = document.createElement('h2'); head.textContent = control.started ? '🤖 Robot GM is running' : '🤖 Robot GM is waiting';
    const info = document.createElement('p'); info.className = 'muted small';
    info.textContent = `${people} player${people === 1 ? '' : 's'} and ${robots} robot hero${robots === 1 ? '' : 'es'} at the table. `
      + (control.started ? 'Anyone can still join.' : 'Join from other tabs or computers, add robots, then press Start.');
    const row = document.createElement('div'); row.className = 'step-btns';
    if (!control.started) row.append(btn('▶ Start the adventure', 'Begin now with whoever is here', () => { control.startNow(); render(); }));
    row.append(
      btn('➕ Robot hero', 'Add a robot hero that plays by itself (runs in this page)', () => { if (gm.code) control.addRobot(gm.code, cfg.kid.cls).then(render); }, 'btn ghost'),
      btn('➖', 'Remove the newest robot hero', () => { control.removeRobot(); setTimeout(render, 300); }, 'btn ghost'),
    );
    const row2 = document.createElement('div'); row2.className = 'step-btns';
    row2.append(
      btn('🎮 Open a tab to play', 'Opens the game in a new tab: join this table there as a hero', () => window.open(location.pathname, '_blank'), 'btn ghost'),
      btn('👀 Open a tab to watch', 'Opens the game in a new tab to watch', () => window.open(location.pathname, '_blank'), 'btn ghost'),
    );
    box.replaceChildren(head, info, row, row2);
  };
  control.changed = render;
  gm.on('party', render);
  render();
  return box;
}

/** A hero's table screen calls this: telemetry, and for a robot hero, a pilot and automatic reward picks. */
export function attachKid(session: KidSession, watch: boolean): { pilot?: Pilot; autoPick: boolean } {
  if (!ENABLED) return { autoPick: false };
  if (cfg.stats) observe(session, watch ? 'watcher' : 'kid');
  return cfg.bot === 'kid' && !watch ? { pilot: new Autopilot(), autoPick: true } : { autoPick: false };
}

/** A robot hero whose table closed goes looking for another one. But if a person pressed Leave, the page
 *  stops being a robot for good: it's theirs again (it used to rejoin by itself, which looked like a bug). */
export function kidLeftTable(userLeft = false) {
  if (!ENABLED || cfg.bot !== 'kid' || !app) return;
  if (userLeft) { stopRobot(); return; }
  robotTimer = setTimeout(() => { if (cfg.bot === 'kid') startRobotKid(app!, cfg); }, 3000);
}
let robotTimer: ReturnType<typeof setTimeout> | undefined;

/** This page stops being a robot hero (the Stop button, or Leave). */
export function stopRobot() {
  if (robotTimer) clearTimeout(robotTimer);
  cfg = { ...cfg, bot: null };
  try { sessionStorage.removeItem('st.robotHero'); } catch { /* fine */ }
  if (location.search.includes('bot=')) history.replaceState(null, '', location.pathname);   // a reload won't start it again
  robotBanner(false);
}

/** While a page is a robot hero, say so plainly, with a way out. */
function robotBanner(on: boolean) {
  document.getElementById('robot-banner')?.remove();
  if (!on) return;
  const bar = document.createElement('div');
  bar.id = 'robot-banner';
  bar.textContent = '🤖 This page is a robot hero, playing by itself. ';
  const stop = document.createElement('button'); stop.className = 'tiny'; stop.textContent = 'Stop the robot';
  stop.onclick = () => { stopRobot(); app?.lobbyScreen(); };
  bar.append(stop);
  document.body.append(bar);
}

/** The 🤖 button next to a table in the lobby (none when the testkit is left out). */
export function robotButton(target: () => Promise<Target | null> | Target, look: 'side' | 'ghost'): HTMLElement[] {
  if (!ENABLED) return [];
  const b = document.createElement('button');
  b.type = 'button';
  b.title = 'Turn this page into a robot hero that plays by itself (for testing)';
  if (look === 'side') { b.className = 'table-side'; b.append('🤖'); const s = document.createElement('small'); s.textContent = 'Robot'; b.append(s); }
  else { b.className = 'btn ghost'; b.textContent = '🤖 Robot'; }
  b.onclick = async () => {
    if (!confirm('Turn THIS page into a robot hero that plays by itself? (For testing. Press Leave or "Stop the robot" to get your page back.)')) return;
    const t = await target(); if (t) startRobotKid2(t);
  };
  return [b];
}

export function advancedPanel(): HTMLElement[] {
  return ENABLED ? [panel(cfg, { gm: startRobotGm, tune: { open: openTuner, button: showTuneButton, buttonOn: tuneButtonOn } })] : [];
}

export { STATS };
export type { Target, Hero };
