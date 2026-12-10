import {
  registerRendererLayer,
  type OHLCV,
  type RendererLayerArgs,
} from '@luxalgo/vela/plugin';
import { normalizeBrokerSymbol, replayBroker, type ReplayBar } from './replayBroker';
import { normalizePaperSymbol, paperBroker } from './paperBroker';
import {
  formatPositionPnlBadge,
  paperDisplaySettings,
  type TradeLabelAlignment,
} from './paperDisplaySettings';

let overlayRegistered = false;
let overlayMode: 'replay' | 'paper' = 'paper';
const modeListeners = new Set<() => void>();
let currentOverlaySymbol = '';
let latestActiveBars: readonly OHLCV[] = [];
const barsListeners = new Set<(bars: readonly OHLCV[]) => void>();

export function setTradeOverlayMode(mode: 'replay' | 'paper'): void {
  if (overlayMode === mode) return;
  overlayMode = mode;
  for (const cb of modeListeners) {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  }
}

export function getTradeOverlayMode(): 'replay' | 'paper' {
  return overlayMode;
}

export function setReplayOverlaySymbol(symbol: string): void {
  const prev = currentOverlaySymbol;
  currentOverlaySymbol = normalizeBrokerSymbol(symbol);
  if (prev !== currentOverlaySymbol) {
    for (const cb of modeListeners) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }
}

export function getActiveChartBars(): readonly ReplayBar[] {
  return latestActiveBars;
}

export function getLatestChartBar(): ReplayBar | null {
  return latestActiveBars.length > 0 ? latestActiveBars[latestActiveBars.length - 1] : null;
}

export function onActiveBarsUpdated(cb: (bars: readonly ReplayBar[]) => void): () => void {
  barsListeners.add(cb);
  return () => barsListeners.delete(cb);
}

function notifyBarsUpdated(bars: readonly OHLCV[]): void {
  for (const cb of barsListeners) cb(bars);
}

export function formatOverlayPrice(price: number): string {
  if (!Number.isFinite(price)) return '--';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (abs >= 10) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(5);
}

function findBarIndexForTime(bars: readonly OHLCV[], timeMap: Map<number, number>, time: number): number | null {
  const exact = timeMap.get(time);
  if (exact !== undefined) return exact;
  if (bars.length === 0 || time < bars[0].time) return null;
  let lo = 0;
  let hi = bars.length - 1;
  let ans = 0;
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

function drawEdgePill(
  ctx: CanvasRenderingContext2D,
  plotWidth: number,
  y: number,
  topClamp: number,
  bottomClamp: number,
  text: string,
  bgColor: string,
  align: TradeLabelAlignment = 'right',
  textColor = '#ffffff'
): void {
  const clampedY = Math.max(topClamp + 11, Math.min(bottomClamp - 11, y));
  ctx.font = '600 11px "IBM Plex Mono", Inter, sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 7;
  const h = 19;
  const w = tw + padX * 2;
  const x = align === 'left' ? 8 : Math.max(6, plotWidth - w - 8);

  ctx.save();
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(x, clampedY - h / 2, w, h, 4);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, clampedY + 0.5);
  ctx.restore();
}

export function registerReplayOverlayLayer(): void {
  if (overlayRegistered) return;
  overlayRegistered = true;

  registerRendererLayer({
    id: 'replay-trades',
    placement: 'above-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      let lastArgs: RendererLayerArgs | null = null;

      const draw = (args: RendererLayerArgs) => {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = args.coords.dpr || window.devicePixelRatio || 1;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const cellEl = canvas.closest('.vela-cell');
        const isActiveCell = !cellEl || cellEl.getAttribute('data-active') === '1';
        if (!isActiveCell) {
          ctx.restore();
          return;
        }

        lastArgs = args;
        latestActiveBars = args.bars;
        notifyBarsUpdated(args.bars);

        const isReplayMode = overlayMode === 'replay';
        const normFn = isReplayMode ? normalizeBrokerSymbol : normalizePaperSymbol;
        const snap = isReplayMode ? replayBroker.getSnapshot() : paperBroker.getSnapshot();
        const displayCfg = paperDisplaySettings.getSnapshot();
        const normSym = currentOverlaySymbol;
        const positions =
          displayCfg.showPositions && normSym
            ? snap.positions.filter((p) => normFn(p.symbol) === normSym)
            : [];
        const pendingOrders =
          displayCfg.showPendingOrders && normSym
            ? snap.pendingOrders.filter((o) => normFn(o.symbol) === normSym)
            : [];
        const closedTrades =
          displayCfg.showExecutionMarkers && normSym
            ? snap.closedTrades.filter((t) => normFn(t.symbol) === normSym)
            : [];

        if (positions.length === 0 && pendingOrders.length === 0 && closedTrades.length === 0) {
          ctx.restore();
          return;
        }

        const { coords, scale, bounds, bars } = args;
        const plotWidth = coords.width || canvas.width / dpr;
        const bottomEdge = bounds.top + bounds.height;

        ctx.scale(dpr, dpr);
        ctx.beginPath();
        ctx.rect(0, bounds.top, plotWidth, bounds.height);
        ctx.clip();

        // 1. Open positions + SL/TP shaded bands
        const markPrice =
          (normSym ? snap.lastMarkPriceBySymbol[normSym] : undefined) ??
          (bars.length > 0 ? bars[bars.length - 1].close : undefined);

        for (const pos of positions) {
          const yEntry = coords.priceToY(pos.entryPrice, scale, bounds);
          const entryColor = pos.side === 'long' ? '#38bdf8' : '#f97316';

          if (pos.tp !== undefined && (displayCfg.showSlTpZones || displayCfg.showSlTpLines)) {
            const yTp = coords.priceToY(pos.tp, scale, bounds);
            if (displayCfg.showSlTpZones) {
              const bandTop = Math.min(yEntry, yTp);
              const bandH = Math.abs(yTp - yEntry);
              ctx.fillStyle = 'rgba(8, 153, 129, 0.09)';
              ctx.fillRect(0, bandTop, plotWidth, bandH);
            }

            if (displayCfg.showSlTpLines && yTp >= bounds.top - 10 && yTp <= bottomEdge + 10) {
              ctx.save();
              ctx.strokeStyle = '#089981';
              ctx.lineWidth = 1.25;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(0, yTp);
              ctx.lineTo(plotWidth, yTp);
              ctx.stroke();
              ctx.restore();
              drawEdgePill(
                ctx,
                plotWidth,
                yTp,
                bounds.top,
                bottomEdge,
                `TP ${formatOverlayPrice(pos.tp)}`,
                '#089981',
                displayCfg.labelAlignment
              );
            }
          }

          if (pos.sl !== undefined && (displayCfg.showSlTpZones || displayCfg.showSlTpLines)) {
            const ySl = coords.priceToY(pos.sl, scale, bounds);
            if (displayCfg.showSlTpZones) {
              const bandTop = Math.min(yEntry, ySl);
              const bandH = Math.abs(ySl - yEntry);
              ctx.fillStyle = 'rgba(242, 54, 69, 0.10)';
              ctx.fillRect(0, bandTop, plotWidth, bandH);
            }

            if (displayCfg.showSlTpLines && ySl >= bounds.top - 10 && ySl <= bottomEdge + 10) {
              ctx.save();
              ctx.strokeStyle = '#f23645';
              ctx.lineWidth = 1.25;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(0, ySl);
              ctx.lineTo(plotWidth, ySl);
              ctx.stroke();
              ctx.restore();
              drawEdgePill(
                ctx,
                plotWidth,
                ySl,
                bounds.top,
                bottomEdge,
                `SL ${formatOverlayPrice(pos.sl)}`,
                '#f23645',
                displayCfg.labelAlignment
              );
            }
          }

          if (yEntry >= bounds.top - 10 && yEntry <= bottomEdge + 10) {
            ctx.save();
            ctx.strokeStyle = entryColor;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, yEntry);
            ctx.lineTo(plotWidth, yEntry);
            ctx.stroke();
            ctx.restore();

            const pnlInfo =
              markPrice !== undefined
                ? isReplayMode
                  ? replayBroker.calcPositionPnl(pos, markPrice)
                  : paperBroker.calcPositionPnl(pos, markPrice)
                : { netEstPnl: 0, returnPct: 0, rNow: null };
            const pnlStr = formatPositionPnlBadge(pnlInfo, displayCfg.pnlDisplayMode);
            const pillBg =
              markPrice !== undefined
                ? pnlInfo.netEstPnl >= 0
                  ? '#089981'
                  : '#f23645'
                : entryColor;

            drawEdgePill(
              ctx,
              plotWidth,
              yEntry,
              bounds.top,
              bottomEdge,
              `${pos.side === 'long' ? '多' : '空'} ${pos.qty} @ ${formatOverlayPrice(pos.entryPrice)} | ${pnlStr}`,
              pillBg,
              displayCfg.labelAlignment
            );
          }
        }

        // 2. Pending Limit / Stop orders
        for (const order of pendingOrders) {
          const yOrd = coords.priceToY(order.price, scale, bounds);
          if (yOrd < bounds.top - 10 || yOrd > bottomEdge + 10) continue;

          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(0, yOrd);
          ctx.lineTo(plotWidth, yOrd);
          ctx.stroke();
          ctx.restore();

          const labelPrefix = `${order.orderType === 'limit' ? '限价' : '突破'}${order.side === 'long' ? '多' : '空'}`;
          drawEdgePill(
            ctx,
            plotWidth,
            yOrd,
            bounds.top,
            bottomEdge,
            `${labelPrefix} ${order.qty} @ ${formatOverlayPrice(order.price)}`,
            '#d97706',
            displayCfg.labelAlignment
          );
        }

        // 3. Closed trade markers & entry-exit connectors on visible history
        if (closedTrades.length > 0 && bars.length > 0) {
          const timeMap = new Map<number, number>();
          for (let i = 0; i < bars.length; i++) {
            timeMap.set(bars[i].time, i);
          }

          for (const t of closedTrades) {
            const iEntry = findBarIndexForTime(bars, timeMap, t.entryTime);
            const iExit = findBarIndexForTime(bars, timeMap, t.exitTime);
            if (iEntry === null && iExit === null) continue;

            const isWin = t.netPnl >= 0;
            const winColor = isWin ? '#089981' : '#f23645';

            if (iEntry !== null && iExit !== null) {
              const x1 = coords.logicalToX(iEntry);
              const y1 = coords.priceToY(t.entryPrice, scale, bounds);
              const x2 = coords.logicalToX(iExit);
              const y2 = coords.priceToY(t.exitPrice, scale, bounds);
              if (Math.max(x1, x2) >= 0 && Math.min(x1, x2) <= plotWidth) {
                ctx.save();
                ctx.strokeStyle = isWin ? 'rgba(8, 153, 129, 0.55)' : 'rgba(242, 54, 69, 0.55)';
                ctx.lineWidth = 1.2;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
                ctx.restore();
              }
            }

            if (iEntry !== null) {
              const x = coords.logicalToX(iEntry);
              if (x >= -12 && x <= plotWidth + 12) {
                const y = coords.priceToY(t.entryPrice, scale, bounds);
                const dir = t.side === 'long' ? 1 : -1;
                ctx.save();
                ctx.fillStyle = t.side === 'long' ? '#38bdf8' : '#f97316';
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x - 5, y + dir * 8);
                ctx.lineTo(x + 5, y + dir * 8);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
              }
            }

            if (iExit !== null) {
              const x = coords.logicalToX(iExit);
              if (x >= -12 && x <= plotWidth + 12) {
                const y = coords.priceToY(t.exitPrice, scale, bounds);
                ctx.save();
                ctx.fillStyle = winColor;
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(x, y, 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();

                const prefix = t.exitReason === 'Partial' ? '减仓 ' : '';
                const badge = `${prefix}${t.netPnl >= 0 ? '+' : '-'}$${Math.abs(t.netPnl).toFixed(0)}`;
                ctx.font = '600 10px "IBM Plex Mono", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                ctx.fillStyle = winColor;
                ctx.fillText(badge, x, y - 7);
                ctx.restore();
              }
            }
          }
        }

        ctx.restore();
      };

      const redraw = () => {
        if (lastArgs) draw(lastArgs);
      };
      const unsubReplay = replayBroker.subscribe(() => {
        if (overlayMode === 'replay') redraw();
      });
      const unsubPaper = paperBroker.subscribe(() => {
        if (overlayMode === 'paper') redraw();
      });
      const unsubDisplay = paperDisplaySettings.subscribe(redraw);
      modeListeners.add(redraw);

      return {
        mount(el) {
          canvas = el;
        },
        render(args) {
          draw(args);
        },
        destroy() {
          unsubReplay();
          unsubPaper();
          unsubDisplay();
          modeListeners.delete(redraw);
          canvas = null;
          lastArgs = null;
        },
      };
    },
  });
}
