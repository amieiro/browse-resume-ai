import { SummaryError, type Provider, type TokenUsage } from './types';
import { availability, failure, postJson, readyEntry, resolveDeps, type ApiDeps } from './api-common';
import { readSse } from './sse';

/**
 * The OpenAI API, or any server that speaks its Chat Completions format (OpenRouter, Gemini,
 * Mistral, Groq, LM Studio…) at the address the user saved.
 */
export function createOpenAiProvider(id: 'openai' | 'compatible', options?: ApiDeps): Provider {
  const deps = resolveDeps(options);
  return {
    id,
    label: id === 'openai' ? 'OpenAI API' : 'Compatible API',
    checkAvailability: () => availability(id, deps),
    async *summarize(prompt, model, signal, onUsage) {
      if (signal.aborted) return;
      if (!model) throw new SummaryError('api_model_missing');
      const ready = await readyEntry(id, deps);
      if (!('entry' in ready)) throw new SummaryError(ready.code);
      const { key } = ready.entry;
      const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
      const body = { model, stream: true, stream_options: { include_usage: true }, messages: [{ role: 'user', content: prompt }] };
      let res = await postJson(deps, `${ready.baseUrl}/chat/completions`, headers, body, signal);
      // Some compatible servers refuse stream_options: ask again without it (no token counts then).
      if (res && !(res instanceof Response) && res.status === 400 && res.text.includes('stream_options')) {
        const { stream_options: _, ...plain } = body;
        res = await postJson(deps, `${ready.baseUrl}/chat/completions`, headers, plain, signal);
      }
      if (!res) return;
      if (!(res instanceof Response)) failure(res.status, res.text, key);
      let usage: TokenUsage | null = null;
      for await (const { data } of readSse(res.body!, signal)) {
        if (data === '[DONE]') break;
        let event: Record<string, any>;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        if (event.error) failure(500, JSON.stringify(event), key);
        const text = event.choices?.[0]?.delta?.content;
        if (typeof text === 'string' && text) yield text;
        const u = event.usage;
        if (u && typeof u.prompt_tokens === 'number') {
          usage = { inputTokens: u.prompt_tokens, outputTokens: Number(u.completion_tokens) || 0 };
          const cached = Number(u.prompt_tokens_details?.cached_tokens) || 0;
          if (cached) usage.cachedInputTokens = cached;
        }
      }
      if (usage && !signal.aborted) onUsage?.(usage);
    },
  };
}

export const openaiProvider = createOpenAiProvider('openai');
export const compatibleProvider = createOpenAiProvider('compatible');
