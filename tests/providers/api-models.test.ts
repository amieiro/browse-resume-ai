import { describe, expect, it } from 'vitest';
import { listApiModels } from '@/providers/api-models';
import { fakeFetch } from './api-fixtures';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const run = (id: 'anthropic' | 'openai' | 'compatible', fetch: ReturnType<typeof fakeFetch>, entry = { key: 'sk-test-1234', baseUrl: 'https://openrouter.ai/api/v1' }) =>
  listApiModels(id, entry, { fetch: fetch as unknown as typeof globalThis.fetch });

describe('listApiModels', () => {
  it('reads Anthropic models with their names', async () => {
    const fetch = fakeFetch(json({ data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }] }));
    expect(await run('anthropic', fetch)).toEqual({
      status: 'ok',
      models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
      labels: { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5' },
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/models?limit=100');
    expect(init!.headers).toEqual({ 'x-api-key': 'sk-test-1234', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
  });

  it('keeps only OpenAI chat models, newest first', async () => {
    const ids = ['gpt-4o-audio-preview', 'text-embedding-3-large', 'gpt-image-1', 'tts-1', 'gpt-4o-realtime', 'gpt-4o-search-preview', 'gpt-4o-transcribe', 'chatgpt-4o-latest', 'o5-mini', 'gpt-6.2-sol', 'davinci-002', 'omni-moderation-latest'];
    const fetch = fakeFetch(json({ data: ids.map((id, i) => ({ id, created: i })) }));
    expect(await run('openai', fetch)).toEqual({ status: 'ok', models: ['gpt-6.2-sol', 'o5-mini', 'chatgpt-4o-latest'] });
    expect(fetch.mock.calls[0]![0]).toBe('https://api.openai.com/v1/models');
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({ authorization: 'Bearer sk-test-1234' });
  });

  it('takes every model of a compatible server, from its address', async () => {
    const fetch = fakeFetch(json({ data: [{ id: 'anthropic/claude-sonnet-5-5' }, { id: 'qwen/qwen3-embedding' }] }));
    expect(await run('compatible', fetch)).toEqual({ status: 'ok', models: ['anthropic/claude-sonnet-5-5', 'qwen/qwen3-embedding'] });
    expect(fetch.mock.calls[0]![0]).toBe('https://openrouter.ai/api/v1/models');
  });

  it('sends no key to a compatible server that has none', async () => {
    const fetch = fakeFetch(json({ data: [] }));
    await run('compatible', fetch, { key: '', baseUrl: 'http://localhost:1234/v1' });
    expect(fetch.mock.calls[0]![1]!.headers).toEqual({});
  });

  it.each([401, 403])('calls the key invalid on %i', async (status) => {
    expect(await run('openai', fakeFetch(json({ error: {} }, status)))).toEqual({ status: 'invalid' });
  });

  it('is unavailable on 404, a network failure or an odd answer', async () => {
    expect(await run('compatible', fakeFetch(json({}, 404)))).toEqual({ status: 'unavailable' });
    expect(await run('compatible', fakeFetch(new TypeError('Failed to fetch')))).toEqual({ status: 'unavailable' });
    expect(await run('compatible', fakeFetch(new Response('<html>', { status: 200 })))).toEqual({ status: 'unavailable' });
  });
});
