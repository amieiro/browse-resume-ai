import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setMessages, setWindows } from '@/lib/i18n';
import { createSetupCard } from '@/ui/setup-card';

let deps: { onUse: ReturnType<typeof vi.fn>; onSaveKey: ReturnType<typeof vi.fn>; onOpenGuide: ReturnType<typeof vi.fn> };
const flush = () => new Promise((r) => setTimeout(r, 0));

function make() {
  const card = createSetupCard(deps as never);
  document.body.replaceChildren(card.element);
  return card;
}
const q = <T extends HTMLElement>(name: string) => document.querySelector<T>(`[name="${name}"]`)!;

beforeEach(() => {
  setMessages(new Proxy({}, { get: (_t, key) => `[${String(key)}]` }));
  deps = { onUse: vi.fn(), onSaveKey: vi.fn(async () => ({ ok: true })), onOpenGuide: vi.fn() };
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
