import type { OHLCV } from '@luxalgo/vela/plugin';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { estimateTimeframeMs, fetchForwardReplayBars } from './tradingViewProvider';

export interface ReplayNotice {
  kind: 'extending' | 'caught_up' | 'rate_limited';
  text: string;
  retryUntilMs?: number;
}

export interface ReplayExtenderHandle {
  reset: () => void;
  notifyRateLimit: (untilMs: number) => void;
  requestExtendAndContinue: (action: { play?: boolean; step?: boolean }) => Promise<void>;
  dispose: () => void;
}

interface ChartCtrlLike {
  replayQueue: OHLCV[] | null;
  replayPlaying?: boolean;
  rawBars: OHLCV[];
  events: { emit: (evt: string, payload: unknown) => void };
  replayPause: () => void;
  completeReveal: (bar: OHLCV) => void;
  mergeHistoryIntoReplay?: (bars: OHLCV[]) => void;
  prefetchTicks?: () => void;
}

const PREFETCH_THRESHOLD = 250;
const CHUNK_BARS = 1000;

const patchedCtrlProtos = new WeakSet<object>();
const depletedHandlersByCtrl = new WeakMap<object, (wasPlaying: boolean) => void>();

function ensureCtrlDepletionPatch(ctrl: ChartCtrlLike): void {
  const proto = Object.getPrototypeOf(ctrl) as Partial<ChartCtrlLike> | null;
  if (!proto || typeof proto.completeReveal !== 'function' || patchedCtrlProtos.has(proto)) {
    return;
  }
  patchedCtrlProtos.add(proto);
  const origCompleteReveal = proto.completeReveal;
  proto.completeReveal = function patchedCompleteReveal(this: ChartCtrlLike, bar: OHLCV) {
    const onDepleted = depletedHandlersByCtrl.get(this);
    const queue = this.replayQueue;
    if (!onDepleted || !queue || queue.length > 0) {
      origCompleteReveal.call(this, bar);
      return;
    }
    this.events.emit('replay:step', { cursorTime: bar.time, remaining: 0 });
    const wasPlaying = Boolean(this.replayPlaying);
    this.replayPause();
    onDepleted(wasPlaying);
  };
}

export function createReplayExtender(
  ws: VelaWorkspace,
  opts: {
    getSpeedMs: () => number;
    onStateSync: () => void;
    onNoticeChange: (notice: ReplayNotice | null) => void;
  }
): ReplayExtenderHandle {
  const inFlightByCell = new Map<string, Promise<void>>();
  const caughtUpByCell = new Set<string>();
  let resumeAfterExtend = false;
  let rateLimitUntilMs = 0;
  let disposed = false;

  const getCells = () =>
    typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];

  const getCtrl = (cell: ReturnType<typeof getCells>[number]): ChartCtrlLike | null => {
    const ctrl = (cell.chart.replay as unknown as { ctrl?: ChartCtrlLike } | undefined)?.ctrl;
    return ctrl ?? null;
  };

  const reset = () => {
    inFlightByCell.clear();
    caughtUpByCell.clear();
    resumeAfterExtend = false;
    opts.onNoticeChange(null);
  };

  const extendCell = (
    cell: ReturnType<typeof getCells>[number],
    ctrl: ChartCtrlLike
  ): Promise<void> => {
    const existing = inFlightByCell.get(cell.id);
    if (existing) return existing;

    const p = (async () => {
      const queue = ctrl.replayQueue;
      const rawBars = ctrl.rawBars;
      if (!queue || !Array.isArray(rawBars) || rawBars.length === 0) return;

      const tail = queue[queue.length - 1] ?? rawBars[rawBars.length - 1];
      if (!tail) return;

      const res = await fetchForwardReplayBars(
        cell.symbol || 'BINANCE:BTCUSDT.P',
        cell.timeframe || '5',
        tail.time,
        CHUNK_BARS
      );
      if (disposed || !ws.replay.state.active || ctrl.replayQueue !== queue) {
        return;
      }

      if (res.rateLimited) {
        rateLimitUntilMs = Math.max(rateLimitUntilMs, res.rateLimited.blockedUntil);
        resumeAfterExtend = false;
        ws.replay.pause();
        const sec = Math.max(1, Math.ceil((rateLimitUntilMs - Date.now()) / 1000));
        opts.onNoticeChange({
          kind: 'rate_limited',
          retryUntilMs: rateLimitUntilMs,
          text: `Binance 限频冷却中，约 ${sec}s 后恢复（已自动暂停）`,
        });
        return;
      }

      if (res.bars.length > 0) {
        const currentTail = queue[queue.length - 1] ?? ctrl.rawBars[ctrl.rawBars.length - 1];
        const minTime = currentTail ? currentTail.time : tail.time;
        const freshBars = res.bars.filter((b) => b.time > minTime);
        if (freshBars.length > 0) {
          if (typeof ctrl.mergeHistoryIntoReplay === 'function') {
            ctrl.mergeHistoryIntoReplay(freshBars);
          } else {
            queue.push(...freshBars);
          }
          ctrl.prefetchTicks?.();
        }
        caughtUpByCell.delete(cell.id);
        opts.onStateSync();
        if (resumeAfterExtend) {
          resumeAfterExtend = false;
          opts.onNoticeChange(null);
          ws.replay.play(opts.getSpeedMs());
        } else {
          opts.onNoticeChange(null);
        }
        return;
      }

      if (res.caughtUp) {
        caughtUpByCell.add(cell.id);
        if (ctrl.replayQueue && ctrl.replayQueue.length === 0) {
          resumeAfterExtend = false;
          ws.replay.pause();
          opts.onNoticeChange({ kind: 'caught_up', text: '已回放至最新行情' });
        }
      }
    })()
      .catch(() => {
        if (resumeAfterExtend) {
          resumeAfterExtend = false;
          opts.onNoticeChange(null);
        }
      })
      .finally(() => {
        inFlightByCell.delete(cell.id);
      });

    inFlightByCell.set(cell.id, p);
    return p;
  };

  const checkAndExtendCells = () => {
    if (disposed || !ws.replay.state.active) return;
    const now = Date.now();
    if (now < rateLimitUntilMs) return;

    for (const cell of getCells()) {
      const ctrl = getCtrl(cell);
      if (!ctrl || !ctrl.replayQueue || ctrl.rawBars.length === 0) continue;

      ensureCtrlDepletionPatch(ctrl);
      depletedHandlersByCtrl.set(ctrl, (cellWasPlaying: boolean) => {
        if (disposed || !ws.replay.state.active) return;
        const wasPlaying = cellWasPlaying || ws.replay.state.playing;
        ws.replay.pause();

        const tail = ctrl.rawBars[ctrl.rawBars.length - 1];
        const stepMs = estimateTimeframeMs(cell.timeframe || '5');
        const nearNowTol = Math.max(2 * stepMs, 60_000);

        if (tail && tail.time >= Date.now() - nearNowTol) {
          caughtUpByCell.add(cell.id);
          resumeAfterExtend = false;
          opts.onNoticeChange({ kind: 'caught_up', text: '已回放至最新行情' });
          return;
        }

        if (Date.now() < rateLimitUntilMs) {
          resumeAfterExtend = false;
          return;
        }

        resumeAfterExtend = wasPlaying;
        opts.onNoticeChange({ kind: 'extending', text: '正在续载后续K线…' });
        void extendCell(cell, ctrl);
      });

      const queue = ctrl.replayQueue;
      if (queue.length > PREFETCH_THRESHOLD) {
        caughtUpByCell.delete(cell.id);
        continue;
      }
      if (inFlightByCell.has(cell.id) || caughtUpByCell.has(cell.id)) continue;

      const tail = queue[queue.length - 1] ?? ctrl.rawBars[ctrl.rawBars.length - 1];
      if (!tail) continue;
      const stepMs = estimateTimeframeMs(cell.timeframe || '5');
      if (tail.time >= now - Math.max(2 * stepMs, 60_000)) {
        caughtUpByCell.add(cell.id);
        if (queue.length === 0 && cell.id === (ws.active?.id ?? getCells()[0]?.id)) {
          opts.onNoticeChange({ kind: 'caught_up', text: '已回放至最新行情' });
        }
        continue;
      }

      if (queue.length === 0) {
        opts.onNoticeChange({ kind: 'extending', text: '正在续载后续K线…' });
      }
      void extendCell(cell, ctrl);
    }
  };

  const requestExtendAndContinue = async (action: { play?: boolean; step?: boolean }) => {
    if (disposed || !ws.replay.state.active) return;
    if (Date.now() < rateLimitUntilMs) {
      const sec = Math.max(1, Math.ceil((rateLimitUntilMs - Date.now()) / 1000));
      opts.onNoticeChange({
        kind: 'rate_limited',
        retryUntilMs: rateLimitUntilMs,
        text: `Binance 限频冷却中，约 ${sec}s 后恢复（已自动暂停）`,
      });
      return;
    }

    const activeCell = ws.active ?? getCells()[0];
    if (!activeCell) return;
    const ctrl = getCtrl(activeCell);
    if (!ctrl || !ctrl.replayQueue) return;

    caughtUpByCell.delete(activeCell.id);
    resumeAfterExtend = Boolean(action.play);
    opts.onNoticeChange({ kind: 'extending', text: '正在续载后续K线…' });
    await extendCell(activeCell, ctrl);

    if (disposed || !ws.replay.state.active) return;
    if (ctrl.replayQueue && ctrl.replayQueue.length > 0) {
      opts.onNoticeChange(null);
      if (action.step) {
        ws.replay.step();
      } else if (action.play) {
        ws.replay.play(opts.getSpeedMs());
      }
    }
  };

  const wsStateUnsub = (
    ws as unknown as { on: (evt: string, cb: () => void) => () => void }
  ).on('state:changed', checkAndExtendCells);

  const unsubs = [
    wsStateUnsub,
    ws.replay.on('replay:start', () => {
      caughtUpByCell.clear();
      resumeAfterExtend = false;
      opts.onNoticeChange(null);
      checkAndExtendCells();
    }),
    ws.replay.on('replay:step', checkAndExtendCells),
    ws.replay.on('replay:play', checkAndExtendCells),
    ws.replay.on('replay:end', reset),
  ];

  // Attach immediately if already replaying
  checkAndExtendCells();

  return {
    reset,
    notifyRateLimit: (untilMs: number) => {
      rateLimitUntilMs = Math.max(rateLimitUntilMs, untilMs);
      resumeAfterExtend = false;
    },
    requestExtendAndContinue,
    dispose: () => {
      disposed = true;
      for (const u of unsubs) u();
      inFlightByCell.clear();
      caughtUpByCell.clear();
    },
  };
}
