// The breather between dungeon rooms. Two short parts, both spoken aloud:
//   1. "Room done!": a card for each hero with what they did (coins found, monsters bonked, things smashed).
//   2. The dungeon map: the rooms so far, the party's marker walking along the path to the next room,
//      and question marks for what's further on (the GM can still change those).
//   3. Gear time, on the same screen: "My hero" to change gear or pick rewards, then "I'm ready!".
// When every hero is ready (or the time runs out) the new room fades in. The GM can go now or wait.

import type { PartyMember } from '../net/protocol';
import type { TravelInfo } from '../net/session';
import { heroPortrait } from '../gfx/sprites';
import { say, Pri, sfx } from '../audio/audio';

const ICON: Record<string, string> = {
  entrance: '🚪', hall: '🏛️', tunnels: '🕳️', cave: '🪨', chasm: '🌉', river: '🌊', nest: '🪺', vault: '💰', throne: '👑', lair: '🐉',
};

type Kids = (Node | string | null | undefined | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else (el as any)[k] = v;
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
}

export interface TravelScreen { el: HTMLElement; update(t: TravelInfo): void; close(): void; }

/** Shows the breather over the room. `party` gives names and looks; `gm` adds the GM's buttons. */
export function travelScreen(t0: TravelInfo, party: () => PartyMember[], myId?: string,
  gm?: { goNow: () => void; hold: () => void }, kid?: { myHero: () => void; ready: (on: boolean) => void }): TravelScreen {
  let t = t0;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
  const who = (id: string) => party().find(p => p.id === id);

  // ---- part 1: what everyone did
  const best = (k: 'gold' | 'bonks' | 'smashes') => t.sum.reduce((b, s) => (s[k] > (b?.[k] ?? 0) ? s : b), null as TravelInfo['sum'][number] | null);
  const cards = h('div', { class: 'tr-cards' }, ...t.sum.map((s, i) => {
    const m = who(s.id);
    const card = h('div', { class: 'tr-card' + (s.id === myId ? ' mine' : ''), style: `animation-delay:${i * 0.12}s` },
      m ? heroPortrait(m.cls, m.color, 4, i, m.prog.gear, m.kind) : '',
      h('b', {}, m?.name || '?'),
      h('div', { class: 'tr-stats' },
        h('span', { title: 'Coins found' }, `🪙 +${s.gold}`),
        h('span', { title: 'Monsters bonked' }, `👊 ${s.bonks}`),
        h('span', { title: 'Things smashed' }, `💥 ${s.smashes}`)));
    return card;
  }));
  const awards: string[] = [];
  const g = best('gold'), b = best('bonks'), sm = best('smashes');
  if (g && g.gold > 0) awards.push(`${who(g.id)?.name} found the most coins`);
  if (b && b.bonks > 0) awards.push(`${who(b.id)?.name} bonked the most monsters`);
  if (sm && sm.smashes > 1) awards.push(`${who(sm.id)?.name} smashed the most stuff`);
  const summary = h('div', { class: 'tr-part tr-summary' },
    h('h2', {}, `✨ ${t.route[t.from]?.title || 'Room'} — done! ✨`), cards,
    awards.length ? h('p', { class: 'tr-awards' }, awards.map(a => `⭐ ${a}`).join('   ')) : '');

  // ---- part 2: the map
  const nodes = t.route.map((r, i) => {
    const known = i <= t.to;                                       // further on is still a surprise
    return h('div', { class: 'tr-node' + (i < t.to ? ' done' : '') + (i === t.to ? ' next' : '') },
      h('div', { class: 'tr-dot' }, known ? (ICON[r.kind] || '❔') : '❔'),
      h('small', {}, i === t.to ? r.title : i < t.to ? '✓' : ''));
  });
  const path = h('div', { class: 'tr-path' }, ...nodes);
  const me = myId ? who(myId) : undefined;
  const marker = h('div', { class: 'tr-marker' }, me ? heroPortrait(me.cls, me.color, 3, 0, me.prog.gear, me.kind) : h('span', {}, '🚩'));
  const track = h('div', { class: 'tr-track' }, path, marker);
  const next = t.route[t.to];
  const mapPart = h('div', { class: 'tr-part tr-map' },
    h('h2', {}, `Onward to ${next?.title || 'the next room'}…`), track,
    h('p', { class: 'muted' }, `Room ${t.to + 1} of ${t.route.length}`));
  mapPart.hidden = true;

  // ---- who's ready, and the kid's buttons
  const readyRow = h('div', { class: 'tr-ready' });
  const showReady = () => readyRow.replaceChildren(...t.sum.map(s => {
    const m = who(s.id); if (!m) return '';
    const r = t.ready.includes(s.id), b = (t.busy || []).includes(s.id);
    return h('span', { class: 'tr-chip' + (r ? ' ok' : '') }, `${r ? '✅' : b ? '🎒' : '⏳'} ${m.name}`);
  }));
  showReady();
  let iAmReady = false;
  const readyBtn = kid ? h('button', { class: 'btn big', onclick: () => {
    iAmReady = !iAmReady; kid.ready(iAmReady);
    readyBtn!.textContent = iAmReady ? '↩ Wait, not yet' : '✋ I\'m ready!';
    if (iAmReady) { sfx('coin', 0.6); say('Ready!', Pri.Normal); }
  } }, '✋ I\'m ready!') : null;
  const kidBtns = kid ? h('div', { class: 'step-btns center' }, h('button', { class: 'btn', onclick: () => kid.myHero() }, '🎒 My hero (gear and rewards)'), readyBtn) : null;
  const gearPart = h('div', { class: 'tr-gear' }, readyRow, kidBtns);
  gearPart.hidden = true;

  // ---- countdown and the GM's buttons
  const bar = h('div', { class: 'tr-bar' }, h('i', {}));
  const holdBtn = gm ? h('button', { class: 'btn', onclick: () => gm.hold() }, '✋ Wait (I want to talk)') : null;
  const buttons = gm ? h('div', { class: 'step-btns center' }, h('button', { class: 'btn big', onclick: () => gm.goNow() }, '▶ Go in now'), holdBtn) : null;
  const waiting = h('p', { class: 'muted tr-wait' }, '');
  const el = h('div', { class: 'travel' }, h('div', { class: 'tr-box' }, summary, mapPart, gearPart, bar, waiting, buttons));

  const placeMarker = (i: number, animate: boolean) => {
    const node = nodes[i]; if (!node) return;
    const tr = track.getBoundingClientRect(), nr = node.getBoundingClientRect();
    marker.style.transition = animate ? `left ${2.2}s ease-in-out, top 2.2s ease-in-out` : 'none';
    marker.style.left = `${nr.left - tr.left + nr.width / 2}px`;
    marker.style.top = `${nr.top - tr.top}px`;
  };
  const showMap = () => {
    summary.hidden = true; mapPart.hidden = false;
    requestAnimationFrame(() => {
      placeMarker(t.from, false);
      requestAnimationFrame(() => placeMarker(t.to, true));
      nodes[t.to]?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    for (let i = 0; i < 6; i++) later(i * 340, () => sfx('click', 0.25, 0.5 + (i % 2) * 0.15));   // footsteps
    say(`Onward, to ${next?.title || 'the next room'}!`, Pri.Normal);
    later(1200, () => {
      gearPart.hidden = false;
      if (kid) say('Time to change your gear, or pick a reward. Press I\'m ready when you\'re done!', Pri.Normal);
    });
  };
  const runBar = (ms: number) => {
    const i = bar.firstElementChild as HTMLElement;
    i.style.transition = 'none'; i.style.width = '100%';
    requestAnimationFrame(() => requestAnimationFrame(() => { i.style.transition = `width ${ms}ms linear`; i.style.width = '0%'; }));
  };

  // Start: summary first, then the map for the second half.
  sfx('fanfare', 0.6, 1.1);
  const mine = t.sum.find(s => s.id === myId);
  say(mine ? `Room done! You found ${mine.gold} coins${mine.bonks ? ` and bonked ${mine.bonks} monsters` : ''}. ${awards[0] ? awards[0] + '!' : ''}`
    : `Room done! ${awards.join('. ')}`, Pri.Important);
  runBar(t.ms);
  later(Math.min(5000, Math.max(2500, t.ms * 0.45)), showMap);

  const update = (nt: TravelInfo) => {
    t = nt;
    showReady();
    if (myId && iAmReady && !t.ready.includes(myId)) { iAmReady = false; if (readyBtn) readyBtn.textContent = '✋ I\'m ready!'; }
    if ((t.busy || []).length && !t.hold) { bar.classList.add('held'); waiting.textContent = '🎒 Waiting while someone changes gear…'; }
    else if (!t.hold) { bar.classList.remove('held'); waiting.textContent = ''; }
    if (t.hold) {
      const i = bar.firstElementChild as HTMLElement; i.style.transition = 'none'; i.style.width = '100%';
      bar.classList.add('held');
      waiting.textContent = gm ? 'Waiting. Press "Go in now" when they\'re ready.' : '✋ The Game Master is talking…';
      if (holdBtn) holdBtn.hidden = true;
      if (summary.hidden === false) { for (const x of timers.splice(0)) clearTimeout(x); showMap(); }
    }
  };
  return {
    el, update,
    close() { for (const x of timers) clearTimeout(x); el.classList.add('leaving'); setTimeout(() => el.remove(), 450); },
  };
}
