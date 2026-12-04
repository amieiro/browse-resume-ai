// The store listing in every language: store/listing/<locale>.json holds the summary (the
// manifest description, at most 132 characters) and the long description pasted in the Chrome Web
// Store dashboard. en.json is the source; each translation records the hash of the English text it
// was made from, so a change in English shows which translations are out of date.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const LISTING_DIR = join(ROOT, 'store/listing');

// The Chrome Web Store languages (Chrome's extension locales without the English variants), plus
// Galician, which Firefox shows.
export const LISTING_LOCALES = [
  'am', 'ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'es', 'es_419', 'et', 'fa', 'fi', 'fil', 'fr', 'gu', 'he',
  'hi', 'hr', 'hu', 'id', 'it', 'ja', 'kn', 'ko', 'lt', 'lv', 'ml', 'mr', 'ms', 'nl', 'no', 'pl', 'pt_BR', 'pt_PT',
  'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'vi', 'zh_CN', 'zh_TW', 'gl',
];

/** @returns {{source?: string, summary: string, description: string}} */
export function readListing(locale) {
  return JSON.parse(readFileSync(join(LISTING_DIR, `${locale}.json`), 'utf8'));
}

/** The hash of the English summary and description, which every translation records. */
export function sourceHash() {
  const { summary, description } = readListing('en');
  return createHash('sha256').update(JSON.stringify({ summary, description })).digest('hex').slice(0, 16);
}

/** The languages whose translation is missing or was made from another English text. */
export function staleLocales() {
  const hash = sourceHash();
  return LISTING_LOCALES.filter((locale) => {
    if (!existsSync(join(LISTING_DIR, `${locale}.json`))) return true;
    return readListing(locale).source !== hash;
  });
}
