import { browser } from 'wxt/browser';
import { cliVersions, listModels } from '@/providers/native';
import { listApiModels } from '@/providers/api-models';
import { getApiAccess } from './api-access';
import type { CatalogDeps } from './model-catalog';
import type { ApiProviderId } from './settings';

/** The models of the API providers with a saved key, read in parallel; only those that answered. */
async function apiModels() {
  const access = await getApiAccess();
  const lists: Partial<Record<ApiProviderId, { models: string[]; labels?: Record<string, string> }>> = {};
  await Promise.all(
    (Object.entries(access) as [ApiProviderId, NonNullable<(typeof access)[ApiProviderId]>][]).map(async ([id, entry]) => {
      const answer = await listApiModels(id, entry);
      if (answer.status === 'ok') lists[id] = { models: answer.models, ...(answer.labels ? { labels: answer.labels } : {}) };
    }),
  );
  return lists;
}

/** The model catalog's dependencies in the extension: the local host, the APIs and the manifest version. */
export function catalogDeps(): CatalogDeps {
  return { listModels, cliVersions, apiModels, now: () => Date.now(), extensionVersion: browser.runtime.getManifest().version };
}
