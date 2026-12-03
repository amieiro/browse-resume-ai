// @vitest-environment node
import { describe, expect, it } from 'vitest';
import config, { FIREFOX_ID } from '../../wxt.config';

describe('Firefox manifest', () => {
  it('has no update_url: addons.mozilla.org updates the listed add-on', () => {
    const manifest = (config.manifest as (env: { browser: string }) => Record<string, any>)({ browser: 'firefox' });
    const gecko = manifest.browser_specific_settings.gecko;
    expect(gecko.id).toBe(FIREFOX_ID);
    expect(gecko).not.toHaveProperty('update_url');
  });
});
