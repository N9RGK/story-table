import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('test/.out/shot', { recursive: true });
await esbuild.build({ entryPoints: ['tools/shot/harness.ts'], bundle: true, outfile: 'test/.out/shot/harness.js', format: 'esm', define: { 'globalThis.__STORY_TABLE_VER__': '"shot"', '__TICK_WORKER__': '""' } });
const css = readFileSync('web/index.html', 'utf8').match(/<style>[\s\S]*?<\/style>/)[0];
writeFileSync('test/.out/shot/harness.html', `<!doctype html><html><head><meta charset=utf-8>${css}<style>html,body{margin:0;height:100%}#app{height:100%;max-width:none!important;padding:0!important}.room-view{height:100vh}</style></head><body><div id=app></div><script type=module src="harness.js"></script></body></html>`);
