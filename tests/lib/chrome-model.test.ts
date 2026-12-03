import { describe, expect, it, vi } from 'vitest';
import { downloadChromeModel } from '@/lib/chrome-model';
import { chromeOptions } from '@/providers/chrome';

function lmWith(events: number[], fail = false) {
  const destroy = vi.fn();
  const lm = {
    availability: vi.fn(async () => 'downloadable'),
    create: vi.fn((options: { monitor?: (m: EventTarget) => void }) => {
      const target = new EventTarget();
      options.monitor?.(target);
      return (async () => {
        for (const loaded of events) target.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded }));
        if (fail) throw new Error('no space');
        return { destroy, promptStreaming: vi.fn() };
      })();
    }),
  };
  return { lm, destroy };
}

describe('downloadChromeModel', () => {
  it('starts the download at once, inside the click, and reports progress', async () => {
    const { lm, destroy } = lmWith([0, 0.5, 1]);
    const progress: number[] = [];
    const done = downloadChromeModel('de-DE', (f) => progress.push(f), lm as never);
    expect(lm.create).toHaveBeenCalledTimes(1);
    expect(lm.create.mock.calls[0]![0]).toMatchObject(chromeOptions('de'));
    expect(await done).toBe(true);
    expect(progress).toEqual([0, 0.5, 1, 1]);
    expect(destroy).toHaveBeenCalled();
  });

  it('is false when the download fails', async () => {
    expect(await downloadChromeModel('en-US', () => {}, lmWith([0.1], true).lm as never)).toBe(false);
  });

  it('asks nothing for a language the model cannot write, or without the API', async () => {
    const { lm } = lmWith([]);
    expect(await downloadChromeModel('gl-ES', () => {}, lm as never)).toBe(false);
    expect(lm.create).not.toHaveBeenCalled();
    expect(await downloadChromeModel('en-US', () => {}, null)).toBe(false);
  });
});
