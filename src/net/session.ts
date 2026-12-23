// The table's network sessions. The GM is the room's host and the source of truth;
// kids send a Hello with their hero and show what the GM sends back.
//
// Staying together (julicher-games/docs/network-games.md, section 3):
// - Heroes are keyed by a hero id, not by peer id, so a kid who drops and rejoins gets their seat back.
// - The GM accepts a Hello from any peer, so it doesn't matter whether the relay's "join" or the
//   kid's Hello arrives first.
// - The room's host can change, so everyone sends what's for the GM to the room's current host.
// - The GM names the table in the relay's ledger (game id = table id, key = a secret only the GM has).
//   If the GM drops, the relay hands the room to a kid, who keeps it: the GM comes back by joining it
//   and sending its key (Claim); the kid checks it against the hash the GM gave out and hands the room
//   back (give). If everyone drops at once, the GM hosts again and the ledger gives it its old join code,
//   so the kids' rejoin by code just works. Nobody ever has to type a new code.
// - "Let new heroes join" is kept by the GM (it turns new heroes away), not with the relay's lock, which
//   would also stop a dropped kid, or the GM, getting back in.
// - The GM sends a heartbeat so a quiet story moment never lets the relay close the room as idle.

import { SIM_KINDS } from '../game/sim';
import type { SimKind } from '../game/sim';
import { goalSpots, guessIcon, checkMarks, QUEST_PRIZE, MAX_QUESTS, MAX_GOALS, GOAL_KINDS } from '../game/quest';
import type { Quest, Goal, GoalKind, QuestMark } from '../game/quest';
import { Meetpoint } from './meetpoint';
import { readStats, simTime } from './telemetry';
import { Clock } from './clock';
import { RoomCard, checkRoomCard } from '../game/cards';
import { Room, buildRoom, solidAt } from '../game/room';
import { DungeonPlan, ChunkKind, respice } from '../game/dungeon';
import { TableState, Diff, Roll, rollD20, succeeds, MAX_MISSES, checkTable } from '../game/challenge';
import {
  HeroProgress, statsOf, levelForXp, xpForLevel, pendingPicks, upgradeChoices, giveItem, takeItem, wear, newProgress,
  ITEM, ITEMS, POCKET, SLOTS, Slot, MAX_LEVEL, gearPowers,
} from '../game/progress';
import { KIND_PERKS } from '../game/sim';
import { World, PACES, PaceName, TICK_HZ, SimEvent, snapshot, checkSnapshot, checkEvent, Input, EMOTES } from '../game/sim';
import {
  APP, PROTO_VER, HELLO_V, MAX_WATCHERS, Msg, Hero, PartyMember, encode, decode, checkHero, checkParty, cleanText, cleanName, newId, newKey, keyTag, TableRules, checkRules,
} from './protocol';

type Fn = (...a: any[]) => void;
class Emitter {
  private h: Record<string, Fn[]> = {};
  on(t: string, f: Fn) { (this.h[t] ||= []).push(f); return this; }
  once(t: string, f: Fn) { const g: Fn = (...a: any[]) => { this.h[t] = (this.h[t] || []).filter(x => x !== g); f(...a); }; return this.on(t, g); }
  protected emit(t: string, ...a: any[]) { for (const f of this.h[t] || []) f(...a); }
}

export interface TableInfo { tid: string; gm: string; heroes: number; status: 'gathering' | 'playing'; rules?: TableRules; closed?: boolean; }

// The GM says "still here" every 2 seconds, from a worker clock (background tabs don't slow it down), and
// asks the relay to move the room to a kid if the GM goes quiet for QUIET_MS (a frozen or sleeping tab):
// the kids then see "waiting for the Game Master" instead of a stuck game, and the GM takes the room back
// as soon as it wakes up.
const HEARTBEAT_HZ = 0.5, QUIET_MS = 10_000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function makeMeetpoint(url?: string) { return new Meetpoint({ app: APP, ver: PROTO_VER, url }); }

// ---------------------------------------------------------------- GM

/** The breather between two dungeon rooms. */
export interface TravelInfo {
  route: { kind: string; title: string }[];   // the whole dungeon, in order
  from: number; to: number;                   // walking from this room to that one
  ms: number; hold: boolean;                  // how long it lasts; the GM stopped the countdown
  sum: { id: string; gold: number; bonks: number; smashes: number }[];   // what each hero did in the room just finished
  ready: string[];                            // heroes who pressed "I'm ready!"
  busy?: string[];                            // heroes looking at their gear or picking a reward right now (the countdown waits)
}

export interface SavedTable {
  v: 1; at: number; tid: string; key?: string;
  opts: { table: string; gm: string; max: number; public: boolean; shared?: boolean; rules?: TableRules };
  party: PartyMember[]; rules: TableRules; open: boolean; status: TableInfo['status']; caption: string; table: TableState;
  scene: { card: RoomCard; seed: number } | null; dungeon: { plan: DungeonPlan; index: number } | null;
  pace?: PaceName;
}

/** What everyone gets at the end of a story challenge (a little something for trying, too). */
export const END_WHYS = ['stopped', 'done', 'finished'] as const;
export type EndWhy = typeof END_WHYS[number];
export const CHALLENGE_PRIZE = { won: { xp: 20, gold: 5 }, lost: { xp: 5, gold: 0 } };

export class GmSession extends Emitter {
  mp: Meetpoint;
  tid = newId();
  /** The table's secret for the relay's ledger; kids only get its hash (tag). */
  key = newKey();
  private tag = '';
  code = '';
  party = new Map<string, PartyMember>();     // hero id -> member
  caption = '';
  open = true;
  status: TableInfo['status'] = 'gathering';
  private beat?: Clock;
  private stopped = false;
  private relosting = false;
  scene: { card: RoomCard; seed: number } | null = null;
  world: World | null = null;
  table: TableState = { challenge: null, roll: null, quests: [] };
  private nextId = 1;
  private clock = new Clock(TICK_HZ, () => this.tick());

  rules: TableRules;
  constructor(public opts: { table: string; gm: string; max: number; public: boolean; shared?: boolean; rules?: TableRules; url?: string }) {
    super();
    this.mp = makeMeetpoint(opts.url);
    this.rules = checkRules(opts.rules);
  }

  async start() {
    this.tag = await keyTag(this.key);
    this.wire(this.mp);
    await this.mp.connect();
    await this.hostRoom();
    this.beat = new Clock(HEARTBEAT_HZ, () => this.broadcast(Msg.Heartbeat));
    this.beat.start();
  }

  /** Opens the table's room, or takes back the one the kids kept while we were gone. */
  private async hostRoom() {
    const o = { name: this.opts.table, max: this.opts.max + 1 + MAX_WATCHERS, public: this.opts.public, info: this.info(), quiet: QUIET_MS };
    let code: string;
    try {
      code = (await this.mp.hostRoom({ ...o, game: { id: this.tid, key: this.key } })).code;
    } catch (e: any) {
      if (e?.code === 'game-live' && typeof e.room === 'string') code = await this.reclaim(e.room, e.join);
      else if (e?.code === 'taken') code = (await this.mp.hostRoom(o)).code;    // (only if the ledger mixed us up)
      else throw e;
    }
    this.code = code;
    this.mp.setInfo(this.info());
    this.emit('hosted', this.code);
  }
  /** Our room is still open (a kid is keeping it): join it, show our key, and wait to be given it. */
  private async reclaim(room: string, join: string): Promise<string> {
    const w = await this.mp.join({ room, name: this.opts.gm.slice(0, 16) || 'GM' });
    const mine = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => { this.mp.off('owner', on); reject(new Error('not given the room')); }, 8000);
      const on = (m: any) => { if (m.id === this.mp.you) { clearTimeout(t); this.mp.off('owner', on); resolve(); } };
      this.mp.on('owner', on);
    });
    const ask = () => this.mp.send(this.mp.host, encode(Msg.Claim, { key: this.key }));
    ask();
    const again = setInterval(ask, 1500);                                   // the keeper may change as kids come and go
    try { if (!this.mp.isHost) await mine; } finally { clearInterval(again); }
    return w.code || join;
  }
  /** Still in our room but not its host any more: show our key to whoever has it until it's ours again. */
  private taking = false;
  private async takeBack() {
    if (this.taking) return;
    this.taking = true;
    this.emit('reconnecting');
    try {
      for (let i = 0; i < 40 && !this.stopped && this.mp.you >= 0 && !this.mp.isHost; i++) {
        this.mp.send(this.mp.host, encode(Msg.Claim, { key: this.key }));
        await sleep(1500);
      }
    } finally { this.taking = false; }
    if (this.mp.isHost) { this.mp.setInfo(this.info()); this.emit('hosted', this.code); }
  }

  private wire(mp: Meetpoint) {
    const cur = () => mp === this.mp;      // ignore late events from a connection we've replaced
    mp.on('data', (from: number, bytes: Uint8Array) => cur() && this.onData(from, bytes));
    mp.on('leave', (m: any) => cur() && this.onLeave(m.id));
    // We went quiet (a sleeping tab) and the relay moved the room to a kid: we're still in it, so ask for it back.
    mp.on('owner', (m: any) => { if (cur() && m.id !== mp.you && !this.stopped) this.takeBack(); });
    mp.on('closed', () => cur() && this.lost());
    mp.on('disconnected', () => cur() && this.lost());
    mp.report = () => ({ ...readStats(), build: PROTO_VER, rc: this.reconnects });
  }
  private reconnects = 0;

  private info(): TableInfo {
    return { tid: this.tid, gm: this.opts.gm.slice(0, 16), heroes: [...this.party.values()].filter(m => m.online).length, status: this.status, rules: this.rules, ...(this.open ? {} : { closed: true }) };
  }

  private onData(from: number, bytes: Uint8Array) {
    const m = decode(bytes);
    if (!m || from === this.mp.you) return;
    if (m.type === Msg.Hello) {
      if (m.body.v !== HELLO_V) return this.mp.send(from, encode(Msg.Reject, { why: 'version' }));
      const welcome = () => this.mp.send(from, encode(Msg.Welcome, { v: HELLO_V, table: this.opts.table, gm: this.opts.gm,
        scene: { caption: this.caption, room: this.scene, table: this.table }, rules: this.rules, tag: this.tag }));
      if (m.body.watch !== undefined) {                     // someone watching: sees everything, plays nothing
        if (!this.watchers.has(from) && this.watchers.size >= MAX_WATCHERS) return this.mp.send(from, encode(Msg.Reject, { why: 'full' }));
        this.watchers.set(from, cleanText(m.body.watch, 16) || 'Someone');
        welcome();
        this.mp.send(from, encode(Msg.Party, { heroes: [...this.party.values()] }));
        if (this.world) this.mp.send(from, encode(Msg.State, snapshot(this.world)));
        this.emit('watchers', [...this.watchers.values()]);
        return;
      }
      const hero = checkHero(m.body.hero);
      if (!hero) return this.mp.send(from, encode(Msg.Reject, { why: 'bad-hero' }));
      if (!this.rules.classes.includes(hero.cls) || !this.rules.kinds.includes(hero.kind || 'human'))
        return this.mp.send(from, encode(Msg.Reject, { why: 'not-allowed', rules: this.rules }));
      const old = this.party.get(hero.id);
      if (!old && !this.open) return this.mp.send(from, encode(Msg.Reject, { why: 'closed' }));     // heroes already here can always come back
      if (!old && [...this.party.values()].filter(p => p.online).length >= this.opts.max) return this.mp.send(from, encode(Msg.Reject, { why: 'full' }));
      if (old && old.online && old.peer !== from) this.mp.kick(old.peer);     // same hero on a new connection
      // Drop any other hero this peer had claimed.
      for (const [id, p] of this.party) if (p.peer === from && id !== hero.id) this.party.delete(id);
      // The GM's copy wins once a hero has been at this table; a new arrival brings their saved progress.
      const prog = old?.prog ?? hero.prog ?? newProgress(hero.cls);
      this.party.set(hero.id, { ...hero, prog, peer: from, online: true, gold: old?.gold ?? hero.gold ?? 0 });
      welcome();
      if (this.world) { this.world.addHero(hero.id, hero.cls, old?.gold ?? hero.gold ?? 0, statsOf(prog), prog.pet === 'hawk', gearPowers(prog), hero.kind, this.rules.steal); this.mp.send(from, encode(Msg.State, snapshot(this.world))); }
      this.changed();
    } else if (m.type === Msg.Input) {
      const hero = [...this.party.values()].find(p => p.peer === from && p.online);
      const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
      const int = (v: any) => (Number.isInteger(v) && v >= 0 && v < 1e9 ? v : 0);
      const a = Array.isArray(m.body.a) ? m.body.a : [];
      const e = Array.isArray(m.body.e) ? m.body.e : [];
      if (hero && this.world) this.world.inputs.set(hero.id, {
        mx: num(m.body.mx), my: num(m.body.my), a: [int(a[0]), int(a[1]), int(a[2]), int(a[3]), int(a[4]), int(a[5])],
        e: [Math.min(EMOTES.length - 1, int(e[0])), int(e[1])],
        ...(Array.isArray(m.body.aim) && m.body.aim.length === 2 ? { aim: [num(m.body.aim[0]), num(m.body.aim[1])] as [number, number] } : {}),
      });
    } else if (m.type === Msg.Pick || m.type === Msg.Wear || m.type === Msg.Gift || m.type === Msg.Use) {
      const me = [...this.party.values()].find(p => p.peer === from && p.online);
      if (me) this.onProgressMsg(me, m.type, m.body);
    } else if (m.type === Msg.Travel) {
      const me = [...this.party.values()].find(p => p.peer === from && p.online);
      if (me && typeof m.body.busy === 'boolean') this.heroBusy(me.id, m.body.busy);
      else if (me) this.heroReady(me.id, m.body.ready !== false);
    } else if (m.type === Msg.Pause) {
      const who = this.watchers.get(from) ?? [...this.party.values()].find(p => p.peer === from && p.online)?.name;
      if (who) this.setPaused(!!m.body.on, who);
    } else if (m.type === Msg.Rename) {
      const name = cleanName(m.body.name);
      if (!name) return;
      if (this.watchers.has(from)) { this.watchers.set(from, name); this.emit('watchers', [...this.watchers.values()]); return; }
      const me = [...this.party.values()].find(p => p.peer === from && p.online);
      if (!me || me.name === name) return;
      const was = me.name;
      me.name = name;
      this.changed();
      this.emit('renamed', me.id, was, name);
    } else if (m.type === Msg.Bye) {
      if (this.watchers.delete(from)) this.emit('watchers', [...this.watchers.values()]);
      for (const [id, p] of this.party) if (p.peer === from) { this.party.delete(id); this.world?.removeHero(id); }
      this.changed();
    }
  }

  /** People watching the table (by relay peer), with their names. */
  watchers = new Map<number, string>();
  private onLeave(peer: number) {
    if (this.watchers.delete(peer)) this.emit('watchers', [...this.watchers.values()]);
    let any = false;
    for (const p of this.party.values()) if (p.peer === peer && p.online) { p.online = false; any = true; this.world?.inputs.delete(p.id); }
    if (any) this.changed();
  }

  private changed() {
    this.broadcast(Msg.Party, { heroes: [...this.party.values()] });
    this.mp.setInfo(this.info());
    this.emit('party', [...this.party.values()]);
  }

  private broadcast(type: Msg, body: unknown = {}) { this.mp.send(255, encode(type, body)); }

  say(text: string) {
    this.caption = cleanText(text);
    this.broadcast(Msg.Caption, { text: this.caption });
  }

  /** Starts a room for everyone. Throws if the card is bad. */
  startScene(cardIn: unknown, seedIn?: number) {
    const card = checkRoomCard(cardIn);
    this.beginAdventure();
    if (this.world) this.bank();                 // moving straight on from another room: keep the gold
    const seed = Number.isInteger(seedIn) ? seedIn! : Math.floor(Math.random() * 2 ** 31);
    this.scene = { card, seed };
    this.world = new World(buildRoom(card, seed), seed, { shared: this.opts.shared ?? true });
    this.world.pace = PACES[this.pace];
    for (const p of this.party.values()) if (p.online) this.world.addHero(p.id, p.cls, p.gold, statsOf(p.prog), p.prog.pet === 'hawk', gearPowers(p.prog), p.kind, this.rules.steal);
    this.roomStart = new Map([...this.world.heroes.values()].map(h => [h.id, h.gold]));
    this.placeGoals(false);
    this.broadcast(Msg.Scene, { card, seed, marks: this.world.marks });
    this.emit('scene', card, seed, this.world.room);
    this.sendState();
    this.clock.stop(); this.clock.start();
  }

  /** Copies gold earned in the room back to the party (and tells everyone). */
  private bank() {
    if (!this.world) return;
    for (const h of this.world.heroes.values()) { const p = this.party.get(h.id); if (p) p.gold = h.gold; }
    this.changed();
  }

  reviveAll() { this.world?.reviveAll(); }

  // ---------------------------------------------------------------- experience, levels, loot

  /** Hidden "karma": tracks who's had a rough time (knocked out, bad rolls, no loot) so a nice surprise comes
   *  their way soon. Never shown to anyone. */
  karma = new Map<string, number>();
  /** Per-session tally of each kid's big moments and setbacks, so the GM can see who needs a win. */
  moments = new Map<string, { highs: number; lows: number }>();
  private tally(id: string, high: boolean) {
    const t = this.moments.get(id) || { highs: 0, lows: 0 };
    if (high) t.highs++; else t.lows++;
    this.moments.set(id, t);
  }
  private sad(id: string, n: number) { this.karma.set(id, Math.max(-6, Math.min(10, (this.karma.get(id) || 0) + n))); }
  /** It works both ways: the GM can quietly mark mean behaviour (bashing the shopkeeper again), and that
   *  hero's dice lean the other way a little for the next few rolls. Later NPC attacks will count too. */
  naughty(id: string) { this.sad(id, -3); }

  private moment(body: any) { this.broadcast(Msg.Moment, body); this.emit('moment', body); }

  /** Experience from what happened in a room. Shared tables share it with everyone. */
  private rewards(events: SimEvent[]) {
    const xp = new Map<string, number>();
    const add = (ids: string[], n: number) => { for (const id of ids) xp.set(id, (xp.get(id) || 0) + n); };
    for (const e of events) {
      if (e.k === 'defeat') { add(e.to, e.coins >= 20 ? 25 : 5); if (e.coins >= 20) this.tally(e.by, true); }   // bonking a boss is a big moment
      else if (e.k === 'smash') add(e.to, 1);
      else if (e.k === 'chest') add(e.to, 5);
      else if (e.k === 'cleared') add(e.tally.map(t => t[0]), 20);
      else if (e.k === 'loot') this.grant(e.id, e.item, false);
      else if (e.k === 'locked') this.tryKey(e.id, e.g);
      else if (e.k === 'ko') { this.sad(e.id, 2); this.tally(e.id, false); }
      if (e.k === 'chest' || (e.k === 'smash' && e.surprise)) this.cheerUpSaddest(e.by);
    }
    let any = false;
    for (const [id, n] of xp) if (this.addXp(id, n, false)) any = true;
    if (any || xp.size) this.changedSoon();
  }
  private changedTimer: any;
  /** Party updates during a fight are batched, at most twice a second. */
  private changedSoon() { if (!this.changedTimer) this.changedTimer = setTimeout(() => { this.changedTimer = null; this.changed(); }, 500); }

  /** Adds experience (with a catch-up boost for heroes behind the rest). Returns true on a level-up. */
  addXp(heroId: string, n: number, announce = true): boolean {
    const p = this.party.get(heroId);
    if (!p || n <= 0) return false;
    const top = Math.max(...[...this.party.values()].map(m => levelForXp(m.prog.xp)));
    const before = levelForXp(p.prog.xp);
    const boost = before < top ? 1.5 : 1;
    p.prog.xp = Math.min(xpForLevel(MAX_LEVEL), p.prog.xp + Math.round(n * boost));
    const after = levelForXp(p.prog.xp);
    if (after > before) { this.moment({ k: 'levelup', id: heroId, level: after }); this.tally(heroId, true); }
    if (announce) this.changed();
    return after > before;
  }
  giveXpAll(n: number) { for (const p of this.party.values()) if (p.online) this.addXp(p.id, n, false); this.changed(); }
  levelUp(heroId: string) {
    const p = this.party.get(heroId);
    if (!p) return;
    const need = xpForLevel(levelForXp(p.prog.xp) + 1) - p.prog.xp;
    p.prog.xp += Math.max(0, need);
    const lv = levelForXp(p.prog.xp);
    this.moment({ k: 'levelup', id: heroId, level: lv });
    this.changed();
  }

  /** Someone bumped the locked gate: if they (or anyone right there) has a key, it opens. */
  private tryKey(heroId: string, gate?: number) {
    const p = this.party.get(heroId);
    if (!p || !this.world) return;
    const i = p.prog.pocket.findIndex(id => id === 'gold-key' || id === 'key');
    if (i < 0) { this.moment({ k: 'locked', id: heroId }); return; }
    const key = p.prog.pocket.splice(i, 1)[0];
    if (gate != null) this.world.openThing(gate); else this.world.openGate();
    this.moment({ k: 'use', id: heroId, item: key, eat: false });
    this.changed();
  }

  /** When something good is found, a hero who's been having a rough time also gets a nice surprise. */
  private cheerUpSaddest(finder: string) {
    let best = '', bk = 2;      // two or three bad things in a row (karma 3+) earns a treat
    for (const [id, k] of this.karma) if (k > bk && id !== finder && this.party.get(id)?.online) { bk = k; best = id; }
    if (!best) return;
    const r = Math.random;
    const nice = ITEMS.filter(i => i.rare || i.power);
    this.grant(best, nice[Math.floor(r() * nice.length)].id, false);
  }

  /** Gives an item (gear or pocket) to a hero. */
  grant(heroId: string, item: string, announce = true) {
    const p = this.party.get(heroId);
    if (!p || (!ITEM.has(item) && !POCKET.has(item))) return;
    const where = giveItem(p.prog, item);
    if (where === 'full') return;
    if ((this.karma.get(heroId) || 0) > 0) this.karma.set(heroId, 0);
    if (ITEM.has(item)) this.tally(heroId, true);
    this.world?.setStats(heroId, statsOf(p.prog), gearPowers(p.prog));
    this.moment({ k: 'loot', id: heroId, item, where });
    if (announce) this.changed(); else this.changedSoon();
  }

  private onProgressMsg(me: PartyMember, type: Msg, b: any) {
    const prog = me.prog;
    if (type === Msg.Pick) {
      if (pendingPicks(prog) <= 0) return;
      const choices = upgradeChoices(prog.picks.length + 2, me.id).map(u => u.id);
      if (!choices.includes(b.choice)) return;
      prog.picks.push(b.choice);
    } else if (type === Msg.Wear) {
      if (!wear(prog, b.bag)) return;
    } else if (type === Msg.Gift) {
      const to = this.party.get(String(b.to));
      if (!to || to.id === me.id) return;
      const from = { bag: Number.isInteger(b.bag) ? b.bag : undefined, pocket: Number.isInteger(b.pocket) ? b.pocket : undefined,
        slot: SLOTS.includes(b.slot) ? b.slot as Slot : undefined };
      const id = takeItem(prog, from);
      if (!id) return;
      if (giveItem(to.prog, id) === 'full') { giveItem(prog, id); return; }      // their pockets are full: give it back
      this.world?.setStats(to.id, statsOf(to.prog), gearPowers(to.prog));
      this.moment({ k: 'gift', id: me.id, to: to.id, item: id });
    } else if (type === Msg.Use) {
      const i = Number.isInteger(b.pocket) ? b.pocket : -1;
      const id = prog.pocket[i];
      const it = id && POCKET.get(id);
      if (!it) return;
      if (it.eat) { prog.pocket.splice(i, 1); this.world?.heal(me.id, it.eat); }
      this.moment({ k: 'use', id: me.id, item: id, eat: !!it.eat });     // "Evelyn holds up a rope!" for the GM to work with
    }
    this.world?.setStats(me.id, statsOf(prog), gearPowers(prog));
    this.changed();
  }

  // ---------------------------------------------------------------- story challenges and dice

  private sendTable() { this.broadcast(Msg.Table, this.table); this.emit('table', this.table); }
  private onlineHeroes() { return [...this.party.values()].filter(p => p.online); }

  startChallenge(o: { title: string; goal: string; need: number; win?: string; lose?: string; cast?: string }) {
    const first = this.onlineHeroes()[0]?.id ?? null;
    this.table = { challenge: { id: this.nextId++, title: cleanText(o.title, 60) || 'A challenge', goal: cleanText(o.goal, 120),
      need: Math.max(1, Math.min(9, Math.round(o.need) || 3)), wins: 0, misses: 0, turn: first, done: '',
      win: cleanText(o.win || '', 400), lose: cleanText(o.lose || '', 400), ...(o.cast && /^[a-z]{1,16}$/.test(o.cast) ? { cast: o.cast } : {}) }, roll: null };
    this.sendTable();
  }

  spotlight(heroId: string) {
    const c = this.table.challenge;
    if (!c || c.done || !this.party.has(heroId)) return;
    c.turn = heroId;
    this.sendTable();
  }

  /** Rolls for a hero. In a challenge it counts toward the goal and moves the spotlight on. */
  roll(heroId: string, diff: Diff, bonus: number, what = '', kind: Roll['kind'] = 'challenge'): Roll | null {
    if (!this.party.has(heroId)) return null;
    const die = rollD20();
    const who = this.party.get(heroId)!;
    bonus += statsOf(who.prog).luck + (KIND_PERKS[who.kind || 'human'].luck || 0);   // lucky dice from upgrades, trinkets and being a halfling
    const k = this.karma.get(heroId) || 0;
    if (k >= 3) bonus += 2;                                       // a quiet helping hand after a rough patch
    else if (k <= -2) bonus -= 1;                                 // ...or a little payback for being mean
    const ok = succeeds(die, diff, bonus);
    this.sad(heroId, k < 0 ? 1 : ok ? -2 : 1);                    // naughtiness wears off one roll at a time
    if (die === 20) this.tally(heroId, true); else if (!ok) this.tally(heroId, false);
    if (ok) this.addXp(heroId, kind === 'challenge' ? 10 : 5, false);
    const roll: Roll = { id: this.nextId++, hero: heroId, diff, bonus: Math.max(-3, Math.min(10, bonus)), die, ok, what: cleanText(what, 120), kind };
    this.table.roll = roll;
    const c = this.table.challenge;
    if (kind === 'challenge' && c && !c.done) {
      if (ok) c.wins++; else c.misses++;
      if (c.wins >= c.need) { c.done = 'won'; c.prize = CHALLENGE_PRIZE.won; this.prizeAll(c.prize); }
      else if (c.misses >= MAX_MISSES) { c.done = 'lost'; c.prize = CHALLENGE_PRIZE.lost; this.prizeAll(c.prize); }
      else {                                   // pass the spotlight to the next hero
        const hs = this.onlineHeroes();
        const i = hs.findIndex(h => h.id === heroId);
        c.turn = hs.length ? hs[(i + 1) % hs.length].id : null;
      }
    }
    this.sendTable();
    this.changed();
    return roll;
  }

  /** The end of a challenge: EVERY hero at the table gets the prize (also anyone who's dropped out for a
   *  moment, so nobody misses it), and the gold goes straight into the room too. */
  private prizeAll(p: { xp: number; gold: number }) {
    for (const m of this.party.values()) {
      this.addXp(m.id, p.xp, false);
      if (p.gold) { m.gold += p.gold; const h = this.world?.heroes.get(m.id); if (h) h.gold += p.gold; }
    }
    this.changed();
  }

  endChallenge() { this.table = { ...this.table, challenge: null, roll: null }; this.sendTable(); }

  // ---------------------------------------------------------------- quests

  /** A new quest. Goals go into the rooms still to come (`spread`, in a dungeon), the room playing now
   *  (`here`), or the next room started (`next`). Goals can also name a room by its title (story chapters).
   *  A new main quest replaces an unfinished one. */
  newQuest(o: { title: string; main: boolean; goals: { kind: GoalKind; text: string; icon?: string; at?: string }[]; where?: 'spread' | 'here' | 'next' }) {
    const quests = (this.table.quests || []).filter(q => !(o.main && q.main && !q.done));
    while (quests.length >= MAX_QUESTS) { const i = quests.findIndex(q => q.done); quests.splice(i >= 0 ? i : 0, 1); }
    const d = this.dungeon;
    const first = d ? d.index + (this.world ? 1 : 0) : 0, last = d ? d.plan.chunks.length - 1 : 0;
    const where = o.where ?? (d && first <= last ? 'spread' : 'here');
    let n = 0;
    const goals: Goal[] = o.goals.filter(g => GOAL_KINDS.includes(g.kind) && cleanText(g.text, 60)).slice(0, MAX_GOALS).map(g => {
      const text = cleanText(g.text, 60);
      const goal: Goal = { id: this.nextId++, kind: g.kind, text, icon: g.icon || guessIcon(g.kind, text), done: false };
      if (g.kind === 'story') return goal;
      if (g.at) goal.where = { title: cleanText(g.at, 60) };
      else if (where === 'spread' && d && first <= last) goal.where = { part: Math.min(last, first + n++) };
      else if (where === 'next' || !this.world) goal.where = { next: true };
      else goal.where = { now: true };
      return goal;
    });
    if (!goals.length) goals.push({ id: this.nextId++, kind: 'story', text: cleanText(o.title, 60) || 'Do the quest', icon: '📜', done: false });
    quests.push({ id: this.nextId++, title: cleanText(o.title, 60) || 'A quest', main: !!o.main, goals, done: false });
    if (o.main) quests.sort((a, b) => Number(b.main) - Number(a.main));
    this.table = { ...this.table, quests };
    if (this.world) this.placeGoals(true);
    this.sendTable();
  }
  /** Old style: a title and steps the GM ticks by hand. */
  setQuest(title: string, steps: string[] = []) {
    this.newQuest({ title, main: true, goals: steps.map(text => ({ kind: 'story' as const, text })) });
  }

  /** Lays the quest goals that belong in the room playing now into it. `live`: the room is already going,
   *  so tell everyone about the new marks. */
  private placeGoals(live: boolean) {
    const w = this.world, sc = this.scene; if (!w || !sc) return;
    const d = this.dungeon;
    const due: Goal[] = [];
    for (const q of this.table.quests || []) for (const g of q.goals) {
      const at = g.where; if (g.done || !at) continue;
      if ('now' in at || 'next' in at || ('part' in at && d && at.part <= d.index) || ('title' in at && at.title.toLowerCase() === sc.card.title.toLowerCase())) due.push(g);
    }
    if (!due.length) return;
    const spots = goalSpots(w.room, due.length, (x, y) => !solidAt(w.room, x, y), w.marks);
    const roomFoe = (w.room.monsters.find(m => !m.boss)?.kind ?? 'kobold') as SimKind;
    due.forEach((g, i) => {
      const at = spots[i] ?? spots[0] ?? w.room.spawns[0];
      if (!at) return;
      // A boss is named without "the" ("Slime Queen"), and is the monster its name says if it says one.
      const named = g.text.replace(/^(the|a|an) /i, '');
      const foe = (SIM_KINDS as readonly string[]).find(k => k !== 'chicken' && k !== 'mimic' && g.text.toLowerCase().includes(k)) as SimKind | undefined;
      const label = g.kind === 'beat' ? named.charAt(0).toUpperCase() + named.slice(1) : g.text;
      w.addMark({ g: g.id, kind: g.kind as QuestMark['kind'], x: at.x, y: at.y, icon: g.icon, label }, foe ?? roomFoe);
      delete g.where; g.placed = sc.card.title;
    });
    if (live) { this.broadcast(Msg.Marks, { marks: w.marks }); this.emit('marks', w.marks); }
  }

  /** A goal is done (a hero got there, the boss fell, or the GM ticked it): prizes for everyone. */
  goalDone(goalId: number) {
    for (const q of this.table.quests || []) {
      const g = q.goals.find(x => x.id === goalId); if (!g) continue;
      if (g.done) return;
      g.done = true; delete g.where;
      this.world?.marksDone.add(goalId);
      this.prizeAll(QUEST_PRIZE.goal);
      if (!q.done && q.goals.every(x => x.done)) { q.done = true; this.prizeAll(q.main ? QUEST_PRIZE.main : QUEST_PRIZE.side); }
      this.table = { ...this.table, quests: [...(this.table.quests || [])] };
      this.sendTable();
      return;
    }
  }
  /** The GM ticks (or unticks) a goal by hand. */
  toggleGoal(goalId: number) {
    for (const q of this.table.quests || []) {
      const g = q.goals.find(x => x.id === goalId); if (!g) continue;
      if (!g.done) return this.goalDone(goalId);
      g.done = false; q.done = false; this.world?.marksDone.delete(goalId);
      this.table = { ...this.table, quests: [...(this.table.quests || [])] };
      this.sendTable();
      return;
    }
  }
  /** Put a goal that's still waiting for its room into the room playing now instead. */
  goalHere(goalId: number) {
    for (const q of this.table.quests || []) { const g = q.goals.find(x => x.id === goalId); if (g && !g.done && g.kind !== 'story' && !g.placed) g.where = { now: true }; }
    this.placeGoals(true); this.sendTable();
  }
  removeQuest(id: number) { this.table = { ...this.table, quests: (this.table.quests || []).filter(q => q.id !== id) }; this.sendTable(); }
  clearQuest() { this.table = { ...this.table, quests: [] }; this.sendTable(); }
  get quests(): Quest[] { return this.table.quests || []; }

  openGate() { this.world?.openGate(); }

  // ---------------------------------------------------------------- surviving a reload of the GM's page

  /** Everything needed to pick the table up again after the GM's page reloads (to load a new version of
   *  the game mid-session, or after a crash). The GM screen saves this every few seconds. */
  saveState(): SavedTable {
    if (this.world) for (const h of this.world.heroes.values()) { const p = this.party.get(h.id); if (p) p.gold = h.gold; }
    return {
      v: 1, at: Date.now(), opts: { table: this.opts.table, gm: this.opts.gm, max: this.opts.max, public: this.opts.public, shared: this.opts.shared, rules: this.rules }, tid: this.tid, key: this.key,
      party: [...this.party.values()].map(p => ({ ...p, online: false, peer: -1 })),
      rules: this.rules, open: this.open, status: this.status, caption: this.caption, table: this.table,
      scene: this.scene, dungeon: this.dungeon, pace: this.pace,
    };
  }
  /** Picks up a saved table: same table id (so kids' games find it again by themselves), same heroes and
   *  progress, same quest, same dungeon. Call before start(); the room restarts fresh once hosted. */
  resume(s: SavedTable) {
    this.tid = s.tid;
    if (typeof s.key === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s.key)) this.key = s.key;
    if (s.pace && s.pace in PACES) this.pace = s.pace;
    for (const p of s.party) { const c = checkParty({ heroes: [{ ...p, peer: 0 }] })?.[0]; if (c) this.party.set(c.id, { ...c, online: false, peer: -1 }); }
    this.rules = checkRules(s.rules); this.open = s.open !== false; this.status = s.status === 'playing' ? 'playing' : 'gathering';
    this.caption = cleanText(s.caption); this.table = checkTable(s.table) ?? this.table;
    this.dungeon = s.dungeon ?? null;
    const scene = s.scene;
    this.once('hosted', () => { if (scene) { try { this.startScene(scene.card, scene.seed); } catch { /* a bad card: start without a room */ } } this.changed(); });
  }

  // ---------------------------------------------------------------- dungeons: a run of chunks with breaks between

  dungeon: { plan: DungeonPlan; index: number } | null = null;
  /** Starts a dungeon plan at its first chunk. */
  startDungeon(plan: DungeonPlan) {
    this.beginAdventure();                              // playing something = the adventure has begun
    this.dungeon = { plan, index: 0 };
    this.startScene(this.leveled(0));
    this.emit('dungeon', this.dungeon);
  }
  /** At a break: change what's coming next (same place in the dungeon, a new kind of place). */
  respiceNext(kind: ChunkKind, title?: string) {
    const d = this.dungeon; if (!d || d.index + 1 >= d.plan.chunks.length) return;
    d.plan = respice(d.plan, d.index + 1, kind, title);
    if (this.travel) {                                   // changed during the breather: the map shows the new place too
      this.travel = { ...this.travel, route: d.plan.chunks.map(c => ({ kind: c.kind, title: c.card.title })) };
      this.broadcast(Msg.Travel, this.travel);
      this.emit('travel', this.travel);
    }
    this.emit('dungeon', d);
  }
  /** How long the breather between dungeon rooms lasts (a summary, then the walk on the map). 0 = straight in. */
  breatherMs = 45000;
  /** The breather lasts at least this long (the summary and the map), then ends as soon as every hero is ready. */
  breatherMinMs = 9000;
  private travelAt = 0;
  /** The breather now showing, if any. */
  travel: TravelInfo | null = null;
  private travelTimer: ReturnType<typeof setTimeout> | null = null;
  private roomStart = new Map<string, number>();     // gold each hero had walking in

  /** Through the door or down the stairs, into the next chunk: first a short breather for everyone, showing
   *  what each hero did in that room and the party walking along the dungeon map. The GM can go at once or wait. */
  nextChunk(breatherMs = this.breatherMs) {
    const d = this.dungeon; if (!d) return false;
    if (this.travel) { this.goNow(); return true; }                // pressed again during the breather: go now
    if (d.index + 1 >= d.plan.chunks.length) return false;
    if (breatherMs <= 0 || !this.world) { this.enterChunk(); return true; }
    const sum: TravelInfo['sum'] = [...this.world.heroes.values()].map(h => ({ id: h.id, gold: Math.max(0, h.gold - (this.roomStart.get(h.id) ?? h.gold)), bonks: h.bonks, smashes: h.smashes }));
    this.travel = { route: d.plan.chunks.map(c => ({ kind: c.kind, title: c.card.title })), from: d.index, to: d.index + 1, ms: breatherMs, sum, hold: false, ready: [], busy: [] };
    this.travelAt = Date.now();
    this.broadcast(Msg.Travel, this.travel);
    this.emit('travel', this.travel);
    this.travelTimer = setTimeout(() => this.goNow(), breatherMs);
    return true;
  }
  /** During the breather: stop the countdown (the GM wants to talk), or end it and go in. */
  holdTravel() {
    if (!this.travel || this.travel.hold) return;
    if (this.travelTimer) clearTimeout(this.travelTimer); this.travelTimer = null;
    this.travel = { ...this.travel, hold: true };
    this.broadcast(Msg.Travel, this.travel);
    this.emit('travel', this.travel);
  }
  goNow() { if (this.travel) this.enterChunk(); }
  /** A hero says they're done with gear and ready for the next room. Everyone ready (after the summary
   *  and map have had their moment) and in we go, unless the GM pressed Wait. */
  private heroReady(id: string, on: boolean) {
    const t = this.travel; if (!t) return;
    const ready = new Set(t.ready); if (on) ready.add(id); else ready.delete(id);
    this.travel = { ...t, ready: [...ready] };
    this.broadcast(Msg.Travel, this.travel);
    this.emit('travel', this.travel);
    this.checkAllReady();
  }
  /** Someone opened (or closed) My hero or the reward picker during the breather: the countdown waits for them. */
  private travelLeft = 0;                 // ms left on the countdown while it's waiting
  private heroBusy(id: string, on: boolean) {
    const t = this.travel; if (!t) return;
    const busy = new Set(t.busy || []);
    if (on === busy.has(id)) return;
    if (on) busy.add(id); else busy.delete(id);
    const ready = on ? t.ready.filter(x => x !== id) : t.ready;              // busy means not ready yet
    if (on && busy.size === 1 && this.travelTimer) {                          // first one busy: stop the clock
      clearTimeout(this.travelTimer); this.travelTimer = null;
      this.travelLeft = Math.max(0, t.ms - (Date.now() - this.travelAt));
    }
    if (!on && busy.size === 0 && !t.hold && !this.travelTimer) {            // everyone done: start it again (at least 8 s)
      const left = Math.max(8000, this.travelLeft);
      this.travelAt = Date.now() - (t.ms - left);
      this.travelTimer = setTimeout(() => this.goNow(), left);
    }
    this.travel = { ...t, busy: [...busy], ready };
    this.broadcast(Msg.Travel, this.travel);
    this.emit('travel', this.travel);
    this.checkAllReady();
  }
  private checkAllReady() {
    const t = this.travel; if (!t || t.hold || (t.busy && t.busy.length)) return;
    const online = this.onlineHeroes();
    if (!online.length || !online.every(p => t.ready.includes(p.id))) return;
    const wait = this.breatherMinMs - (Date.now() - this.travelAt);
    if (wait > 0) { setTimeout(() => this.checkAllReady(), wait + 20); return; }
    this.goNow();
  }
  private enterChunk() {
    const d = this.dungeon; if (!d) return;
    if (this.travelTimer) clearTimeout(this.travelTimer); this.travelTimer = null;
    this.travel = null;
    if (d.index + 1 >= d.plan.chunks.length) return;
    d.index++;
    this.startScene(this.leveled(d.index));
    this.emit('dungeon', d);
  }
  /** A dungeon part's card, marked with how far in it is (monsters get tougher as the dungeon goes on). */
  private leveled(i: number): RoomCard {
    const n = this.dungeon!.plan.chunks.length;
    return { ...this.dungeon!.plan.chunks[i].card, level: n > 1 ? i / (n - 1) : 0 };
  }
  leaveDungeon() {
    if (this.travelTimer) clearTimeout(this.travelTimer); this.travelTimer = null;
    this.travel = null;
    this.dungeon = null; this.emit('dungeon', null);
  }

  /** Ends the room for everyone. `why` tells the heroes what's going on: the room is won, the dungeon or
   *  story is finished, or the GM stopped it (they see a gentle "hang on" screen, not just a blank). */
  endScene(why: EndWhy = 'stopped') {
    this.bank();
    this.clock.stop();
    this.scene = null; this.world = null;
    this.broadcast(Msg.EndScene, { why });
    this.emit('endscene', why);
  }

  private holdTicks = 0;
  /** Game speed for this table (kept across rooms). */
  pace: PaceName = 'normal';
  /** Paused: the room stands still for everyone until someone presses play. */
  paused = false;
  setPace(p: PaceName) {
    if (!(p in PACES)) return;
    this.pace = p;
    if (this.world) this.world.pace = PACES[p];
    this.emit('pace', p);
    this.sendState();
  }
  setPaused(on: boolean, by = this.opts.gm) {
    if (this.paused === !!on) return;
    this.paused = !!on;
    if (this.paused && this.travel) this.holdTravel();            // pausing during the breather stops its countdown too
    this.broadcast(Msg.Pause, { on: this.paused, by });
    this.emit('pause', this.paused, by);
    this.sendState();
  }

  private tick() {
    if (!this.world) return;
    // Paused, or the breather between rooms: the room holds still, but everyone still hears from us now and then.
    if (this.paused || this.travel) { if (++this.holdTicks % 4 === 0) this.sendState(); return; }
    const t0 = performance.now();
    const events = this.world.step();
    simTime(performance.now() - t0);
    if (events.length) {
      this.broadcast(Msg.Event, { e: events });                  // one message per tick, however busy
      for (const e of events) this.emit('event', e);
      this.rewards(events);
      if (events.some(e => e.k === 'cleared')) this.bank();
      for (const e of events) if (e.k === 'quest') this.goalDone(e.g);
    }
    this.sendState();
  }
  private sendState() {
    if (!this.world) return;
    const snap = snapshot(this.world);
    if (this.paused) snap.pz = 1;
    this.broadcast(Msg.State, snap);
    this.emit('state', snap);
  }

  /** The GM's Unstick button: that hero pops out next to the way in (wherever they're stuck). */
  unstick(heroId: string) { if (this.world?.unstick(heroId)) { this.world.heroes.get(heroId)!.inv = 1.5; this.sendState(); } }

  /** The GM changes their own name: shown in the lobby list and on every kid's screen. */
  renameGm(name: string) {
    const n = cleanName(name); if (!n || n === this.opts.gm) return;
    this.opts.gm = n;
    this.mp.setInfo(this.info());
    this.broadcast(Msg.Rename, { gm: n });
  }

  setOpen(open: boolean) { this.open = open; this.mp.setInfo(this.info()); }

  /** Wraps the whole adventure up: ends whatever is playing, and shows "The End" on every screen, with
   *  what each hero got. Begin the adventure again to carry on another time (heroes keep everything). */
  endAdventure(title = '') {
    if (this.dungeon) this.leaveDungeon();
    if (this.world) this.endScene('finished');
    const q = (this.table.quests || []).find(x => x.main);
    this.table = { ...this.table, challenge: null, roll: null, finale: { id: this.nextId++, title: cleanText(title, 80) || (q?.title ?? '') } };
    this.status = 'gathering'; this.mp.setInfo(this.info());
    this.sendTable();
    this.changed();
    this.emit('ended');
  }
  beginAdventure() {
    if (this.table.finale) { this.table = { ...this.table, finale: null }; this.sendTable(); }
    if (this.status === 'playing') return; this.status = 'playing'; this.mp.setInfo(this.info()); this.emit('begun'); }

  remove(heroId: string) {
    const p = this.party.get(heroId);
    if (!p) return;
    if (p.online) this.mp.kick(p.peer);
    this.party.delete(heroId);
    this.world?.removeHero(heroId);
    this.changed();
  }

  /** Connection or room lost: keep the party, and get the room back (the same code: see the top of this file). */
  private async lost() {
    if (this.stopped || this.relosting) return;
    this.relosting = true;
    this.emit('reconnecting');
    for (const p of this.party.values()) p.online = false;
    for (let attempt = 0; !this.stopped; attempt++) {
      await sleep(Math.min(1000 * 2 ** attempt, 10_000));
      try {
        this.mp.close();
        this.mp = makeMeetpoint(this.opts.url);
        this.wire(this.mp);
        await this.mp.connect();
        await this.hostRoom();
        this.reconnects++;
        this.relosting = false;
        this.changed();
        return;   // kids get the scene again in their Welcome
      } catch { /* try again */ }
    }
  }

  stop() {
    this.stopped = true;
    this.broadcast(Msg.Closing);                 // otherwise the relay would hand the room to a kid to keep for us
    this.beat?.stop();
    if (this.travelTimer) clearTimeout(this.travelTimer);
    this.clock.stop();
    this.mp.leave();
    this.mp.close();
  }
}

// ---------------------------------------------------------------- Kid

export class KidSession extends Emitter {
  mp: Meetpoint;
  party: PartyMember[] = [];
  caption = '';
  table = '';
  gm = '';
  private code = '';
  private tid = '';
  private stopped = false;
  private rejoining = false;
  room: Room | null = null;
  story: TableState = { challenge: null, roll: null, quests: [] };     // the quest, current challenge and latest roll
  rules: TableRules = checkRules(null);
  private lastInput = '';
  private lastInputAt = 0;

  /** watch: join without a hero, just to see the game (a parent, a sibling, a camera for a stream). */
  constructor(public hero: Hero, private url?: string, public watch = false) {
    super();
    this.mp = makeMeetpoint(url);
  }

  /** Join by a room id from the list (with its info) or by a code. Resolves once the GM has welcomed us. */
  async join(target: { room?: string; code?: string; tid?: string }) {
    if (!this.mp.connected) { this.wire(this.mp); await this.mp.connect(); }
    await this.enter(target);
  }

  private wire(mp: Meetpoint) {
    const cur = () => mp === this.mp;      // ignore late events from a connection we've replaced
    mp.on('data', (from: number, bytes: Uint8Array) => {
      if (!cur()) return;
      if (from === mp.host) this.onData(bytes);
      else if (mp.isHost) this.keeping(from, bytes);                   // we're keeping the room for the GM
    });
    mp.on('owner', (m: any) => cur() && this.onOwner(m));
    mp.on('closed', (m: any) => {
      if (!cur()) return;
      if (m.why === 'kicked') { this.stopped = true; this.emit('kicked'); } else this.lost();
    });
    mp.on('disconnected', () => cur() && this.lost());
    mp.report = () => ({ ...readStats(), build: PROTO_VER, rc: this.reconnects });
  }
  private reconnects = 0;
  private codeGone = false;
  /** What's meant for the GM goes to whoever hosts the room now. */
  private toGm(body: Uint8Array) { if (this.mp.host >= 0) this.mp.send(this.mp.host, body); }

  // ---- The GM dropped: the relay gave the room to one of us, who keeps it until the GM is back.
  private gmTag = '';
  private waitingForGm = false;
  private onOwner(m: { id: number; why: string }) {
    if ((m.why === 'left' || m.why === 'quiet') && !this.waitingForGm) { this.waitingForGm = true; this.emit('reconnecting'); }
    // A new host: say hello to it. If it's the GM, it welcomes us back with the whole table; if it's a
    // kid keeping the room, it ignores us.
    if (!this.mp.isHost) setTimeout(() => this.hello(), 100 + Math.random() * 400);
  }
  /** Keeping the room: the GM is back if it shows the key whose hash it gave us. */
  private async keeping(from: number, bytes: Uint8Array) {
    const m = decode(bytes);
    if (!m || m.type !== Msg.Claim || typeof m.body?.key !== 'string' || !this.gmTag) return;
    if (await keyTag(m.body.key) === this.gmTag && this.mp.isHost) this.mp.give(from);
  }

  private async enter(target: { room?: string; code?: string; tid?: string }) {
    const w = await this.mp.join({ room: target.room, code: target.room ? undefined : target.code, name: this.hero.name });
    this.code = w.code || this.code;
    this.tid = target.tid || w.info?.tid || this.tid;
    const welcomed = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => { off(); reject(new Error('The Game Master did not answer.')); }, 8000);
      const ok = () => { off(); resolve(); };
      const bad = (why: string) => { off(); reject(Object.assign(new Error(why === 'version'
        ? 'This table is using a different version of the game. Reload the page.'
        : why === 'not-allowed' ? 'That kind of hero isn\'t at this table today. Pick or make another hero!'
        : why === 'closed' ? 'This table isn\'t taking new heroes right now. Ask the Game Master!' : 'The Game Master could not seat your hero.'), { code: why })); };
      const off = () => { clearTimeout(t); this.offWelcome = this.offReject = undefined; };
      this.offWelcome = ok; this.offReject = bad;
    });
    // Say hello twice a moment apart, in case the first crossed the GM's own setup.
    this.hello();
    const again = setTimeout(() => this.hello(), 1500);
    try { await welcomed; } finally { clearTimeout(again); }
  }
  private offWelcome?: () => void;
  private offReject?: (why: string) => void;

  private hello() { this.toGm(encode(Msg.Hello, this.watch ? { v: HELLO_V, watch: this.hero.name } : { v: HELLO_V, hero: this.hero })); }

  private onData(bytes: Uint8Array) {
    const m = decode(bytes);
    if (!m) return;
    switch (m.type) {
      case Msg.Welcome:
        this.table = cleanText(m.body.table, 32); this.gm = cleanText(m.body.gm, 16);
        if (typeof m.body.tag === 'string' && /^[0-9a-f]{32}$/.test(m.body.tag)) this.gmTag = m.body.tag;
        if (this.waitingForGm) { this.waitingForGm = false; this.emit('rejoined'); }
        this.rules = checkRules(m.body.rules);
        this.caption = cleanText(m.body.scene?.caption);
        this.offWelcome?.();
        this.emit('welcome'); this.emit('caption', this.caption);
        { const t = checkTable(m.body.scene?.table); if (t) { this.story = t; this.emit('table', t, true); } }
        if (m.body.scene?.room) this.onScene(m.body.scene.room);
        else if (this.room) { this.room = null; this.emit('endscene'); }
        break;
      case Msg.Scene: this.onScene(m.body); break;
      case Msg.Marks: if (this.room) { this.room.quest = checkMarks(m.body?.marks, this.room); this.emit('marks', this.room.quest); } break;
      case Msg.Moment: {
        const b = m.body, id = typeof b.id === 'string' ? b.id : '';
        if (b.k === 'levelup' && Number.isInteger(b.level)) this.emit('moment', { k: 'levelup', id, level: b.level });
        else if ((b.k === 'loot' || b.k === 'use') && typeof b.item === 'string') this.emit('moment', { k: b.k, id, item: b.item, where: String(b.where || ''), eat: !!b.eat });
        else if (b.k === 'gift' && typeof b.item === 'string' && typeof b.to === 'string') this.emit('moment', { k: 'gift', id, to: b.to, item: b.item });
        else if (b.k === 'locked') this.emit('moment', { k: 'locked', id });
        break;
      }
      case Msg.Table: { const t = checkTable(m.body); if (t) { this.story = t; this.emit('table', t, false); } break; }
      case Msg.EndScene: if (this.room) { this.room = null; this.emit('endscene', END_WHYS.includes(m.body?.why) ? m.body.why : 'stopped'); } break;
      case Msg.State: {
        const snap = this.room && checkSnapshot(m.body, this.room);
        if (snap) this.emit('state', snap);
        break;
      }
      case Msg.Event:
        if (this.room && Array.isArray(m.body.e)) for (const raw of m.body.e.slice(0, 100)) {
          const e = checkEvent(raw);
          if (e) this.emit('event', e as SimEvent);
        }
        break;
      case Msg.Reject: this.offReject?.(String(m.body.why)); break;
      case Msg.Party: {
        const p = checkParty(m.body);
        if (p) { this.party = p; this.emit('party', p); }
        break;
      }
      case Msg.Closing: this.stopped = true; this.mp.leave(); this.mp.close(); this.emit('gone'); break;
      case Msg.Caption: this.caption = cleanText(m.body.text); this.emit('caption', this.caption); break;
      case Msg.Travel: { const t = checkTravel(m.body); if (t) { this.travel = t; this.emit('travel', t); } break; }
      case Msg.Pause: { this.paused = !!m.body.on; this.emit('pause', this.paused, cleanName(m.body.by) || 'Someone'); break; }
      case Msg.Rename: { const g = cleanName(m.body.gm); if (g) { this.gm = g; this.emit('gm', g); } break; }
    }
  }

  private onScene(b: any) {
    try {
      const card = checkRoomCard(b.card);
      if (!Number.isInteger(b.seed)) return;
      this.room = buildRoom(card, b.seed);
      this.room.quest = checkMarks(b.marks, this.room);
      this.emit('scene', card, b.seed, this.room);
    } catch { /* ignore a bad card */ }
  }

  pick(choice: string) { this.toGm(encode(Msg.Pick, { choice })); }
  travel: TravelInfo | null = null;
  /** During the breather: done with gear, ready for the next room. */
  ready(on = true) { this.toGm(encode(Msg.Travel, { ready: on })); }
  /** During the breather: looking at gear or picking a reward (the GM's countdown waits). */
  busy(on: boolean) { this.toGm(encode(Msg.Travel, { busy: on })); }
  /** Ask to pause the game (or keep playing). */
  pause(on: boolean) { this.toGm(encode(Msg.Pause, { on: !!on })); }
  paused = false;
  /** Change my name at this table (my hero's name, or my name as a watcher). The GM tells everyone. */
  rename(name: string) {
    const n = cleanName(name); if (!n) return false;
    this.hero = { ...this.hero, name: n };
    this.toGm(encode(Msg.Rename, { name: n }));
    return true;
  }
  wearItem(bag: number) { this.toGm(encode(Msg.Wear, { bag })); }
  gift(from: { bag?: number; slot?: string; pocket?: number }, to: string) { this.toGm(encode(Msg.Gift, { ...from, to })); }
  usePocket(pocket: number) { this.toGm(encode(Msg.Use, { pocket })); }

  /** Sends our controls to the GM: on change (at most 20 a second), and every 250 ms as a keep-alive. */
  sendInput(inp: Input) {
    const r = (v: number) => Math.round(v * 100) / 100;
    const aim = inp.aim ? [Math.round(inp.aim[0] * 20) / 20, Math.round(inp.aim[1] * 20) / 20] as [number, number] : undefined;
    const key = `${r(inp.mx)},${r(inp.my)},${inp.a.join('.')},${inp.e.join('.')},${aim ? aim.join('.') : ''}`;
    const now = Date.now();
    const since = now - this.lastInputAt;
    if (key === this.lastInput ? since < 250 : since < 50) return;     // at most 20 a second
    this.lastInput = key; this.lastInputAt = now;
    this.toGm(encode(Msg.Input, { mx: r(inp.mx), my: r(inp.my), a: inp.a, e: inp.e, ...(aim ? { aim } : {}) }));
  }

  /** Lost the room or the connection: find the table again (same code, or same table id in the list). */
  private async lost() {
    if (this.stopped || this.rejoining) return;
    this.rejoining = true;
    this.emit('reconnecting');
    const until = Date.now() + 3 * 60_000;
    for (let attempt = 0; !this.stopped && Date.now() < until; attempt++) {
      await sleep(Math.min(1000 * 2 ** attempt, 5000));
      try {
        if (!this.mp.connected) {
          this.mp.close();
          this.mp = makeMeetpoint(this.url);
          this.wire(this.mp);
          await this.mp.connect();
        }
        // The code stays the table's (the relay's ledger keeps it while everyone is gone: it answers "away"
        // until the GM is back). An older table might have a new code, so look for its table id too.
        let target: { room?: string; code?: string; tid?: string } | null = this.code && !this.codeGone ? { code: this.code } : null;
        if (!target && this.tid) {
          const r = (await this.mp.list()).find(r => r.info?.tid === this.tid);
          if (r) target = { room: r.room, tid: this.tid };
        }
        this.codeGone = false;
        if (!target) continue;
        try { await this.enter(target); }
        catch (e) {
          // In the room, but no GM to welcome us: it's being kept for the GM. Stay, and wait for them.
          if (this.mp.you >= 0 && this.gmTag) { this.waitingForGm = true; this.rejoining = false; return; }
          if ((e as any)?.code === 'no-room') this.codeGone = true;     // (a relay without the ledger: look for the table id next)
          throw e;
        }
        this.reconnects++;
        this.rejoining = false;
        this.emit('rejoined');
        return;
      } catch { /* keep trying */ }
    }
    this.rejoining = false;
    if (!this.stopped) this.emit('gone');
  }

  leave() {
    this.stopped = true;
    this.toGm(encode(Msg.Bye));
    this.mp.leave();
    this.mp.close();
  }
}

// ---------------------------------------------------------------- Lobby

export class Lobby {
  mp = makeMeetpoint(this.url);
  constructor(private url?: string) {}
  async rooms() {
    if (!this.mp.connected) { this.mp.close(); this.mp = makeMeetpoint(this.url); await this.mp.connect(); }
    return this.mp.list();
  }
  close() { this.mp.close(); }
}

/** Validates a breather message from the network. */
export function checkTravel(b: any): TravelInfo | null {
  if (!b || !Array.isArray(b.route) || b.route.length > 40 || !Array.isArray(b.sum) || b.sum.length > 32) return null;
  const from = Number(b.from), to = Number(b.to), ms = Number(b.ms);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to >= b.route.length || !(ms >= 0 && ms <= 120000)) return null;
  return {
    route: b.route.map((r: any) => ({ kind: String(r?.kind || '').slice(0, 16), title: cleanText(String(r?.title || '')).slice(0, 60) })),
    from, to, ms, hold: !!b.hold,
    ready: Array.isArray(b.ready) ? b.ready.slice(0, 32).map((x: any) => String(x).slice(0, 32)) : [],
    busy: Array.isArray(b.busy) ? b.busy.slice(0, 32).map((x: any) => String(x).slice(0, 32)) : [],
    sum: b.sum.map((x: any) => ({ id: String(x?.id || '').slice(0, 32), gold: Math.max(0, Math.min(99999, Number(x?.gold) | 0)), bonks: Math.max(0, Number(x?.bonks) | 0), smashes: Math.max(0, Number(x?.smashes) | 0) })),
  };
}
