import { describe, expect, it } from 'vitest';
import { apiError, networkError } from '@/providers/api-errors';

const KEY = 'sk-secret-1234567890';

describe('apiError', () => {
  it.each([
    [401, '', 'api_key_invalid'],
    [403, '', 'api_key_invalid'],
    [404, '', 'api_model_missing'],
    [400, '{"error":{"code":"model_not_found"}}', 'api_model_missing'],
    [400, '{"error":{"message":"The model x does not exist"}}', 'api_model_missing'],
    [429, '', 'api_rate_limited'],
    [402, '', 'api_rate_limited'],
    [500, '{"error":{"message":"boom"}}', 'provider_failed'],
  ])('maps HTTP %i to %s', (status, body, code) => {
    expect(apiError(status, body, KEY).code).toBe(code);
  });

  it('keeps the provider message as the detail', () => {
    expect(apiError(500, '{"error":{"message":"boom"}}', KEY).message).toBe('boom');
    expect(apiError(500, '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', KEY).message).toBe('Overloaded');
  });

  it('never carries the key', () => {
    const error = apiError(500, `{"error":{"message":"bad header Bearer ${KEY}"}}`, KEY);
    expect(error.message).not.toContain(KEY);
    expect(error.message).toContain('…');
  });

  it('leaves the message alone for a key too short to be secret (local servers)', () => {
    expect(apiError(500, '{"error":{"message":"model x not loaded"}}', 'x').message).toBe('model x not loaded');
  });

  it('shortens a long body that is not JSON', () => {
    expect(apiError(502, '<html>' + 'x'.repeat(1000), KEY).message.length).toBeLessThanOrEqual(300);
  });
});

describe('networkError', () => {
  it('calls a failed fetch unreachable', () => {
    expect(networkError(new TypeError('Failed to fetch')).code).toBe('api_unreachable');
  });
  it('rethrows an abort untouched', () => {
    const abort = new DOMException('aborted', 'AbortError');
    expect(() => networkError(abort)).toThrow(abort);
  });
});
