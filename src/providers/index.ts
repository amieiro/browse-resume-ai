import type { ProviderId } from '@/lib/settings';
import { claudeProvider } from './claude';
import { codexProvider } from './codex';
import { ollamaProvider } from './ollama';
import { anthropicProvider } from './anthropic';
import { compatibleProvider, openaiProvider } from './openai-compatible';
import type { Provider } from './types';

export const PROVIDERS: Provider[] = [claudeProvider, codexProvider, ollamaProvider, anthropicProvider, openaiProvider, compatibleProvider];

export function getProvider(id: ProviderId): Provider {
  const provider = PROVIDERS.find((p) => p.id === id);
  if (!provider) throw new Error(`Unknown provider: ${id}`);
  return provider;
}
