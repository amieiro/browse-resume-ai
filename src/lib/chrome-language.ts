/** The languages Chrome's built-in model writes (Prompt API, Gemini Nano). */
export type ChromeLanguage = 'en' | 'es' | 'ja' | 'de' | 'fr';

const SUPPORTED = new Set<string>(['en', 'es', 'ja', 'de', 'fr']);

/**
 * The language the model would write a summary in, for a summary language code ("es-MX" → "es"),
 * or null when it cannot write that language: then the provider is not offered at all, rather than
 * writing in another language.
 */
export function chromeLanguage(code: string): ChromeLanguage | null {
  const base = code.split('-')[0]!.toLowerCase();
  return SUPPORTED.has(base) ? (base as ChromeLanguage) : null;
}
