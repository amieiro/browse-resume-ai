import { baseUrlOf, type ApiEntry } from '@/lib/api-access';
import type { ApiProviderId } from '@/lib/settings';

export type ApiModels = { status: 'ok'; models: string[]; labels?: Record<string, string> } | { status: 'invalid' } | { status: 'unavailable' };

const TIMEOUT_MS = 30_000;
/** OpenAI lists every model it has; these are not for writing text. */
const NOT_CHAT = /audio|realtime|tts|transcribe|image|search|embedding/;
const CHAT = /^(gpt-|o\d|chatgpt-)/;

/**
 * The models a key can use, read from the provider (which also tells whether it accepts the key).
 * Only a 401 or 403 means the key is wrong: a server without a model list (404), or one that cannot
 * be reached, is just "unavailable".
 */
export async function listApiModels(id: ApiProviderId, entry: ApiEntry, deps: { fetch?: typeof globalThis.fetch } = {}): Promise<ApiModels> {
  const fetch = deps.fetch ?? ((...args: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...args));
  const base = baseUrlOf(id, entry);
  if (!base) return { status: 'unavailable' };
  const anthropic = id === 'anthropic';
  const url = anthropic ? `${base}/models?limit=100` : `${base}/models`;
  const headers: Record<string, string> = anthropic
    ? { 'x-api-key': entry.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
    : entry.key
      ? { authorization: `Bearer ${entry.key}` }
      : {};
  let data: { id?: unknown; display_name?: unknown; created?: unknown }[];
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 401 || res.status === 403) return { status: 'invalid' };
    if (!res.ok) return { status: 'unavailable' };
    const body = (await res.json()) as { data?: unknown };
    if (!Array.isArray(body.data)) return { status: 'unavailable' };
    data = body.data.filter((m): m is { id: string } => typeof m?.id === 'string' && m.id.length > 0);
  } catch {
    return { status: 'unavailable' };
  }

  if (anthropic) {
    const labels: Record<string, string> = {};
    for (const m of data) if (typeof m.display_name === 'string' && m.display_name) labels[m.id as string] = m.display_name;
    return { status: 'ok', models: data.map((m) => m.id as string), labels };
  }
  if (id === 'openai') {
    const chat = data.filter((m) => CHAT.test(m.id as string) && !NOT_CHAT.test(m.id as string));
    chat.sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0));
    return { status: 'ok', models: chat.map((m) => m.id as string) };
  }
  return { status: 'ok', models: data.map((m) => m.id as string) };
}
