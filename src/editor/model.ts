// The Map Maker's data: a dungeon is a list of hand-made rooms, kept in this device's library, uploadable to the
// site, and playable by a GM as a dungeon plan (the same plan the generator makes, so everything else just works).

import { checkMap, RoomMap } from '../game/mapdef';
import type { DungeonPlan, ChunkKind } from '../game/dungeon';
import { CHUNK_KINDS } from '../game/dungeon';
import { THEMES } from '../game/cards';
import type { Theme } from '../game/cards';

export interface MapRoom { id: string; title: string; kind: ChunkKind; night: boolean; map: RoomMap; }
export interface MapDungeon {
  v: 1; id: string; name: string; by: string; theme: Theme;
  rooms: MapRoom[];
  updated: number;
  uploaded?: { at: number; id?: string };    // when it was last sent to the site (and the site's id for it)
}

const KEY = 'st.maps';
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const txt = (v: unknown, max: number, d = '') => typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) || d : d;

/** Makes anything (a file, an old save, an upload) into a valid dungeon, or throws with a readable message. */
export function checkDungeon(d: any): MapDungeon {
  if (!d || typeof d !== 'object' || !Array.isArray(d.rooms)) throw new Error('That isn\'t a Story Table map file.');
  const rooms: MapRoom[] = d.rooms.slice(0, 20).map((r: any, i: number) => ({
    id: txt(r?.id, 24) || newId(), title: txt(r?.title, 40, `Room ${i + 1}`),
    kind: CHUNK_KINDS.includes(r?.kind) ? r.kind : 'hall', night: !!r?.night, map: checkMap(r?.map),
  }));
  if (!rooms.length) throw new Error('That dungeon has no rooms.');
  return { v: 1, id: txt(d.id, 24) || newId(), name: txt(d.name, 50, 'My dungeon'), by: txt(d.by, 30), theme: THEMES.includes(d.theme) ? d.theme : 'dungeon',
    rooms, updated: Number(d.updated) || Date.now(), ...(d.uploaded && typeof d.uploaded === 'object' ? { uploaded: { at: Number(d.uploaded.at) || 0, id: txt(d.uploaded.id, 64) || undefined } } : {}) };
}

// ------------------------------------------------------------------ the library on this device

export function loadLibrary(): MapDungeon[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    const out: MapDungeon[] = [];
    for (const d of Array.isArray(raw) ? raw : []) { try { out.push(checkDungeon(d)); } catch { /* skip a broken one */ } }
    return out.sort((a, b) => b.updated - a.updated);
  } catch { return []; }
}
export function saveToLibrary(d: MapDungeon): boolean {
  const all = loadLibrary().filter(x => x.id !== d.id);
  all.unshift({ ...d, updated: Date.now() });
  try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; }   // storage full
}
export function deleteFromLibrary(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify(loadLibrary().filter(x => x.id !== id))); } catch { /* ignore */ }
}

/** A dungeon as the GM plays it: one chunk per room, in order. */
export function toPlan(d: MapDungeon): DungeonPlan {
  return {
    title: d.name, theme: d.theme,
    chunks: d.rooms.map(r => ({ kind: r.kind, title: r.title, card: { type: 'room', title: r.title, theme: d.theme, night: r.night, size: [r.map.w, r.map.h],
      exits: [], creatures: [], objects: [], clutter: 'none', layout: 'halls', map: r.map } })),
  };
}

// ------------------------------------------------------------------ uploading to the site

/** Where uploads go: the site's maps service, under /v1/ like the relay (see MAINTAINING.md, "Map uploads"). */
export const UPLOAD_URL = '/v1/maps';

/** Dungeons other people uploaded to the site (newest first). */
export async function siteMaps(): Promise<{ id: string; name: string; by: string; rooms: number; at: number }[]> {
  const res = await fetch(UPLOAD_URL).catch(() => null);
  if (!res || !res.ok) throw new Error(res?.status === 404 ? 'This site doesn\'t share maps yet.' : 'Couldn\'t reach the site.');
  const list = await res.json();
  return Array.isArray(list) ? list.slice(0, 200).filter(x => x && typeof x.id === 'string').map(x => ({
    id: x.id.slice(0, 64), name: txt(x.name, 50, 'A dungeon'), by: txt(x.by, 30), rooms: Number(x.rooms) || 0, at: Number(x.at) || 0 })) : [];
}
/** Fetches one uploaded dungeon (checked, with a fresh id so it doesn't overwrite anything here). */
export async function fetchSiteMap(id: string): Promise<MapDungeon> {
  const res = await fetch(UPLOAD_URL + '/' + encodeURIComponent(id)).catch(() => null);
  if (!res || !res.ok) throw new Error('Couldn\'t download that dungeon.');
  const d = checkDungeon((await res.json())?.dungeon);
  return { ...d, id: newId(), uploaded: undefined, updated: Date.now() };
}

/** Sends a dungeon to the site. Resolves with the site's id for it, or throws a readable message. */
export async function uploadDungeon(d: MapDungeon): Promise<string> {
  const body = JSON.stringify({ kind: 'story-table-dungeon', v: 1, dungeon: d });
  if (body.length > 1_500_000) throw new Error('This dungeon is too big to upload (try fewer or smaller rooms).');
  let res: Response;
  try { res = await fetch(UPLOAD_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body }); }
  catch { throw new Error('Couldn\'t reach the site. Check the internet connection and try again.'); }
  if (res.status === 404) throw new Error('This site doesn\'t take map uploads yet. Your dungeon is still saved on this device.');
  if (res.status === 413) throw new Error('The site says this dungeon is too big.');
  if (!res.ok) throw new Error(`The site said no (${res.status}). Your dungeon is still saved on this device.`);
  let id = '';
  try { const j = await res.json(); id = typeof j?.id === 'string' ? j.id.slice(0, 64) : ''; } catch { /* fine */ }
  return id;
}
