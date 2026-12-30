import {
  normalizePaperSymbol,
  paperBroker,
  type PaperBar,
} from './paperBroker';
import {
  fetchCatchupBars,
  subscribeLiveCandles,
} from './tradingViewProvider';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function pickCatchupTimeframe(gapMs: number): {
  tf: '1' | '5' | '15' | '60';
  maxLookbackMs: number;
} {
  if (gapMs <= 16 * HOUR_MS) {
    return { tf: '1', maxLookbackMs: 16 * HOUR_MS };
  }
  if (gapMs <= 3 * DAY_MS) {
    return { tf: '5', maxLookbackMs: 3 * DAY_MS };
  }
  if (gapMs <= 10 * DAY_MS) {
    return { tf: '15', maxLookbackMs: 10 * DAY_MS };
  }
  return { tf: '60', maxLookbackMs: 40 * DAY_MS };
}

class PaperMarketSyncManager {
  private started = false;
  private activeChartSymbol = '';
  private panelOpen = false;
  private unsubBroker: (() => void) | null = null;
  private unsubBySymbol = new Map<string, () => void>();
  private catchingUp = new Map<string, { baseline: number; queue: PaperBar[] }>();
  private hiddenAtMs: number | null = null;
  private visListener: (() => void) | null = null;

  start(): void {
    if (this.started) return;
    this.started = true;

    this.unsubBroker = paperBroker.subscribe(() => {
      this.reconcileSubscriptions();
    });

    void this.runCatchup();
    this.reconcileSubscriptions();

    if (typeof document !== 'undefined') {
      this.visListener = () => {
        if (document.visibilityState === 'hidden') {
          this.hiddenAtMs = Date.now();
          return;
        }
        if (document.visibilityState === 'visible') {
          const awayMs = this.hiddenAtMs ? Date.now() - this.hiddenAtMs : 0;
          this.hiddenAtMs = null;
          if (awayMs > 60_000) {
            void this.runCatchup();
          }
        }
      };
      document.addEventListener('visibilitychange', this.visListener);
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.unsubBroker?.();
    this.unsubBroker = null;
    for (const unsub of this.unsubBySymbol.values()) {
      unsub();
    }
    this.unsubBySymbol.clear();
    if (typeof document !== 'undefined' && this.visListener) {
      document.removeEventListener('visibilitychange', this.visListener);
      this.visListener = null;
    }
  }

  setActiveChartSymbol(symbol: string): void {
    const norm = normalizePaperSymbol(symbol);
    if (norm === this.activeChartSymbol) return;
    this.activeChartSymbol = norm;
    if (this.started) {
      this.reconcileSubscriptions();
    }
  }

  setPanelOpen(open: boolean): void {
    if (this.panelOpen === open) return;
    this.panelOpen = open;
    if (this.started) {
      this.reconcileSubscriptions();
    }
  }

  private getTargetSymbols(): Set<string> {
    const targets = new Set<string>(paperBroker.getWatchedSymbols());
    if (this.panelOpen && this.activeChartSymbol) {
      targets.add(this.activeChartSymbol);
    }
    return targets;
  }

  private reconcileSubscriptions(): void {
    if (!this.started) return;
    const targets = this.getTargetSymbols();

    // Unsubscribe symbols that no longer have open positions / pending orders (and aren't active chart when panel open)
    for (const [sym, unsub] of this.unsubBySymbol.entries()) {
      if (!targets.has(sym)) {
        unsub();
        this.unsubBySymbol.delete(sym);
      }
    }

    // Subscribe newly watched symbols to live 1m candles
    for (const sym of targets) {
      if (this.unsubBySymbol.has(sym)) continue;
      const unsub = subscribeLiveCandles(sym, '1', (bar) => {
        const paperBar: PaperBar = {
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        };
        const pending = this.catchingUp.get(sym);
        if (pending) {
          const last = pending.queue[pending.queue.length - 1];
          if (last && last.time === paperBar.time) {
            pending.queue[pending.queue.length - 1] = paperBar;
          } else {
            pending.queue.push(paperBar);
            if (pending.queue.length > 500) pending.queue.shift();
          }
          return;
        }
        paperBroker.onLiveBar(sym, paperBar);
      });
      this.unsubBySymbol.set(sym, unsub);
    }
  }

  async runCatchup(): Promise<void> {
    if (!this.started) return;
    const watched = paperBroker.getWatchedSymbols();
    if (watched.length === 0) return;

    const now = Date.now();
    await Promise.all(
      watched.map(async (sym) => {
        if (this.catchingUp.has(sym)) return;

        const baseline = paperBroker.getCatchupBaseline(sym);
        if (baseline <= 0) return;

        const gapMs = now - baseline;
        if (gapMs <= 90_000) return;

        const { tf, maxLookbackMs } = pickCatchupTimeframe(gapMs);
        const fromMs = Math.max(baseline - 60_000, now - maxLookbackMs);

        const entry = { baseline, queue: [] as PaperBar[] };
        this.catchingUp.set(sym, entry);
        try {
          const bars = await fetchCatchupBars(sym, tf, fromMs, now);
          if (bars.length > 0) {
            paperBroker.onCatchupBars(sym, bars, entry.baseline);
          }
        } finally {
          this.catchingUp.delete(sym);
          const queued = entry.queue.splice(0);
          queued.sort((a, b) => a.time - b.time);
          for (const qBar of queued) {
            paperBroker.onLiveBar(sym, qBar);
          }
        }
      })
    );
  }
}

export const paperMarketSync = new PaperMarketSyncManager();
