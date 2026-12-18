#!/usr/bin/env node
// Map uploads for Story Table: a small server that stores dungeons made in the Map Maker.
//
//   POST /v1/maps          { kind: 'story-table-dungeon', v: 1, dungeon }   ->  201 { id }
//   GET  /v1/maps          the newest uploads: [{ id, name, by, rooms, at }]
//   GET  /v1/maps/<id>     one upload: { id, at, dungeon }
//
// Everything else under /v1/ (the Meetpoint relay, WebSockets included) is passed through to RELAY, so this can
// sit in front of the relay without changing it:  site /v1/  ->  this (PORT 3401)  ->  relay (3400).
// Or copy handleMaps() into the relay itself. No dependencies.
//
// Settings (environment):  PORT (3401)  HOST (127.0.0.1)  RELAY (127.0.0.1:3400)  DIR (./uploaded-maps)
//                          MAX_BYTES (1500000)  PER_HOUR (20 uploads per address per hour)
// The game checks every map again before using it, so this only does cheap sanity checks.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 3401), HOST = process.env.HOST || '127.0.0.1';
const [RELAY_HOST, RELAY_PORT] = (process.env.RELAY || '127.0.0.1:3400').split(':');
const DIR = path.resolve(process.env.DIR || 'uploaded-maps');
const MAX_BYTES = Number(process.env.MAX_BYTES || 1_500_000);
const PER_HOUR = Number(process.env.PER_HOUR || 20);
fs.mkdirSync(DIR, { recursive: true });

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
};
const recent = new Map();   // address -> upload times in the last hour
const txt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) : '');

/** Cheap checks: right shape, sane sizes. Returns an error message or ''. */
function sanity(body) {
  if (!body || body.kind !== 'story-table-dungeon' || body.v !== 1) return 'not a Story Table dungeon';
  const d = body.dungeon;
  if (!d || typeof d !== 'object' || !Array.isArray(d.rooms) || d.rooms.length < 1 || d.rooms.length > 20) return 'a dungeon has 1 to 20 rooms';
  for (const r of d.rooms) {
    const m = r && r.map;
    if (!m || !Number.isInteger(m.w) || !Number.isInteger(m.h) || m.w < 8 || m.w > 64 || m.h < 8 || m.h > 48) return 'a room is the wrong size';
    if (typeof m.tiles !== 'string' || m.tiles.length !== m.w * m.h) return 'a room\'s tiles are broken';
    for (const k of ['props', 'monsters', 'things', 'links']) if (m[k] !== undefined && (!Array.isArray(m[k]) || m[k].length > 400)) return `a room has too many ${k}`;
  }
  return '';
}

/** Handles /v1/maps requests. Returns true if it handled the request. */
export function handleMaps(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/v1/maps' && !url.pathname.startsWith('/v1/maps/')) return false;
  const addr = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();

  if (req.method === 'POST' && url.pathname === '/v1/maps') {
    const now = Date.now(), times = (recent.get(addr) || []).filter(t => now - t < 3600_000);
    if (times.length >= PER_HOUR) { json(res, 429, { error: 'too many uploads, try again later' }); return true; }
    let size = 0; const parts = [];
    req.on('data', c => { size += c.length; if (size > MAX_BYTES) { json(res, 413, { error: 'too big' }); req.destroy(); } else parts.push(c); });
    req.on('end', () => {
      if (size > MAX_BYTES) return;
      let body; try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return json(res, 400, { error: 'not JSON' }); }
      const bad = sanity(body); if (bad) return json(res, 400, { error: bad });
      const id = Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
      const d = body.dungeon;
      const rec = { id, at: Date.now(), name: txt(d.name, 50) || 'A dungeon', by: txt(d.by, 30), rooms: d.rooms.length, dungeon: d };
      fs.writeFile(path.join(DIR, id + '.json'), JSON.stringify(rec), err => {
        if (err) return json(res, 500, { error: 'could not save' });
        times.push(now); recent.set(addr, times);
        console.log(`saved map ${id} "${rec.name}" (${rec.rooms} rooms, ${size} bytes)`);
        json(res, 201, { id });
      });
    });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/v1/maps') {
    fs.readdir(DIR, (err, files) => {
      if (err) return json(res, 500, { error: 'could not list' });
      const list = files.filter(f => f.endsWith('.json')).sort().reverse().slice(0, 200).map(f => {
        try { const r = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); return { id: r.id, name: r.name, by: r.by, rooms: r.rooms, at: r.at }; } catch { return null; }
      }).filter(Boolean);
      json(res, 200, list);
    });
    return true;
  }
  const m = /^\/v1\/maps\/([a-z0-9-]{6,40})$/.exec(url.pathname);
  if (req.method === 'GET' && m) {
    fs.readFile(path.join(DIR, m[1] + '.json'), 'utf8', (err, s) => {
      if (err) return json(res, 404, { error: 'no such map' });
      try { const r = JSON.parse(s); json(res, 200, { id: r.id, at: r.at, dungeon: r.dungeon }); } catch { json(res, 500, { error: 'broken file' }); }
    });
    return true;
  }
  json(res, 405, { error: 'not allowed' });
  return true;
}

// ---- run on its own, in front of the relay
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const server = http.createServer((req, res) => {
    if (handleMaps(req, res)) return;
    const up = http.request({ host: RELAY_HOST, port: RELAY_PORT, method: req.method, path: req.url, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end('relay not running\n'); });
    req.pipe(up);
  });
  server.on('upgrade', (req, sock, head) => {
    const up = net.connect(Number(RELAY_PORT), RELAY_HOST, () => {
      let t = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (const [k, v] of Object.entries(req.headers)) t += `${k}: ${v}\r\n`;
      up.write(t + '\r\n'); if (head?.length) up.write(head);
      sock.pipe(up).pipe(sock);
    });
    const done = () => { sock.destroy(); up.destroy(); };
    up.on('error', done); sock.on('error', done); up.on('close', done); sock.on('close', done);
  });
  server.listen(PORT, HOST, () => console.log(`maps: http://${HOST}:${PORT}/v1/maps (uploads saved in ${DIR}; relay ${RELAY_HOST}:${RELAY_PORT})`));
}
