import type { OHLCV } from '@luxalgo/vela/plugin';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { estimateTimeframeMs, sameTvSymbol } from './tradingViewProvider';
import { getMonthSpanForTimeframe } from './customTimeframes';
import type { ReplayBar } from './replayBroker';

export interface ReplayMultiTfSyncHandle {
  syncNow: () => void;
  isSyntheticUpdate: (ctrl: unknown) => boolean;
  isFinestReplayCellForSymbol: (cellId: string) => boolean;
  dispose: () => void;
}

interface ChartCtrlLike {
  rawBars: OHLCV[];
  bars?: OHLCV[];
  replayQueue: OHLCV[] | null;
  applyBar: (bar: OHLCV, notify?: boolean) => void;
  setBarSeries?: (
    raw: OHLCV[],
    opts?: { preserveView?: boolean; clearing?: boolean }
  ) => void;
  notifySessionsBars?: (reason?: string) => void;
  replayStep: () => boolean;
  replayStart: (opts: { from: number }) => Promise<void>;
  endReplay: (
    reason: string | null,
    opts: { restore: boolean; resume: boolean }
  ) => void;
  setMarket: (next: Record<string, unknown>) => Promise<void>;
}

interface CellInfo {
  id: string;
  cell: ReturnType<VelaWorkspace['cells']>[number];
  ctrl: ChartCtrlLike;
  symbol: string;
  timeframe: string;
  tfMs: number;
}

const MAX_CATCHUP_STEPS = 500;

const patchedProtos = new WeakSet<object>();
const syntheticTimeByCtrl = new WeakMap<object, number>();
const lastSyntheticBarByCtrl = new WeakMap<object, OHLCV>();
const applyingSyntheticCtrls = new WeakSet<object>();

export function barCloseMs(open: number, timeframe: string): number {
  const trimmed = (timeframe ?? '60').trim();
  const months = getMonthSpanForTimeframe(trimmed);
  if (months > 0) {
    const d = new Date(open);
    return Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth() + months,
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes()
    );
  }
  return open + estimateTimeframeMs(trimmed || '60');
}

function stripSyntheticBar(ctrl: ChartCtrlLike, repaint = false): boolean {
  const synthTime = syntheticTimeByCtrl.get(ctrl);
  if (synthTime === undefined) return false;

  syntheticTimeByCtrl.delete(ctrl);
  lastSyntheticBarByCtrl.delete(ctrl);

  if (ctrl.rawBars.length > 0 && ctrl.rawBars[ctrl.rawBars.length - 1].time === synthTime) {
    ctrl.rawBars.pop();
    if (
      Array.isArray(ctrl.bars) &&
      ctrl.bars !== ctrl.rawBars &&
      ctrl.bars.length > ctrl.rawBars.length
    ) {
      ctrl.bars.pop();
    }
    if (repaint && typeof ctrl.setBarSeries === 'function') {
      ctrl.setBarSeries(ctrl.rawBars, { preserveView: true });
      ctrl.notifySessionsBars?.();
    }
    return true;
  }
  return false;
}

function getRealBars(ctrl: ChartCtrlLike): OHLCV[] {
  const synthTime = syntheticTimeByCtrl.get(ctrl);
  const raw = ctrl.rawBars;
  if (
    synthTime !== undefined &&
    raw.length > 0 &&
    raw[raw.length - 1].time === synthTime
  ) {
    return raw.slice(0, raw.length - 1);
  }
  return raw;
}

function sameOhlcv(a: OHLCV | undefined, b: OHLCV): boolean {
  if (!a) return false;
  return (
    a.time === b.time &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    (a.volume ?? 0) === (b.volume ?? 0)
  );
}

function ensureCtrlLifecyclePatches(ctrl: ChartCtrlLike): void {
  const proto = Object.getPrototypeOf(ctrl) as Partial<ChartCtrlLike> | null;
  if (!proto || patchedProtos.has(proto)) return;
  patchedProtos.add(proto);

  if (typeof proto.endReplay === 'function') {
    const origEndReplay = proto.endReplay;
    proto.endReplay = function patchedEndReplay(
      this: ChartCtrlLike,
      reason: string | null,
      opts: { restore: boolean; resume: boolean }
    ) {
      stripSyntheticBar(this, false);
      origEndReplay.call(this, reason, opts);
    };
  }

  if (typeof proto.replayStart === 'function') {
    const origReplayStart = proto.replayStart;
    proto.replayStart = function patchedReplayStart(
      this: ChartCtrlLike,
      opts: { from: number }
    ) {
      stripSyntheticBar(this, false);
      return origReplayStart.call(this, opts);
    };
  }

  if (typeof proto.setMarket === 'function') {
    const origSetMarket = proto.setMarket;
    proto.setMarket = function patchedSetMarket(
      this: ChartCtrlLike,
      next: Record<string, unknown>
    ) {
      stripSyntheticBar(this, false);
      return origSetMarket.call(this, next);
    };
  }

  if (typeof proto.replayStep === 'function') {
    const origReplayStep = proto.replayStep;
    proto.replayStep = function patchedReplayStep(this: ChartCtrlLike): boolean {
      const nextBar = this.replayQueue?.[0];
      const ok = origReplayStep.call(this);
      if (ok && nextBar && syntheticTimeByCtrl.get(this) === nextBar.time) {
        syntheticTimeByCtrl.delete(this);
        lastSyntheticBarByCtrl.delete(this);
      }
      return ok;
    };
  }
}

function collectBarsInRange(
  bars: readonly OHLCV[],
  fromInclusive: number,
  toExclusive: number
): OHLCV[] {
  const out: OHLCV[] = [];
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    const b = bars[i];
    if (b.time < fromInclusive) break;
    if (b.time < toExclusive) {
      out.push(b);
    }
  }
  out.reverse();
  return out;
}

export function createReplayMultiTfSync(
  ws: VelaWorkspace,
  opts: {
    onEffectiveReplayBar?: (symbol: string, bar: ReplayBar) => void;
  } = {}
): ReplayMultiTfSyncHandle {
  let disposed = false;
  const watchedCells = new Map<string, { chart: unknown; dispose: () => void }>();
  const catchingUpCells = new Set<string>();

  const getCells = () =>
    typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];

  const getCtrl = (
    cell: ReturnType<VelaWorkspace['cells']>[number]
  ): ChartCtrlLike | null => {
    const ctrl = (cell.chart.replay as unknown as { ctrl?: ChartCtrlLike } | undefined)
      ?.ctrl;
    return ctrl ?? null;
  };

  const getReplayCellInfos = (): CellInfo[] => {
    const infos: CellInfo[] = [];
    for (const cell of getCells()) {
      const ctrl = getCtrl(cell);
      if (!ctrl) continue;
      ensureCtrlLifecyclePatches(ctrl);
      if (ctrl.replayQueue === null || !Array.isArray(ctrl.rawBars) || ctrl.rawBars.length === 0) {
        continue;
      }
      const timeframe = cell.timeframe || '60';
      infos.push({
        id: cell.id,
        cell,
        ctrl,
        symbol: cell.symbol || '',
        timeframe,
        tfMs: estimateTimeframeMs(timeframe),
      });
    }
    return infos;
  };

  const isFinestReplayCellForSymbol = (cellId: string): boolean => {
    const infos = getReplayCellInfos();
    const target = infos.find((info) => info.id === cellId);
    if (!target) {
      return (ws.active?.id ?? getCells()[0]?.id) === cellId;
    }
    const sameSym = infos.filter((info) => sameTvSymbol(info.symbol, target.symbol));
    if (sameSym.length <= 1) return true;
    const minTfMs = Math.min(...sameSym.map((info) => info.tfMs));
    const finestCandidates = sameSym.filter((info) => info.tfMs === minTfMs);
    if (finestCandidates.length === 1) {
      return finestCandidates[0].id === cellId;
    }
    const activeId = ws.active?.id;
    const activeFinest = activeId
      ? finestCandidates.find((info) => info.id === activeId)
      : undefined;
    return (activeFinest ?? finestCandidates[0]).id === cellId;
  };

  const syncAll = () => {
    if (disposed || !ws.replay.state.active) return;

    const infos = getReplayCellInfos();
    if (infos.length < 2) return;

    // Group active-replay cells by symbol using sameTvSymbol equivalence.
    const groups: CellInfo[][] = [];
    for (const info of infos) {
      const existingGroup = groups.find((g) => sameTvSymbol(g[0].symbol, info.symbol));
      if (existingGroup) {
        existingGroup.push(info);
      } else {
        groups.push([info]);
      }
    }

    for (const group of groups) {
      if (group.length < 2) continue;

      // Sort finest timeframe first.
      group.sort((a, b) => a.tfMs - b.tfMs);

      for (const target of group) {
        const tCtrl = target.ctrl;
        const tQueue = tCtrl.replayQueue;
        if (!tQueue || tQueue.length === 0) {
          stripSyntheticBar(tCtrl, true);
          continue;
        }

        const nextBar = tQueue[0];
        const bucketOpen = nextBar.time;
        const bucketClose = barCloseMs(bucketOpen, target.timeframe);

        const finerCandidates = group.filter((s) => s.tfMs < target.tfMs);
        if (finerCandidates.length === 0) {
          stripSyntheticBar(tCtrl, true);
          continue;
        }

        // Choose the finest candidate whose non-synthetic revealed bars cover bucketOpen.
        let primarySource: CellInfo | null = null;
        let primaryRealBars: OHLCV[] = [];
        for (const cand of finerCandidates) {
          const real = getRealBars(cand.ctrl);
          if (real.length > 0 && real[0].time <= bucketOpen) {
            primarySource = cand;
            primaryRealBars = real;
            break;
          }
        }

        if (!primarySource) {
          stripSyntheticBar(tCtrl, true);
          continue;
        }

        let barsInBucket = collectBarsInRange(primaryRealBars, bucketOpen, bucketClose);
        if (barsInBucket.length === 0) {
          stripSyntheticBar(tCtrl, true);
          continue;
        }

        const lastPrimaryBar = barsInBucket[barsInBucket.length - 1];
        let sourceClock = barCloseMs(lastPrimaryBar.time, primarySource.timeframe);

        // If an even finer source exists whose bars extend beyond sourceClock cleanly at boundary,
        // fold those tail intra-sub-bar updates without double-counting volume/wicks.
        for (const ultraFine of finerCandidates) {
          if (ultraFine.tfMs >= primarySource.tfMs) break;
          const ultraReal = getRealBars(ultraFine.ctrl);
          if (ultraReal.length === 0 || ultraReal[0].time > sourceClock) continue;
          const tailStart = sourceClock;
          if (tailStart >= bucketClose) continue;
          const tailBars = collectBarsInRange(ultraReal, tailStart, bucketClose);
          if (tailBars.length > 0) {
            const ultraLast = tailBars[tailBars.length - 1];
            const ultraClock = barCloseMs(ultraLast.time, ultraFine.timeframe);
            if (ultraClock > sourceClock) {
              barsInBucket = [...barsInBucket, ...tailBars];
              sourceClock = ultraClock;
              break;
            }
          }
        }

        const isForming = sourceClock > bucketOpen && sourceClock < bucketClose;
        if (!isForming) {
          stripSyntheticBar(tCtrl, true);
          continue;
        }

        let high = barsInBucket[0].high;
        let low = barsInBucket[0].low;
        let volume = 0;
        for (const b of barsInBucket) {
          if (b.high > high) high = b.high;
          if (b.low < low) low = b.low;
          volume += b.volume ?? 0;
        }

        const forming: OHLCV = {
          time: bucketOpen,
          open: barsInBucket[0].open,
          high,
          low,
          close: barsInBucket[barsInBucket.length - 1].close,
          volume,
        };

        const prevForming = lastSyntheticBarByCtrl.get(tCtrl);
        const lastRaw = tCtrl.rawBars[tCtrl.rawBars.length - 1];
        if (lastRaw?.time === bucketOpen && sameOhlcv(prevForming, forming)) {
          continue;
        }

        syntheticTimeByCtrl.set(tCtrl, bucketOpen);
        lastSyntheticBarByCtrl.set(tCtrl, forming);
        applyingSyntheticCtrls.add(tCtrl);
        try {
          tCtrl.applyBar(forming, true);
        } finally {
          applyingSyntheticCtrls.delete(tCtrl);
        }
      }
    }
  };

  const catchUpCellToSameSymbolClock = (
    cell: ReturnType<VelaWorkspace['cells']>[number]
  ) => {
    if (disposed || !ws.replay.state.active) return;
    const ctrl = getCtrl(cell);
    if (!ctrl || !ctrl.replayQueue || ctrl.replayQueue.length === 0) return;

    const sym = cell.symbol || '';
    const tf = cell.timeframe || '60';
    let maxOtherClock = -Infinity;

    for (const other of getReplayCellInfos()) {
      if (other.id === cell.id || !sameTvSymbol(other.symbol, sym)) continue;
      const otherReal = getRealBars(other.ctrl);
      const otherLast = otherReal[otherReal.length - 1];
      if (!otherLast) continue;
      const otherClock = barCloseMs(otherLast.time, other.timeframe);
      if (otherClock > maxOtherClock) {
        maxOtherClock = otherClock;
      }
    }

    if (!Number.isFinite(maxOtherClock)) return;

    catchingUpCells.add(cell.id);
    try {
      for (let i = 0; i < MAX_CATCHUP_STEPS; i += 1) {
        const next = ctrl.replayQueue?.[0];
        if (!next) break;
        if (barCloseMs(next.time, tf) > maxOtherClock) break;
        if (!ctrl.replayStep()) break;
      }
    } finally {
      catchingUpCells.delete(cell.id);
    }
  };

  const clearAllSyntheticRecords = () => {
    for (const cell of getCells()) {
      const ctrl = getCtrl(cell);
      if (!ctrl) continue;
      syntheticTimeByCtrl.delete(ctrl);
      lastSyntheticBarByCtrl.delete(ctrl);
    }
  };

  const syncCellWatchers = () => {
    const cells = getCells();
    const aliveIds = new Set(cells.map((c) => c.id));

    for (const [id, entry] of watchedCells) {
      if (!aliveIds.has(id)) {
        entry.dispose();
        watchedCells.delete(id);
      }
    }

    for (const cell of cells) {
      const ctrl = getCtrl(cell);
      if (ctrl) ensureCtrlLifecyclePatches(ctrl);
      const existing = watchedCells.get(cell.id);
      if (existing) {
        if (existing.chart === cell.chart) continue;
        existing.dispose();
        watchedCells.delete(cell.id);
      }

      const uStart = cell.chart.on('replay:start', () => {
        catchUpCellToSameSymbolClock(cell);
        syncAll();
      });

      const uMarket = cell.chart.on('market:changed', () => {
        syncAll();
      });

      const uBar = cell.chart.on('bar', (bar) => {
        if (disposed || !ws.replay.state.active) return;
        const cCtrl = getCtrl(cell);
        if (cCtrl && applyingSyntheticCtrls.has(cCtrl)) return;
        if (catchingUpCells.has(cell.id)) return;

        const activeCell = ws.active ?? getCells()[0];
        if (!activeCell) return;
        if (!sameTvSymbol(cell.symbol || '', activeCell.symbol || '')) return;
        if (!isFinestReplayCellForSymbol(cell.id)) return;

        opts.onEffectiveReplayBar?.(cell.symbol || activeCell.symbol || '', bar);
      });

      watchedCells.set(cell.id, {
        chart: cell.chart,
        dispose: () => {
          uStart();
          uMarket();
          uBar();
        },
      });
    }
  };

  const wsStateUnsub = (
    ws as unknown as { on: (evt: string, cb: () => void) => () => void }
  ).on('state:changed', () => {
    syncCellWatchers();
    syncAll();
  });

  const unsubs = [
    wsStateUnsub,
    ws.replay.on('replay:start', () => {
      syncCellWatchers();
      syncAll();
    }),
    ws.replay.on('replay:step', () => {
      syncAll();
    }),
    ws.replay.on('replay:tick', () => {
      syncAll();
    }),
    ws.replay.on('replay:end', () => {
      clearAllSyntheticRecords();
    }),
  ];

  syncCellWatchers();
  syncAll();

  return {
    syncNow: () => {
      syncCellWatchers();
      syncAll();
    },
    isSyntheticUpdate: (ctrl: unknown) =>
      ctrl !== null && typeof ctrl === 'object' && applyingSyntheticCtrls.has(ctrl),
    isFinestReplayCellForSymbol,
    dispose: () => {
      disposed = true;
      for (const u of unsubs) u();
      for (const entry of watchedCells.values()) entry.dispose();
      watchedCells.clear();
      catchingUpCells.clear();
      clearAllSyntheticRecords();
    },
  };
}
