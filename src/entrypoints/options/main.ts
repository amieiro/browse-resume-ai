import { browser } from 'wxt/browser';
import { t } from '@/lib/i18n';
import { catalogDeps } from '@/lib/catalog-deps';
import { ensureFreshCatalog, getCatalog, refreshCatalog } from '@/lib/model-catalog';
import { baseModels, loadStoredSettings, saveSettings } from '@/lib/settings';
import { getApiAccess } from '@/lib/api-access';
import { completeApiSetup, removeApiKey, requestApiAccess } from '@/lib/api-setup';
import { isFirefoxBuild } from '@/lib/browser-kind';
import { downloadChromeModel } from '@/lib/chrome-model';
import { chromeState } from '@/providers/chrome';
import { chromeLanguage } from '@/lib/chrome-language';
import { getProvider } from '@/providers';
import { bootPage } from '@/ui/boot';
import { mountOptionsView } from '@/ui/options-view';

async function main() {
  const settings = await bootPage();
  document.title = t('options_title');
  const before = await getCatalog();
  const catalog = await ensureFreshCatalog(catalogDeps());
  // Lists read just now (the first time, or after a day or a CLI update): show them.
  if (catalog && catalog.checkedAt !== before?.checkedAt) {
    location.reload();
    return;
  }
  const [stored, apiAccess] = await Promise.all([loadStoredSettings(), getApiAccess()]);
  const chrome = isFirefoxBuild() ? undefined : await chromeState(stored.language).catch(() => 'unavailable' as const);
  // The same model writes its five languages: with another summary language, it can still be
  // downloaded now (asked as English), to use after switching to one of them.
  const downloadLanguage = chromeLanguage(stored.language) ? stored.language : 'en-US';
  const download = chrome === 'language' ? await chromeState(downloadLanguage).catch(() => 'unavailable' as const) : chrome;
  mountOptionsView(document.getElementById('app')!, settings, {
    // Chrome's model depends on the summary language: show its state for the new one.
    onSave: (patch) => void saveSettings(patch).then(() => {
      if (chrome !== undefined && patch.language !== undefined && patch.language !== stored.language) location.reload();
    }),
    checkAvailability: (id) => getProvider(id).checkAvailability({ language: stored.language }),
    version: browser.runtime.getManifest().version,
    baseModels: (id) => baseModels(stored, catalog, id),
    modelsCheckedAt: catalog?.checkedAt ?? null,
    onOpenHistory: () => void browser.tabs.create({ url: browser.runtime.getURL('/summary-history.html') }),
    apiAccess,
    ...(chrome
      ? {
          chromeState: chrome,
          ...(download === 'downloadable' || download === 'downloading' ? { chromeDownload: download } : {}),
          onDownloadChrome: (onProgress: (f: number) => void) => downloadChromeModel(downloadLanguage, onProgress),
        }
      : {}),
    onSaveKey: (id, input) => {
      // First thing in the click: the browser shows its permission prompt only inside a gesture.
      const asked = requestApiAccess(id, input);
      return asked.granted
        .then((access) => completeApiSetup(id, input, access))
        .then((result) => {
          if (result.ok) location.reload();
          return result;
        });
    },
    onGrantKey: (id) => {
      // First thing in the click: the browser shows its prompt only inside a gesture.
      const asked = requestApiAccess(id, { baseUrl: apiAccess[id]?.baseUrl });
      return asked.granted.then((access) => {
        if (access.granted) location.reload();
        return access.granted;
      });
    },
    onRemoveKey: async (id) => {
      await removeApiKey(id);
      location.reload();
    },
    onRefreshModels: async () => {
      await refreshCatalog(catalogDeps());
      location.reload();
    },
  });
}

void main();
