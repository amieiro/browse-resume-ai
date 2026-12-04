// Keeps the store listing translations and the manifest strings in step (see scripts/lib/store-locales.mjs).
//   node scripts/store-locales.mjs                 writes public/_locales/<locale>/messages.json from
//                                                  store/listing and lists the out-of-date languages
//   node scripts/store-locales.mjs --stamp <loc…>  marks those translations as made from the current
//                                                  English text (run it after translating them)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LISTING_DIR, LISTING_LOCALES, ROOT, readListing, sourceHash, staleLocales } from './lib/store-locales.mjs';

const args = process.argv.slice(2);
if (args[0] === '--stamp') {
  const hash = sourceHash();
  for (const locale of args.slice(1)) {
    if (!LISTING_LOCALES.includes(locale)) throw new Error(`Unknown listing locale: ${locale}`);
    const { summary, description } = readListing(locale);
    writeFileSync(join(LISTING_DIR, `${locale}.json`), `${JSON.stringify({ source: hash, summary, description }, null, 2)}\n`);
  }
}

// The manifest strings: name and description. Other keys of an existing messages.json stay.
for (const locale of ['en', ...LISTING_LOCALES]) {
  if (!existsSync(join(LISTING_DIR, `${locale}.json`))) continue;
  const dir = join(ROOT, 'public/_locales', locale);
  const file = join(dir, 'messages.json');
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const next = { ...current, extName: { message: 'Browse Resume AI' }, extDescription: { message: readListing(locale).summary } };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
}

const stale = staleLocales();
console.log(stale.length ? `Out of date or missing: ${stale.join(' ')}` : 'Every listing translation is up to date.');
if (stale.length) process.exitCode = 1;
