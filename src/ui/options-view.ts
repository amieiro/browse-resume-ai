import { t } from '@/lib/i18n';
import { LANGUAGES } from '@/lib/languages';
import { MAX_STYLE_INSTRUCTION, STANDARD_STYLE, styleOptions, type CustomStyle } from '@/lib/styles';
import { isApiProvider, type ApiProviderId, type DisplayMode, type ProviderId, type Settings, type SummaryLength } from '@/lib/settings';
import { keyTail, type ApiAccess } from '@/lib/api-access';
import type { Availability } from '@/providers/types';

export interface OptionsViewDeps {
  onSave(patch: Partial<Settings>): void;
  checkAvailability(id: ProviderId): Promise<Availability>;
  /** The extension version, shown at the bottom of the page. */
  version?: string;
  /** The detected models of a provider (or its fallback list), before the ones added by hand. */
  baseModels?(id: ProviderId): string[];
  /** When the model lists were last read from the providers; null if never. */
  modelsCheckedAt?: number | null;
  /** Reads the model lists again now. */
  onRefreshModels?(): Promise<void>;
  onOpenHistory?(): void;
  /** The saved API keys, to show which ones exist (only their last characters are shown). */
  apiAccess?: ApiAccess;
  /**
   * Saves an API key. Called inside the Save click, so it can ask the browser for the API's
   * address before anything is awaited.
   */
  onSaveKey?(id: ApiProviderId, input: { key: string; baseUrl?: string; model?: string }): Promise<{ ok: true } | { ok: false; code: string }>;
  onRemoveKey?(id: ApiProviderId): Promise<void>;
  /** Asks again for a saved key's API address (its permission was taken back); inside the click. */
  onGrantKey?(id: ApiProviderId): Promise<boolean>;
  /** Chrome's built-in model for the summary language; absent where the browser has none (Firefox). */
  chromeState?: 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'language';
  /**
   * Whether the model can be downloaded now, whatever the summary language: it is the same model
   * for its five languages, so it can be downloaded before switching to one of them.
   */
  chromeDownload?: 'downloadable' | 'downloading';
  /** Downloads Chrome's model; called inside the click. */
  onDownloadChrome?(onProgress: (fraction: number) => void): Promise<boolean>;
}

/** Fixed names of models that are not read from anywhere. */
const MODEL_NAMES: Partial<Record<ProviderId, Record<string, string>>> = { chrome: { 'gemini-nano': 'Gemini Nano' } };

const PROVIDERS: { id: ProviderId; label: () => string }[] = [
  { id: 'claude', label: () => 'Claude (Claude Code)' },
  { id: 'codex', label: () => 'Codex (ChatGPT)' },
  { id: 'ollama', label: () => 'Ollama (local models)' },
  { id: 'chrome', label: () => t('options_provider_chrome') },
  { id: 'anthropic', label: () => t('options_provider_anthropic') },
  { id: 'openai', label: () => t('options_provider_openai') },
  { id: 'compatible', label: () => t('options_provider_compatible') },
];

export function parseModelList(text: string): string[] {
  return [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...children);
  return node;
}

function select(name: string, options: { value: string; label: string }[], value: string) {
  const s = el('select', { name, id: name });
  s.append(...options.map((o) => el('option', { value: o.value, textContent: o.label })));
  s.value = value;
  return s;
}

function row(label: string, control: HTMLElement) {
  return el('div', { className: 'row' }, el('label', { htmlFor: control.id, textContent: label }), control);
}

export function mountOptionsView(root: HTMLElement, initial: Settings, deps: OptionsViewDeps) {
  let settings = initial;
  const providers = PROVIDERS.filter((p) => p.id !== 'chrome' || deps.chromeState !== undefined);

  const displayMode = select(
    'displayMode',
    [
      { value: 'sidepanel', label: t('options_mode_sidepanel') },
      { value: 'popup', label: t('options_mode_popup') },
    ],
    settings.displayMode,
  );
  const provider = select('provider', providers.map((p) => ({ value: p.id, label: p.label() })), settings.provider);
  const length = select(
    'length',
    (['short', 'medium', 'long'] as SummaryLength[]).map((l) => ({ value: l, label: t(`length_${l}`) })),
    settings.length,
  );
  const languageOptions = LANGUAGES.map((l) => ({ value: l.code, label: l.nativeName }));
  const language = select('language', languageOptions, settings.language);
  const uiLanguage = select(
    'uiLanguage',
    [{ value: 'auto', label: t('options_ui_language_auto') }, ...languageOptions],
    settings.uiLanguage,
  );

  displayMode.addEventListener('change', () => deps.onSave({ displayMode: displayMode.value as DisplayMode }));
  provider.addEventListener('change', () => deps.onSave({ provider: provider.value as ProviderId }));
  length.addEventListener('change', () => deps.onSave({ length: length.value as SummaryLength }));
  language.addEventListener('change', () => deps.onSave({ language: language.value }));
  uiLanguage.addEventListener('change', () => deps.onSave({ uiLanguage: uiLanguage.value }));

  const style = el('select', { name: 'style', id: 'style' });
  const fillStyles = () => {
    style.replaceChildren(...styleOptions(settings.customStyles, t).map((o) => el('option', { value: o.value, textContent: o.label })));
    style.value = settings.style;
  };
  fillStyles();
  style.addEventListener('change', () => {
    settings = { ...settings, style: style.value };
    deps.onSave({ style: settings.style });
  });

  // Custom styles: a name and an instruction each, saved as they are edited.
  const styleList = el('div', { className: 'styles' });
  const saveStyles = (customStyles: CustomStyle[]) => {
    const patch: Partial<Settings> = { customStyles };
    settings = { ...settings, customStyles };
    if (settings.style !== STANDARD_STYLE && !customStyles.some((s) => s.id === settings.style) && !style.querySelector(`option[value="${settings.style}"]`)) {
      settings = { ...settings, style: STANDARD_STYLE };
      patch.style = STANDARD_STYLE;
    }
    deps.onSave(patch);
    fillStyles();
  };
  const renderStyles = () => {
    styleList.replaceChildren(
      ...settings.customStyles.map((custom, index) => {
        const name = el('input', { type: 'text', name: `style-name-${index}`, value: custom.name, placeholder: t('options_style_name') });
        name.setAttribute('aria-label', t('options_style_name'));
        const instruction = el('textarea', { name: `style-instruction-${index}`, rows: 2, maxLength: MAX_STYLE_INSTRUCTION, value: custom.instruction, placeholder: t('options_style_instruction') });
        instruction.setAttribute('aria-label', t('options_style_instruction'));
        const update = () =>
          saveStyles(settings.customStyles.map((s) => (s.id === custom.id ? { ...s, name: name.value.trim(), instruction: instruction.value.trim() } : s)));
        name.addEventListener('change', update);
        instruction.addEventListener('change', update);
        const remove = el('button', { type: 'button', name: `style-delete-${index}`, textContent: t('history_delete') });
        remove.addEventListener('click', () => {
          const remaining = settings.customStyles.filter((s) => s.id !== custom.id);
          if (settings.style === custom.id) {
            settings = { ...settings, style: STANDARD_STYLE };
            deps.onSave({ style: STANDARD_STYLE });
          }
          saveStyles(remaining);
          renderStyles();
        });
        return el('div', { className: 'custom-style' }, el('div', { className: 'custom-style-head' }, name, remove), instruction);
      }),
    );
  };
  renderStyles();
  const addStyle = el('button', { type: 'button', name: 'style-add', textContent: t('options_style_add') });
  addStyle.addEventListener('click', () => {
    const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
    settings = { ...settings, customStyles: [...settings.customStyles, { id, name: '', instruction: '' }] };
    renderStyles();
    styleList.querySelector<HTMLInputElement>(`input[name="style-name-${settings.customStyles.length - 1}"]`)?.focus();
  });

  // Chrome only (Firefox's sidebar is one for the whole window, which it does not let close by itself).
  const closePanel = el('input', { type: 'checkbox', name: 'closePanelOnNavigate', id: 'closePanelOnNavigate', checked: settings.closePanelOnNavigate });
  closePanel.addEventListener('change', () => deps.onSave({ closePanelOnNavigate: closePanel.checked }));

  const keepHistory = el('input', { type: 'checkbox', name: 'keepHistory', id: 'keepHistory', checked: settings.keepHistory });
  keepHistory.addEventListener('change', () => deps.onSave({ keepHistory: keepHistory.checked }));
  const historyControls = el('div', { className: 'history-option' }, keepHistory);
  if (deps.onOpenHistory) {
    const open = el('button', { type: 'button', name: 'open-history', textContent: t('ui_history') });
    open.addEventListener('click', () => deps.onOpenHistory!());
    historyControls.append(open);
  }

  const statusChecks: Promise<void>[] = [];
  const grantButtons = new Map<ApiProviderId, HTMLButtonElement>();
  const providerSections = providers.map(({ id, label }) => {
    const modelSelect = el('select', { name: `model-${id}`, id: `model-${id}` });

    const base = () => deps.baseModels?.(id) ?? settings.modelLists[id];
    const fillModels = () => {
      const list = [...new Set([...base(), ...settings.extraModels[id]])];
      const labels = { ...MODEL_NAMES[id], ...settings.modelLabels?.[id] };
      modelSelect.replaceChildren(...list.map((m) => el('option', { value: m, textContent: labels[m] ?? m })));
      modelSelect.value = list.includes(settings.models[id]) ? settings.models[id] : (list[0] ?? '');
    };
    fillModels();
    const extra = el('textarea', { name: `extra-${id}`, id: `extra-${id}`, rows: 2, spellcheck: false });
    extra.value = settings.extraModels[id].join('\n');

    modelSelect.addEventListener('change', () => {
      settings = { ...settings, models: { ...settings.models, [id]: modelSelect.value } };
      deps.onSave({ models: settings.models });
    });
    extra.addEventListener('change', () => {
      const added = parseModelList(extra.value);
      extra.value = added.join('\n');
      const extraModels = { ...settings.extraModels, [id]: added };
      const list = [...new Set([...base(), ...added])];
      settings = { ...settings, extraModels, modelLists: { ...settings.modelLists, [id]: list } };
      const patch: Partial<Settings> = { extraModels };
      if (!list.includes(settings.models[id]) && list[0]) {
        settings = { ...settings, models: { ...settings.models, [id]: list[0] } };
        patch.models = settings.models;
      }
      fillModels();
      deps.onSave(patch);
    });

    const status = el('p', { className: 'status', textContent: '…' });
    status.dataset.status = id;
    statusChecks.push(
      deps.checkAvailability(id).then((a) => {
        status.textContent = a.ok ? t('options_ready') : t(`error_${a.code}`);
        status.classList.toggle('ok', a.ok);
        const grant = isApiProvider(id) ? grantButtons.get(id) : undefined;
        if (grant && deps.onGrantKey) grant.hidden = a.ok || a.code !== 'api_permission';
      }),
    );

    return el(
      'fieldset',
      {},
      el('legend', { textContent: label() }),
      status,
      ...(isApiProvider(id) ? keyControls(id) : []),
      ...(id === 'chrome' ? chromeControls() : []),
      row(t('ui_model'), modelSelect),
      // Chrome has one model, Gemini Nano: nothing to add.
      ...(id === 'chrome' ? [] : [row(t('options_more_models'), extra)]),
    );
  });

  /** The download of Chrome's model, while it is not on this computer. It does not change the provider. */
  function chromeControls(): HTMLElement[] {
    const download = deps.chromeDownload ?? (deps.chromeState === 'downloadable' || deps.chromeState === 'downloading' ? deps.chromeState : undefined);
    if (!download) return [];
    const button = el('button', { type: 'button', name: 'download-chrome', textContent: t('options_chrome_download') });
    const bar = el('progress', { max: 1, value: 0 });
    bar.hidden = true;
    const note = el('p', { className: 'help' });
    button.addEventListener('click', () => {
      if (!deps.onDownloadChrome) return;
      button.disabled = true;
      // Called at once: Chrome starts the download only inside the click.
      void deps
        .onDownloadChrome((fraction) => {
          bar.hidden = false;
          bar.value = fraction;
          note.textContent = t('setup_chrome_downloading').replace('{percent}', `${Math.round(fraction * 100)} %`);
        })
        .then((done) => {
          note.textContent = done ? t('options_ready') : t('setup_chrome_failed');
        }, () => (note.textContent = t('setup_chrome_failed')))
        .finally(() => (button.disabled = false));
    });
    return [el('div', { className: 'row' }, el('span', {}), button), bar, note];
  }

  root.replaceChildren(
    el('h1', { textContent: t('options_title') }),
    el(
      'fieldset',
      {},
      el('legend', { textContent: t('options_defaults') }),
      row(t('options_ui_language'), uiLanguage),
      row(t('options_display_mode'), displayMode),
      ...(deps.chromeState !== undefined ? [row(t('options_close_panel'), closePanel)] : []),
      row(t('ui_provider'), provider),
      row(t('ui_length'), length),
      row(t('ui_language'), language),
      row(t('ui_style'), style),
      row(t('options_history'), historyControls),
    ),
    el(
      'fieldset',
      {},
      el('legend', { textContent: t('options_styles') }),
      el('p', { className: 'help', textContent: t('options_styles_help') }),
      styleList,
      addStyle,
    ),
    modelsInfo(),
    ...providerSections,
    el('p', { className: 'help', textContent: `${t('options_help')} ${t('options_api_help')}` }),
  );
  /** The key of an API provider: Save (and for compatible, its address and model), or Remove. */
  function keyControls(id: ApiProviderId): HTMLElement[] {
    const saved = deps.apiAccess?.[id];
    const message = el('p', { className: 'key-error' });
    message.hidden = true;
    if (saved) {
      const tail = keyTail(saved.key);
      const text = tail ? t('options_api_saved').replace('{tail}', tail) : t('options_api_saved_plain');
      const remove = el('button', { type: 'button', name: `remove-key-${id}`, textContent: t('options_api_remove') });
      remove.addEventListener('click', () => {
        remove.disabled = true;
        void deps.onRemoveKey?.(id).finally(() => (remove.disabled = false));
      });
      const where = saved.baseUrl ? el('p', { className: 'help', textContent: saved.baseUrl }) : null;
      // Shown when the status says the address is no longer allowed (taken back in the browser).
      const host = (() => {
        try {
          return new URL(saved.baseUrl ?? (id === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com')).hostname;
        } catch {
          return '';
        }
      })();
      const grant = el('button', { type: 'button', name: `grant-key-${id}`, textContent: t('options_api_grant').replace('{host}', host) });
      grant.hidden = true;
      grant.addEventListener('click', () => {
        if (!deps.onGrantKey) return;
        // Called at once: the browser asks only inside a click.
        void deps.onGrantKey(id).catch(() => false);
      });
      grantButtons.set(id, grant);
      return [...(where ? [where] : []), el('div', { className: 'row' }, el('span', { textContent: text }), el('span', {}, grant, ' ', remove))];
    }
    const key = el('input', { type: 'password', name: `key-${id}`, id: `key-${id}`, autocomplete: 'off', spellcheck: false });
    const controls: HTMLElement[] = [];
    let baseUrl: HTMLInputElement | null = null;
    let model: HTMLInputElement | null = null;
    if (id === 'compatible') {
      baseUrl = el('input', { type: 'url', name: `baseurl-${id}`, id: `baseurl-${id}`, placeholder: 'https://openrouter.ai/api/v1', spellcheck: false });
      model = el('input', { type: 'text', name: `apimodel-${id}`, id: `apimodel-${id}`, spellcheck: false });
      controls.push(row(t('options_api_base_url'), baseUrl));
    }
    controls.push(row(t('options_api_key'), key));
    if (model) controls.push(row(t('ui_model'), model));
    const save = el('button', { type: 'button', name: `save-key-${id}`, textContent: t('options_api_save') });
    save.addEventListener('click', () => {
      if (!deps.onSaveKey) return;
      const input: { key: string; baseUrl?: string; model?: string } = { key: key.value.trim() };
      if (baseUrl) input.baseUrl = baseUrl.value.trim();
      if (model) input.model = model.value.trim();
      save.disabled = true;
      message.hidden = true;
      // Called at once: the handler asks the browser for the address inside this click.
      void deps
        .onSaveKey(id, input)
        .then(
          (result) => {
            if (!result.ok) {
              message.textContent = t(`error_${result.code}`);
              message.hidden = false;
            }
          },
          () => {
            message.textContent = t('error_provider_failed');
            message.hidden = false;
          },
        )
        .finally(() => (save.disabled = false));
    });
    controls.push(el('div', { className: 'row' }, el('span', {}), save), message);
    return controls;
  }

  function modelsInfo() {
    const checked = el('span', {});
    checked.dataset.role = 'models-checked';
    if (deps.modelsCheckedAt) {
      const date = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
      checked.textContent = t('options_models_checked').replace('{date}', date.format(deps.modelsCheckedAt));
    } else {
      checked.textContent = t('options_models_never');
    }
    const info = el('p', { className: 'models-info' }, checked, ' ', el('span', { textContent: t('options_models_auto') }));
    if (deps.onRefreshModels) {
      const refresh = el('button', { name: 'refresh-models', type: 'button', textContent: t('options_models_refresh') });
      refresh.addEventListener('click', () => {
        refresh.disabled = true;
        void deps.onRefreshModels!().finally(() => (refresh.disabled = false));
      });
      info.append(' ', refresh);
    }
    return info;
  }

  if (deps.version) root.append(el('p', { className: 'version', textContent: `v${deps.version}` }));

  return { ready: Promise.all(statusChecks).then(() => undefined) };
}
