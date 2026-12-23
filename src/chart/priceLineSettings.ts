import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { CLOUD_SYNC_APPLIED_EVENT, notifySyncedStorageChange } from './cloudSync';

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

const QUICK_SWATCHES = [
  { color: '#2962ff', label: '蓝 (#2962ff)' },
  { color: '#f59e0b', label: '琥珀黄 (#f59e0b)' },
  { color: '#f23645', label: '红 (#f23645)' },
  { color: '#089981', label: '绿 (#089981)' },
  { color: '#ffffff', label: '白 (#ffffff)' },
  { color: '#111827', label: '黑 (#111827)' },
];

const WIDTH_CHOICES = [1, 1.5, 2, 3];

const STYLE_CHOICES: Array<{ value: PriceLineStyle; label: string }> = [
  { value: 'dotted', label: '点线' },
  { value: 'dashed', label: '虚线' },
  { value: 'solid', label: '实线' },
];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function normalizeColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
  }
  return trimmed.toLowerCase();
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

interface ChromeRuntime {
  __gzOrigDrawPriceLine?: (
    ctx: CanvasRenderingContext2D,
    scene: Record<string, any>,
    coords: { priceToY: (p: number, scale: unknown, bounds: unknown) => number },
    theme: Record<string, any>,
    dataW: number,
    pricePane: { collapsed?: boolean; bounds: { top: number; height: number }; scale: unknown } | null
  ) => void;
  drawPriceLineAndCountdown?: (
    ctx: CanvasRenderingContext2D,
    scene: Record<string, any>,
    coords: { priceToY: (p: number, scale: unknown, bounds: unknown) => number },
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
      borderUpColor: color,
      borderDownColor: color,
      wickUpColor: color,
      wickDownColor: color,
    },
  };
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

  const patchCell = (cell: { chart?: unknown }) => {
    const port = (cell.chart as { rendererPort?: RendererPortRuntime } | undefined)?.rendererPort;
    const chrome = port?.chrome;
    if (!chrome || typeof chrome.drawPriceLineAndCountdown !== 'function') return;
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
      if (cfg.mode !== 'custom') {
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

      try {
        scene.showPriceLine = false;
        if (cfg.applyToLabel && theme && origStyle) {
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

      if (!canDraw || !origShowPriceLine || !pricePane) return;
      const last = scene.bars[n - 1];
      if (!last || !Number.isFinite(Number(last.close))) return;
      const y = coords.priceToY(last.close, pricePane.scale, pricePane.bounds);
      if (y < pricePane.bounds.top || y > pricePane.bounds.top + pricePane.bounds.height) return;

      const yy = Math.round(y) + 0.5;
      ctx.save();
      ctx.strokeStyle = cfg.color;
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
    on?: (evt: string, cb: () => void) => () => void;
  };
  const unsubCreated = wsTyped.on?.('cell:created', () => {
    repaintAll();
  });

  return () => {
    unsubSettings();
    unsubCreated?.();
    for (const chrome of patchedChromes) {
      if (chrome.__gzOrigDrawPriceLine) {
        chrome.drawPriceLineAndCountdown = chrome.__gzOrigDrawPriceLine;
        delete chrome.__gzOrigDrawPriceLine;
      }
    }
    patchedChromes.clear();
  };
}

const hookedDialogs = new WeakSet<HTMLElement>();

/**
 * Mounts custom Last Price Line appearance controls directly beneath Vela's native
 * `最新价线` (`[data-sd-id="scales.price-scale.last-price-line"]`) row inside Chart Settings.
 */
export function mountPriceLineSettingsControl(dialogEl: HTMLElement): void {
  if (hookedDialogs.has(dialogEl)) return;
  hookedDialogs.add(dialogEl);

  let unsubStore: (() => void) | null = null;
  let observer: MutationObserver | null = null;

  const ensureMounted = () => {
    const anchor = dialogEl.querySelector(
      '[data-sd-id="scales.price-scale.last-price-line"]'
    ) as HTMLElement | null;
    if (!anchor) return;
    if (anchor.nextElementSibling?.getAttribute('data-testid') === 'sd-priceline-settings') {
      return;
    }
    dialogEl.querySelector('[data-testid="sd-priceline-settings"]')?.remove();

    const box = document.createElement('div');
    box.className = 'of-sd-priceline-box';
    box.dataset.testid = 'sd-priceline-settings';

    // Row 1: Mode selector + color picker + quick swatches
    const rowTop = document.createElement('div');
    rowTop.className = 'of-sd-priceline-row';

    const labelEl = document.createElement('span');
    labelEl.className = 'of-sd-priceline-label';
    labelEl.textContent = '价格线颜色';

    const controlsTop = document.createElement('div');
    controlsTop.className = 'of-sd-priceline-controls';

    const modeSelect = document.createElement('select');
    modeSelect.className = 'of-sd-paper-select of-sd-priceline-select';
    modeSelect.dataset.testid = 'sd-priceline-mode';
    for (const [value, text] of [
      ['follow_candle', '跟随 K 线'],
      ['custom', '自定义颜色'],
    ]) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = text;
      modeSelect.appendChild(opt);
    }

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'of-sd-priceline-color-input';
    colorInput.dataset.testid = 'sd-priceline-color';
    colorInput.title = '选择自定义价格线颜色';

    controlsTop.append(modeSelect, colorInput);
    rowTop.append(labelEl, controlsTop);

    // Row 2: Quick contrast swatches
    const swatchRow = document.createElement('div');
    swatchRow.className = 'of-sd-priceline-swatches';
    const swatchBtns: Array<{ color: string; btn: HTMLButtonElement }> = [];
    for (const sw of QUICK_SWATCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'of-sd-priceline-swatch';
      btn.style.backgroundColor = sw.color;
      btn.title = sw.label;
      btn.setAttribute('aria-label', sw.label);
      btn.addEventListener('click', () => {
        updatePriceLineSettings({ mode: 'custom', color: sw.color });
      });
      swatchBtns.push({ color: sw.color, btn });
      swatchRow.appendChild(btn);
    }

    // Row 3: Width & line style (visible in custom mode)
    const detailWrap = document.createElement('div');
    detailWrap.className = 'of-sd-priceline-details';

    const rowStyle = document.createElement('div');
    rowStyle.className = 'of-sd-priceline-row';

    const styleLabel = document.createElement('span');
    styleLabel.className = 'of-sd-priceline-label';
    styleLabel.textContent = '粗细与线型';

    const styleControls = document.createElement('div');
    styleControls.className = 'of-sd-priceline-controls';

    const widthSelect = document.createElement('select');
    widthSelect.className = 'of-sd-paper-select of-sd-priceline-select';
    widthSelect.dataset.testid = 'sd-priceline-width';
    for (const w of WIDTH_CHOICES) {
      const opt = document.createElement('option');
      opt.value = String(w);
      opt.textContent = `${w}px`;
      widthSelect.appendChild(opt);
    }

    const lineStyleSelect = document.createElement('select');
    lineStyleSelect.className = 'of-sd-paper-select of-sd-priceline-select';
    lineStyleSelect.dataset.testid = 'sd-priceline-style';
    for (const c of STYLE_CHOICES) {
      const opt = document.createElement('option');
      opt.value = c.value;
      opt.textContent = c.label;
      lineStyleSelect.appendChild(opt);
    }

    styleControls.append(widthSelect, lineStyleSelect);
    rowStyle.append(styleLabel, styleControls);

    // Row 4: Apply to right-axis tag
    const applyRow = document.createElement('label');
    applyRow.className = 'of-sd-priceline-check-row';
    const applyCheck = document.createElement('input');
    applyCheck.type = 'checkbox';
    applyCheck.className = 'of-sd-paper-checkbox';
    applyCheck.dataset.testid = 'sd-priceline-apply-label';
    const applyText = document.createElement('span');
    applyText.textContent = '同时修改右侧价格标签底色';
    applyRow.append(applyCheck, applyText);

    detailWrap.append(rowStyle, applyRow);
    box.append(rowTop, swatchRow, detailWrap);

    const syncUi = (cfg: PriceLineSettings) => {
      modeSelect.value = cfg.mode;
      colorInput.value = cfg.color;
      widthSelect.value = String(cfg.width);
      lineStyleSelect.value = cfg.style;
      applyCheck.checked = cfg.applyToLabel;
      detailWrap.style.display = cfg.mode === 'custom' ? 'flex' : 'none';
      for (const item of swatchBtns) {
        item.btn.classList.toggle(
          'is-active',
          cfg.mode === 'custom' && cfg.color.toLowerCase() === item.color.toLowerCase()
        );
      }
    };

    modeSelect.addEventListener('change', () => {
      updatePriceLineSettings({
        mode: modeSelect.value === 'custom' ? 'custom' : 'follow_candle',
      });
    });
    colorInput.addEventListener('input', () => {
      updatePriceLineSettings({ mode: 'custom', color: colorInput.value });
    });
    widthSelect.addEventListener('change', () => {
      updatePriceLineSettings({ mode: 'custom', width: Number(widthSelect.value) });
    });
    lineStyleSelect.addEventListener('change', () => {
      updatePriceLineSettings({
        mode: 'custom',
        style: lineStyleSelect.value as PriceLineStyle,
      });
    });
    applyCheck.addEventListener('change', () => {
      updatePriceLineSettings({ applyToLabel: applyCheck.checked });
    });

    anchor.insertAdjacentElement('afterend', box);
    syncUi(getPriceLineSettings());

    unsubStore?.();
    unsubStore = subscribePriceLineSettings(syncUi);
  };

  ensureMounted();

  observer = new MutationObserver(() => {
    if (!dialogEl.isConnected) {
      unsubStore?.();
      unsubStore = null;
      observer?.disconnect();
      observer = null;
      return;
    }
    ensureMounted();
  });
  observer.observe(dialogEl, { childList: true, subtree: true });
}
