import type { ProviderId } from '@/lib/settings';

const SHORT: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  ollama: 'Ollama',
  chrome: 'Chrome',
  anthropic: 'Anthropic API',
  openai: 'OpenAI API',
  compatible: 'Compatible API',
};

/**
 * The short name of a provider, for the toolbar, the history and the usage totals. The compatible
 * provider is named by its server's host ("openrouter.ai") when it is known.
 */
export function providerLabel(id: ProviderId, compatibleHost?: string): string {
  if (id === 'compatible' && compatibleHost) return compatibleHost;
  return SHORT[id] ?? id;
}

const LONG: Partial<Record<ProviderId, string>> = {
  claude: 'Claude (Claude Code)',
  codex: 'Codex (ChatGPT)',
  ollama: 'Ollama (local models)',
  chrome: 'Chrome (on this device)',
};

/** The name of a provider that runs through the local component, with what it runs. */
export function localProviderLabel(id: ProviderId): string {
  return LONG[id] ?? providerLabel(id);
}
