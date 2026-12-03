import { describe, expect, it } from 'vitest';
import { chromeOptions, chromeState, createChromeProvider } from '@/providers/chrome';
import { drain } from './api-fixtures';
import { fakeLanguageModel } from './chrome-fixtures';

describe('chromeOptions', () => {
  it('asks for text in the summary language', () => {
    expect(chromeOptions('es')).toEqual({ expectedInputs: [{ type: 'text' }], expectedOutputs: [{ type: 'text', languages: ['es'] }] });
  });
});

describe('Chrome provider availability', () => {
  it('needs the LanguageModel API', async () => {
    expect(await createChromeProvider({ lm: null }).checkAvailability({ language: 'en-US' })).toEqual({ ok: false, code: 'chrome_unsupported' });
  });

  it('refuses a language the model cannot write, without asking Chrome', async () => {
    const { lm } = fakeLanguageModel();
    expect(await createChromeProvider({ lm }).checkAvailability({ language: 'gl-ES' })).toEqual({ ok: false, code: 'chrome_language' });
    expect(lm.availability).not.toHaveBeenCalled();
  });

  it.each([
    ['unavailable', { ok: false, code: 'chrome_unsupported' }],
    ['downloadable', { ok: false, code: 'chrome_download' }],
    ['downloading', { ok: false, code: 'chrome_download' }],
    ['available', { ok: true }],
  ])('maps %s', async (state, expected) => {
    const { lm } = fakeLanguageModel({ state });
    expect(await createChromeProvider({ lm }).checkAvailability({ language: 'es-ES' })).toEqual(expected);
    expect(lm.availability).toHaveBeenCalledWith(chromeOptions('es'));
  });

  it('tells the state for the setup card', async () => {
    expect(await chromeState('gl-ES', fakeLanguageModel().lm)).toBe('language');
    expect(await chromeState('en-US', null)).toBe('unavailable');
    expect(await chromeState('en-US', fakeLanguageModel({ state: 'downloading' }).lm)).toBe('downloading');
  });
});

describe('Chrome provider summaries', () => {
  it('streams the answer and frees the session', async () => {
    const { lm, prompts, sessions } = fakeLanguageModel({ answers: [['Hello', ' world']] });
    const provider = createChromeProvider({ lm, language: () => 'fr-FR' });
    expect(await drain(provider.summarize('the prompt', 'gemini-nano', new AbortController().signal))).toEqual(['Hello', ' world']);
    expect(prompts).toEqual(['the prompt']);
    expect(lm.create).toHaveBeenCalledWith(chromeOptions('fr'));
    expect(sessions[0]!.destroyed).toBe(true);
  });

  it('turns a failure into provider_failed and still frees the session', async () => {
    const { lm, sessions } = fakeLanguageModel({ failWith: new Error('model crashed') });
    const run = drain(createChromeProvider({ lm, language: () => 'en-US' }).summarize('p', 'gemini-nano', new AbortController().signal));
    await expect(run).rejects.toMatchObject({ code: 'provider_failed', message: 'model crashed' });
    expect(sessions[0]!.destroyed).toBe(true);
  });

  it('ends quietly when aborted, freeing the session', async () => {
    const { lm, sessions } = fakeLanguageModel({ answers: [['a', 'b', 'c']] });
    const controller = new AbortController();
    const seen: string[] = [];
    for await (const chunk of createChromeProvider({ lm, language: () => 'en-US' }).summarize('p', 'gemini-nano', controller.signal)) {
      seen.push(chunk);
      controller.abort();
    }
    expect(seen).toEqual(['a']);
    expect(sessions[0]!.destroyed).toBe(true);
  });

  it('yields only the new text when Chrome streams the whole answer so far', async () => {
    const { lm } = fakeLanguageModel({ answers: [['Hel', 'Hello', 'Hello world']] });
    expect(await drain(createChromeProvider({ lm, language: () => 'en-US' }).summarize('p', 'gemini-nano', new AbortController().signal))).toEqual(['Hel', 'lo', ' world']);
  });
});
