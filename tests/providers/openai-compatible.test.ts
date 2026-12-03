import { describe, expect, it, vi } from 'vitest';
import { createOpenAiProvider } from '@/providers/openai-compatible';
import { drain, fakeFetch, sse, streamResponse } from './api-fixtures';

const KEY = 'sk-openai-test-0000';
type Access = Parameters<typeof createOpenAiProvider>[1] extends infer D ? D : never;

function deps(fetch: ReturnType<typeof fakeFetch>, access: Record<string, unknown> = { openai: { key: KEY } }) {
  return { fetch: fetch as unknown as typeof globalThis.fetch, getAccess: async () => access, hasPermission: async () => true } as Access;
}

const chunk = (content: string) => sse({ choices: [{ delta: { content } }] });
const STREAM = [
  sse({ choices: [{ delta: { role: 'assistant' } }] }),
  chunk('Hello'),
  chunk(' world'),
  sse({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 300 } } }),
  'data: [DONE]\n\n',
];

describe('OpenAI provider', () => {
  it('streams the text and reports the tokens', async () => {
    const fetch = fakeFetch(streamResponse(STREAM));
    const onUsage = vi.fn();
    const chunks = await drain(createOpenAiProvider('openai', deps(fetch)).summarize('the prompt', 'gpt-6.2-sol', new AbortController().signal, onUsage));
    expect(chunks).toEqual(['Hello', ' world']);
    expect(onUsage).toHaveBeenLastCalledWith({ inputTokens: 900, outputTokens: 40, cachedInputTokens: 300 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init!.headers).toEqual({ 'content-type': 'application/json', authorization: `Bearer ${KEY}` });
    expect(JSON.parse(init!.body as string)).toEqual({
      model: 'gpt-6.2-sol',
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: 'user', content: 'the prompt' }],
    });
  });

  it('keeps the background alive while it streams', async () => {
    const stop = vi.fn();
    const keepAlive = vi.fn(() => stop);
    const fetch = fakeFetch(streamResponse(STREAM));
    await drain(createOpenAiProvider('openai', { ...deps(fetch), keepAlive }).summarize('p', 'gpt-x', new AbortController().signal));
    expect(keepAlive).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('retries once without stream_options when the server refuses it', async () => {
    const fetch = fakeFetch(
      new Response('{"error":{"message":"Unrecognized request argument supplied: stream_options"}}', { status: 400 }),
      streamResponse([chunk('Hi'), 'data: [DONE]\n\n']),
    );
    const onUsage = vi.fn();
    const chunks = await drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal, onUsage));
    expect(chunks).toEqual(['Hi']);
    expect(onUsage).not.toHaveBeenCalled();
    expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).not.toHaveProperty('stream_options');
  });

  it('also retries without stream_options when the server answers 422', async () => {
    const fetch = fakeFetch(
      new Response('{"detail":[{"loc":["body","stream_options"],"msg":"extra fields not permitted"}]}', { status: 422 }),
      streamResponse([chunk('Hi'), 'data: [DONE]\n\n']),
    );
    expect(await drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal))).toEqual(['Hi']);
  });

  it('works when the server never sends usage nor [DONE], but says it finished', async () => {
    const fetch = fakeFetch(streamResponse([chunk('A'), chunk('B'), sse({ choices: [{ delta: {}, finish_reason: 'stop' }] })]));
    const onUsage = vi.fn();
    expect(await drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal, onUsage))).toEqual(['A', 'B']);
    expect(onUsage).not.toHaveBeenCalled();
  });

  it('fails when the stream ends with neither [DONE] nor a finish reason', async () => {
    const fetch = fakeFetch(streamResponse([chunk('A'), chunk('B')]));
    await expect(drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal))).rejects.toMatchObject({ code: 'provider_failed' });
  });

  it('fails with an error sent inside the stream', async () => {
    const fetch = fakeFetch(streamResponse([chunk('A'), sse({ error: { message: 'Upstream failed' } })]));
    await expect(drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal))).rejects.toMatchObject({
      code: 'provider_failed',
      message: 'Upstream failed',
    });
  });

  it('maps a rate limit', async () => {
    const fetch = fakeFetch(new Response('{"error":{"message":"Rate limit"}}', { status: 429 }));
    await expect(drain(createOpenAiProvider('openai', deps(fetch)).summarize('p', 'gpt-x', new AbortController().signal))).rejects.toMatchObject({ code: 'api_rate_limited' });
  });
});

describe('compatible provider', () => {
  const access = { compatible: { key: '', baseUrl: 'http://localhost:1234/v1' } };

  it('is ready with an address and no key', async () => {
    expect(await createOpenAiProvider('compatible', deps(fakeFetch(), access)).checkAvailability()).toEqual({ ok: true });
  });

  it('needs an address', async () => {
    expect(await createOpenAiProvider('compatible', deps(fakeFetch(), { compatible: { key: 'k' } })).checkAvailability()).toEqual({ ok: false, code: 'api_key_missing' });
  });

  it('sends no Authorization header without a key, to its own address', async () => {
    const fetch = fakeFetch(streamResponse([chunk('ok'), 'data: [DONE]\n\n']));
    await drain(createOpenAiProvider('compatible', deps(fetch, access)).summarize('p', 'qwen3', new AbortController().signal));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://localhost:1234/v1/chat/completions');
    expect(init!.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('asks for a model before calling the server', async () => {
    const fetch = fakeFetch();
    await expect(drain(createOpenAiProvider('compatible', deps(fetch, access)).summarize('p', '', new AbortController().signal))).rejects.toMatchObject({ code: 'api_model_missing' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
