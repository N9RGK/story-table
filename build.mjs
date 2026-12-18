import path from 'node:path';
// Builds the browser game into dist/ with a content hash in the script's name (the site's CDN caches JS
// for hours, so every build needs a new file name). index.html is never cached and names the current file.
//   node build.mjs               build (protocol version 'dev')
//   VER=1 node build.mjs         build for release, relay protocol version 1
//   node build.mjs --zip         also make dist.zip with index.html at the top
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const VER = process.env.VER || 'dev';
fs.mkdirSync('dist', { recursive: true });
// Clear out old hashed files (ignore folders where deleting isn't allowed; new names never clash).
for (const f of fs.readdirSync('dist')) { try { fs.rmSync(`dist/${f}`, { recursive: true }); } catch {} }
const worker = fs.readFileSync('web/tick-worker.js');
const workerName = `tick-worker.${crypto.createHash('sha256').update(worker).digest('hex').slice(0, 10)}.js`;
fs.writeFileSync(`dist/${workerName}`, worker);
const out = await esbuild.build({
  entryPoints: ['src/main.ts'], bundle: true, format: 'esm', target: 'es2020', minify: VER !== 'dev',
  sourcemap: VER === 'dev' ? 'inline' : false, write: false,
  // TESTKIT=0 swaps the testkit (robots, telemetry) for a stub that does nothing, so it isn't shipped at all.
  plugins: process.env.TESTKIT === '0' ? [{ name: 'no-testkit', setup(b) {
    b.onResolve({ filter: /^\.\/testkit$/ }, () => ({ path: path.resolve('src/testkit/off.ts') }));
  } }] : [],
  define: { 'globalThis.__STORY_TABLE_VER__': JSON.stringify(VER), '__TICK_WORKER__': JSON.stringify(workerName) },
});
const js = out.outputFiles[0].contents;
const hash = crypto.createHash('sha256').update(js).digest('hex').slice(0, 10);
const name = `game.${hash}.js`;
fs.writeFileSync(`dist/${name}`, js);
fs.writeFileSync('dist/index.html', fs.readFileSync('web/index.html', 'utf8').replace('__MAIN__', name));
if (fs.existsSync('web/How to play.txt')) fs.copyFileSync('web/How to play.txt', 'dist/How to play.txt');
console.log(`dist/index.html + dist/${name} (${(js.length / 1024).toFixed(1)} KB, protocol ${VER})`);
if (process.argv.includes('--zip')) {
  fs.rmSync('story-table-web.zip', { force: true });
  execFileSync('zip', ['-qr', '../story-table-web.zip', '.'], { cwd: 'dist' });
  console.log('story-table-web.zip');
}
