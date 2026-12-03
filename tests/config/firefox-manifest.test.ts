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

describe('Chrome manifest', () => {
  const hook = (config.hooks as Record<string, (...args: any[]) => void>)['build:manifestGenerated']!;

  it('has no global side panel: each tab gets its own when the icon is clicked there', () => {
    const manifest: Record<string, unknown> = { side_panel: { default_path: 'sidepanel.html' } };
    hook({ config: { browser: 'chrome' } }, manifest);
    expect(manifest).not.toHaveProperty('side_panel');
  });

  it('leaves the Firefox sidebar alone', () => {
    const manifest: Record<string, unknown> = { sidebar_action: { default_panel: 'sidepanel.html' } };
    hook({ config: { browser: 'firefox' } }, manifest);
    expect(manifest).toHaveProperty('sidebar_action');
  });
});
