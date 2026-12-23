// Bundles the TypeScript tests for Node and runs them against a local relay.
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
fs.mkdirSync('test/.out', { recursive: true });
for (const t of ['combat', 'heroes', 'puzzle', 'progress', 'session', 'scene', 'challenge', 'dungeon', 'testkit', 'map', 'quest', 'relay', 'monsters']) {
  await esbuild.build({ entryPoints: [`test/${t}.test.ts`], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: `test/.out/${t}.test.mjs` });
  console.log(`--- ${t}`);
  execFileSync(process.execPath, [`test/.out/${t}.test.mjs`], { stdio: 'inherit' });
}
