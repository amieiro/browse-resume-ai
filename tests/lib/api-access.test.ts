import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { baseUrlOf, getApiAccess, keyTail, normalizeBaseUrl, originPattern, removeApiEntry, setApiEntry, usableApiProviders } from '@/lib/api-access';

describe('normalizeBaseUrl', () => {
  it('drops the trailing slash', () => {
    expect(normalizeBaseUrl(' https://openrouter.ai/api/v1/ ')).toBe('https://openrouter.ai/api/v1');
  });
  it('accepts http only for this computer', () => {
    expect(normalizeBaseUrl('http://localhost:1234/v1')).toBe('http://localhost:1234/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:8080/v1')).toBe('http://127.0.0.1:8080/v1');
    expect(normalizeBaseUrl('http://[::1]:8080/v1')).toBe('http://[::1]:8080/v1');
    expect(normalizeBaseUrl('http://example.com/v1')).toBeNull();
  });
  it('refuses other schemes and non-URLs', () => {
    expect(normalizeBaseUrl('ftp://x/v1')).toBeNull();
    expect(normalizeBaseUrl('not a url')).toBeNull();
    expect(normalizeBaseUrl('')).toBeNull();
  });
  it('refuses a URL carrying credentials, a query or a fragment', () => {
    expect(normalizeBaseUrl('https://user:pw@x.com/v1')).toBeNull();
    expect(normalizeBaseUrl('https://x.com/v1?a=1')).toBeNull();
    expect(normalizeBaseUrl('https://x.com/v1#a')).toBeNull();
  });
});

describe('baseUrlOf and originPattern', () => {
  it('has fixed addresses for Anthropic and OpenAI', () => {
    expect(baseUrlOf('anthropic')).toBe('https://api.anthropic.com/v1');
    expect(baseUrlOf('openai')).toBe('https://api.openai.com/v1');
  });
  it('takes the compatible address from the entry', () => {
    expect(baseUrlOf('compatible', { key: '', baseUrl: 'https://openrouter.ai/api/v1' })).toBe('https://openrouter.ai/api/v1');
    expect(baseUrlOf('compatible')).toBeNull();
  });
  it('builds the permission pattern without the port', () => {
    expect(originPattern('http://localhost:1234/v1')).toBe('http://localhost/*');
    expect(originPattern('https://api.anthropic.com/v1')).toBe('https://api.anthropic.com/*');
  });
});

describe('keyTail', () => {
  it('shows the last four characters of a long key', () => {
    expect(keyTail('sk-ant-abcdefgh1234')).toBe('1234');
  });
  it('shows nothing of a short key', () => {
    expect(keyTail('abc1234')).toBe('');
  });
});

describe('storage', () => {
  beforeEach(() => fakeBrowser.reset());

  it('keeps the keys apart from the settings', async () => {
    await setApiEntry('anthropic', { key: 'sk-ant-1', requestedOrigin: true });
    expect(await getApiAccess()).toEqual({ anthropic: { key: 'sk-ant-1', requestedOrigin: true } });
    const all = await fakeBrowser.storage.local.get(null);
    expect(Object.keys(all)).toEqual(['apiAccess']);
  });

  it('removes one entry and returns it', async () => {
    await setApiEntry('anthropic', { key: 'a' });
    await setApiEntry('openai', { key: 'b' });
    expect(await removeApiEntry('anthropic')).toEqual({ key: 'a' });
    expect(await getApiAccess()).toEqual({ openai: { key: 'b' } });
  });

  it('is empty when nothing is stored', async () => {
    expect(await getApiAccess()).toEqual({});
  });
});

describe('usableApiProviders', () => {
  it('lists the saved keys whose address is still allowed', async () => {
    const access = { anthropic: { key: 'k1' }, compatible: { key: '', baseUrl: 'http://localhost:1234/v1' }, openai: { key: 'k2' } };
    const contains = async (pattern: string) => pattern !== 'https://api.openai.com/*';
    expect(await usableApiProviders(access, contains)).toEqual(['anthropic', 'compatible']);
  });
});
