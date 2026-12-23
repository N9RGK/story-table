// Game messages carried in Meetpoint binary frames: [type byte][UTF-8 JSON].
// Everything received is checked before use: a peer can send anything.

export const APP = 'story-table';
/** Relay protocol version. 'dev' keeps test rooms away from real players; bump on any message change. */
export const PROTO_VER: string = (globalThis as any).__STORY_TABLE_VER__ ?? 'dev';
export const HELLO_V = 13;
/** How many people can watch a table without playing (they don't count as heroes). */
export const MAX_WATCHERS = 6;

export const enum Msg {
  Hello = 1,      // kid -> GM    { v, hero }
  Welcome = 2,    // GM -> kid    { v, table, gm, scene }
  Reject = 3,     // GM -> kid    { why }
  Party = 4,      // GM -> all    { heroes: PartyMember[] }
  Caption = 5,    // GM -> all    { text }
  Heartbeat = 6,  // GM -> all    {}  keeps the room alive while the GM is just talking
  Bye = 7,        // kid -> GM    {}  leaving on purpose
  Scene = 8,      // GM -> all    { card, seed, snap }   a room starts (rebuilt from card + seed on each device)
  EndScene = 9,   // GM -> all    {}
  Input = 10,     // kid -> GM    { mx, my, wave }
  State = 11,     // GM -> all    Snapshot, 20 times a second during a scene
  Event = 12,     // GM -> all    { e: SimEvent[] }  everything fun that happened this tick
  Table = 13,     // GM -> all    TableState: the current story challenge and the latest dice roll
  Pick = 14,      // kid -> GM    { choice }  an upgrade picked after levelling up
  Wear = 15,      // kid -> GM    { bag }     put on an item from the bag
  Gift = 16,      // kid -> GM    { bag? | slot?, to }  give an item to a friend
  Moment = 17,    // GM -> all    { k: 'levelup' | 'loot' | 'gift' | 'use', ... }  big moments to celebrate on every screen
  Use = 18,       // kid -> GM    { pocket }  eat or hold up a pocket item
  Claim = 24,     // GM -> host   { key }     the GM is back: the player keeping the room hands it over (give)
  Closing = 25,   // GM -> all    {}          the GM closed the table (the room no longer closes when its host leaves)
  Rename = 19,    // kid -> GM    { name }    change my hero's (or my watcher) name
                  // GM -> all    { gm }      the Game Master changed their name
  Pause = 20,     // kid -> GM    { on }      ask to pause / keep playing
                  // GM -> all    { on, by }  the game paused (or started again), and who did it
  Marks = 23,     // GM -> all    { marks }  quest goals laid into the room playing now (all of them)
  Travel = 22,    // GM -> all    { route, from, to, ms, sum, hold, ready }  a breather between dungeon rooms: what everyone did, the map, gear time
                  // kid -> GM    { ready }   I'm done changing gear
}

export const CLASSES = ['warrior', 'ranger', 'healer', 'wizard', 'paladin', 'barbarian', 'thief'] as const;
/** Kinds (ancestry) are separate from class: any kind can be any class. */
export const KINDS = ['human', 'halfling', 'elf', 'orc', 'dragonkin', 'mermaid'] as const;
export type HeroKind = typeof KINDS[number];
export type HeroClass = typeof CLASSES[number];
export const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type HeroColor = typeof COLORS[number];

import type { HeroProgress } from '../game/progress';
import { checkProgress, newProgress } from '../game/progress';

/** What the GM allows at this table. */
export interface TableRules { classes: HeroClass[]; kinds: HeroKind[]; steal: boolean; unlocks: boolean; }
export const DEFAULT_RULES: TableRules = { classes: [...CLASSES], kinds: KINDS.filter(k => k !== 'mermaid'), steal: false, unlocks: true };
/** Heroes that must be earned (a hero on this device at level 5) when the table uses unlocks. */
export const ADVANCED_CLASSES: HeroClass[] = ['paladin', 'barbarian'];
export const ADVANCED_KINDS: HeroKind[] = ['dragonkin'];
export function checkRules(r: any): TableRules {
  if (!r || typeof r !== 'object') return { ...DEFAULT_RULES };
  const classes = Array.isArray(r.classes) ? CLASSES.filter(c => r.classes.includes(c)) : [...CLASSES];
  const kinds = Array.isArray(r.kinds) ? KINDS.filter(k => r.kinds.includes(k)) : [...DEFAULT_RULES.kinds];
  return { classes: classes.length ? classes : ['warrior'], kinds: kinds.length ? kinds : ['human'], steal: !!r.steal, unlocks: r.unlocks !== false };
}

export interface Hero { id: string; name: string; cls: HeroClass; color: HeroColor; kind?: HeroKind; prog?: HeroProgress; gold?: number; }
export interface PartyMember extends Hero { peer: number; online: boolean; gold: number; prog: HeroProgress; }

const enc = new TextEncoder(), dec = new TextDecoder();

export function encode(type: Msg, body: unknown = {}): Uint8Array {
  const json = enc.encode(JSON.stringify(body));
  const out = new Uint8Array(json.length + 1);
  out[0] = type; out.set(json, 1);
  return out;
}

export function decode(bytes: Uint8Array): { type: number; body: any } | null {
  if (bytes.length < 1 || bytes.length > 256 * 1024) return null;
  try {
    const body = bytes.length > 1 ? JSON.parse(dec.decode(bytes.subarray(1))) : {};
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
    return { type: bytes[0], body };
  } catch { return null; }
}

export function cleanName(s: unknown, max = 16): string {
  if (typeof s !== 'string') return '';
  // Letters, digits, spaces and a little punctuation; no control characters.
  return s.replace(/[^\p{L}\p{N} '\-!.?]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanText(s: unknown, max = 280): string {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

/** Returns a safe Hero, or null if the input isn't one. */
export function checkHero(h: any): Hero | null {
  if (!h || typeof h !== 'object') return null;
  const id = typeof h.id === 'string' && /^[a-z0-9]{6,24}$/.test(h.id) ? h.id : null;
  const name = cleanName(h.name);
  const cls = CLASSES.includes(h.cls) ? h.cls as HeroClass : null;
  const color = COLORS.includes(h.color) ? h.color as HeroColor : null;
  const kind: HeroKind = KINDS.includes(h.kind) ? h.kind : 'human';
  const gold = Number.isInteger(h.gold) && h.gold >= 0 && h.gold < 1e7 ? h.gold : 0;
  return id && name && cls && color ? { id, name, cls, color, kind, gold, prog: checkProgress(h.prog, cls) } : null;
}

export function checkParty(p: any): PartyMember[] | null {
  if (!p || !Array.isArray(p.heroes) || p.heroes.length > 32) return null;
  const out: PartyMember[] = [];
  for (const m of p.heroes) {
    const h = checkHero(m);
    if (!h || !Number.isInteger(m.peer) || m.peer < 0 || m.peer > 254) return null;
    const gold = Number.isInteger(m.gold) && m.gold >= 0 && m.gold < 1e9 ? m.gold : 0;
    out.push({ ...h, peer: m.peer, online: !!m.online, gold, prog: h.prog || newProgress(h.cls) });
  }
  return out;
}

export function newId(): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return Array.from(a, b => (b % 36).toString(36)).join('');
}

/** A secret for the relay's ledger (letters, digits, - and _). */
export function newKey(): string {
  const b = new Uint8Array(18); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** The GM's key, hashed: kids hold this to check a GM coming back, without knowing the key. */
export async function keyTag(key: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('story-table:' + key));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
