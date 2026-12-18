// 🎛️ Tune: a floating panel of sliders for every live tuning value (src/play/tune.ts). Changes show at once,
// mid-game, with no reload, and are saved on this device. Open it with F2, the 🎛️ button (if switched on in
// ⚙️ Advanced), or the Advanced box. "Copy" puts the changed values on the clipboard as JSON, to paste on
// another device or to make them the defaults in tune.ts.
import { TUNE_DEFS, TUNE_KEYS, TuneDef, TuneKey, tune, setTune, onTune, changedTunes, applyTunes, resetTunes } from '../play/tune';

let panel: HTMLDivElement | null = null;
let offSync: (() => void) | null = null;
const BUTTON = 'st.tuneButton';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: (string | Node)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) (e as any)[k] = v;
  e.append(...kids);
  return e;
}

export function toggleTuner() { if (panel) closeTuner(); else openTuner(); }
export function closeTuner() { offSync?.(); offSync = null; panel?.remove(); panel = null; }

export function openTuner() {
  if (panel) return;
  panel = el('div', { className: 'tuner' });
  const head = el('div', { className: 'tuner-head' }, el('b', {}, '🎛️ Tune'), el('span', { className: 'tuner-hint' }, 'live · saved on this device'));
  const close = el('button', { className: 'tiny', textContent: '✕', title: 'Close (F2)', onclick: closeTuner });
  head.append(close);
  const body = el('div', { className: 'tuner-body' });
  const rows = new Map<TuneKey, { input: HTMLInputElement; out: HTMLSpanElement; row: HTMLElement }>();
  const groups = [...new Set(TUNE_KEYS.map(k => (TUNE_DEFS[k] as TuneDef).group))];
  for (const g of groups) {
    const box = el('details', { open: g === 'Characters' || g === 'Labels' || g === 'Screen' }, el('summary', {}, g));
    for (const k of TUNE_KEYS.filter(k => (TUNE_DEFS[k] as TuneDef).group === g)) {
      const d: TuneDef = TUNE_DEFS[k];
      const out = el('span', { className: 'tuner-val' });
      const input = el('input', { type: 'range', min: String(d.min), max: String(d.max), step: String(d.step), value: String(tune[k]),
        oninput: () => setTune(k, Number(input.value)) });
      const row = el('label', { className: 'tuner-row', title: 'Double-click to put back the default' }, el('span', {}, d.label), input, out);
      row.ondblclick = () => setTune(k, d.def);
      rows.set(k, { input, out, row });
      box.append(row);
    }
    body.append(box);
  }
  const sync = (k?: TuneKey) => {
    for (const [key, r] of rows) {
      if (k && k !== key) continue;
      r.input.value = String(tune[key]);
      r.out.textContent = String(Math.round(tune[key] * 100) / 100);
      r.row.classList.toggle('changed', tune[key] !== (TUNE_DEFS[key] as TuneDef).def);
    }
  };
  offSync = onTune(k => sync(k));
  const foot = el('div', { className: 'tuner-foot' },
    el('button', { className: 'tiny', textContent: '📋 Copy', title: 'Copy the changed values as JSON',
      onclick: async (e: Event) => { const t = JSON.stringify(changedTunes(), null, 1); try { await navigator.clipboard.writeText(t); (e.target as HTMLElement).textContent = '✅ Copied'; } catch { prompt('Copy these values:', t); } } }),
    el('button', { className: 'tiny', textContent: '📥 Paste', title: 'Paste values copied on another device',
      onclick: async () => { let t = ''; try { t = await navigator.clipboard.readText(); } catch { t = prompt('Paste the values:') || ''; } try { applyTunes(JSON.parse(t)); sync(); } catch { alert('That doesn\'t look like tuning values.'); } } }),
    el('button', { className: 'tiny', textContent: '↺ Reset all', onclick: () => { if (confirm('Put every value back to its default?')) { resetTunes(); sync(); } } }),
  );
  panel.append(head, body, foot);
  document.body.append(panel);
  sync();
  // drag by the title bar
  let drag: { x: number; y: number; l: number; t: number } | null = null;
  head.onpointerdown = e => { if ((e.target as HTMLElement).tagName === 'BUTTON') return; const r = panel!.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top }; head.setPointerCapture(e.pointerId); };
  head.onpointermove = e => { if (!drag || !panel) return; panel.style.left = drag.l + e.clientX - drag.x + 'px'; panel.style.top = drag.t + e.clientY - drag.y + 'px'; panel.style.right = 'auto'; };
  head.onpointerup = () => { drag = null; };
}

/** F2 opens and closes the panel anywhere; the floating 🎛️ button is there if switched on for this device. */
export function installTuner() {
  addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); toggleTuner(); } });
  if (localStorage.getItem(BUTTON) === '1') showTuneButton(true);
}
let fab: HTMLButtonElement | null = null;
export function showTuneButton(on: boolean) {
  try { localStorage.setItem(BUTTON, on ? '1' : '0'); } catch {}
  if (on && !fab) { fab = el('button', { className: 'tune-fab', textContent: '🎛️', title: 'Tune the look (F2)', onclick: toggleTuner }); document.body.append(fab); }
  if (!on && fab) { fab.remove(); fab = null; }
}
export const tuneButtonOn = () => localStorage.getItem(BUTTON) === '1';
