// Live tuning: every number worth adjusting by eye, in one place. The renderer and the page read these
// every frame (or via CSS variables), so changing one updates the screen at once, mid-game, no reload.
// Values are saved on this device. The 🎛️ Tune panel (testkit) edits them; "Copy" gives JSON to make
// them the new defaults here.

export interface TuneDef { label: string; group: string; min: number; max: number; step: number; def: number; css?: string; unit?: string; }

export const TUNE_DEFS = {
  // The map
  zoom:        { group: 'Map', label: 'Zoom', min: 0.5, max: 2.5, step: 0.05, def: 1 },
  sharpness:   { group: 'Map', label: 'Sharpness (lower = smoother on slow computers)', min: 0.35, max: 1, step: 0.05, def: 1 },
  autoSpeed:   { group: 'Map', label: 'Lower sharpness by itself when slow (0 off, 1 on)', min: 0, max: 1, step: 1, def: 1 },
  wallHeight:  { group: 'Map', label: 'Wall height', min: 0.3, max: 1.6, step: 0.05, def: 0.95 },
  camera:      { group: 'Map', label: 'Camera follow speed', min: 1, max: 20, step: 0.5, def: 6 },
  shake:       { group: 'Map', label: 'Screen shake', min: 0, max: 3, step: 0.1, def: 1 },
  // Characters
  heroSize:    { group: 'Characters', label: 'Hero size', min: 0.5, max: 2, step: 0.05, def: 1 },
  monsterSize: { group: 'Characters', label: 'Monster size', min: 0.5, max: 2, step: 0.05, def: 1 },
  shadow:      { group: 'Characters', label: 'Shadow darkness', min: 0, max: 1, step: 0.05, def: 0.32 },
  // Labels and markers
  nameSize:    { group: 'Labels', label: 'Name and text size', min: 0.4, max: 2.5, step: 0.05, def: 1 },
  names:       { group: 'Labels', label: 'Show hero names (0 off, 1 on)', min: 0, max: 1, step: 1, def: 1 },
  edgeArrows:  { group: 'Labels', label: 'Arrows to heroes off screen (0 off)', min: 0, max: 2.5, step: 0.05, def: 1 },
  heartSize:   { group: 'Labels', label: 'Hearts under heroes', min: 0, max: 2.5, step: 0.05, def: 1 },
  barSize:     { group: 'Labels', label: 'Monster health bars', min: 0, max: 2.5, step: 0.05, def: 1 },
  bubbleSize:  { group: 'Labels', label: 'Speech bubbles', min: 0.4, max: 2.5, step: 0.05, def: 1 },
  // Light
  torches:     { group: 'Light', label: 'Torch glow', min: 0, max: 1, step: 0.02, def: 0.22 },
  vignette:    { group: 'Light', label: 'Dark corners', min: 0, max: 1, step: 0.05, def: 0.45 },
  night:       { group: 'Light', label: 'Night darkness', min: 0, max: 1, step: 0.02, def: 0.82 },
  fog:         { group: 'Light', label: 'Fog of war darkness', min: 0, max: 1, step: 0.05, def: 1 },
  sight:       { group: 'Light', label: 'How far heroes see (tiles)', min: 2, max: 15, step: 0.5, def: 6.5 },
  // Effects
  sparks:      { group: 'Effects', label: 'Spark size', min: 0.3, max: 3, step: 0.05, def: 1 },
  // Mini-map
  miniSize:    { group: 'Mini-map', label: 'Mini-map size', min: 0, max: 2.5, step: 0.05, def: 1 },
  miniAlpha:   { group: 'Mini-map', label: 'Mini-map see-through', min: 0.2, max: 1, step: 0.05, def: 0.92, css: '--mini-alpha' },
  // Screen (buttons and text around the map)
  uiScale:     { group: 'Screen', label: 'Menus and text size', min: 0.7, max: 1.8, step: 0.05, def: 1, css: '--ui-scale' },
  buttonSize:  { group: 'Screen', label: 'Action button size', min: 0.6, max: 2, step: 0.05, def: 1, css: '--btn-scale' },
  hudSize:     { group: 'Screen', label: 'Hearts and gold (top left)', min: 0.6, max: 2.5, step: 0.05, def: 1, css: '--hud-scale' },
  captionSize: { group: 'Screen', label: 'Story caption size', min: 0.6, max: 2.5, step: 0.05, def: 1, css: '--caption-scale' },
} satisfies Record<string, TuneDef>;

export type TuneKey = keyof typeof TUNE_DEFS;
export const TUNE_KEYS = Object.keys(TUNE_DEFS) as TuneKey[];
const STORE = 'st.tune';

/** The live values. Read these directly (tune.zoom) wherever the number is used. */
export const tune = Object.fromEntries(TUNE_KEYS.map(k => [k, TUNE_DEFS[k].def])) as Record<TuneKey, number>;
const listeners: ((k: TuneKey) => void)[] = [];

export function setTune(k: TuneKey, v: number, save = true) {
  const d: TuneDef = TUNE_DEFS[k];
  if (!Number.isFinite(v)) return;
  tune[k] = Math.max(d.min, Math.min(d.max, v));
  if (d.css && typeof document !== 'undefined') document.documentElement.style.setProperty(d.css, String(tune[k]));
  if (save) persist();
  for (const f of listeners) f(k);
}
export function onTune(f: (k: TuneKey) => void) { listeners.push(f); return () => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; }
/** Only the values that differ from the defaults (what "Copy" gives, and what's saved). */
export function changedTunes(): Partial<Record<TuneKey, number>> {
  const out: Partial<Record<TuneKey, number>> = {};
  for (const k of TUNE_KEYS) if (tune[k] !== TUNE_DEFS[k].def) out[k] = tune[k];
  return out;
}
export function applyTunes(values: Record<string, unknown>, save = true) {
  for (const k of TUNE_KEYS) if (typeof values[k] === 'number') setTune(k, values[k] as number, false);
  if (save) persist();
}
export function resetTunes() { for (const k of TUNE_KEYS) setTune(k, TUNE_DEFS[k].def, false); persist(); }
function persist() { try { localStorage.setItem(STORE, JSON.stringify(changedTunes())); } catch { /* private mode */ } }

// Load this device's saved values (and set the CSS variables) as soon as the game starts.
if (typeof localStorage !== 'undefined') {
  try { applyTunes(JSON.parse(localStorage.getItem(STORE) || '{}'), false); } catch { /* ignore a bad value */ }
  for (const k of TUNE_KEYS) { const d: TuneDef = TUNE_DEFS[k]; if (d.css) document.documentElement.style.setProperty(d.css, String(tune[k])); }
}
