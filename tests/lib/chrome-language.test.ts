import { describe, expect, it } from 'vitest';
import { chromeLanguage } from '@/lib/chrome-language';

describe('chromeLanguage', () => {
  it.each([
    ['en-GB', 'en'],
    ['en-US', 'en'],
    ['es-MX', 'es'],
    ['es-ES', 'es'],
    ['fr-CA', 'fr'],
    ['de-CH', 'de'],
    ['ja', 'ja'],
  ])('maps %s to %s', (code, base) => {
    expect(chromeLanguage(code)).toBe(base);
  });
  it.each(['gl-ES', 'pt-BR', 'ca', 'eu', ''])('has nothing for %s', (code) => {
    expect(chromeLanguage(code)).toBeNull();
  });
});
