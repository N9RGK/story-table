// Telemetry: what a soak test checks, gathered by listening to the game's own session events, so the game
// doesn't report anything itself. Shown in the stats box and on window.__story (for tools/soak.mjs).

import type { GmSession, KidSession } from '../net/session';
import type { Room } from '../game/room';

export const STATS = {
  role: '', mode: '', started: Date.now(),
  code: '', table: '',
  scene: '', scenes: 0, mapHash: '',
  snaps: 0, snapRate: 0, lastSnapAt: 0,
  events: 0, exits: 0, dungeons: 0, chunks: 0, actions: 0,
  heroes: 0, robots: 0, reconnects: 0, rejoins: 0,
  fps: 0, errors: [] as string[],
  note: '',
};

export function hashTiles(t: Uint8Array) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

/** Listens to a session (GM or kid) and keeps STATS up to date. Works the same for both. */
export function observe(session: GmSession | KidSession, role: string) {
  STATS.role = role;
  const s = session as any;
  s.on('scene', (card: { title: string }, _seed: number, room: Room) => { STATS.scene = card.title; STATS.scenes++; STATS.mapHash = hashTiles(room.tiles); });
  s.on('endscene', () => { STATS.scene = ''; });
  s.on('state', () => { STATS.snaps++; STATS.lastSnapAt = performance.now(); });
  s.on('event', (e: { k: string }) => { STATS.events++; if (e.k === 'exit') STATS.exits++; });
  s.on('party', (p?: { online: boolean }[]) => {
    const list = Array.isArray(p) ? p : [...(s.party?.values?.() ?? [])];
    STATS.heroes = list.filter((m: any) => m.online).length;
  });
  s.on('hosted', (code: string) => { STATS.code = code; });
  s.on('welcome', () => { STATS.table = s.table || STATS.table; STATS.note = ''; });
  s.on('reconnecting', () => { STATS.reconnects++; });
  s.on('rejoined', () => { STATS.rejoins++; });
  if (s.opts?.table) STATS.table = s.opts.table;
}

let started = false;
/** Starts counting frames and errors, and (if show) the stats box in the corner. */
export function startTelemetry(show: boolean) {
  if (started) return;
  started = true;
  (window as any).__story = STATS;
  addEventListener('error', e => { STATS.errors.push(String(e.message || e)); });
  addEventListener('unhandledrejection', e => { const r = (e as PromiseRejectionEvent).reason; STATS.errors.push('promise: ' + String(r?.message || r)); });
  let frames = 0, last = performance.now(), lastSnaps = 0;
  const tick = (t: number) => { frames++; requestAnimationFrame(tick); if (t - last >= 1000) { STATS.fps = Math.round(frames * 1000 / (t - last)); frames = 0; last = t; } };
  requestAnimationFrame(tick);
  setInterval(() => { STATS.snapRate = STATS.snaps - lastSnaps; lastSnaps = STATS.snaps; }, 1000);
  if (!show) return;
  const box = document.createElement('pre');
  box.className = 'stats-box';
  box.title = 'Test stats (click to fold away)';
  let folded = false;
  box.onclick = () => { folded = !folded; box.classList.toggle('folded', folded); };
  document.body.append(box);
  setInterval(() => {
    const age = STATS.lastSnapAt ? Math.round(performance.now() - STATS.lastSnapAt) : -1;
    if (folded) { box.textContent = `📊 ${STATS.snapRate}/s${STATS.errors.length ? ' · ⚠️ ' + STATS.errors.length : ''}`; box.classList.toggle('bad', STATS.errors.length > 0); return; }
    box.textContent = [
      `${(STATS.role || 'player').toUpperCase()}${STATS.mode ? ' (' + STATS.mode + ')' : ''} ${STATS.table ? '· ' + STATS.table : ''} ${STATS.code ? '· ' + STATS.code : ''}`,
      `up ${Math.round((Date.now() - STATS.started) / 1000)} s · ${STATS.fps} fps`,
      `scene: ${STATS.scene || '-'} (#${STATS.scenes}, map ${STATS.mapHash || '-'})`,
      `state: ${STATS.snapRate}/s, last ${age} ms ago`,
      `heroes ${STATS.heroes}${STATS.robots ? ' (' + STATS.robots + ' robots here)' : ''} · events ${STATS.events} · exits ${STATS.exits} · dungeons ${STATS.dungeons}${STATS.actions ? ' · crazy ' + STATS.actions : ''}`,
      `reconnects ${STATS.reconnects} · errors ${STATS.errors.length}`,
      STATS.note,
    ].filter(Boolean).join('\n');
    box.classList.toggle('bad', STATS.errors.length > 0 || (STATS.scene !== '' && age > 2000));
  }, 500);
}
