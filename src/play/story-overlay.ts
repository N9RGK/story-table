// The story challenge card and the big dice, shown on top of everything on every screen.

import type { TableState, Roll } from '../game/challenge';
import { DIFFS, numberWord } from '../game/challenge';
import type { PartyMember } from '../net/protocol';
import { heroPortrait } from '../gfx/sprites';
import { say, Pri, sfx } from '../audio/audio';
import { levelForXp, itemIcon } from '../game/progress';
import { drawCast, moodFor, CASTS, W as CAST_W, H as CAST_H } from '../gfx/cast';
import type { Cast, Mood } from '../gfx/cast';
import { goalLine, QUEST_PRIZE } from '../game/quest';
import type { Quest } from '../game/quest';

export class StoryOverlay {
  readonly el = document.createElement('div');
  private card = document.createElement('div');
  private scroll = document.createElement('button');
  private seen = new Map<number, string>();   // quest id -> what it looked like (to spot new quests and goals done)
  private seenInit = false;
  private remindTimer: any;
  private quests: Quest[] = [];
  private roomTitle: string | null = null;
  private open = true;
  private dice = document.createElement('div');
  private lastRoll = -1;
  private lastTurn = '';
  private lastDone = '';
  private lastChallenge = -1;
  private diceTimer: any;
  private castKey = '';
  private finaleId = -1;
  private finaleEl: HTMLElement | null = null;
  private castEl: HTMLElement | null = null;
  private partyCanvases = new Map<string, HTMLCanvasElement>();

  constructor(private party: () => PartyMember[], private myId?: string, private showCard = true) {
    this.el.className = 'story-overlay';
    this.card.className = 'challenge-card'; this.card.hidden = true;
    this.dice.className = 'dice-stage'; this.dice.hidden = true;
    this.scroll.className = 'quest-scroll'; this.scroll.hidden = true;
    this.scroll.addEventListener('click', () => { this.open = !this.open; this.drawQuests(); if (this.open) this.readQuest(); });
    this.el.append(this.scroll, this.card, this.dice);
    document.body.append(this.el);
    // A gentle reminder of the quest every few minutes (kids only).
    if (myId) this.remindTimer = setInterval(() => {
      const q = this.quests.find(x => !x.done);
      if (q && !document.querySelector('.modal')) { sfx('pop', 0.4, 1.6); say(`Psst... remember your quest: ${q.title}!`, Pri.Chatter); this.scroll.classList.add('nudge'); setTimeout(() => this.scroll.classList.remove('nudge'), 2000); }
    }, 5 * 60_000);
  }
  /** The room playing now (its title), so goals waiting in it get a "here!" badge. */
  setRoom(title: string | null) { this.roomTitle = title; this.drawQuests(); }
  dispose() { clearTimeout(this.diceTimer); clearInterval(this.remindTimer); this.el.remove(); }

  private readQuest() {
    const qs = this.quests.filter(q => !q.done); if (!qs.length) return;
    say(qs.map(q => `${q.main ? 'Your quest' : 'Side quest'}: ${q.title}. ${q.goals.filter(g => !g.done).map(g => goalLine(g)).join(', then ')}.`).join(' '), Pri.Important);
  }

  private drawQuests() {
    const qs = this.quests;
    this.scroll.hidden = !qs.length;
    this.scroll.classList.toggle('closed', !this.open);
    this.scroll.replaceChildren();
    for (const q of qs) {
      const box = document.createElement('div'); box.className = 'qbox' + (q.main ? ' main' : '') + (q.done ? ' done' : '');
      const t = document.createElement('b'); t.textContent = `${q.done ? '✅' : q.main ? '📜' : '📃'} ${q.title}`;
      box.append(t);
      if (this.open && !q.done) for (const g of q.goals) {
        const li = document.createElement('span');
        const here = !g.done && !!this.roomTitle && g.placed === this.roomTitle;
        li.className = 'qstep' + (g.done ? ' done' : '') + (here ? ' here' : '');
        li.textContent = `${g.done ? '✓' : g.icon} ${goalLine(g)}${here ? '  📍 in this room!' : ''}`;
        box.append(li);
      }
      this.scroll.append(box);
    }
  }

  private showQuests(qs: Quest[], initial: boolean) {
    this.quests = qs;
    this.drawQuests();
    if (initial || !this.seenInit) { this.seenInit = true; this.seen = new Map(qs.map(q => [q.id, JSON.stringify(q)])); return; }
    for (const q of qs) {
      const before = this.seen.get(q.id);
      if (before === undefined) {
        this.banner(q.main ? '📜 A new quest!' : '📃 A side quest!', q.title, q.goals.map(g => `${g.icon} ${goalLine(g)}`));
        sfx('fanfare', 0.5, 1.2);
        say(`${q.main ? 'A new quest!' : 'A side quest!'} ${q.title}! ${q.goals.map(g => goalLine(g)).join(', then ')}.`, Pri.Important);
        this.open = true; this.drawQuests();
        continue;
      }
      if (before === JSON.stringify(q)) continue;
      const was: Quest = JSON.parse(before);
      if (q.done && !was.done) { this.celebrate('won', `Quest complete: ${q.title}`, q.main ? QUEST_PRIZE.main : QUEST_PRIZE.side, '🏆 QUEST COMPLETE! 🏆'); continue; }
      for (const g of q.goals) if (g.done && !was.goals.find(x => x.id === g.id)?.done) {
        this.banner('✨ Goal done!', `${g.icon} ${goalLine(g)}`, [`Everyone gets +${QUEST_PRIZE.goal.xp} ⭐ +${QUEST_PRIZE.goal.gold} 🪙`]);
        sfx('cheer', 0.6); say(`Goal done! ${goalLine(g)}! ${q.goals.filter(x => !x.done).length ? 'Next: ' + goalLine(q.goals.find(x => !x.done)!) + '.' : ''}`, Pri.Important);
      }
    }
    this.seen = new Map(qs.map(q => [q.id, JSON.stringify(q)]));
    this.scroll.classList.add('nudge'); setTimeout(() => this.scroll.classList.remove('nudge'), 1800);
  }

  /** A big banner across the middle for a few seconds (new quest, goal done). */
  private banner(title: string, sub: string, lines: string[]) {
    document.querySelector('.quest-banner')?.remove();
    const el = document.createElement('div'); el.className = 'quest-banner';
    const b = document.createElement('b'); b.textContent = title;
    const s2 = document.createElement('div'); s2.className = 'qb-sub'; s2.textContent = sub;
    el.append(b, s2);
    for (const l of lines) { const d = document.createElement('div'); d.className = 'qb-line'; d.textContent = l; el.append(d); }
    el.addEventListener('click', () => el.remove());
    document.body.append(el);
    setTimeout(() => el.classList.add('going'), 3800);
    setTimeout(() => el.remove(), 4500);
  }

  private name(id: string | null) { return this.party().find(p => p.id === id)?.name || 'Someone'; }

  /** initial: state that came with joining (don't replay old rolls or re-announce). */
  update(t: TableState, initial = false) {
    this.showQuests(t.quests ?? [], initial);
    this.showFinale(t.finale ?? null, initial);
    const c = t.challenge;
    if (!c) { this.card.hidden = true; this.lastChallenge = -1; this.lastTurn = ''; this.lastDone = ''; }
    else {
      const fresh = c.id !== this.lastChallenge;
      this.lastChallenge = c.id;
      this.card.hidden = !this.showCard;
      this.card.replaceChildren();
      const h = (tag: string, cls: string, text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
      this.card.append(h('b', 'ch-title', '🎯 ' + c.title));
      if (c.goal) this.card.append(h('div', 'ch-goal', c.goal));
      const pips = h('div', 'ch-pips');
      for (let i = 0; i < c.need; i++) pips.append(h('span', 'pip win' + (i < c.wins ? ' on' : ''), '⭐'));
      pips.append(h('span', 'pip-gap', ''));
      for (let i = 0; i < 3; i++) pips.append(h('span', 'pip miss' + (i < c.misses ? ' on' : ''), '💦'));
      this.card.append(pips);
      if (c.cast && (CASTS as readonly string[]).includes(c.cast)) {
        // The scene: who they're facing (its face changes as it goes), with everyone lined up in front.
        const mood = moodFor(c.wins, c.need, c.done);
        const heroes = this.party();
        const key = `${c.cast}|${mood}|${c.turn}|${heroes.map(p => p.id + p.cls + p.color).join(',')}`;
        if (key !== this.castKey || !this.castEl) {
          const prevMood = this.castKey.split('|')[1] as Mood | undefined;
          this.castKey = key;
          const box = document.createElement('div'); box.className = 'cast-scene';
          box.style.aspectRatio = `${CAST_W} / ${CAST_H}`;
          box.append(drawCast(c.cast as Cast, mood));
          const row = document.createElement('div'); row.className = 'cast-heroes';
          heroes.slice(0, 8).forEach((p, i) => {
            let cv = this.partyCanvases.get(p.id + p.cls + p.color);
            if (!cv) { cv = heroPortrait(p.cls, p.color, 4, i, p.prog?.gear, p.kind); this.partyCanvases.set(p.id + p.cls + p.color, cv); }
            const spot = document.createElement('div');
            spot.className = 'cast-hero' + (p.id === c.turn && !c.done ? ' up' : '') + (c.done === 'won' ? ' cheer' : '');
            spot.style.animationDelay = `${i * 0.12}s`;
            const nm = document.createElement('small'); nm.textContent = p.name;
            spot.append(cv, nm); row.append(spot);
          });
          box.append(row);
          if (prevMood && prevMood !== mood && mood === 'smirk') box.classList.add('wobble');
          this.castEl = box;
        }
        this.card.append(this.castEl);
        this.card.classList.add('has-cast');
      } else { this.castKey = ''; this.castEl = null; this.card.classList.remove('has-cast'); }
      if (c.done) {
        this.card.append(h('div', 'ch-done ' + c.done, c.done === 'won' ? '🎉 You did it!' : '😅 Oh no!'));
        if (c.done !== this.lastDone && !initial) {
          setTimeout(() => {
            this.celebrate(c.done as 'won' | 'lost', c.title, c.prize);
            sfx(c.done === 'won' ? 'fanfare' : 'ko');
            say((c.done === 'won' ? 'You did it! ' : 'Oh no! ') + (c.done === 'won' ? c.win : c.lose), Pri.Important);
          }, 2200);   // after the dice lands
        }
      } else if (c.turn) {
        const who = this.party().find(p => p.id === c.turn);
        const spot = h('div', 'ch-turn' + (c.turn === this.myId ? ' mine' : ''));
        if (who) spot.append(heroPortrait(who.cls, who.color, 3));
        spot.append(h('span', '', c.turn === this.myId ? 'Your turn! What does your hero do?' : `${this.name(c.turn)}'s turn!`));
        this.card.append(spot);
        if ((c.turn !== this.lastTurn || fresh) && !initial) {
          const delay = t.roll && t.roll.id !== this.lastRoll ? 2600 : 0;
          setTimeout(() => say(c.turn === this.myId ? `Your turn, ${this.name(c.turn)}! Tell the Game Master what your hero does.`
            : `${this.name(c.turn)}'s turn!`, Pri.Normal), delay);
        }
      }
      if (fresh && !initial) { sfx('cheer', 0.5); say(`Challenge! ${c.title}. ${c.goal}`, Pri.Important); }
      this.lastTurn = c.turn || ''; this.lastDone = c.done;
    }
    if (t.roll && t.roll.id !== this.lastRoll) {
      this.lastRoll = t.roll.id;
      if (!initial) this.showRoll(t.roll);
    }
  }

  /** The adventure is over: "The End", and a card for every hero (level, gold, what they're wearing). */
  private showFinale(f: TableState['finale'], initial: boolean) {
    if (!f) { this.finaleEl?.remove(); this.finaleEl = null; this.finaleId = -1; return; }
    if (f.id === this.finaleId) return;
    this.finaleId = f.id;
    this.finaleEl?.remove();
    const mk = (tag: string, cls: string, text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const el = mk('div', 'finale');
    el.append(mk('div', 'cel-rays'));
    const box = mk('div', 'finale-box');
    box.append(mk('div', 'finale-title', '✨ The End ✨'));
    if (f.title) box.append(mk('div', 'finale-sub', f.title));
    const cards = mk('div', 'finale-cards');
    this.party().forEach((p, i) => {
      const c = mk('div', 'finale-card'); c.style.animationDelay = `${0.3 + i * 0.15}s`;
      c.append(heroPortrait(p.cls, p.color, 6, i, p.prog?.gear, p.kind), mk('b', '', p.name),
        mk('small', '', `★ Level ${levelForXp(p.prog?.xp || 0)} · 🪙 ${p.gold}`),
        mk('small', 'finale-gear', Object.values(p.prog?.gear || {}).filter(Boolean).map(x => itemIcon(x as any)).join(' ')));
      if (p.id === this.myId) c.classList.add('mine');
      cards.append(c);
    });
    box.append(cards, mk('p', 'finale-note', 'Thank you for playing, heroes! Your hero keeps everything for next time.'));
    el.append(box);
    document.body.append(el);
    this.finaleEl = el;
    if (!initial) { sfx('fanfare'); setTimeout(() => sfx('cheer', 0.6), 700); say(`The end! ${f.title ? f.title + '. ' : ''}Thank you for playing, heroes. Your hero keeps everything for next time.`, Pri.Important); }
  }

  /** The end of a challenge, on every screen: a big burst of colour, what everyone won, and every hero
   *  cheering (a softer version if it went wrong, with a little prize for trying). */
  private celebrate(how: 'won' | 'lost', title: string, prize?: { xp: number; gold: number }, headline?: string) {
    document.querySelector('.ch-celebrate')?.remove();
    const won = how === 'won';
    const el = document.createElement('div'); el.className = 'ch-celebrate ' + how;
    const rays = document.createElement('div'); rays.className = 'cel-rays'; el.append(rays);
    const box = document.createElement('div'); box.className = 'cel-box';
    const big = document.createElement('div'); big.className = 'cel-big'; big.textContent = headline || (won ? '🎉 YOU DID IT! 🎉' : '😅 Oh well!');
    const sub = document.createElement('div'); sub.className = 'cel-sub'; sub.textContent = won ? title : `${title}: not this time... but good trying!`;
    box.append(big, sub);
    if (prize && (prize.xp || prize.gold)) {
      const pr = document.createElement('div'); pr.className = 'cel-prize';
      pr.textContent = `Everyone gets ${prize.xp ? `+${prize.xp} ⭐` : ''}${prize.xp && prize.gold ? '  ' : ''}${prize.gold ? `+${prize.gold} 🪙` : ''}`;
      box.append(pr);
    }
    const row = document.createElement('div'); row.className = 'cel-heroes';
    this.party().slice(0, 8).forEach((p, i) => {
      const s = document.createElement('div'); s.className = 'cel-hero'; s.style.animationDelay = `${i * 0.1}s`;
      const nm = document.createElement('small'); nm.textContent = p.name;
      s.append(heroPortrait(p.cls, p.color, 5, i, p.prog?.gear, p.kind), nm); row.append(s);
    });
    box.append(row);
    el.append(box);
    if (won) {                                         // confetti
      const colours = ['#f6c94c', '#ff6b8a', '#6be3ff', '#8dff7a', '#c48bff', '#ffffff'];
      for (let i = 0; i < 90; i++) {
        const b = document.createElement('i'); b.className = 'confetti';
        b.style.left = `${Math.random() * 100}%`; b.style.background = colours[i % colours.length];
        b.style.animationDelay = `${Math.random() * 0.9}s`; b.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
        b.style.setProperty('--spin', `${(Math.random() * 2 - 1) * 720}deg`); b.style.setProperty('--drift', `${(Math.random() * 2 - 1) * 120}px`);
        el.append(b);
      }
      [0, 500, 1000].forEach(t => setTimeout(() => sfx('cheer', 0.6, 1 + t / 2000), t));
    }
    el.addEventListener('click', () => el.remove());
    document.body.append(el);
    setTimeout(() => el.classList.add('going'), won ? 6000 : 4500);
    setTimeout(() => el.remove(), won ? 6800 : 5300);
  }

  private showRoll(r: Roll) {
    clearTimeout(this.diceTimer);
    const d = this.dice;
    d.hidden = false;
    d.replaceChildren();
    const who = document.createElement('div'); who.className = 'dice-who';
    who.textContent = r.what ? `${this.name(r.hero)} tries to ${r.what.replace(/^to /i, '')}!` : `${this.name(r.hero)} rolls!`;
    const die = document.createElement('div'); die.className = 'die rolling';
    const face = document.createElement('span'); die.append(face);
    const res = document.createElement('div'); res.className = 'dice-result';
    d.append(who, die, res);
    say(who.textContent, Pri.Important);
    const start = performance.now();
    const spin = () => {
      const t = performance.now() - start;
      if (t < 1500) {
        face.textContent = String(1 + Math.floor(Math.random() * 20));
        if (Math.random() < 0.5) sfx('click', 0.4, 0.8 + Math.random() * 0.6);
        this.diceTimer = setTimeout(spin, 60 + t / 25);
        return;
      }
      face.textContent = String(r.die);
      die.classList.remove('rolling');
      die.classList.add(r.ok ? 'ok' : 'nope', r.die === 20 ? 'crit' : r.die === 1 ? 'fumble' : 'plain');
      const need = DIFFS[r.diff];
      const sum = r.bonus ? `${r.die} ${r.bonus > 0 ? '+' : '-'} ${Math.abs(r.bonus)} = ${r.die + r.bonus}` : `${r.die}`;
      res.textContent = r.die === 20 ? '🌟 TWENTY! Amazing!' : r.die === 1 ? '🙃 A one! Something silly happens...'
        : `${sum} (needed ${need}) · ${r.ok ? '✅ It works!' : '💦 Oops!'}`;
      sfx(r.ok ? (r.die === 20 ? 'fanfare' : 'revive') : 'boing', 1, r.ok ? 1 : 0.5);
      say(`${numberWord(r.die)}${r.bonus > 0 ? ` plus ${numberWord(r.bonus)}` : r.bonus < 0 ? ` minus ${numberWord(-r.bonus)}` : ''}! ${r.die === 20 ? 'Amazing!' : r.die === 1 ? 'Something silly happens!' : r.ok ? 'It works!' : 'Oops!'}`, Pri.Important);
      this.diceTimer = setTimeout(() => { d.hidden = true; }, 3200);
    };
    spin();
  }
}
