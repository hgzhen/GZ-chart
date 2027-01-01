import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { notifySyncedStorageChange } from './cloudSync';
import { estimateTimeframeMs } from './marketProvider';
import { getActiveChartBars } from './replayOverlay';
import { t, tf } from '../i18n';

export const LONG_POSITION_TYPE = 'position_long';
export const SHORT_POSITION_TYPE = 'position_short';

export const LONG_POSITION_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="4" y="3.5" width="16" height="9.5" rx="1.2" fill="currentColor" fill-opacity="0.26"/>' +
  '<rect x="4" y="13" width="16" height="7.5" rx="1.2" stroke-opacity="0.72"/>' +
  '<line x1="3" y1="13" x2="21" y2="13" stroke-width="2"/>' +
  '<path d="M12 10.2V6.3M9.8 8.4 12 6.2l2.2 2.2"/>' +
  '</svg>';

export const SHORT_POSITION_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="4" y="3.5" width="16" height="7.5" rx="1.2" stroke-opacity="0.72"/>' +
  '<rect x="4" y="11" width="16" height="9.5" rx="1.2" fill="currentColor" fill-opacity="0.26"/>' +
  '<line x1="3" y1="11" x2="21" y2="11" stroke-width="2"/>' +
  '<path d="M12 13.8v3.9M9.8 15.6 12 17.8l2.2-2.2"/>' +
  '</svg>';

interface ToolbarToolEntry {
  type: string;
  label: string;
  icon: string;
}

interface ToolbarSectionEntry {
  label: string;
  tools: ToolbarToolEntry[];
}

interface ToolbarGroupEntry {
  id: string;
  label: string;
  tools: ToolbarToolEntry[];
  sections?: ToolbarSectionEntry[];
}

export interface ToolbarDefinition {
  groups: ToolbarGroupEntry[];
}

const patchedPositionProtos = new WeakSet<object>();
const patchedPainterProtos = new WeakSet<object>();
const patchedLayerProtos = new WeakSet<object>();
const patchedPopupProtos = new WeakSet<object>();
const POPUP_POS_STORAGE_KEY = 'gzchart-dpop-pos-v1';
let currentPositionSymbol = '';

interface SavedPopupPos {
  left: number;
  top: number;
}

function loadSavedPopupPosition(): SavedPopupPos | null {
  try {
    const raw = window.localStorage.getItem(POPUP_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPopupPos>;
    if (
      parsed &&
      typeof parsed.left === 'number' &&
      Number.isFinite(parsed.left) &&
      typeof parsed.top === 'number' &&
      Number.isFinite(parsed.top)
    ) {
      return { left: parsed.left, top: parsed.top };
    }
  } catch {
    // ignore storage read failure
  }
  return null;
}

function savePopupPosition(pos: SavedPopupPos | null): void {
  try {
    if (!pos) {
      window.localStorage.removeItem(POPUP_POS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        POPUP_POS_STORAGE_KEY,
        JSON.stringify({ left: Math.round(pos.left), top: Math.round(pos.top) })
      );
    }
    notifySyncedStorageChange(POPUP_POS_STORAGE_KEY);
  } catch {
    // ignore storage write failure
  }
}

export function setPositionLabelSymbol(symbol: string): void {
  if (symbol) currentPositionSymbol = symbol;
}

const FX_CURRENCIES = new Set([
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'NZD',
  'CAD',
  'CHF',
  'CNH',
  'HKD',
  'SGD',
  'SEK',
  'NOK',
  'MXN',
  'ZAR',
  'TRY',
  'PLN',
  'CZK',
  'HUF',
  'DKK',
]);

function isFxSymbol(symbol: string): { isFx: boolean; isJpy: boolean } {
  const clean = symbol.trim().toUpperCase();
  const ticker = clean.includes(':') ? clean.split(':', 2)[1] : clean;
  if (/^[A-Z]{6}$/.test(ticker)) {
    const base = ticker.slice(0, 3);
    const quote = ticker.slice(3, 6);
    if (FX_CURRENCIES.has(base) && FX_CURRENCIES.has(quote)) {
      return { isFx: true, isJpy: quote === 'JPY' };
    }
  }
  return { isFx: false, isJpy: false };
}

function formatPointDistance(delta: number, refPrice: number, symbol: string): string {
  const { isFx, isJpy } = isFxSymbol(symbol);
  if (isFx) {
    const pipSize = isJpy ? 0.01 : 0.0001;
    const pips = Math.abs(delta) / pipSize;
    return `${pips.toFixed(1)} pips`;
  }
  const absRef = Math.abs(refPrice);
  const digits = absRef >= 50 ? 2 : absRef >= 2 ? 3 : 5;
  return `${Math.abs(delta).toFixed(digits)}${t('点', ' pts')}`;
}

function formatLevelPrice(price: number, symbol: string): string {
  const { isFx, isJpy } = isFxSymbol(symbol);
  if (isFx) {
    return price.toFixed(isJpy ? 3 : 5);
  }
  const abs = Math.abs(price);
  if (abs >= 50) return price.toFixed(2);
  if (abs >= 2) return price.toFixed(3);
  return price.toFixed(5);
}

function formatUsdAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0';
  if (Math.abs(amount - Math.round(amount)) < 0.005) {
    return `$${Math.round(amount).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPositionQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '0';
  if (qty >= 1) return qty.toFixed(2);
  return qty.toFixed(4);
}

interface PositionAnchor {
  time: number;
  price: number;
}

interface PositionProjectorLike {
  xOf: (time: number) => number;
  yOf: (price: number, paneId?: string) => number | null;
}

interface PositionInstanceLike {
  type?: string;
  id?: string;
  paneId?: string;
  visible?: boolean;
  anchors?: PositionAnchor[];
  direction?: 'long' | 'short';
  showText?: boolean;
  showHeader?: boolean;
  showLossSize?: boolean;
  showTargetLabel?: boolean;
  showStopLabel?: boolean;
  showPrices?: boolean;
  text?: { size?: string; color?: string };
  _gzLockedDir?: 'long' | 'short';
  _gzSymbol?: string;
  resolved?: () => PositionAnchor[] | null;
  handlePoints?: (proj: PositionProjectorLike) => Array<[number, number]>;
  dragHandle?: (index: number, pt: PositionAnchor) => void;
  layout?: (proj: unknown) => { x1: number; x2: number; ey: number; sy: number; ty: number } | null;
  constrainHandleDrag?: (index: number) => void;
  prices?: () => { entry: number; stop: number; target: number } | null;
  rr?: () => number;
  rewardPct?: () => number;
  riskPct?: () => number;
  dollarLoss?: () => number;
  positionSize?: () => number;
  headerLabel?: (i18n?: unknown) => string;
  targetLabel?: (i18n?: unknown) => string;
  stopLabel?: (i18n?: unknown) => string;
  lossSizeLabel?: (i18n?: unknown) => string;
}

function replaceMergedPositionTools(tools: ToolbarToolEntry[]): ToolbarToolEntry[] {
  const out: ToolbarToolEntry[] = [];
  for (const tool of tools) {
    if (tool.type === 'position') {
      out.push(
        { type: LONG_POSITION_TYPE, label: t('多头仓位', 'Long Position'), icon: LONG_POSITION_ICON },
        { type: SHORT_POSITION_TYPE, label: t('空头仓位', 'Short Position'), icon: SHORT_POSITION_ICON }
      );
    } else if (tool.type !== LONG_POSITION_TYPE && tool.type !== SHORT_POSITION_TYPE) {
      out.push(tool);
    }
  }
  return out;
}

export function patchToolbarDefWithSplitPositions(def: ToolbarDefinition): ToolbarDefinition {
  return {
    ...def,
    groups: def.groups.map((g) => {
      const hasMerged =
        g.tools.some((t) => t.type === 'position') ||
        Boolean(g.sections?.some((s) => s.tools.some((t) => t.type === 'position')));
      if (!hasMerged) return g;
      return {
        ...g,
        tools: replaceMergedPositionTools(g.tools),
        sections: g.sections?.map((s) => ({
          ...s,
          tools: replaceMergedPositionTools(s.tools),
        })),
      };
    }),
  };
}

/**
 * Patch Vela's PositionTool prototype once so handle drags cannot accidentally invert a
 * Long box into a Short box (or vice versa), while keeping stop/target right edges aligned.
 */
export function installPositionDirectionLock(
  instance: unknown,
  explicitDir?: 'long' | 'short',
  symbol?: string
): void {
  if (!instance || typeof instance !== 'object') return;
  const inst = instance as PositionInstanceLike;
  if (inst.type && inst.type !== 'position') return;

  if (symbol) {
    inst._gzSymbol = symbol;
  }

  if (explicitDir) {
    inst._gzLockedDir = explicitDir;
  } else if (!inst._gzLockedDir && inst.anchors && inst.anchors.length >= 3) {
    inst._gzLockedDir =
      inst.anchors[2].price >= inst.anchors[0].price ? 'long' : 'short';
  }

  const proto = Object.getPrototypeOf(instance) as PositionInstanceLike | null;
  if (!proto || patchedPositionProtos.has(proto)) return;
  patchedPositionProtos.add(proto);

  const origHandlePoints = proto.handlePoints;
  proto.handlePoints = function patchedHandlePoints(
    this: PositionInstanceLike,
    proj: PositionProjectorLike
  ) {
    const r = this.resolved?.();
    if (!r || r.length < 3 || !proj) {
      return origHandlePoints ? origHandlePoints.call(this, proj) : [];
    }
    const [entry, stop, target] = r;
    const ye = proj.yOf(entry.price, this.paneId);
    const ys = proj.yOf(stop.price, this.paneId);
    const yt = proj.yOf(target.price, this.paneId);
    if (ye == null || ys == null || yt == null) return [];
    const xLeft = proj.xOf(entry.time);
    const xRight = proj.xOf(stop.time);
    // TradingView-style 4 handles: Left-Entry, Left-Stop, Left-Target, Right-Width
    // Keeping indices 0..2 as [entry, stop, target] preserves PositionTool.box(proj).
    return [
      [xLeft, ye],
      [xLeft, ys],
      [xLeft, yt],
      [xRight, ye],
    ];
  };

  const origDragHandle = proto.dragHandle;
  proto.dragHandle = function patchedDragHandle(
    this: PositionInstanceLike,
    index: number,
    pt: PositionAnchor
  ) {
    const anchors = this.anchors;
    if (!anchors || anchors.length < 3) {
      origDragHandle?.call(this, index, pt);
      return;
    }
    const entry = anchors[0];
    const stop = anchors[1];
    const target = anchors[2];
    if (index === 0) {
      entry.time = stop.time > entry.time ? Math.min(pt.time, stop.time - 1) : Math.min(pt.time, stop.time);
      entry.price = pt.price;
    } else if (index === 1) {
      stop.price = pt.price;
    } else if (index === 2) {
      target.price = pt.price;
    } else if (index === 3) {
      const rightTime = Math.max(pt.time, entry.time + 1);
      stop.time = rightTime;
      target.time = rightTime;
    } else {
      origDragHandle?.call(this, index, pt);
    }
  };

  const origConstrain = proto.constrainHandleDrag;
  proto.constrainHandleDrag = function patchedConstrain(this: PositionInstanceLike, index: number) {
    const anchors = this.anchors;
    if (!anchors || anchors.length < 3) {
      origConstrain?.call(this, index);
      return;
    }

    const entry = anchors[0];
    const stop = anchors[1];
    const target = anchors[2];

    if (!this._gzLockedDir) {
      this._gzLockedDir = target.price >= entry.price ? 'long' : 'short';
    }
    const dir = this._gzLockedDir;
    const eps = Math.max(Math.abs(entry.price) * 1e-6, 1e-8);

    if (dir === 'long') {
      if (index === 1) {
        stop.price = Math.min(stop.price, entry.price - eps);
      } else if (index === 2) {
        target.price = Math.max(target.price, entry.price + eps);
      } else if (index === 0) {
        const minEntry = stop.price + eps;
        const maxEntry = target.price - eps;
        if (minEntry <= maxEntry) {
          entry.price = Math.min(maxEntry, Math.max(minEntry, entry.price));
        }
      }
      if (stop.price >= entry.price) stop.price = entry.price - eps;
      if (target.price <= entry.price) target.price = entry.price + eps;
    } else {
      if (index === 1) {
        stop.price = Math.max(stop.price, entry.price + eps);
      } else if (index === 2) {
        target.price = Math.min(target.price, entry.price - eps);
      } else if (index === 0) {
        const minEntry = target.price + eps;
        const maxEntry = stop.price - eps;
        if (minEntry <= maxEntry) {
          entry.price = Math.min(maxEntry, Math.max(minEntry, entry.price));
        }
      }
      if (stop.price <= entry.price) stop.price = entry.price + eps;
      if (target.price >= entry.price) target.price = entry.price - eps;
    }

    // Keep the right edge of Profit & Loss zones neatly synchronized
    if (index === 1) {
      target.time = stop.time;
    } else if (index === 2) {
      stop.time = target.time;
    }
  };

  const dirDesc = Object.getOwnPropertyDescriptor(proto, 'direction');
  if (dirDesc && typeof dirDesc.set === 'function') {
    const origSet = dirDesc.set;
    Object.defineProperty(proto, 'direction', {
      ...dirDesc,
      set(this: PositionInstanceLike, v: 'long' | 'short') {
        if (v === 'long' || v === 'short') {
          this._gzLockedDir = v;
        }
        origSet.call(this, v);
      },
    });
  }

  // Override chart box labels to display points/pips + projected USD Profit & Loss
  proto.lossSizeLabel = function patchedLossSizeLabel(this: PositionInstanceLike) {
    const loss = typeof this.dollarLoss === 'function' ? this.dollarLoss() : 0;
    const ratio = typeof this.rr === 'function' ? this.rr() : 0;
    const profit = loss * ratio;
    const size = typeof this.positionSize === 'function' ? this.positionSize() : 0;
    return tf(
      '盈利 +{p} · 亏损 -{l} · 仓位 {q}',
      'Profit +{p} · Risk -{l} · Qty {q}',
      { p: formatUsdAmount(profit), l: formatUsdAmount(loss), q: formatPositionQty(size) }
    );
  };

  proto.targetLabel = function patchedTargetLabel(this: PositionInstanceLike) {
    const p = this.prices?.();
    if (!p) return '';
    const sym = this._gzSymbol || currentPositionSymbol;
    const dist = formatPointDistance(Math.abs(p.target - p.entry), p.entry, sym);
    const pct = (this.rewardPct?.() ?? 0).toFixed(2);
    if (this.showPrices) {
      return `${t('止盈', 'TP')} +${dist} (+${pct}%) @ ${formatLevelPrice(p.target, sym)}`;
    }
    return `${t('止盈', 'TP')} +${dist} (+${pct}%)`;
  };

  proto.stopLabel = function patchedStopLabel(this: PositionInstanceLike) {
    const p = this.prices?.();
    if (!p) return '';
    const sym = this._gzSymbol || currentPositionSymbol;
    const dist = formatPointDistance(Math.abs(p.entry - p.stop), p.entry, sym);
    const pct = (this.riskPct?.() ?? 0).toFixed(2);
    if (this.showPrices) {
      return `${t('止损', 'SL')} -${dist} (-${pct}%) @ ${formatLevelPrice(p.stop, sym)}`;
    }
    return `${t('止损', 'SL')} -${dist} (-${pct}%)`;
  };
}

interface DrawingPainterProtoLike {
  i18n?: unknown;
  targets?: {
    selected?: Set<string>;
    dragged?: string | null;
  };
  paintClipped?: (
    ctx: CanvasRenderingContext2D,
    d: PositionInstanceLike,
    proj: unknown,
    paint: () => void
  ) => void;
  paintPosition?: (
    ctx: CanvasRenderingContext2D,
    d: PositionInstanceLike,
    proj: unknown,
    theme: unknown
  ) => void;
}

interface DrawingPopupAnchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DrawingPopupProtoLike {
  el?: HTMLElement | null;
  host?: HTMLElement;
  current?: { drawing?: { type?: string }; anchor?: DrawingPopupAnchor | null } | null;
  _gzIsPosition?: boolean;
  open?: (drawings: unknown[], anchor: DrawingPopupAnchor | null, ...rest: unknown[]) => unknown;
  position?: (anchor: DrawingPopupAnchor | null) => void;
  dragHandle?: () => HTMLButtonElement;
}

interface DrawingPortLike {
  ctx?: CanvasRenderingContext2D | null;
  painter?: DrawingPainterProtoLike;
  popup?: DrawingPopupProtoLike;
  selectedIds?: Set<string>;
  lifted?: Set<string>;
  interaction?: { activeDragId?: () => string | null };
  deps?: {
    projector?: () => unknown;
    theme?: () => { textColor?: string; fontFamily?: string };
  };
  onScreen?: () => PositionInstanceLike[];
  isInterleaved?: (d: PositionInstanceLike) => boolean;
  invalidateSlices?: () => void;
  render?: () => void;
}

function namedFontSize(size?: string): number {
  switch (size) {
    case 'tiny':
      return 10;
    case 'small':
      return 12;
    case 'large':
      return 18;
    case 'huge':
      return 28;
    case 'normal':
    default:
      return 14;
  }
}

function paintPositionLabelsOnly(
  ctx: CanvasRenderingContext2D,
  painter: DrawingPainterProtoLike,
  d: PositionInstanceLike,
  proj: unknown,
  theme: { textColor?: string; fontFamily?: string }
): void {
  if (d.showText === false) return;
  const L = d.layout?.(proj);
  if (!L) return;
  const { x1, x2, ey, sy, ty } = L;
  const w = x2 - x1;
  const fs = namedFontSize(d.text?.size ?? 'normal');
  const fontFamily = theme?.fontFamily || 'sans-serif';
  const i18n = painter.i18n;
  ctx.save();
  ctx.fillStyle = d.text?.color ?? theme?.textColor ?? '#131722';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${fs}px ${fontFamily}`;
  const cx = x1 + w / 2;
  const topY = Math.min(ey, sy, ty) - 9;
  if (d.showHeader && typeof d.headerLabel === 'function') {
    ctx.fillText(
      d.headerLabel(i18n),
      cx,
      d.showLossSize ? topY - Math.round(fs * 1.15) : topY
    );
  }
  ctx.font = `${Math.max(10, fs - 1)}px ${fontFamily}`;
  if (d.showLossSize && typeof d.lossSizeLabel === 'function') {
    ctx.fillText(d.lossSizeLabel(i18n), cx, topY);
  }
  if (d.showTargetLabel && typeof d.targetLabel === 'function') {
    ctx.fillText(d.targetLabel(i18n), cx, (ey + ty) / 2);
  }
  if (d.showStopLabel && typeof d.stopLabel === 'function') {
    ctx.fillText(d.stopLabel(i18n), cx, (ey + sy) / 2);
  }
  ctx.restore();
}

/**
 * Patch Vela's DrawingPainter.prototype.paintPosition and DrawingLayer.prototype.render once:
 * - Interleaved position bodies paint behind candles via prepareSlices with text suppressed.
 * - Selected or actively dragged interleaved positions draw crisp text labels on the top canvas.
 * - Hover alone never triggers position labels.
 */
function installDrawingPopupMemoryPatch(port: DrawingPortLike | undefined): void {
  const popup = port?.popup;
  const popupProto = popup
    ? (Object.getPrototypeOf(popup) as DrawingPopupProtoLike | null)
    : null;
  if (
    !popupProto ||
    patchedPopupProtos.has(popupProto) ||
    typeof popupProto.open !== 'function' ||
    typeof popupProto.position !== 'function' ||
    typeof popupProto.dragHandle !== 'function'
  ) {
    return;
  }
  patchedPopupProtos.add(popupProto);

  const origOpen = popupProto.open;
  popupProto.open = function patchedOpen(
    this: DrawingPopupProtoLike,
    drawings: unknown[],
    anchor: DrawingPopupAnchor | null,
    ...rest: unknown[]
  ) {
    this._gzIsPosition =
      Array.isArray(drawings) &&
      drawings.some((d) =>
        Boolean(d && typeof d === 'object' && (d as { type?: string }).type === 'position')
      );
    return origOpen.call(this, drawings, anchor, ...rest);
  };

  const origPosition = popupProto.position;
  popupProto.position = function patchedPosition(
    this: DrawingPopupProtoLike,
    anchor: DrawingPopupAnchor | null
  ) {
    const el = this.el;
    const hostEl = this.host;
    if (!el || !hostEl) {
      return origPosition.call(this, anchor);
    }

    const saved = loadSavedPopupPosition();
    const host = hostEl.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;

    if (saved) {
      const clampedLeft = Math.max(4, Math.min(saved.left, host.width - w - 4));
      const clampedTop = Math.max(4, Math.min(saved.top, host.height - h - 4));
      el.style.left = `${clampedLeft}px`;
      el.style.top = `${clampedTop}px`;
      return;
    }

    if (this._gzIsPosition && anchor) {
      const gap = 10;
      const left = anchor.x + anchor.w / 2 - w / 2;
      // Default below position box so top P&L/size labels stay completely unobstructed
      let top = anchor.y + anchor.h + gap;
      if (top + h > host.height - 4) {
        const aboveTop = anchor.y - h - 44;
        top = aboveTop >= 4 ? aboveTop : Math.max(4, host.height - h - 4);
      }
      el.style.left = `${Math.max(4, Math.min(left, host.width - w - 4))}px`;
      el.style.top = `${Math.max(4, Math.min(top, host.height - h - 4))}px`;
      return;
    }

    return origPosition.call(this, anchor);
  };

  const origDragHandle = popupProto.dragHandle;
  popupProto.dragHandle = function patchedDragHandle(this: DrawingPopupProtoLike) {
    const btn = origDragHandle.call(this);
    btn.title = t('拖动工具栏位置（双击恢复自动定位）', 'Drag toolbar position (double-click to reset)');
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.el) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - startX) > 3 || Math.abs(ev.clientY - startY) > 3) {
          moved = true;
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove, false);
        window.removeEventListener('pointerup', onUp, false);
        window.removeEventListener('pointercancel', onUp, false);
        if (!moved || !this.el) return;
        const left = parseFloat(this.el.style.left);
        const top = parseFloat(this.el.style.top);
        if (Number.isFinite(left) && Number.isFinite(top)) {
          savePopupPosition({ left, top });
        }
      };

      window.addEventListener('pointermove', onMove, false);
      window.addEventListener('pointerup', onUp, false);
      window.addEventListener('pointercancel', onUp, false);
    });

    btn.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      savePopupPosition(null);
      this.position?.(this.current?.anchor ?? null);
    });
    return btn;
  };
}

export function installPositionPainterPatch(
  cell: NonNullable<VelaWorkspace['active']>
): void {
  const renderer = cell.chart.renderer as unknown as {
    userDrawingsPort?: DrawingPortLike;
  };
  const drawings = cell.chart.drawings as unknown as {
    ctrl?: { port?: DrawingPortLike };
  };
  const port = renderer?.userDrawingsPort ?? drawings?.ctrl?.port;
  installDrawingPopupMemoryPatch(port);
  const painter = port?.painter;
  const painterProto = painter
    ? (Object.getPrototypeOf(painter) as DrawingPainterProtoLike | null)
    : null;
  const layerProto = port
    ? (Object.getPrototypeOf(port) as { render?: (this: DrawingPortLike) => unknown } | null)
    : null;

  let didPatch = false;

  if (
    painterProto &&
    typeof painterProto.paintPosition === 'function' &&
    !patchedPainterProtos.has(painterProto)
  ) {
    patchedPainterProtos.add(painterProto);
    const origPaintPosition = painterProto.paintPosition;
    painterProto.paintPosition = function patchedPaintPosition(
      this: DrawingPainterProtoLike,
      ctx: CanvasRenderingContext2D,
      d: PositionInstanceLike,
      proj: unknown,
      theme: unknown
    ) {
      const id = d?.id;
      const targets = this.targets;
      const isSelected = Boolean(id && targets?.selected?.has?.(id));
      const isDragged = Boolean(id && targets?.dragged === id);
      const origShowText = d?.showText;

      if (!isSelected && !isDragged && origShowText) {
        d.showText = false;
        try {
          return origPaintPosition.call(this, ctx, d, proj, theme);
        } finally {
          d.showText = origShowText;
        }
      }
      return origPaintPosition.call(this, ctx, d, proj, theme);
    };
    didPatch = true;
  }

  if (layerProto && typeof layerProto.render === 'function' && !patchedLayerProtos.has(layerProto)) {
    patchedLayerProtos.add(layerProto);
    const origRender = layerProto.render;
    layerProto.render = function patchedRender(this: DrawingPortLike) {
      const res = origRender.call(this);
      const ctx = this.ctx;
      const layerPainter = this.painter;
      if (!ctx || !layerPainter) return res;

      const selectedIds = this.selectedIds;
      const draggedId = this.interaction?.activeDragId?.() ?? null;
      const hasSelected = Boolean(selectedIds && selectedIds.size > 0);
      if (!hasSelected && !draggedId) return res;

      const shown = this.onScreen?.() ?? [];
      const proj = this.deps?.projector?.();
      const theme = this.deps?.theme?.() ?? {};
      if (!proj) return res;

      for (const d of shown) {
        if (!d || d.type !== 'position' || d.visible === false || d.showText === false) continue;
        const id = d.id;
        if (!id) continue;
        const isActive = Boolean(selectedIds?.has(id) || draggedId === id);
        if (!isActive) continue;

        // Skip drawings already painted on the top canvas by origRender
        const isInterleaved = Boolean(this.isInterleaved?.(d));
        const isLifted = Boolean(this.lifted?.has(id));
        if (!isInterleaved || isLifted) continue;

        if (typeof layerPainter.paintClipped === 'function') {
          layerPainter.paintClipped(ctx, d, proj, () =>
            paintPositionLabelsOnly(ctx, layerPainter, d, proj, theme)
          );
        } else {
          paintPositionLabelsOnly(ctx, layerPainter, d, proj, theme);
        }
      }
      return res;
    };
    didPatch = true;
  }

  if (didPatch) {
    port?.invalidateSlices?.();
    port?.render?.();
  }
}

function snapPriceDistance(dist: number, refPrice: number): number {
  const abs = Math.abs(refPrice);
  if (abs > 0 && abs < 2) return Number(dist.toFixed(5));
  if (abs >= 2 && abs < 50) return Number(dist.toFixed(4));
  return Number(dist.toFixed(2));
}

export function computeOneClickPositionSpec(
  direction: 'long' | 'short',
  entryTime: number,
  entryPrice: number,
  timeframe: string
) {
  const bars = getActiveChartBars();

  // Compute representative bar interval
  let barStepMs = estimateTimeframeMs(timeframe);
  if (bars.length >= 2) {
    const deltas: number[] = [];
    const start = Math.max(1, bars.length - 40);
    for (let i = start; i < bars.length; i++) {
      const d = bars[i].time - bars[i - 1].time;
      if (d > 0) deltas.push(d);
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      barStepMs = deltas[Math.floor(deltas.length / 2)];
    }
  }

  // Compute 1:1 price distance (~12% of local 80-bar range)
  let riskDist = Math.max(Math.abs(entryPrice) * 0.005, 1e-4);
  if (bars.length > 0) {
    let nearestIdx = bars.length - 1;
    let bestDiff = Infinity;
    for (let i = Math.max(0, bars.length - 300); i < bars.length; i++) {
      const diff = Math.abs(bars[i].time - entryTime);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearestIdx = i;
      }
    }
    const from = Math.max(0, nearestIdx - 60);
    const to = Math.min(bars.length, nearestIdx + 20);
    let minLow = Infinity;
    let maxHigh = -Infinity;
    for (let i = from; i < to; i++) {
      if (bars[i].low < minLow) minLow = bars[i].low;
      if (bars[i].high > maxHigh) maxHigh = bars[i].high;
    }
    if (Number.isFinite(minLow) && Number.isFinite(maxHigh) && maxHigh > minLow) {
      const rangeDist = (maxHigh - minLow) * 0.12;
      const minClamp = Math.max(Math.abs(entryPrice) * 0.0004, 1e-6);
      const maxClamp = Math.max(Math.abs(entryPrice) * 0.15, minClamp * 10);
      riskDist = Math.min(maxClamp, Math.max(minClamp, rangeDist));
    }
  }

  riskDist = Math.max(snapPriceDistance(riskDist, entryPrice), Math.max(Math.abs(entryPrice) * 1e-5, 1e-6));
  const endTime = entryTime + barStepMs * 24;
  const stopPrice = direction === 'long' ? entryPrice - riskDist : entryPrice + riskDist;
  const targetPrice = direction === 'long' ? entryPrice + riskDist : entryPrice - riskDist;

  return {
    anchors: [
      { time: entryTime, price: entryPrice },
      { time: endTime, price: stopPrice },
      { time: endTime, price: targetPrice },
    ],
    props: {
      showPrices: true,
      showHeader: true,
      showLossSize: true,
      showTargetLabel: true,
      showStopLabel: true,
    },
  };
}

export interface SplitPositionController {
  isArmed: () => boolean;
  cancelArm: (clearToolbarHighlight?: boolean) => void;
  handleChartClick: (
    cell: NonNullable<VelaWorkspace['active']>,
    ev: { paneKind?: string | null; time: number | null; price: number | null }
  ) => boolean;
  installLockOnExisting: (cell: NonNullable<VelaWorkspace['active']>) => void;
  dispose: () => void;
}

export function wireSplitPositionTools(
  ws: VelaWorkspace,
  hostEl: HTMLElement,
  isPickingReplayCut: () => boolean,
  getDefaultTimeframe: () => string
): SplitPositionController {
  let armedDirection: 'long' | 'short' | null = null;

  const wsAny = ws as unknown as {
    toolbarDef?: ToolbarDefinition;
    globalStay?: boolean;
    drawToolbar?: {
      def?: ToolbarDefinition;
      stayActive?: boolean;
      active?: string | null;
      lastUsed?: Map<string, string>;
      setDefinition?: (def: ToolbarDefinition) => void;
      setActiveTool?: (type: string | null) => void;
      onArm?: (type: string | null) => void;
      onMeasure?: () => void;
      onEraser?: () => void;
    };
  };

  const syncInteractive = () => {
    const interactive = !isPickingReplayCut() && armedDirection === null;
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const c of cells) {
      c.chart.renderer.set('drawingsInteractive', interactive);
    }
    hostEl.classList.toggle('of-pos-arming', armedDirection !== null);
  };

  const cancelArm = (clearToolbarHighlight = true) => {
    if (armedDirection === null) return;
    armedDirection = null;
    if (clearToolbarHighlight) {
      wsAny.drawToolbar?.setActiveTool?.(null);
    }
    syncInteractive();
  };

  const initialCells =
    typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
  for (const c of initialCells) {
    installPositionPainterPatch(c);
  }

  const dtb = wsAny.drawToolbar;
  if (dtb) {
    // Patch definition so 'position' splits into 'position_long' & 'position_short'
    if (typeof dtb.setDefinition === 'function') {
      const origSetDef = dtb.setDefinition.bind(dtb);
      dtb.setDefinition = (def: ToolbarDefinition) => {
        const patched = patchToolbarDefWithSplitPositions(def);
        if (wsAny.toolbarDef) wsAny.toolbarDef = patched;
        origSetDef(patched);
      };
    }

    const currentDef = wsAny.toolbarDef ?? dtb.def;
    if (currentDef) {
      if (dtb.lastUsed?.get('measurements') === 'position') {
        dtb.lastUsed.set('measurements', LONG_POSITION_TYPE);
      }
      const patched = patchToolbarDefWithSplitPositions(currentDef);
      wsAny.toolbarDef = patched;
      dtb.setDefinition?.(patched);
    }

    // Intercept toolbar arming for position_long / position_short
    if (typeof dtb.onArm === 'function') {
      const origOnArm = dtb.onArm;
      dtb.onArm = (type: string | null) => {
        if (type === LONG_POSITION_TYPE || type === SHORT_POSITION_TYPE) {
          const dir = type === LONG_POSITION_TYPE ? 'long' : 'short';
          armedDirection = dir;
          ws.active?.chart.drawings.setTool(null);
          ws.active?.chart.drawings.setMode(null);
          dtb.setActiveTool?.(type);
          syncInteractive();
          ws.active?.chart.renderer.focus();
          return;
        }
        cancelArm(true);
        origOnArm(type);
      };
    }

    if (typeof dtb.onMeasure === 'function') {
      const origOnMeasure = dtb.onMeasure;
      dtb.onMeasure = () => {
        cancelArm(true);
        origOnMeasure();
      };
    }

    if (typeof dtb.onEraser === 'function') {
      const origOnEraser = dtb.onEraser;
      dtb.onEraser = () => {
        cancelArm(true);
        origOnEraser();
      };
    }

    // Prevent projectActive() from wiping highlight when our synthetic tool is armed
    if (typeof dtb.setActiveTool === 'function') {
      const origSetActiveTool = dtb.setActiveTool.bind(dtb);
      dtb.setActiveTool = (type: string | null) => {
        if (type === null && armedDirection !== null) {
          return;
        }
        origSetActiveTool(type);
      };
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && armedDirection !== null) {
      e.preventDefault();
      e.stopPropagation();
      cancelArm(true);
    }
  };

  const onContextMenu = (e: MouseEvent) => {
    if (armedDirection !== null) {
      e.preventDefault();
      e.stopPropagation();
      cancelArm(true);
    }
  };

  hostEl.addEventListener('keydown', onKeyDown, true);
  hostEl.addEventListener('contextmenu', onContextMenu, true);

  const installLockOnExisting = (cell: NonNullable<VelaWorkspace['active']>) => {
    installPositionPainterPatch(cell);
    const dApi = cell.chart.drawings as unknown as {
      ctrl?: {
        store?: {
          all?: () => PositionInstanceLike[];
          list?: () => PositionInstanceLike[];
          items?: Map<string, PositionInstanceLike> | PositionInstanceLike[];
        };
      };
    };
    const store = dApi?.ctrl?.store;
    if (!store) return;
    let list: PositionInstanceLike[] = [];
    if (typeof store.all === 'function') list = store.all();
    else if (typeof store.list === 'function') list = store.list();
    else if (Array.isArray(store.items)) list = store.items;
    else if (store.items instanceof Map) list = [...store.items.values()];

    for (const item of list) {
      if (item?.type === 'position') {
        installPositionDirectionLock(item, undefined, cell.symbol);
      }
    }
  };

  for (const c of initialCells) {
    installLockOnExisting(c);
  }

  const handleChartClick = (
    cell: NonNullable<VelaWorkspace['active']>,
    ev: { paneKind?: string | null; time: number | null; price: number | null }
  ): boolean => {
    if (armedDirection === null) return false;
    if (ev.paneKind === 'study' || ev.time === null || ev.price === null || !Number.isFinite(ev.price)) {
      return false;
    }

    const dir = armedDirection;
    const spec = computeOneClickPositionSpec(
      dir,
      ev.time,
      ev.price,
      cell.timeframe || getDefaultTimeframe()
    );

    const drawingsApi = cell.chart.drawings as unknown as {
      add: (
        type: string,
        init: { anchors: PositionAnchor[]; props: Record<string, unknown> }
      ) => PositionInstanceLike | null;
      select?: (id: string | null) => void;
    };

    installPositionPainterPatch(cell);
    const created = drawingsApi.add('position', spec);
    if (created) {
      installPositionDirectionLock(created, dir, cell.symbol);
      if (created.id) {
        drawingsApi.select?.(created.id);
      }
    }

    const stayOn = Boolean(wsAny.globalStay || wsAny.drawToolbar?.stayActive);
    if (!stayOn) {
      cancelArm(true);
    }
    return true;
  };

  return {
    isArmed: () => armedDirection !== null,
    cancelArm,
    handleChartClick,
    installLockOnExisting,
    dispose: () => {
      hostEl.removeEventListener('keydown', onKeyDown, true);
      hostEl.removeEventListener('contextmenu', onContextMenu, true);
      hostEl.classList.remove('of-pos-arming');
      armedDirection = null;
    },
  };
}
