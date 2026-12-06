import type { VisibleRange } from '@luxalgo/vela';
import type { OHLCV } from '@luxalgo/vela/plugin';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { setJumpHighlight, getJumpHighlight } from './jumpHighlightOverlay';
import { epochMsToWallTime, getChartDisplayTimeZone } from './timezoneUtils';
import {
  enqueuePendingHistoricalWindow,
  estimateTimeframeMs,
  fetchHistoricalWindow,
  fetchNewerHistoricalBars,
  fetchOlderHistoricalBars,
  sameTvSymbol,
} from './tradingViewProvider';

interface ChartOrchestratorLike {
  rawBars: OHLCV[];
  bars: OHLCV[];
  stopLive: () => void;
  startLive: () => void;
  setBarSeries: (raw: OHLCV[], opts?: { preserveView?: boolean; clearing?: boolean }) => void;
  notifySessionsBars?: (reason?: 'backfill' | 'complete') => void;
}

interface CellHistoricalState {
  cellId: string;
  symbol: string;
  timeframe: string;
  anchorMs: number;
  snappedTime: number;
  label: string;
  extending: boolean;
  reachedGenesis: boolean;
  caughtUpToLive: boolean;
  rateLimitUntilMs: number;
  highlightDismissed?: boolean;
}

interface CellBackfillMeta {
  marketKey: string;
  reachedGenesis: boolean;
  capNotified: boolean;
  genesisNotified: boolean;
  rateLimitUntilMs: number;
}

const EDGE_THRESHOLD_BARS = 80;
const LEFT_BACKFILL_CHUNK_BARS = 1000;
const MAX_BACKFILL_BARS = 20_000;
const MAX_CHUNKS_PER_GESTURE = 4;

export interface ActiveHistoricalStatus {
  cellId: string;
  symbol: string;
  targetTime: number;
  snappedTime: number;
  label: string;
  extending: boolean;
  reachedGenesis: boolean;
  caughtUpToLive: boolean;
  hasHighlight: boolean;
}

export interface JumpResult {
  ok: boolean;
  snapped: boolean;
  snappedTime?: number;
  snappedLabel?: string;
  fetchedWindow: boolean;
  appliedRange?: VisibleRange;
  error?: string;
}

export interface HistoricalJumpManager {
  jumpToTimestamp: (
    targetMs: number,
    opts?: { timeZone?: string }
  ) => Promise<JumpResult>;
  exitHistoricalView: (cellId?: string) => Promise<void>;
  clearHighlight: (cellId?: string) => void;
  clearAllState: () => void;
  getActiveStatus: () => ActiveHistoricalStatus | null;
  dispose: () => void;
}

const patchedCtrlProtos = new WeakSet<object>();
const liveSuppressedByCtrl = new WeakMap<object, () => boolean>();

function ensureStartLivePatch(ctrl: ChartOrchestratorLike): void {
  const proto = Object.getPrototypeOf(ctrl) as Partial<ChartOrchestratorLike> | null;
  if (!proto || typeof proto.startLive !== 'function' || patchedCtrlProtos.has(proto)) {
    return;
  }
  patchedCtrlProtos.add(proto);
  const origStartLive = proto.startLive;
  proto.startLive = function patchedStartLive(this: ChartOrchestratorLike) {
    const isSuppressed = liveSuppressedByCtrl.get(this);
    if (isSuppressed?.()) {
      return;
    }
    origStartLive.call(this);
  };
}

function getOrchestrator(cell: ReturnType<VelaWorkspace['cells']>[number]): ChartOrchestratorLike | null {
  const chartAny = cell.chart as unknown as {
    orchestrator?: ChartOrchestratorLike;
    replay?: { ctrl?: ChartOrchestratorLike };
  };
  return chartAny.orchestrator ?? chartAny.replay?.ctrl ?? null;
}

function resolveTargetBar(
  bars: readonly OHLCV[],
  targetMs: number,
  stepMs: number
): { idx: number; bar: OHLCV; snapped: boolean; reason?: 'before_earliest' | 'after_latest' | 'market_gap' } {
  if (bars.length === 0) {
    throw new Error('empty_bars');
  }
  if (targetMs < bars[0].time) {
    return { idx: 0, bar: bars[0], snapped: true, reason: 'before_earliest' };
  }

  let lo = 0;
  let hi = bars.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= targetMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const bar = bars[ans];
  if (targetMs >= bar.time && targetMs < bar.time + stepMs) {
    return { idx: ans, bar, snapped: false };
  }

  if (ans === bars.length - 1) {
    return { idx: ans, bar, snapped: true, reason: 'after_latest' };
  }

  const nextBar = bars[ans + 1];
  const distPrev = Math.abs(targetMs - bar.time);
  const distNext = Math.abs(nextBar.time - targetMs);
  if (distNext <= distPrev) {
    return { idx: ans + 1, bar: nextBar, snapped: true, reason: 'market_gap' };
  }
  return { idx: ans, bar, snapped: true, reason: 'market_gap' };
}

function estimateVisibleBarSpan(
  bars: readonly OHLCV[],
  range: VisibleRange | null
): number {
  if (!range || bars.length === 0) return 100;
  let count = 0;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].time >= range.from && bars[i].time <= range.to) {
      count += 1;
    }
  }
  if (count < 10) return 100;
  return Math.max(30, Math.min(240, count));
}

function computeCenteredRange(
  bars: readonly OHLCV[],
  targetIdx: number,
  spanBars: number,
  stepMs: number
): VisibleRange {
  const half = Math.floor(spanBars / 2);
  let leftIdx = Math.max(0, targetIdx - half);
  let rightIdx = Math.min(bars.length - 1, leftIdx + spanBars);
  if (rightIdx - leftIdx < spanBars) {
    leftIdx = Math.max(0, rightIdx - spanBars);
  }
  const from = bars[leftIdx].time;
  let to = bars[rightIdx].time;
  if (to <= from) {
    to = from + Math.max(stepMs, 60_000);
  }
  return { from, to };
}

function findIndexAtOrAfter(bars: readonly OHLCV[], time: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let ans = bars.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time >= time) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

function findIndexAtOrBefore(bars: readonly OHLCV[], time: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= time) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function createHistoricalJumpManager(
  ws: VelaWorkspace,
  opts: {
    onStatusChange: (status: ActiveHistoricalStatus | null) => void;
    onToast?: (message: string, kind?: 'info' | 'success' | 'error') => void;
  }
): HistoricalJumpManager {
  const historicalCells = new Map<string, CellHistoricalState>();
  const backfillMeta = new Map<string, CellBackfillMeta>();
  const loadingPills = new Map<string, HTMLElement>();
  const boundCellUnsubs = new Map<string, () => void>();
  const extendTimers = new Map<string, number>();
  const peerSyncTimers = new Map<string, number>();
  const extendInFlight = new Set<string>();
  const peerSyncInFlight = new Set<string>();
  const jumpSuppressMarketEvt = new Set<string>();
  let suppressViewportPropagation = false;
  let disposed = false;

  const marketKeyOf = (cell: ReturnType<VelaWorkspace['cells']>[number]): string =>
    `${cell.symbol || ''}|${cell.timeframe || ''}`;

  const getOrResetMeta = (cell: ReturnType<VelaWorkspace['cells']>[number]): CellBackfillMeta => {
    const key = marketKeyOf(cell);
    const existing = backfillMeta.get(cell.id);
    if (existing && existing.marketKey === key) return existing;
    const fresh: CellBackfillMeta = {
      marketKey: key,
      reachedGenesis: false,
      capNotified: false,
      genesisNotified: false,
      rateLimitUntilMs: 0,
    };
    backfillMeta.set(cell.id, fresh);
    return fresh;
  };

  const removeLoadingPill = (cellId: string) => {
    const existing = loadingPills.get(cellId);
    if (existing) {
      existing.remove();
      loadingPills.delete(cellId);
    }
  };

  const setCellLoadingPill = (cell: ReturnType<VelaWorkspace['cells']>[number], visible: boolean) => {
    if (!visible) {
      removeLoadingPill(cell.id);
      return;
    }
    if (loadingPills.has(cell.id)) return;
    if (window.getComputedStyle(cell.host).position === 'static') {
      cell.host.style.position = 'relative';
    }
    const pill = document.createElement('div');
    pill.className = 'gz-history-loading-pill';
    pill.setAttribute('data-testid', 'gz-history-loading-pill');
    const dot = document.createElement('span');
    dot.className = 'gz-history-loading-dot';
    const label = document.createElement('span');
    label.textContent = '加载更早历史…';
    pill.appendChild(dot);
    pill.appendChild(label);
    cell.host.appendChild(pill);
    loadingPills.set(cell.id, pill);
  };

  const getCells = () =>
    typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];

  const withSyncSuppressed = (fn: () => void) => {
    const wsSyncHolder = ws as unknown as { syncBusy?: boolean };
    const prevSyncBusy = wsSyncHolder.syncBusy;
    wsSyncHolder.syncBusy = true;
    suppressViewportPropagation = true;
    try {
      fn();
    } finally {
      suppressViewportPropagation = false;
      wsSyncHolder.syncBusy = prevSyncBusy;
    }
  };

  const showToast = (message: string, kind: 'info' | 'success' | 'error' = 'info') => {
    if (opts.onToast) {
      opts.onToast(message, kind);
      return;
    }
    const wsAny = ws as unknown as { toastHost?: { show?: (m: string, tone?: string) => void } };
    wsAny.toastHost?.show?.(message, kind);
  };

  const emitStatus = () => {
    if (disposed) return;
    const activeId = ws.active?.id;
    if (!activeId) {
      opts.onStatusChange(null);
      return;
    }
    const st = historicalCells.get(activeId);
    if (!st) {
      opts.onStatusChange(null);
      return;
    }
    opts.onStatusChange({
      cellId: st.cellId,
      symbol: st.symbol,
      targetTime: st.anchorMs,
      snappedTime: st.snappedTime,
      label: st.label,
      extending: st.extending,
      reachedGenesis: st.reachedGenesis,
      caughtUpToLive: st.caughtUpToLive,
      hasHighlight: Boolean(getJumpHighlight(st.cellId)),
    });
  };

  const extendCellLeft = async (
    cellId: string,
    opts?: { targetFromMs?: number; silentCapToast?: boolean }
  ): Promise<boolean> => {
    if (disposed || extendInFlight.has(cellId)) return false;

    const cell = getCells().find((c) => c.id === cellId);
    if (!cell) return false;
    const ctrl = getOrchestrator(cell);
    if (!ctrl || ctrl.rawBars.length === 0) return false;

    const meta = getOrResetMeta(cell);
    const histState = historicalCells.get(cellId);
    const blockedUntil = Math.max(meta.rateLimitUntilMs, histState?.rateLimitUntilMs ?? 0);
    if (Date.now() < blockedUntil) return false;
    if (meta.reachedGenesis || histState?.reachedGenesis) return false;

    const needsMoreLeft = (rawBars: readonly OHLCV[]): boolean => {
      if (rawBars.length === 0) return false;
      const range = cell.chart.getVisibleRange();
      const wantFrom =
        opts?.targetFromMs != null
          ? range
            ? Math.min(opts.targetFromMs, range.from)
            : opts.targetFromMs
          : range?.from;
      if (wantFrom == null) return false;
      const leftVisIdx = findIndexAtOrAfter(rawBars, wantFrom);
      return wantFrom <= rawBars[0].time || leftVisIdx <= EDGE_THRESHOLD_BARS;
    };

    if (!needsMoreLeft(ctrl.rawBars)) return false;

    if (ctrl.rawBars.length >= MAX_BACKFILL_BARS) {
      if (!meta.capNotified && !opts?.silentCapToast) {
        meta.capNotified = true;
        showToast('已加载 20,000 根历史K线（单窗格上限），查看更早时间请按 Alt+G 跳转', 'info');
      }
      return false;
    }

    extendInFlight.add(cellId);
    setCellLoadingPill(cell, true);
    if (histState) {
      histState.extending = true;
      emitStatus();
    }

    const startKey = marketKeyOf(cell);
    const startReplay = Boolean(ws.replay?.state?.active);
    const startHist = Boolean(histState);
    let addedAny = false;

    try {
      for (let chunk = 0; chunk < MAX_CHUNKS_PER_GESTURE; chunk += 1) {
        if (disposed || ctrl.rawBars.length >= MAX_BACKFILL_BARS || !needsMoreLeft(ctrl.rawBars)) {
          break;
        }
        const oldestTime = ctrl.rawBars[0].time;
        const remainingAllowance = MAX_BACKFILL_BARS - ctrl.rawBars.length;
        const reqBars = Math.min(LEFT_BACKFILL_CHUNK_BARS, remainingAllowance);
        const res = await fetchOlderHistoricalBars(
          cell.symbol || 'BINANCE:BTCUSDT.P',
          cell.timeframe || '5',
          oldestTime,
          reqBars
        );
        if (
          disposed ||
          marketKeyOf(cell) !== startKey ||
          Boolean(ws.replay?.state?.active) !== startReplay ||
          historicalCells.has(cellId) !== startHist
        ) {
          break;
        }

        if (res.rateLimited) {
          meta.rateLimitUntilMs = Math.max(meta.rateLimitUntilMs, res.rateLimited.blockedUntil);
          if (histState) {
            histState.rateLimitUntilMs = meta.rateLimitUntilMs;
          }
          showToast(res.rateLimited.message, 'info');
          break;
        }

        if (res.failed) {
          break;
        }

        const curOldest = ctrl.rawBars[0]?.time ?? oldestTime;
        const freshOlder = res.bars.filter((b) => b.time < curOldest);
        if (freshOlder.length > 0) {
          ctrl.setBarSeries([...freshOlder, ...ctrl.rawBars], { preserveView: true });
          ctrl.notifySessionsBars?.(startHist ? 'backfill' : 'complete');
          addedAny = true;

          if (ctrl.rawBars.length >= MAX_BACKFILL_BARS) {
            if (!meta.capNotified && !opts?.silentCapToast) {
              meta.capNotified = true;
              showToast('已加载 20,000 根历史K线（单窗格上限），查看更早时间请按 Alt+G 跳转', 'info');
            }
            break;
          }
        } else if (res.exhausted) {
          meta.reachedGenesis = true;
          if (histState) {
            histState.reachedGenesis = true;
          }
          if (!meta.genesisNotified && !opts?.silentCapToast) {
            meta.genesisNotified = true;
            showToast('已加载至该品种最早历史数据', 'info');
          }
          break;
        } else {
          break;
        }
      }
      return addedAny;
    } finally {
      extendInFlight.delete(cellId);
      removeLoadingPill(cellId);
      const latestState = historicalCells.get(cellId);
      if (latestState) {
        latestState.extending = false;
      }
      emitStatus();
    }
  };

  const checkEdgeExtend = async (cellId: string) => {
    if (disposed || extendInFlight.has(cellId)) return;

    await extendCellLeft(cellId);

    const st = historicalCells.get(cellId);
    if (!st || disposed || extendInFlight.has(cellId)) return;
    if (ws.replay?.state?.active) return;

    const cell = getCells().find((c) => c.id === cellId);
    if (!cell) return;
    const ctrl = getOrchestrator(cell);
    if (!ctrl || ctrl.rawBars.length === 0) return;

    const range = cell.chart.getVisibleRange();
    if (!range) return;

    if (Date.now() < st.rateLimitUntilMs) return;

    const raw = ctrl.rawBars;
    const rightVisIdx = findIndexAtOrBefore(raw, range.to);
    const needRight =
      rightVisIdx >= 0 && raw.length - 1 - rightVisIdx <= EDGE_THRESHOLD_BARS && !st.caughtUpToLive;

    if (!needRight) return;

    extendInFlight.add(cellId);
    st.extending = true;
    emitStatus();

    try {
      const newestTime = ctrl.rawBars[ctrl.rawBars.length - 1].time;
      const res = await fetchNewerHistoricalBars(st.symbol, st.timeframe, newestTime, 750);
      if (disposed || !historicalCells.has(cellId)) return;
      if (res.rateLimited) {
        st.rateLimitUntilMs = Math.max(st.rateLimitUntilMs, res.rateLimited.blockedUntil);
        showToast(res.rateLimited.message, 'info');
        return;
      }
      const curNewest = ctrl.rawBars[ctrl.rawBars.length - 1]?.time ?? newestTime;
      const freshNewer = res.bars.filter((b) => b.time > curNewest);
      if (freshNewer.length > 0) {
        ctrl.setBarSeries([...ctrl.rawBars, ...freshNewer], { preserveView: true });
        ctrl.notifySessionsBars?.('backfill');
      }
      if (res.caughtUp) {
        st.caughtUpToLive = true;
        showToast('已续载至最新实时行情时间范围，点击“回到最新”可恢复实时推送', 'info');
      }
    } finally {
      extendInFlight.delete(cellId);
      const latestState = historicalCells.get(cellId);
      if (latestState) {
        latestState.extending = false;
      }
      emitStatus();
    }
  };

  const resolveSyncTargetsFor = (
    originId?: string
  ): Array<ReturnType<VelaWorkspace['cells']>[number]> => {
    const cells = getCells();
    const origin = (originId ? cells.find((c) => c.id === originId) : ws.active) ?? ws.active;
    if (!origin) return [];
    const setting = ws.sync?.get?.('viewport');
    if (!setting) return [origin];
    if (setting === true) return cells;
    const originGroup = setting[origin.id];
    if (!originGroup) return [origin];
    return cells.filter((c) => c.id === origin.id || setting[c.id] === originGroup);
  };

  const exitSingleCellHistorical = async (cellId: string) => {
    const cell = getCells().find((c) => c.id === cellId);
    const st = historicalCells.get(cellId);
    historicalCells.delete(cellId);
    backfillMeta.delete(cellId);
    removeLoadingPill(cellId);
    setJumpHighlight(cellId, null);
    emitStatus();

    if (cell && st) {
      jumpSuppressMarketEvt.add(cell.id);
      try {
        await cell.chart.setMarket({ bars: 1500, force: true });
        await cell.chart.ready();
      } finally {
        jumpSuppressMarketEvt.delete(cell.id);
      }
    }
  };

  const syncPeersToRange = async (originId: string, range: VisibleRange) => {
    if (disposed || suppressViewportPropagation || ws.replay?.state?.active) return;
    if (!ws.sync?.get?.('viewport')) return;

    const targets = resolveSyncTargetsFor(originId).filter((c) => c.id !== originId);
    if (targets.length === 0) return;

    const mid = Math.round((range.from + range.to) / 2);
    const timeZone = getChartDisplayTimeZone(ws);

    await Promise.all(
      targets.map(async (peer) => {
        if (disposed || peerSyncInFlight.has(peer.id) || extendInFlight.has(peer.id)) return;
        const peerCtrl = getOrchestrator(peer);
        if (!peerCtrl || peerCtrl.rawBars.length === 0) return;

        const peerBars = peerCtrl.rawBars;
        const peerFirst = peerBars[0].time;
        const peerLast = peerBars[peerBars.length - 1].time;
        const peerStep = estimateTimeframeMs(peer.timeframe || '5');
        const nearLiveNow = range.to >= Date.now() - Math.max(4 * peerStep, 120_000);

        if (historicalCells.has(peer.id) && nearLiveNow) {
          peerSyncInFlight.add(peer.id);
          try {
            await exitSingleCellHistorical(peer.id);
            withSyncSuppressed(() => {
              peer.chart.setVisibleRange(range);
            });
          } finally {
            peerSyncInFlight.delete(peer.id);
          }
          return;
        }

        if (!historicalCells.has(originId) && !historicalCells.has(peer.id)) {
          if (range.from < peerFirst + EDGE_THRESHOLD_BARS * peerStep) {
            peerSyncInFlight.add(peer.id);
            try {
              await extendCellLeft(peer.id, {
                targetFromMs: range.from,
                silentCapToast: true,
              });
              if (disposed) return;
              const updatedFirst = peerCtrl.rawBars[0]?.time ?? peerFirst;
              if (updatedFirst <= range.to) {
                withSyncSuppressed(() => {
                  peer.chart.setVisibleRange(range);
                });
                return;
              }
            } finally {
              peerSyncInFlight.delete(peer.id);
            }
          }
        }

        const latestFirst = peerCtrl.rawBars[0]?.time ?? peerFirst;
        const latestLast = peerCtrl.rawBars[peerCtrl.rawBars.length - 1]?.time ?? peerLast;
        const missingHistory =
          mid < latestFirst - 2 * peerStep ||
          (!nearLiveNow && (range.from < latestFirst - 25 * peerStep || range.to > latestLast + 25 * peerStep));

        if (!missingHistory) return;

        peerSyncInFlight.add(peer.id);
        try {
          await jumpSingleCell(peer, mid, {
            timeZone,
            preferredRange: range,
            skipHighlight: true,
          });
        } finally {
          peerSyncInFlight.delete(peer.id);
        }
      })
    );
  };

  const bindCell = (cell: ReturnType<VelaWorkspace['cells']>[number]) => {
    cell.host.setAttribute('data-gz-cell-id', cell.id);
    if (boundCellUnsubs.has(cell.id)) return;

    const uViewport = cell.chart.on('viewport:changed', (range) => {
      if (disposed) return;

      const prevTimer = extendTimers.get(cell.id);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const t = window.setTimeout(() => {
        extendTimers.delete(cell.id);
        void checkEdgeExtend(cell.id);
      }, 140);
      extendTimers.set(cell.id, t);

      if (
        !suppressViewportPropagation &&
        ws.sync?.get?.('viewport') &&
        ws.active?.id === cell.id &&
        range
      ) {
        const prevPeerTimer = peerSyncTimers.get(cell.id);
        if (prevPeerTimer !== undefined) window.clearTimeout(prevPeerTimer);
        const pt = window.setTimeout(() => {
          peerSyncTimers.delete(cell.id);
          void syncPeersToRange(cell.id, range);
        }, 280);
        peerSyncTimers.set(cell.id, pt);
      }
    });

    const uMarket = cell.chart.on('market:changed', ({ symbol, timeframe, prev }) => {
      if (disposed) return;
      backfillMeta.delete(cell.id);
      removeLoadingPill(cell.id);
      if (jumpSuppressMarketEvt.has(cell.id)) return;
      const st = historicalCells.get(cell.id);
      if (!st) {
        // If symbol changed while not in historical mode, ensure any leftover highlight is cleared
        if (!sameTvSymbol(prev.symbol, symbol)) {
          setJumpHighlight(cell.id, null);
        }
        return;
      }

      if (!sameTvSymbol(st.symbol, symbol)) {
        historicalCells.delete(cell.id);
        setJumpHighlight(cell.id, null);
        emitStatus();
        return;
      }

      if (st.timeframe !== timeframe) {
        const hasVisibleHighlight = !st.highlightDismissed && Boolean(getJumpHighlight(cell.id));
        if (!hasVisibleHighlight) {
          st.highlightDismissed = true;
        }
        st.timeframe = timeframe;
        void jumpSingleCell(cell, st.anchorMs, {
          timeZone: getChartDisplayTimeZone(ws),
          forceWindowReload: true,
          skipHighlight: !hasVisibleHighlight,
        });
      }
    });

    boundCellUnsubs.set(cell.id, () => {
      uViewport?.();
      uMarket?.();
    });
  };

  const syncBoundCells = () => {
    const liveIds = new Set<string>();
    for (const cell of getCells()) {
      liveIds.add(cell.id);
      bindCell(cell);
    }
    for (const [id, unsub] of boundCellUnsubs) {
      if (!liveIds.has(id)) {
        unsub();
        boundCellUnsubs.delete(id);
        historicalCells.delete(id);
        backfillMeta.delete(id);
        removeLoadingPill(id);
        setJumpHighlight(id, null);
      }
    }
  };

  const jumpSingleCell = async (
    cell: ReturnType<VelaWorkspace['cells']>[number],
    targetMs: number,
    options: {
      timeZone: string;
      forceWindowReload?: boolean;
      preferredRange?: VisibleRange;
      skipHighlight?: boolean;
      forceShowHighlight?: boolean;
    }
  ): Promise<JumpResult> => {
    bindCell(cell);
    const symbol = cell.symbol || 'BINANCE:BTCUSDT.P';
    const timeframe = cell.timeframe || '5';
    const stepMs = estimateTimeframeMs(timeframe);
    const ctrl = getOrchestrator(cell);

    if (!ctrl) {
      return { ok: false, snapped: false, fetchedWindow: false, error: '图表控制器未就绪' };
    }

    const existingAtStart = historicalCells.get(cell.id);
    if (existingAtStart && options.forceShowHighlight) {
      existingAtStart.highlightDismissed = false;
    }

    ensureStartLivePatch(ctrl);
    liveSuppressedByCtrl.set(ctrl, () => historicalCells.has(cell.id));

    const prevRange = cell.chart.getVisibleRange();
    const currentBars = ctrl.rawBars;
    const spanBars = estimateVisibleBarSpan(currentBars, prevRange);

    const hasLoadedCoverage = (() => {
      if (options.forceWindowReload || currentBars.length === 0) return false;
      const first = currentBars[0].time;
      const last = currentBars[currentBars.length - 1].time;
      if (targetMs < first || targetMs > last + stepMs) return false;

      // Ensure enough context bars exist before & after target so user sees surrounding candles
      const idx = findIndexAtOrBefore(currentBars, targetMs);
      const enoughBefore = idx >= 100 || first <= targetMs - 50 * stepMs;
      const nearNow = last >= Date.now() - 4 * stepMs;
      const enoughAfter = currentBars.length - 1 - idx >= 100 || nearNow;
      return enoughBefore && enoughAfter;
    })();

    const pickVisibleRange = (bars: readonly OHLCV[], targetIdx: number): VisibleRange => {
      if (
        options.preferredRange &&
        bars.length > 0 &&
        options.preferredRange.from >= bars[0].time - 5 * stepMs &&
        options.preferredRange.to <= bars[bars.length - 1].time + 5 * stepMs
      ) {
        return options.preferredRange;
      }
      return computeCenteredRange(bars, targetIdx, spanBars, stepMs);
    };

    if (hasLoadedCoverage) {
      const resolved = resolveTargetBar(currentBars, targetMs, stepMs);
      const visibleRange = pickVisibleRange(currentBars, resolved.idx);
      const label = epochMsToWallTime(resolved.bar.time, options.timeZone).displayStr;

      withSyncSuppressed(() => {
        cell.chart.setVisibleRange(visibleRange);
      });

      const existingState = historicalCells.get(cell.id);
      if (existingState) {
        existingState.anchorMs = targetMs;
        existingState.snappedTime = resolved.bar.time;
        existingState.label = label;
        if (options.forceShowHighlight) {
          existingState.highlightDismissed = false;
        }
      }

      if (!options.skipHighlight && !existingState?.highlightDismissed) {
        setJumpHighlight(cell.id, {
          cellId: cell.id,
          symbol,
          barTime: resolved.bar.time,
          targetTime: targetMs,
          label,
        });
      }
      emitStatus();

      return {
        ok: true,
        snapped: resolved.snapped,
        snappedTime: resolved.bar.time,
        snappedLabel: label,
        fetchedWindow: false,
        appliedRange: visibleRange,
      };
    }

    // Target time is outside currently loaded history -> fetch centered window (before + after)
    const fetched = await fetchHistoricalWindow(symbol, timeframe, targetMs, {
      beforeBars: 750,
      afterBars: 750,
    });

    if (disposed) {
      return { ok: false, snapped: false, fetchedWindow: false, error: '已取消' };
    }

    if (fetched.rateLimited) {
      return {
        ok: false,
        snapped: false,
        fetchedWindow: false,
        error: fetched.rateLimited.message,
      };
    }

    if (fetched.bars.length === 0) {
      return {
        ok: false,
        snapped: false,
        fetchedWindow: false,
        error: '该时间段暂无可用历史 K 线数据（可能早于品种上市时间或处于休市时段）',
      };
    }

    const resolved = resolveTargetBar(fetched.bars, targetMs, stepMs);
    const visibleRange = pickVisibleRange(fetched.bars, resolved.idx);
    const label = epochMsToWallTime(resolved.bar.time, options.timeZone).displayStr;
    const lastFetched = fetched.bars[fetched.bars.length - 1];
    const caughtUp = lastFetched.time >= Date.now() - Math.max(3 * stepMs, 90_000);

    const latestBeforeWrite = historicalCells.get(cell.id);
    const nextHighlightDismissed = latestBeforeWrite
      ? Boolean(latestBeforeWrite.highlightDismissed)
      : Boolean(options.skipHighlight);

    // If the fetched window already reaches real-time present, stay in live mode instead of detached historical mode!
    if (caughtUp) {
      historicalCells.delete(cell.id);
    } else {
      historicalCells.set(cell.id, {
        cellId: cell.id,
        symbol,
        timeframe,
        anchorMs: targetMs,
        snappedTime: resolved.bar.time,
        label,
        extending: false,
        reachedGenesis: false,
        caughtUpToLive: false,
        rateLimitUntilMs: 0,
        highlightDismissed: nextHighlightDismissed,
      });
      ctrl.stopLive();
    }

    enqueuePendingHistoricalWindow(symbol, timeframe, fetched.bars);
    jumpSuppressMarketEvt.add(cell.id);
    try {
      await cell.chart.setMarket({
        bars: Math.max(1500, fetched.bars.length),
        force: true,
        visibleRange,
      });
      await cell.chart.ready();
    } finally {
      jumpSuppressMarketEvt.delete(cell.id);
    }

    if (disposed) {
      return { ok: false, snapped: false, fetchedWindow: true, error: '已取消' };
    }

    if (!caughtUp) {
      ctrl.stopLive();
    }

    withSyncSuppressed(() => {
      cell.chart.setVisibleRange(visibleRange);
    });
    window.requestAnimationFrame(() => {
      if (!disposed) {
        withSyncSuppressed(() => {
          cell.chart.setVisibleRange(visibleRange);
        });
      }
    });

    if (!options.skipHighlight && !historicalCells.get(cell.id)?.highlightDismissed) {
      setJumpHighlight(cell.id, {
        cellId: cell.id,
        symbol,
        barTime: resolved.bar.time,
        targetTime: targetMs,
        label,
      });
    }
    emitStatus();

    return {
      ok: true,
      snapped: resolved.snapped,
      snappedTime: resolved.bar.time,
      snappedLabel: label,
      fetchedWindow: true,
      appliedRange: visibleRange,
    };
  };

  const resolveSyncTargets = (): Array<ReturnType<VelaWorkspace['cells']>[number]> => {
    return resolveSyncTargetsFor(ws.active?.id);
  };

  syncBoundCells();
  const wsAny = ws as unknown as {
    on: (evt: string, cb: () => void) => () => void;
  };
  const unsubActive = wsAny.on('cell:active', () => {
    syncBoundCells();
    emitStatus();
  });
  const unsubLayout = wsAny.on('layout:changed', () => {
    syncBoundCells();
    if (ws.sync?.get?.('viewport') && ws.active) {
      const range = ws.active.chart.getVisibleRange();
      if (range) void syncPeersToRange(ws.active.id, range);
    }
    emitStatus();
  });

  const unsubReplayStart = ws.replay?.on?.('replay:start', () => {
    backfillMeta.clear();
  });
  const unsubReplayEnd = ws.replay?.on?.('replay:end', () => {
    backfillMeta.clear();
  });

  // Also hook ws.sync.set so toggling "时间（平移与缩放）" ON immediately fetches & aligns follower cells
  const syncApi = ws.sync as { set: (kind: 'symbol' | 'timeframe' | 'crosshair' | 'style' | 'drawings' | 'viewport', setting: boolean | Record<string, string> | undefined) => void };
  const origSyncSet = syncApi.set.bind(ws.sync);
  syncApi.set = (kind, setting) => {
    origSyncSet(kind, setting);
    if (kind === 'viewport' && setting && ws.active && !disposed) {
      const range = ws.active.chart.getVisibleRange();
      if (range) {
        void syncPeersToRange(ws.active.id, range);
      }
    }
  };

  return {
    async jumpToTimestamp(targetMs, callOpts) {
      if (!Number.isFinite(targetMs) || targetMs > Date.now()) {
        return {
          ok: false,
          snapped: false,
          fetchedWindow: false,
          error: '不能跳转到未来时间',
        };
      }
      syncBoundCells();
      const timeZone = callOpts?.timeZone || getChartDisplayTimeZone(ws);
      const targets = resolveSyncTargets();
      if (targets.length === 0) {
        return { ok: false, snapped: false, fetchedWindow: false, error: '未找到激活的图表' };
      }

      const active = ws.active;
      const primaryCell = targets.find((c) => c.id === active?.id) ?? targets[0];
      const followers = targets.filter((c) => c.id !== primaryCell.id);

      const primaryRes = await jumpSingleCell(primaryCell, targetMs, {
        timeZone,
        forceShowHighlight: true,
      });
      if (!primaryRes.ok) {
        return primaryRes;
      }

      if (followers.length > 0) {
        await Promise.all(
          followers.map((cell) =>
            jumpSingleCell(cell, targetMs, {
              timeZone,
              preferredRange: primaryRes.appliedRange,
              forceShowHighlight: true,
            })
          )
        );
        if (primaryRes.appliedRange && !disposed) {
          const rangeToPin = primaryRes.appliedRange;
          withSyncSuppressed(() => {
            primaryCell.chart.setVisibleRange(rangeToPin);
          });
          window.requestAnimationFrame(() => {
            if (!disposed) {
              withSyncSuppressed(() => {
                primaryCell.chart.setVisibleRange(rangeToPin);
              });
            }
          });
        }
      }

      if (primaryRes.ok && primaryRes.snapped && primaryRes.snappedLabel) {
        showToast(`该分钟无精确K线，已自动定位至最近K线 ${primaryRes.snappedLabel}`, 'info');
      }
      return primaryRes;
    },

    async exitHistoricalView(cellId) {
      const targetId = cellId ?? ws.active?.id;
      if (!targetId) return;
      if (ws.sync?.get?.('viewport')) {
        const syncedIds = resolveSyncTargetsFor(targetId)
          .map((c) => c.id)
          .filter((id) => historicalCells.has(id));
        const idsToExit = syncedIds.length > 0 ? syncedIds : [targetId];
        await Promise.all(idsToExit.map((id) => exitSingleCellHistorical(id)));
        return;
      }
      await exitSingleCellHistorical(targetId);
    },

    clearHighlight(cellId) {
      const targetId = cellId ?? ws.active?.id;
      if (!targetId) return;
      if (ws.sync?.get?.('viewport')) {
        for (const c of resolveSyncTargetsFor(targetId)) {
          const st = historicalCells.get(c.id);
          if (st) st.highlightDismissed = true;
          setJumpHighlight(c.id, null);
        }
      } else {
        const st = historicalCells.get(targetId);
        if (st) st.highlightDismissed = true;
        setJumpHighlight(targetId, null);
      }
      emitStatus();
    },

    clearAllState() {
      for (const id of historicalCells.keys()) {
        setJumpHighlight(id, null);
      }
      historicalCells.clear();
      backfillMeta.clear();
      for (const id of [...loadingPills.keys()]) {
        removeLoadingPill(id);
      }
      emitStatus();
    },

    getActiveStatus() {
      const activeId = ws.active?.id;
      if (!activeId) return null;
      const st = historicalCells.get(activeId);
      if (!st) return null;
      return {
        cellId: st.cellId,
        symbol: st.symbol,
        targetTime: st.anchorMs,
        snappedTime: st.snappedTime,
        label: st.label,
        extending: st.extending,
        reachedGenesis: st.reachedGenesis,
        caughtUpToLive: st.caughtUpToLive,
        hasHighlight: Boolean(getJumpHighlight(st.cellId)),
      };
    },

    dispose() {
      disposed = true;
      syncApi.set = origSyncSet;
      unsubActive?.();
      unsubLayout?.();
      unsubReplayStart?.();
      unsubReplayEnd?.();
      for (const timer of extendTimers.values()) {
        window.clearTimeout(timer);
      }
      extendTimers.clear();
      for (const timer of peerSyncTimers.values()) {
        window.clearTimeout(timer);
      }
      peerSyncTimers.clear();
      for (const unsub of boundCellUnsubs.values()) {
        unsub();
      }
      boundCellUnsubs.clear();
      for (const id of historicalCells.keys()) {
        setJumpHighlight(id, null);
      }
      historicalCells.clear();
      backfillMeta.clear();
      for (const id of [...loadingPills.keys()]) {
        removeLoadingPill(id);
      }
    },
  };
}
