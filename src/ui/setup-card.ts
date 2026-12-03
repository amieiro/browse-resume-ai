import { t } from '@/lib/i18n';
import { isApiProvider, type ApiProviderId, type ProviderId } from '@/lib/settings';
import { localProviderLabel, providerLabel } from '@/providers/labels';

export interface SetupCardDeps {
  /** Switch to a provider that already works, and summarize. */
  onUse(id: ProviderId): void;
  /** Called inside the Save click, so it can ask the browser for the API's address at once. */
  onSaveKey(id: ApiProviderId, input: { key: string; baseUrl?: string; model?: string }): Promise<{ ok: true } | { ok: false; code: string }>;
  onOpenGuide(): void;
  /** Downloads Chrome's model; called inside the click. Resolves to whether it is ready. */
  onDownloadChrome?(onProgress: (fraction: number) => void): Promise<boolean>;
}

const SERVICES: ApiProviderId[] = ['anthropic', 'openai', 'compatible'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...children);
  return node;
}

/**
 * "How do you want to summarize?": shown when the chosen way is not set up at all. What already
 * works comes first (a saved key, Claude Code found by the local component), then the two ways:
 * install the local component, or paste an API key and summarize.
 */
export function createSetupCard(deps: SetupCardDeps) {
  const ready = el('div', { className: 'setup-ready' });
  const reason = el('p', { className: 'setup-reason' });
  reason.hidden = true;

  // Chrome's built-in model, when it can be downloaded: free and on this computer, so it comes first.
  const chromeButton = el('button', { type: 'button', name: 'setup-chrome-download', className: 'primary', textContent: t('setup_chrome_download') });
  const chromeBar = el('progress', { max: 1, value: 0 });
  chromeBar.hidden = true;
  const chromeStatus = el('p', { className: 'setup-chrome-status' });
  chromeStatus.hidden = true;
  const chrome = el(
    'div',
    { className: 'setup-chrome setup-way' },
    el('h3', { textContent: t('setup_chrome') }),
    el('p', { textContent: t('setup_chrome_help') }),
    chromeButton,
    chromeBar,
    chromeStatus,
  );
  chrome.hidden = true;
  const showProgress = (fraction: number) => {
    chromeBar.hidden = false;
    chromeBar.value = fraction;
    chromeStatus.hidden = false;
    chromeStatus.textContent = t('setup_chrome_downloading').replace('{percent}', `${Math.round(fraction * 100)} %`);
  };
  chromeButton.addEventListener('click', () => {
    if (!deps.onDownloadChrome) return;
    chromeButton.disabled = true;
    // Called at once: Chrome starts the download only inside the click.
    void deps
      .onDownloadChrome(showProgress)
      .then((done) => {
        if (done) return deps.onUse('chrome');
        chromeBar.hidden = true;
        chromeStatus.hidden = false;
        chromeStatus.textContent = t('setup_chrome_failed');
      }, () => {
        chromeStatus.hidden = false;
        chromeStatus.textContent = t('setup_chrome_failed');
      })
      .finally(() => (chromeButton.disabled = false));
  });

  const guide = el('button', { type: 'button', name: 'setup-guide', textContent: t('setup_guide') });
  guide.addEventListener('click', () => deps.onOpenGuide());

  const service = el('select', { name: 'setup-service' });
  service.append(...SERVICES.map((id) => el('option', { value: id, textContent: t(`options_provider_${id}`) })));
  service.setAttribute('aria-label', t('setup_api'));
  const baseUrl = el('input', { type: 'url', name: 'setup-baseurl', placeholder: 'https://openrouter.ai/api/v1', spellcheck: false });
  baseUrl.setAttribute('aria-label', t('options_api_base_url'));
  const key = el('input', { type: 'password', name: 'setup-key', placeholder: t('options_api_key'), autocomplete: 'off', spellcheck: false });
  key.setAttribute('aria-label', t('options_api_key'));
  const model = el('input', { type: 'text', name: 'setup-model', placeholder: t('ui_model'), spellcheck: false });
  model.setAttribute('aria-label', t('ui_model'));
  const save = el('button', { type: 'button', name: 'setup-save', className: 'primary', textContent: t('setup_save') });
  const error = el('p', { className: 'setup-error' });
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const showFields = () => {
    const compatible = service.value === 'compatible';
    baseUrl.hidden = !compatible;
    model.hidden = !compatible;
  };
  service.addEventListener('change', showFields);
  showFields();

  save.addEventListener('click', () => {
    const id = service.value as ApiProviderId;
    const input: { key: string; baseUrl?: string; model?: string } = { key: key.value.trim() };
    if (id === 'compatible') {
      input.baseUrl = baseUrl.value.trim();
      input.model = model.value.trim();
    }
    save.disabled = true;
    error.hidden = true;
    // Called at once: the handler asks the browser for the API's address inside this click.
    void deps
      .onSaveKey(id, input)
      .then((result) => {
        if (!result.ok) {
          error.textContent = t(`error_${result.code}`);
          error.hidden = false;
        }
      }, () => {
        error.textContent = t('error_provider_failed');
        error.hidden = false;
      })
      .finally(() => (save.disabled = false));
  });

  const element = el(
    'section',
    { className: 'setup' },
    el('h2', { textContent: t('setup_title') }),
    reason,
    ready,
    chrome,
    el('div', { className: 'setup-way' }, el('h3', { textContent: t('setup_subscription') }), el('p', { textContent: t('setup_subscription_help') }), guide),
    el(
      'div',
      { className: 'setup-way' },
      el('h3', { textContent: t('setup_api') }),
      el('div', { className: 'setup-fields' }, service, baseUrl, key, model, save),
      error,
      el('p', { className: 'setup-note', textContent: t('setup_api_note') }),
    ),
  );

  return {
    element,
    /** Starts the key form on this API provider (the one chosen in the toolbar). */
    setService(id: ApiProviderId) {
      service.value = id;
      showFields();
    },
    /** Why the chosen way cannot be used (Chrome's model), or null. */
    setReason(text: string | null) {
      reason.textContent = text ?? '';
      reason.hidden = !text;
    },
    /**
     * The providers that already work (the current one left out by the caller), and whether
     * Chrome's model can be downloaded.
     */
    setReady(ids: ProviderId[], chromeState?: 'downloadable' | 'downloading') {
      chrome.hidden = !chromeState || !deps.onDownloadChrome;
      // Already downloading (a click in an earlier panel): say so. The bar has no value until a
      // click here joins the download and gets its progress.
      const downloading = chromeState === 'downloading';
      if (!chromeButton.disabled) {
        chromeBar.hidden = !downloading;
        if (downloading) chromeBar.removeAttribute('value');
        chromeStatus.hidden = !downloading;
        chromeStatus.textContent = downloading ? t('setup_chrome_downloading').replace('{percent}', '').trim() : '';
      }
      ready.replaceChildren(
        ...ids.map((id) => {
          const text = isApiProvider(id) ? t('setup_use_key').replace('{provider}', providerLabel(id)) : t('setup_use').replace('{provider}', localProviderLabel(id));
          const use = el('button', { type: 'button', name: `use-${id}`, className: 'primary', textContent: text });
          use.addEventListener('click', () => deps.onUse(id));
          return use;
        }),
      );
      ready.hidden = ids.length === 0;
    },
  };
}
