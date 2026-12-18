// The lobby's ⚙️ Advanced box: start a robot GM (Normal, Crazy, or Custom with every action and timing
// adjustable), set up robot heroes, and copy a link that starts exactly the same test on another device.
import { ACTIONS, ACTION_IDS, PRESETS, TestConfig, toQuery, isCrazy } from './config';
import { CLASSES } from '../net/protocol';

type Kids = (string | Node | false | null | undefined)[];
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) (e as any)[k] = v; else if (k === 'class') e.className = v; else (e as any)[k] = v;
  for (const k of kids) if (k !== false && k !== null && k !== undefined) e.append(k);
  return e;
}

const WEIGHTS: [string, number][] = [['Off', 0], ['Rare', 1], ['Some', 3], ['Often', 6]];

export function advancedPanel(cfg: TestConfig, start: { gm(c: TestConfig): void; tune: { open(): void; button(on: boolean): void; buttonOn(): boolean } }): HTMLElement {
  if (!cfg.bot) cfg.gm.start = 'manual';            // from the lobby, wait for Start by default (time to add players and robots)
  let preset: 'normal' | 'crazy' | 'custom' = isCrazy(cfg) ? 'crazy' : 'normal';
  const body = el('div', { class: 'advanced-body' });
  const chips = <T,>(all: readonly T[], cur: () => T, label: (t: T) => string, set: (t: T) => void) =>
    el('div', { class: 'step-btns' }, ...all.map(t => el('button', { class: 'chip' + (t === cur() ? ' on' : ''), type: 'button', onclick: () => { set(t); render(); } }, label(t))));
  const g = cfg.gm;
  const render = () => {
    const link = () => location.origin + location.pathname + '?' + toQuery({ ...cfg, bot: 'gm' });
    const fabBox = el('input', { type: 'checkbox', checked: start.tune.buttonOn(), onchange: (e: Event) => start.tune.button((e.target as HTMLInputElement).checked) });
    body.replaceChildren(
      el('h2', {}, '🎛️ Tune the look'),
      el('p', { class: 'muted small' }, 'Sliders for sizes, text, light, the mini-map and the buttons. Changes show at once, even in the middle of a game, and are saved on this device. Press F2 any time to open them.'),
      el('div', { class: 'step-btns' }, el('button', { class: 'btn ghost', type: 'button', onclick: start.tune.open }, '🎛️ Open the sliders'),
        el('label', { class: 'check' }, fabBox, ' Show a 🎛️ button on this device')),
      el('h2', {}, '🤖 Robot Game Master'),
      el('p', { class: 'muted small' }, 'This page opens a public table and runs it by itself: dungeons, doors, rewards, forever. Heroes join from other computers (real kids, or 🤖 Robot players). For testing before a real game.'),
      chips(['normal', 'crazy', 'custom'] as const, () => preset, p => ({ normal: '🙂 Normal', crazy: '🤪 Crazy', custom: '🛠️ Custom' })[p], p => {
        preset = p;
        if (p !== 'custom') { const fresh = PRESETS[p](); g.crazy = fresh.gm.crazy; g.partTimeout = fresh.gm.partTimeout; }
      }),
      el('p', { class: 'muted small' }, preset === 'normal' ? 'Plays like a calm GM: waits at each door or stairs, then sends everyone on.'
        : preset === 'crazy' ? 'Also does something random every few seconds: nonsense, dice, quests, loot, levels, changing or skipping rooms, locking the table. A stress test.'
        : 'Choose exactly what the robot GM does, and how often.'),
      preset !== 'custom' ? '' : el('div', { class: 'custom-actions' },
        ...ACTION_IDS.map(a => el('label', { class: 'action-row' }, el('span', {}, ACTIONS[a].label),
          el('select', { onchange: (e: Event) => { g.crazy.actions[a] = Number((e.target as HTMLSelectElement).value); } },
            ...WEIGHTS.map(([n, v]) => el('option', { value: String(v), selected: g.crazy.actions[a] === v }, n))))),
        el('label', { class: 'action-row' }, el('span', {}, 'Seconds between random actions'),
          el('select', { onchange: (e: Event) => { const [lo, hi] = (e.target as HTMLSelectElement).value.split('-').map(Number); g.crazy.every = [lo, hi]; } },
            ...['0.5-1', '1-2', '2-6', '5-15', '20-40'].map(v => el('option', { value: v, selected: g.crazy.every.join('-') === v }, v)))),
        el('label', { class: 'action-row' }, el('span', {}, 'Seconds before moving on if nobody reaches the door'),
          el('select', { onchange: (e: Event) => { g.partTimeout = Number((e.target as HTMLSelectElement).value); } },
            ...[20, 60, 120, 240, 600].map(v => el('option', { value: String(v), selected: g.partTimeout === v }, String(v))))),
        el('label', { class: 'action-row' }, el('span', {}, 'Chance of changing what\'s next at each door'),
          el('select', { onchange: (e: Event) => { g.respice = Number((e.target as HTMLSelectElement).value); } },
            ...[0, 0.2, 0.4, 0.7, 1].map(v => el('option', { value: String(v), selected: g.respice === v }, Math.round(v * 100) + '%')))),
      ),
      el('p', { class: 'muted small label' }, 'Robot heroes the robot GM brings itself (they run in its page):'),
      chips([0, 1, 2, 3, 4, 5, 6, 7] as const, () => g.robots, n => String(n), n => { g.robots = n; }),
      el('p', { class: 'muted small label' }, 'Start the adventure:'),
      chips(['manual', 0, 1, 2, 3, 4, 6, 8] as const, () => g.start === 'manual' ? 'manual' : g.kids,
        k => k === 'manual' ? '▶ When I press Start' : k === 0 ? 'Right away' : `When ${k} hero${k === 1 ? ' is' : 'es are'} in`,
        k => { if (k === 'manual') g.start = 'manual'; else { g.start = 'heroes'; g.kids = k; } }),
      chips(['short', 'medium', 'long'] as const, () => g.length, l => ({ short: 'Short dungeons', medium: 'Medium', long: 'Long' })[l], l => { g.length = l; }),
      chips(['mixed', 'dungeon', 'cave', 'forest', 'desert', 'mountain', 'sky'] as const, () => g.theme, t => ({ mixed: 'All places', dungeon: '🏰', cave: '🪨', forest: '🌲', desert: '🏜️', mountain: '🏔️', sky: '☁️' })[t], t => { g.theme = t; }),
      el('label', { class: 'action-row' }, el('span', {}, 'Repeatable run (seed number, blank = random)'),
        el('input', { class: 'seed-input', value: cfg.seed === null ? '' : String(cfg.seed), inputMode: 'numeric', placeholder: 'random',
          oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); cfg.seed = v === '' || !Number.isFinite(Number(v)) ? null : Math.floor(Number(v)); } })),
      el('div', { class: 'step-btns' },
        el('button', { class: 'btn', type: 'button', onclick: () => start.gm(cfg) }, isCrazy(cfg) ? '🤪 Start the robot GM' : '🤖 Start the robot GM'),
        el('button', { class: 'btn ghost', type: 'button', title: 'A link that starts this exact robot GM on any device',
          onclick: async (e: Event) => { const b = e.target as HTMLButtonElement; try { await navigator.clipboard.writeText(link()); b.textContent = '✅ Link copied'; } catch { prompt('Copy this link:', link()); } } }, '🔗 Copy test link')),
      el('h2', {}, '🤖 Robot heroes'),
      el('p', { class: 'muted small' }, 'The 🤖 buttons next to each table turn this page into a robot hero that plays by itself. Pick its class here (or leave it random):'),
      chips(['random', ...CLASSES] as const, () => cfg.kid.cls, c => c === 'random' ? '🎲 Random' : c, c => { cfg.kid.cls = c; }),
    );
  };
  render();
  body.hidden = true;
  const toggle = el('button', { class: 'tiny advanced-toggle', type: 'button', onclick: () => { body.hidden = !body.hidden; toggle.textContent = body.hidden ? '⚙️ Advanced' : '⚙️ Hide advanced'; } }, '⚙️ Advanced');
  return el('div', { class: 'advanced' }, toggle, body);
}
