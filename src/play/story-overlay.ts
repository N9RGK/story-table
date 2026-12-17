// The story challenge card and the big dice, shown on top of everything on every screen.

import type { TableState, Roll } from '../game/challenge';
import { DIFFS, numberWord } from '../game/challenge';
import type { PartyMember } from '../net/protocol';
import { heroPortrait } from '../gfx/sprites';
import { say, Pri, sfx } from '../audio/audio';

export class StoryOverlay {
  readonly el = document.createElement('div');
  private card = document.createElement('div');
  private dice = document.createElement('div');
  private lastRoll = -1;
  private lastTurn = '';
  private lastDone = '';
  private lastChallenge = -1;
  private diceTimer: any;

  constructor(private party: () => PartyMember[], private myId?: string, private showCard = true) {
    this.el.className = 'story-overlay';
    this.card.className = 'challenge-card'; this.card.hidden = true;
    this.dice.className = 'dice-stage'; this.dice.hidden = true;
    this.el.append(this.card, this.dice);
    document.body.append(this.el);
  }
  dispose() { clearTimeout(this.diceTimer); this.el.remove(); }

  private name(id: string | null) { return this.party().find(p => p.id === id)?.name || 'Someone'; }

  /** initial: state that came with joining (don't replay old rolls or re-announce). */
  update(t: TableState, initial = false) {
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
      if (c.done) {
        this.card.append(h('div', 'ch-done ' + c.done, c.done === 'won' ? '🎉 You did it!' : '😅 Oh no!'));
        if (c.done !== this.lastDone && !initial) {
          setTimeout(() => {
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
