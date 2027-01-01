import {
  paperDisplaySettings,
  type TradeLabelAlignment,
  type TradePnlDisplayMode,
} from './paperDisplaySettings';
import { subscribeLocale, t } from '../i18n';

const TAB_TEST_ID = 'sd-tab-paper-trading';
const PANE_TEST_ID = 'sd-pane-paper-trading';

function restoreNativePanes(paneHost: HTMLElement): void {
  for (const child of Array.from(paneHost.children)) {
    if (child instanceof HTMLElement && child.dataset.gzCustomSettingsPane !== '1') {
      child.style.display = '';
    }
  }
}

function createSectionTitle(text: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'of-sd-paper-section-title';
  el.textContent = text;
  return el;
}

function createCheckboxRow(opts: {
  label: string;
  hint?: string;
  testId: string;
  onChange: (checked: boolean) => void;
}): { row: HTMLLabelElement; input: HTMLInputElement } {
  const row = document.createElement('label');
  row.className = 'of-sd-paper-row of-sd-paper-row--check';

  const labelWrap = document.createElement('span');
  labelWrap.className = 'of-sd-paper-label-wrap';

  const title = document.createElement('span');
  title.className = 'of-sd-paper-label';
  title.textContent = opts.label;
  labelWrap.appendChild(title);

  if (opts.hint) {
    const hint = document.createElement('span');
    hint.className = 'of-sd-paper-hint';
    hint.textContent = opts.hint;
    labelWrap.appendChild(hint);
  }

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'of-sd-paper-checkbox';
  input.dataset.testid = opts.testId;
  input.addEventListener('change', () => opts.onChange(input.checked));

  row.append(labelWrap, input);
  return { row, input };
}

function createSelectRow<T extends string>(opts: {
  label: string;
  testId: string;
  choices: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}): { row: HTMLDivElement; select: HTMLSelectElement } {
  const row = document.createElement('div');
  row.className = 'of-sd-paper-row';

  const labelEl = document.createElement('span');
  labelEl.className = 'of-sd-paper-label';
  labelEl.textContent = opts.label;

  const select = document.createElement('select');
  select.className = 'of-sd-paper-select';
  select.dataset.testid = opts.testId;
  for (const c of opts.choices) {
    const opt = document.createElement('option');
    opt.value = c.value;
    opt.textContent = c.label;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => opts.onChange(select.value as T));

  row.append(labelEl, select);
  return { row, select };
}

const hookedDialogs = new WeakSet<HTMLElement>();

/**
 * Mounts a native-feeling "模拟交易" tab into Vela's Chart Settings dialog (`.vela-dialog--settings`),
 * persisting updates via `paperDisplaySettings` and automatically re-mounting if Vela rebuilds its
 * rail/pane DOM on theme change or native reset.
 */
export function mountPaperTradingSettingsTab(dialogEl: HTMLElement): void {
  if (hookedDialogs.has(dialogEl)) return;
  hookedDialogs.add(dialogEl);

  let paperTabActive = false;
  let currentUnsub: (() => void) | null = null;
  let currentRailCleanup: (() => void) | null = null;
  let statusResetTimer: number | null = null;

  const teardownCurrentPane = () => {
    currentUnsub?.();
    currentUnsub = null;
    currentRailCleanup?.();
    currentRailCleanup = null;
    if (statusResetTimer !== null) {
      window.clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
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
    tabBtn.textContent = t('模拟交易', 'Paper Trading');

    const paneEl = document.createElement('div');
    paneEl.className = 'of-sd-paper-pane';
    paneEl.dataset.testid = PANE_TEST_ID;
    paneEl.dataset.gzCustomSettingsPane = '1';
    paneEl.style.display = 'none';

    // Section 1: Display Visibility
    paneEl.appendChild(createSectionTitle(t('图表显示（实时模拟 & K线回放共用）', 'Chart Display (Shared: Paper & Replay)')));

    const showPositionsCtl = createCheckboxRow({
      label: t('显示持仓', 'Show Positions'),
      hint: t('在图表绘制持仓入场价格线与持仓浮盈标签', 'Draw entry price lines and unrealized PnL labels'),
      testId: 'sd-paper-show-positions',
      onChange: (checked) => paperDisplaySettings.update({ showPositions: checked }),
    });

    const showSlTpLinesCtl = createCheckboxRow({
      label: t('显示止盈止损线 (SL / TP)', 'Show SL / TP Lines'),
      testId: 'sd-paper-show-sltp-lines',
      onChange: (checked) => paperDisplaySettings.update({ showSlTpLines: checked }),
    });

    const showSlTpZonesCtl = createCheckboxRow({
      label: t('显示止盈止损盈亏区（阴影带）', 'Show SL / TP Zones'),
      testId: 'sd-paper-show-sltp-zones',
      onChange: (checked) => paperDisplaySettings.update({ showSlTpZones: checked }),
    });

    const showPendingCtl = createCheckboxRow({
      label: t('显示条件挂单', 'Show Pending Orders'),
      hint: t('限价单与突破单价格虚线及挂单标签', 'Dashed price lines and labels for limit/stop orders'),
      testId: 'sd-paper-show-pending',
      onChange: (checked) => paperDisplaySettings.update({ showPendingOrders: checked }),
    });

    const showExecCtl = createCheckboxRow({
      label: t('显示历史成交标记与连线', 'Show Execution Markers & Links'),
      hint: t('已平仓单的入场三角、出场圆点、连接线与净盈亏徽章', 'Entry triangles, exit dots, connector lines and PnL badges'),
      testId: 'sd-paper-show-executions',
      onChange: (checked) => paperDisplaySettings.update({ showExecutionMarkers: checked }),
    });

    paneEl.append(
      showPositionsCtl.row,
      showSlTpLinesCtl.row,
      showSlTpZonesCtl.row,
      showPendingCtl.row,
      showExecCtl.row
    );

    // Section 2: Label Styles
    paneEl.appendChild(createSectionTitle(t('标签样式', 'Label Style')));

    const pnlModeCtl = createSelectRow<TradePnlDisplayMode>({
      label: t('持仓盈亏显示格式', 'Position PnL Format'),
      testId: 'sd-paper-pnl-mode',
      choices: [
        { value: 'money', label: t('金额 ($)', 'Amount ($)') },
        { value: 'percent', label: t('收益率 (%)', 'Return (%)') },
        { value: 'r', label: t('R 倍数', 'R-Multiple') },
        { value: 'full', label: t('完整 ($ · % · R)', 'Full ($ · % · R)') },
      ],
      onChange: (val) => paperDisplaySettings.update({ pnlDisplayMode: val }),
    });

    const labelAlignCtl = createSelectRow<TradeLabelAlignment>({
      label: t('价格标签对齐位置', 'Price Label Alignment'),
      testId: 'sd-paper-label-align',
      choices: [
        { value: 'right', label: t('右侧（默认）', 'Right (Default)') },
        { value: 'left', label: t('左侧', 'Left') },
      ],
      onChange: (val) => paperDisplaySettings.update({ labelAlignment: val }),
    });

    paneEl.append(pnlModeCtl.row, labelAlignCtl.row);

    // Section 3: Interactions
    paneEl.appendChild(createSectionTitle(t('交互与快捷下单', 'Interactions & Quick Orders')));

    const quickOrderCtl = createCheckboxRow({
      label: t('右键菜单显示快捷模拟下单', 'Show Quick Paper Orders in Context Menu'),
      hint: t('非回放模式下，右键图表空白处显示「模拟买入 / 模拟卖出」', 'Show Paper Buy / Sell on chart right-click outside replay'),
      testId: 'sd-paper-quick-order',
      onChange: (checked) => paperDisplaySettings.update({ showContextQuickOrder: checked }),
    });
    paneEl.appendChild(quickOrderCtl.row);

    // Footer reset row
    const footerRow = document.createElement('div');
    footerRow.className = 'of-sd-paper-footer';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'vela-sd-btn';
    resetBtn.dataset.testid = 'sd-paper-reset-defaults';
    resetBtn.textContent = t('恢复默认显示', 'Reset Defaults');

    const statusMsg = document.createElement('span');
    statusMsg.className = 'of-sd-paper-status';

    resetBtn.addEventListener('click', () => {
      paperDisplaySettings.reset();
      statusMsg.textContent = t('已恢复默认设置', 'Defaults restored');
      if (statusResetTimer !== null) window.clearTimeout(statusResetTimer);
      statusResetTimer = window.setTimeout(() => {
        statusMsg.textContent = '';
      }, 2200);
    });

    footerRow.append(resetBtn, statusMsg);
    paneEl.appendChild(footerRow);

    const syncControls = () => {
      const cfg = paperDisplaySettings.getSnapshot();
      showPositionsCtl.input.checked = cfg.showPositions;
      showSlTpLinesCtl.input.checked = cfg.showSlTpLines;
      showSlTpZonesCtl.input.checked = cfg.showSlTpZones;
      showPendingCtl.input.checked = cfg.showPendingOrders;
      showExecCtl.input.checked = cfg.showExecutionMarkers;
      quickOrderCtl.input.checked = cfg.showContextQuickOrder;
      pnlModeCtl.select.value = cfg.pnlDisplayMode;
      labelAlignCtl.select.value = cfg.labelAlignment;

      showSlTpLinesCtl.row.classList.toggle('vela-sd-soft', !cfg.showPositions);
      showSlTpZonesCtl.row.classList.toggle('vela-sd-soft', !cfg.showPositions);
    };

    syncControls();
    currentUnsub = paperDisplaySettings.subscribe(syncControls);

    const activatePaperTab = () => {
      paperTabActive = true;
      for (const tab of rail.querySelectorAll<HTMLElement>('.vela-sd-tab')) {
        tab.classList.toggle('on', tab === tabBtn);
      }
      for (const child of Array.from(paneHost.children)) {
        if (child instanceof HTMLElement) {
          child.style.display = child === paneEl ? 'block' : 'none';
        }
      }
      if (rail.classList.contains('open')) {
        rail.classList.remove('open');
        dialogEl.querySelector('.vela-sd-railscrim')?.classList.remove('open');
      }
      if (dialogEl.classList.contains('vela-sd-mobile')) {
        const titleEl = dialogEl.querySelector<HTMLElement>('.vela-dialog-title');
        if (titleEl) titleEl.textContent = t('模拟交易', 'Paper Trading');
      }
    };

    const deactivatePaperTab = (isNativeTarget: boolean) => {
      if (!paperTabActive) return;
      paperTabActive = false;
      tabBtn.classList.remove('on');
      paneEl.style.display = 'none';
      if (isNativeTarget) {
        restoreNativePanes(paneHost);
      }
    };

    const onTabClick = (e: MouseEvent) => {
      e.stopPropagation();
      activatePaperTab();
    };
    tabBtn.addEventListener('click', onTabClick);

    const onRailClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const clickedTab = target?.closest<HTMLElement>('.vela-sd-tab');
      if (clickedTab && clickedTab !== tabBtn) {
        const isCustomTab = clickedTab.dataset.gzCustomSettingsTab === '1';
        deactivatePaperTab(!isCustomTab);
      }
    };
    rail.addEventListener('click', onRailClickCapture, true);

    currentRailCleanup = () => {
      tabBtn.removeEventListener('click', onTabClick);
      rail.removeEventListener('click', onRailClickCapture, true);
    };

    const langTab = rail.querySelector('[data-testid="sd-tab-language"]');
    if (langTab) {
      rail.insertBefore(tabBtn, langTab);
    } else {
      rail.appendChild(tabBtn);
    }
    const langPane = paneHost.querySelector('[data-testid="sd-pane-language"]');
    if (langPane) {
      paneHost.insertBefore(paneEl, langPane);
    } else {
      paneHost.appendChild(paneEl);
    }

    if (paperTabActive) {
      activatePaperTab();
    }
  };

  mountIntoShell();

  const localeUnsub = subscribeLocale(() => {
    if (!dialogEl.isConnected) {
      localeUnsub();
      return;
    }
    teardownCurrentPane();
    dialogEl.querySelector(`[data-testid="${TAB_TEST_ID}"]`)?.remove();
    dialogEl.querySelector(`[data-testid="${PANE_TEST_ID}"]`)?.remove();
    mountIntoShell();
  });

  const observer = new MutationObserver(() => {
    if (!dialogEl.isConnected) {
      localeUnsub();
      teardownCurrentPane();
      observer.disconnect();
      return;
    }
    mountIntoShell();
  });
  observer.observe(dialogEl, { childList: true, subtree: true });
}
