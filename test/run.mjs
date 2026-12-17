// Bundles the TypeScript test for Node and runs it.
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
fs.mkdirSync('test/.out', { recursive: true });
await esbuild.build({ entryPoints: ['test/session.test.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: 'test/.out/session.test.mjs' });
execFileSync(process.execPath, ['test/.out/session.test.mjs'], { stdio: 'inherit' });
