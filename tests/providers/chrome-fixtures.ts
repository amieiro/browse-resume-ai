import { vi } from 'vitest';

/** A stand-in for Chrome's LanguageModel: `chunks` are what each prompt streams, in order. */
export function fakeLanguageModel(
  opts: { state?: string; answers?: string[][]; answer?: (prompt: string) => string[]; quota?: number; measure?: (text: string) => number; failWith?: Error } = {},
) {
  const prompts: string[] = [];
  const sessions: { destroyed: boolean }[] = [];
  const answers = [...(opts.answers ?? [['Hello', ' world']])];
  const lm = {
    availability: vi.fn(async (_o?: unknown) => opts.state ?? 'available'),
    create: vi.fn(async (_o?: unknown) => {
      const session = {
        destroyed: false,
        inputQuota: opts.quota ?? 100_000,
        // Like Chrome: a destroyed session refuses everything.
        measureInputUsage: vi.fn(async (text: string) => {
          if (session.destroyed) throw new DOMException('The session was destroyed.', 'InvalidStateError');
          return (opts.measure ?? ((t: string) => Math.ceil(t.length / 4)))(text);
        }),
        promptStreaming: vi.fn((text: string, { signal }: { signal?: AbortSignal } = {}): ReadableStream<string> => {
          if (session.destroyed) throw new DOMException('The session was destroyed.', 'InvalidStateError');
          prompts.push(text);
          const parts = opts.answer ? opts.answer(text) : (answers.shift() ?? ['notes']);
          return new ReadableStream<string>({
            async start(controller) {
              for (const part of parts) {
                if (signal?.aborted) break;
                await Promise.resolve();
                if (opts.failWith) {
                  controller.error(opts.failWith);
                  return;
                }
                controller.enqueue(part);
              }
              controller.close();
            },
          });
        }),
        destroy() {
          session.destroyed = true;
        },
      };
      sessions.push(session);
      return session;
    }),
  };
  return { lm, prompts, sessions };
}
