// Builds the three files attached to each GitHub release, in .output/release, with names that do
// not change between versions, so .../releases/latest/download/<name> always gets the latest:
//   browse-resume-ai-chrome.zip       the extension for Chrome (unzip, then Load unpacked)
//   browse-resume-ai-firefox.zip      the add-on for Firefox (Load Temporary Add-on takes the zip)
//   browse-resume-ai-firefox.xpi      the same add-on signed by Mozilla, installed for good; only
//                                     when npm run sign:firefox has signed this version. Then it
//                                     also writes updates.json, which installed copies read to update
//   browse-resume-ai-native-host.zip  the local component: native-host/, package.json, LICENSE
// Run with: npm run release-assets (it zips the builds first).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { updatesManifest } from './lib/firefox-updates.mjs';

const root = new URL('..', import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = join(root, '.output/release');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const browser of ['chrome', 'firefox']) {
  copyFileSync(join(root, `.output/browse-resume-ai-${version}-${browser}.zip`), join(out, `browse-resume-ai-${browser}.zip`));
}
const xpi = join(root, `.output/browse-resume-ai-${version}-firefox.xpi`);
if (existsSync(xpi)) {
  copyFileSync(xpi, join(out, 'browse-resume-ai-firefox.xpi'));
  // updates.json, committed after the release is published, tells installed copies to update.
  const { browser_specific_settings: settings } = JSON.parse(readFileSync(join(root, '.output/firefox-mv3/manifest.json'), 'utf8'));
  const sha256 = createHash('sha256').update(readFileSync(xpi)).digest('hex');
  writeFileSync(join(root, 'updates.json'), `${JSON.stringify(updatesManifest({ id: settings.gecko.id, version, sha256 }), null, 2)}\n`);
  console.log('updates.json written: commit and push it once the release is published');
} else console.warn(`no signed Firefox add-on for ${version}; run npm run sign:firefox to add one`);
// The host reads its version from ../package.json, so the zip keeps the repository layout.
execFileSync('zip', ['-qr', join(out, 'browse-resume-ai-native-host.zip'), 'package.json', 'LICENSE', 'native-host', '-x', 'native-host/test/*'], { cwd: root });
console.log(`release files for ${version} in ${out}`);
