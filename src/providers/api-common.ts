import { browser } from 'wxt/browser';
import { baseUrlOf, getApiAccess, originPattern, type ApiAccess, type ApiEntry } from '@/lib/api-access';
import type { ApiProviderId } from '@/lib/settings';
import { apiError, networkError } from './api-errors';
import type { Availability } from './types';

/** What the API providers need from the browser; tests pass stand-ins. */
export interface ApiDeps {
  fetch?: typeof globalThis.fetch;
  getAccess?: () => Promise<ApiAccess>;
  hasPermission?: (pattern: string) => Promise<boolean>;
  /** Keeps the background running while a request streams; returns what stops it. */
  keepAlive?: () => () => void;
}

export interface ResolvedDeps {
  fetch: typeof globalThis.fetch;
  getAccess: () => Promise<ApiAccess>;
  hasPermission: (pattern: string) => Promise<boolean>;
  keepAlive: () => () => void;
}

/**
 * Chrome stops an idle service worker after 30 seconds, and data arriving on a fetch is not an
 * extension event; a native port kept it alive for the local providers. A cheap extension call every
 * 20 seconds does the same for an API answer, even with no panel open.
 */
function keepWorkerAlive(): () => void {
  const timer = setInterval(() => void browser.runtime.getPlatformInfo().catch(() => {}), 20_000);
  return () => clearInterval(timer);
}

export function resolveDeps(deps: ApiDeps = {}): ResolvedDeps {
  return {
    fetch: deps.fetch ?? ((...args) => globalThis.fetch(...args)),
    getAccess: deps.getAccess ?? getApiAccess,
    hasPermission: deps.hasPermission ?? ((pattern) => browser.permissions.contains({ origins: [pattern] })),
    keepAlive: deps.keepAlive ?? keepWorkerAlive,
  };
}

/** The saved entry and address of a provider, or the reason it cannot be used. */
export async function readyEntry(id: ApiProviderId, deps: ResolvedDeps): Promise<{ entry: ApiEntry; baseUrl: string } | Availability & { ok: false }> {
  const entry = (await deps.getAccess())[id];
  const baseUrl = baseUrlOf(id, entry);
  // The compatible provider may have an empty key (local servers), never a missing address.
  if (!entry || !baseUrl || (id !== 'compatible' && !entry.key)) return { ok: false, code: 'api_key_missing' };
  if (!(await deps.hasPermission(originPattern(baseUrl)).catch(() => false))) return { ok: false, code: 'api_permission' };
  return { entry, baseUrl };
}

export async function availability(id: ApiProviderId, deps: ResolvedDeps): Promise<Availability> {
  const ready = await readyEntry(id, deps);
  return 'entry' in ready ? { ok: true } : ready;
}

/**
 * POSTs a JSON body. Resolves to the response when it is ok, to its status and text when it is
 * not (the caller may retry or throw), or to null when the signal aborted.
 */
export async function postJson(
  deps: ResolvedDeps,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<Response | { status: number; text: string } | null> {
  let res: Response;
  try {
    res = await deps.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  } catch (error) {
    if (signal.aborted) return null;
    throw networkError(error);
  }
  if (res.ok && res.body) return res;
  const text = await res.text().catch(() => '');
  if (signal.aborted) return null;
  return { status: res.status, text };
}

/** The detail of an answer whose stream closed before its end. */
export const CUT = 'The connection closed before the answer ended.';

export function failure(status: number, text: string, key: string): never {
  throw apiError(status, text, key);
}

/** Runs a provider's stream with the background kept alive until it ends, however it ends. */
export async function* keptAlive(deps: ResolvedDeps, stream: AsyncGenerator<string>): AsyncGenerator<string> {
  const stop = deps.keepAlive();
  try {
    yield* stream;
  } finally {
    stop();
  }
}
