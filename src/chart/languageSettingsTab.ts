import {
  getLocale,
  setLocale,
  subscribeLocale,
  SUPPORTED_LOCALES,
  t,
  type AppLocale,
} from '../i18n';

const TAB_TEST_ID = 'sd-tab-language';
const PANE_TEST_ID = 'sd-pane-language';

const CHECK_SVG =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5L6.5 11.5L12.5 4.5"/></svg>';

const hookedDialogs = new WeakSet<HTMLElement>();

function getLanguageTabLabel(locale: AppLocale): string {
  const localized = t('语言', 'Language', locale);
  return locale === 'en' ? localized : `${localized} (Language)`;
}

function restoreNativePanes(paneHost: HTMLElement): void {
  for (const child of Array.from(paneHost.children)) {
    if (child instanceof HTMLElement && child.dataset.gzCustomSettingsPane !== '1') {
      child.style.display = '';
    }
  }
}

/**
 * Mounts a dedicated "Language" tab into Vela's Chart Settings dialog (`.vela-dialog--settings`),
 * supporting all 8 GZchart locales without reloading the page.
 */
export function mountLanguageSettingsTab(dialogEl: HTMLElement): void {
  if (hookedDialogs.has(dialogEl)) return;
  hookedDialogs.add(dialogEl);

  let langTabActive = false;
  let currentUnsub: (() => void) | null = null;
  let currentRailCleanup: (() => void) | null = null;

  const teardownCurrentPane = () => {
    currentUnsub?.();
    currentUnsub = null;
    currentRailCleanup?.();
    currentRailCleanup = null;
  };

  const mountIntoShell = () => {
    const rail = dialogEl.querySelector<HTMLElement>('.vela-sd-rail');
    const paneHost = dialogEl.querySelector<HTMLElement>('.vela-sd-pane');
    if (!rail || !paneHost) return;
    if (rail.querySelector(`[data-testid="${TAB_TEST_ID}"]`)) return;

    teardownCurrentPane();

    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = 'vela-sd-tab';
    tabBtn.dataset.testid = TAB_TEST_ID;
    tabBtn.dataset.gzCustomSettingsTab = '1';

    const paneEl = document.createElement('div');
    paneEl.className = 'of-sd-lang-pane';
    paneEl.dataset.testid = PANE_TEST_ID;
    paneEl.dataset.gzCustomSettingsPane = '1';
    paneEl.style.display = 'none';

    const titleEl = document.createElement('div');
    titleEl.className = 'of-sd-lang-title';

    const hintEl = document.createElement('p');
    hintEl.className = 'of-sd-lang-hint';

    const listEl = document.createElement('div');
    listEl.className = 'of-sd-lang-list';
    listEl.setAttribute('role', 'radiogroup');

    const optionButtons = new Map<AppLocale, HTMLButtonElement>();

    for (const opt of SUPPORTED_LOCALES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'of-sd-lang-item';
      btn.dataset.testid = `sd-lang-opt-${opt.id}`;
      btn.setAttribute('role', 'radio');

      const left = document.createElement('span');
      left.className = 'of-sd-lang-item-left';

      const native = document.createElement('span');
      native.className = 'of-sd-lang-native';
      native.textContent = opt.nativeLabel;
      left.appendChild(native);

      if (opt.englishLabel !== opt.nativeLabel) {
        const sub = document.createElement('span');
        sub.className = 'of-sd-lang-sub';
        sub.textContent = opt.englishLabel;
        left.appendChild(sub);
      }

      const check = document.createElement('span');
      check.className = 'of-sd-lang-check';
      check.innerHTML = CHECK_SVG;

      btn.append(left, check);
      btn.addEventListener('click', () => {
        setLocale(opt.id);
      });

      listEl.appendChild(btn);
      optionButtons.set(opt.id, btn);
    }

    paneEl.append(titleEl, hintEl, listEl);

    const syncLocaleUi = (activeLocale: AppLocale = getLocale()) => {
      const tabLabel = getLanguageTabLabel(activeLocale);
      tabBtn.textContent = tabLabel;
      titleEl.textContent = t('界面语言', 'Interface Language', activeLocale);
      hintEl.textContent = t(
        '切换后立即生效，同步更新图表与全部面板，无需刷新页面',
        'Applies immediately to chart and all panels without reloading',
        activeLocale
      );
      listEl.setAttribute('aria-label', tabLabel);

      for (const [id, btn] of optionButtons) {
        const isActive = id === activeLocale;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-checked', String(isActive));
      }

      if (langTabActive && dialogEl.classList.contains('vela-sd-mobile')) {
        const dlgTitle = dialogEl.querySelector<HTMLElement>('.vela-dialog-title');
        if (dlgTitle) dlgTitle.textContent = tabLabel;
      }
    };

    const activateLangTab = () => {
      langTabActive = true;
      for (const tab of rail.querySelectorAll<HTMLElement>('.vela-sd-tab')) {
        tab.classList.toggle('on', tab === tabBtn);
      }
      for (const child of Array.from(paneHost.children)) {
        if (child instanceof HTMLElement) {
          child.style.display = child === paneEl ? 'flex' : 'none';
        }
      }
      if (rail.classList.contains('open')) {
        rail.classList.remove('open');
        dialogEl.querySelector('.vela-sd-railscrim')?.classList.remove('open');
      }
      if (dialogEl.classList.contains('vela-sd-mobile')) {
        const dlgTitle = dialogEl.querySelector<HTMLElement>('.vela-dialog-title');
        if (dlgTitle) dlgTitle.textContent = getLanguageTabLabel(getLocale());
      }
    };

    const deactivateLangTab = (isNativeTarget: boolean) => {
      if (!langTabActive) return;
      langTabActive = false;
      tabBtn.classList.remove('on');
      paneEl.style.display = 'none';
      if (isNativeTarget) {
        restoreNativePanes(paneHost);
      }
    };

    const onTabClick = (e: MouseEvent) => {
      e.stopPropagation();
      activateLangTab();
    };
    tabBtn.addEventListener('click', onTabClick);

    const onRailClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const clickedTab = target?.closest<HTMLElement>('.vela-sd-tab');
      if (clickedTab && clickedTab !== tabBtn) {
        const isCustomTab = clickedTab.dataset.gzCustomSettingsTab === '1';
        deactivateLangTab(!isCustomTab);
      }
    };
    rail.addEventListener('click', onRailClickCapture, true);

    currentRailCleanup = () => {
      tabBtn.removeEventListener('click', onTabClick);
      rail.removeEventListener('click', onRailClickCapture, true);
    };

    syncLocaleUi();
    currentUnsub = subscribeLocale((nextLocale) => {
      syncLocaleUi(nextLocale);
    });

    rail.appendChild(tabBtn);
    paneHost.appendChild(paneEl);

    if (langTabActive) {
      activateLangTab();
    }
  };

  mountIntoShell();

  const observer = new MutationObserver(() => {
    if (!dialogEl.isConnected) {
      teardownCurrentPane();
      observer.disconnect();
      return;
    }
    mountIntoShell();
  });
  observer.observe(dialogEl, { childList: true, subtree: true });
}
