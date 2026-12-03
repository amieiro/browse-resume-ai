import { describe, expect, it, vi } from 'vitest';
import { createAnthropicProvider } from '@/providers/anthropic';
import { SummaryError } from '@/providers/types';
import { drain, fakeFetch, sse, streamResponse } from './api-fixtures';

const KEY = 'sk-ant-test-0000';
const deps = (fetch: ReturnType<typeof fakeFetch>, extra: { key?: string | null; allowed?: boolean } = {}) => ({
  fetch: fetch as unknown as typeof globalThis.fetch,
  getAccess: async () => (extra.key === null ? {} : { anthropic: { key: extra.key ?? KEY } }),
  hasPermission: async () => extra.allowed ?? true,
});

const STREAM = [
  sse({ type: 'message_start', message: { usage: { input_tokens: 1100, cache_read_input_tokens: 100, output_tokens: 1 } } }, 'message_start'),
  sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } }, 'content_block_delta'),
  sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: ' world' } }, 'content_block_delta'),
  sse({ type: 'message_delta', usage: { output_tokens: 80 } }, 'message_delta'),
  sse({ type: 'message_stop' }, 'message_stop'),
];

describe('Anthropic provider', () => {
  it('needs a saved key', async () => {
    const fetch = fakeFetch();
    expect(await createAnthropicProvider(deps(fetch, { key: null })).checkAvailability()).toEqual({ ok: false, code: 'api_key_missing' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('needs the permission for the API address', async () => {
    expect(await createAnthropicProvider(deps(fakeFetch(), { allowed: false })).checkAvailability()).toEqual({ ok: false, code: 'api_permission' });
    expect(await createAnthropicProvider(deps(fakeFetch())).checkAvailability()).toEqual({ ok: true });
  });

  it('streams the text and reports the tokens', async () => {
    const fetch = fakeFetch(streamResponse(STREAM));
    const onUsage = vi.fn();
    const chunks = await drain(createAnthropicProvider(deps(fetch)).summarize('the prompt', 'claude-sonnet-5-5', new AbortController().signal, onUsage));
    expect(chunks).toEqual(['Hello', ' world']);
    expect(onUsage).toHaveBeenLastCalledWith({ inputTokens: 1200, outputTokens: 80, cachedInputTokens: 100 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init!.headers).toEqual({
      'content-type': 'application/json',
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(JSON.parse(init!.body as string)).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 8192,
      stream: true,
      messages: [{ role: 'user', content: 'the prompt' }],
    });
    expect(init!.signal).toBeInstanceOf(AbortSignal);
  });

  it('fails with the message of an error event', async () => {
    const fetch = fakeFetch(streamResponse([STREAM[1]!, sse({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 'error')]));
    const run = drain(createAnthropicProvider(deps(fetch)).summarize('p', 'm', new AbortController().signal));
    await expect(run).rejects.toMatchObject({ code: 'provider_failed', message: 'Overloaded' });
  });

  it('fails when the stream ends before message_stop, keeping nothing as finished', async () => {
    const fetch = fakeFetch(streamResponse(STREAM.slice(0, 3)));
    const seen: string[] = [];
    const run = (async () => {
      for await (const chunk of createAnthropicProvider(deps(fetch)).summarize('p', 'm', new AbortController().signal)) seen.push(chunk);
    })();
    await expect(run).rejects.toMatchObject({ code: 'provider_failed' });
    expect(seen).toEqual(['Hello', ' world']);
  });

  it('keeps the background alive while it streams, and lets it go after', async () => {
    const stop = vi.fn();
    const keepAlive = vi.fn(() => stop);
    const fetch = fakeFetch(streamResponse(STREAM));
    const provider = createAnthropicProvider({ ...deps(fetch), keepAlive });
    const seen: string[] = [];
    for await (const chunk of provider.summarize('p', 'm', new AbortController().signal)) {
      seen.push(chunk);
      expect(keepAlive).toHaveBeenCalledTimes(1);
      expect(stop).not.toHaveBeenCalled();
    }
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('lets the background go after a failure too', async () => {
    const stop = vi.fn();
    const provider = createAnthropicProvider({ ...deps(fakeFetch(new Response('{}', { status: 401 }))), keepAlive: () => stop });
    await expect(drain(provider.summarize('p', 'm', new AbortController().signal))).rejects.toMatchObject({ code: 'api_key_invalid' });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('maps a rejected key', async () => {
    const fetch = fakeFetch(new Response('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', { status: 401 }));
    const run = drain(createAnthropicProvider(deps(fetch)).summarize('p', 'm', new AbortController().signal));
    await expect(run).rejects.toBeInstanceOf(SummaryError);
    await expect(run).rejects.toMatchObject({ code: 'api_key_invalid' });
  });

  it('calls a network failure unreachable', async () => {
    const fetch = fakeFetch(new TypeError('Failed to fetch'));
    await expect(drain(createAnthropicProvider(deps(fetch)).summarize('p', 'm', new AbortController().signal))).rejects.toMatchObject({ code: 'api_unreachable' });
  });

  it('ends quietly when aborted after the first chunk', async () => {
    const controller = new AbortController();
    const fetch = fakeFetch(streamResponse(STREAM));
    const seen: string[] = [];
    for await (const chunk of createAnthropicProvider(deps(fetch)).summarize('p', 'm', controller.signal)) {
      seen.push(chunk);
      controller.abort();
    }
    expect(seen).toEqual(['Hello']);
  });

  it('ends quietly when aborted before the answer arrives', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    const provider = createAnthropicProvider({ ...deps(fakeFetch()), fetch: fetch as unknown as typeof globalThis.fetch });
    expect(await drain(provider.summarize('p', 'm', controller.signal))).toEqual([]);
  });
});
