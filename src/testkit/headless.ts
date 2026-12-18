// Headless robot heroes: a robot hero with no screen of its own, run inside another page (the robot GM's),
// so one computer can fill a table with robots. It joins through a real KidSession over the relay, exactly
// like a separate device would, and is driven by the same Autopilot the on-screen robot heroes use.
import { KidSession } from '../net/session';
import { CLASSES, COLORS, KINDS, newId } from '../net/protocol';
import type { Hero, HeroClass } from '../net/protocol';
import type { Room } from '../game/room';
import type { Snapshot } from '../game/sim';
import { newProgress, pendingPicks, upgradeChoices } from '../game/progress';
import { sillyHeroName } from '../game/classes';
import { Autopilot } from './autopilot';

export class HeadlessRobot {
  readonly hero: Hero;
  readonly session: KidSession;
  private pilot = new Autopilot();
  private room: Room | null = null;
  private snap: Snapshot | null = null;
  private a = [0, 0, 0, 0, 0, 0];
  private e: [number, number] = [0, 0];
  private timer: ReturnType<typeof setInterval> | null = null;
  private picking = false;

  constructor(cls: HeroClass | 'random' = 'random', url?: string) {
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
    const c = cls === 'random' ? pick(CLASSES.filter(x => x !== 'paladin' && x !== 'barbarian')) : cls;
    this.hero = { id: newId(), name: ('Robo-' + sillyHeroName()).slice(0, 16), cls: c, color: pick(COLORS), kind: pick(KINDS.filter(k => k !== 'mermaid' && k !== 'dragonkin')), prog: newProgress(c), gold: 0 };
    this.session = new KidSession(this.hero, url);
    this.session.on('scene', (_c: unknown, _s: number, room: Room) => { this.room = room; this.snap = null; });
    this.session.on('endscene', () => { this.room = null; this.snap = null; });
    this.session.on('state', (s: Snapshot) => { this.snap = s; });
    let readyFor = -1;                                // between rooms: ready after a moment (robots don't shop)
    this.session.on('travel', (t: { to: number }) => { if (readyFor !== t.to) { readyFor = t.to; setTimeout(() => this.session.ready(true), 1500 + Math.random() * 2000); } });
    this.session.on('party', () => {                  // take level-up rewards straight away
      const me = this.session.party.find(p => p.id === this.hero.id);
      if (me && pendingPicks(me.prog) > 0 && !this.picking) {
        this.picking = true;
        this.session.pick(upgradeChoices(me.prog.picks.length + 2, me.id)[0].id);
        setTimeout(() => { this.picking = false; }, 1000);
      }
    });
  }

  async join(code: string) {
    await this.session.join({ code });
    this.timer = setInterval(() => this.tick(), 50);
  }

  private tick() {
    const s = this.snap, room = this.room;
    if (!s || !room) return;
    const mine = s.h.find(h => h[0] === this.hero.id);
    if (!mine) return;
    const cmd = this.pilot.step({ now: performance.now(), room, heroId: this.hero.id, me: { x: mine[1] / 100, y: mine[2] / 100 }, snap: s });
    if (cmd.press !== undefined) this.a[cmd.press]++;
    if (cmd.emote !== undefined) this.e = [cmd.emote, this.e[1] + 1];
    this.session.sendInput({ mx: cmd.mx, my: cmd.my, a: [...this.a], e: [this.e[0], this.e[1]] });
  }

  leave() { if (this.timer) clearInterval(this.timer); this.session.leave(); }
}
