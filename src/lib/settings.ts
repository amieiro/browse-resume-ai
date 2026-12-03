import { browser } from 'wxt/browser';
import { isFirefoxBuild } from './browser-kind';
import { matchLanguage, type LanguageCode } from './languages';
import { getCatalog, type ModelCatalog } from './model-catalog';
import { isKnownStyle, STANDARD_STYLE, type CustomStyle } from './styles';

export type ProviderId = 'claude' | 'codex' | 'ollama' | 'chrome' | 'anthropic' | 'openai' | 'compatible';
/** Providers called straight from the extension with the user's API key (no local component). */
export const API_PROVIDERS = ['anthropic', 'openai', 'compatible'] as const;
export type ApiProviderId = (typeof API_PROVIDERS)[number];

export function isApiProvider(id: string): id is ApiProviderId {
  return (API_PROVIDERS as readonly string[]).includes(id);
}
export type SummaryLength = 'short' | 'medium' | 'long';
export type DisplayMode = 'sidepanel' | 'popup';

export interface Settings {
  displayMode: DisplayMode;
  provider: ProviderId;
  length: SummaryLength;
  language: LanguageCode;
  /** Interface language: 'auto' follows the browser. */
  uiLanguage: 'auto' | LanguageCode;
  /** Selected model per provider. */
  models: Record<ProviderId, string>;
  /**
   * Models per provider. Stored, it is the fallback list for when the models could not be read from
   * the provider; loadSettings returns the effective list (the detected models plus extraModels).
   */
  modelLists: Record<ProviderId, string[]>;
  /** Models the user added by hand, shown after the detected ones. */
  extraModels: Record<ProviderId, string[]>;
  /** Keep finished summaries in the history (on this computer only). */
  keepHistory: boolean;
  /** Chrome: close the tab's side panel when the tab goes to another page. */
  closePanelOnNavigate: boolean;
  /** The summary style: a built-in id or the id of a custom style. */
  style: string;
  /** Styles the user created: a name and an instruction for the model. */
  customStyles: CustomStyle[];
  /** Names to show for detected models (from the catalog; never stored). */
  modelLabels?: Partial<Record<ProviderId, Record<string, string>>>;
}

const STORAGE_KEY = 'settings';

export function defaultSettings(uiLanguage: string): Settings {
  return {
    displayMode: 'sidepanel',
    // Chrome's built-in model needs nothing installed: the quickest start. Firefox has no such model.
    provider: isFirefoxBuild() ? 'claude' : 'chrome',
    length: 'medium',
    language: matchLanguage(uiLanguage) ?? 'en-US',
    uiLanguage: 'auto',
    models: { claude: 'sonnet', codex: 'gpt-6.2-sol', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' },
    modelLists: {
      claude: ['sonnet', 'opus', 'haiku', 'fable'],
      codex: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna'],
      // Ollama has only the models downloaded on this computer: none until they are detected.
      ollama: [],
      chrome: ['gemini-nano'],
      anthropic: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
      openai: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna'],
      // A compatible server has only the models it lists or the user types.
      compatible: [],
    },
    extraModels: { claude: [], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] },
    keepHistory: true,
    closePanelOnNavigate: true,
    style: STANDARD_STYLE,
    customStyles: [],
  };
}

function merge(defaults: Settings, stored: Partial<Settings> | undefined): Settings {
  if (!stored) return defaults;
  const merged = {
    ...defaults,
    ...stored,
    models: { ...defaults.models, ...stored.models },
    modelLists: { ...defaults.modelLists, ...stored.modelLists },
    extraModels: { ...defaults.extraModels, ...stored.extraModels },
  };
  // Codes from older versions ("gl", "en") or no longer in the list are mapped or reset.
  merged.language = matchLanguage(merged.language) ?? defaults.language;
  if (merged.uiLanguage !== 'auto') merged.uiLanguage = matchLanguage(merged.uiLanguage) ?? 'auto';
  if (!Array.isArray(merged.customStyles)) merged.customStyles = [];
  if (!providerIds().includes(merged.provider)) merged.provider = defaults.provider;
  // A deleted custom style falls back to the standard one.
  if (!isKnownStyle(merged.style, merged.customStyles)) merged.style = STANDARD_STYLE;
  return merged;
}

const ALL_PROVIDERS: ProviderId[] = ['claude', 'codex', 'ollama', 'chrome', ...API_PROVIDERS];

/** The providers of this build, in the order every list shows them (no Chrome model in Firefox). */
export function providerIds(): ProviderId[] {
  return isFirefoxBuild() ? ALL_PROVIDERS.filter((id) => id !== 'chrome') : ALL_PROVIDERS;
}

/** The detected models of a provider, or the stored fallback list when none were detected. */
export function baseModels(stored: Settings, catalog: ModelCatalog | null, id: ProviderId): string[] {
  const detected = catalog?.models[id];
  // A fallback list makes no sense for Ollama (and older versions stored one): only what was seen.
  if (id === 'ollama' || id === 'compatible') return detected ?? [];
  return detected?.length ? detected : stored.modelLists[id];
}

/**
 * The settings as the extension uses them: each model list is the detected models plus the ones
 * added by hand, and a selected model that is no longer in its list moves to the first one.
 */
export function applyCatalog(stored: Settings, catalog: ModelCatalog | null): Settings {
  const modelLists = { ...stored.modelLists };
  const models = { ...stored.models };
  for (const id of ALL_PROVIDERS) {
    const list = [...new Set([...baseModels(stored, catalog, id), ...stored.extraModels[id]])];
    modelLists[id] = list;
    models[id] = pickModel(list, models[id], id);
  }
  return { ...stored, modelLists, models, modelLabels: catalog?.labels ?? {} };
}

/**
 * The model to select from a list: the selected one if listed, else the default (API users pay per
 * use, so a cheaper default beats whatever the provider lists first), else for Anthropic the first
 * Sonnet, else the first.
 */
export function pickModel(list: string[], current: string, id: ProviderId): string {
  if (list.includes(current)) return current;
  const fallback = defaultSettings('en').models[id];
  if (fallback && list.includes(fallback)) return fallback;
  if (id === 'anthropic') {
    const sonnet = list.find((m) => m.includes('sonnet'));
    if (sonnet) return sonnet;
  }
  return list[0] ?? '';
}

/** The settings as stored, without the detected models. */
export async function loadStoredSettings(): Promise<Settings> {
  const defaults = defaultSettings(browser.i18n.getUILanguage());
  const result = await browser.storage.local.get(STORAGE_KEY);
  return merge(defaults, result[STORAGE_KEY] as Partial<Settings> | undefined);
}

export async function loadSettings(): Promise<Settings> {
  const [stored, catalog] = await Promise.all([loadStoredSettings(), getCatalog()]);
  return applyCatalog(stored, catalog);
}

// Saving is a read-modify-write of one object, so saves from this page run one at a time; two
// quick changes (the length, then the language) would otherwise each overwrite the other.
let saving: Promise<unknown> = Promise.resolve();

export function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const run = saving.then(() => writeSettings(patch));
  saving = run.catch(() => {});
  return run;
}

async function writeSettings(patch: Partial<Settings>): Promise<Settings> {
  const raw = (await browser.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as Partial<Settings> | undefined;
  const next = merge(await loadStoredSettings(), patch);
  // The provider is stored only once chosen: until then the default applies, and an update from
  // before 0.23.0 can still tell that this user never chose one (see keepPreviousDefault).
  const { provider: _, ...rest } = next;
  await browser.storage.local.set({ [STORAGE_KEY]: raw?.provider || patch.provider ? next : rest });
  return next;
}

/**
 * After an update from before 0.23.0: settings that never stored a provider used Claude, the
 * default then. Store it, so the new default (Chrome's model) does not move them silently.
 */
export async function keepPreviousDefault(previousVersion: string | undefined): Promise<void> {
  if (!previousVersion || !isBefore(previousVersion, '0.23.0')) return;
  const result = await browser.storage.local.get(STORAGE_KEY);
  const stored = result[STORAGE_KEY] as Partial<Settings> | undefined;
  if (stored?.provider) return;
  await browser.storage.local.set({ [STORAGE_KEY]: { ...stored, provider: 'claude' } });
}

function isBefore(version: string, than: string): boolean {
  const a = version.split('.').map((n) => parseInt(n, 10) || 0);
  const b = than.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}
