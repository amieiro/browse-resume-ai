import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module without types
import { RELEASE_XPI, UPDATES_URL, updatesManifest } from '../../scripts/lib/firefox-updates.mjs';

describe('updatesManifest', () => {
  it('points Firefox at the signed file of the version, with its hash', () => {
    expect(updatesManifest({ id: 'a@b', version: '1.2.3', sha256: 'ab'.repeat(32) })).toEqual({
      addons: {
        'a@b': {
          updates: [
            {
              version: '1.2.3',
              update_link: 'https://github.com/amieiro/browse-resume-ai/releases/download/v1.2.3/browse-resume-ai-firefox.xpi',
              update_hash: `sha256:${'ab'.repeat(32)}`,
            },
          ],
        },
      },
    });
  });

  it('refuses a hash that is not a SHA-256', () => {
    expect(() => updatesManifest({ id: 'a@b', version: '1.2.3', sha256: 'xyz' })).toThrow();
  });

  it('serves the list from the main branch, over HTTPS without redirects', () => {
    expect(UPDATES_URL).toBe('https://raw.githubusercontent.com/amieiro/browse-resume-ai/main/updates.json');
    expect(RELEASE_XPI).toBe('browse-resume-ai-firefox.xpi');
  });
});
