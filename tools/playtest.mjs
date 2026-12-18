// One command for a playtest on your home Wi-Fi:  npm run playtest
// Builds the game, starts the relay (from a julicher-games checkout next to this folder) and the site preview
// server open to your network, and prints the address for the kids' tablets.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jg = path.resolve(here, '..', 'julicher-games');
if (!fs.existsSync(path.join(jg, 'relay', 'server.mjs'))) {
  console.log(`I need your brother's games repo next to this folder, for the relay and the preview server:\n\n  cd "${path.dirname(here)}"\n  git clone https://github.com/n9wxu/julicher-games\n\nthen run "npm run playtest" again.`);
  process.exit(1);
}
if (!fs.existsSync(path.join(jg, 'relay', 'node_modules'))) execFileSync('npm', ['install', '--silent'], { cwd: path.join(jg, 'relay'), stdio: 'inherit' });
execFileSync(process.execPath, ['build.mjs'], { cwd: here, stdio: 'inherit' });

const kids = [];
const run = (args, opts) => { const p = spawn(process.execPath, args, { stdio: 'inherit', ...opts }); kids.push(p); return p; };
run(['server.mjs'], { cwd: path.join(jg, 'relay') });
// Map uploads: a small server in front of the relay that keeps uploaded dungeons in ./uploaded-maps
run([path.join(here, 'server', 'maps-server.mjs')], { cwd: here, env: { ...process.env, PORT: '3401', RELAY: '127.0.0.1:3400' } });
run([path.join(jg, 'tools', 'preview.mjs'), path.join(here, 'dist'), 'story-table'], { env: { ...process.env, HOST: '0.0.0.0', RELAY: '127.0.0.1:3401' } });

const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
setTimeout(() => {
  console.log('\n=== Story Table playtest ===');
  console.log('On this computer:      http://localhost:8080/play/story-table/');
  for (const ip of ips) console.log(`On tablets and phones: http://${ip}:8080/play/story-table/   (same Wi-Fi)`);
  console.log('Press Ctrl+C to stop.\n');
}, 800);
const stop = () => { for (const k of kids) k.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
