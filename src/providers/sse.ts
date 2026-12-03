/** One server-sent event: its name when it has one, and its data lines joined. */
export interface SseEvent {
  event?: string;
  data: string;
}

/**
 * Reads server-sent events from a response body. Chunks may end anywhere, even inside a
 * character. Ends quietly when the signal aborts.
 */
export async function* readSse(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | undefined;
  let data: string[] = [];
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) onAbort();

  function* lines(text: string, final: boolean): Generator<SseEvent> {
    buffer += text;
    // A CRLF cut between chunks: keep the \r until the next chunk says whether \n follows.
    const held = !final && buffer.endsWith('\r');
    if (held) buffer = buffer.slice(0, -1);
    const parts = buffer.split(/\r\n|\r|\n/);
    buffer = final ? '' : parts.pop()!;
    if (held) buffer += '\r';
    if (final && parts[parts.length - 1] !== '') parts.push('');
    for (const line of parts) {
      if (line === '') {
        if (data.length) yield { ...(event ? { event } : {}), data: data.join('\n') };
        event = undefined;
        data = [];
      } else if (line.startsWith(':')) continue;
      else {
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'data') data.push(value);
        else if (field === 'event') event = value;
      }
    }
  }

  try {
    while (!signal.aborted) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal.aborted) return;
        throw error;
      }
      if (chunk.done) {
        yield* lines(decoder.decode(), true);
        return;
      }
      for (const e of lines(decoder.decode(chunk.value, { stream: true }), false)) {
        if (signal.aborted) return;
        yield e;
      }
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock?.();
  }
}
