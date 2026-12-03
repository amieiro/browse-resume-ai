import { browser } from 'wxt/browser';
import type { TokenUsage } from '@/providers/types';

/** US dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  /** Input tokens read from the prompt cache; the input price when unknown. */
  cachedInput?: number;
}

/**
 * OpenAI and Anthropic API prices, read from LiteLLM's public list, for the approximate cost of a
 * Codex or API summary (Codex and the APIs do not report one). Read again once a day.
 */
export interface PriceTable {
  checkedAt: number;
  openai: Record<string, ModelPrice>;
  /** From 0.22.0 on. */
  anthropic?: Record<string, ModelPrice>;
}

export interface PriceLists {
  openai: Record<string, ModelPrice>;
  anthropic: Record<string, ModelPrice>;
}

export interface PriceDeps {
  fetchPrices(): Promise<PriceLists | null>;
  now(): number;
}

/** LiteLLM's public price list: a plain GET of a public file, nothing about the user is sent. */
export const PRICES_URL = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
/** Plain model names only ("gpt-6.2-sol", "claude-sonnet-5-5"), not "azure/..." variants. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const perMillion = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6 * 1e6) / 1e6 : null;

/** The OpenAI and Anthropic prices in LiteLLM's list, in dollars per million tokens. */
export function parseLiteLlm(list: unknown): PriceLists {
  const tables: PriceLists = { openai: {}, anthropic: {} };
  if (!list || typeof list !== 'object') return tables;
  for (const [name, entry] of Object.entries(list as Record<string, Record<string, unknown>>)) {
    const provider = entry?.litellm_provider;
    if (!NAME.test(name) || (provider !== 'openai' && provider !== 'anthropic')) continue;
    const input = perMillion(entry.input_cost_per_token);
    const output = perMillion(entry.output_cost_per_token);
    if (input === null || output === null) continue;
    const cachedInput = perMillion(entry.cache_read_input_token_cost);
    tables[provider][name] = cachedInput === null ? { input, output } : { input, output, cachedInput };
  }
  return tables;
}

/** Downloads LiteLLM's list; null when it cannot be read or has no prices. */
export async function downloadPrices(fetch: typeof globalThis.fetch = (...a) => globalThis.fetch(...a)): Promise<PriceLists | null> {
  try {
    const res = await fetch(PRICES_URL, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    const tables = parseLiteLlm(await res.json());
    return Object.keys(tables.openai).length || Object.keys(tables.anthropic).length ? tables : null;
  } catch {
    return null;
  }
}

export const PRICES_KEY = 'apiPrices';
const DAY_MS = 24 * 60 * 60 * 1000;
/** After a failed download, wait this long before trying again. */
const RETRY_MS = 60 * 60 * 1000;

export async function getPrices(): Promise<PriceTable | null> {
  const result = await browser.storage.local.get(PRICES_KEY);
  return (result[PRICES_KEY] as PriceTable | undefined) ?? null;
}

let lastFailure: number | null = null;
let pending: Promise<PriceTable | null> | null = null;

/** For tests. */
export function resetPriceState(): void {
  lastFailure = null;
  pending = null;
}

/** Downloads the prices when they are a day old (or missing); keeps the old ones if it fails. */
export function ensureFreshPrices(deps: PriceDeps, force = false): Promise<PriceTable | null> {
  pending ??= (async () => {
    const current = await getPrices();
    const now = deps.now();
    const fresh = current && now - current.checkedAt < DAY_MS && now >= current.checkedAt;
    const waiting = lastFailure !== null && now >= lastFailure && now - lastFailure < RETRY_MS;
    if (!force && (fresh || waiting)) return current;
    const lists = await deps.fetchPrices();
    if (!lists) {
      lastFailure = now;
      return current;
    }
    const table: PriceTable = { checkedAt: now, ...lists };
    await browser.storage.local.set({ [PRICES_KEY]: table });
    return table;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** What the tokens would cost through the OpenAI API, or null when the model has no known price. */
export function openAiCost(usage: TokenUsage, model: string, table: PriceTable | null): number | null {
  return apiCost(usage, table?.openai, model);
}

/** What the tokens would cost with a price list, or null when the model has no known price. */
export function apiCost(usage: TokenUsage, prices: Record<string, ModelPrice> | undefined, model: string): number | null {
  const price = prices?.[model];
  if (!price) return null;
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
  const dollars = (usage.inputTokens - cached) * price.input + cached * (price.cachedInput ?? price.input) + usage.outputTokens * price.output;
  return dollars / 1e6;
}
