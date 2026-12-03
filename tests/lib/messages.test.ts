import { describe, expect, it } from 'vitest';
import { isApiSetupRequest } from '@/lib/messages';

describe('isApiSetupRequest', () => {
  it('accepts a setup request', () => {
    expect(isApiSetupRequest({ type: 'api-setup', id: 'anthropic', input: { key: 'k' }, tabId: 3 })).toBe(true);
    expect(isApiSetupRequest({ type: 'api-setup', id: 'compatible', input: { key: '', baseUrl: 'http://localhost:1/v1', model: 'm' } })).toBe(true);
  });
  it('refuses anything else', () => {
    expect(isApiSetupRequest(null)).toBe(false);
    expect(isApiSetupRequest({ type: 'api-setup', id: 'claude', input: { key: 'k' } })).toBe(false);
    expect(isApiSetupRequest({ type: 'api-setup', id: 'openai', input: {} })).toBe(false);
    expect(isApiSetupRequest({ type: 'api-setup', id: 'openai', input: { key: 'k', model: 3 } })).toBe(false);
    expect(isApiSetupRequest({ type: 'api-setup', id: 'openai', input: { key: 'k' }, tabId: 'x' })).toBe(false);
  });
});
