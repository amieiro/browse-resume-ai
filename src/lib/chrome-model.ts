import { chromeLanguage } from './chrome-language';
import { chromeOptions, languageModel, type LanguageModelLike } from '@/providers/chrome';

/**
 * Downloads Chrome's built-in model, from a page: Chrome only starts the download inside a click,
 * so create() is called at once, before anything is awaited. onProgress gets 0 to 1. Resolves to
 * whether the model is ready. If the page closes, Chrome goes on downloading.
 */
export function downloadChromeModel(language: string, onProgress: (fraction: number) => void, lm: LanguageModelLike | null = languageModel()): Promise<boolean> {
  const lang = chromeLanguage(language);
  if (!lang || !lm) return Promise.resolve(false);
  let created: Promise<{ destroy(): void }>;
  try {
    created = lm.create({
      ...chromeOptions(lang),
      monitor(target: EventTarget) {
        target.addEventListener('downloadprogress', (event) => {
          const loaded = (event as Event & { loaded?: number }).loaded;
          if (typeof loaded === 'number') onProgress(loaded);
        });
      },
    });
  } catch {
    return Promise.resolve(false);
  }
  return created.then(
    (session) => {
      session.destroy();
      onProgress(1);
      return true;
    },
    () => false,
  );
}
