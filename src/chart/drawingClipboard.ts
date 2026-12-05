import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { sameTvSymbol } from './tradingViewProvider';

export type SerializedDrawingDoc = ReturnType<
  NonNullable<VelaWorkspace['active']>['chart']['drawings']['all']
>[number];

const CLIPBOARD_STORAGE_KEY = 'dmcharts-drawing-clipboard-v1';

export interface DrawingClipboardEntry {
  sourceSymbol: string;
  sourceTimeframe: string;
  sourceCellId: string;
  copiedAt: number;
  drawings: SerializedDrawingDoc[];
}

export interface PasteAnchor {
  time: number | null;
  price: number | null;
  paneId?: string | null;
}

interface ChartCellLike {
  id: string;
  symbol?: string;
  timeframe?: string;
  chart: VelaWorkspace['active'] extends infer C
    ? C extends { chart: infer CH }
      ? CH
      : never
    : never;
}

interface DrawingsCtrlLike {
  selectedIds?: Set<string> | string[];
  port?: { hoveredId?: string | null } | null;
  copy?: (ids: string[]) => void;
  insertClones?: (docs: SerializedDrawingDoc[]) => Array<{ id?: string }>;
}

interface RendererLike {
  renderer?: {
    userDrawings?: { hoveredId?: string | null };
  };
  userDrawings?: { hoveredId?: string | null };
  scene?: {
    orderedPanes?: () => Array<{
      id: string;
      kind: string;
      scale?: { min?: number; max?: number; bounds?: { min?: number; max?: number } };
    }>;
  };
}

let memoryClipboard: DrawingClipboardEntry | null = null;
let shiftKeyHeld = false;
let shiftTrackerRefs = 0;

const onGlobalKeyTrack = (e: KeyboardEvent) => {
  shiftKeyHeld = e.shiftKey;
};
const onGlobalPointerTrack = (e: PointerEvent) => {
  shiftKeyHeld = e.shiftKey;
};
const onGlobalMouseTrack = (e: MouseEvent) => {
  shiftKeyHeld = e.shiftKey;
};
const onGlobalWindowBlur = () => {
  shiftKeyHeld = false;
};

export function attachShiftKeyTracker(): () => void {
  shiftTrackerRefs += 1;
  if (shiftTrackerRefs === 1) {
    window.addEventListener('keydown', onGlobalKeyTrack, true);
    window.addEventListener('keyup', onGlobalKeyTrack, true);
    window.addEventListener('pointerdown', onGlobalPointerTrack, true);
    window.addEventListener('mousedown', onGlobalMouseTrack, true);
    window.addEventListener('blur', onGlobalWindowBlur);
  }
  return () => {
    shiftTrackerRefs = Math.max(0, shiftTrackerRefs - 1);
    if (shiftTrackerRefs === 0) {
      window.removeEventListener('keydown', onGlobalKeyTrack, true);
      window.removeEventListener('keyup', onGlobalKeyTrack, true);
      window.removeEventListener('pointerdown', onGlobalPointerTrack, true);
      window.removeEventListener('mousedown', onGlobalMouseTrack, true);
      window.removeEventListener('blur', onGlobalWindowBlur);
    }
  };
}

export function isShiftHeld(): boolean {
  return shiftKeyHeld;
}

function cloneJson<T>(value: T): T {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function setDrawingClipboard(entry: DrawingClipboardEntry | null): void {
  memoryClipboard = entry ? cloneJson(entry) : null;
  try {
    if (memoryClipboard && memoryClipboard.drawings.length > 0) {
      window.localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(memoryClipboard));
    } else {
      window.localStorage.removeItem(CLIPBOARD_STORAGE_KEY);
    }
  } catch {
    // ignore quota / storage failures
  }
}

export function getDrawingClipboard(): DrawingClipboardEntry | null {
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DrawingClipboardEntry>;
      if (parsed && Array.isArray(parsed.drawings) && parsed.drawings.length > 0) {
        memoryClipboard = parsed as DrawingClipboardEntry;
        return cloneJson(memoryClipboard);
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return memoryClipboard ? cloneJson(memoryClipboard) : null;
}

export function hasDrawingClipboard(): boolean {
  const entry = getDrawingClipboard();
  return Boolean(entry && entry.drawings.length > 0);
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.closest('.of-modal-backdrop'));
}

function getDrawingsCtrl(cell: ChartCellLike): DrawingsCtrlLike | null {
  const drawingsAny = cell.chart.drawings as unknown as { ctrl?: DrawingsCtrlLike };
  return drawingsAny?.ctrl ?? null;
}

function getVisiblePriceBounds(cell: ChartCellLike): { min: number; max: number } | null {
  const renderer = cell.chart.renderer as unknown as RendererLike | undefined;
  const panes = renderer?.scene?.orderedPanes?.();
  const pricePane = panes?.find((p) => p.kind === 'price') ?? panes?.[0];
  const scaleMin = pricePane?.scale?.bounds?.min ?? pricePane?.scale?.min;
  const scaleMax = pricePane?.scale?.bounds?.max ?? pricePane?.scale?.max;
  if (
    typeof scaleMin === 'number' &&
    typeof scaleMax === 'number' &&
    Number.isFinite(scaleMin) &&
    Number.isFinite(scaleMax) &&
    scaleMax > scaleMin
  ) {
    return { min: scaleMin, max: scaleMax };
  }

  const range = cell.chart.getVisibleRange();
  const chartAny = cell.chart as unknown as {
    orchestrator?: { bars?: Array<{ time: number; low: number; high: number }> };
  };
  const bars = chartAny.orchestrator?.bars ?? [];
  if (bars.length === 0) return null;

  let min = Infinity;
  let max = -Infinity;
  for (const b of bars) {
    if (range && (b.time < range.from || b.time > range.to)) continue;
    if (b.low < min) min = b.low;
    if (b.high > max) max = b.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    for (let i = Math.max(0, bars.length - 120); i < bars.length; i += 1) {
      if (bars[i].low < min) min = bars[i].low;
      if (bars[i].high > max) max = bars[i].high;
    }
  }
  return Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max } : null;
}

function resolveTargetPaneId(cell: ChartCellLike, preferredPaneId?: string | null): string {
  const panesApi = cell.chart.panes as unknown as {
    list?: () => Array<{ id: string; kind?: string }>;
  };
  const list = panesApi?.list?.() ?? [];
  if (preferredPaneId && list.some((p) => p.id === preferredPaneId)) {
    return preferredPaneId;
  }
  const pricePane = list.find((p) => p.kind === 'price') ?? list[0];
  return pricePane?.id ?? 'price';
}

function remapDrawingsForTarget(
  entry: DrawingClipboardEntry,
  targetCell: ChartCellLike,
  anchorOverride?: PasteAnchor | null
): SerializedDrawingDoc[] {
  const docs = cloneJson(entry.drawings);
  const allAnchors = docs.flatMap((d) => d.anchors ?? []);
  const finiteTimes = allAnchors.map((a) => a.time).filter((t) => Number.isFinite(t));
  const finitePrices = allAnchors.map((a) => a.price).filter((p) => Number.isFinite(p));

  if (finiteTimes.length === 0 || finitePrices.length === 0) {
    return docs.map((d) => ({
      ...d,
      paneId: resolveTargetPaneId(targetCell, anchorOverride?.paneId ?? d.paneId),
    }));
  }

  const minTime = Math.min(...finiteTimes);
  const maxTime = Math.max(...finiteTimes);
  const centerTime = (minTime + maxTime) / 2;
  const timeSpan = maxTime - minTime;

  const minPrice = Math.min(...finitePrices);
  const maxPrice = Math.max(...finitePrices);
  const centerPrice = (minPrice + maxPrice) / 2;
  const priceSpan = maxPrice - minPrice;

  const targetSymbol = targetCell.symbol || '';
  const sameSymbol = Boolean(
    entry.sourceSymbol && targetSymbol && sameTvSymbol(entry.sourceSymbol, targetSymbol)
  );
  const visRange = targetCell.chart.getVisibleRange();
  const visBounds = getVisiblePriceBounds(targetCell);
  const viewSpan = visRange ? Math.max(1, visRange.to - visRange.from) : 0;
  const visPriceSpan = visBounds ? Math.max(1e-12, visBounds.max - visBounds.min) : 0;

  let transformTime: (t: number) => number = (t) => t;
  let transformPrice: (p: number) => number = (p) => p;

  if (
    anchorOverride &&
    anchorOverride.time !== null &&
    Number.isFinite(anchorOverride.time) &&
    anchorOverride.price !== null &&
    Number.isFinite(anchorOverride.price)
  ) {
    const firstValid = docs.length === 1 ? docs[0].anchors?.find((a) => Number.isFinite(a.time) && Number.isFinite(a.price)) : undefined;
    const baseTime = firstValid ? firstValid.time : centerTime;
    const basePrice = firstValid ? firstValid.price : centerPrice;
    const targetTime = anchorOverride.time;
    const targetPrice = anchorOverride.price;
    const timeScale = viewSpan > 0 && timeSpan > viewSpan * 1.5 ? (viewSpan * 0.5) / timeSpan : 1;

    transformTime = (t) => Math.round(targetTime + (t - baseTime) * timeScale);
    if (sameSymbol || basePrice <= 0 || targetPrice <= 0) {
      const dp = targetPrice - basePrice;
      transformPrice = (p) => p + dp;
    } else {
      const ratio = targetPrice / basePrice;
      const scaledSpan = priceSpan * ratio;
      const extraScale =
        visPriceSpan > 0 && scaledSpan > visPriceSpan * 1.2
          ? (visPriceSpan * 0.55) / scaledSpan
          : 1;
      transformPrice = (p) => {
        const proportional = targetPrice * (p / basePrice);
        return extraScale === 1 ? proportional : targetPrice + (proportional - targetPrice) * extraScale;
      };
    }
  } else if (visRange) {
    const viewMidTime = Math.round((visRange.from + visRange.to) / 2);
    const overlapsTime = maxTime >= visRange.from && minTime <= visRange.to;
    const overlapsPrice = visBounds
      ? maxPrice >= visBounds.min - visPriceSpan * 0.25 &&
        minPrice <= visBounds.max + visPriceSpan * 0.25
      : true;

    if (!sameSymbol || !overlapsTime || !overlapsPrice) {
      const timeScale = viewSpan > 0 && timeSpan > viewSpan * 1.5 ? (viewSpan * 0.5) / timeSpan : 1;
      if (!sameSymbol || !overlapsTime) {
        transformTime = (t) => Math.round(viewMidTime + (t - centerTime) * timeScale);
      }
      if (visBounds) {
        const targetMidPrice = (visBounds.min + visBounds.max) / 2;
        if (!sameSymbol && centerPrice > 0 && targetMidPrice > 0) {
          const ratio = targetMidPrice / centerPrice;
          const scaledSpan = priceSpan * ratio;
          const extraScale =
            visPriceSpan > 0 && scaledSpan > visPriceSpan * 1.2
              ? (visPriceSpan * 0.55) / scaledSpan
              : 1;
          transformPrice = (p) => {
            const proportional = targetMidPrice * (p / centerPrice);
            return extraScale === 1
              ? proportional
              : targetMidPrice + (proportional - targetMidPrice) * extraScale;
          };
        } else if (!overlapsPrice) {
          const dp = targetMidPrice - centerPrice;
          transformPrice = (p) => p + dp;
        }
      }
    }
  }

  return docs.map((d) => ({
    ...d,
    paneId: resolveTargetPaneId(targetCell, anchorOverride?.paneId ?? d.paneId),
    anchors: (d.anchors ?? []).map((a) => ({
      ...a,
      time: Number.isFinite(a.time) ? transformTime(a.time) : a.time,
      price: Number.isFinite(a.price) ? transformPrice(a.price) : a.price,
    })),
  }));
}

export interface DrawingClipboardManager {
  copyFromCell: (cell: ChartCellLike, fallbackDrawings?: SerializedDrawingDoc[]) => number;
  pasteToCell: (cell: ChartCellLike, anchorOverride?: PasteAnchor | null) => number;
  dispose: () => void;
}

export function createDrawingClipboardManager(
  ws: VelaWorkspace,
  opts?: {
    onToast?: (message: string, tone?: 'info' | 'success' | 'error') => void;
    onPasted?: (cell: NonNullable<VelaWorkspace['active']>) => void;
  }
): DrawingClipboardManager {
  const selectedIdsByCell = new Map<string, string[]>();
  const boundUnsubs = new Map<string, () => void>();
  let disposed = false;

  const getCells = () =>
    (typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : []) as unknown as ChartCellLike[];

  const showToast = (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    if (opts?.onToast) {
      opts.onToast(msg, tone);
      return;
    }
    const wsAny = ws as unknown as { toastHost?: { show?: (m: string, t?: string) => void } };
    wsAny.toastHost?.show?.(msg, tone);
  };

  const syncCells = () => {
    const liveIds = new Set<string>();
    for (const cell of getCells()) {
      liveIds.add(cell.id);
      if (boundUnsubs.has(cell.id)) continue;
      const unsubSel = cell.chart.on('drawing:selected', ({ ids }) => {
        selectedIdsByCell.set(cell.id, Array.isArray(ids) ? [...ids] : []);
      });
      boundUnsubs.set(cell.id, () => {
        unsubSel?.();
      });
    }
    for (const [id, unsub] of boundUnsubs) {
      if (!liveIds.has(id)) {
        unsub();
        boundUnsubs.delete(id);
        selectedIdsByCell.delete(id);
      }
    }
  };

  const getSelectedIdsForCell = (cell: ChartCellLike): string[] => {
    const tracked = selectedIdsByCell.get(cell.id);
    if (tracked && tracked.length > 0) return tracked;
    const ctrl = getDrawingsCtrl(cell);
    if (ctrl?.selectedIds) {
      const arr = Array.isArray(ctrl.selectedIds)
        ? ctrl.selectedIds
        : Array.from(ctrl.selectedIds);
      if (arr.length > 0) return arr;
    }
    const renderer = cell.chart.renderer as unknown as RendererLike | undefined;
    const hoveredId =
      ctrl?.port?.hoveredId ??
      renderer?.renderer?.userDrawings?.hoveredId ??
      renderer?.userDrawings?.hoveredId;
    return hoveredId ? [hoveredId] : [];
  };

  const copyFromCell = (cell: ChartCellLike, fallbackDrawings?: SerializedDrawingDoc[]): number => {
    const all = cell.chart.drawings.all();
    const selIds = new Set(getSelectedIdsForCell(cell));
    let targets: SerializedDrawingDoc[] = [];

    if (fallbackDrawings && fallbackDrawings.length > 0) {
      const includesFallback = fallbackDrawings.some((d) => selIds.has(d.id));
      if (includesFallback && selIds.size > 1) {
        targets = all.filter((d) => selIds.has(d.id));
      } else {
        targets = fallbackDrawings;
      }
    } else if (selIds.size > 0) {
      targets = all.filter((d) => selIds.has(d.id));
    }

    if (targets.length === 0) return 0;

    setDrawingClipboard({
      sourceSymbol: cell.symbol || '',
      sourceTimeframe: cell.timeframe || '',
      sourceCellId: cell.id,
      copiedAt: Date.now(),
      drawings: targets,
    });
    getDrawingsCtrl(cell)?.copy?.(targets.map((d) => d.id));
    showToast(`已复制 ${targets.length} 个绘图 (Ctrl+V 可粘贴)`, 'success');
    return targets.length;
  };

  const pasteToCell = (cell: ChartCellLike, anchorOverride?: PasteAnchor | null): number => {
    const entry = getDrawingClipboard();
    if (!entry || entry.drawings.length === 0) return 0;

    const remapped = remapDrawingsForTarget(entry, cell, anchorOverride);
    const ctrl = getDrawingsCtrl(cell);
    let pastedCount = 0;

    if (typeof ctrl?.insertClones === 'function') {
      const created = ctrl.insertClones(remapped);
      pastedCount = created.length;
    } else {
      const createdIds: string[] = [];
      for (const doc of remapped) {
        const added = cell.chart.drawings.add(doc.type, {
          paneId: doc.paneId,
          anchors: doc.anchors,
          style: doc.style,
          text: doc.text,
          props: doc.props,
        });
        if (added?.id) {
          if (doc.locked || doc.visible === false || doc.showOn) {
            cell.chart.drawings.update(added.id, {
              ...(doc.locked ? { locked: true } : {}),
              ...(doc.visible === false ? { visible: false } : {}),
              ...(doc.showOn ? { showOn: doc.showOn } : {}),
            });
          }
          createdIds.push(added.id);
        }
      }
      if (createdIds.length > 0) {
        cell.chart.drawings.select(createdIds);
      }
      pastedCount = createdIds.length;
    }

    if (pastedCount > 0) {
      if (remapped.some((d) => d.type === 'position')) {
        opts?.onPasted?.(cell as unknown as NonNullable<VelaWorkspace['active']>);
      }
      cell.chart.renderer.focus();
      showToast(`已粘贴 ${pastedCount} 个绘图`, 'success');
    }
    return pastedCount;
  };

  syncCells();

  const wsAny = ws as unknown as {
    on: (evt: string, cb: () => void) => () => void;
  };
  const unsubActive = wsAny.on('cell:active', syncCells);
  const unsubLayout = wsAny.on('layout:changed', syncCells);

  const onCopyEvent = (ev: Event) => {
    if (disposed) return;
    const detail = (ev as CustomEvent<{ cell?: ChartCellLike; drawings?: SerializedDrawingDoc[] }>).detail;
    const targetCell = (detail?.cell ?? ws.active) as unknown as ChartCellLike | null;
    if (!targetCell) return;
    copyFromCell(targetCell, detail?.drawings);
  };

  const onPasteEvent = (ev: Event) => {
    if (disposed) return;
    const detail = (ev as CustomEvent<{ cell?: ChartCellLike; anchor?: PasteAnchor | null }>).detail;
    const targetCell = (detail?.cell ?? ws.active) as unknown as ChartCellLike | null;
    if (!targetCell) return;
    pasteToCell(targetCell, detail?.anchor ?? null);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disposed) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (isEditableEventTarget(e.target)) return;
    if (document.querySelector('.of-modal-backdrop')) return;

    const key = e.key.toLowerCase();
    if (key === 'c') {
      const selText = window.getSelection?.()?.toString?.() ?? '';
      if (selText.length > 0) return;
      const active = ws.active as unknown as ChartCellLike | null;
      if (!active) return;
      if (getSelectedIdsForCell(active).length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      copyFromCell(active);
    } else if (key === 'v') {
      if (!hasDrawingClipboard()) return;
      const active = ws.active as unknown as ChartCellLike | null;
      if (!active) return;
      e.preventDefault();
      e.stopPropagation();
      pasteToCell(active);
    }
  };

  window.addEventListener('dm:copy-drawing', onCopyEvent);
  window.addEventListener('dm:paste-drawings', onPasteEvent);
  window.addEventListener('keydown', onKeyDown, true);

  return {
    copyFromCell,
    pasteToCell,
    dispose() {
      disposed = true;
      window.removeEventListener('dm:copy-drawing', onCopyEvent);
      window.removeEventListener('dm:paste-drawings', onPasteEvent);
      window.removeEventListener('keydown', onKeyDown, true);
      unsubActive?.();
      unsubLayout?.();
      for (const u of boundUnsubs.values()) u();
      boundUnsubs.clear();
      selectedIdsByCell.clear();
    },
  };
}

function dataUrlToPngBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binStr = window.atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

export async function copyWorkspaceScreenshot(
  ws: VelaWorkspace,
  opts?: { forceDownload?: boolean; onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void }
): Promise<void> {
  const wsAny = ws as unknown as {
    screenshot?: () => string | null;
    downloadScreenshot?: () => void;
    toastHost?: { show?: (msg: string, tone?: string) => void };
  };
  const showToast = (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    if (opts?.onToast) opts.onToast(msg, tone);
    else wsAny.toastHost?.show?.(msg, tone);
  };

  if (opts?.forceDownload) {
    wsAny.downloadScreenshot?.();
    showToast('已下载布局截图 PNG', 'info');
    return;
  }

  const dataUrl = wsAny.screenshot?.();
  if (!dataUrl) {
    showToast('当前图表暂不可截图', 'error');
    return;
  }

  const canWriteClipboard =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined';

  if (canWriteClipboard) {
    try {
      const blob = dataUrlToPngBlob(dataUrl);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('截图已复制到剪贴板，可直接 Ctrl+V 发送', 'success');
      return;
    } catch {
      // Fall through to PNG download fallback
    }
  }

  wsAny.downloadScreenshot?.();
  showToast('当前环境不支持直接写入剪贴板，已自动下载截图 PNG', 'info');
}
