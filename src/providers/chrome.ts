import { chromeLanguage } from '@/lib/chrome-language';
import { loadStoredSettings } from '@/lib/settings';
import { SummaryError, type Availability, type Provider } from './types';

/** The part of Chrome's Prompt API (the LanguageModel global) the extension uses. */
export interface SessionLike {
  promptStreaming(text: string, options?: { signal?: AbortSignal }): ReadableStream<string> | AsyncIterable<string>;
  measureInputUsage?(text: string): Promise<number>;
  measureContextUsage?(text: string): Promise<number>;
  inputQuota?: number;
  contextWindow?: number;
  destroy(): void;
}

export interface LanguageModelLike {
  availability(options?: unknown): Promise<string>;
  create(options?: unknown): Promise<SessionLike>;
}

export type ChromeState = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'language';

export interface ChromeDeps {
  /** The API; null when the browser has none. Defaults to the LanguageModel global. */
  lm?: LanguageModelLike | null;
  /** The summary language, when the caller does not pass it. Defaults to the stored setting. */
  language?: () => string | Promise<string>;
}

/** Chrome's API, or null in browsers (and Chrome versions) without it. */
export function languageModel(): LanguageModelLike | null {
  return ((globalThis as { LanguageModel?: LanguageModelLike }).LanguageModel ?? null) as LanguageModelLike | null;
}

/** What availability() and create() are asked with: the same options, as Chrome requires. */
export function chromeOptions(lang: string) {
  return { expectedInputs: [{ type: 'text' }], expectedOutputs: [{ type: 'text', languages: [lang] }] };
}

/** Whether this computer can write a summary in this language with Chrome's model, and how far it is. */
export async function chromeState(language: string, lm: LanguageModelLike | null = languageModel()): Promise<ChromeState> {
  const lang = chromeLanguage(language);
  if (!lang) return 'language';
  if (!lm) return 'unavailable';
  const state = await lm.availability(chromeOptions(lang)).catch(() => 'unavailable');
  return state === 'available' || state === 'downloadable' || state === 'downloading' ? state : 'unavailable';
}

const CODES: Record<ChromeState, Availability> = {
  available: { ok: true },
  downloadable: { ok: false, code: 'chrome_download' },
  downloading: { ok: false, code: 'chrome_download' },
  unavailable: { ok: false, code: 'chrome_unsupported' },
  language: { ok: false, code: 'chrome_language' },
};

/** Reads a promptStreaming result, a ReadableStream or an async iterable, as text pieces. */
async function* pieces(stream: ReadableStream<string> | AsyncIterable<string>, signal: AbortSignal): AsyncGenerator<string> {
  if (Symbol.asyncIterator in stream) {
    yield* stream as AsyncIterable<string>;
    return;
  }
  const reader = (stream as ReadableStream<string>).getReader();
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Streams one prompt in a session, yielding new text only: older Chrome versions streamed the whole
 * answer so far each time, newer ones stream the new part.
 */
export async function* streamPrompt(session: SessionLike, text: string, signal: AbortSignal): AsyncGenerator<string> {
  let sofar = '';
  try {
    for await (const piece of pieces(session.promptStreaming(text, { signal }), signal)) {
      if (signal.aborted) return;
      const fresh = sofar && piece.startsWith(sofar) ? piece.slice(sofar.length) : piece;
      sofar += fresh;
      if (fresh) yield fresh;
    }
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof SummaryError) throw error;
    throw new SummaryError('provider_failed', error instanceof Error ? error.message : String(error));
  }
}

/** Gemini Nano, built into Chrome: free, and nothing leaves the computer. */
export function createChromeProvider(deps: ChromeDeps = {}): Provider {
  const lm = () => (deps.lm === undefined ? languageModel() : deps.lm);
  const languageOf = async (given?: string) => given ?? (await (deps.language ?? (async () => (await loadStoredSettings()).language))());

  async function openSession(language: string): Promise<SessionLike> {
    const api = lm();
    const lang = chromeLanguage(language);
    if (!api) throw new SummaryError('chrome_unsupported');
    if (!lang) throw new SummaryError('chrome_language');
    try {
      return await api.create(chromeOptions(lang));
    } catch (error) {
      throw new SummaryError('provider_failed', error instanceof Error ? error.message : String(error));
    }
  }

  return {
    id: 'chrome',
    label: 'Chrome',
    async checkAvailability(context) {
      return CODES[await chromeState(await languageOf(context?.language), lm())];
    },
    async *summarize(prompt, _model, signal) {
      if (signal.aborted) return;
      const session = await openSession(await languageOf());
      try {
        yield* streamPrompt(session, prompt, signal);
      } finally {
        session.destroy();
      }
    },
  };
}

export const chromeProvider = createChromeProvider();
