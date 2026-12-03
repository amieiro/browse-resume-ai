import { describe, expect, it } from 'vitest';
import { providerLabel } from '@/providers/labels';
import { API_PROVIDERS, isApiProvider } from '@/lib/settings';

describe('providerLabel', () => {
  it('names each provider shortly', () => {
    expect(providerLabel('claude')).toBe('Claude');
    expect(providerLabel('codex')).toBe('Codex');
    expect(providerLabel('ollama')).toBe('Ollama');
    expect(providerLabel('chrome')).toBe('Chrome');
    expect(providerLabel('anthropic')).toBe('Anthropic API');
    expect(providerLabel('openai')).toBe('OpenAI API');
  });
  it('names the compatible provider by its host when known', () => {
    expect(providerLabel('compatible', 'openrouter.ai')).toBe('openrouter.ai');
    expect(providerLabel('compatible')).toBe('Compatible API');
  });
  it('tells the API providers apart', () => {
    expect(API_PROVIDERS).toEqual(['anthropic', 'openai', 'compatible']);
    expect(isApiProvider('openai')).toBe(true);
    expect(isApiProvider('claude')).toBe(false);
  });
});
