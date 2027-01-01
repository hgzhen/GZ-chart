import { resolveTheme } from '@luxalgo/vela';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import {
  buildFieldControl,
  createColorField,
  disposeWithin,
  fieldRow,
  fieldSection,
  ownTeardown,
  SURFACE_CLOSE_EVENT,
} from '@luxalgo/vela/ui';
import { CLOUD_SYNC_APPLIED_EVENT, notifySyncedStorageChange } from './cloudSync';
import { getLocale, t } from '../i18n';

const getColorPickerI18n = () => ({
  locale: getLocale(),
  t(message: { id: string; defaultMessage: string } | string): string {
    if (typeof message === 'string') return message;
    if (message.id === 'ui.colorPicker.opacity') return t('不透明度', 'Opacity');
    if (message.id === 'ui.colorPicker.opacityPercent') return t('不透明度（%）', 'Opacity (%)');
    return message.defaultMessage;
  },
});

export const PRICE_LINE_SETTINGS_KEY = 'gzchart-price-line-settings-v1';

export type PriceLineColorMode = 'follow_candle' | 'custom';
export type PriceLineStyle = 'dotted' | 'dashed' | 'solid';

export interface PriceLineSettings {
  mode: PriceLineColorMode;
  color: string;
  width: number;
  style: PriceLineStyle;
  applyToLabel: boolean;
}

export const DEFAULT_PRICE_LINE_SETTINGS: PriceLineSettings = {
  mode: 'follow_candle',
  color: '#2962ff',
  width: 1,
  style: 'dotted',
  applyToLabel: true,
};

const STYLE_CHOICES: Array<{ value: PriceLineStyle; labelZh: string; labelEn: string }> = [
  { value: 'dotted', labelZh: '点线', labelEn: 'Dotted' },
  { value: 'dashed', labelZh: '虚线', labelEn: 'Dashed' },
  { value: 'solid', labelZh: '实线', labelEn: 'Solid' },
];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i;

function normalizeColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (HEX_COLOR_RE.test(trimmed)) {
    if (trimmed.length === 4) {
      return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
    }
    if (trimmed.length === 5) {
      return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}${trimmed[4]}${trimmed[4]}`.toLowerCase();
    }
    return trimmed.toLowerCase();
  }
  if (RGB_COLOR_RE.test(trimmed)) {
    return trimmed.toLowerCase().replace(/\s+/g, ' ');
  }
  return fallback;
}

function normalizeSettings(raw: unknown): PriceLineSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PRICE_LINE_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const mode: PriceLineColorMode = obj.mode === 'custom' ? 'custom' : 'follow_candle';
  const color = normalizeColor(obj.color, DEFAULT_PRICE_LINE_SETTINGS.color);
  const rawWidth = Number(obj.width);
  const width =
    Number.isFinite(rawWidth) && rawWidth >= 0.5 && rawWidth <= 6
      ? rawWidth
      : DEFAULT_PRICE_LINE_SETTINGS.width;
  const style: PriceLineStyle =
    obj.style === 'dashed' || obj.style === 'solid' || obj.style === 'dotted'
      ? obj.style
      : DEFAULT_PRICE_LINE_SETTINGS.style;
  const applyToLabel =
    typeof obj.applyToLabel === 'boolean'
      ? obj.applyToLabel
      : DEFAULT_PRICE_LINE_SETTINGS.applyToLabel;
  return { mode, color, width, style, applyToLabel };
}

function readFromStorage(): PriceLineSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_PRICE_LINE_SETTINGS };
    }
    const raw = window.localStorage.getItem(PRICE_LINE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PRICE_LINE_SETTINGS };
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PRICE_LINE_SETTINGS };
  }
}

let currentSettings: PriceLineSettings = readFromStorage();
const listeners = new Set<(next: PriceLineSettings) => void>();
let globalEventsBound = false;

function emitListeners(): void {
  const snapshot = { ...currentSettings };
  for (const cb of listeners) {
    try {
      cb(snapshot);
    } catch {
      // ignore subscriber failure
    }
  }
}

function ensureGlobalSyncListeners(): void {
  if (globalEventsBound || typeof window === 'undefined') return;
  globalEventsBound = true;
  const reload = () => {
    currentSettings = readFromStorage();
    emitListeners();
  };
  window.addEventListener(CLOUD_SYNC_APPLIED_EVENT, reload);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === PRICE_LINE_SETTINGS_KEY) reload();
  });
}

export function getPriceLineSettings(): PriceLineSettings {
  ensureGlobalSyncListeners();
  return { ...currentSettings };
}

export function updatePriceLineSettings(patch: Partial<PriceLineSettings>): PriceLineSettings {
  ensureGlobalSyncListeners();
  currentSettings = normalizeSettings({ ...currentSettings, ...patch });
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRICE_LINE_SETTINGS_KEY, JSON.stringify(currentSettings));
      notifySyncedStorageChange(PRICE_LINE_SETTINGS_KEY);
    }
  } catch {
    // ignore storage errors
  }
  emitListeners();
  return { ...currentSettings };
}

export function subscribePriceLineSettings(cb: (next: PriceLineSettings) => void): () => void {
  ensureGlobalSyncListeners();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

interface ChromeCoords {
  priceToY: (p: number, scale: unknown, bounds: unknown) => number;
  visibleLogicalRange?: () => { from: number; to?: number };
}

interface ChromeRuntime {
  __gzOrigDrawPriceLine?: (
    ctx: CanvasRenderingContext2D,
    scene: Record<string, any>,
    coords: ChromeCoords,
    theme: Record<string, any>,
    dataW: number,
    pricePane: { collapsed?: boolean; bounds: { top: number; height: number }; scale: unknown } | null
  ) => void;
  drawPriceLineAndCountdown?: (
    ctx: CanvasRenderingContext2D,
    scene: Record<string, any>,
    coords: ChromeCoords,
    theme: Record<string, any>,
    dataW: number,
    pricePane: { collapsed?: boolean; bounds: { top: number; height: number }; scale: unknown } | null
  ) => void;
}

interface RendererPortRuntime {
  chrome?: ChromeRuntime;
  scheduler?: { invalidate?: (level: number) => void };
}

function buildColoredStyleClone(style: Record<string, any>, color: string): Record<string, any> {
  return {
    ...style,
    bars: { ...(style.bars || {}), upColor: color, downColor: color },
    line: { ...(style.line || {}), color },
    columns: { ...(style.columns || {}), upColor: color, downColor: color },
    area: { ...(style.area || {}), lineColor: color },
    baseline: { ...(style.baseline || {}), topLineColor: color, bottomLineColor: color },
    candle: {
      ...(style.candle || {}),
      upColor: color,
      downColor: color,
      borderUpColor: color,
      borderDownColor: color,
      wickUpColor: color,
      wickDownColor: color,
    },
  };
}

function resolveNativePriceLineColor(
  scene: Record<string, any>,
  coords: ChromeCoords,
  theme: Record<string, any>,
  last: Record<string, any>
): string {
  const st = scene?.style || {};
  const upFallback = theme?.upColor ?? '#089981';
  const downFallback = theme?.downColor ?? '#f23645';
  switch (scene?.priceStyle) {
    case 'bars':
      return Number(last.close) >= Number(last.open)
        ? st.bars?.upColor ?? upFallback
        : st.bars?.downColor ?? downFallback;
    case 'line':
    case 'linemarkers':
    case 'stepline':
      return st.line?.color ?? upFallback;
    case 'columns': {
      const bars = Array.isArray(scene?.bars) ? scene.bars : [];
      const prev = bars.length >= 2 ? bars[bars.length - 2] : null;
      const up = prev
        ? Number(last.close) >= Number(prev.close)
        : Number(last.close) >= Number(last.open);
      return up ? st.columns?.upColor ?? upFallback : st.columns?.downColor ?? downFallback;
    }
    case 'area':
      return st.area?.lineColor ?? upFallback;
    case 'baseline': {
      const bars = Array.isArray(scene?.bars) ? scene.bars : [];
      const fromIdx = Math.max(0, Math.floor(coords.visibleLogicalRange?.().from ?? 0));
      const baseline = scene?.baselineValue ?? bars[fromIdx]?.close ?? 0;
      return Number(last.close) >= Number(baseline)
        ? st.baseline?.topLineColor ?? upFallback
        : st.baseline?.bottomLineColor ?? downFallback;
    }
    default: {
      const c = st.candle || {};
      const ov = scene?.candleOverride;
      const up = Number(last.close) >= Number(last.open);
      const bodyVisible = ov?.bodyVisible ?? c.bodyVisible ?? true;
      const borderVisible = ov?.borderVisible ?? c.borderVisible ?? true;
      const body = up
        ? ov?.upColor ?? c.upColor ?? upFallback
        : ov?.downColor ?? c.downColor ?? downFallback;
      if (!bodyVisible && borderVisible) {
        return (
          (up
            ? ov?.borderUpColor ?? c.borderUpColor
            : ov?.borderDownColor ?? c.borderDownColor) ?? body
        );
      }
      return body;
    }
  }
}

function applyDash(ctx: CanvasRenderingContext2D, style: PriceLineStyle): void {
  if (style === 'dashed') {
    ctx.setLineDash([6, 4]);
  } else if (style === 'dotted') {
    ctx.setLineDash([2, 3]);
  } else {
    ctx.setLineDash([]);
  }
}

/**
 * Patches Vela's `chrome.drawPriceLineAndCountdown` on every cell in the workspace so users
 * can customize the last price line color, width, dash style, and optional right-axis tag color
 * while keeping Vela's native countdown timer, formatting, and contrast logic untouched.
 */
export function installCustomPriceLineRenderer(ws: VelaWorkspace): () => void {
  const patchedChromes = new Set<ChromeRuntime>();
  const cellChromes = new Map<string, ChromeRuntime>();

  const restoreChrome = (chrome: ChromeRuntime | undefined) => {
    if (!chrome) return;
    if (chrome.__gzOrigDrawPriceLine) {
      chrome.drawPriceLineAndCountdown = chrome.__gzOrigDrawPriceLine;
      delete chrome.__gzOrigDrawPriceLine;
    }
    patchedChromes.delete(chrome);
  };

  const patchCell = (cell: { id?: string; chart?: unknown }) => {
    const port = (cell.chart as unknown as { rendererPort?: RendererPortRuntime } | undefined)
      ?.rendererPort;
    const chrome = port?.chrome;
    if (!chrome || typeof chrome.drawPriceLineAndCountdown !== 'function') return;
    if (cell.id) {
      const prev = cellChromes.get(cell.id);
      if (prev && prev !== chrome) restoreChrome(prev);
      cellChromes.set(cell.id, chrome);
    }
    if (chrome.__gzOrigDrawPriceLine) {
      patchedChromes.add(chrome);
      return;
    }

    const origDraw = chrome.drawPriceLineAndCountdown;
    chrome.__gzOrigDrawPriceLine = origDraw;
    patchedChromes.add(chrome);

    chrome.drawPriceLineAndCountdown = function patchedDrawPriceLineAndCountdown(
      ctx,
      scene,
      coords,
      theme,
      dataW,
      pricePane
    ) {
      const cfg = getPriceLineSettings();
      if (cfg.mode === 'follow_candle' && cfg.width === 1 && cfg.style === 'dotted') {
        origDraw.call(this, ctx, scene, coords, theme, dataW, pricePane);
        return;
      }

      const n = Array.isArray(scene?.bars) ? scene.bars.length : 0;
      const canDraw = Boolean(
        pricePane &&
          n > 0 &&
          !scene.candlesHidden &&
          !pricePane.collapsed &&
          pricePane.bounds.height > 0
      );
      const origShowPriceLine = Boolean(scene?.showPriceLine);
      const origStyle = scene?.style;
      const origCandleOverride = scene?.candleOverride;
      const origUp = theme?.upColor;
      const origDown = theme?.downColor;
      const last = n > 0 ? scene.bars[n - 1] : null;
      const strokeColor =
        cfg.mode === 'custom'
          ? cfg.color
          : last
            ? resolveNativePriceLineColor(scene, coords, theme, last)
            : theme?.upColor ?? '#2962ff';

      try {
        scene.showPriceLine = false;
        if (cfg.mode === 'custom' && cfg.applyToLabel && theme && origStyle) {
          theme.upColor = cfg.color;
          theme.downColor = cfg.color;
          scene.candleOverride = null;
          scene.style = buildColoredStyleClone(origStyle, cfg.color);
        }
        origDraw.call(this, ctx, scene, coords, theme, dataW, pricePane);
      } finally {
        scene.showPriceLine = origShowPriceLine;
        scene.style = origStyle;
        scene.candleOverride = origCandleOverride;
        if (theme) {
          theme.upColor = origUp;
          theme.downColor = origDown;
        }
      }

      if (!canDraw || !origShowPriceLine || !pricePane || !last) return;
      if (!Number.isFinite(Number(last.close))) return;
      const y = coords.priceToY(last.close, pricePane.scale, pricePane.bounds);
      if (y < pricePane.bounds.top || y > pricePane.bounds.top + pricePane.bounds.height) return;

      const yy = Math.round(y) + 0.5;
      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = cfg.width;
      applyDash(ctx, cfg.style);
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(dataW, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };
  };

  const repaintAll = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      patchCell(cell);
      const port = (cell.chart as unknown as { rendererPort?: RendererPortRuntime } | undefined)
        ?.rendererPort;
      port?.scheduler?.invalidate?.(2);
    }
  };

  repaintAll();

  const unsubSettings = subscribePriceLineSettings(repaintAll);
  const wsTyped = ws as unknown as {
    on?: (evt: string, cb: (payload?: { id?: string; cell?: { id?: string } }) => void) => () => void;
  };
  const unsubCreated = wsTyped.on?.('cell:created', () => {
    repaintAll();
  });
  const unsubDestroyed = wsTyped.on?.('cell:destroyed', (payload) => {
    const id = payload?.id || payload?.cell?.id;
    if (!id) return;
    const chrome = cellChromes.get(id);
    if (chrome) {
      restoreChrome(chrome);
      cellChromes.delete(id);
    }
  });

  return () => {
    unsubSettings();
    unsubCreated?.();
    unsubDestroyed?.();
    for (const chrome of [...patchedChromes]) {
      restoreChrome(chrome);
    }
    cellChromes.clear();
  };
}

const hookedDialogs = new WeakSet<HTMLElement>();

/**
 * Mounts custom Last Price Line controls using Vela's native `@luxalgo/vela/ui` components
 * directly inside the `坐标与线条` field grid (right after `坐标边框颜色`, matching
 * `坐标边框颜色` and `十字光标` pixel-for-pixel).
 */
export function mountPriceLineSettingsControl(
  dialogEl: HTMLElement,
  getTheme: () => 'dark' | 'light'
): void {
  if (hookedDialogs.has(dialogEl)) return;
  hookedDialogs.add(dialogEl);

  let unsubStore: (() => void) | null = null;
  let observer: MutationObserver | null = null;
  let cleanupMounted: (() => void) | null = null;
  let tornDown = false;

  const disposeMounted = () => {
    unsubStore?.();
    unsubStore = null;
    cleanupMounted?.();
    cleanupMounted = null;
    for (const old of [...dialogEl.querySelectorAll('[data-gz-priceline-node="1"]')]) {
      disposeWithin(old as HTMLElement);
      old.remove();
    }
  };

  const onSurfaceClose = (ev: Event) => {
    if (ev.target === dialogEl || !dialogEl.isConnected) {
      fullTeardown();
    }
  };

  const fullTeardown = () => {
    if (tornDown) return;
    tornDown = true;
    disposeMounted();
    observer?.disconnect();
    observer = null;
    dialogEl.removeEventListener(SURFACE_CLOSE_EVENT, onSurfaceClose);
    document.removeEventListener(SURFACE_CLOSE_EVENT, onSurfaceClose);
  };

  const ensureMounted = () => {
    if (tornDown || !dialogEl.isConnected) return;
    const anchor =
      (dialogEl.querySelector(
        '[data-sd-id="scales.price-scale.border-color"]'
      ) as HTMLElement | null) ??
      (dialogEl.querySelector(
        '[data-sd-id="scales.price-scale.last-price-line"]'
      ) as HTMLElement | null);
    if (!anchor) return;
    if (anchor.nextElementSibling?.getAttribute('data-testid') === 'sd-priceline-section') {
      return;
    }

    disposeMounted();

    const themeMode = getTheme();
    const chartTheme = resolveTheme(themeMode);
    const initCfg = getPriceLineSettings();

    const sectionEl = fieldSection(t('最新价线', 'Last Price Line'));
    sectionEl.dataset.testid = 'sd-priceline-section';
    sectionEl.dataset.gzPricelineNode = '1';

    const colorCtrl = createColorField({
      shape: 'circle',
      theme: chartTheme,
      i18n: getColorPickerI18n(),
      getVal: () => {
        const cfg = getPriceLineSettings();
        return cfg.mode === 'custom' ? cfg.color : themeMode === 'light' ? '#787b86' : '#9598a1';
      },
      onVal: (v) => updatePriceLineSettings({ mode: 'custom', color: v }),
    });
    colorCtrl.el.dataset.testid = 'sd-priceline-color';
    colorCtrl.el.setAttribute('aria-label', t('最新价线颜色', 'Last price line color'));

    const modeHintEl = document.createElement('span');
    modeHintEl.className = 'of-sd-priceline-hint';
    modeHintEl.dataset.testid = 'sd-priceline-mode-hint';
    modeHintEl.textContent = t('跟随 K 线', 'Follow candle');

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'of-sd-priceline-reset';
    resetBtn.dataset.testid = 'sd-priceline-reset';
    resetBtn.textContent = t('恢复跟随', 'Reset');
    resetBtn.addEventListener('click', () => {
      updatePriceLineSettings({ mode: 'follow_candle' });
    });

    const colorRow = fieldRow({
      label: t('颜色', 'Color'),
      labelSize: 'sm',
      fit: true,
      className: 'vela-sd-row',
      control: [colorCtrl.el, modeHintEl, resetBtn],
    });
    colorRow.dataset.testid = 'sd-priceline-color-row';
    colorRow.dataset.gzPricelineNode = '1';

    const widthCtrl = buildFieldControl({
      kind: 'number',
      value: initCfg.width,
      min: 0.5,
      max: 6,
      step: 0.5,
      fill: false,
      commit: 'live',
      steppers: true,
      onChange: (v) => updatePriceLineSettings({ width: v }),
      sync: () => getPriceLineSettings().width,
    });
    widthCtrl.el.dataset.testid = 'sd-priceline-width';

    const widthRow = fieldRow({
      label: t('宽度', 'Width'),
      labelSize: 'sm',
      className: 'vela-sd-row',
      control: [widthCtrl.el],
    });
    widthRow.dataset.testid = 'sd-priceline-width-row';
    colorRow.dataset.gzPricelineNode = '1';
    widthRow.dataset.gzPricelineNode = '1';

    const styleCtrl = buildFieldControl({
      kind: 'select',
      options: STYLE_CHOICES.map((c) => ({ value: c.value, label: t(c.labelZh, c.labelEn) })),
      value: initCfg.style,
      fill: false,
      theme: chartTheme,
      onChange: (v) => updatePriceLineSettings({ style: v as PriceLineStyle }),
      sync: () => getPriceLineSettings().style,
    });
    styleCtrl.el.dataset.testid = 'sd-priceline-style';

    const styleRow = fieldRow({
      label: t('样式', 'Style'),
      labelSize: 'sm',
      className: 'vela-sd-row',
      control: styleCtrl.el,
    });
    styleRow.dataset.testid = 'sd-priceline-style-row';
    styleRow.dataset.gzPricelineNode = '1';

    const applyLabelRow = fieldRow({
      label: t('同步右侧价格标签底色', 'Tint price axis label'),
      labelSize: 'sm',
      bool: true,
      toggle: {
        checked: initCfg.applyToLabel,
        onChange: (v) => updatePriceLineSettings({ applyToLabel: v }),
        get: () => getPriceLineSettings().applyToLabel,
      },
      control: [],
      className: 'vela-sd-bool',
    });
    applyLabelRow.dataset.testid = 'sd-priceline-apply-label-row';
    applyLabelRow.dataset.gzPricelineNode = '1';

    const nodes = [sectionEl, colorRow, widthRow, styleRow, applyLabelRow];
    anchor.after(...nodes);
    ownTeardown(sectionEl, disposeMounted);

    cleanupMounted = () => {
      colorCtrl.destroy();
      widthCtrl.destroy();
      styleCtrl.destroy();
    };

    const syncUi = (cfg: PriceLineSettings) => {
      modeHintEl.style.display = cfg.mode === 'custom' ? 'none' : '';
      resetBtn.style.display = cfg.mode === 'custom' ? '' : 'none';
      applyLabelRow.classList.toggle('vela-sd-soft', cfg.mode !== 'custom');
      const syncEvent = new Event('vela-sync');
      colorCtrl.el.dispatchEvent(syncEvent);
      widthCtrl.el.dispatchEvent(new Event('vela-sync'));
      styleCtrl.el.dispatchEvent(new Event('vela-sync'));
      applyLabelRow.dispatchEvent(new Event('vela-sync'));
    };

    syncUi(initCfg);
    unsubStore = subscribePriceLineSettings(syncUi);
  };

  ensureMounted();

  dialogEl.addEventListener(SURFACE_CLOSE_EVENT, onSurfaceClose);
  document.addEventListener(SURFACE_CLOSE_EVENT, onSurfaceClose);

  observer = new MutationObserver(() => {
    if (!dialogEl.isConnected) {
      fullTeardown();
      return;
    }
    ensureMounted();
  });
  observer.observe(dialogEl, { childList: true, subtree: true });
}
