// Story Table: lobby, hero maker, GM table and kids' table (milestone 0).

import { goalLine, suggestQuest, GOAL_KINDS, MAX_GOALS } from './game/quest';
import type { Goal, GoalKind } from './game/quest';
import { GmSession, SavedTable, KidSession, Lobby, TableInfo } from './net/session';
import { CLASSES, COLORS, KINDS, Hero, HeroClass, HeroColor, HeroKind, PartyMember, cleanName, newId, TableRules, checkRules, DEFAULT_RULES, ADVANCED_CLASSES, ADVANCED_KINDS } from './net/protocol';
import type { RoomListing } from './net/meetpoint';
import { heroPortrait, colorSwatch } from './gfx/sprites';
import { CLASS_INFO, KIND_INFO, sillyHeroName, sillyTableName } from './game/classes';
import { RoomView } from './play/view';
import * as TK from './testkit';
import { StoryOverlay } from './play/story-overlay';
import { DIFFS, Diff, TableState } from './game/challenge';
import { revealLoot, levelUpCard, pickUpgrade, myHeroPanel } from './play/hero-ui';
import { upgradeChoices, newProgress, PACKABLE, POCKET, ITEMS, POCKET_ITEMS, levelForXp, pendingPicks, itemName, itemIcon } from './game/progress';
import { PRESET_ROOMS, RoomCard, THEMES, Theme } from './game/cards';
import { makeDungeon, CHUNK_KINDS, CHUNK_INFO, kindFromWords, DungeonPlan, ChunkKind } from './game/dungeon';
import { CAMPAIGNS, Step } from './game/campaigns';
import { say as speak, Pri, settings as audio, saveSettings, englishVoices, setGmMode, gmMode, sfx, stopSpeaking } from './audio/audio';
import type { Room } from './game/room';
import type { Snapshot, SimEvent, PaceName } from './game/sim';
import { PACES } from './game/sim';
import { travelScreen, TravelScreen } from './play/travel';
import { mapMakerScreen } from './editor/editor';
import { loadLibrary, toPlan } from './editor/model';

// ---------------------------------------------------------------- tiny DOM helpers

type Kids = (Node | string | null | undefined | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k.startsWith('data-')) el.setAttribute(k, String(v));
    else if (v !== undefined && v !== null && v !== false) (el as any)[k] = v;
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c as any);
  return el;
}
const app = document.getElementById('app')!;
let cleanup: (() => void)[] = [];
function screen(...kids: Kids) {
  for (const f of cleanup.splice(0)) f();
  document.body.classList.remove('playing', 'gm-wide');
  setGmMode(false);
  app.replaceChildren(h('div', { class: 'screen' }, ...kids));
  window.scrollTo(0, 0);
}
function toast(msg: string) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
const backToSite = () => h('a', { class: 'site-link', href: '../../' }, '← All games');

// ---------------------------------------------------------------- sound and voice settings (per device)

function audioButton() {
  return h('button', { class: 'tiny audio-btn', title: 'Sound and voice', onclick: audioPanel }, audio.sounds || audio.speak ? '🔊' : '🔇');
}
function audioPanel() {
  document.querySelector('.audio-panel')?.remove();
  const voices = englishVoices();
  const check = (label: string, get: () => boolean, set: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox', checked: get(), onchange: () => { set(c.checked); saveSettings(); } });
    return h('label', { class: 'check' }, c, ' ' + label);
  };
  const voice = h('select', { onchange: () => { audio.voice = voice.value; saveSettings(); speak('Hello! This is my voice.', Pri.Important); } },
    h('option', { value: '' }, 'Default voice'), ...voices.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === audio.voice }, v.name)));
  const range = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) => {
    const r = h('input', { type: 'range', min, max, step, value: String(get()), oninput: () => { set(Number(r.value)); saveSettings(); } });
    return h('label', {}, label + ' ', r);
  };
  const panel = h('div', { class: 'audio-panel' },
    h('h2', {}, '🔊 Sound and voice'),
    gmMode ? check('Read things aloud on this device (you\'re the GM, so it\'s usually off)', () => audio.gmSpeak, v => { audio.gmSpeak = v; if (!v) stopSpeaking(); })
      : check('Read things aloud', () => audio.speak, v => { audio.speak = v; if (!v) stopSpeaking(); }),
    check('Sound effects', () => audio.sounds, v => { audio.sounds = v; }),
    voices.length ? h('label', {}, 'Voice ', voice) : h('p', { class: 'muted' }, 'This device has no built-in voices.'),
    range('Speed', 0.6, 1.4, 0.1, () => audio.rate, v => { audio.rate = v; }),
    range('Volume', 0, 1, 0.1, () => audio.volume, v => { audio.volume = v; }),
    h('div', { class: 'step-btns' },
      h('button', { class: 'btn', onclick: () => { sfx('coin'); setTimeout(() => sfx('bonk'), 200); speak('Ready for adventure!', Pri.Important); } }, 'Test'),
      h('button', { class: 'btn', onclick: () => { panel.remove(); document.querySelectorAll('.audio-btn').forEach(b => b.textContent = audio.sounds || audio.speak ? '🔊' : '🔇'); } }, 'Done')),
  );
  document.body.append(panel);
}

// ---------------------------------------------------------------- saved heroes and settings

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('st.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('st.' + k, JSON.stringify(v)); } catch {} },
};
const heroes = () => store.get<Hero[]>('heroes', []);
function saveHero(hero: Hero) { store.set('heroes', [hero, ...heroes().filter(x => x.id !== hero.id)].slice(0, 12)); }
const forgetTable = () => store.set('gmTable', null);
/** A table this device was running (saved in the last 20 minutes), to offer to pick up again. */
function savedTable(): SavedTable | null {
  const t = store.get<SavedTable | null>('gmTable', null);
  return t && t.v === 1 && Date.now() - t.at < 20 * 60_000 ? t : null;
}
function forgetHero(id: string) { store.set('heroes', heroes().filter(x => x.id !== id)); }

// ---------------------------------------------------------------- lobby (browsable tables)

function resumeBanner() {
  const t = savedTable();
  if (!t) return '';
  const mins = Math.max(1, Math.round((Date.now() - t.at) / 60000));
  const box = h('div', { class: 'resume-banner' },
    h('b', {}, `🔁 You were running ${t.opts.table}`),
    h('span', { class: 'muted' }, `${t.party.length} hero${t.party.length === 1 ? '' : 'es'}${t.dungeon ? ' · in ' + t.dungeon.plan.title : ''}${t.scene ? ' · ' + t.scene.card.title : ''} · ${mins} min ago`),
    h('div', { class: 'step-btns' },
      h('button', { class: 'btn', onclick: () => gmTable({ ...t.opts, shared: t.opts.shared ?? true, rules: t.rules }, t) }, '▶ Pick it up again'),
      h('button', { class: 'tiny', onclick: () => { forgetTable(); box.remove(); } }, 'Forget it')));
  return box;
}

/** The Map Maker: design dungeons room by room (works offline; saved on this device; Upload sends them to the site). */
function mapMaker() {
  screen();
  document.body.classList.add('gm-wide', 'map-making');
  const mm = mapMakerScreen({ back: lobbyScreen, hero: heroes()[0] });
  app.replaceChildren(mm.el);
  cleanup.push(() => { mm.dispose(); document.body.classList.remove('map-making'); });
}

// While playing, a clicked button gives the keyboard back: otherwise Space (attack) would "click" it again
// (for example, toggling Pause), and the hero seemed stuck.
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement)?.closest?.('button');
  if (b && document.body.classList.contains('playing')) setTimeout(() => b.blur(), 0);
}, true);

function lobbyScreen() {
  const list = h('div', { class: 'tables' }, h('p', { class: 'muted' }, 'Looking for tables…'));
  const code = h('input', { class: 'code-input', placeholder: 'CODE', maxLength: 6, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false });
  const lobby = new Lobby();
  let timer: any;

  const refresh = async () => {
    try {
      const rooms = (await lobby.rooms()).sort((a, b) => a.age - b.age);
      list.replaceChildren(...(rooms.length ? rooms.map(roomRow) : [h('p', { class: 'muted' },
        'No open tables right now. Ask your Game Master for a code, or be the Game Master yourself!')]));
    } catch {
      list.replaceChildren(h('p', { class: 'muted' }, 'Can\'t reach the game server. Trying again…'));
    }
  };
  const roomRow = (r: RoomListing) => {
    const info: Partial<TableInfo> = r.info || {};
    const heroes = Math.max(0, r.players - 1);
    const target: Target = { room: r.room, tid: info.tid, table: r.name, rules: info.rules ? checkRules(info.rules) : undefined };
    return h('div', { class: 'table-line' },
      h('button', { class: 'table-row', onclick: () => heroPicker(target) },
        h('span', { class: 'table-name' }, r.name),
        h('span', { class: 'table-meta' },
          `GM ${info.gm || '?'} · ${heroes} hero${heroes === 1 ? '' : 'es'} · ${info.status === 'playing' ? 'adventuring' : 'gathering'}${info.closed ? ' · 🔒 no new heroes' : ''}`)),
      h('button', { class: 'table-side', title: 'Watch without playing', onclick: () => watchTable(target) }, '👀', h('small', {}, 'Watch')),
      ...TK.robotButton(() => target, 'side'));
  };
  const codeTarget = async (): Promise<Target | null> => {
    const c = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 6) { toast('A table code has 6 letters.'); return null; }
    const r = await lobby.rooms().then(rs => rs.find(r => r.code === c)).catch(() => undefined);
    const info: Partial<TableInfo> = r?.info || {};
    return { code: c, table: r ? r.name : 'table ' + c, tid: info.tid, rules: info.rules ? checkRules(info.rules) : undefined };
  };

  screen(
    h('div', { class: 'topbar' }, backToSite(), audioButton()),
    h('h1', { class: 'logo' }, 'Story Table'),
    h('p', { class: 'tag' }, 'Your Game Master tells the story. You play it.'),
    resumeBanner(),
    h('h2', {}, 'Join a table'),
    list,
    h('form', { class: 'code-row', onsubmit: (e: Event) => {
      e.preventDefault();
      const c = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length !== 6) return toast('A table code has 6 letters.');
      // Public tables are in the list with their code, which tells us the table's name and allowed heroes.
      // Private tables send their rules when we join (and turn away heroes they don't allow).
      lobby.rooms().then(rs => rs.find(r => r.code === c)).catch(() => undefined).then(r => {
        const info: Partial<TableInfo> = r?.info || {};
        heroPicker({ code: c, table: r ? r.name : 'table ' + c, tid: info.tid, rules: info.rules ? checkRules(info.rules) : undefined });
      });
    } }, code, h('button', { class: 'btn' }, 'Join with code'),
      h('button', { class: 'btn ghost', type: 'button', title: 'Watch without playing', onclick: async () => { const t = await codeTarget(); if (t) watchTable(t); } }, '👀 Watch'),
      ...TK.robotButton(codeTarget, 'ghost')),
    h('div', { class: 'or' }, 'or'),
    h('button', { class: 'btn big gm', onclick: gmSetupScreen }, '🎲 Be the Game Master'),
    h('button', { class: 'btn big mapmaker', onclick: mapMaker }, '🗺️ Map Maker'),
    ...TK.advancedPanel(),
  );
  refresh();
  timer = setInterval(refresh, 3000);
  cleanup.push(() => { clearInterval(timer); lobby.close(); });
}

// ---------------------------------------------------------------- hero picker and maker

type Target = { room?: string; code?: string; tid?: string; table: string; rules?: TableRules };

/** Advanced heroes unlock once any hero on this device has reached level 5. */
const unlocked = () => heroes().some(x => x.prog && levelForXp(x.prog.xp) >= 5);
function allowed(t: Target, cls: HeroClass, kind: HeroKind) {
  const r = t.rules || DEFAULT_RULES;
  if (!r.classes.includes(cls) || !r.kinds.includes(kind)) return 'off';
  if (r.unlocks && !unlocked() && (ADVANCED_CLASSES.includes(cls) || ADVANCED_KINDS.includes(kind))) return 'locked';
  return 'ok';
}

function heroPicker(target: Target) {
  const saved = heroes();
  if (!saved.length) return heroMaker(target);
  speak(`Who's going? Tap your hero, or make a new one.`, Pri.Normal);
  screen(
    h('button', { class: 'back', onclick: lobbyScreen }, '← Back'),
    h('h1', {}, `Who's going to ${target.table}?`),
    h('div', { class: 'hero-grid' }, ...saved.map(hero => {
      const ok = !target.rules || (target.rules.classes.includes(hero.cls) && target.rules.kinds.includes(hero.kind || 'human'));
      return h('div', { class: 'hero-card' + (ok ? '' : ' off') },
        h('button', { class: 'hero-pick', onclick: () => {
          if (!ok) { speak(`${hero.name} can't come to this table today. Pick another hero!`, Pri.Important); return toast('Not at this table today'); }
          speak(hero.name, Pri.Chatter); kidTable(hero, target);
        } },
          heroPortrait(hero.cls, hero.color, 5, undefined, hero.prog?.gear, hero.kind), h('b', {}, `${hero.name}${hero.prog ? ' ★' + levelForXp(hero.prog.xp) : ''}`),
          h('small', {}, `${hero.kind && hero.kind !== 'human' ? KIND_INFO[hero.kind].name + ' ' : ''}${CLASS_INFO[hero.cls].name}`)),
        h('button', { class: 'tiny', title: 'Forget this hero', onclick: () => { forgetHero(hero.id); heroPicker(target); } }, '✕'));
    })),
    h('button', { class: 'btn big', onclick: () => heroMaker(target) }, '✨ Make a new hero'),
  );
}

function heroMaker(target: Target) {
  let cls: HeroClass = 'warrior';
  let kind: HeroKind = 'human';
  let color: HeroColor = COLORS[Math.floor(Math.random() * COLORS.length)];
  const kinds = h('div', { class: 'pack-row' });
  const name = h('input', { class: 'name-input', maxLength: 16, value: sillyHeroName(), autocomplete: 'off' });
  const preview = h('div', { class: 'preview' });
  const classes = h('div', { class: 'class-grid' });
  const swatches = h('div', { class: 'swatches' });
  const packRow = h('div', { class: 'pack-row' });
  let packed: string[] = ['apple', 'rope'];

  const render = () => {
    preview.replaceChildren(heroPortrait(cls, color, 8, 0, {}, kind));
    kinds.replaceChildren(...KINDS.map(k => {
      const info = KIND_INFO[k], state = allowed(target, cls === 'warrior' ? 'warrior' : cls, k);
      if (state === 'off') return '';
      return h('button', { class: 'pack' + (k === kind ? ' on' : '') + (state === 'locked' ? ' locked' : ''), title: info.name, onclick: () => {
        if (state === 'locked') { sfx('click', 1, 0.5); return speak(`${info.name} is locked. Get any hero to level 5 to unlock it!`, Pri.Important); }
        kind = k; render(); sfx('pop'); speak(`${info.name}. ${info.blurb}`, Pri.Important);
      } }, heroPortrait(cls, color, 3, 0, {}, k), h('small', {}, (state === 'locked' ? '🔒 ' : '') + info.name));
    }));
    packRow.replaceChildren(...PACKABLE.map(id => {
      const it = POCKET.get(id)!;
      return h('button', { class: 'pack' + (packed.includes(id) ? ' on' : ''), title: it.name, onclick: () => {
        packed = packed.includes(id) ? packed.filter(x => x !== id) : [...packed, id].slice(-2);
        render(); sfx('pop', 0.7, 1.2); speak(`${it.name}. ${it.says}`, Pri.Important);
      } }, h('span', {}, it.icon), h('small', {}, it.name));
    }));
    classes.replaceChildren(...CLASSES.map(c => {
      const info = CLASS_INFO[c], state = allowed(target, c, 'human');
      if (state === 'off') return '';
      return h('button', { class: 'class-card' + (c === cls ? ' on' : '') + (state === 'locked' ? ' locked' : ''), onclick: () => {
          if (state === 'locked') { sfx('click', 1, 0.5); return speak(`The ${info.name} is locked. Get any hero to level 5 to unlock it!`, Pri.Important); }
          cls = c; render(); sfx('pop');
          speak(`${info.name}. ${info.blurb} ${info.buttons.length} buttons: ${info.buttons.join(', ')}.`, Pri.Important);
        } },
        heroPortrait(c, color, 3, undefined, {}, kind), h('b', {}, (state === 'locked' ? '🔒 ' : '') + info.name), h('small', {}, info.blurb),
        h('span', { class: 'hearts' }, '♥'.repeat(info.hearts)),
        h('span', { class: 'buttons' }, info.buttons.length + ' buttons'));
    }));
    swatches.replaceChildren(...COLORS.map(c =>
      h('button', { class: 'swatch' + (c === color ? ' on' : ''), style: `background:${colorSwatch(c)}`, title: c,
        onclick: () => { color = c; render(); sfx('pop', 0.7, 1.4); speak(c, Pri.Important); } })));
  };
  render();
  speak('Make your hero! Pick a kind of hero, and a colour.', Pri.Normal);

  screen(
    h('button', { class: 'back', onclick: () => heroes().length ? heroPicker(target) : lobbyScreen() }, '← Back'),
    h('div', { class: 'topbar' }, h('span', {}), audioButton()),
    h('h1', {}, 'Make your hero'),
    preview,
    h('label', {}, 'Name ', name, h('button', { class: 'tiny dice', title: 'Silly name', onclick: () => { name.value = sillyHeroName(); } }, '🎲')),
    h('h2', {}, 'What kind of hero?'),
    classes,
    h('h2', {}, 'Who are they?'),
    kinds,
    swatches,
    h('h2', {}, '🎒 Pack two things to bring'),
    packRow,
    h('button', { class: 'btn big', onclick: () => {
      const n = cleanName(name.value);
      if (!n) return toast('Your hero needs a name!');
      if (allowed(target, cls, kind) !== 'ok') return toast('Pick a hero that\'s allowed here!');
      const hero: Hero = { id: newId(), name: n, cls, color, kind, prog: { ...newProgress(cls), pocket: [...packed] } };
      saveHero(hero);
      kidTable(hero, target);
    } }, 'Go to the table →'),
  );
}

// ---------------------------------------------------------------- party display

function partyRow(party: PartyMember[]) {
  if (!party.length) return h('p', { class: 'muted' }, 'No heroes yet.');
  return h('div', { class: 'party' }, ...party.map(m =>
    h('div', { class: 'member' + (m.online ? '' : ' away') },
      heroPortrait(m.cls, m.color, 5, undefined, m.prog.gear, m.kind), h('b', {}, `${m.name} ★${levelForXp(m.prog.xp)}`),
      h('small', {}, m.online ? `${CLASS_INFO[m.cls].name} · 🪙 ${m.gold}` : 'wandered off…'))));
}

// ---------------------------------------------------------------- kids' table

async function kidTable(hero: Hero, target: Target, watch = false) {
  const status = h('div', { class: 'status' }, watch ? 'Finding the table…' : 'Walking to the table…');
  // userLeft: the person pressed Leave (or backed out): that always ends robot mode on this page.
  const toLobby = (userLeft = false) => { TK.kidLeftTable(userLeft); lobbyScreen(); };
  const caption = h('div', { class: 'caption' });
  const party = h('div', {});
  const session = new KidSession(hero, undefined, watch);
  const test = TK.attachKid(session, watch);
  let left = false;
  const leave = () => { left = true; session.leave(); toLobby(true); };

  const meNow = () => session.party.find(p => p.id === hero.id);
  const openPick = () => {
    const me = meNow(); if (!me || pendingPicks(me.prog) <= 0) return;
    if (test.autoPick) return session.pick(upgradeChoices(me.prog.picks.length + 2, me.id)[0].id);    // robot heroes take the first reward
    pickUpgrade(me, u => {
      session.pick(u.id);
      setTimeout(() => { const m2 = meNow(); if (m2 && pendingPicks(m2.prog) > 0) openPick(); }, 1500);   // two levels at once: the next pick
    });
  };
  const openHero = () => {
    const me = meNow(); if (!me) return;
    myHeroPanel(me, session.party, { wear: i => session.wearItem(i), use: i => session.usePocket(i), gift: (f, to) => session.gift(f, to), pick: openPick,
      rename: n => { if (session.rename(n)) { hero.name = session.hero.name; saveHero(hero); } } });
  };
  const heroBtn = h('button', { class: 'btn', onclick: openHero }, '🎒 My hero');
  heroBtn.hidden = watch;
  const watchName = h('button', { class: 'btn ghost', title: 'Change the name the Game Master sees', onclick: () => {
    const n = prompt('Your name (the Game Master sees who is watching):', hero.name);
    if (n && session.rename(n)) { hero.name = session.hero.name; store.set('watcherName', hero.name); watchName.textContent = `✏️ ${hero.name}`; }
  } }, `✏️ ${hero.name}`);
  watchName.hidden = !watch;
  const story = h('div', { class: 'story' }, party, h('div', { class: 'step-btns center' }, heroBtn, watchName),
    h('p', { class: 'muted center' }, watch ? '👀 You\'re watching. The adventure appears here when it starts.' : 'Listen to your Game Master! The adventure appears here.'));
  const stage = h('div', { class: 'stage' });
  screen(
    h('div', { class: 'topbar' }, status, h('span', { class: 'topbar-btns' }, audioButton(), h('button', { class: 'tiny', onclick: leave }, 'Leave'))),
    caption,
    story,
    stage,
  );
  let view: RoomView | null = null;
  const endView = () => { view?.dispose(); view = null; story.hidden = false; document.body.classList.remove('playing'); };
  const overlay = new StoryOverlay(() => session.party, hero.id);
  session.on('table', (t: TableState, initial: boolean) => overlay.update(t, initial));
  session.on('scene', (card: RoomCard) => overlay.setRoom(card.title));
  session.on('endscene', () => overlay.setRoom(null));
  if (session.room) overlay.setRoom(session.room.card.title);
  cleanup.push(() => { endView(); overlay.dispose(); if (!left) session.leave(); });
  session.on('scene', (_card: RoomCard, _seed: number, room: Room) => {
    endView();
    story.hidden = true;
    document.body.classList.add('playing');
    view = watch ? new RoomView(room, { party: () => session.party, watcher: true })
      : new RoomView(room, { party: () => session.party, myHeroId: hero.id, onInput: inp => session.sendInput(inp), steal: session.rules.steal, pilot: test.pilot });
    view.onBagButton = openHero; view.onPickButton = openPick;
    stage.append(view.el);
    stage.append(kidPauseBtn);
  });
  session.on('state', (s: Snapshot) => view?.pushState(s));
  session.on('event', (e: SimEvent) => view?.event(e));
  // The room ends: not a sudden blank. The picture fades out under a card saying what happened, then a
  // "hang on" screen stays up until the Game Master starts the next thing.
  const waitCard = h('div', { class: 'wait-card' });
  waitCard.hidden = true;
  story.prepend(waitCard);
  let endTimer: any = null;
  const WHY: Record<string, [string, string, string]> = {
    done:     ['🎉', 'Room done!', 'Great job, heroes! The Game Master is choosing what happens next. Hang on…'],
    finished: ['🏁', 'The end of the dungeon!', 'What an adventure! The Game Master is choosing what happens next. Hang on…'],
    stopped:  ['⏸️', 'The Game Master stopped the room', 'Don\'t worry, you keep all your gold and gear. The Game Master is choosing what happens next. Hang on…'],
  };
  session.on('endscene', (why: string = 'stopped') => {
    const [icon, title, text] = WHY[why] || WHY.stopped;
    waitCard.replaceChildren(h('div', { class: 'wait-icon' }, icon), h('h2', {}, title), h('p', {}, text), h('div', { class: 'wait-dots' }, h('span'), h('span'), h('span')));
    waitCard.hidden = false;
    speak(`${title}. ${text.replace('…', '.')}`, Pri.Important);
    if (why !== 'stopped') sfx('fanfare', 0.5);
    if (!view) return;
    const shade = h('div', { class: 'end-shade' }, h('div', { class: 'end-card' }, h('div', { class: 'wait-icon' }, icon), h('b', {}, title)));
    stage.append(shade);
    clearTimeout(endTimer);
    endTimer = setTimeout(() => { shade.remove(); endView(); }, 2600);
  });
  session.on('scene', () => { clearTimeout(endTimer); stage.querySelector('.end-shade')?.remove(); waitCard.hidden = true; });
  // Between dungeon rooms: the breather (what everyone did, then the map), until the next room arrives.
  let trip: TravelScreen | null = null;
  session.on('travel', (t: any) => {
    if (trip) { trip.update(t); return; }
    trip = travelScreen(t, () => session.party, watch ? undefined : hero.id, undefined,
      watch ? undefined : { myHero: openHero, ready: on => session.ready(on) });
    document.body.append(trip.el);
    if (test.pilot && !watch) setTimeout(() => session.ready(true), 3000);     // robot heroes don't shop for long
    if (!watch) {                                                             // gear or reward screens open: the countdown waits
      let was = false;
      const poll = setInterval(() => {
        if (!trip) { clearInterval(poll); if (was) session.busy(false); return; }
        const now = !!document.querySelector('.modal.hero, .modal.pick, .modal.gift, .modal.loot');
        if (now !== was) { was = now; session.busy(now); }
      }, 400);
    }
  });
  const endTrip = () => { trip?.close(); trip = null; };
  session.on('scene', endTrip); session.on('endscene', endTrip);
  cleanup.push(endTrip);
  // Anyone at the table can pause (button or P); anyone can start it again.
  const kidPauseBtn = h('button', { class: 'pause-btn', title: 'Pause the game for everyone (P)', onclick: () => session.pause(!session.paused) }, '⏸');
  session.on('pause', (on: boolean, by: string) => {
    kidPauseBtn.textContent = on ? '▶' : '⏸';
    kidPauseBtn.title = on ? 'Keep playing (P)' : 'Pause the game for everyone (P)';
    speak(on ? `${by} paused the game.` : 'Back to the adventure!', Pri.Normal);
    setTimeout(() => view?.pausedBy(by), 50);
  });
  const kidKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
    if ((e.key === 'p' || e.key === 'P' || e.key === 'Pause') && view && !e.repeat) session.pause(!session.paused);
  };
  addEventListener('keydown', kidKey);
  cleanup.push(() => removeEventListener('keydown', kidKey));

  const showCaption = (t: string) => {
    caption.replaceChildren(t ? h('div', { class: 'bubble' }, t) : h('div', { class: 'bubble quiet' }, 'The Game Master is getting ready…'));
  };
  showCaption('');
  const names = new Map<string, string>();
  session.on('party', (p: PartyMember[]) => {
    for (const m of p) {                                 // someone changed their name: tell everyone
      const was = names.get(m.id);
      if (was && was !== m.name) { toast(`🏷️ ${was} is now called ${m.name}!`); speak(`${was} is now called ${m.name}!`, Pri.Normal); }
      names.set(m.id, m.name);
    }
    party.replaceChildren(partyRow(p));
    const me = p.find(m => m.id === hero.id);
    if (me && !watch) {                                  // keep the hero's progress on this device too
      hero.prog = me.prog; hero.gold = me.gold; saveHero(hero);
      heroBtn.textContent = pendingPicks(me.prog) > 0 ? '⭐ Level-up reward!' : '🎒 My hero';
      heroBtn.classList.toggle('glowing', pendingPicks(me.prog) > 0);
    }
  });
  session.on('moment', (mo: any) => {
    const who = session.party.find(p => p.id === mo.id);
    const mine = mo.id === hero.id;
    if (mo.k === 'levelup' && who) {
      if (!(view && view.levelUp(mo.id, mo.level))) levelUpCard(who, mo.level, mine);
      if (mine) setTimeout(openPick, 3400);
    } else if (mo.k === 'loot' && who) {
      if (mine) setTimeout(() => { const me = meNow(); if (me) revealLoot(me, mo.item, mo.where, { wear: () => session.wearItem(me.prog.bag.indexOf(mo.item)) }); }, 300);
      else { toast(`${who.name} found ${itemIcon(mo.item)} ${itemName(mo.item)}!`); speak(`${who.name} found the ${itemName(mo.item)}!`, Pri.Chatter); }
    } else if (mo.k === 'gift') {
      const to = session.party.find(p => p.id === mo.to);
      const line = mine ? `You gave ${to?.name} the ${itemName(mo.item)}!` : mo.to === hero.id ? `${who?.name} gave you the ${itemName(mo.item)}! How kind!` : `${who?.name} gave ${to?.name} the ${itemName(mo.item)}!`;
      toast(`🎁 ${line}`); speak(line, Pri.Important); sfx('heal');
    } else if (mo.k === 'locked') {
      if (mine) { speak('It\'s locked! You need a key. Maybe one is hidden somewhere...', Pri.Important); sfx('click', 1, 0.4); toast('🔒 Locked! Find a key.'); }
    } else if (mo.k === 'use' && who) {
      const line = mo.eat ? `${mine ? 'You eat' : who.name + ' eats'} the ${itemName(mo.item)}. Yum!` : `${mine ? 'You hold' : who.name + ' holds'} up the ${itemName(mo.item)}!`;
      toast(`${itemIcon(mo.item)} ${line}`); speak(line, Pri.Normal); sfx(mo.eat ? 'heal' : 'pop');
    }
  });
  session.on('caption', (t: string) => { showCaption(t); if (t) { sfx('pop', 0.5); speak(t, Pri.Important); } });
  session.on('reconnecting', () => { status.textContent = 'Lost the Game Master for a moment… waiting for them to come back'; status.className = 'status warn'; });
  session.on('rejoined', () => { status.textContent = `${watch ? '👀 Watching' : 'At'} ${session.table} with GM ${session.gm}`; status.className = 'status'; });
  session.on('gm', (g: string) => { status.textContent = `${watch ? '👀 Watching' : 'At'} ${session.table} with GM ${g}`; toast(`🏷️ Your Game Master is now ${g}`); });
  session.on('gone', () => { toast('The table has closed.'); toLobby(); });
  session.on('kicked', () => { toast('The Game Master sent you back to the lobby.'); toLobby(); });

  try {
    await session.join(target);
    status.textContent = `${watch ? '👀 Watching' : 'At'} ${session.table} with GM ${session.gm}`;
    if (!session.caption && !watch) speak(`Welcome to ${session.table}! Your Game Master is ${session.gm}.`, Pri.Normal);
  } catch (e: any) {
    if (left) return;
    session.leave();
    if (e.code === 'not-allowed') { toast(e.message); speak(e.message, Pri.Important); return heroPicker({ ...target, rules: session.rules }); }
    toast(e.code === 'no-room' ? 'No table with that code.' : e.code === 'full' ? 'That table is full.'
      : e.code === 'locked' ? 'That table isn\'t letting new heroes in right now.' : (e.message || 'Could not join.'));
    toLobby();
  }
}

// ---------------------------------------------------------------- GM

function gmSetupScreen() {
  const table = h('input', { class: 'name-input', maxLength: 32, value: sillyTableName() });
  const gm = h('input', { class: 'name-input', maxLength: 16, value: store.get('gmName', '') , placeholder: 'Your name' });
  const max = h('select', {}, ...[2, 3, 4, 5, 6, 8].map(n => h('option', { value: String(n), selected: n === 5 }, `${n} heroes`)));
  const pub = h('input', { type: 'checkbox', checked: true });
  const shared = h('input', { type: 'checkbox', checked: store.get('shared', true) });
  const saved = checkRules(store.get('rules', DEFAULT_RULES));
  const clsBoxes = CLASSES.map(c => [c, h('input', { type: 'checkbox', checked: saved.classes.includes(c) })] as const);
  const kindBoxes = KINDS.map(k => [k, h('input', { type: 'checkbox', checked: saved.kinds.includes(k) })] as const);
  const steal = h('input', { type: 'checkbox', checked: saved.steal });
  const unlocks = h('input', { type: 'checkbox', checked: saved.unlocks });
  screen(
    h('button', { class: 'back', onclick: lobbyScreen }, '← Back'),
    h('h1', {}, 'Open a table'),
    h('label', {}, 'Table name ', table, h('button', { class: 'tiny dice', onclick: () => { table.value = sillyTableName(); } }, '🎲')),
    h('label', {}, 'Your name ', gm),
    h('label', {}, 'Up to ', max),
    h('label', { class: 'check' }, pub, ' Show in the list of tables (otherwise heroes need the code)'),
    h('label', { class: 'check' }, shared, ' Shared loot: split all gold between everyone (the fastest smashers still get the bragging points)'),
    h('details', { class: 'rules' }, h('summary', {}, '🧙 Which heroes are allowed today?'),
      h('div', { class: 'rule-grid' }, ...clsBoxes.map(([c, box]) => h('label', { class: 'check' }, box, ' ' + CLASS_INFO[c].name))),
      h('div', { class: 'rule-grid' }, ...kindBoxes.map(([k, box]) => h('label', { class: 'check' }, box, ' ' + KIND_INFO[k].name))),
      h('label', { class: 'check' }, steal, ' Thieves can pickpocket (for older kids)'),
      h('label', { class: 'check' }, unlocks, ' Paladin, Barbarian and Dragonkin must be unlocked (a hero at level 5)')),
    h('button', { class: 'btn big gm', onclick: () => {
      const t = cleanName(table.value, 32), g = cleanName(gm.value);
      if (!t || !g) return toast('Give the table and yourself a name.');
      const rules = checkRules({ classes: clsBoxes.filter(([, b]) => b.checked).map(([c]) => c), kinds: kindBoxes.filter(([, b]) => b.checked).map(([k]) => k),
        steal: steal.checked, unlocks: unlocks.checked });
      store.set('gmName', g); store.set('shared', shared.checked); store.set('rules', rules);
      gmTable({ table: t, gm: g, max: Number(max.value), public: pub.checked, shared: shared.checked, rules });
    } }, 'Open the table'),
  );
}

async function gmTable(opts: { table: string; gm: string; max: number; public: boolean; shared: boolean; rules: TableRules }, saved?: SavedTable) {
  const session = new GmSession(opts);
  if (saved) session.resume(saved);
  const status = h('div', { class: 'status' }, 'Opening the table…');
  const codeBox = h('div', { class: 'code-box' }, '······');
  const party = h('div', { class: 'gm-party' });
  const say = h('input', { class: 'say-input', placeholder: 'Say something to the table…', maxLength: 280 });
  const open = h('input', { type: 'checkbox', checked: true, onchange: () => session.setOpen(open.checked) });
  const begin = h('button', { class: 'btn', onclick: () => session.beginAdventure() }, 'Begin the adventure');
  const showBegun = () => { begin.disabled = true; begin.textContent = 'Adventure under way!'; endAdv.hidden = false; };
  const wrapUp = () => {
    if (!confirm('End the adventure for today?\n\nWhatever is playing stops, and every screen shows "The End" with each hero\'s level and gold. Heroes keep everything for next time.')) return;
    session.endAdventure(); setStory(null);
  };
  const endAdv = h('button', { class: 'btn ghost', title: 'Wrap things up: "The End" on every screen', onclick: wrapUp }, '🏁 End the adventure');
  endAdv.hidden = true;
  session.on('ended', () => { begin.disabled = false; begin.textContent = 'Begin a new adventure'; endAdv.hidden = true; renderGuide(); });
  session.on('begun', showBegun);
  if (session.status === 'playing') showBegun();
  let stopped = false;
  const close = () => { stopped = true; forgetTable(); session.stop(); lobbyScreen(); };

  const renderParty = (p: PartyMember[]) => {
    party.replaceChildren(p.length ? h('div', { class: 'party' }, ...p.map(m =>
      h('div', { class: 'member' + (m.online ? '' : ' away') },
        heroPortrait(m.cls, m.color, 5, undefined, m.prog.gear, m.kind), h('b', {}, `${m.name} ★${levelForXp(m.prog.xp)}`),
        h('small', { class: 'member-hearts', 'data-hero': m.id }, ''),
        h('small', {}, m.online ? `${m.kind && m.kind !== 'human' ? KIND_INFO[m.kind].name + ' ' : ''}${CLASS_INFO[m.cls].name} · 🪙 ${m.gold}` : 'away'),
        h('small', { class: 'gm-only', title: 'Big moments ✨ and setbacks 😕 this session (only you see this)' },
          `✨${session.moments.get(m.id)?.highs || 0} 😕${session.moments.get(m.id)?.lows || 0}`),
        m.prog.pocket.length ? h('small', { title: 'Pocket: ' + m.prog.pocket.map(itemName).join(', ') }, m.prog.pocket.map(itemIcon).join('')) : null,
        m.online ? h('button', { class: 'tiny', title: `Stuck? Pop ${m.name} back near the way in`, onclick: () => { session.unstick(m.id); toast(`📍 ${m.name} is unstuck`); } }, '📍') : null,
        h('button', { class: 'tiny', title: 'Remove from the table', onclick: () => {
          if (confirm(`Remove ${m.name} from the table?`)) session.remove(m.id);
        } }, '✕'))))
      : h('p', { class: 'muted' }, 'Waiting for heroes. Read out the code!'));
  };
  renderParty([]);
  // Live hearts on each hero's card while a room is running (from the game state, a few times a second).
  let heartsAt = 0;
  session.on('state', (snap: Snapshot) => {
    const now = performance.now(); if (now - heartsAt < 250) return; heartsAt = now;
    for (const el of party.querySelectorAll<HTMLElement>('.member-hearts')) {
      const hs = snap.h.find(x => x[0] === el.dataset.hero);
      el.textContent = !hs ? '' : hs[4] & 2 ? '👻 knocked out' : '❤️'.repeat(Math.max(0, hs[5])) + '🤍'.repeat(Math.max(0, hs[6] - hs[5]));
    }
  });
  session.on('endscene', () => party.querySelectorAll<HTMLElement>('.member-hearts').forEach(el => { el.textContent = ''; }));

  // Quests: a main quest and side quests whose goals are laid into the dungeon (quest.ts).
  const questPanel = h('div', { class: 'dice-panel quest-panel' });
  let qDraft: { title: string; main: boolean; goals: { kind: GoalKind; text: string }[]; where: 'spread' | 'here' | 'next' } | null = null;
  const KIND_LABEL: Record<GoalKind, string> = { find: '🔍 Find', beat: '⚔️ Beat', reach: '🚩 Get to', rescue: '🆘 Rescue', story: '📜 Other (you tick it)' };
  const renderQuest = () => {
    const qs = session.quests;
    questPanel.replaceChildren(h('h2', {}, '📜 Quests'));
    const placeTxt = (g: Goal) => g.done ? 'done' : g.kind === 'story' ? 'you tick it' : g.placed ? `in ${g.placed}` : 'waiting for its room';
    for (const q of qs) {
      questPanel.append(h('div', { class: 'gm-quest' + (q.main ? ' main' : '') + (q.done ? ' done' : '') },
        h('div', { class: 'gm-quest-head' }, h('b', {}, `${q.done ? '✅' : q.main ? '⭐' : '•'} ${q.title}`), h('small', {}, q.main ? 'Main quest' : 'Side quest'),
          h('button', { class: 'tiny', title: 'Take this quest away', onclick: () => { if (confirm(`Remove the quest "${q.title}"?`)) session.removeQuest(q.id); } }, '✕')),
        ...q.goals.map(g => h('div', { class: 'gm-goal' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g.done, onchange: () => session.toggleGoal(g.id) }), ` ${g.icon} ${goalLine(g)}`),
          h('small', { class: 'muted' }, placeTxt(g)),
          !g.done && g.kind !== 'story' && !g.placed && session.scene ? h('button', { class: 'tiny', title: 'Put it in the room playing now', onclick: () => session.goalHere(g.id) }, '📍 Here now') : null))));
    }
    if (!qDraft) {
      questPanel.append(h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => { qDraft = { title: '', main: !qs.some(q => q.main && !q.done), goals: [{ kind: 'find', text: '' }], where: session.dungeon ? 'spread' : 'here' }; renderQuest(); } }, '➕ New quest'),
        h('button', { class: 'btn ghost', onclick: () => { const main = !qs.some(q => q.main && !q.done); const idea = suggestQuest(main); qDraft = { ...idea, main, where: session.dungeon ? 'spread' : 'here' }; renderQuest(); } }, '🎲 Suggest one')));
      return;
    }
    const dft = qDraft;
    const title = h('input', { class: 'name-input', placeholder: 'The Stolen Crown', maxLength: 60, value: dft.title, oninput: () => { dft.title = title.value; } }) as HTMLInputElement;
    const rows = dft.goals.map((g, i) => {
      const kind = h('select', { class: 'name-input', onchange: () => { g.kind = kind.value as GoalKind; } },
        ...GOAL_KINDS.map(k => h('option', { value: k, selected: k === g.kind }, KIND_LABEL[k]))) as HTMLSelectElement;
      const text = h('input', { class: 'name-input', placeholder: g.kind === 'beat' ? 'the Goblin Chief' : g.kind === 'reach' ? 'the old well' : g.kind === 'rescue' ? 'Baker Bun' : 'the golden spoon', maxLength: 60, value: g.text, oninput: () => { g.text = text.value; } }) as HTMLInputElement;
      return h('div', { class: 'goal-row' }, kind, text, dft.goals.length > 1 ? h('button', { class: 'tiny', onclick: () => { dft.goals.splice(i, 1); renderQuest(); } }, '✕') : null);
    });
    const where = h('select', { class: 'name-input', onchange: () => { dft.where = where.value as any; } },
      h('option', { value: 'spread', selected: dft.where === 'spread', disabled: !session.dungeon }, 'Spread through the rest of the dungeon'),
      h('option', { value: 'here', selected: dft.where === 'here' }, 'All in the room playing now'),
      h('option', { value: 'next', selected: dft.where === 'next' }, 'In the next room')) as HTMLSelectElement;
    questPanel.append(h('div', { class: 'quest-draft' },
      h('div', { class: 'seg' },
        h('button', { class: 'tiny' + (dft.main ? ' on' : ''), onclick: () => { dft.main = true; renderQuest(); } }, '⭐ Main quest'),
        h('button', { class: 'tiny' + (!dft.main ? ' on' : ''), onclick: () => { dft.main = false; renderQuest(); } }, 'Side quest')),
      title, h('small', { class: 'muted' }, 'Goals (the game puts them in the rooms, with an arrow):'), ...rows,
      dft.goals.length < MAX_GOALS ? h('button', { class: 'tiny', onclick: () => { dft.goals.push({ kind: 'find', text: '' }); renderQuest(); } }, '+ Another goal') : null,
      h('small', { class: 'muted' }, 'Where do the goals go?'), where,
      h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => {
          if (!dft.title.trim()) { title.focus(); toast('Give the quest a name'); return; }
          if (!dft.goals.some(g => g.text.trim())) { toast('Give it at least one goal'); return; }
          if (dft.main && qs.some(q => q.main && !q.done) && !confirm('This replaces the main quest you have now. OK?')) return;
          session.newQuest({ title: dft.title, main: dft.main, goals: dft.goals.filter(g => g.text.trim()), where: dft.where });
          qDraft = null; renderQuest(); toast(`📜 ${dft.main ? 'Main' : 'Side'} quest on every screen`);
        } }, '📜 Start the quest'),
        h('button', { class: 'btn ghost', onclick: () => { qDraft = null; renderQuest(); } }, 'Cancel'))));
  };
  renderQuest();
  session.on('table', () => { if (!qDraft) renderQuest(); });
  session.on('scene', () => { if (!qDraft) renderQuest(); });

  // Rewards: experience, level-ups, gifts from the GM, and a quiet naughtiness marker.
  const rewards = h('div', { class: 'dice-panel' });
  let rewardHero = '';
  const allItems = [...ITEMS.map(i => ({ id: i.id, label: `${i.icon} ${i.name}${i.rare ? ' ★' : ''}` })), ...POCKET_ITEMS.map(i => ({ id: i.id, label: `${i.icon} ${i.name} (pocket)` }))];
  const renderRewards = () => {
    const online = [...session.party.values()].filter(p => p.online);
    if (!online.some(p => p.id === rewardHero)) rewardHero = online[0]?.id || '';
    const item = h('select', {}, ...allItems.map(i => h('option', { value: i.id }, i.label)));
    rewards.replaceChildren(h('h2', {}, '🏆 Rewards'),
      h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => { session.giveXpAll(25); toast('+25 experience for everyone'); } }, '🎉 +25 XP for everyone'),
        h('button', { class: 'btn', onclick: () => { session.giveXpAll(100); toast('+100 experience for everyone'); } }, '🎉 +100 XP')),
      online.length ? h('div', { class: 'step-btns' }, ...online.map(p =>
        h('button', { class: 'chip' + (p.id === rewardHero ? ' on' : ''), onclick: () => { rewardHero = p.id; renderRewards(); } }, p.name))) : h('p', { class: 'muted' }, 'No heroes yet.'),
      rewardHero ? h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => session.levelUp(rewardHero) }, '⭐ Level up!'),
        item, h('button', { class: 'btn', onclick: () => session.grant(rewardHero, item.value) }, '🎁 Give'),
        h('button', { class: 'tiny', title: 'Quietly mark mean behaviour: their dice lean the other way for a few rolls. Only you see this.',
          onclick: () => { session.naughty(rewardHero); toast('Noted. Their luck dips a little for a few rolls.'); } }, '😈')) : '');
  };
  renderRewards();
  session.on('party', () => renderRewards());
  session.on('moment', (mo: any) => {
    const who = session.party.get(mo.id);
    if (mo.k === 'levelup' && who) { if (!(view && view.levelUp(mo.id, mo.level))) levelUpCard(who, mo.level, false); }
    else if (mo.k === 'loot' && who) toast(`${who.name} found ${itemIcon(mo.item)} ${itemName(mo.item)}!`);
    else if (mo.k === 'gift' && who) toast(`🎁 ${who.name} gave ${session.party.get(mo.to)?.name} the ${itemName(mo.item)}!`);
    else if (mo.k === 'use' && who) toast(`${itemIcon(mo.item)} ${who.name} ${mo.eat ? 'eats' : 'holds up'} the ${itemName(mo.item)}!`);
    else if (mo.k === 'locked' && who) toast(`🔒 ${who.name} tried the gate: it's locked (no key yet).`);
  });

  // Rooms: presets, or a hand-written card.
  const cardText = h('textarea', { class: 'card-text', rows: 10, spellcheck: false, value: JSON.stringify(PRESET_ROOMS[0], null, 1) });
  const startRoom = (card: unknown) => {
    try { session.startScene(card); } catch (e: any) { toast(e.message || 'That card has a problem.'); }
  };
  let presets!: HTMLElement;
  const rooms = h('div', { class: 'rooms' },
    h('h2', {}, '⚔️ One quick room'),
    presets = h('div', { class: 'preset-row' }, ...PRESET_ROOMS.map(c =>
      h('button', { class: 'preset', onclick: () => startRoom(c) }, h('b', {}, c.title),
        h('small', {}, `${c.theme}${c.night ? ', night' : ''} · ${c.creatures.map(m => (m.boss ? (m.name || 'boss') : `${m.count} ${m.kind}s`)).join(', ')}`)))),
    h('details', {}, h('summary', {}, 'Write your own room card'),
      cardText,
      h('button', { class: 'btn', onclick: () => {
        let card: unknown;
        try { card = JSON.parse(cardText.value); } catch { return toast('That isn\'t valid JSON.'); }
        startRoom(card);
      } }, 'Start this room')),
  );
  // Story challenges and "try anything" rolls.
  const gmOverlay = new StoryOverlay(() => [...session.party.values()], undefined, false);   // the GM has the panel; just show the dice
  const dicePanel = h('div', { class: 'dice-panel' });
  let diff: Diff = 'tricky', bonus = false, pickHero = '';
  const diffBtns = () => h('div', { class: 'step-btns' }, ...(Object.keys(DIFFS) as Diff[]).map(d =>
    h('button', { class: 'chip' + (d === diff ? ' on' : ''), onclick: () => { diff = d; renderDice(); } },
      `${d === 'easy' ? '🙂 Easy' : d === 'tricky' ? '😬 Tricky' : '🤪 Wild'} (${DIFFS[d]}+)`)),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: bonus, onchange: (e: Event) => { bonus = (e.target as HTMLInputElement).checked; } }), ' +2 for a clever or funny idea'));
  const heroBtns = (sel: string, on: (id: string) => void) => h('div', { class: 'step-btns' }, ...[...session.party.values()].filter(p => p.online).map(p =>
    h('button', { class: 'chip' + (p.id === sel ? ' on' : ''), onclick: () => on(p.id) }, p.name)));
  let mode: '' | 'new' | 'try' = '';
  const renderDice = () => {
    const c = session.table.challenge;
    dicePanel.replaceChildren(h('h2', {}, '🎲 Challenges and dice'));
    if (c) {
      dicePanel.append(
        h('div', { class: 'ch-head' }, h('b', {}, `🎯 ${c.title}`), h('span', {}, ` ⭐ ${c.wins}/${c.need} · 💦 ${c.misses}/3`)),
        ...(c.goal ? [h('p', { class: 'muted' }, c.goal)] : []));
      if (!c.done) {
        dicePanel.append(h('p', {}, 'Whose turn (spotlight):'), heroBtns(c.turn || '', id => { session.spotlight(id); }), diffBtns(),
          h('button', { class: 'btn big', disabled: !c.turn, onclick: () => { if (c.turn) session.roll(c.turn, diff, bonus ? 2 : 0); bonus = false; } },
            `🎲 Roll for ${[...session.party.values()].find(p => p.id === c.turn)?.name || '...'}!`));
      } else {
        dicePanel.append(h('p', {}, c.done === 'won' ? '🎉 They did it!' : '😅 They didn\'t make it.'),
          h('p', { class: 'muted' }, (c.done === 'won' ? c.win : c.lose) || 'Narrate what happens!'));
      }
      dicePanel.append(h('button', { class: 'btn ghostly', onclick: () => session.endChallenge() }, 'End challenge'));
      return;
    }
    if (mode === 'new') {
      const title = h('input', { class: 'name-input', placeholder: 'Cross the wobbly bridge', maxLength: 60 });
      const goal = h('input', { class: 'name-input', placeholder: 'Get everyone across', maxLength: 120 });
      const need = h('select', {}, ...[2, 3, 4, 5].map(n => h('option', { value: String(n), selected: n === 3 }, `${n} successes`)));
      dicePanel.append(h('label', {}, 'Challenge ', title), h('label', {}, 'Goal ', goal), h('label', {}, 'Needs ', need, ' before 3 misses'),
        h('div', { class: 'step-btns' },
          h('button', { class: 'btn', onclick: () => { mode = ''; session.startChallenge({ title: title.value || 'A challenge', goal: goal.value, need: Number(need.value) }); } }, '🎯 Start'),
          h('button', { class: 'tiny', onclick: () => { mode = ''; renderDice(); } }, 'Cancel')));
      return;
    }
    if (mode === 'try') {
      const what = h('input', { class: 'name-input', placeholder: 'lasso the Goblin King with a belt', maxLength: 120 });
      if (!pickHero) pickHero = [...session.party.values()].find(p => p.online)?.id || '';
      dicePanel.append(h('p', {}, 'Who\'s trying?'), heroBtns(pickHero, id => { pickHero = id; renderDice(); }),
        h('label', {}, 'Tries to ', what), diffBtns(),
        h('div', { class: 'step-btns' },
          h('button', { class: 'btn big', disabled: !pickHero, onclick: () => { session.roll(pickHero, diff, bonus ? 2 : 0, what.value, 'try'); bonus = false; } }, '🎲 Roll!'),
          h('button', { class: 'tiny', onclick: () => { mode = ''; renderDice(); } }, 'Close')));
      return;
    }
    dicePanel.append(h('div', { class: 'step-btns' },
      h('button', { class: 'btn', onclick: () => { mode = 'new'; renderDice(); } }, '🎯 New challenge'),
      h('button', { class: 'btn', onclick: () => { mode = 'try'; renderDice(); } }, '🎲 Try anything')));
  };
  renderDice();
  session.on('table', (t: TableState) => { gmOverlay.update(t); renderDice(); });
  session.on('scene', (card: RoomCard) => gmOverlay.setRoom(card.title));
  session.on('endscene', () => gmOverlay.setRoom(null));
  session.on('party', () => renderDice());

  // The built-in campaign: chapters to read, rooms to play, challenges to run.
  const sayIt = (text: string) => { session.say(text); toast('Shown on every screen'); };
  const stepEl = (st: Step) => {
    switch (st.kind) {
      case 'say': return h('div', { class: 'step say' }, h('p', {}, st.text), h('button', { class: 'tiny', title: 'Show on every screen', onclick: () => sayIt(st.text) }, '📢'));
      case 'note': return h('div', { class: 'step note' }, h('p', {}, '🎲 GM tip: ' + st.text));
      case 'room': return h('div', { class: 'step room' }, h('b', {}, '⚔️ ' + st.card.title), st.gm ? h('p', {}, st.gm) : null,
        h('button', { class: 'btn', onclick: () => startRoom(st.card) }, 'Play this room'));
      case 'challenge': return h('div', { class: 'step challenge' },
        h('b', {}, `🎯 Challenge: ${st.title}`), h('p', {}, `${st.goal}. ${st.need} successes before 3 misses. Each kid says what their hero does; you pick easy, tricky or wild, and the dice rolls on every screen.`),
        h('p', { class: 'muted' }, 'Ideas: ' + st.ideas.join(' · ')),
        h('div', { class: 'step-btns' },
          h('button', { class: 'btn', onclick: () => { session.startChallenge({ title: st.title, goal: st.goal, need: st.need, win: st.win, lose: st.lose, cast: st.cast }); dicePanel.scrollIntoView({ behavior: 'smooth' }); } }, '🎯 Start this challenge'),
          h('button', { class: 'tiny', title: 'Show the happy ending on every screen', onclick: () => sayIt(st.win) }, '🎉'),
          h('button', { class: 'tiny', title: 'Show the silly ending on every screen', onclick: () => sayIt(st.lose) }, '💦')));
      case 'choice': return h('div', { class: 'step choice' }, h('b', {}, '🤔 ' + st.prompt),
        ...st.options.map(o => h('div', { class: 'option' }, h('p', {}, h('b', {}, o.label + ': '), o.then),
          h('button', { class: 'tiny', title: 'Show on every screen', onclick: () => sayIt(o.then) }, '📢'))));
    }
  };
  // Where we are in the story (so the guide can say "next chapter"), kept on this device.
  let story = store.get<{ c: string; ch: number } | null>('gmStory', null);
  const setStory = (v: { c: string; ch: number } | null) => { story = v; store.set('gmStory', v); renderGuide(); };
  const campaign = h('div', { class: 'campaign' }, ...CAMPAIGNS.map(c =>
    h('details', {}, h('summary', {}, h('b', {}, `📖 Campaign: ${c.title}`)),
      h('p', { class: 'muted' }, c.blurb),
      h('button', { class: 'btn', onclick: () => { session.newQuest({ title: c.quest, main: true, goals: c.questGoals || [] }); toast('Quest set on every screen'); } }, '📜 Set the quest'),
      h('button', { class: 'btn', onclick: () => { session.newQuest({ title: c.quest, main: true, goals: c.questGoals || [] }); setStory({ c: c.id, ch: 0 }); guide.scrollIntoView({ behavior: 'smooth' }); } }, '▶ Play it from the start'),
      ...c.chapters.map((ch, i) => h('details', { class: 'chapter' }, h('summary', {}, ch.title),
        h('button', { class: 'tiny', onclick: () => { setStory({ c: c.id, ch: i }); guide.scrollIntoView({ behavior: 'smooth' }); } }, '📍 We\'re here'),
        ...ch.steps.map(stepEl))))));
  rooms.prepend(campaign);

  // ---- The guide: one box at the top that always says what's happening and what to do next.
  const guide = h('div', { class: 'gm-guide' });
  let atBreakNow = () => false;
  let lastEnd = '';
  session.on('endscene', (why: string) => { lastEnd = why === 'finished' ? '🏁 That\'s the end of the dungeon. The heroes see "the end" and are waiting for you.' : why === 'done' ? '✅ Room done. The heroes are waiting for you to pick what\'s next.' : '⏹ Stopped. The heroes see a "hang on, the Game Master is choosing" screen.'; });
  session.on('scene', () => { lastEnd = ''; });
  let cleared = false;
  const jump = (el: HTMLElement) => () => { rooms.hidden = false; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1500); };
  const gbtn = (label: string, on: () => void, cls = 'btn big') => h('button', { class: cls, onclick: on }, label);
  const renderGuide = () => {
    const online = [...session.party.values()].filter(p => p.online).length;
    const d = session.dungeon, t = session.travel, sc = session.scene;
    const camp = story ? CAMPAIGNS.find(c => c.id === story!.c) : undefined;
    const chap = camp?.chapters[story!.ch];
    const storyBox = () => chap ? h('div', { class: 'guide-story' },
      h('b', {}, `📖 ${camp!.title}: ${chap.title}`),
      ...chap.steps.map(stepEl),
      h('div', { class: 'step-btns' },
        story!.ch + 1 < camp!.chapters.length
          ? gbtn(`Next chapter ▶ ${camp!.chapters[story!.ch + 1].title}`, () => setStory({ c: camp!.id, ch: story!.ch + 1 }), 'btn')
          : gbtn('🏁 The end! Finish the story', () => setStory(null), 'btn'),
        gbtn('Stop the story', () => setStory(null), 'tiny'))) : null;
    let step = '', what: string, body: (HTMLElement | null)[] = [];
    if (session.table.finale) {
      step = ''; what = '🏁 The adventure is over: every screen shows "The End". Close the table when everyone has seen it, or begin a new adventure.';
      body = [h('div', { class: 'step-btns' }, gbtn('▶ Begin a new adventure', () => session.beginAdventure(), 'btn'),
        gbtn('Close the table', () => { if (confirm('Close the table for everyone?')) close(); }, 'btn ghost'))];
    } else if (!online && session.status !== 'playing') {
      step = '1'; what = `Get the heroes in. Read out the code ${session.code || '…'}: they open games.julicher.net, press Join, and tap this table (or type the code).`;
    } else if (session.status !== 'playing' && !sc) {
      step = '2'; what = `${online} hero${online === 1 ? ' is' : 'es are'} here. Wait for everyone, then begin.`;
      body = [gbtn('▶ Begin the adventure', () => session.beginAdventure())];
    } else if (t) {
      what = '☕ Breather between rooms. The heroes are looking at what they did and changing gear. The next room starts when everyone presses Ready (or you say go).';
      body = [h('div', { class: 'step-btns' }, gbtn('▶ Go in now', () => session.goNow(), 'btn'), gbtn('✋ Wait', () => session.holdTravel(), 'btn ghost'))];
    } else if (d && sc) {
      const next = d.plan.chunks[d.index + 1];
      what = next
        ? (atBreakNow() ? `🚪 They're at the way on! Say what's next (you can change it just below), then press ▶ Send them through.`
                        : `🏰 ${d.plan.title}, part ${d.index + 1} of ${d.plan.chunks.length}: ${sc.card.title}. Tell the story while they explore. When someone reaches the door or stairs, you choose what's next.`)
        : `🏁 Last part of ${d.plan.title}. When they've beaten it, press Finish the dungeon.`;
      body = [storyBox()];
    } else if (sc) {
      what = cleared
        ? `🎉 ${sc.card.title} is done! Hand out rewards if you like (on the right), then end the room and pick what's next.`
        : `⚔️ They're playing ${sc.card.title}. Tell the story with "Say something". When the monsters are beaten you'll see 🎉 here.`;
      body = [storyBox(), gbtn(cleared ? '✅ End the room' : 'End the room now', () => session.endScene(cleared ? 'done' : 'stopped'), cleared ? 'btn big' : 'btn ghost')];
    } else {
      step = session.status === 'playing' && lastEnd ? '' : '3';
      if (lastEnd) body.push(h('p', { class: 'muted' }, lastEnd));
      what = chap ? 'Read the story out loud (📢 shows a line on every screen). When there\'s a room, press Play this room.' : 'Pick what to play:';
      body = chap ? [...body, storyBox()] : [...body, h('div', { class: 'guide-picks' },
        ...CAMPAIGNS.map(c => h('button', { class: 'guide-pick', onclick: () => { session.newQuest({ title: c.quest, main: true, goals: c.questGoals || [] }); setStory({ c: c.id, ch: 0 }); } },
          h('b', {}, `📖 ${c.title}`), h('small', {}, 'A story with chapters. You read it out, they play the rooms.'))),
        h('button', { class: 'guide-pick', onclick: jump(dungeonMaker) }, h('b', {}, '🏰 A dungeon'), h('small', {}, 'Big places one after another. You say what\'s behind each door.')),
        h('button', { class: 'guide-pick', onclick: jump(presets) }, h('b', {}, '⚔️ One quick room'), h('small', {}, 'A single room to smash and fight in. Good for warming up.')),
        ...(session.status === 'playing' ? [h('button', { class: 'guide-pick', onclick: wrapUp }, h('b', {}, '🏁 End the adventure'), h('small', {}, 'All done for today? "The End" on every screen, with what everyone got.'))] : []))];
    }
    guide.replaceChildren(h('div', { class: 'guide-head' }, step ? h('span', { class: 'guide-step' }, step) : null, h('b', {}, what)), ...body.filter(Boolean) as HTMLElement[]);
  };
  for (const ev of ['party', 'scene', 'endscene', 'dungeon', 'travel', 'begun', 'hosted']) session.on(ev, () => { if (ev === 'scene') cleared = false; setTimeout(renderGuide, 0); });
  session.on('event', (e: SimEvent) => { if (e.k === 'cleared' && !cleared) { cleared = true; renderGuide(); } if (e.k === 'exit') setTimeout(renderGuide, 0); });

  // Dungeons: a run of big generated chunks. At each break you can keep what's next or change it.
  let dTheme: Theme = 'dungeon', dLen: 'short' | 'medium' | 'long' = 'medium', dPlan: DungeonPlan | null = null;
  const dName = h('input', { class: 'name-input', placeholder: 'The Goblin Warrens', maxLength: 40 });
  const dungeonMaker = h('div', { class: 'dungeon-maker' });
  /** Dungeons made in the Map Maker on this device: play one as it is. */
  const myMaps = () => {
    const lib = loadLibrary();
    if (!lib.length) return [];
    const pick = h('select', {}, ...lib.map(d => h('option', { value: d.id }, `${d.name} (${d.rooms.length} room${d.rooms.length === 1 ? '' : 's'})`))) as HTMLSelectElement;
    return [h('h3', {}, '🗺️ Or play one of your own'),
      h('div', { class: 'step-btns' }, pick, h('button', { class: 'btn', onclick: () => {
        const d = lib.find(x => x.id === pick.value); if (!d) return;
        try { session.startDungeon(toPlan(d)); } catch (e: any) { toast(e?.message || 'That dungeon didn\'t load.'); }
      } }, '▶ Play it'))];
  };
  const renderMaker = () => {
    const chips = <T extends string>(all: readonly T[], cur: T, label: (t: T) => string, set: (t: T) => void) =>
      h('div', { class: 'step-btns' }, ...all.map(t => h('button', { class: 'chip' + (t === cur ? ' on' : ''), onclick: () => { set(t); renderMaker(); } }, label(t))));
    dungeonMaker.replaceChildren(
      h('h2', {}, '🏰 Build a dungeon'),
      h('p', { class: 'muted' }, 'A run of big places, one after another. At each door or stairs the party waits for you, and you can change what\'s next.'),
      chips(THEMES, dTheme, t => ({ dungeon: '🏰 Dungeon', cave: '🪨 Caves', forest: '🌲 Forest', desert: '🏜️ Desert', mountain: '🏔️ Mountain', sky: '☁️ Sky islands' } as Record<string, string>)[t], t => { dTheme = t; dPlan = null; }),
      chips(['short', 'medium', 'long'] as const, dLen, t => ({ short: 'Short (3 parts)', medium: 'Medium (5)', long: 'Long (7)' })[t], t => { dLen = t; dPlan = null; }),
      dName,
      h('div', { class: 'step-btns' },
        h('button', { class: 'btn', onclick: () => { dPlan = makeDungeon(dTheme, dLen, Math.floor(Math.random() * 2 ** 31), dName.value.trim() || 'The Dungeon'); renderMaker(); } }, dPlan ? '🎲 Roll a different one' : '🎲 Make the dungeon'),
        dPlan ? h('button', { class: 'btn', onclick: () => { session.startDungeon(dPlan!); } }, '▶ Start the dungeon') : ''),
      dPlan ? h('ol', { class: 'dungeon-plan' }, ...dPlan.chunks.map(c => h('li', {}, `${CHUNK_INFO[c.kind].icon} ${c.title}`))) : '',
      ...myMaps(),
    );
  };
  renderMaker();
  rooms.prepend(dungeonMaker);

  // While in a dungeon: where we are, what's next, change it, and go on.
  const dungeonBar = h('div', { class: 'dungeon-bar' });
  dungeonBar.hidden = true;
  let atBreak = false;
  atBreakNow = () => atBreak;
  const words = h('input', { class: 'name-input', placeholder: 'Or say what it is: "the throne room!"', maxLength: 40 }) as HTMLInputElement;
  const renderDungeonBar = () => {
    const d = session.dungeon;
    dungeonBar.hidden = !d || !view;
    if (!d) return;
    const cur = d.plan.chunks[d.index], next = d.plan.chunks[d.index + 1];
    words.value = words.value;               // kept between redraws, so typing isn't lost
    dungeonBar.classList.toggle('ready', atBreak);
    dungeonBar.replaceChildren(
      h('div', { class: 'dungeon-steps' }, ...d.plan.chunks.map((c, i) =>
        h('span', { class: 'dstep' + (i < d.index ? ' done' : i === d.index ? ' now' : '') , title: c.title }, `${i < d.index ? '✓' : CHUNK_INFO[c.kind].icon} ${c.title}`))),
      next ? h('div', { class: 'dungeon-next' },
        h('b', {}, atBreak ? '🚪 They\'re at the way on! Next up: ' : 'Next up: ', `${CHUNK_INFO[next.kind].icon} ${next.title}`),
        h('div', { class: 'step-btns' }, ...CHUNK_KINDS.filter(k => k !== 'entrance').map(k =>
          h('button', { class: 'chip' + (k === next.kind ? ' on' : ''), title: `Make the next part a ${CHUNK_INFO[k].name.toLowerCase()}`, onclick: () => session.respiceNext(k as ChunkKind) }, `${CHUNK_INFO[k].icon} ${CHUNK_INFO[k].name}`))),
        h('form', { class: 'say-row', onsubmit: (e: Event) => {
          e.preventDefault();
          const t = words.value.trim(); if (!t) return;
          const k = kindFromWords(t) || next.kind;
          const title = t.replace(/^(it'?s|this is|you find|you see)\s+/i, '').replace(/[!.]+$/, '');
          session.respiceNext(k, title.charAt(0).toUpperCase() + title.slice(1, 40));
          words.value = '';
          toast(`Next up: ${CHUNK_INFO[k].icon} ${title}`);
        } }, words, h('button', { class: 'btn' }, 'Change it')),
        h('button', { class: 'btn big', onclick: () => { atBreak = false; session.nextChunk(); } }, d.plan.chunks[d.index + 1] ? `▶ Send them through to ${next.title}` : ''))
      : h('div', { class: 'dungeon-next' }, h('b', {}, `🏁 ${cur.title} is the last part of ${d.plan.title}.`),
        h('button', { class: 'btn', onclick: () => { session.leaveDungeon(); session.endScene('finished'); } }, 'Finish the dungeon')),
    );
  };
  session.on('dungeon', () => { renderDungeonBar(); });
  session.on('scene', () => { atBreak = false; renderDungeonBar(); });
  session.on('event', (e: SimEvent) => { if (e.k === 'exit') { atBreak = true; renderDungeonBar(); const who = session.party.get(e.id)?.name || 'Someone'; toast(`🚪 ${who} reached the way on. Say what's next, then send them through.`); } });

  const sceneBar = h('div', { class: 'scene-bar' });
  let trip: TravelScreen | null = null;
  session.on('travel', (t: any) => {
    if (trip) trip.update(t);
    else { trip = travelScreen(t, () => [...session.party.values()], undefined, { goNow: () => session.goNow(), hold: () => session.holdTravel() }); document.body.append(trip.el); }
  });
  const endTrip = () => { trip?.close(); trip = null; };
  session.on('scene', endTrip); session.on('endscene', endTrip); session.on('dungeon', (d: any) => { if (!d) endTrip(); });
  // Pause (P key too) and game speed: both change live, for everyone at the table.
  const gmPauseBtn = h('button', { class: 'btn', title: 'Pause the game for everyone (P)', onclick: () => session.setPaused(!session.paused) }, '⏸ Pause');
  const PACE_LABEL: Record<PaceName, string> = { calm: '🐢 Calm', normal: '🚶 Normal', zippy: '🐇 Zippy' };
  const paceSelect = () => {
    const sel = h('select', { class: 'pace', title: 'How fast the game runs', onchange: () => { session.setPace(sel.value as PaceName); store.set('pace', sel.value); } },
      ...(Object.keys(PACES) as PaceName[]).map(p => h('option', { value: p }, PACE_LABEL[p]))) as HTMLSelectElement;
    sel.value = session.pace;
    return sel;
  };
  { const p = store.get<string>('pace', 'normal'); if (p in PACES) session.setPace(p as PaceName); }
  session.on('pause', (on: boolean, by: string) => {
    gmPauseBtn.textContent = on ? '▶ Keep playing' : '⏸ Pause';
    if (by !== session.opts.gm) toast(on ? `⏸ ${by} paused the game` : `▶ ${by} started the game again`);
    setTimeout(() => view?.pausedBy(by), 50);
  });
  const gmKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
    if (e.key === 'p' || e.key === 'P' || e.key === 'Pause') { if (session.world) session.setPaused(!session.paused); }
  };
  addEventListener('keydown', gmKey);
  const stage = h('div', { class: 'stage gm-stage' });
  let view: RoomView | null = null;
  const endView = () => { view?.dispose(); view = null; sceneBar.replaceChildren(); rooms.hidden = false; renderDungeonBar(); };
  session.on('scene', (card: RoomCard, _seed: number, room: Room) => {
    endView();
    rooms.hidden = true;
    sceneBar.replaceChildren(h('b', {}, card.title),
      h('span', { class: 'scene-btns' },
        room.gate ? h('button', { class: 'btn', title: 'If they\'re stuck, open the puzzle gate', onclick: () => session.openGate() }, '🔓 Open the gate') : '',
        gmPauseBtn, paceSelect(),
        h('button', { class: 'btn ghostly', onclick: () => session.reviveAll() }, '💖 Revive everyone'),
        h('button', { class: 'btn', onclick: () => {
          if (session.dungeon) {
            if (!confirm(`Stop the dungeon "${session.dungeon.plan.title}" for everyone?\n\nThe heroes keep their gold and gear, and see a "hang on" screen while you pick what's next.`)) return;
            session.leaveDungeon();
          }
          session.endScene(cleared ? 'done' : 'stopped');
        } }, session.dungeon ? '⏹ Stop the dungeon' : 'End the room')));
    view = new RoomView(room, { party: () => [...session.party.values()] });
    stage.append(view.el);
    renderDungeonBar();
  });
  session.on('state', (s: Snapshot) => view?.pushState(s));
  session.on('event', (e: SimEvent) => view?.event(e));
  session.on('endscene', endView);

  const gmNameBtn = h('button', { class: 'tiny center-block', title: 'Change your name (kids see it)', onclick: () => {
    const n = prompt('Your Game Master name:', opts.gm);
    if (n) { session.renameGm(n); gmNameBtn.textContent = `✏️ GM ${session.opts.gm}`; }
  } }, `✏️ GM ${opts.gm}`);
  const robotPanel = TK.attachGm(session);     // the testkit's robot GM (if this page is one) and its controls
  screen(
    h('div', { class: 'topbar' }, status, h('span', { class: 'topbar-btns' }, audioButton(),
      h('button', { class: 'tiny', onclick: () => { if (confirm('Close the table for everyone?')) close(); } }, 'Close table'))),
    h('h1', {}, opts.table),
    h('div', { class: 'gm-layout' },
      h('div', { class: 'gm-main' },
        guide,
        stage,
        sceneBar,
        dungeonBar,
        h('form', { class: 'say-row', onsubmit: (e: Event) => { e.preventDefault(); if (say.value.trim()) { session.say(say.value); say.value = ''; } } },
          say, h('button', { class: 'btn' }, 'Say')),
        rooms),
      h('div', { class: 'gm-side' },
        ...robotPanel,
        h('p', { class: 'muted center' }, 'Table code'),
        codeBox,
        gmNameBtn,
        party,
        h('div', { class: 'gm-controls' }, begin, endAdv, h('label', { class: 'check' }, open, ' Let new heroes join')),
        questPanel,
        dicePanel,
        rewards)),
  );
  document.body.classList.add('gm-wide');
  cleanup.push(() => { endView(); endTrip(); gmOverlay.dispose(); removeEventListener('keydown', gmKey); if (!stopped) session.stop(); });
  setGmMode(true);

  renderGuide();
  session.on('hosted', (code: string) => { codeBox.textContent = code; status.textContent = 'Table open'; status.className = 'status'; });
  session.on('party', renderParty);
  const watching = h('p', { class: 'muted center' });
  watching.hidden = true;
  party.after(watching);
  session.on('renamed', (_id: string, was: string, now: string) => toast(`🏷️ ${was} is now called ${now}`));
  session.on('watchers', (names: string[]) => { watching.hidden = !names.length; watching.textContent = `👀 Watching: ${names.join(', ')}`; });
  session.on('reconnecting', () => { status.textContent = 'Connection lost, reopening the table…'; status.className = 'status warn'; codeBox.textContent = '······'; });
  // Keep a copy of the table on this device, so reloading the page (for a new version of the game, or after
  // a crash) can pick it up again: heroes, progress, quest and dungeon carry on, and kids rejoin by themselves.
  if (!TK.isRobotPage()) {
    const save = () => { if (!stopped && session.code) store.set('gmTable', session.saveState()); };
    const timer = setInterval(save, 5000);
    addEventListener('pagehide', save);
    cleanup.push(() => { clearInterval(timer); removeEventListener('pagehide', save); });
  }
  try { await session.start(); if (saved) toast(`Picked up ${opts.table} again. Heroes will find their way back.`); }
  catch (e: any) {
    if (stopped) return;
    toast(e.code === 'too-many-rooms' ? 'Too many tables open from this network.' : 'Could not open the table. Try again.');
    session.stop(); lobbyScreen();
  }
}

// ---------------------------------------------------------------- start

/** Watch a table without a hero: see the whole game, hear the story, play nothing. */
function watchTable(target: Target) {
  const name = (store.get<string>('watcherName', '') || 'A watcher').slice(0, 16);
  const nobody: Hero = { id: 'watch' + newId().slice(5), name, cls: 'warrior', color: 'blue' };
  kidTable(nobody, target, true);
}
clearTimeout((window as any).__loadFail);
// The testkit (robots for system testing) gets the app's own screens, so robots join and host like people do.
const robotTookOver = TK.boot({ heroes, saveHero, kidTable: (hero, target) => kidTable(hero, target), gmTable: o => gmTable({ rules: DEFAULT_RULES, ...o, shared: o.shared ?? true }), lobbyScreen });
if (!robotTookOver) lobbyScreen();
