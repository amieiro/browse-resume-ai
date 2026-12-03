import type { ProviderId } from '@/lib/settings';

const SHORT: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  ollama: 'Ollama',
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
