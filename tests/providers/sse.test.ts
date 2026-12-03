import { describe, expect, it } from 'vitest';
import { readSse } from '@/providers/sse';

function stream(parts: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(typeof part === 'string' ? encoder.encode(part) : part);
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>, signal = new AbortController().signal) {
  const events = [];
  for await (const event of readSse(body, signal)) events.push(event);
  return events;
}

describe('readSse', () => {
  it('reads events split anywhere, even inside a character', async () => {
    const bytes = new TextEncoder().encode('event: a\ndata: café\n\ndata: two\n\n');
    const cut = bytes.indexOf(0xa9); // second byte of "é"
    const events = await collect(stream([bytes.slice(0, 5), bytes.slice(5, cut), bytes.slice(cut)]));
    expect(events).toEqual([{ event: 'a', data: 'café' }, { data: 'two' }]);
  });

  it('accepts CRLF lines, skips comments and joins multi-line data', async () => {
    const events = await collect(stream([': ping\r\n\r\ndata: one\r\ndata: two\r\n\r\n']));
    expect(events).toEqual([{ data: 'one\ntwo' }]);
  });

  it('reads a CRLF cut between its two characters as one line end', async () => {
    const events = await collect(stream(['event: a\r', '\ndata: one\r', '\ndata: two\r\n\r\n']));
    expect(events).toEqual([{ event: 'a', data: 'one\ntwo' }]);
  });

  it('cancels the body when the signal aborted before reading started', async () => {
    const controller = new AbortController();
    controller.abort();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ pull() {}, cancel: () => void (cancelled = true) });
    expect(await collect(body, controller.signal)).toEqual([]);
    expect(cancelled).toBe(true);
  });

  it('gives a last event that has no blank line after it', async () => {
    expect(await collect(stream(['data: end']))).toEqual([{ data: 'end' }]);
  });

  it('ends quietly when aborted mid-stream', async () => {
    const controller = new AbortController();
    let pull = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pull++;
        c.enqueue(new TextEncoder().encode(`data: ${pull}\n\n`));
      },
    });
    const seen: string[] = [];
    for await (const event of readSse(body, controller.signal)) {
      seen.push(event.data);
      if (seen.length === 2) controller.abort();
    }
    expect(seen).toEqual(['1', '2']);
  });
});
