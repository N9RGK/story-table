// How this machine is doing, for the relay's telemetry (julicher-games/docs/network-games.md, "Telemetry"):
// how long a game step and a picture take (p50 and p95, ms) and frames a second. The relay keeps these to show
// how games and links perform; nothing here names the player beyond what the room already has.

const sim: number[] = [], draw: number[] = [];
let frames = 0, since = 0;

function push(a: number[], ms: number) { a.push(ms); if (a.length > 300) a.splice(0, a.length - 300); }
const pct = (a: number[]) => {
  if (!a.length) return undefined;
  const s = [...a].sort((x, y) => x - y), at = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return [Math.round(at(0.5) * 10) / 10, Math.round(at(0.95) * 10) / 10] as [number, number];
};

/** A game step took this long (the GM's simulation). */
export function simTime(ms: number) { push(sim, ms); }
/** A picture took this long to draw (one frame). */
export function drawTime(ms: number) {
  push(draw, ms);
  frames++;
  if (!since) since = performance.now();
}

/** What to report now (and start counting afresh). */
export function readStats() {
  const now = performance.now(), secs = since ? (now - since) / 1000 : 0;
  const out = { sim: pct(sim), draw: pct(draw), fps: secs > 1 ? Math.round(frames / secs) : undefined };
  sim.length = 0; draw.length = 0; frames = 0; since = 0;
  return out;
}
