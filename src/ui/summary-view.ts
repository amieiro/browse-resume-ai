import { t } from '@/lib/i18n';
import { LANGUAGES } from '@/lib/languages';
import { browserExport, type ExportActions } from '@/lib/export';
import { renderMarkdown } from '@/lib/markdown';
import { styleOptions } from '@/lib/styles';
import { formatUsage } from '@/lib/usage';
import { isApiProvider, providerIds, type ProviderId, type Settings, type SummaryLength } from '@/lib/settings';
import { providerLabel } from '@/providers/labels';
import { MAX_QUESTION_CHARS, type QaItem, type SummaryState } from '@/lib/summarizer';
import { exportMenu } from './export-menu';
import { createSetupCard, type SetupCardDeps } from './setup-card';

export interface SummaryViewHandlers {
  onRegenerate(): void;
  onSettingsChange(patch: Partial<Settings>): void;
  onOpenOptions(): void;
  onAsk(question: string): void;
  onOpenHistory(): void;
  /**
   * The "Allow reading <site>" button was clicked. Called inside the click, so the handler can ask
   * the browser for the permission (which needs a user gesture).
   */
  onAllowSite?(): void;
  /** Copy, download and open; the browser ones unless given (tests). */
  exportActions?: ExportActions;
  /**
   * With these, an error saying the chosen way is not set up at all (host_missing,
   * api_key_missing) shows the setup card instead: what already works, then the ways to set up.
   */
  setupInfo?(): Promise<{ ready: ProviderId[]; chrome?: 'downloadable' | 'downloading' }>;
  /** Downloads Chrome's model for the summary language; called inside the click. */
  onDownloadChrome?(language: string, onProgress: (fraction: number) => void): Promise<boolean>;
  onUseProvider?(id: ProviderId): void;
  onSaveKey?: SetupCardDeps['onSaveKey'];
  onOpenGuide?(): void;
}

/** Errors that mean nothing is set up for the chosen provider. */
const NOT_SET_UP = new Set(['host_missing', 'api_key_missing', 'chrome_download', 'chrome_unsupported', 'chrome_language']);
/** Of those, the ones that say why Chrome's model cannot be used, shown at the top of the card. */
const WITH_REASON = new Set(['chrome_unsupported', 'chrome_language']);

const LENGTHS: SummaryLength[] = ['short', 'medium', 'long'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  node.append(...children);
  return node;
}

function fillSelect(select: HTMLSelectElement, options: { value: string; label: string }[], value: string) {
  select.replaceChildren(...options.map((o) => el('option', { value: o.value, textContent: o.label })));
  select.value = value;
}

function labelled(label: string, select: HTMLSelectElement) {
  select.setAttribute('aria-label', label);
  select.title = label;
  return select;
}

/** The text Copy takes: a finished summary, or what arrived before an error. */
function copyableText(s: SummaryState): string {
  if (s.status === 'done' || (s.status === 'error' && s.text)) return s.text;
  return '';
}

export function mountSummaryView(root: HTMLElement, initial: Settings, handlers: SummaryViewHandlers) {
  let settings = initial;
  let state: SummaryState = { status: 'idle' };

  const provider = labelled(t('ui_provider'), el('select', { name: 'provider' }));
  const model = labelled(t('ui_model'), el('select', { name: 'model' }));
  const length = labelled(t('ui_length'), el('select', { name: 'length' }));
  const language = labelled(t('ui_language'), el('select', { name: 'language' }));
  const style = labelled(t('ui_style'), el('select', { name: 'style' }));
  const options = el('button', { name: 'options', type: 'button', className: 'icon', textContent: '⚙', title: t('ui_settings') });
  options.setAttribute('aria-label', t('ui_settings'));

  const source = el('p', { className: 'source', textContent: t('ui_selection') });
  source.dataset.role = 'source';
  const title = el('h1', { className: 'title' });
  const progress = el('div', { className: 'progress', textContent: t('ui_working') });
  progress.dataset.role = 'progress';
  const hint = el('p', { className: 'hint' });
  const error = el('div', { className: 'error' });
  error.setAttribute('role', 'alert');
  const errorText = el('p', {});
  const errorDetail = el('p', { className: 'detail' });
  errorDetail.dataset.role = 'detail';
  // Shown with "click the icon" when the extension may ask for access to the site of the last
  // summary (the tab went to another page of it): a click here asks the browser once for that site.
  const allowSite = el('button', { name: 'allow-site', type: 'button', className: 'allow-site' });
  allowSite.hidden = true;
  allowSite.addEventListener('click', () => handlers.onAllowSite?.());
  error.append(errorText, errorDetail, allowSite);
  const setupEnabled = Boolean(handlers.setupInfo && handlers.onUseProvider && handlers.onSaveKey && handlers.onOpenGuide);
  const setup = setupEnabled
    ? createSetupCard({
        onUse: (id) => handlers.onUseProvider!(id),
        onSaveKey: (id, input) => handlers.onSaveKey!(id, input),
        onOpenGuide: () => handlers.onOpenGuide!(),
        ...(handlers.onDownloadChrome ? { onDownloadChrome: (onProgress: (f: number) => void) => handlers.onDownloadChrome!(settings.language, onProgress) } : {}),
      })
    : null;
  const setupElement = setup?.element ?? el('section', { className: 'setup' });
  setupElement.hidden = true;
  let setupCheck = 0;
  const summary = el('div', { className: 'summary' });
  summary.dataset.role = 'summary';
  summary.setAttribute('aria-live', 'polite');
  const notice = el('p', { className: 'notice', textContent: t('ui_truncated') });
  const usage = el('p', { className: 'usage' });
  usage.dataset.role = 'usage';
  const qaList = el('div', { className: 'qa' });
  qaList.setAttribute('aria-live', 'polite');
  const question = el('input', { name: 'question', type: 'text', placeholder: t('ui_ask_placeholder'), maxLength: MAX_QUESTION_CHARS });
  question.setAttribute('aria-label', t('ui_ask_placeholder'));
  const ask = el('button', { name: 'ask', type: 'submit', textContent: t('ui_ask') });
  const askForm = el('form', { className: 'ask' }, question, ask);
  const history = el('button', { name: 'history', type: 'button', className: 'icon', textContent: '🕘', title: t('ui_history') });
  history.setAttribute('aria-label', t('ui_history'));
  const copy = el('button', { name: 'copy', type: 'button', textContent: t('ui_copy') });
  const regenerate = el('button', { name: 'regenerate', type: 'button', className: 'primary' });
  const exporter = exportMenu(() => {
    if (state.status !== 'done') return null;
    return { title: state.title, url: state.url, text: state.text, qa: state.qa, createdAt: Date.now() };
  }, handlers.exportActions ?? browserExport);

  root.replaceChildren(
    // Two rows: who summarizes (provider, model), then how (length, language, style).
    el(
      'header',
      { className: 'toolbar' },
      el('div', { className: 'toolbar-row' }, provider, model, options),
      el('div', { className: 'toolbar-row' }, length, language, style),
    ),
    el('main', {}, source, title, progress, hint, error, setupElement, summary, notice, usage, qaList),
    // The question field stays in the sticky footer, reachable however long the answers get.
    el('footer', { className: 'actions' }, askForm, el('div', { className: 'buttons' }, history, el('span', { className: 'spacer' }), exporter.element, copy, regenerate)),
  );

  function renderSelectors() {
    fillSelect(provider, providerIds().map((id) => ({ value: id, label: providerLabel(id) })), settings.provider);
    const list = settings.modelLists[settings.provider];
    // Chrome's one model has a fixed name; the others come from the catalog.
    const labels: Record<string, string> = { ...(settings.provider === 'chrome' ? { 'gemini-nano': 'Gemini Nano' } : {}), ...settings.modelLabels?.[settings.provider] };
    fillSelect(model, list.map((m) => ({ value: m, label: labels[m] ?? m })), settings.models[settings.provider]);
    fillSelect(length, LENGTHS.map((l) => ({ value: l, label: t(`length_${l}`) })), settings.length);
    fillSelect(language, LANGUAGES.map((l) => ({ value: l.code, label: l.nativeName })), settings.language);
    fillSelect(style, styleOptions(settings.customStyles, t), settings.style);
  }

  function renderState() {
    const s = state;
    const hasContent = s.status !== 'idle';
    title.textContent = hasContent ? s.title : '';
    title.hidden = !title.textContent;
    source.hidden = !(hasContent && s.source === 'selection');
    hint.hidden = s.status !== 'idle';
    hint.textContent = t('ui_idle_hint');
    progress.hidden = !(s.status === 'running' && !s.text);
    const showSetup = Boolean(setup) && s.status === 'error' && NOT_SET_UP.has(s.code);
    error.hidden = s.status !== 'error' || showSetup;
    if (showSetup) setup!.setReason(WITH_REASON.has(s.code) ? t(`error_${s.code}`) : null);
    if (showSetup && setupElement.hidden) {
      setup!.setReady([]);
      if (isApiProvider(settings.provider)) setup!.setService(settings.provider);
      const check = ++setupCheck;
      // While Chrome downloads its model (started in another window), look again every 5 seconds,
      // so the card offers it as soon as it is ready.
      const refresh = () =>
        void handlers.setupInfo!().then(
          (info) => {
            if (check !== setupCheck) return;
            setup!.setReady(info.ready.filter((id) => id !== settings.provider), info.chrome);
            if (info.chrome === 'downloading') setTimeout(() => check === setupCheck && refresh(), 5000);
          },
          () => {},
        );
      refresh();
    }
    if (!showSetup) setupCheck++;
    setupElement.hidden = !showSetup;
    // "Click the icon" is a step to take, not a failure: a calm notice, without the browser's
    // own message ("Missing host permission for the tab").
    const needsClick = s.status === 'error' && s.code === 'needs_click';
    error.classList.toggle('info', needsClick);
    error.setAttribute('role', needsClick ? 'status' : 'alert');
    errorText.textContent = s.status === 'error' ? t(`error_${s.code}`) : '';
    errorDetail.textContent = s.status === 'error' && !needsClick ? (s.detail ?? '') : '';
    errorDetail.hidden = !errorDetail.textContent;
    if (hasContent) renderMarkdown(s.text, summary);
    else summary.replaceChildren();
    notice.hidden = !(hasContent && s.truncated && s.text);
    // Under a finished summary: what it took, and whether it came from the cache (no new use).
    const used = s.status === 'done' ? formatUsage(s.usage, t, document.documentElement.lang) : '';
    usage.textContent = s.status === 'done' && s.cached ? [used, t('ui_usage_cached')].filter(Boolean).join(' · ') : used;
    usage.hidden = !usage.textContent;
    usage.title = s.status === 'done' && s.usage?.costUsd !== undefined && !s.usage.local ? t('ui_usage_cost_note') : '';
    copy.disabled = !copyableText(s);
    exporter.setDisabled(s.status !== 'done');
    regenerate.textContent = s.status === 'error' ? t('ui_try_again') : t('ui_regenerate');
    regenerate.hidden = s.status === 'idle' || (s.status === 'error' && s.code === 'needs_click');
    regenerate.disabled = s.status === 'running';
    renderQuestions(s.status === 'done' ? (s.qa ?? []) : []);
    askForm.hidden = s.status !== 'done';
  }

  function renderQuestions(items: QaItem[]) {
    qaList.replaceChildren(
      ...items.map((item) => {
        const answer = el('div', { className: 'answer' });
        if (item.answer) renderMarkdown(item.answer, answer);
        const used = item.status === 'done' ? formatUsage(item.usage, t, document.documentElement.lang) : '';
        if (used) answer.append(el('p', { className: 'usage', textContent: used, title: item.usage?.costUsd !== undefined && !item.usage.local ? t('ui_usage_cost_note') : '' }));
        else if (item.status === 'running') answer.append(el('div', { className: 'progress', textContent: t('ui_working') }));
        if (item.status === 'error') answer.append(el('div', { className: 'error', textContent: t(`error_${item.code ?? 'provider_failed'}`) }));
        return el('div', { className: 'qa-item' }, el('p', { className: 'question', textContent: item.question }), answer);
      }),
    );
    const busy = items.some((item) => item.status === 'running');
    question.disabled = busy;
    ask.disabled = busy;
  }

  provider.addEventListener('change', () => {
    settings = { ...settings, provider: provider.value as ProviderId };
    renderSelectors();
    handlers.onSettingsChange({ provider: settings.provider });
  });
  model.addEventListener('change', () => {
    settings = { ...settings, models: { ...settings.models, [settings.provider]: model.value } };
    handlers.onSettingsChange({ models: settings.models });
  });
  length.addEventListener('change', () => {
    settings = { ...settings, length: length.value as SummaryLength };
    handlers.onSettingsChange({ length: settings.length });
  });
  language.addEventListener('change', () => {
    settings = { ...settings, language: language.value };
    handlers.onSettingsChange({ language: settings.language });
  });
  style.addEventListener('change', () => {
    settings = { ...settings, style: style.value };
    handlers.onSettingsChange({ style: settings.style });
  });
  options.addEventListener('click', () => handlers.onOpenOptions());
  history.addEventListener('click', () => handlers.onOpenHistory());
  askForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = question.value.trim();
    if (!text || question.disabled) return;
    handlers.onAsk(text);
    question.value = '';
  });
  regenerate.addEventListener('click', () => handlers.onRegenerate());
  copy.addEventListener('click', () => {
    const text = copyableText(state);
    if (!text) return;
    void navigator.clipboard.writeText(text).then(() => {
      copy.textContent = t('ui_copied');
      setTimeout(() => (copy.textContent = t('ui_copy')), 1500);
    });
  });

  renderSelectors();
  renderState();

  return {
    setState(next: SummaryState) {
      state = next;
      renderState();
    },
    /** Shows the "Allow reading <site>" button for this host, or hides it (null). */
    setAllowSite(host: string | null) {
      allowSite.hidden = !host;
      allowSite.textContent = host ? t('ui_allow_site').replace('{site}', host) : '';
    },
    setSettings(next: Settings) {
      settings = next;
      renderSelectors();
    },
  };
}
