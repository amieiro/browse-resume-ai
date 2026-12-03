import { describe, expect, it, vi } from 'vitest';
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

  it('passes every streamed piece as it is, even one that repeats the text so far', async () => {
    const { lm } = fakeLanguageModel({ answers: [['No', 'No', ' more']] });
    expect(await drain(createChromeProvider({ lm, language: () => 'en-US' }).summarize('p', 'gemini-nano', new AbortController().signal))).toEqual(['No', 'No', ' more']);
  });
});

describe('Chrome provider, long pages', () => {
  const article = (text: string) => ({ title: 'The title', url: 'https://e.com/a', text, truncated: false });
  // A prompt is the article text between markers; one "token" per 4 characters.
  const prompt = (a: { title: string; text: string }) => `Summarize.\nTitle: ${a.title}\n<<<\n${a.text}\n>>>`;
  const paragraphs = (n: number, size = 400) => Array.from({ length: n }, (_, i) => `${String(i).padStart(3, '0')} ${'w'.repeat(size)}`).join('\n\n');

  it('sends a page that fits as one prompt', async () => {
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, answers: [['Short summary']] });
    const job = { kind: 'summary' as const, article: article('A short page.'), prompt, language: 'en-US' };
    expect(await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal))).toEqual(['Short summary']);
    expect(prompts).toEqual([prompt(job.article)]);
  });

  it('summarizes a long page in parts, then the notes, keeping the title', async () => {
    const text = paragraphs(8); // ~3,200 characters, ~800 tokens: over 75% of 1,000
    let note = 0;
    const answer = (p: string) => (p.includes('concise notes') ? [`- note ${note++}`] : ['Final summary']);
    const { lm, prompts, sessions } = fakeLanguageModel({ quota: 1000, answer });
    const onNotes = vi.fn();
    const job = { kind: 'summary' as const, article: article(text), prompt, language: 'es-ES', onNotes };
    const out = await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    const notesPrompts = prompts.slice(0, -1);
    expect(notesPrompts.length).toBeGreaterThan(1);
    expect(notesPrompts.every((p) => p.includes('Spanish'))).toBe(true);
    const final = prompts.at(-1)!;
    expect(final).toContain('Title: The title');
    expect(final).toContain('- note 0');
    expect(out).toEqual(['Final summary']);
    expect(onNotes).toHaveBeenCalledWith(expect.arrayContaining(['- note 0']));
    expect(sessions.every((s) => s.destroyed)).toBe(true);
  });

  it('takes the notes through a second round when they are still too long, then cuts', async () => {
    const text = paragraphs(8);
    const longNote = 'n'.repeat(1500);
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, answers: Array.from({ length: 30 }, () => [longNote]) });
    const job = { kind: 'summary' as const, article: article(text), prompt, language: 'en-US' };
    await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    const final = prompts.at(-1)!;
    expect(Math.ceil(final.length / 4)).toBeLessThanOrEqual(750);
  });

  it('stops sending parts when aborted', async () => {
    const controller = new AbortController();
    const { lm } = fakeLanguageModel({ quota: 1000, answers: Array.from({ length: 20 }, () => ['- note']) });
    lm.create.mockImplementationOnce(async () => {
      controller.abort();
      return { inputQuota: 1000, measureInputUsage: async (t: string) => Math.ceil(t.length / 4), promptStreaming: () => new ReadableStream({ start: (c) => c.close() }), destroy() {} } as never;
    });
    const job = { kind: 'summary' as const, article: article(paragraphs(8)), prompt, language: 'en-US' };
    expect(await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', controller.signal))).toEqual([]);
    expect(lm.create).toHaveBeenCalledTimes(1);
  });

  it('falls back to parts when Chrome says the prompt is too long', async () => {
    const quotaError = Object.assign(new Error('too long'), { name: 'QuotaExceededError' });
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, measure: () => 10, answer: (p) => (p.includes('concise notes') ? ['- note'] : ['Final']) });
    let created = 0;
    const realCreate = lm.create.getMockImplementation()!;
    lm.create.mockImplementation(async (o) => {
      const session = await realCreate(o);
      // The first session only measures; the second gets the whole page and is refused.
      if (++created === 2) {
        session.promptStreaming.mockImplementation(() => {
          throw quotaError;
        });
      }
      return session;
    });
    const job = { kind: 'summary' as const, article: article('Some text.'), prompt, language: 'en-US' };
    expect(await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal))).toEqual(['Final']);
    expect(prompts.at(-1)).toContain('- note');
  });

  it('answers a long question from the notes when there are some', async () => {
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, answers: [['Answer']] });
    const job = { kind: 'question' as const, article: article(paragraphs(8)), prompt, language: 'en-US', notes: ['- the notes'] };
    expect(await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal))).toEqual(['Answer']);
    expect(prompts).toEqual([prompt({ title: 'The title', text: '- the notes' })]);
  });

  it('cuts the page for a long question without notes', async () => {
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, answers: [['Answer']] });
    const job = { kind: 'question' as const, article: article(paragraphs(8)), prompt, language: 'en-US' };
    await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    expect(prompts).toHaveLength(1);
    expect(Math.ceil(prompts[0]!.length / 4)).toBeLessThanOrEqual(750);
    expect(prompts[0]).toContain('000 www');
  });

  it('splits again a part that is denser than the page on average', async () => {
    // Paragraphs of "x" cost 1 token per character; the rest 1 per 8.
    const measure = (t: string) => Math.ceil((t.match(/x/g)?.length ?? 0) + t.replace(/x/g, '').length / 8);
    const text = [paragraphs(20, 400), 'x '.repeat(700).trim(), paragraphs(20, 400)].join('\n\n');
    const { lm, prompts } = fakeLanguageModel({
      quota: 1000,
      measure,
      answer: (p) => (p.includes('concise notes') ? ['- note'] : ['Final']),
    });
    const job = { kind: 'summary' as const, article: article(text), prompt, language: 'en-US' };
    expect(await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal))).toEqual(['Final']);
    const sent = prompts.filter((p) => p.includes('concise notes')).map(measure);
    expect(Math.max(...sent)).toBeLessThanOrEqual(750);
  });

  it('never shows Chrome\'s raw "too long" error', async () => {
    const quotaError = Object.assign(new Error('QuotaExceededError: input too large'), { name: 'QuotaExceededError' });
    const { lm } = fakeLanguageModel({ quota: 1000, measure: () => 10 });
    const realCreate = lm.create.getMockImplementation()!;
    lm.create.mockImplementation(async (o) => {
      const session = await realCreate(o);
      session.promptStreaming.mockImplementation(() => {
        throw quotaError;
      });
      return session;
    });
    const job = { kind: 'question' as const, article: article('Text.'), prompt, language: 'en-US' };
    const run = drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    await expect(run).rejects.toMatchObject({ code: 'provider_failed' });
    await expect(run).rejects.not.toMatchObject({ message: expect.stringContaining('QuotaExceeded') });
  });

  it('cuts the page as far as needed for it to fit', async () => {
    // Measuring is unreliable: twice the characters count.
    const { lm, prompts } = fakeLanguageModel({ quota: 1000, measure: (t) => Math.ceil(t.length / 2), answer: () => ['Answer'] });
    const job = { kind: 'question' as const, article: article(paragraphs(30)), prompt, language: 'en-US' };
    await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    expect(Math.ceil(prompts[0]!.length / 2)).toBeLessThanOrEqual(750);
  });

  it('estimates the size of a huge page from a sample, not the whole text', async () => {
    const text = paragraphs(200);
    const measured: number[] = [];
    const { lm } = fakeLanguageModel({
      quota: 1000,
      measure: (t) => {
        measured.push(t.length);
        return Math.ceil(t.length / 4);
      },
      answer: (p) => (p.includes('concise notes') ? ['- n'] : ['Final']),
    });
    const job = { kind: 'summary' as const, article: article(text), prompt, language: 'en-US' };
    await drain(createChromeProvider({ lm }).summarizeLong!(job, 'gemini-nano', new AbortController().signal));
    expect(Math.max(...measured.filter((n) => n !== prompt(job.article).length))).toBeLessThan(text.length);
  });
});
