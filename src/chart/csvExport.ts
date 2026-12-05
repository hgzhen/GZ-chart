import type { OHLCV } from '@luxalgo/vela/plugin';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { formatTimeframeShort } from './customTimeframes';
import {
  epochMsToWallTime,
  formatUtcOffsetLabel,
  getChartDisplayTimeZone,
} from './timezoneUtils';

export type CsvRangeMode = 'all' | 'visible' | 'last200' | 'last500' | 'last1500';
export type CsvScopeMode = 'active' | 'all_panes';

export interface PaneExportMeta {
  cellId: string;
  isActive: boolean;
  symbol: string;
  timeframe: string;
  timeframeLabel: string;
  totalBars: number;
  visibleBars: number;
  indicatorColumns: string[];
}

export interface WorkspaceExportMeta {
  panes: PaneExportMeta[];
  activeCellId: string | null;
  timeZone: string;
  timeZoneLabel: string;
  isReplay: boolean;
}

export interface CsvExportResult {
  cellId: string;
  symbol: string;
  timeframeLabel: string;
  filename: string;
  rowCount: number;
  columnNames: string[];
  csvText: string;
}

interface IndicatorSeriesLike {
  kind?: string;
  title?: string;
  displayTitle?: unknown;
  display?: number;
  bars?: Array<{ close?: number } | undefined>;
  points?: Array<{ value?: number } | undefined>;
}

interface IndicatorModelLike {
  id: string;
  title?: unknown;
  shorttitle?: unknown;
  displayTitle?: unknown;
  displayShorttitle?: unknown;
  native?: { type?: string };
  inputValues?: Record<string, unknown>;
  series?: IndicatorSeriesLike[];
}

interface RendererSceneLike {
  bars?: readonly OHLCV[];
  indicators?: Map<string, IndicatorModelLike>;
  offsetOf?: (id: string) => number;
}

interface RendererCsvLike {
  bars?: readonly OHLCV[];
  scene?: RendererSceneLike;
  modelTitle?: (model: IndicatorModelLike) => string;
  legendTitle?: (model: IndicatorModelLike) => string;
  seriesTitle?: (s: IndicatorSeriesLike, model: IndicatorModelLike) => string;
  getVisibleRange?: () => { from: number; to: number } | null;
}

type WorkspaceCellLike = ReturnType<VelaWorkspace['cells']>[number];

function getNativeRenderer(cell: WorkspaceCellLike): RendererCsvLike | null {
  const rc = cell.chart.renderer as unknown as
    | ({ renderer?: RendererCsvLike } & RendererCsvLike)
    | undefined;
  const orch = (
    cell.chart as unknown as {
      orchestrator?: { renderer?: RendererCsvLike; bars?: readonly OHLCV[] };
    }
  ).orchestrator;
  return rc?.renderer ?? orch?.renderer ?? rc ?? null;
}

function getCellBars(
  cell: WorkspaceCellLike,
  native: RendererCsvLike | null
): readonly OHLCV[] {
  if (Array.isArray(native?.bars)) return native.bars;
  if (Array.isArray(native?.scene?.bars)) return native.scene.bars;
  const orch = (cell.chart as unknown as { orchestrator?: { bars?: readonly OHLCV[] } })
    .orchestrator;
  if (Array.isArray(orch?.bars)) return orch.bars;
  return [];
}

interface ExtractedIndicatorCol {
  name: string;
  readValue: (barIdx: number) => number | undefined;
}

function getWorkspaceCells(ws: VelaWorkspace | null): WorkspaceCellLike[] {
  if (!ws) return [];
  if (typeof ws.cells === 'function') return ws.cells();
  return ws.active ? [ws.active] : [];
}

function formatModelInputSuffix(model: IndicatorModelLike): string {
  const vals = model.inputValues;
  if (!vals || typeof vals !== 'object') return '';
  const picked: string[] = [];
  for (const [k, v] of Object.entries(vals)) {
    if (k === 'source' || k === 'src' || k === 'offset' || k === 'timeframe') continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      picked.push(String(v));
    }
    if (picked.length >= 3) break;
  }
  return picked.length > 0 ? `(${picked.join(',')})` : '';
}

function resolveIndicatorBaseTitle(
  renderer: RendererCsvLike,
  model: IndicatorModelLike
): string {
  const raw =
    (typeof renderer.legendTitle === 'function' ? renderer.legendTitle(model) : '') ||
    (typeof renderer.modelTitle === 'function' ? renderer.modelTitle(model) : '') ||
    (typeof model.shorttitle === 'string' ? model.shorttitle : '') ||
    (typeof model.title === 'string' ? model.title : '') ||
    model.id ||
    'Indicator';
  const clean = String(raw).trim() || 'Indicator';
  if (!/\d/.test(clean)) {
    const suffix = formatModelInputSuffix(model);
    if (suffix) return `${clean} ${suffix}`;
  }
  return clean;
}

function extractIndicatorColumns(renderer: RendererCsvLike): ExtractedIndicatorCol[] {
  const scene = renderer.scene;
  const indicators = scene?.indicators;
  if (!indicators || typeof indicators.values !== 'function') return [];

  const rawCols: ExtractedIndicatorCol[] = [];
  const usedNames = new Map<string, number>();

  const reserveUniqueName = (candidate: string): string => {
    const base = candidate.trim() || 'Plot';
    const seen = usedNames.get(base) ?? 0;
    usedNames.set(base, seen + 1);
    return seen === 0 ? base : `${base} (${seen + 1})`;
  };

  for (const model of indicators.values()) {
    if (model.native?.type === 'volume') continue;
    if (!Array.isArray(model.series) || model.series.length === 0) continue;

    const exportableSeries = model.series.filter((s) => {
      if (!s) return false;
      if (typeof s.display === 'number' && s.display === 0) return false;
      if ((s.kind === 'candle' || s.kind === 'bar') && Array.isArray(s.bars)) return true;
      return Array.isArray(s.points);
    });
    if (exportableSeries.length === 0) continue;

    const baseTitle = resolveIndicatorBaseTitle(renderer, model);
    const offset = typeof scene.offsetOf === 'function' ? scene.offsetOf(model.id) : 0;

    for (const s of exportableSeries) {
      const sTitleRaw =
        (typeof renderer.seriesTitle === 'function' ? renderer.seriesTitle(s, model) : '') ||
        s.title ||
        '';
      const sTitle = String(sTitleRaw).trim();

      let colLabel = baseTitle;
      if (exportableSeries.length > 1 || (sTitle && sTitle !== baseTitle && sTitle !== 'Plot')) {
        if (!sTitle || sTitle === baseTitle) {
          colLabel = baseTitle;
        } else if (baseTitle.startsWith(sTitle) || sTitle.startsWith(baseTitle)) {
          colLabel = sTitle.length >= baseTitle.length ? sTitle : `${baseTitle} - ${sTitle}`;
        } else {
          colLabel = `${baseTitle} - ${sTitle}`;
        }
      }

      const uniqueName = reserveUniqueName(colLabel);

      if ((s.kind === 'candle' || s.kind === 'bar') && Array.isArray(s.bars)) {
        const seriesBars = s.bars;
        rawCols.push({
          name: uniqueName,
          readValue: (barIdx) => {
            const p = seriesBars[barIdx - offset];
            return p?.close;
          },
        });
      } else if (Array.isArray(s.points)) {
        const points = s.points;
        rawCols.push({
          name: uniqueName,
          readValue: (barIdx) => {
            const p = points[barIdx - offset];
            return p?.value;
          },
        });
      }
    }
  }

  return rawCols;
}

export function sliceIndicesForRange(
  bars: readonly OHLCV[],
  cell: WorkspaceCellLike,
  native: RendererCsvLike | null,
  rangeMode: CsvRangeMode
): [number, number] {
  const n = bars.length;
  if (n === 0) return [0, -1];

  if (rangeMode === 'last200') {
    return [Math.max(0, n - 200), n - 1];
  }
  if (rangeMode === 'last500') {
    return [Math.max(0, n - 500), n - 1];
  }
  if (rangeMode === 'last1500') {
    return [Math.max(0, n - 1500), n - 1];
  }
  if (rangeMode === 'visible') {
    const vr = cell.chart.getVisibleRange?.() ?? native?.getVisibleRange?.();
    if (vr && Number.isFinite(vr.from) && Number.isFinite(vr.to)) {
      let start = 0;
      while (start < n && bars[start].time < vr.from) start += 1;
      let end = n - 1;
      while (end >= start && bars[end].time > vr.to) end -= 1;
      if (end >= start) {
        return [start, end];
      }
    }
  }

  return [0, n - 1];
}

export function countBarsForRange(
  totalBars: number,
  visibleBars: number,
  rangeMode: CsvRangeMode
): number {
  if (totalBars <= 0) return 0;
  if (rangeMode === 'visible') return Math.max(0, visibleBars || totalBars);
  if (rangeMode === 'last200') return Math.min(totalBars, 200);
  if (rangeMode === 'last500') return Math.min(totalBars, 500);
  if (rangeMode === 'last1500') return Math.min(totalBars, 1500);
  return totalBars;
}

export function inspectChartExportMeta(ws: VelaWorkspace | null): WorkspaceExportMeta {
  const cells = getWorkspaceCells(ws);
  const activeId = ws?.active?.id ?? cells[0]?.id ?? null;
  const timeZone = getChartDisplayTimeZone(ws);
  const timeZoneLabel = formatUtcOffsetLabel(timeZone);
  const isReplay = Boolean(ws?.replay?.state?.active);

  const panes: PaneExportMeta[] = cells.map((cell) => {
    const native = getNativeRenderer(cell);
    const bars = getCellBars(cell, native);
    const [visStart, visEnd] = sliceIndicesForRange(bars, cell, native, 'visible');
    const visibleBars = visEnd >= visStart ? visEnd - visStart + 1 : 0;
    const cols = native ? extractIndicatorColumns(native) : [];
    const timeframe = cell.timeframe || '5';
    return {
      cellId: cell.id,
      isActive: cell.id === activeId,
      symbol: cell.symbol || 'BINANCE:BTCUSDT.P',
      timeframe,
      timeframeLabel: formatTimeframeShort(timeframe),
      totalBars: bars.length,
      visibleBars,
      indicatorColumns: cols.map((c) => c.name),
    };
  });

  return {
    panes,
    activeCellId: activeId,
    timeZone,
    timeZoneLabel,
    isReplay,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvNumber(v: unknown): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '';
  return String(Number(v.toPrecision(12)));
}

function sanitizeFilenamePart(value: string): string {
  return String(value || '')
    .trim()
    .replace(/[:/\\?*|"<>]/g, '_')
    .replace(/\s+/g, '_');
}

export function extractChartCsv(
  cell: WorkspaceCellLike,
  ws: VelaWorkspace,
  rangeMode: CsvRangeMode
): CsvExportResult {
  const native = getNativeRenderer(cell);
  const bars = getCellBars(cell, native);
  const timeZone = getChartDisplayTimeZone(ws);
  const isReplay = Boolean(ws.replay?.state?.active);
  const symbol = cell.symbol || 'BINANCE:BTCUSDT.P';
  const tfLabel = formatTimeframeShort(cell.timeframe || '5');
  const indicatorCols = native ? extractIndicatorColumns(native) : [];

  const [startIdx, endIdx] = sliceIndicesForRange(bars, cell, native, rangeMode);
  const columnNames = [
    'time',
    'timestamp',
    'open',
    'high',
    'low',
    'close',
    'volume',
    ...indicatorCols.map((c) => c.name),
  ];

  const lines: string[] = [columnNames.map(escapeCsvCell).join(',')];

  for (let i = startIdx; i <= endIdx; i += 1) {
    const b = bars[i];
    if (!b) continue;
    const wall = epochMsToWallTime(b.time, timeZone);
    const row = [
      wall.displayStr,
      String(b.time),
      formatCsvNumber(b.open),
      formatCsvNumber(b.high),
      formatCsvNumber(b.low),
      formatCsvNumber(b.close),
      formatCsvNumber(b.volume ?? 0),
      ...indicatorCols.map((col) => formatCsvNumber(col.readValue(i))),
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  const stampMs = endIdx >= startIdx && bars[endIdx] ? bars[endIdx].time : Date.now();
  const stampWall = epochMsToWallTime(stampMs, timeZone);
  const stampSlug = `${stampWall.dateStr.replace(/-/g, '')}-${stampWall.timeStr.replace(/:/g, '')}`;
  const filename = `${sanitizeFilenamePart(symbol)}_${sanitizeFilenamePart(tfLabel)}_${stampSlug}${isReplay ? '_replay' : ''}.csv`;

  return {
    cellId: cell.id,
    symbol,
    timeframeLabel: tfLabel,
    filename,
    rowCount: Math.max(0, endIdx - startIdx + 1),
    columnNames,
    csvText: lines.join('\r\n'),
  };
}

export function exportWorkspaceCsvs(
  ws: VelaWorkspace | null,
  scope: CsvScopeMode,
  rangeMode: CsvRangeMode
): CsvExportResult[] {
  if (!ws) return [];
  const cells = getWorkspaceCells(ws);
  if (cells.length === 0) return [];
  const targets =
    scope === 'all_panes'
      ? cells
      : [ws.active ?? cells[0]].filter((c): c is WorkspaceCellLike => Boolean(c));

  return targets.map((cell) => extractChartCsv(cell, ws, rangeMode));
}

function triggerSingleDownload(filename: string, csvText: string): void {
  const blob = new Blob(['\uFEFF' + csvText], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}

export function downloadCsvFiles(results: readonly CsvExportResult[]): void {
  results.forEach((res, idx) => {
    if (idx === 0) {
      triggerSingleDownload(res.filename, res.csvText);
    } else {
      window.setTimeout(() => {
        triggerSingleDownload(res.filename, res.csvText);
      }, idx * 120);
    }
  });
}

export async function copyCsvToClipboard(
  results: readonly CsvExportResult[],
  timeZoneLabel: string
): Promise<boolean> {
  if (results.length === 0) return false;
  const payload =
    results.length === 1
      ? results[0].csvText
      : results
          .map(
            (r) =>
              `### ${r.symbol} · ${r.timeframeLabel} (${timeZoneLabel}, ${r.rowCount} bars)\r\n${r.csvText}`
          )
          .join('\r\n\r\n');

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(payload);
      return true;
    }
  } catch {
    // fall through to legacy textarea fallback
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = payload;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
