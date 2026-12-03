import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { completeApiSetup, removeApiKey, requestApiAccess, setupInBackground } from '@/lib/api-setup';
import { getApiAccess, setApiEntry } from '@/lib/api-access';
import { CATALOG_KEY, getCatalog } from '@/lib/model-catalog';
import { loadStoredSettings } from '@/lib/settings';
import type { ApiModels } from '@/providers/api-models';

const KEY = 'sk-ant-test-12345678';
let contains: ReturnType<typeof vi.fn>;
let request: ReturnType<typeof vi.fn>;
let remove: ReturnType<typeof vi.fn>;
const lister = (answer: ApiModels) => vi.fn(async () => answer);
const GRANTED = { granted: true, already: false };

beforeEach(() => {
  fakeBrowser.reset();
  vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue('en');
  contains = vi.fn(async () => false);
  request = vi.fn(async () => true);
  remove = vi.fn(async () => true);
  (fakeBrowser as any).permissions = { contains, request, remove };
});

describe('requestApiAccess', () => {
  it('asks for the API address at once, inside the click', async () => {
    const asked = requestApiAccess('anthropic', {});
    expect(request).toHaveBeenCalledWith({ origins: ['https://api.anthropic.com/*'] });
    expect(asked.origin).toBe('https://api.anthropic.com/*');
    expect(await asked.granted).toEqual({ granted: true, already: false });
  });

  it('tells when the address was allowed before', async () => {
    contains.mockResolvedValue(true);
    expect(await requestApiAccess('openai', {}).granted).toEqual({ granted: true, already: true });
  });

  it('asks for nothing with an address that cannot be used', async () => {
    const asked = requestApiAccess('compatible', { baseUrl: 'http://example.com/v1' });
    expect(asked.origin).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(await asked.granted).toEqual({ granted: false, already: false });
  });
});

describe('completeApiSetup', () => {
  it('saves nothing without the permission', async () => {
    const result = await completeApiSetup('anthropic', { key: KEY }, { granted: false, already: false }, { listModels: lister({ status: 'ok', models: [] }) });
    expect(result).toEqual({ ok: false, code: 'api_permission' });
    expect(await getApiAccess()).toEqual({});
  });

  it('saves nothing for a rejected key', async () => {
    const result = await completeApiSetup('anthropic', { key: KEY }, GRANTED, { listModels: lister({ status: 'invalid' }) });
    expect(result).toEqual({ ok: false, code: 'api_key_invalid' });
    expect(await getApiAccess()).toEqual({});
  });

  it('refuses an empty key for Anthropic and OpenAI', async () => {
    expect(await completeApiSetup('openai', { key: '  ' }, GRANTED, { listModels: lister({ status: 'ok', models: [] }) })).toEqual({ ok: false, code: 'api_key_missing' });
  });

  it('saves the key apart, switches to the provider and keeps the default model', async () => {
    const listModels = lister({ status: 'ok', models: ['claude-opus-5-5', 'claude-sonnet-5-5'], labels: { 'claude-sonnet-5-5': 'Claude Sonnet 5.5' } });
    const result = await completeApiSetup('anthropic', { key: ` ${KEY} ` }, GRANTED, { listModels });
    expect(result).toEqual({ ok: true, model: 'claude-sonnet-5-5' });
    expect(await getApiAccess()).toEqual({ anthropic: { key: KEY, requestedOrigin: true } });
    const settings = await loadStoredSettings();
    expect(settings.provider).toBe('anthropic');
    expect(settings.models.anthropic).toBe('claude-sonnet-5-5');
    expect(JSON.stringify(settings)).not.toContain(KEY);
    const catalog = await getCatalog();
    expect(catalog!.models.anthropic).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5']);
    expect(catalog!.labels!.anthropic).toEqual({ 'claude-sonnet-5-5': 'Claude Sonnet 5.5' });
    // A catalog made here is stale, so the next view still reads the local component's lists.
    expect(catalog!.checkedAt).toBe(0);
  });

  it('adds the API list to a catalog that exists, keeping its date', async () => {
    await fakeBrowser.storage.local.set({ [CATALOG_KEY]: { checkedAt: 5, versionsCheckedAt: 5, extensionVersion: '1', versions: { claude: null, codex: null }, models: { claude: ['sonnet'] } } });
    await completeApiSetup('openai', { key: 'sk-openai-1234' }, { granted: true, already: true }, { listModels: lister({ status: 'ok', models: ['gpt-6.2-sol'] }) });
    expect(await getCatalog()).toMatchObject({ checkedAt: 5, models: { claude: ['sonnet'], openai: ['gpt-6.2-sol'] } });
    expect(await getApiAccess()).toEqual({ openai: { key: 'sk-openai-1234', requestedOrigin: false } });
  });

  it('saves a compatible server without a model list, with the model typed', async () => {
    const result = await completeApiSetup('compatible', { key: '', baseUrl: 'http://localhost:1234/v1/', model: ' qwen3 ' }, GRANTED, { listModels: lister({ status: 'unavailable' }) });
    expect(result).toEqual({ ok: true, model: 'qwen3' });
    expect(await getApiAccess()).toEqual({ compatible: { key: '', baseUrl: 'http://localhost:1234/v1', requestedOrigin: true } });
    const settings = await loadStoredSettings();
    expect(settings.extraModels.compatible).toEqual(['qwen3']);
    expect(settings.models.compatible).toBe('qwen3');
  });

  it('asks for a model when a compatible server lists none', async () => {
    const result = await completeApiSetup('compatible', { key: 'k', baseUrl: 'https://x.test/v1' }, GRANTED, { listModels: lister({ status: 'unavailable' }) });
    expect(result).toEqual({ ok: false, code: 'api_model_missing' });
    expect(await getApiAccess()).toEqual({});
  });

  it('refuses a compatible address that cannot be used', async () => {
    expect(await completeApiSetup('compatible', { key: 'k', baseUrl: 'ftp://x' }, GRANTED, { listModels: lister({ status: 'ok', models: [] }) })).toEqual({ ok: false, code: 'api_base_url' });
  });
});

describe('removeApiKey', () => {
  it('removes the key, its models and the permission it asked for', async () => {
    await completeApiSetup('anthropic', { key: KEY }, GRANTED, { listModels: lister({ status: 'ok', models: ['claude-sonnet-5-5'] }) });
    await removeApiKey('anthropic');
    expect(await getApiAccess()).toEqual({});
    expect((await getCatalog())!.models.anthropic).toBeUndefined();
    expect(remove).toHaveBeenCalledWith({ origins: ['https://api.anthropic.com/*'] });
  });

  it('keeps a permission it did not ask for (a site allowed for reading)', async () => {
    await setApiEntry('compatible', { key: 'k', baseUrl: 'https://openrouter.ai/api/v1', requestedOrigin: false });
    await removeApiKey('compatible');
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps a permission another saved key still uses', async () => {
    await setApiEntry('openai', { key: 'k', requestedOrigin: true });
    await setApiEntry('compatible', { key: 'k', baseUrl: 'https://api.openai.com/v1', requestedOrigin: true });
    await removeApiKey('compatible');
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('setupInBackground', () => {
  const ok = lister({ status: 'ok', models: ['claude-sonnet-5-5'] });

  it('waits for the permission the view asked for, then saves', async () => {
    let allowed = false;
    const contains = vi.fn(async () => allowed);
    setTimeout(() => (allowed = true), 20);
    const result = await setupInBackground('anthropic', { key: KEY }, { contains, listModels: ok, intervalMs: 5, timeoutMs: 1000 });
    expect(result).toEqual({ ok: true, model: 'claude-sonnet-5-5' });
    expect(await getApiAccess()).toEqual({ anthropic: { key: KEY, requestedOrigin: true } });
  });

  it('knows when the address was allowed before', async () => {
    await setupInBackground('openai', { key: 'sk-openai-1234' }, { contains: async () => true, listModels: ok, intervalMs: 5, timeoutMs: 100 });
    expect((await getApiAccess()).openai).toEqual({ key: 'sk-openai-1234', requestedOrigin: false });
  });

  it('gives up when the permission never comes', async () => {
    const result = await setupInBackground('anthropic', { key: KEY }, { contains: async () => false, listModels: ok, intervalMs: 5, timeoutMs: 30 });
    expect(result).toEqual({ ok: false, code: 'api_permission' });
    expect(await getApiAccess()).toEqual({});
  });

  it('refuses an address that cannot be used without asking', async () => {
    const contains = vi.fn(async () => true);
    expect(await setupInBackground('compatible', { key: '', baseUrl: 'ftp://x' }, { contains, listModels: ok })).toEqual({ ok: false, code: 'api_base_url' });
    expect(contains).not.toHaveBeenCalled();
  });
});
