import type { ProviderId } from '@/lib/settings';
import type { Article } from '@/lib/prompt';

export type SummaryErrorCode =
  | 'page_unreadable'
  | 'no_content'
  | 'needs_click'
  | 'file_access'
  | 'pdf_unreadable'
  | 'pdf_no_text'
  | 'no_transcript'
  | 'host_missing'
  | 'claude_missing'
  | 'claude_auth'
  | 'codex_missing'
  | 'codex_signed_out'
  | 'codex_not_eligible'
  | 'ollama_missing'
  | 'ollama_model_missing'
  | 'usage_limit'
  | 'chrome_unsupported'
  | 'chrome_language'
  | 'chrome_download'
  | 'api_key_missing'
  | 'api_key_invalid'
  | 'api_permission'
  | 'api_model_missing'
  | 'api_rate_limited'
  | 'api_unreachable'
  | 'provider_failed';

export class SummaryError extends Error {
  constructor(
    public readonly code: SummaryErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'SummaryError';
  }
}

/** The tokens a request used, as the provider reports them (the input includes cached tokens). */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** Input tokens read from the prompt cache (Codex), part of inputTokens. */
  cachedInputTokens?: number;
  /** What the request would cost at API prices, when the provider works it out (Claude Code). */
  costUsd?: number;
}

export type Availability = { ok: true } | { ok: false; code: SummaryErrorCode };

/**
 * A summary or an answer with the article it is made from, for providers with a small context
 * (Chrome's built-in model), which may need to summarize the article in parts first.
 */
export interface LongJob {
  kind: 'summary' | 'question';
  article: Article;
  /** The prompt for an article: the same one the other providers get for the original article. */
  prompt(article: Article): string;
  /** The summary language. */
  language: string;
  /** Notes of the article's parts from its summary, for questions. */
  notes?: string[];
  /** Gets the notes of the parts when a summary was made in parts. */
  onNotes?(notes: string[]): void;
}

export interface Provider {
  id: ProviderId;
  label: string;
  /** context.language: the summary language, for providers that depend on it (Chrome's model). */
  checkAvailability(context?: { language?: string }): Promise<Availability>;
  /**
   * Yields text chunks. Ends without throwing when the signal is aborted. onUsage gets the tokens
   * used, before the end, when the provider reports them.
   */
  summarize(prompt: string, model: string, signal: AbortSignal, onUsage?: (usage: TokenUsage) => void): AsyncIterable<string>;
  /** When present, used instead of summarize, with the article (see LongJob). */
  summarizeLong?(job: LongJob, model: string, signal: AbortSignal, onUsage?: (usage: TokenUsage) => void): AsyncIterable<string>;
}
