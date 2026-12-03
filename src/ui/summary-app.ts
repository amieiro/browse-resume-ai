import { browser } from 'wxt/browser';
import type { ApiSetupRequest, SummaryStartedBroadcast } from '@/lib/messages';
import { catalogDeps } from '@/lib/catalog-deps';
import { CATALOG_KEY, ensureFreshCatalog } from '@/lib/model-catalog';
import { priceDeps } from '@/lib/price-deps';
import { ensureFreshPrices } from '@/lib/prices';
import { loadSettings, saveSettings, type ProviderId } from '@/lib/settings';
import { getApiAccess, usableApiProviders } from '@/lib/api-access';
import { requestApiAccess, type ApiSetupResult } from '@/lib/api-setup';
import { pingHost } from '@/providers/native';
import { chromeState } from '@/providers/chrome';
import { downloadChromeModel } from '@/lib/chrome-model';
import { isFirefoxBuild } from '@/lib/browser-kind';
import { siteHost, sitePattern } from '@/lib/site-access';
import { panelTabId } from '@/lib/display-mode';
import type { SummaryState } from '@/lib/summarizer';
import { bootPage } from './boot';
import { createPortClient } from './port-client';
import { mountSummaryView } from './summary-view';

interface Options {
  /** Popup: ask for a summary as soon as it opens. The side panel is started by the icon click. */
  startOnOpen: boolean;
  /** Side panel: follow the active tab of its window. */
  followActiveTab: boolean;
}

const INSTALL_GUIDE = 'https://github.com/amieiro/browse-resume-ai#install';

/**
 * The providers that work now (Chrome's model when downloaded, the API ones with a saved key, those
 * the local component found), and whether Chrome's model can be downloaded for the summary language.
 */
async function setupInfo(): Promise<{ ready: ProviderId[]; chrome?: 'downloadable' | 'downloading' }> {
  const settings = await loadSettings();
  const [access, pong, chrome] = await Promise.all([
    getApiAccess().catch(() => ({})),
    pingHost({ ollama: true }),
    isFirefoxBuild() ? Promise.resolve('unavailable' as const) : chromeState(settings.language).catch(() => 'unavailable' as const),
  ]);
  const ready: ProviderId[] = [];
  if (pong?.claudeFound === true) ready.push('claude');
  if (pong?.codexFound === true) ready.push('codex');
  if (pong?.ollamaFound === true && !(Array.isArray(pong.ollamaModels) && pong.ollamaModels.length === 0)) ready.push('ollama');
  if (chrome === 'available') ready.push('chrome');
  ready.push(...(await usableApiProviders(access, (pattern) => browser.permissions.contains({ origins: [pattern] }))));
  return { ready, ...(chrome === 'downloadable' || chrome === 'downloading' ? { chrome } : {}) };
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

export async function startSummaryApp(root: HTMLElement, options: Options): Promise<void> {
  // The page of the tab's last summary: after the tab goes to another page of the same site, the
  // view offers to allow the site (the extension cannot see the new address without access).
  let lastUrl: string | undefined;
  let allowCheck = 0;
  const onState = (state: SummaryState) => {
    if (state.status !== 'idle' && state.url) lastUrl = state.url;
    view.setState(state);
    const pattern = state.status === 'error' && state.code === 'needs_click' ? sitePattern(lastUrl) : null;
    const check = ++allowCheck;
    if (!pattern) return view.setAllowSite(null);
    // Already allowed: the tab is on another site, and only a click on the icon helps.
    void browser.permissions.contains({ origins: [pattern] }).then(
      (allowed) => check === allowCheck && view.setAllowSite(allowed ? null : siteHost(lastUrl!)),
      () => check === allowCheck && view.setAllowSite(null),
    );
  };
  const client = createPortClient((name) => browser.runtime.connect({ name }), onState);

  const view = mountSummaryView(root, await bootPage(), {
    onRegenerate: () => client.send({ type: 'start', force: true }),
    onSettingsChange: (patch) => void saveSettings(patch),
    onOpenOptions: () => void browser.runtime.openOptionsPage(),
    onAsk: (question) => client.send({ type: 'ask', question }),
    onOpenHistory: () => void browser.tabs.create({ url: browser.runtime.getURL('/summary-history.html') }),
    setupInfo,
    ...(isFirefoxBuild() ? {} : { onDownloadChrome: (language: string, onProgress: (f: number) => void) => downloadChromeModel(language, onProgress) }),
    onUseProvider: (id) => {
      void saveSettings({ provider: id }).then(() => client.send({ type: 'start', force: true }));
    },
    onSaveKey: (id, input) => {
      // First thing in the click: the browser shows its permission prompt only inside a gesture.
      const asked = requestApiAccess(id, input);
      if (!asked.origin) return Promise.resolve({ ok: false as const, code: 'api_base_url' });
      // The background saves the key and summarizes the tab, even if the prompt closes this popup.
      const tabId = client.tabId();
      const request: ApiSetupRequest = { type: 'api-setup', id, input, ...(typeof tabId === 'number' ? { tabId } : {}) };
      const saved = browser.runtime.sendMessage(request) as Promise<ApiSetupResult>;
      const refused: ApiSetupResult = { ok: false, code: 'api_permission' };
      return asked.granted.then((access) => (access.granted ? saved : refused));
    },
    onOpenGuide: () => void browser.tabs.create({ url: INSTALL_GUIDE }),
    onAllowSite: () => {
      const pattern = sitePattern(lastUrl);
      if (!pattern) return;
      // Asked at once, inside the click: browsers only show the prompt for a user gesture.
      void browser.permissions.request({ origins: [pattern] }).then((granted) => {
        if (granted) client.send({ type: 'start', force: true });
      }, () => {});
    },
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('settings' in changes || CATALOG_KEY in changes)) void loadSettings().then(view.setSettings);
  });

  // An icon click while the service worker slept: our port is dead, reopen it to see the new summary.
  browser.runtime.onMessage.addListener((msg: SummaryStartedBroadcast) => {
    if (msg?.type === 'summary-started' && msg.tabId === client.tabId()) client.ensureConnected();
  });

  void ensureFreshCatalog(catalogDeps());
  void ensureFreshPrices(priceDeps());

  // A Chrome side panel belongs to one tab (its address says which); elsewhere, the active tab.
  const ownTab = panelTabId(location.search);
  const tabId = ownTab ?? (await activeTabId());
  if (tabId === undefined) return;
  client.attach(tabId);
  if (options.startOnOpen) client.send({ type: 'start', force: false });

  if (options.followActiveTab && ownTab === undefined) {
    const { id: windowId } = await browser.windows.getCurrent();
    browser.tabs.onActivated.addListener((info) => {
      if (info.windowId !== windowId) return;
      lastUrl = undefined;
      client.attach(info.tabId);
    });
  }
}
