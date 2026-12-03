import { SummaryError } from './types';

const MAX_DETAIL = 300;

/** The message inside an API error body ({ error: { message } } in both APIs), else the body. */
function messageOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const inner = typeof parsed.error === 'object' ? parsed.error?.message : parsed.error;
    if (typeof inner === 'string' && inner) return inner;
    if (typeof parsed.message === 'string' && parsed.message) return parsed.message;
  } catch {
    // Not JSON: the body as it is.
  }
  return body.trim();
}

/**
 * The error for an API answer that was not ok. The detail is the provider's message, shortened,
 * with the key taken out in case the provider repeated it.
 */
export function apiError(status: number, body: string, key: string): SummaryError {
  let detail = messageOf(body);
  // A key too short to be a secret ("x" for a local server) would mangle every message.
  if (key.length >= 8) detail = detail.split(key).join('…');
  if (detail.length > MAX_DETAIL) detail = `${detail.slice(0, MAX_DETAIL - 1)}…`;
  const lower = body.toLowerCase();
  const message = detail || undefined;
  if (status === 401 || status === 403) return new SummaryError('api_key_invalid', message);
  if (status === 404 || lower.includes('model_not_found') || /model[^.]*(does not exist|not found)/.test(lower)) return new SummaryError('api_model_missing', message);
  if (status === 429 || status === 402) return new SummaryError('api_rate_limited', message);
  return new SummaryError('provider_failed', message);
}

/** The error for a request that never got an answer. An abort is thrown again, as it is. */
export function networkError(error: unknown): SummaryError {
  if (error instanceof DOMException && error.name === 'AbortError') throw error;
  if (error instanceof SummaryError) return error;
  return new SummaryError('api_unreachable');
}
