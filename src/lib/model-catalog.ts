import { browser } from 'wxt/browser';
import type { ApiProviderId, ProviderId } from './settings';

/**
 * The models each provider offers, as the local host read them from Claude Code, Codex and Ollama,
 * and as the APIs with a saved key listed them. Kept in storage.local and read again once a day, when the extension is
 * installed or updated, and when Claude Code or Codex changed version (checked at most hourly).
 */
export interface ModelCatalog {
  checkedAt: number;
  extensionVersion: string;
  versions: { claude: string | null; codex: string | null };
  models: Partial<Record<ProviderId, string[]>>;
  /** Names to show for some models ("sonnet" → "Sonnet 5.5"); the value stays the model id. */
  labels?: Partial<Record<ProviderId, Record<string, string>>>;
  /** When the CLI versions were last compared with the ones above. */
  versionsCheckedAt: number;
}

/** What the host answers to { type: 'models' }. */
export interface HostModels {
  claude: { version: string | null; models: string[] | null; labels?: Record<string, string> };
  codex: { version: string | null; models: string[] | null };
  ollama: { found: boolean; models: string[] };
}

export interface CatalogDeps {
  listModels(): Promise<HostModels | null>;
  cliVersions(): Promise<{ claude: string | null; codex: string | null } | null>;
  /** The model lists of the API providers with a saved key, those that answered. */
  apiModels?(): Promise<Partial<Record<ApiProviderId, { models: string[]; labels?: Record<string, string> }>>>;
  now(): number;
  extensionVersion: string;
}

export const CATALOG_KEY = 'modelCatalog';
export const DAY_MS = 24 * 60 * 60 * 1000;
export const VERSION_CHECK_MS = 60 * 60 * 1000;

export async function getCatalog(): Promise<ModelCatalog | null> {
  const result = await browser.storage.local.get(CATALOG_KEY);
  return (result[CATALOG_KEY] as ModelCatalog | undefined) ?? null;
}

/** Too old, or made by another version of the extension. */
export function isStale(catalog: ModelCatalog | null, now: number, extensionVersion: string): boolean {
  return !catalog || now - catalog.checkedAt >= DAY_MS || now < catalog.checkedAt || catalog.extensionVersion !== extensionVersion;
}

/**
 * Reads the lists from the host and from the APIs with a saved key, and stores them. A list that
 * could not be read this time (the host missing, Ollama not running, an API not answering) keeps the
 * previous one. Resolves to null, storing nothing, when neither the host nor any API answered.
 */
export async function refreshCatalog(deps: CatalogDeps): Promise<ModelCatalog | null> {
  const [answer, api] = await Promise.all([deps.listModels(), deps.apiModels?.().catch(() => ({})) ?? Promise.resolve({})]);
  const apiLists = api as Partial<Record<ApiProviderId, { models: string[]; labels?: Record<string, string> }>>;
  if (!answer && Object.keys(apiLists).length === 0) return null;
  const previous = await getCatalog();
  const models: Partial<Record<ProviderId, string[]>> = { ...previous?.models };
  const labels: Partial<Record<ProviderId, Record<string, string>>> = { ...previous?.labels };
  if (answer) {
    if (answer.claude.models?.length) {
      models.claude = answer.claude.models;
      if (answer.claude.labels) labels.claude = answer.claude.labels;
    }
    if (answer.codex.models?.length) models.codex = answer.codex.models;
    // Ollama running with no models means none; not running keeps the models last seen.
    if (answer.ollama.found) models.ollama = answer.ollama.models;
  }
  for (const [id, list] of Object.entries(apiLists) as [ApiProviderId, { models: string[]; labels?: Record<string, string> }][]) {
    models[id] = list.models;
    if (list.labels && Object.keys(list.labels).length) labels[id] = list.labels;
    else delete labels[id];
  }
  const now = deps.now();
  const catalog: ModelCatalog = {
    checkedAt: now,
    versionsCheckedAt: now,
    extensionVersion: deps.extensionVersion,
    versions: answer ? { claude: answer.claude.version, codex: answer.codex.version } : (previous?.versions ?? { claude: null, codex: null }),
    models,
    labels,
  };
  await browser.storage.local.set({ [CATALOG_KEY]: catalog });
  return catalog;
}

let pending: Promise<ModelCatalog | null> | null = null;

/** Refreshes the catalog when it is stale or a CLI changed version; one check at a time. */
export function ensureFreshCatalog(deps: CatalogDeps): Promise<ModelCatalog | null> {
  pending ??= (async () => {
    const catalog = await getCatalog();
    const now = deps.now();
    if (isStale(catalog, now, deps.extensionVersion)) return refreshCatalog(deps);
    if (now - catalog!.versionsCheckedAt < VERSION_CHECK_MS) return catalog;
    const versions = await deps.cliVersions();
    if (versions && (versions.claude !== catalog!.versions.claude || versions.codex !== catalog!.versions.codex)) {
      return refreshCatalog(deps);
    }
    const checked = { ...catalog!, versionsCheckedAt: now };
    await browser.storage.local.set({ [CATALOG_KEY]: checked });
    return checked;
  })().finally(() => {
    pending = null;
  });
  return pending;
}
