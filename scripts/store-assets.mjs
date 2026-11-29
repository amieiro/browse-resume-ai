// Builds what the Chrome Web Store asks for, in .output/store:
//   browse-resume-ai-chrome-store.zip  the Chrome build without the "key" field, which the store
//                                      refuses on a new item (it assigns its own ID)
//   screenshot-1.png … screenshot-5.png  1280×800, from the README gallery, padded (not cropped)
//   promo-small.png                    the 440×280 small promo tile
//   icon-128.png                       the store icon: 96×96 artwork in 16 px of transparent padding
// The listing texts and the permission justifications are in store/listing.md.
// Usage: npm run store-assets (it builds first).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, launchChrome } from './lib/shots.mjs';

const OUT = join(ROOT, '.output/store');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. The package, without "key".
const build = mkdtempSync(join(tmpdir(), 'bra-store-'));
cpSync(join(ROOT, '.output/chrome-mv3'), build, { recursive: true });
const manifestPath = join(build, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
delete manifest.key;
writeFileSync(manifestPath, JSON.stringify(manifest));
execFileSync('zip', ['-qr', join(OUT, 'browse-resume-ai-chrome-store.zip'), '.'], { cwd: build });
rmSync(build, { recursive: true, force: true });

// 2. Screenshots: scaled to 800 px high, then padded to 1280 px wide on a light grey.
const SHOTS = ['securityweek-en-US-short', 'feature-questions', 'feature-pdf', 'feature-youtube', 'feature-history'];
SHOTS.forEach((name, i) => {
  const file = join(OUT, `screenshot-${i + 1}.png`);
  cpSync(join(ROOT, 'media/gallery', `${name}.png`), file);
  execFileSync('sips', ['--resampleHeight', '800', file], { stdio: 'ignore' });
  const width = Number(/pixelWidth: (\d+)/.exec(execFileSync('sips', ['-g', 'pixelWidth', file], { encoding: 'utf8' }))[1]);
  if (width > 1280) execFileSync('sips', ['--resampleWidth', '1280', file], { stdio: 'ignore' });
  execFileSync('sips', ['-p', '800', '1280', '--padColor', 'F3F4F6', file], { stdio: 'ignore' });
});

// 3. The promo tile and the icon, drawn in a page (the icon is the toolbar icon's design).
const ICON = (size) => `
  <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
    <rect width="128" height="128" rx="20" fill="#2563eb"/>
    <rect x="26" y="32" width="76" height="12" fill="#fff"/>
    <rect x="26" y="58" width="76" height="12" fill="#fff"/>
    <rect x="26" y="84" width="76" height="12" fill="#fff"/>
  </svg>`;
const { browser, close } = await launchChrome({ viewport: null });
try {
  const page = await browser.newPage();
  const shoot = async (html, width, height, path, transparent = false) => {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
    await page.screenshot({ path, omitBackground: transparent, clip: { x: 0, y: 0, width, height } });
  };
  await shoot(`<div style="width:128px;height:128px;display:grid;place-items:center">${ICON(96)}</div>`, 128, 128, join(OUT, 'icon-128.png'), true);
  await shoot(
    `<div style="width:440px;height:280px;box-sizing:border-box;padding:36px;background:#2563eb;color:#fff;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;flex-direction:column;justify-content:center;gap:14px">
      <div style="display:flex;align-items:center;gap:16px">
        <div style="background:#fff;border-radius:14px;padding:6px;display:grid">${ICON(56).replace('#2563eb', '#2563eb')}</div>
        <div style="font-size:30px;font-weight:700;line-height:1.1">Browse Resume AI</div>
      </div>
      <div style="font-size:19px;line-height:1.35;opacity:.95">Summarize any page, PDF or video with your Claude or ChatGPT subscription.</div>
    </div>`,
    440,
    280,
    join(OUT, 'promo-small.png'),
  );
} finally {
  await close();
}
console.log(`store files in ${OUT}`);
