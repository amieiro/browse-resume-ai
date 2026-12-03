import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setMessages } from '@/lib/i18n';
import { defaultSettings, type ProviderId, type Settings } from '@/lib/settings';
import { mountOptionsView, parseModelList, type OptionsViewDeps } from '@/ui/options-view';
import type { ApiAccess } from '@/lib/api-access';
import type { Availability } from '@/providers/types';

let root: HTMLElement;
let onSave: Mock<(patch: Partial<Settings>) => void>;
let availability: Record<string, Availability>;

const field = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[name="${name}"]`)!;
const change = (el: HTMLSelectElement | HTMLTextAreaElement, value: string, event = 'change') => {
  el.value = value;
  el.dispatchEvent(new Event(event));
};

async function mount(
  settings: Settings = { ...defaultSettings('en'), provider: 'claude' },
  extra: {
    base?: Partial<Record<ProviderId, string[]>>;
    checkedAt?: number | null;
    onRefreshModels?: () => Promise<void>;
    apiAccess?: ApiAccess;
    onSaveKey?: OptionsViewDeps['onSaveKey'];
    onRemoveKey?: OptionsViewDeps['onRemoveKey'];
    onGrantKey?: OptionsViewDeps['onGrantKey'];
    chromeState?: OptionsViewDeps['chromeState'];
    chromeDownload?: OptionsViewDeps['chromeDownload'];
    onDownloadChrome?: OptionsViewDeps['onDownloadChrome'];
  } = {},
) {
  const view = mountOptionsView(root, settings, {
    onSave,
    apiAccess: extra.apiAccess,
    onSaveKey: extra.onSaveKey,
    onRemoveKey: extra.onRemoveKey,
    onGrantKey: extra.onGrantKey,
    chromeState: extra.chromeState,
    chromeDownload: extra.chromeDownload,
    onDownloadChrome: extra.onDownloadChrome,
    checkAvailability: async (id) => availability[id]!,
    baseModels: (id) => extra.base?.[id] ?? settings.modelLists[id],
    modelsCheckedAt: extra.checkedAt ?? null,
    onRefreshModels: extra.onRefreshModels ?? (async () => {}),
  });
  await view.ready;
  return view;
}

beforeEach(() => {
  fakeBrowser.reset();
  // Show the message key so tests can see which message is shown.
  setMessages(new Proxy({}, { get: (_t, key) => `[${String(key)}]` }));
  root = document.createElement('div');
  onSave = vi.fn<(patch: Partial<Settings>) => void>();
  availability = { claude: { ok: true }, codex: { ok: true }, ollama: { ok: true }, chrome: { ok: true }, anthropic: { ok: true }, openai: { ok: true }, compatible: { ok: true } };
});

describe('version', () => {
  it('shows the extension version when given', async () => {
    const view = mountOptionsView(root, defaultSettings('en'), {
      onSave,
      checkAvailability: async (id) => availability[id]!,
      version: '1.2.3',
    });
    await view.ready;
    expect(root.querySelector('.version')?.textContent).toBe('v1.2.3');
  });
});

describe('parseModelList', () => {
  it('trims, drops blanks and duplicates', () => {
    expect(parseModelList(' sonnet \n\nopus\nsonnet\n  \n')).toEqual(['sonnet', 'opus']);
  });
});

describe('options view', () => {
  it('offers automatic plus every language for the interface', async () => {
    await mount();
    const options = [...field<HTMLSelectElement>('uiLanguage').options];
    expect(options[0]).toMatchObject({ value: 'auto', textContent: '[options_ui_language_auto]' });
    expect(options.length).toBe(202);
  });

  it('shows the settings', async () => {
    await mount({ ...defaultSettings('en'), provider: 'claude', displayMode: 'popup', length: 'long', language: 'gl-ES', uiLanguage: 'fr-FR' });
    expect(field<HTMLSelectElement>('displayMode').value).toBe('popup');
    expect(field<HTMLSelectElement>('provider').value).toBe('claude');
    expect(field<HTMLSelectElement>('length').value).toBe('long');
    expect(field<HTMLSelectElement>('language').value).toBe('gl-ES');
    expect(field<HTMLSelectElement>('uiLanguage').value).toBe('fr-FR');
    expect(field<HTMLTextAreaElement>('extra-claude').value).toBe('');
    expect(field<HTMLSelectElement>('model-claude').value).toBe('sonnet');
  });

  it.each([
    ['displayMode', 'popup', { displayMode: 'popup' }],
    ['provider', 'codex', { provider: 'codex' }],
    ['length', 'short', { length: 'short' }],
    ['language', 'es-ES', { language: 'es-ES' }],
    ['uiLanguage', 'gl-ES', { uiLanguage: 'gl-ES' }],
    ['uiLanguage', 'auto', { uiLanguage: 'auto' }],
  ])('saves %s', async (name, value, patch) => {
    await mount();
    change(field<HTMLSelectElement>(name), value);
    expect(onSave).toHaveBeenLastCalledWith(patch as Partial<Settings>);
  });

  it('saves the history setting and opens the history', async () => {
    const onOpenHistory = vi.fn();
    const view = mountOptionsView(root, defaultSettings('en'), { onSave, checkAvailability: async (id) => availability[id]!, onOpenHistory });
    await view.ready;
    const box = field<HTMLInputElement>('keepHistory');
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(onSave).toHaveBeenLastCalledWith({ keepHistory: false });
    root.querySelector<HTMLButtonElement>('button[name="open-history"]')!.click();
    expect(onOpenHistory).toHaveBeenCalled();
  });

  it('saves the default style', async () => {
    await mount();
    change(field<HTMLSelectElement>('style'), 'formal');
    expect(onSave).toHaveBeenLastCalledWith({ style: 'formal' });
  });

  it('adds, edits and deletes a custom style, which then appears in the style list', async () => {
    await mount();
    root.querySelector<HTMLButtonElement>('button[name="style-add"]')!.click();
    const name = field<HTMLInputElement>('style-name-0');
    name.value = ' Tweet ';
    name.dispatchEvent(new Event('change'));
    const instruction = field<HTMLTextAreaElement>('style-instruction-0');
    instruction.value = 'Write it as a tweet.';
    instruction.dispatchEvent(new Event('change'));
    const saved = onSave.mock.lastCall![0].customStyles!;
    expect(saved).toEqual([{ id: expect.stringMatching(/^custom-/), name: 'Tweet', instruction: 'Write it as a tweet.' }]);
    expect([...field<HTMLSelectElement>('style').options].map((o) => o.textContent)).toContain('Tweet');

    change(field<HTMLSelectElement>('style'), saved[0]!.id);
    root.querySelector<HTMLButtonElement>('button[name="style-delete-0"]')!.click();
    expect(onSave).toHaveBeenCalledWith({ style: 'standard' });
    expect(onSave).toHaveBeenLastCalledWith({ customStyles: [] });
    expect(field<HTMLSelectElement>('style').value).toBe('standard');
  });

  it('saves the selected model of a provider', async () => {
    await mount();
    change(field<HTMLSelectElement>('model-claude'), 'opus');
    expect(onSave).toHaveBeenLastCalledWith({ models: { claude: 'opus', codex: 'gpt-6.2-sol', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' } });
  });

  it('lists the detected models, then the ones added by hand', async () => {
    const settings = { ...defaultSettings('en'), extraModels: { claude: ['claude-x'], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] } };
    await mount(settings, { base: { claude: ['sonnet', 'claude-opus-5-5'] } });
    expect([...field<HTMLSelectElement>('model-claude').options].map((o) => o.value)).toEqual(['sonnet', 'claude-opus-5-5', 'claude-x']);
    expect(field<HTMLTextAreaElement>('extra-claude').value).toBe('claude-x');
  });

  it('saves models added by hand and offers them', async () => {
    await mount(defaultSettings('en'), { base: { claude: ['sonnet', 'opus'] } });
    change(field<HTMLTextAreaElement>('extra-claude'), ' claude-x \n\nsonnet\nclaude-x');
    expect(onSave).toHaveBeenLastCalledWith({ extraModels: { claude: ['claude-x', 'sonnet'], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] } });
    expect([...field<HTMLSelectElement>('model-claude').options].map((o) => o.value)).toEqual(['sonnet', 'opus', 'claude-x']);
  });

  it('moves the selection to the first model when the selected extra one is removed', async () => {
    const settings = {
      ...defaultSettings('en'),
      models: { claude: 'claude-x', codex: 'gpt-6.2-sol', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' },
      extraModels: { claude: ['claude-x'], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] },
    };
    await mount(settings, { base: { claude: ['sonnet', 'opus'] } });
    change(field<HTMLTextAreaElement>('extra-claude'), '');
    expect(onSave).toHaveBeenLastCalledWith({
      extraModels: { claude: [], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] },
      models: { claude: 'sonnet', codex: 'gpt-6.2-sol', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' },
    });
  });

  it('says when the lists were read, and reads them again on request', async () => {
    const onRefreshModels = vi.fn(async () => {});
    await mount(defaultSettings('en'), { checkedAt: Date.UTC(2026, 10, 20, 9, 30), onRefreshModels });
    expect(root.querySelector('[data-role="models-checked"]')?.textContent).toContain('[options_models_checked]'.replace('{date}', ''));
    root.querySelector<HTMLButtonElement>('button[name="refresh-models"]')!.click();
    expect(onRefreshModels).toHaveBeenCalled();
  });

  it('says when the lists were never read', async () => {
    await mount(defaultSettings('en'), { checkedAt: null });
    expect(root.querySelector('[data-role="models-checked"]')?.textContent).toBe('[options_models_never]');
  });

  it('shows Ready for an available provider', async () => {
    await mount();
    expect(root.querySelector('[data-status="claude"]')?.textContent).toBe('[options_ready]');
  });

  it.each(['host_missing', 'claude_missing', 'claude_auth'] as const)('shows the %s message', async (code) => {
    availability.claude = { ok: false, code };
    await mount();
    expect(root.querySelector('[data-status="claude"]')?.textContent).toBe(`[error_${code}]`);
  });

  it('shows the codex_missing message', async () => {
    availability.codex = { ok: false, code: 'codex_missing' };
    await mount();
    expect(root.querySelector('[data-status="codex"]')?.textContent).toBe('[error_codex_missing]');
  });
});

describe('API keys', () => {
  const click = (name: string) => field<HTMLButtonElement>(name).click();
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('lists the six providers', async () => {
    await mount();
    expect([...field<HTMLSelectElement>('provider').options].map((o) => o.value)).toEqual(['claude', 'codex', 'ollama', 'anthropic', 'openai', 'compatible']);
    expect(field<HTMLSelectElement>('provider').options[3]!.textContent).toBe('[options_provider_anthropic]');
  });

  it('offers a hidden key field and Save for a provider without a key', async () => {
    await mount();
    expect(field<HTMLInputElement>('key-anthropic').type).toBe('password');
    expect(field('save-key-anthropic')).not.toBeNull();
    expect(root.querySelector('[name="remove-key-anthropic"]')).toBeNull();
    expect(root.querySelector('[name="baseurl-anthropic"]')).toBeNull();
    expect(field('baseurl-compatible')).not.toBeNull();
    expect(field('apimodel-compatible')).not.toBeNull();
  });

  it('shows the end of a saved key, never the key', async () => {
    const key = 'sk-ant-very-secret-9876';
    await mount(defaultSettings('en'), { apiAccess: { anthropic: { key } } });
    expect(root.innerHTML).not.toContain(key);
    expect(root.textContent).toContain('[options_api_saved]');
    expect(field('remove-key-anthropic')).not.toBeNull();
    expect(root.querySelector('[name="key-anthropic"]')).toBeNull();
  });

  it('saves a key from inside the click', async () => {
    const onSaveKey = vi.fn(async () => ({ ok: true as const }));
    await mount(defaultSettings('en'), { onSaveKey });
    field<HTMLInputElement>('key-openai').value = 'sk-openai-1234';
    click('save-key-openai');
    expect(onSaveKey).toHaveBeenCalledWith('openai', { key: 'sk-openai-1234' });
  });

  it('sends the address and model of the compatible provider', async () => {
    const onSaveKey = vi.fn(async () => ({ ok: true as const }));
    await mount(defaultSettings('en'), { onSaveKey });
    field<HTMLInputElement>('baseurl-compatible').value = 'http://localhost:1234/v1';
    field<HTMLInputElement>('apimodel-compatible').value = 'qwen3';
    click('save-key-compatible');
    expect(onSaveKey).toHaveBeenCalledWith('compatible', { key: '', baseUrl: 'http://localhost:1234/v1', model: 'qwen3' });
  });

  it('shows why a key was not saved, keeping what was typed', async () => {
    const onSaveKey = vi.fn(async () => ({ ok: false as const, code: 'api_key_invalid' }));
    await mount(defaultSettings('en'), { onSaveKey });
    field<HTMLInputElement>('key-anthropic').value = 'bad-key-123456';
    click('save-key-anthropic');
    await flush();
    expect(root.textContent).toContain('[error_api_key_invalid]');
    expect(field<HTMLInputElement>('key-anthropic').value).toBe('bad-key-123456');
  });

  it('shows an error when saving fails outright', async () => {
    const onSaveKey = vi.fn(async () => {
      throw new Error('storage full');
    });
    await mount(defaultSettings('en'), { onSaveKey });
    field<HTMLInputElement>('key-openai').value = 'sk-openai-1234';
    click('save-key-openai');
    await flush();
    expect(root.textContent).toContain('[error_provider_failed]');
    expect(field<HTMLButtonElement>('save-key-openai').disabled).toBe(false);
  });

  it('offers to allow the address again when its permission was taken back', async () => {
    availability.anthropic = { ok: false, code: 'api_permission' };
    const onGrantKey = vi.fn(async () => true);
    await mount(defaultSettings('en'), { apiAccess: { anthropic: { key: 'sk-ant-12345678' } }, onGrantKey });
    click('grant-key-anthropic');
    expect(onGrantKey).toHaveBeenCalledWith('anthropic');
  });

  it('offers no such button when the permission is there', async () => {
    await mount(defaultSettings('en'), { apiAccess: { anthropic: { key: 'sk-ant-12345678' } }, onGrantKey: vi.fn() });
    expect(root.querySelector<HTMLButtonElement>('[name="grant-key-anthropic"]')!.hidden).toBe(true);
  });

  it('removes a saved key', async () => {
    const onRemoveKey = vi.fn(async () => {});
    await mount(defaultSettings('en'), { apiAccess: { openai: { key: 'sk-openai-1234' } }, onRemoveKey });
    click('remove-key-openai');
    expect(onRemoveKey).toHaveBeenCalledWith('openai');
  });
});

describe("Chrome's built-in model in the settings", () => {
  it('is left out when the browser has no such model (Firefox)', async () => {
    await mount();
    expect([...field<HTMLSelectElement>('provider').options].map((o) => o.value)).not.toContain('chrome');
    expect(root.querySelector('[data-status="chrome"]')).toBeNull();
  });

  it('has its section, with its one model and nothing to add', async () => {
    await mount(defaultSettings('en'), { chromeState: 'available' });
    expect([...field<HTMLSelectElement>('provider').options].map((o) => o.value)).toEqual(['claude', 'codex', 'ollama', 'chrome', 'anthropic', 'openai', 'compatible']);
    expect(field<HTMLSelectElement>('provider').value).toBe('chrome');
    expect(field<HTMLSelectElement>('model-chrome').options[0]!.textContent).toBe('Gemini Nano');
    expect(root.querySelector('[name="extra-chrome"]')).toBeNull();
    expect(root.querySelector('[name="download-chrome"]')).toBeNull();
  });

  it('downloads the model from inside the click, showing progress, without changing the provider', async () => {
    let report: (f: number) => void = () => {};
    const onDownloadChrome = vi.fn((onProgress: (f: number) => void) => {
      report = onProgress;
      return Promise.resolve(true);
    });
    await mount({ ...defaultSettings('en'), provider: 'claude' }, { chromeState: 'downloadable', onDownloadChrome });
    field<HTMLButtonElement>('download-chrome').click();
    expect(onDownloadChrome).toHaveBeenCalledTimes(1);
    report(0.3);
    expect(root.querySelector<HTMLProgressElement>('progress')!.value).toBeCloseTo(0.3);
    await new Promise((r) => setTimeout(r, 0));
    expect(onSave).not.toHaveBeenCalledWith(expect.objectContaining({ provider: 'chrome' }));
  });

  it('offers the download even when the summary language is not one the model writes', async () => {
    const onDownloadChrome = vi.fn(async () => true);
    availability.chrome = { ok: false, code: 'chrome_language' };
    await mount(defaultSettings('en'), { chromeState: 'language', chromeDownload: 'downloadable', onDownloadChrome });
    expect(root.querySelector('[data-status="chrome"]')!.textContent).toBe('[error_chrome_language]');
    field<HTMLButtonElement>('download-chrome').click();
    expect(onDownloadChrome).toHaveBeenCalledTimes(1);
  });

  it('offers no download once the model is on this computer', async () => {
    await mount(defaultSettings('en'), { chromeState: 'language' });
    expect(root.querySelector('[name="download-chrome"]')).toBeNull();
  });

  it('has the setting to close the side panel on another page, in Chrome only', async () => {
    await mount(defaultSettings('en'), { chromeState: 'available' });
    const box = field<HTMLInputElement>('closePanelOnNavigate');
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(onSave).toHaveBeenCalledWith({ closePanelOnNavigate: false });
  });

  it('leaves that setting out in Firefox', async () => {
    await mount();
    expect(root.querySelector('[name="closePanelOnNavigate"]')).toBeNull();
  });
});
