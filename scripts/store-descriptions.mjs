// Writes .output/store/descriptions.html: every store listing language with a button that copies
// its description, to paste in the Chrome Web Store dashboard (which extensions cannot script).
// Usage: node scripts/store-descriptions.mjs (also run by npm run store-assets).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LISTING_LOCALES, ROOT, readListing } from './lib/store-locales.mjs';

const OUT = join(ROOT, '.output/store');
const names = new Intl.DisplayNames(['es'], { type: 'language' });
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rows = ['en', ...LISTING_LOCALES].map((locale) => {
  const { description } = readListing(locale);
  return `<section><h2>${escape(names.of(locale.replace('_', '-')))} <code>${locale}</code></h2>
<button type="button">Copy description</button><textarea readonly rows="4">${escape(description)}</textarea></section>`;
});
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Store descriptions</title>
<style>body{font:15px system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px}section{margin:0 0 18px;padding:12px;border:1px solid #ccc;border-radius:8px}
section.done{opacity:.45}h2{font-size:16px;margin:0 0 8px}textarea{width:100%;box-sizing:border-box;margin-top:8px}button{padding:6px 12px}</style>
<h1>Chrome Web Store descriptions</h1><p>Select a language in the dashboard's store listing, then copy its description here. Copied ones fade.</p>
${rows.join('\n')}
<script>document.querySelectorAll('button').forEach((b)=>b.addEventListener('click',async()=>{const s=b.closest('section');await navigator.clipboard.writeText(s.querySelector('textarea').value);s.classList.add('done');b.textContent='Copied';}));</script></html>
`;
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'descriptions.html'), html);
console.log(`descriptions in ${join(OUT, 'descriptions.html')}`);
