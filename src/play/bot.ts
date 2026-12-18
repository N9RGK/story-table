// Test bots and live stats, for soak-testing on real devices or with tools/soak.mjs.
//   ?bot=gm&kids=3                a GM that opens a public table, waits for 3 heroes, then runs dungeons forever
//   ?bot=kid                      a hero that joins the newest table (or &code=ABCDEF) and plays by itself
//   ?stats                        just the stats box, for a real player
// Bots only exist when the address asks for them; normal players never see any of this.

export interface Bot { role: 'gm' | 'kid'; code: string; kids: number; name: string; length: 'short' | 'medium' | 'long'; }
const q = new URLSearchParams(location.search);
const role = q.get('bot');
export let BOT: Bot | null = role === 'gm' || role === 'kid' ? {
  role, code: (q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6), kids: Math.max(1, Math.min(8, Number(q.get('kids')) || 1)),
  name: (q.get('name') || '').slice(0, 16), length: (['short', 'medium', 'long'].includes(q.get('length') || '') ? q.get('length') : 'short') as Bot['length'],
} : null;
const SHOW = !!BOT || q.has('stats');
/** Turns this page into a test bot without a special address (the lobby's "Robot player" button). */
export function enableBot(b: Partial<Bot> & { role: Bot['role'] }) {
  BOT = { code: '', kids: 1, name: '', length: 'short', ...b };
  STATS.role = b.role;
  startStats(true);
}

/** Everything a soak test checks. Also on window.__story for scripts. */
export const STATS = {
  role: BOT?.role || (q.has('stats') ? 'player' : ''),
  started: Date.now(),
  code: '', table: '',
  scene: '', scenes: 0, mapHash: '',
  snaps: 0, snapRate: 0, lastSnapAt: 0,
  events: 0, exits: 0, dungeons: 0, chunks: 0,
  heroes: 0, reconnects: 0, rejoins: 0,
  fps: 0, errors: [] as string[],
  note: '',
};
(window as any).__story = STATS;

export function hashTiles(t: Uint8Array) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
export function noteScene(title: string, tiles: Uint8Array) { STATS.scene = title; STATS.scenes++; STATS.mapHash = hashTiles(tiles); }
export function noteSnap() { STATS.snaps++; STATS.lastSnapAt = performance.now(); }

let statsOn = false;
function startStats(show: boolean) {
  if (statsOn) return;
  statsOn = true;
  addEventListener('error', e => { STATS.errors.push(String(e.message || e)); });
  addEventListener('unhandledrejection', e => { STATS.errors.push('promise: ' + String((e as PromiseRejectionEvent).reason?.message || (e as PromiseRejectionEvent).reason)); });
  let frames = 0, last = performance.now(), lastSnaps = 0;
  const tick = (t: number) => { frames++; requestAnimationFrame(tick); if (t - last >= 1000) { STATS.fps = Math.round(frames * 1000 / (t - last)); frames = 0; last = t; } };
  requestAnimationFrame(tick);
  setInterval(() => { STATS.snapRate = STATS.snaps - lastSnaps; lastSnaps = STATS.snaps; }, 1000);
  if (show) {
    const box = document.createElement('pre');
    box.className = 'stats-box';
    document.body.append(box);
    setInterval(() => {
      const age = STATS.lastSnapAt ? Math.round(performance.now() - STATS.lastSnapAt) : -1;
      box.textContent = [
        `${STATS.role.toUpperCase()} ${STATS.table ? '· ' + STATS.table : ''} ${STATS.code ? '· ' + STATS.code : ''}`,
        `up ${Math.round((Date.now() - STATS.started) / 1000)} s · ${STATS.fps} fps`,
        `scene: ${STATS.scene || '-'} (#${STATS.scenes}, map ${STATS.mapHash || '-'})`,
        `state: ${STATS.snapRate}/s, last ${age} ms ago`,
        `heroes ${STATS.heroes} · events ${STATS.events} · exits ${STATS.exits} · dungeons ${STATS.dungeons}`,
        `reconnects ${STATS.reconnects} · errors ${STATS.errors.length}`,
        STATS.note,
      ].filter(Boolean).join('\n');
      box.classList.toggle('bad', STATS.errors.length > 0 || (STATS.scene !== '' && age > 2000));
    }, 500);
  }
}
if (SHOW) startStats(true);
