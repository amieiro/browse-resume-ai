import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageKey, panelAfterLoad, type PanelAfterLoadDeps } from '@/lib/panel-pages';

describe('pageKey', () => {
  it('leaves the anchor out', () => {
    expect(pageKey('https://e.com/a?b=1#section')).toBe('https://e.com/a?b=1');
    expect(pageKey('https://e.com/a')).toBe('https://e.com/a');
  });
  it('is null for something that is not an address', () => {
    expect(pageKey('nope')).toBeNull();
  });
});

describe('panelAfterLoad', () => {
  let deps: {
    enabled: ReturnType<typeof vi.fn>;
    pageOf: ReturnType<typeof vi.fn>;
    readUrl: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };
  beforeEach(() => {
    deps = {
      enabled: vi.fn(async () => true),
      pageOf: vi.fn(async () => 'https://e.com/a'),
      readUrl: vi.fn(async () => 'https://e.com/a#other'),
      close: vi.fn(async () => {}),
    };
  });

  it('keeps the panel on the same page: an anchor or a reload', async () => {
    await panelAfterLoad(7, deps as unknown as PanelAfterLoadDeps);
    expect(deps.close).not.toHaveBeenCalled();
  });

  it('closes it when the tab went to another page', async () => {
    deps.readUrl.mockResolvedValue('https://e.com/b');
    await panelAfterLoad(7, deps as unknown as PanelAfterLoadDeps);
    expect(deps.close).toHaveBeenCalledWith(7);
  });

  it('closes it when the page can no longer be read (another site)', async () => {
    deps.readUrl.mockResolvedValue(null);
    await panelAfterLoad(7, deps as unknown as PanelAfterLoadDeps);
    expect(deps.close).toHaveBeenCalledWith(7);
  });

  it('does nothing for a tab without a panel, or with the setting off', async () => {
    deps.pageOf.mockResolvedValue(null);
    await panelAfterLoad(7, deps as unknown as PanelAfterLoadDeps);
    deps.pageOf.mockResolvedValue('https://e.com/a');
    deps.enabled.mockResolvedValue(false);
    deps.readUrl.mockResolvedValue('https://e.com/b');
    await panelAfterLoad(7, deps as unknown as PanelAfterLoadDeps);
    expect(deps.close).not.toHaveBeenCalled();
  });
});
