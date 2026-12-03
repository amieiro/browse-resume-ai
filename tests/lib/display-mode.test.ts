import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyDisplayMode, openTabPanel, panelTabId } from '@/lib/display-mode';

// The fake browser does not implement action.setPopup; record the calls instead.
let setPopup: ReturnType<typeof vi.fn>;

describe('applyDisplayMode', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    setPopup = vi.fn(async () => {});
    (fakeBrowser.action as any).setPopup = setPopup;
  });

  it('sets the popup in popup mode', async () => {
    await applyDisplayMode('popup');
    expect(setPopup).toHaveBeenLastCalledWith({ popup: 'summary-popup.html' });
  });

  it('clears the popup in side panel mode', async () => {
    await applyDisplayMode('sidepanel');
    expect(setPopup).toHaveBeenLastCalledWith({ popup: '' });
  });
});

describe('openTabPanel', () => {
  it("enables the panel for that tab only, with the tab in its address, then opens it, without waiting", () => {
    const calls: string[] = [];
    const sidePanel = {
      setOptions: vi.fn((o: unknown) => {
        calls.push(`set ${JSON.stringify(o)}`);
        return new Promise(() => {});
      }),
      open: vi.fn((o: unknown) => {
        calls.push(`open ${JSON.stringify(o)}`);
        return Promise.resolve();
      }),
    };
    openTabPanel(sidePanel, 42);
    expect(calls).toEqual(['set {"tabId":42,"path":"sidepanel.html?tabId=42","enabled":true}', 'open {"tabId":42}']);
  });
});

describe('panelTabId', () => {
  it('reads the tab of a panel from its address', () => {
    expect(panelTabId('?tabId=42')).toBe(42);
  });
  it('is undefined for a panel that follows the active tab (Firefox)', () => {
    expect(panelTabId('')).toBeUndefined();
    expect(panelTabId('?tabId=abc')).toBeUndefined();
  });
});
