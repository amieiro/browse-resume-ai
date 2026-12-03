import { browser } from 'wxt/browser';
import { catalogDeps } from '@/lib/catalog-deps';
import { applyDisplayMode, openTabPanel } from '@/lib/display-mode';
import { forgetPanelPage, panelAfterLoad, panelPageOf, rememberPanelPage } from '@/lib/panel-pages';
import { addToHistory, updateHistoryQuestions } from '@/lib/history';
import { extractFromTab, selectionFromTab } from '@/lib/injection';
import { menuTitles } from '@/lib/menu-strings';
import { ensureFreshCatalog, refreshCatalog } from '@/lib/model-catalog';
import { priceDeps } from '@/lib/price-deps';
import { ensureFreshPrices, getPrices } from '@/lib/prices';
import { isApiSetupRequest, parsePortName, type BackgroundToUi, type SummaryStartedBroadcast, type UiToBackground } from '@/lib/messages';
import { setupInBackground } from '@/lib/api-setup';
import { keepPreviousDefault, loadSettings, type DisplayMode } from '@/lib/settings';
import { Summarizer } from '@/lib/summarizer';
import { getProvider } from '@/providers';

const MENU_SELECTION = 'summarize-selection';
const MENU_PAGE = 'summarize-page';

export default defineBackground(() => {
  const summarizer = new Summarizer({
    extract: (tabId) => extractFromTab(tabId),
    extractSelection: selectionFromTab,
    loadSettings,
    getProvider,
    // The cached prices only: a summary never waits for the download, which runs on its own below.
    prices: getPrices,
    // Summaries of private (incognito) windows are not kept in the history on disk.
    isPrivate: async (tabId) => (await browser.tabs.get(tabId)).incognito,
    history: { add: (entry) => addToHistory(entry), updateQuestions: updateHistoryQuestions },
  });

  // Kept in memory so a menu click can open the right view at once: the side panel only opens
  // inside the click gesture, before anything is awaited.
  let displayMode: DisplayMode = 'sidepanel';
  // Runs one at a time: install, startup and the first load can overlap, and two removeAll/create
  // rounds interleaved would try to create the same menu twice.
  let syncing = Promise.resolve();
  const syncSettings = () => {
    syncing = syncing.then(async () => {
      const settings = await loadSettings();
      displayMode = settings.displayMode;
      await applyDisplayMode(displayMode);
      const titles = menuTitles(settings.uiLanguage, browser.i18n.getUILanguage());
      await browser.contextMenus.removeAll();
      browser.contextMenus.create({ id: MENU_SELECTION, title: titles.selection, contexts: ['selection'] });
      browser.contextMenus.create({ id: MENU_PAGE, title: titles.page, contexts: ['page'] });
    }).catch(() => {});
    return syncing;
  };
  // The model lists are read again when the extension is installed or updated, and checked when
  // Chrome starts and whenever a view opens (once a day, or when Claude Code or Codex changed).
  browser.runtime.onInstalled.addListener((details) => {
    // Users from before 0.23.0 keep their provider (Chrome's model became the default then).
    const kept = details.reason === 'update' ? keepPreviousDefault(details.previousVersion).catch(() => {}) : Promise.resolve();
    void kept.then(() => syncSettings());
  // End-to-end test build only (see wxt.config.ts): open a page the test can drive.
  if (import.meta.env.BRA_E2E) void browser.tabs.create({ url: browser.runtime.getURL('/options.html') });
    void refreshCatalog(catalogDeps());
    void ensureFreshPrices(priceDeps(), true);
  });
  browser.runtime.onStartup.addListener(() => {
    void syncSettings();
    void ensureFreshCatalog(catalogDeps());
    void ensureFreshPrices(priceDeps());
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'settings' in changes) void syncSettings();
  });
  void syncSettings();

  /** Opens the side panel (Chrome) or the sidebar (Firefox); only inside a user gesture. */
  const openSidePanel = (tabId: number, url?: string) => {
    if (import.meta.env.FIREFOX) {
      (browser as unknown as { sidebarAction: { open(): Promise<void> } }).sidebarAction.open().catch(() => {});
    } else {
      openTabPanel(browser.sidePanel, tabId);
      // The page it belongs to: it closes when the tab goes to another one (lib/panel-pages.ts).
      void rememberPanelPage(tabId, url);
    }
  };
  /** Opens the summary view for a tab; must run inside the user gesture, before any await. */
  const openView = (tabId: number, url?: string) => {
    if (displayMode === 'popup') browser.action.openPopup().catch(() => {});
    else openSidePanel(tabId, url);
  };
  const announce = (tabId: number) => {
    const started: SummaryStartedBroadcast = { type: 'summary-started', tabId };
    browser.runtime.sendMessage(started).catch(() => {});
  };

  // Fires only in side panel mode (no popup set): a click on the icon or the keyboard shortcut.
  browser.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;
    openSidePanel(tab.id, tab.url);
    void summarizer.start(tab.id, { force: false });
    announce(tab.id);
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (tab?.id === undefined) return;
    openView(tab.id, info.pageUrl ?? tab.url);
    if (info.menuItemId === MENU_SELECTION) {
      void summarizer.startSelection(tab.id, {
        url: info.pageUrl ?? tab.url ?? '',
        title: tab.title ?? '',
        selectionText: info.selectionText ?? '',
        frameId: info.frameId,
      });
    } else {
      void summarizer.start(tab.id, { force: false });
    }
    announce(tab.id);
  });

  browser.runtime.onConnect.addListener((port) => {
    const tabId = parsePortName(port.name);
    if (tabId === null) return;
    const unsubscribe = summarizer.subscribe(tabId, (state) => {
      port.postMessage({ type: 'state', state } satisfies BackgroundToUi);
    });
    port.onMessage.addListener((msg: UiToBackground) => {
      if (msg?.type === 'start') void summarizer.start(tabId, { force: msg.force === true });
      else if (msg?.type === 'ask' && typeof msg.question === 'string') void summarizer.ask(tabId, msg.question);
    });
    // The request keeps running when the UI closes; only the subscription ends.
    port.onDisconnect.addListener(unsubscribe);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    summarizer.forget(tabId);
    void forgetPanelPage(tabId);
  });

  // Chrome: a tab's side panel belongs to its page; when the tab ends on another page, it closes.
  if (!import.meta.env.FIREFOX) {
    browser.tabs.onUpdated.addListener((tabId, info) => {
      if (info.status !== 'complete') return;
      void panelAfterLoad(tabId, {
        enabled: async () => displayMode === 'sidepanel' && (await loadSettings()).closePanelOnNavigate !== false,
        pageOf: panelPageOf,
        readUrl: async (id) => {
          const [result] = await browser.scripting.executeScript({ target: { tabId: id }, func: () => location.href }).catch(() => []);
          return typeof result?.result === 'string' ? result.result : null;
        },
        close: async (id) => {
          await browser.sidePanel.setOptions({ tabId: id, enabled: false }).catch(() => {});
          await forgetPanelPage(id);
        },
      });
    });
  }

  // An API key saved from the summary view: finished here, so a popup closed by the permission
  // prompt does not lose it; then the tab is summarized with it.
  // sendResponse and `return true`, which both browsers support (Chrome ignores a returned promise
  // in older versions).
  browser.runtime.onMessage.addListener((msg: unknown, sender, sendResponse: (answer: unknown) => void) => {
    if (!isApiSetupRequest(msg) || sender.id !== browser.runtime.id) return undefined;
    void setupInBackground(msg.id, msg.input)
      .catch(() => ({ ok: false as const, code: 'api_permission' as const }))
      .then((result) => {
        if (result.ok && msg.tabId !== undefined) void summarizer.start(msg.tabId, { force: true });
        sendResponse(result);
      });
    return true;
  });
});
