// Makes everything a release needs, in release/:
//   release/story-table-web.zip         the browser build (index.html at the top), to attach to the GitHub release
//   release/story-table/game.json       the site's catalog entry, with the zip's address, size and SHA-256 filled in
//   release/story-table/story-table.jpg the site's picture
//   release/notes.md                    release notes for GitHub
//
//   npm run release -- 0.2.0 "Dungeons, chasms and a mini-map."
//
// The GitHub workflow (.github/workflows/release.yml) runs this when you push a tag like v0.2.0, uploads the zip
// and game.json to the release, so the address in game.json is real. Then copy release/story-table/ into
// julicher-games/games/story-table/ (see MAINTAINING.md).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const version = (process.argv[2] || pkg.version).replace(/^v/, '');
const notes = process.argv[3] || '';
const tag = process.argv[4] || `v${version}`;           // the GitHub release's tag (the download address uses it)
const protocol = pkg.storyTable.protocol;
const repo = pkg.storyTable.repo;
if (!/^[\w.-]{1,32}$/.test(version)) throw new Error(`bad version "${version}"`);

execFileSync(process.execPath, ['build.mjs'], { stdio: 'inherit', env: { ...process.env, VER: protocol } });
fs.rmSync('release', { recursive: true, force: true });
fs.mkdirSync('release/story-table', { recursive: true });
execFileSync('zip', ['-qrX', '../release/story-table-web.zip', '.'], { cwd: 'dist' });
const zip = fs.readFileSync('release/story-table-web.zip');
const sha256 = crypto.createHash('sha256').update(zip).digest('hex');

const game = {
  id: 'story-table',
  name: 'Story Table',
  blurb: 'A silly party adventure for kids, run by a grown-up Game Master. The GM tells the story; the heroes explore '
    + 'dungeons, smash barrels, solve puzzles and bonk monsters together on their own screens. Everything is read out loud.',
  image: 'story-table.jpg',
  authors: ['Dan Julicher'],
  contact: `github:${repo.split('/')[0]}`,
  source: `https://github.com/${repo}`,
  license: pkg.license,
  play: { url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/story-table-web.zip`, size: zip.length, sha256 },
  network: { app: 'story-table', versions: [protocol] },
};
fs.writeFileSync('release/story-table/game.json', JSON.stringify(game, null, 2) + '\n');
fs.copyFileSync('site/story-table.jpg', 'release/story-table/story-table.jpg');
fs.writeFileSync('release/notes.md', `${notes || 'Story Table ' + version}\n\nRelay protocol version: ${protocol}\n\nSite entry: copy \`game.json\` and \`story-table.jpg\` into \`julicher-games/games/story-table/\`.\n`);
console.log(`\nrelease/story-table-web.zip  ${zip.length} bytes  sha256 ${sha256}`);
console.log(`release/story-table/game.json (play.url = ${game.play.url})`);
