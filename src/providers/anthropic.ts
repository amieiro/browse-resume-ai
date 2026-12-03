import { SummaryError, type Provider, type TokenUsage } from './types';
import { availability, failure, postJson, readyEntry, resolveDeps, type ApiDeps } from './api-common';
import { readSse } from './sse';

const MAX_TOKENS = 8192;

/** Claude through the Anthropic API, with the user's key, straight from the extension. */
export function createAnthropicProvider(options?: ApiDeps): Provider {
  const deps = resolveDeps(options);
  return {
    id: 'anthropic',
    label: 'Anthropic API',
    checkAvailability: () => availability('anthropic', deps),
    async *summarize(prompt, model, signal, onUsage) {
      if (signal.aborted) return;
      const ready = await readyEntry('anthropic', deps);
      if (!('entry' in ready)) throw new SummaryError(ready.code);
      const { key } = ready.entry;
      const res = await postJson(
        deps,
        `${ready.baseUrl}/messages`,
        {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          // Required for any request that carries a browser Origin, as the extension's do.
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        { model, max_tokens: MAX_TOKENS, stream: true, messages: [{ role: 'user', content: prompt }] },
        signal,
      );
      if (!res) return;
      if (!(res instanceof Response)) failure(res.status, res.text, key);
      const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
      let reported = false;
      for await (const { data } of readSse(res.body!, signal)) {
        let event: Record<string, any>;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
          yield event.delta.text;
        } else if (event.type === 'message_start') {
          const u = event.message?.usage ?? {};
          const cached = Number(u.cache_read_input_tokens) || 0;
          usage.inputTokens = (Number(u.input_tokens) || 0) + cached + (Number(u.cache_creation_input_tokens) || 0);
          if (cached) usage.cachedInputTokens = cached;
          reported = true;
        } else if (event.type === 'message_delta' && event.usage) {
          usage.outputTokens = Number(event.usage.output_tokens) || 0;
          reported = true;
        } else if (event.type === 'error') {
          failure(500, JSON.stringify(event), key);
        }
      }
      if (reported && !signal.aborted) onUsage?.(usage);
    },
  };
}

export const anthropicProvider = createAnthropicProvider();
