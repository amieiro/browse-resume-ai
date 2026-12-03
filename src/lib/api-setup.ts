import { browser } from 'wxt/browser';
import { listApiModels, type ApiModels } from '@/providers/api-models';
import { baseUrlOf, getApiAccess, normalizeBaseUrl, originPattern, removeApiEntry, setApiEntry, type ApiEntry } from './api-access';
import { CATALOG_KEY, getCatalog, type ModelCatalog } from './model-catalog';
import { loadStoredSettings, pickModel, saveSettings, type ApiProviderId } from './settings';

export type ApiSetupCode = 'api_permission' | 'api_key_missing' | 'api_key_invalid' | 'api_model_missing' | 'api_base_url';
export type ApiSetupResult = { ok: true; model: string } | { ok: false; code: ApiSetupCode };

/** The API address a key is for: fixed, or the compatible one as typed (null when unusable). */
function addressFor(id: ApiProviderId, baseUrl?: string): string | null {
  return id === 'compatible' ? normalizeBaseUrl(baseUrl ?? '') : baseUrlOf(id);
}

/**
 * Asks the browser for the API's address. Called first thing in the Save click: the browser only
 * shows its prompt inside a user gesture, so nothing may be awaited before. `already` tells whether
 * the address was allowed before (then removing the key leaves it allowed).
 */
export function requestApiAccess(id: ApiProviderId, input: { baseUrl?: string }): { origin: string | null; granted: Promise<{ granted: boolean; already: boolean }> } {
  const address = addressFor(id, input.baseUrl);
  if (!address) return { origin: null, granted: Promise.resolve({ granted: false, already: false }) };
  const origin = originPattern(address);
  const already = browser.permissions.contains({ origins: [origin] }).catch(() => false);
  const requested = browser.permissions.request({ origins: [origin] }).catch(() => false);
  return { origin, granted: Promise.all([requested, already]).then(([granted, before]) => ({ granted, already: before })) };
}

/**
 * Checks a key with the provider (by listing its models), then saves it, its models, and makes it
 * the provider in use. Only a key the provider rejects (401/403) is refused; a compatible server
 * without a model list is fine when a model is typed.
 */
export async function completeApiSetup(
  id: ApiProviderId,
  input: { key: string; baseUrl?: string; model?: string },
  access: { granted: boolean; already: boolean },
  deps: { listModels?: (id: ApiProviderId, entry: ApiEntry) => Promise<ApiModels> } = {},
): Promise<ApiSetupResult> {
  const listModels = deps.listModels ?? ((i: ApiProviderId, e: ApiEntry) => listApiModels(i, e));
  const key = input.key.trim();
  const typedModel = input.model?.trim() ?? '';
  const baseUrl = id === 'compatible' ? normalizeBaseUrl(input.baseUrl ?? '') : undefined;
  if (id === 'compatible' && !baseUrl) return { ok: false, code: 'api_base_url' };
  if (id !== 'compatible' && !key) return { ok: false, code: 'api_key_missing' };
  if (!access.granted) return { ok: false, code: 'api_permission' };

  const entry: ApiEntry = { key, ...(baseUrl ? { baseUrl } : {}) };
  const answer = await listModels(id, entry);
  if (answer.status === 'invalid') return { ok: false, code: 'api_key_invalid' };
  const detected = answer.status === 'ok' ? answer.models : [];
  if (id === 'compatible' && !detected.length && !typedModel) return { ok: false, code: 'api_model_missing' };

  // A key saved again for the same address keeps knowing that the extension asked for it.
  const previous = (await getApiAccess())[id];
  const before = previous ? addressFor(id, previous.baseUrl) : null;
  const askedBefore = previous?.requestedOrigin === true && before !== null && originPattern(before) === originPattern(addressFor(id, baseUrl ?? undefined)!);
  await setApiEntry(id, { ...entry, requestedOrigin: askedBefore || !access.already });
  if (answer.status === 'ok') await storeModels(id, answer.models, answer.labels);

  const settings = await loadStoredSettings();
  const extra = typedModel && !settings.extraModels[id].includes(typedModel) ? [...settings.extraModels[id], typedModel] : settings.extraModels[id];
  const list = [...new Set([...detected, ...extra])];
  const model = typedModel || pickModel(list.length ? list : settings.modelLists[id], settings.models[id], id);
  await saveSettings({ provider: id, models: { ...settings.models, [id]: model }, extraModels: { ...settings.extraModels, [id]: extra } });
  return { ok: true, model };
}

/** Puts a provider's models in the catalog. A catalog made here is stale, so views still read the host. */
async function storeModels(id: ApiProviderId, models: string[], labels?: Record<string, string>): Promise<void> {
  const catalog: ModelCatalog = (await getCatalog()) ?? {
    checkedAt: 0,
    versionsCheckedAt: 0,
    extensionVersion: '',
    versions: { claude: null, codex: null },
    models: {},
  };
  const next: ModelCatalog = { ...catalog, models: { ...catalog.models, [id]: models }, labels: { ...catalog.labels } };
  if (labels && Object.keys(labels).length) next.labels![id] = labels;
  else delete next.labels![id];
  await browser.storage.local.set({ [CATALOG_KEY]: next });
}

/**
 * Removes a provider's key and its models. The address permission goes too, but only when the
 * extension asked for it with this key and no other saved key uses it: a site the user allowed for
 * reading keeps its access.
 */
export async function removeApiKey(id: ApiProviderId): Promise<void> {
  const removed = await removeApiEntry(id);
  const catalog = await getCatalog();
  if (catalog?.models[id] || catalog?.labels?.[id]) {
    const models = { ...catalog.models };
    const labels = { ...catalog.labels };
    delete models[id];
    delete labels[id];
    await browser.storage.local.set({ [CATALOG_KEY]: { ...catalog, models, labels } });
  }
  const address = removed ? addressFor(id, removed.baseUrl) : null;
  if (!removed?.requestedOrigin || !address) return;
  const origin = originPattern(address);
  const others = Object.entries(await getApiAccess()) as [ApiProviderId, ApiEntry][];
  if (others.some(([other, entry]) => addressFor(other, entry.baseUrl) && originPattern(addressFor(other, entry.baseUrl)!) === origin)) return;
  await browser.permissions.remove({ origins: [origin] }).catch(() => false);
}

/**
 * The same setup run by the background, for the popup: in Firefox the permission prompt closes a
 * popup, which would lose the save. The view asks for the permission inside the click and sends the
 * key here at once; this checks whether the address was allowed before (the prompt is still open),
 * waits for the user's answer, then saves as completeApiSetup does.
 */
export async function setupInBackground(
  id: ApiProviderId,
  input: { key: string; baseUrl?: string; model?: string },
  deps: {
    contains?: (origin: string) => Promise<boolean>;
    listModels?: (id: ApiProviderId, entry: ApiEntry) => Promise<ApiModels>;
    intervalMs?: number;
    timeoutMs?: number;
  } = {},
): Promise<ApiSetupResult> {
  const address = addressFor(id, input.baseUrl);
  if (!address) return { ok: false, code: 'api_base_url' };
  const origin = originPattern(address);
  const contains = deps.contains ?? ((o: string) => browser.permissions.contains({ origins: [o] }).catch(() => false));
  const already = await contains(origin);
  let granted = already;
  const deadline = Date.now() + (deps.timeoutMs ?? 120_000);
  while (!granted && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, deps.intervalMs ?? 500));
    granted = await contains(origin);
  }
  return completeApiSetup(id, input, { granted, already }, { listModels: deps.listModels });
}
