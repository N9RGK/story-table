// Hero screens that pop up over the game: the big loot reveal, the level-up celebration and upgrade
// picker, and "My hero" (level, gear, bag, pocket, gifts). Everything is pictures first, read aloud.

import type { PartyMember } from '../net/protocol';
import { heroPortrait } from '../gfx/sprites';
import {
  ITEM, POCKET, SLOTS, Slot, Upgrade, upgradeChoices, levelForXp, xpForLevel, pendingPicks, HeroProgress, itemName, itemIcon,
} from '../game/progress';
import { say, Pri, sfx } from '../audio/audio';

type Kids = (Node | string | null | undefined | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== undefined && v !== null && v !== false) (el as any)[k] = v;
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c as any);
  return el;
}

function modal(cls: string, ...kids: Kids) {
  document.querySelector('.modal.' + cls)?.remove();
  const m = h('div', { class: 'modal ' + cls }, h('div', { class: 'modal-box' }, ...kids));
  document.body.append(m);
  return m;
}
const SLOT_NAMES: Record<Slot, string> = { hat: 'Hat', shirt: 'Shirt', shoes: 'Shoes', weapon: 'Weapon', trinket: 'Trinket' };
const SLOT_ICONS: Record<Slot, string> = { hat: '🎩', shirt: '👕', shoes: '👟', weapon: '⚔️', trinket: '💍' };

/** The big picture of something you just found, with your hero wearing it. Several finds queue up, one
 *  reveal at a time; each closes itself after a while so play isn't blocked. */
const lootQueue: (() => void)[] = [];
let lootOpen = false;
export function revealLoot(me: PartyMember, itemId: string, where: string, actions: { wear?: () => void }) {
  const run = () => showLoot(me, itemId, where, actions);
  if (lootOpen) { lootQueue.push(run); return; }
  run();
}
function showLoot(me: PartyMember, itemId: string, where: string, actions: { wear?: () => void }) {
  const gear = ITEM.get(itemId), pocket = POCKET.get(itemId);
  if (!gear && !pocket) { lootQueue.shift()?.(); return; }
  lootOpen = true;
  const name = gear?.name || pocket!.name, says = gear?.says || pocket!.says, icon = gear?.icon || pocket!.icon;
  sfx('fanfare', 0.7, 1.3);
  say(`You found the ${name}! ${says}`, Pri.Important);
  const preview = gear ? heroPortrait(me.cls, me.color, 7, 0, { ...me.prog.gear, [gear.slot]: gear.id }, me.kind) : null;
  const m = modal('loot',
    h('div', { class: 'loot-sparkle' }, '✨'),
    h('div', { class: 'loot-icon' + (gear?.rare ? ' rare' : '') }, icon),
    h('b', { class: 'loot-name' }, name),
    gear?.rare ? h('div', { class: 'loot-rare' }, '★ RARE ★') : null,
    h('p', {}, says),
    gear?.power ? h('p', { class: 'loot-power' }, `New button: ${gear.power.icon} ${gear.power.name}!`) : null,
    preview ? h('div', { class: 'loot-preview' }, preview) : null,
    h('div', { class: 'step-btns center' },
      gear && where === 'bag' && actions.wear ? h('button', { class: 'btn big', onclick: () => { actions.wear!(); close(); } }, '✨ Put it on!') : null,
      h('button', { class: 'btn big' + (gear && where === 'bag' ? ' ghostly' : ''), onclick: () => close() },
        gear ? (where === 'worn' ? '😎 Wearing it!' : '🎒 Keep it in my bag') : '👍 Into my pocket!')));
  let done = false;
  const close = () => { if (done) return; done = true; clearTimeout(timer); m.remove(); lootOpen = false; setTimeout(() => lootQueue.shift()?.(), 250); };
  const timer = setTimeout(close, 9000);
}

/** The level-up celebration (outside rooms; rooms have their own in-world version). */
export function levelUpCard(who: PartyMember, level: number, mine: boolean) {
  const FLOURISH: Record<string, string> = { wizard: '🎆 🎇 ✨ 🎆', ranger: '🦅 💨 🦅', warrior: '⚡ 💥 ⚡', healer: '💖 🌸 💖 🌸',
    paladin: '✨ 🌟 ✨ 🌟', barbarian: '😤 💥 💪 💥', thief: '💨 🪙 💨' };
  sfx('fanfare');
  say(mine ? `Level up! You reached level ${level}!` : `${who.name} reached level ${level}!`, Pri.Important);
  const portrait = heroPortrait(who.cls, who.color, 8, 0, who.prog.gear, who.kind);
  portrait.classList.add('spin');
  const m = modal('levelup ' + who.cls,
    h('div', { class: 'confetti' }, ...Array.from({ length: 24 }, (_, i) =>
      h('span', { style: `left:${(i * 37) % 100}%;animation-delay:${(i % 8) * 0.12}s` }, ['🎉', '⭐', '✨', '🎊'][i % 4]))),
    h('div', { class: 'flourish' }, FLOURISH[who.cls] || '✨'),
    portrait,
    h('b', { class: 'lv-big' }, `LEVEL ${level}!`),
    h('p', {}, mine ? 'You got stronger!' : `${who.name} got stronger!`),
  );
  setTimeout(() => m.remove(), 3200);
  m.addEventListener('pointerdown', () => m.remove());
}

/** Choose one of three upgrades after a level-up. */
export function pickUpgrade(me: PartyMember, onPick: (u: Upgrade) => void) {
  const level = me.prog.picks.length + 2;
  const choices = upgradeChoices(level, me.id);
  say(`Pick a reward! ${choices.map(c => c.name).join(', or ')}.`, Pri.Important);
  const m = modal('pick',
    h('b', { class: 'lv-big' }, '⭐ Pick a reward! ⭐'),
    h('div', { class: 'pick-row' }, ...choices.map(u =>
      h('button', { class: 'pick-card', onclick: () => { sfx('revive'); say(u.says, Pri.Important); onPick(u); m.remove(); } },
        h('span', { class: 'pick-icon' }, u.icon), h('b', {}, u.name)))),
    h('button', { class: 'tiny', onclick: () => m.remove() }, 'Later'));
}

/** "My hero": level, gear, bag, pocket, and giving things to friends. */
export function myHeroPanel(me: PartyMember, friends: PartyMember[], act: {
  wear: (bag: number) => void; use: (pocket: number) => void; gift: (from: { bag?: number; slot?: string; pocket?: number }, to: string) => void; pick: () => void;
}) {
  const p: HeroProgress = me.prog;
  const lv = levelForXp(p.xp), lo = xpForLevel(lv), hi = xpForLevel(lv + 1);
  const tell = (id: string) => { const g = ITEM.get(id), q = POCKET.get(id); say(`${g?.name || q?.name}. ${g?.says || q?.says}`, Pri.Important); };
  const giveTo = (from: { bag?: number; slot?: string; pocket?: number }, id: string) => {
    const others = friends.filter(f => f.id !== me.id && f.online);
    if (!others.length) { say('There\'s nobody here to give it to.', Pri.Important); return; }
    say(`Who do you want to give the ${itemName(id)} to?`, Pri.Important);
    const g = modal('gift', h('b', { class: 'lv-big' }, `🎁 Give the ${itemName(id)} to...`),
      h('div', { class: 'pick-row' }, ...others.map(f => h('button', { class: 'pick-card', onclick: () => { act.gift(from, f.id); g.remove(); m.remove(); } },
        heroPortrait(f.cls, f.color, 4, 0, f.prog.gear, f.kind), h('b', {}, f.name)))),
      h('button', { class: 'tiny', onclick: () => g.remove() }, 'Cancel'));
  };
  const itemBtn = (id: string, extra: Kids) => h('div', { class: 'inv-item' },
    h('button', { class: 'inv-icon', title: itemName(id), onclick: () => tell(id) }, itemIcon(id)), h('small', {}, itemName(id)), ...extra);
  const m = modal('hero',
    h('div', { class: 'hero-head' }, heroPortrait(me.cls, me.color, 6, 0, p.gear, me.kind),
      h('div', {}, h('b', { class: 'lv-big' }, `${me.name} ★ ${lv}`),
        h('div', { class: 'xpbar' }, h('i', { style: `width:${Math.min(100, ((p.xp - lo) / Math.max(1, hi - lo)) * 100)}%` })),
        h('small', { class: 'muted' }, `${p.xp - lo} / ${hi - lo} to level ${lv + 1}`),
        pendingPicks(p) > 0 ? h('button', { class: 'btn', onclick: () => { m.remove(); act.pick(); } }, '⭐ Pick your level-up reward!') : null)),
    h('h3', {}, 'Wearing'),
    h('div', { class: 'inv-row' }, ...SLOTS.map(s => p.gear[s]
      ? itemBtn(p.gear[s]!, [h('button', { class: 'tiny', title: 'Give to a friend', onclick: () => giveTo({ slot: s }, p.gear[s]!) }, '🎁')])
      : h('div', { class: 'inv-item empty' }, h('span', { class: 'inv-icon' }, SLOT_ICONS[s]), h('small', {}, SLOT_NAMES[s])))),
    h('h3', {}, `Bag (${p.bag.length})`),
    p.bag.length ? h('div', { class: 'inv-row' }, ...p.bag.map((id, i) => itemBtn(id, [
      h('button', { class: 'tiny', title: 'Put it on', onclick: () => { act.wear(i); m.remove(); } }, '👕'),
      h('button', { class: 'tiny', title: 'Give to a friend', onclick: () => giveTo({ bag: i }, id) }, '🎁')]))) : h('p', { class: 'muted' }, 'Nothing spare yet.'),
    h('h3', {}, `Pocket (${p.pocket.length}/6)`),
    p.pocket.length ? h('div', { class: 'inv-row' }, ...p.pocket.map((id, i) => itemBtn(id, [
      h('button', { class: 'tiny', title: POCKET.get(id)?.eat ? 'Eat it' : 'Hold it up for the GM', onclick: () => { act.use(i); m.remove(); } }, POCKET.get(id)?.eat ? '😋' : '✋'),
      h('button', { class: 'tiny', title: 'Give to a friend', onclick: () => giveTo({ pocket: i }, id) }, '🎁')]))) : h('p', { class: 'muted' }, 'Empty pockets.'),
    h('button', { class: 'btn', onclick: () => m.remove() }, 'Done'));
  say(`${me.name}. Level ${lv}.`, Pri.Chatter);
}
