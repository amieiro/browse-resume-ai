import { browser } from 'wxt/browser';

/**
 * Chrome's side panel belongs to the page it was opened on, in its tab: when the tab goes to
 * another page, the panel closes. Kept in storage.session, so it survives a service worker restart.
 */
const KEY = 'panelPages';

/** A page's address without its anchor: moving to an anchor stays on the same page. */
export function pageKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.href;
  } catch {
    return null;
  }
}

async function pages(): Promise<Record<string, string>> {
  return ((await browser.storage.session.get(KEY))[KEY] as Record<string, string> | undefined) ?? {};
}

export async function rememberPanelPage(tabId: number, url: string | undefined): Promise<void> {
  const page = url ? pageKey(url) : null;
  if (!page) return;
  await browser.storage.session.set({ [KEY]: { ...(await pages()), [tabId]: page } });
}

export async function panelPageOf(tabId: number): Promise<string | null> {
  return (await pages())[tabId] ?? null;
}

export async function forgetPanelPage(tabId: number): Promise<void> {
  const all = await pages();
  if (!(tabId in all)) return;
  delete all[tabId];
  await browser.storage.session.set({ [KEY]: all });
}

export interface PanelAfterLoadDeps {
  /** The setting, and the side panel mode. */
  enabled(): Promise<boolean>;
  /** The page the tab's panel was opened on, if it has one. */
  pageOf(tabId: number): Promise<string | null>;
  /**
   * The tab's address, read from the page; null when the extension can no longer read it (another
   * site: Chrome keeps the permission of the click only within the site).
   */
  readUrl(tabId: number): Promise<string | null>;
  close(tabId: number): Promise<void>;
}

/**
 * After a tab finished loading: closes its side panel when it is now on another page. Chrome says
 * "loading" for an anchor too, so the address itself is compared, without the anchor.
 */
export async function panelAfterLoad(tabId: number, deps: PanelAfterLoadDeps): Promise<void> {
  const page = await deps.pageOf(tabId);
  if (!page || !(await deps.enabled())) return;
  const url = await deps.readUrl(tabId).catch(() => null);
  if (url && pageKey(url) === page) return;
  await deps.close(tabId);
}
