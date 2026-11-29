// Signs the Firefox build on addons.mozilla.org as an unlisted add-on (not shown in the store), so
// it can be installed for good from a .xpi file. Leaves .output/browse-resume-ai-<version>-firefox.xpi,
// which npm run release-assets attaches as browse-resume-ai-firefox.xpi.
//
// Needs the AMO API keys (https://addons.mozilla.org/developers/addon/api/key/) in WEB_EXT_API_KEY
// and WEB_EXT_API_SECRET; npm run sign:firefox reads them from a .env file, which git ignores.
// Mozilla refuses a version it has already signed, so bump the version before each run.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

for (const name of ['WEB_EXT_API_KEY', 'WEB_EXT_API_SECRET']) {
  if (!process.env[name]) {
    console.error(`${name} is not set. Put the AMO API keys in .env (see the README).`);
    process.exit(1);
  }
}

const sources = join(root, `.output/browse-resume-ai-${version}-sources.zip`);
if (!existsSync(sources)) {
  console.error(`${sources} is missing; run wxt zip -b firefox first.`);
  process.exit(1);
}

const artifacts = join(root, '.output/signed');
rmSync(artifacts, { recursive: true, force: true });
mkdirSync(artifacts, { recursive: true });

// The keys reach web-ext through the environment (WEB_EXT_API_KEY / WEB_EXT_API_SECRET), never
// on the command line, where other processes could read them.
execFileSync(
  join(root, 'node_modules/.bin/web-ext'),
  [
    'sign',
    '--source-dir', join(root, '.output/firefox-mv3'),
    '--artifacts-dir', artifacts,
    '--channel', 'unlisted',
    // The build is bundled, so Mozilla gets the readable sources too.
    '--upload-source-code', sources,
  ],
  { stdio: 'inherit' },
);

const xpi = readdirSync(artifacts).find((f) => f.endsWith('.xpi'));
if (!xpi) {
  console.error('web-ext finished without a signed .xpi.');
  process.exit(1);
}
const target = join(root, `.output/browse-resume-ai-${version}-firefox.xpi`);
copyFileSync(join(artifacts, xpi), target);
console.log(`signed add-on: ${target}`);
