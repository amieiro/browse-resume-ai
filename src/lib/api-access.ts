import { browser } from 'wxt/browser';
import type { ApiProviderId } from './settings';

/**
 * A saved API key. requestedOrigin: the extension asked for the API's address when the key was
 * saved (it was not allowed before), so removing the key may take that permission back.
 */
export interface ApiEntry {
  key: string;
  /** The compatible provider's address, such as https://openrouter.ai/api/v1. */
  baseUrl?: string;
  requestedOrigin?: boolean;
}

export type ApiAccess = Partial<Record<ApiProviderId, ApiEntry>>;

/**
 * Kept apart from the settings so the key never travels with them to the views. Stored on this
 * computer only (storage.local), like the history.
 */
export const API_ACCESS_KEY = 'apiAccess';

const FIXED: Partial<Record<ApiProviderId, string>> = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
};

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export async function getApiAccess(): Promise<ApiAccess> {
  const result = await browser.storage.local.get(API_ACCESS_KEY);
  return (result[API_ACCESS_KEY] as ApiAccess | undefined) ?? {};
}

export async function setApiEntry(id: ApiProviderId, entry: ApiEntry): Promise<void> {
  const access = await getApiAccess();
  await browser.storage.local.set({ [API_ACCESS_KEY]: { ...access, [id]: entry } });
}

/** Removes a provider's key; resolves to what was saved. */
export async function removeApiEntry(id: ApiProviderId): Promise<ApiEntry | undefined> {
  const access = await getApiAccess();
  const removed = access[id];
  delete access[id];
  await browser.storage.local.set({ [API_ACCESS_KEY]: access });
  return removed;
}

/**
 * The compatible provider's address as typed, cleaned, or null when it cannot be used: https, or
 * http only for a server on this computer; no credentials, query or fragment.
 */
export function normalizeBaseUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !local) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.href.replace(/\/+$/, '');
}

/** The API address of a provider: fixed for Anthropic and OpenAI, saved for the compatible one. */
export function baseUrlOf(id: ApiProviderId, entry?: ApiEntry): string | null {
  return FIXED[id] ?? entry?.baseUrl ?? null;
}

/** The host permission pattern for an API address (match patterns have no port). */
export function originPattern(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

/** The end of a key, to tell which one is saved; nothing for a key too short to hide the rest. */
export function keyTail(key: string): string {
  return key.length >= 8 ? key.slice(-4) : '';
}

/** The providers with a saved key whose API address is still allowed (it can be taken back). */
export async function usableApiProviders(access: ApiAccess, contains: (pattern: string) => Promise<boolean>): Promise<ApiProviderId[]> {
  const ids = Object.keys(access) as ApiProviderId[];
  const usable = await Promise.all(
    ids.map(async (id) => {
      const base = baseUrlOf(id, access[id]);
      return base ? contains(originPattern(base)).catch(() => false) : false;
    }),
  );
  return (['anthropic', 'openai', 'compatible'] as ApiProviderId[]).filter((id) => usable[ids.indexOf(id)] === true);
}
