import { browser } from 'wxt/browser';
import { t } from '@/lib/i18n';
import { catalogDeps } from '@/lib/catalog-deps';
import { ensureFreshCatalog, getCatalog, refreshCatalog } from '@/lib/model-catalog';
import { baseModels, loadStoredSettings, saveSettings } from '@/lib/settings';
import { getApiAccess } from '@/lib/api-access';
import { completeApiSetup, removeApiKey, requestApiAccess } from '@/lib/api-setup';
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
  mountOptionsView(document.getElementById('app')!, settings, {
    onSave: (patch) => void saveSettings(patch),
    checkAvailability: (id) => getProvider(id).checkAvailability({ language: stored.language }),
    version: browser.runtime.getManifest().version,
    baseModels: (id) => baseModels(stored, catalog, id),
    modelsCheckedAt: catalog?.checkedAt ?? null,
    onOpenHistory: () => void browser.tabs.create({ url: browser.runtime.getURL('/summary-history.html') }),
    apiAccess,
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
