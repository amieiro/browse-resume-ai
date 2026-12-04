// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module
import { LISTING_LOCALES, ROOT, readListing, sourceHash, staleLocales } from '../../scripts/lib/store-locales.mjs';

const messages = (locale: string) => JSON.parse(readFileSync(join(ROOT, 'public/_locales', locale, 'messages.json'), 'utf8'));

describe('store listing translations', () => {
  it('covers every language the Chrome Web Store offers, and Galician', () => {
    expect(LISTING_LOCALES).toHaveLength(52);
    expect(LISTING_LOCALES).toEqual(expect.arrayContaining(['es', 'es_419', 'pt_BR', 'pt_PT', 'zh_CN', 'zh_TW', 'fil', 'gl']));
    expect(LISTING_LOCALES).not.toContain('en');
  });

  it('has a summary of at most 132 characters in English', () => {
    expect(readListing('en').summary.length).toBeLessThanOrEqual(132);
  });

  it('keeps every translation in step with the English text', () => {
    expect(staleLocales()).toEqual([]);
  });

  it.each(LISTING_LOCALES as string[])('%s: summary fits, and the manifest strings come from the listing', (locale) => {
    const listing = readListing(locale);
    expect(listing.source).toBe(sourceHash());
    expect(listing.summary.length).toBeGreaterThan(0);
    expect(listing.summary.length).toBeLessThanOrEqual(132);
    expect(listing.description.length).toBeGreaterThan(200);
    expect(listing.description.length).toBeLessThanOrEqual(16000);
    expect(existsSync(join(ROOT, 'public/_locales', locale, 'messages.json'))).toBe(true);
    expect(messages(locale).extDescription.message).toBe(listing.summary);
    expect(messages(locale).extName.message).toBe('Browse Resume AI');
  });

  it('en: the manifest description is the English summary', () => {
    expect(messages('en').extDescription.message).toBe(readListing('en').summary);
  });
});
