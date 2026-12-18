// Automated soak test: one bot GM and several bot kids play real games in real browsers, and every few
// seconds this checks they all agree (same room, same map), state keeps flowing, and nothing errors.
//
//   npm run soak                                  local relay + preview, 4 kids, 10 minutes
//   npm run soak -- --kids 6 --minutes 30 --chaos  kids randomly reload or drop off the network and come back
//   npm run soak -- --url https://games.julicher.net/play/story-table/   against the live site
//   npm run soak -- --crazy                       the robot GM also does random things every few seconds
//   npm run soak -- --config "seed=42&act.lock=0"  any robot GM setting (see src/testkit/config.ts or TESTING.md)
//   npm run soak -- --headed                      watch the browsers
//   npm run soak -- --gm-elsewhere --code ABCDEF  only bot kids, joining a table a person (or a device) runs
//
// Needs Google Chrome installed (or --chrome /path/to/chrome). Writes soak-out/report.md and screenshots.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, d) => { const i = process.argv.indexOf('--' + name); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const KIDS = Number(arg('kids', 4)), MINUTES = Number(arg('minutes', 10)), CHAOS = !!arg('chaos', false), HEADED = !!arg('headed', false);
const GM_ELSEWHERE = !!arg('gm-elsewhere', false), CODE = arg('code', ''), CRAZY = !!arg('crazy', false), EXTRA = arg('config', '');
let URL_ = arg('url', '');
const OUT = path.join(here, 'soak-out');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT);

// ---- servers (only when testing locally)
const procs = [];
if (!URL_) {
  const jg = path.resolve(here, '..', 'julicher-games');
  if (!fs.existsSync(path.join(jg, 'relay', 'server.mjs'))) { console.log('Put julicher-games next to this folder (see MAINTAINING.md), or pass --url.'); process.exit(1); }
  if (!fs.existsSync(path.join(jg, 'relay', 'node_modules'))) execFileSync('npm', ['install', '--silent'], { cwd: path.join(jg, 'relay'), stdio: 'inherit' });
  execFileSync(process.execPath, ['build.mjs'], { cwd: here, stdio: 'inherit', env: { ...process.env, VER: 'soak' } });
  procs.push(spawn(process.execPath, ['server.mjs'], { cwd: path.join(jg, 'relay'), stdio: 'ignore' }));
  procs.push(spawn(process.execPath, [path.join(jg, 'tools', 'preview.mjs'), path.join(here, 'dist'), 'story-table'], { stdio: 'ignore' }));
  URL_ = 'http://127.0.0.1:8080/play/story-table/';
  await new Promise(r => setTimeout(r, 1500));
}
const stopAll = async (code) => { try { await browser?.close(); } catch {} for (const p of procs) p.kill(); process.exit(code); };
process.on('SIGINT', () => stopAll(130));

// ---- browsers
const chromePath = arg('chrome', '') || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(p => fs.existsSync(p));
const browser = await chromium.launch({ headless: !HEADED, executablePath: chromePath || undefined, channel: chromePath ? undefined : 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const players = [];
const open = async (name, query) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // Keep hold of the page's WebSockets, so chaos can cut them like a Wi-Fi drop.
  await ctx.addInitScript(() => { const W = window.WebSocket; window.__sockets = []; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__sockets.push(this); } }; });
  const page = await ctx.newPage();
  const p = { name, ctx, page, pageErrors: [], reloads: 0, offline: 0, url: URL_ + (URL_.includes('?') ? '&' : '?') + query };
  page.on('pageerror', e => p.pageErrors.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.pageErrors.push(m.text()); });
  await page.goto(p.url);
  players.push(p);
  return p;
};
const stats = async (p) => { try { return await p.page.evaluate(() => JSON.parse(JSON.stringify(window.__story || null))); } catch { return null; } };

let code = CODE;
if (!GM_ELSEWHERE) {
  const gm = await open('GM', `bot=gm&kids=${KIDS}&length=short${CRAZY ? '&mode=crazy' : ''}${EXTRA ? '&' + EXTRA : ''}`);
  for (let i = 0; i < 60 && !code; i++) { await new Promise(r => setTimeout(r, 500)); code = (await stats(gm))?.code || ''; }
  if (!code) { console.log('The GM bot never opened a table. Is the relay reachable?'); await stopAll(1); }
  console.log(`GM opened table ${code}`);
}
if (!code) { console.log('--gm-elsewhere needs --code ABCDEF'); await stopAll(1); }
for (let k = 0; k < KIDS; k++) await open(`Kid ${k + 1}`, `bot=kid&code=${code}&name=Bot${k + 1}`);
console.log(`${KIDS} bot kids joining. Running for ${MINUTES} minutes${CHAOS ? ' with chaos (reloads and network drops)' : ''}...\n`);

// ---- watch
const problems = [], timeline = [];
const problem = (msg) => { problems.push(`[${clock()}] ${msg}`); console.log('  PROBLEM ' + msg); };
const t0 = Date.now(), clock = () => { const s = Math.round((Date.now() - t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const seenErrors = new Map();
const worst = { snapGap: 0, minRate: 99 };
let sceneChangedAt = Date.now(), lastGmScene = '';
let nextChaos = Date.now() + 60000;
while (Date.now() - t0 < MINUTES * 60000) {
  await new Promise(r => setTimeout(r, 5000));
  const all = await Promise.all(players.map(async p => ({ p, s: await stats(p) })));
  const gm = all.find(x => x.p.name === 'GM')?.s;
  if (gm && gm.scene !== lastGmScene) { lastGmScene = gm.scene; sceneChangedAt = Date.now(); }
  const settled = Date.now() - sceneChangedAt > 8000;
  const line = [];
  for (const { p, s } of all) {
    if (!s) { line.push(`${p.name}: (no page)`); continue; }
    const now = await p.page.evaluate(() => performance.now()).catch(() => 0);
    const gap = s.lastSnapAt ? Math.round(now - s.lastSnapAt) : -1;
    line.push(`${p.name}: ${s.scene || '-'} ${s.snapRate}/s ${s.fps}fps`);
    for (const e of [...s.errors, ...p.pageErrors]) if (!seenErrors.has(p.name + e)) { seenErrors.set(p.name + e, 1); problem(`${p.name} error: ${e.slice(0, 200)}`); }
    if (p.name === 'GM' || !gm || !settled || p.offline > Date.now()) continue;
    if (s.scene && gap > worst.snapGap) worst.snapGap = gap;
    if (s.scene && s.snapRate < worst.minRate) worst.minRate = s.snapRate;
    if (gm.scene && s.scene !== gm.scene) problem(`${p.name} is in "${s.scene || 'no room'}" but the GM is in "${gm.scene}"`);
    else if (gm.scene && s.mapHash !== gm.mapHash) problem(`${p.name} built a different map from the GM (${s.mapHash} vs ${gm.mapHash})`);
    if (s.scene && gap > 3000) problem(`${p.name} hasn't had game state for ${(gap / 1000).toFixed(1)} s`);
    else if (s.scene && s.snapRate < 10) problem(`${p.name} only got ${s.snapRate} updates in the last second`);
  }
  if (gm) line.unshift(`[${clock()}] ${gm.note} · heroes ${gm.heroes} · dungeons ${gm.dungeons} · parts ${gm.chunks} · exits ${gm.exits}`);
  timeline.push(line.join(' | '));
  console.log(line.join('\n    '));

  if (CHAOS && Date.now() > nextChaos) {
    nextChaos = Date.now() + 45000 + Math.random() * 45000;
    const kids = players.filter(p => p.name !== 'GM');
    const victim = kids[Math.floor(Math.random() * kids.length)];
    if (Math.random() < 0.5) {
      console.log(`  CHAOS ${victim.name} reloads the page`); victim.reloads++;
      await victim.page.reload().catch(() => {});
      sceneChangedAt = Date.now();            // give them a moment to rejoin before checking
    } else {
      console.log(`  CHAOS ${victim.name} loses the network for 10 s`); victim.offline = Date.now() + 25000; victim.drops = (victim.drops || 0) + 1;
      await victim.ctx.setOffline(true);
      await victim.page.evaluate(() => { for (const s of window.__sockets || []) try { s.close(); } catch {} }).catch(() => {});
      setTimeout(() => victim.ctx.setOffline(false).catch(() => {}), 10000);
    }
  }
}

// ---- report
for (const p of players) await p.page.screenshot({ path: path.join(OUT, `${p.name.replace(/\s/g, '-').toLowerCase()}.png`) }).catch(() => {});
const final = await Promise.all(players.map(async p => ({ name: p.name, s: await stats(p), reloads: p.reloads, drops: p.drops || 0 })));
const gmFinal = final.find(f => f.name === 'GM')?.s;
const report = [
  `# Story Table soak test`, '',
  `- When: ${new Date().toISOString()}`, `- Where: ${URL_}`, `- Players: ${GM_ELSEWHERE ? 'a real GM' : CRAZY ? 'CRAZY bot GM' : 'bot GM'}${EXTRA ? ' (' + EXTRA + ')' : ''} + ${KIDS} bot kids, ${MINUTES} min${CHAOS ? ', with chaos' : ''}`,
  gmFinal ? `- GM ran ${gmFinal.dungeons} dungeon(s), ${gmFinal.chunks} part(s), ${gmFinal.exits} break(s) reached, ${gmFinal.scenes} scenes` : '',
  `- Worst gap between updates on a kid: ${(worst.snapGap / 1000).toFixed(2)} s; lowest update rate: ${worst.minRate === 99 ? '-' : worst.minRate + '/s'}`,
  '', `## Result: ${problems.length ? `${problems.length} problem(s)` : 'PASS, no problems'}`, '', ...problems.map(p => `- ${p}`), '',
  '## Players at the end', '', '| Player | Scene | Updates/s | FPS | Reconnects | Network drops | Reloads | Errors |', '|---|---|---|---|---|---|---|---|',
  ...final.map(f => `| ${f.name} | ${f.s?.scene || '-'} | ${f.s?.snapRate ?? '-'} | ${f.s?.fps ?? '-'} | ${f.s?.reconnects ?? '-'} | ${f.drops} | ${f.reloads} | ${f.s?.errors?.length ?? '-'} |`),
  '', '## Timeline (every 5 s)', '', '```', ...timeline, '```', '',
].join('\n');
fs.writeFileSync(path.join(OUT, 'report.md'), report);
console.log(`\n${problems.length ? 'PROBLEMS: ' + problems.length : 'PASS'}  -> soak-out/report.md (and screenshots)`);
await stopAll(problems.length ? 1 : 0);
