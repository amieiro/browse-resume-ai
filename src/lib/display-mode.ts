import { browser } from 'wxt/browser';
import type { DisplayMode } from './settings';

/** Popup mode sets the action popup; side panel mode clears it so action.onClicked fires. */
export async function applyDisplayMode(mode: DisplayMode): Promise<void> {
  await browser.action.setPopup({ popup: mode === 'popup' ? 'summary-popup.html' : '' });
}

interface SidePanelLike {
  setOptions(options: { tabId: number; path: string; enabled: boolean }): Promise<unknown>;
  open(options: { tabId: number }): Promise<unknown>;
}

/**
 * Chrome: opens a side panel that belongs to this tab only, so other tabs do not show it and it
 * comes back with its summary when the user returns to the tab. Both calls go out at once, inside
 * the click: Chrome opens a side panel only inside a user gesture.
 */
export function openTabPanel(sidePanel: SidePanelLike, tabId: number): void {
  sidePanel.setOptions({ tabId, path: `sidepanel.html?tabId=${tabId}`, enabled: true }).catch(() => {});
  sidePanel.open({ tabId }).catch(() => {});
}

/** The tab a Chrome side panel belongs to, from its address; undefined where it follows the active tab. */
export function panelTabId(search: string): number | undefined {
  const value = new URLSearchParams(search).get('tabId');
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}
