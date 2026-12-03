import { chromeLanguage } from '@/lib/chrome-language';
import { loadStoredSettings } from '@/lib/settings';
import { buildNotesPrompt, splitParts, type Article } from '@/lib/prompt';
import type { LanguageCode } from '@/lib/languages';
import { SummaryError, type Availability, type LongJob, type Provider } from './types';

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
    // Kept as it is: summarizeLong goes through the parts when the prompt was too long.
    if (error instanceof SummaryError || isQuotaError(error)) throw error;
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
    summarizeLong: (job, _model, signal) => summarizeLong(job, signal),
  };

  /** One prompt in a fresh session (a session keeps the earlier prompts in its context). */
  async function* once(language: string, text: string, signal: AbortSignal): AsyncGenerator<string> {
    if (signal.aborted) return;
    const session = await openSession(language);
    try {
      yield* streamPrompt(session, text, signal);
    } finally {
      session.destroy();
    }
  }

  async function collect(language: string, text: string, signal: AbortSignal): Promise<string> {
    let out = '';
    for await (const piece of once(language, text, signal)) out += piece;
    return out;
  }

  /**
   * A page that fits goes as one prompt. A longer one is cut into parts; each part becomes notes,
   * and the summary is made from the notes (a second round of notes if they are still too long,
   * then a cut). A question that does not fit is answered from the notes, or from a cut page.
   */
  async function* summarizeLong(job: LongJob, signal: AbortSignal): AsyncGenerator<string> {
    if (signal.aborted) return;
    const language = job.language;
    // This session only measures, and must stay open while it does: Chrome refuses a destroyed one.
    const measuring = await openSession(language);
    try {
      yield* withBudget(job, signal, await budgetOf(measuring));
    } catch (error) {
      // Measuring is an estimate: never show Chrome's own "too long" error.
      if (isQuotaError(error)) throw new SummaryError('provider_failed', TOO_LONG);
      throw error;
    } finally {
      measuring.destroy();
    }
  }

  async function* withBudget(job: LongJob, signal: AbortSignal, budget: Awaited<ReturnType<typeof budgetOf>>): AsyncGenerator<string> {
    const language = job.language;
    if (signal.aborted) return;

    const cut = async (article: Article): Promise<Article> => {
      let current = article;
      for (let i = 0; i < 12 && current.text && !(await budget.fits(job.prompt(current))); i++) {
        const used = await budget.measure(job.prompt(current));
        const keep = Math.min(current.text.length - 1, Math.floor(current.text.length * (budget.limit / used) * 0.9));
        current = { ...current, text: current.text.slice(0, Math.max(0, keep)), truncated: true };
      }
      return current;
    };

    const notesOf = async (text: string): Promise<string[] | null> => {
      const overhead = await budget.measure(buildNotesPrompt('', 1, 1, language as LanguageCode));
      const perChar = text.length / Math.max(1, await budget.measure(text));
      const maxChars = Math.max(200, Math.floor((budget.limit - overhead) * perChar * 0.9));
      // A part denser than the text on average may still not fit: halve it until it does.
      const fitting = async (part: string, depth = 0): Promise<string[]> => {
        if (depth >= 6 || part.length < 2 || (await budget.fits(buildNotesPrompt(part, 1, 1, language as LanguageCode)))) return [part];
        const halves = splitParts(part, Math.ceil(part.length / 2));
        const out: string[] = [];
        for (const half of halves) out.push(...(await fitting(half, depth + 1)));
        return out;
      };
      const parts: string[] = [];
      for (const part of splitParts(text, maxChars)) {
        if (signal.aborted) return null;
        parts.push(...(await fitting(part)));
      }
      const notes: string[] = [];
      for (const [i, part] of parts.entries()) {
        if (signal.aborted) return null;
        notes.push((await collect(language, buildNotesPrompt(part, i + 1, parts.length, language as LanguageCode), signal)).trim());
      }
      return signal.aborted ? null : notes;
    };

    if (job.kind === 'question') {
      const base = job.notes?.length ? { ...job.article, text: job.notes.join('\n\n') } : job.article;
      yield* once(language, job.prompt(await cut(base)), signal);
      return;
    }

    const full = job.prompt(job.article);
    if (await budget.fits(full)) {
      let started = false;
      try {
        for await (const piece of once(language, full, signal)) {
          started = true;
          yield piece;
        }
        return;
      } catch (error) {
        // Chrome counted more than measured: go through the parts, unless text was already shown.
        if (started || !isQuotaError(error)) throw error;
      }
    }

    let notes = await notesOf(job.article.text);
    if (!notes) return;
    let article: Article = { ...job.article, text: notes.join('\n\n') };
    if (!(await budget.fits(job.prompt(article)))) {
      const again = await notesOf(article.text);
      if (!again) return;
      notes = again;
      article = { ...job.article, text: notes.join('\n\n') };
    }
    job.onNotes?.(notes);
    yield* once(language, job.prompt(await cut(article)), signal);
  }
}

export const chromeProvider = createChromeProvider();

/** Of the context, what the prompt may take; the rest is left for the answer. */
const PROMPT_SHARE = 0.75;
/** Shown instead of Chrome's QuotaExceededError when a prompt still does not fit. */
const TOO_LONG = "The text is too long for Chrome's built-in model.";
/** When a session does not say its size. */
const DEFAULT_QUOTA = 6000;

function isQuotaError(error: unknown): boolean {
  return (error as { name?: string })?.name === 'QuotaExceededError';
}

/** Measures prompts against one session's context. */
async function budgetOf(session: SessionLike) {
  const quota = session.inputQuota ?? session.contextWindow ?? DEFAULT_QUOTA;
  const limit = Math.floor(quota * PROMPT_SHARE);
  const measure = async (text: string) => {
    const fn = session.measureInputUsage ?? session.measureContextUsage;
    return fn ? await fn.call(session, text) : Math.ceil(text.length / 4);
  };
  return { limit, measure, fits: async (text: string) => (await measure(text)) <= limit };
}

