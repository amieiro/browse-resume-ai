import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CATALOG_KEY } from '@/lib/model-catalog';
import { applyCatalog, defaultSettings, keepPreviousDefault, loadSettings, loadStoredSettings, pickModel, providerIds, saveSettings } from '@/lib/settings';
import { setFirefoxBuild } from '@/lib/browser-kind';

describe('defaultSettings', () => {
  it('uses the browser language when it is in the list', () => {
    expect(defaultSettings('gl').language).toBe('gl-ES');
  });
  it('matches a regional browser language by its base code', () => {
    expect(defaultSettings('pt-BR').language).toBe('pt-BR');
  });
  it('falls back to English for other languages', () => {
    expect(defaultSettings('xx').language).toBe('en-US');
  });
  it('has the documented defaults', () => {
    const d = defaultSettings('en');
    expect(d).toMatchObject({ displayMode: 'sidepanel', provider: 'chrome', length: 'medium', uiLanguage: 'auto' });
    expect(d.modelLists.claude).toEqual(['sonnet', 'opus', 'haiku', 'fable']);
    expect(d.models.claude).toBe('sonnet');
    expect(d.modelLists.codex).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna']);
    expect(d.models.codex).toBe('gpt-6.2-sol');
  });
});

describe('loadSettings / saveSettings', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue('gl');
  });

  it('returns defaults when nothing is stored', async () => {
    expect(await loadSettings()).toEqual({ ...defaultSettings('gl'), modelLabels: {} });
  });

  it('keeps every change when several are saved at once', async () => {
    await Promise.all([saveSettings({ length: 'short' }), saveSettings({ language: 'es-ES' }), saveSettings({ provider: 'codex' })]);
    const s = await loadSettings();
    expect(s).toMatchObject({ length: 'short', language: 'es-ES', provider: 'codex' });
  });

  it('saves a patch and keeps the other fields', async () => {
    await saveSettings({ length: 'long' });
    const s = await loadSettings();
    expect(s.length).toBe('long');
    expect(s.provider).toBe('chrome');
  });

  it('fills fields missing from an older stored object', async () => {
    await fakeBrowser.storage.local.set({ settings: { length: 'short', models: { claude: 'opus' } } });
    const s = await loadSettings();
    expect(s.length).toBe('short');
    expect(s.models.claude).toBe('opus');
    expect(s.models.codex).toBe('gpt-6.2-sol');
    expect(s.modelLists.claude).toEqual(['sonnet', 'opus', 'haiku', 'fable']);
  });

  it('migrates a language code from an older version', async () => {
    await fakeBrowser.storage.local.set({ settings: { language: 'gl' } });
    expect((await loadSettings()).language).toBe('gl-ES');
    await fakeBrowser.storage.local.set({ settings: { language: 'en' } });
    expect((await loadSettings()).language).toBe('en-US');
  });

  it('falls back to the default for an unknown stored language', async () => {
    await fakeBrowser.storage.local.set({ settings: { language: 'xx', uiLanguage: 'yy' } });
    const s = await loadSettings();
    expect(s.language).toBe('gl-ES');
    expect(s.uiLanguage).toBe('auto');
  });
});

describe('detected models', () => {
  const catalog = (models: Record<string, string[]>) => ({
    [CATALOG_KEY]: { checkedAt: 1, versionsCheckedAt: 1, extensionVersion: '1', versions: { claude: null, codex: null }, models },
  });

  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue('en');
  });

  it('uses the detected models, followed by the ones added by hand', async () => {
    await fakeBrowser.storage.local.set(catalog({ codex: ['gpt-6.2-sol', 'gpt-6.1-terra'] }));
    await saveSettings({ extraModels: { claude: [], codex: ['my-model', 'gpt-6.1-terra'], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] } });
    const s = await loadSettings();
    expect(s.modelLists.codex).toEqual(['gpt-6.2-sol', 'gpt-6.1-terra', 'my-model']);
    expect(s.modelLists.claude).toEqual(['sonnet', 'opus', 'haiku', 'fable']);
  });

  it('moves a selected model that is no longer offered to the first one', async () => {
    await saveSettings({ models: { claude: 'sonnet', codex: 'gpt-6-luna', ollama: 'llama3.2', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' } });
    await fakeBrowser.storage.local.set(catalog({ codex: ['gpt-7'], ollama: ['qwen3:4b'] }));
    const s = await loadSettings();
    expect(s.models).toMatchObject({ claude: 'sonnet', codex: 'gpt-7', ollama: 'qwen3:4b' });
  });

  it('never stores the detected lists in the settings', async () => {
    await fakeBrowser.storage.local.set(catalog({ codex: ['gpt-7'] }));
    await saveSettings({ length: 'long' });
    expect((await loadStoredSettings()).modelLists.codex).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna']);
  });

  it('offers no Ollama models until some are detected, whatever an older version stored', async () => {
    await fakeBrowser.storage.local.set({ settings: { modelLists: { ollama: ['llama3.2', 'qwen3'] }, models: { ollama: 'llama3.2' } } });
    let s = await loadSettings();
    expect(s.modelLists.ollama).toEqual([]);
    expect(s.models.ollama).toBe('');
    await fakeBrowser.storage.local.set(catalog({ ollama: ['qwen3:4b'] }));
    s = await loadSettings();
    expect(s.modelLists.ollama).toEqual(['qwen3:4b']);
    expect(s.models.ollama).toBe('qwen3:4b');
  });

  it('still offers Ollama models added by hand', async () => {
    await saveSettings({ extraModels: { claude: [], codex: [], ollama: ['my-model'], chrome: [], anthropic: [], openai: [], compatible: [] } });
    expect((await loadSettings()).modelLists.ollama).toEqual(['my-model']);
  });

  it('falls back to the standard style when the selected custom style is gone', async () => {
    await saveSettings({ customStyles: [{ id: 'c1', name: 'Tweet', instruction: 'As a tweet' }], style: 'c1' });
    expect((await loadSettings()).style).toBe('c1');
    await saveSettings({ customStyles: [] });
    expect((await loadSettings()).style).toBe('standard');
  });
});


describe('API providers', () => {
  it('has defaults for the three API providers', () => {
    const d = defaultSettings('en');
    expect(d.models).toMatchObject({ anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' });
    expect(d.modelLists.anthropic).toEqual(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5']);
    expect(d.modelLists.openai).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna']);
    expect(d.modelLists.compatible).toEqual([]);
    expect(d.extraModels).toMatchObject({ anthropic: [], openai: [], compatible: [] });
  });

  it('fills the API providers into settings stored by 0.21', async () => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue('en');
    await fakeBrowser.storage.local.set({
      settings: { provider: 'codex', models: { claude: 'opus', codex: 'gpt-6-luna', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' }, extraModels: { claude: [], codex: [], ollama: [], chrome: [], anthropic: [], openai: [], compatible: [] } },
    });
    const s = await loadStoredSettings();
    expect(s.models).toEqual({ claude: 'opus', codex: 'gpt-6-luna', ollama: '', chrome: 'gemini-nano', anthropic: 'claude-sonnet-5-5', openai: 'gpt-6.2-sol', compatible: '' });
    expect(s.extraModels.compatible).toEqual([]);
  });
});

describe('pickModel', () => {
  it('keeps the selected model when it is listed', () => {
    expect(pickModel(['a', 'b'], 'b', 'openai')).toBe('b');
  });
  it('prefers the default model over the first one listed', () => {
    expect(pickModel(['claude-opus-5-5', 'claude-sonnet-5-5'], 'gone', 'anthropic')).toBe('claude-sonnet-5-5');
  });
  it('takes the first Sonnet for Anthropic when the default is not listed', () => {
    expect(pickModel(['claude-opus-5-5', 'claude-sonnet-5-6'], '', 'anthropic')).toBe('claude-sonnet-5-6');
  });
  it('takes the first model otherwise', () => {
    expect(pickModel(['x', 'y'], '', 'openai')).toBe('x');
  });
  it('gives an empty model for an empty list', () => {
    expect(pickModel([], '', 'compatible')).toBe('');
  });
  it('is what applyCatalog uses for a detected list', () => {
    const stored = { ...defaultSettings('en'), models: { ...defaultSettings('en').models, anthropic: 'claude-old' } };
    const catalog = { checkedAt: 1, versionsCheckedAt: 1, extensionVersion: '1', versions: { claude: null, codex: null }, models: { anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5'] } };
    expect(applyCatalog(stored, catalog).models.anthropic).toBe('claude-sonnet-5-5');
  });
});

describe("Chrome's built-in model", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue('en');
    setFirefoxBuild(false);
  });

  it('closes the side panel on another page by default', () => {
    expect(defaultSettings('en').closePanelOnNavigate).toBe(true);
  });

  it('is the default provider in Chrome, with its one model', () => {
    const d = defaultSettings('en');
    expect(d.provider).toBe('chrome');
    expect(d.models.chrome).toBe('gemini-nano');
    expect(d.modelLists.chrome).toEqual(['gemini-nano']);
    expect(providerIds()).toEqual(['claude', 'codex', 'ollama', 'chrome', 'anthropic', 'openai', 'compatible']);
  });

  it('does not exist in Firefox, where Claude stays the default', async () => {
    setFirefoxBuild(true);
    try {
      expect(defaultSettings('en').provider).toBe('claude');
      expect(providerIds()).not.toContain('chrome');
      await fakeBrowser.storage.local.set({ settings: { provider: 'chrome' } });
      expect((await loadStoredSettings()).provider).toBe('claude');
    } finally {
      setFirefoxBuild(false);
    }
  });

  it('keeps an existing user without a stored provider on Claude after the update', async () => {
    await fakeBrowser.storage.local.set({ settings: { length: 'short' } });
    await keepPreviousDefault('0.22.0');
    expect((await loadStoredSettings()).provider).toBe('claude');
  });

  it('leaves a stored provider alone', async () => {
    await fakeBrowser.storage.local.set({ settings: { provider: 'codex' } });
    await keepPreviousDefault('0.21.2');
    expect((await loadStoredSettings()).provider).toBe('codex');
  });

  it('does nothing for an update from 0.23.0 on, or without a version', async () => {
    await keepPreviousDefault('0.23.0');
    await keepPreviousDefault(undefined);
    expect(await fakeBrowser.storage.local.get('settings')).toEqual({});
  });

  it('stores Claude for an old user with no settings at all', async () => {
    await keepPreviousDefault('0.20.0');
    expect((await loadStoredSettings()).provider).toBe('claude');
  });

  it('stores no provider until one is chosen, so the update can still keep Claude', async () => {
    await fakeBrowser.storage.local.set({ settings: { length: 'short' } });
    await saveSettings({ language: 'es-ES' });
    expect((await fakeBrowser.storage.local.get('settings')).settings).not.toHaveProperty('provider');
    await keepPreviousDefault('0.22.0');
    expect((await loadStoredSettings()).provider).toBe('claude');
  });
});
