import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setMessages, setWindows } from '@/lib/i18n';
import { createSetupCard } from '@/ui/setup-card';

let deps: { onUse: ReturnType<typeof vi.fn>; onSaveKey: ReturnType<typeof vi.fn>; onOpenGuide: ReturnType<typeof vi.fn>; onDownloadChrome: ReturnType<typeof vi.fn> };
const flush = () => new Promise((r) => setTimeout(r, 0));

function make() {
  const card = createSetupCard(deps as never);
  document.body.replaceChildren(card.element);
  return card;
}
const q = <T extends HTMLElement>(name: string) => document.querySelector<T>(`[name="${name}"]`)!;

beforeEach(() => {
  setMessages(new Proxy({}, { get: (_t, key) => `[${String(key)}]` }));
  deps = { onUse: vi.fn(), onSaveKey: vi.fn(async () => ({ ok: true })), onOpenGuide: vi.fn(), onDownloadChrome: vi.fn(async () => true) };
});

describe('setup card', () => {
  it('offers first what already works: a saved key', () => {
    make().setReady(['anthropic']);
    const use = q<HTMLButtonElement>('use-anthropic');
    expect(use.textContent).toBe('[setup_use_key]');
    use.click();
    expect(deps.onUse).toHaveBeenCalledWith('anthropic');
  });

  it('offers a working local provider', () => {
    make().setReady(['claude']);
    expect(q('use-claude').textContent).toBe('[setup_use]');
  });

  it('names the provider in the button', () => {
    setMessages({ setup_use: 'Use {provider}', setup_use_key: 'Use your {provider} key' });
    make().setReady(['claude', 'openai']);
    expect(q('use-claude').textContent).toBe('Use Claude (Claude Code)');
    expect(q('use-openai').textContent).toBe('Use your OpenAI API key');
  });

  it('has nothing to offer when nothing is ready', () => {
    make().setReady([]);
    expect(document.querySelector('[name^="use-"]')).toBeNull();
  });

  it('shows the install command and opens the guide', () => {
    setMessages({ setup_subscription_help: 'In its folder, run: ./native-host/install.sh' });
    setWindows(false);
    make();
    expect(document.body.textContent).toContain('./native-host/install.sh');
    q<HTMLButtonElement>('setup-guide').click();
    expect(deps.onOpenGuide).toHaveBeenCalled();
  });

  it('asks for the address and model only for a compatible server', () => {
    make();
    expect(q('setup-baseurl').hidden).toBe(true);
    expect(q('setup-model').hidden).toBe(true);
    const service = q<HTMLSelectElement>('setup-service');
    expect([...service.options].map((o) => o.value)).toEqual(['anthropic', 'openai', 'compatible']);
    service.value = 'compatible';
    service.dispatchEvent(new Event('change'));
    expect(q('setup-baseurl').hidden).toBe(false);
    expect(q('setup-model').hidden).toBe(false);
  });

  it('starts on the API provider chosen in the toolbar', () => {
    const card = make();
    card.setService('openai');
    expect(q<HTMLSelectElement>('setup-service').value).toBe('openai');
    card.setService('compatible');
    expect(q('setup-baseurl').hidden).toBe(false);
  });

  it('saves a key from inside the click', () => {
    make();
    q<HTMLInputElement>('setup-key').value = ' sk-ant-1234 ';
    q<HTMLButtonElement>('setup-save').click();
    expect(deps.onSaveKey).toHaveBeenCalledWith('anthropic', { key: 'sk-ant-1234' });
  });

  it('sends the compatible address and model', () => {
    make();
    const service = q<HTMLSelectElement>('setup-service');
    service.value = 'compatible';
    service.dispatchEvent(new Event('change'));
    q<HTMLInputElement>('setup-baseurl').value = 'http://localhost:1234/v1';
    q<HTMLInputElement>('setup-model').value = 'qwen3';
    q<HTMLButtonElement>('setup-save').click();
    expect(deps.onSaveKey).toHaveBeenCalledWith('compatible', { key: '', baseUrl: 'http://localhost:1234/v1', model: 'qwen3' });
  });

  it('shows why a key was refused and keeps what was typed', async () => {
    deps.onSaveKey.mockResolvedValue({ ok: false, code: 'api_key_invalid' });
    make();
    q<HTMLInputElement>('setup-key').value = 'bad-key-123';
    q<HTMLButtonElement>('setup-save').click();
    await flush();
    expect(document.body.textContent).toContain('[error_api_key_invalid]');
    expect(q<HTMLInputElement>('setup-key').value).toBe('bad-key-123');
    expect(q<HTMLButtonElement>('setup-save').disabled).toBe(false);
  });

  it('keeps the key hidden', () => {
    make();
    expect(q<HTMLInputElement>('setup-key').type).toBe('password');
  });
});

describe("setup card, Chrome's model", () => {
  it('offers the download first when the model can be downloaded', () => {
    make().setReady([], 'downloadable');
    const button = q<HTMLButtonElement>('setup-chrome-download');
    expect(button.textContent).toBe('[setup_chrome_download]');
    expect(document.querySelector('.setup-chrome')!.compareDocumentPosition(document.querySelector('.setup-way:not(.setup-chrome)')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows that Chrome is already downloading, with the same button to wait for it', () => {
    setMessages({ setup_chrome_downloading: 'Downloading… {percent}' });
    make().setReady([], 'downloading');
    expect(q('setup-chrome-download')).not.toBeNull();
    const status = document.querySelector<HTMLElement>('.setup-chrome-status')!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('Downloading…');
    expect(document.querySelector<HTMLProgressElement>('.setup-chrome progress')!.hidden).toBe(false);
  });

  it('shows no download status before a download starts', () => {
    make().setReady([], 'downloadable');
    expect(document.querySelector<HTMLElement>('.setup-chrome-status')!.hidden).toBe(true);
  });

  it('has no Chrome section otherwise', () => {
    make().setReady(['claude']);
    expect(document.querySelector<HTMLElement>('.setup-chrome')!.hidden).toBe(true);
  });

  it('downloads from inside the click, shows the progress, then uses Chrome', async () => {
    let report: (f: number) => void = () => {};
    let finish: (ok: boolean) => void = () => {};
    deps.onDownloadChrome.mockImplementation((onProgress: (f: number) => void) => {
      report = onProgress;
      return new Promise<boolean>((resolve) => (finish = resolve));
    });
    make().setReady([], 'downloadable');
    q<HTMLButtonElement>('setup-chrome-download').click();
    expect(deps.onDownloadChrome).toHaveBeenCalledTimes(1);
    expect(q<HTMLButtonElement>('setup-chrome-download').disabled).toBe(true);
    report(0.42);
    const bar = document.querySelector<HTMLProgressElement>('.setup-chrome progress')!;
    expect(bar.hidden).toBe(false);
    expect(bar.value).toBeCloseTo(0.42);
    expect(document.querySelector('.setup-chrome')!.textContent).toContain('[setup_chrome_downloading]');
    finish(true);
    await flush();
    expect(deps.onUse).toHaveBeenCalledWith('chrome');
  });

  it('says when the download did not finish, and lets the user try again', async () => {
    deps.onDownloadChrome.mockResolvedValue(false);
    make().setReady([], 'downloadable');
    q<HTMLButtonElement>('setup-chrome-download').click();
    await flush();
    expect(document.body.textContent).toContain('[setup_chrome_failed]');
    expect(q<HTMLButtonElement>('setup-chrome-download').disabled).toBe(false);
    expect(deps.onUse).not.toHaveBeenCalled();
  });

  it('offers a downloaded model in one click', () => {
    setMessages({ setup_use: 'Use {provider}' });
    make().setReady(['chrome']);
    expect(q('use-chrome').textContent).toBe('Use Chrome (on this device)');
  });

  it('says why Chrome cannot be used', () => {
    const card = make();
    card.setReason('Cannot write Galician');
    expect(document.querySelector('.setup-reason')!.textContent).toBe('Cannot write Galician');
    card.setReason(null);
    expect(document.querySelector<HTMLElement>('.setup-reason')!.hidden).toBe(true);
  });
});
