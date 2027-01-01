import {
  registerChartType,
  registerDrawingAction,
  registerIcon,
  registerRendererLayer,
  registerWidgetAction,
  type WidgetContext,
} from '@luxalgo/vela/plugin';
import { formatAlertPrice } from './alertStore';
import {
  getDrawingClipboard,
  isShiftHeld,
  type SerializedDrawingDoc,
} from './drawingClipboard';
import { registerJumpHighlightLayer } from './jumpHighlightOverlay';
import { paperDisplaySettings } from './paperDisplaySettings';
import { registerReplayOverlayLayer } from './replayOverlay';
import { toFullSymbol, marketPriceBus } from './marketProvider';
import { t, tf } from '../i18n';

let registered = false;
let orderflowReplayActive = false;
let dynamicAlertLabel = '添加价格警报...';
let lastMenuTarget: { symbol: string; price: number } | null = null;
let dynamicCopyPriceLabel = '复制价格';
let lastCopyPriceText: string | null = null;
let dynamicPaperBuyLabel = '模拟买入';
let dynamicPaperSellLabel = '模拟卖出';
let lastPaperMenuTarget: { symbol: string; price: number } | null = null;
let dynamicCopyLabel = '复制绘图 (Ctrl+C)';
let dynamicPasteLabel = '粘贴绘图 (Ctrl+V)';
let lastPasteAnchor: { time: number | null; price: number | null; paneId: string | null } | null = null;

export function setOrderflowReplayActive(active: boolean): void {
  orderflowReplayActive = active;
}

function snapContextPrice(price: number): number {
  const abs = Math.abs(price);
  if (abs > 0 && abs < 2) return Number(price.toFixed(5));
  if (abs >= 2 && abs < 50) return Number(price.toFixed(4));
  return Number(price.toFixed(2));
}

function resolveAlertContextTarget(ctx: WidgetContext): { symbol: string; display: string; price: number } | null {
  if (ctx.pointer?.paneKind === 'study') return null;
  const fullSym = toFullSymbol(ctx.symbol || '');
  const display = fullSym.includes(':') ? fullSym.split(':', 2)[1] : fullSym;
  if (!display) return null;

  const rawPrice =
    ctx.pointer?.price != null && Number.isFinite(ctx.pointer.price)
      ? ctx.pointer.price
      : marketPriceBus.getLatestPrice(fullSym);
  if (rawPrice == null || !Number.isFinite(rawPrice) || rawPrice <= 0) {
    return null;
  }
  return {
    symbol: fullSym,
    display,
    price: snapContextPrice(rawPrice),
  };
}

function formatCopyPrice(price: number): string {
  if (!Number.isFinite(price)) return '0';
  const abs = Math.abs(price);
  if (abs >= 50) return price.toFixed(2);
  if (abs >= 2) return price.toFixed(4);
  if (abs >= 0.01) return price.toFixed(5);
  if (abs > 0) return price.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  return '0';
}

function resolveCopyPriceText(ctx: WidgetContext): string | null {
  if (ctx.pointer?.paneKind === 'study') return null;
  const fullSym = toFullSymbol(ctx.symbol || '');
  const rawPrice =
    ctx.pointer?.price != null && Number.isFinite(ctx.pointer.price)
      ? ctx.pointer.price
      : marketPriceBus.getLatestPrice(fullSym);
  if (rawPrice == null || !Number.isFinite(rawPrice) || rawPrice <= 0) {
    return null;
  }
  return formatCopyPrice(rawPrice);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy textarea fallback
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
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

function buildFootprintRows(
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  time: number,
  rowCount: number
) {
  const span = Math.max(high - low, 1e-8);
  const step = span / rowCount;
  const isUp = close >= open;
  const rows: { price: number; bid: number; ask: number }[] = [];
  let maxVol = 0;
  let pocIdx = 0;

  const hash = (idx: number) => {
    const x = Math.sin(time * 0.00013 + idx * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < rowCount; i++) {
    const price = low + step * (i + 0.5);
    const norm = (i + 0.5) / rowCount;
    const center = isUp ? 0.62 : 0.38;
    const bell = Math.exp(-Math.pow((norm - center) * 2.3, 2));
    const totalRowVol = Math.max(
      0.01,
      (volume / rowCount) * (0.4 + 1.3 * bell) * (0.65 + 0.7 * hash(i))
    );
    const askRatio = isUp ? 0.45 + 0.4 * hash(i + 31) : 0.15 + 0.4 * hash(i + 31);
    const ask = totalRowVol * askRatio;
    const bid = totalRowVol - ask;
    if (totalRowVol > maxVol) {
      maxVol = totalRowVol;
      pocIdx = i;
    }
    rows.push({ price, bid, ask });
  }

  return { rows, maxVol, pocIdx };
}

export function registerOrderflowPlugins() {
  if (registered) return;
  registered = true;

  // 1. Footprint Chart Type
  registerChartType({
    id: 'footprint',
    get label() {
      return t('足迹图 (Footprint)', 'Footprint');
    },
    basePainting: 'none',
    supports: (facts) => facts.ohlc !== false,
    settings: {
      title: 'Footprint',
      placement: 'after-symbol',
      rows: [
        {
          kind: 'number',
          key: 'rowsPerBar',
          label: 'Rows / Bar',
          defval: 14,
          min: 6,
          max: 32,
          step: 1,
        },
        {
          kind: 'toggle',
          key: 'showPoc',
          label: 'Show POC Dot',
          defval: true,
        },
        {
          kind: 'toggle',
          key: 'showDeltaBg',
          label: 'Show Imbalance Tint',
          defval: true,
        },
      ],
    },
  });

  registerRendererLayer({
    id: 'footprint',
    placement: 'above-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      return {
        mount(el) {
          canvas = el;
        },
        render({ bars, coords, scale, bounds, priceStyle, settings }) {
          if (!canvas) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const dpr = coords.dpr || window.devicePixelRatio || 1;
          const plotWidth = canvas.width / dpr;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (priceStyle !== 'footprint' || bars.length === 0) {
            ctx.restore();
            return;
          }

          ctx.scale(dpr, dpr);
          ctx.beginPath();
          ctx.rect(0, bounds.top, plotWidth, bounds.height);
          ctx.clip();

          const isDark = document.documentElement.getAttribute('data-of-theme') !== 'light';
          const upColor = isDark ? '#089981' : '#067765';
          const downColor = isDark ? '#f23645' : '#c22b37';
          const cellBg = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.05)';
          const rowsPerBar = Number(settings?.rowsPerBar ?? 14);
          const showPoc = settings?.showPoc !== false;
          const showDeltaBg = settings?.showDeltaBg !== false;

          const firstX = coords.logicalToX(0);
          const secondX = bars.length > 1 ? coords.logicalToX(1) : firstX + 24;
          const barPitch = Math.max(4, Math.abs(secondX - firstX));
          const boxWidth = Math.max(6, Math.min(86, barPitch * 0.84));

          for (let i = 0; i < bars.length; i++) {
            const bar = bars[i];
            const cx = coords.logicalToX(i);
            if (cx + boxWidth < 0 || cx - boxWidth > plotWidth) continue;

            const yHigh = coords.priceToY(bar.high, scale, bounds);
            const yLow = coords.priceToY(bar.low, scale, bounds);
            const yOpen = coords.priceToY(bar.open, scale, bounds);
            const yClose = coords.priceToY(bar.close, scale, bounds);
            const isUp = bar.close >= bar.open;
            const stemColor = isUp ? upColor : downColor;

            const leftX = cx - boxWidth * 0.45;

            if (showDeltaBg) {
              ctx.fillStyle = cellBg;
              ctx.fillRect(leftX + 3, yHigh, boxWidth - 3, Math.max(2, yLow - yHigh));
            }

            const { rows, maxVol, pocIdx } = buildFootprintRows(
              bar.open,
              bar.high,
              bar.low,
              bar.close,
              bar.volume || 100,
              bar.time,
              rowsPerBar
            );

            const totalPx = Math.max(4, yLow - yHigh);
            const rowH = Math.max(1.5, totalPx / rows.length);

            for (let r = 0; r < rows.length; r++) {
              const row = rows[r];
              const rowY = coords.priceToY(row.price, scale, bounds) - rowH * 0.5;
              const tot = row.bid + row.ask;
              const ratio = maxVol > 0 ? tot / maxVol : 0;
              const fillW = Math.max(2, (boxWidth - 6) * ratio);
              const isBuyDom = row.ask >= row.bid;

              ctx.fillStyle = isBuyDom
                ? isDark
                  ? 'rgba(8, 153, 129, 0.72)'
                  : 'rgba(6, 119, 101, 0.7)'
                : isDark
                  ? 'rgba(242, 54, 69, 0.72)'
                  : 'rgba(194, 43, 55, 0.68)';

              ctx.fillRect(leftX + 4, rowY, fillW, Math.max(1, rowH - 1));

              if (showPoc && r === pocIdx && boxWidth >= 14) {
                const pocX = leftX + boxWidth * 0.52;
                const pocY = rowY + rowH * 0.5;
                ctx.beginPath();
                ctx.arc(pocX, pocY, Math.min(3.5, Math.max(2, rowH * 0.38)), 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.lineWidth = 1.4;
                ctx.strokeStyle = '#2962ff';
                ctx.stroke();
              }
            }

            ctx.strokeStyle = stemColor;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(leftX, yHigh);
            ctx.lineTo(leftX, yLow);
            ctx.stroke();

            ctx.fillStyle = stemColor;
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(2, Math.abs(yClose - yOpen));
            ctx.fillRect(leftX - 1.5, bodyTop, 3, bodyH);
          }

          ctx.restore();
        },
        destroy() {
          canvas = null;
        },
      };
    },
  });

  // 2. Volume Profile Chart Type
  registerChartType({
    id: 'volume-profile',
    label: '成交量分布 (Volume Profile)',
    basePainting: 'candles',
    supports: (facts) => facts.ohlc !== false,
  });

  registerRendererLayer({
    id: 'volume-profile',
    placement: 'below-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      return {
        mount(el) {
          canvas = el;
        },
        render({ bars, coords, scale, bounds, priceStyle }) {
          if (!canvas) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const dpr = coords.dpr || window.devicePixelRatio || 1;
          const plotWidth = canvas.width / dpr;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (priceStyle !== 'volume-profile' || bars.length === 0) {
            ctx.restore();
            return;
          }

          ctx.scale(dpr, dpr);
          ctx.beginPath();
          ctx.rect(0, bounds.top, plotWidth, bounds.height);
          ctx.clip();

          let minP = Infinity;
          let maxP = -Infinity;
          const visBars = [];
          for (let i = 0; i < bars.length; i++) {
            const x = coords.logicalToX(i);
            if (x >= 0 && x <= plotWidth) {
              visBars.push(bars[i]);
              if (bars[i].low < minP) minP = bars[i].low;
              if (bars[i].high > maxP) maxP = bars[i].high;
            }
          }

          if (visBars.length === 0 || !Number.isFinite(minP) || maxP <= minP) {
            ctx.restore();
            return;
          }

          const bins = 40;
          const binStep = (maxP - minP) / bins;
          const buyBins = new Float64Array(bins);
          const sellBins = new Float64Array(bins);

          for (const b of visBars) {
            const loIdx = Math.max(0, Math.floor((b.low - minP) / binStep));
            const hiIdx = Math.min(bins - 1, Math.floor((b.high - minP) / binStep));
            const count = Math.max(1, hiIdx - loIdx + 1);
            const perBin = (b.volume || 100) / count;
            const isUp = b.close >= b.open;
            for (let k = loIdx; k <= hiIdx; k++) {
              if (isUp) buyBins[k] += perBin;
              else sellBins[k] += perBin;
            }
          }

          let maxBin = 0;
          let pocBin = 0;
          for (let k = 0; k < bins; k++) {
            const t = buyBins[k] + sellBins[k];
            if (t > maxBin) {
              maxBin = t;
              pocBin = k;
            }
          }

          const maxBarW = Math.min(220, plotWidth * 0.25);
          const rightEdge = plotWidth;
          const isDark = document.documentElement.getAttribute('data-of-theme') !== 'light';

          for (let k = 0; k < bins; k++) {
            const pLo = minP + k * binStep;
            const pHi = pLo + binStep;
            const y1 = coords.priceToY(pHi, scale, bounds);
            const y2 = coords.priceToY(pLo, scale, bounds);
            const h = Math.max(1.5, y2 - y1 - 1);

            const total = buyBins[k] + sellBins[k];
            const wTotal = maxBin > 0 ? (total / maxBin) * maxBarW : 0;
            const wBuy = total > 0 ? (buyBins[k] / total) * wTotal : 0;
            const wSell = wTotal - wBuy;

            ctx.fillStyle = isDark ? 'rgba(8, 153, 129, 0.35)' : 'rgba(6, 119, 101, 0.3)';
            ctx.fillRect(rightEdge - wTotal, y1, wBuy, h);

            ctx.fillStyle = isDark ? 'rgba(242, 54, 69, 0.35)' : 'rgba(194, 43, 55, 0.3)';
            ctx.fillRect(rightEdge - wSell, y1, wSell, h);

            if (k === pocBin) {
              const pocY = (y1 + y2) * 0.5;
              ctx.strokeStyle = '#facc15';
              ctx.lineWidth = 1.2;
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.moveTo(0, pocY);
              ctx.lineTo(rightEdge, pocY);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }

          ctx.restore();
        },
        destroy() {
          canvas = null;
        },
      };
    },
  });

  // 3. Replay simulated trades overlay
  registerReplayOverlayLayer();
  registerJumpHighlightLayer();

  // 4. TradingView-style Settings gear in unified topbar
  registerWidgetAction({
    id: 'gz-chart-settings',
    target: 'topbar',
    align: 'right',
    icon: 'gear',
    iconOnly: true,
    order: -10,
    get label() {
      return t('图表设置', 'Chart Settings');
    },
    run: (ctx) => {
      ctx.chart?.renderer?.openSettings?.();
    },
  });

  // 5. Right-click chart context menu action: "以 {price} 在 {symbol} 上添加警报...   Alt + A"
  registerIcon(
    'alarm-plus',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 13a4.75 4.75 0 1 1 4.2-6.95"/><path d="M4.1 2.9 2.5 4.4"/><path d="M10.9 2.9 12.5 4.4"/><path d="M7.5 6v2.5l1.5.9"/><path d="M12.25 10v4"/><path d="M10.25 12h4"/></svg>'
  );

  registerWidgetAction({
    id: 'gz-add-alert-at-price',
    target: 'context:body',
    icon: 'alarm-plus',
    order: -100,
    get label() {
      return dynamicAlertLabel;
    },
    when: (ctx) => {
      const resolved = resolveAlertContextTarget(ctx);
      if (!resolved) return false;
      lastMenuTarget = { symbol: resolved.symbol, price: resolved.price };
      dynamicAlertLabel = tf(
        '以 {price} 在 {symbol} 上添加警报...',
        'Add alert on {symbol} at {price}...',
        { price: formatAlertPrice(resolved.price), symbol: resolved.display }
      );
      return true;
    },
    run: (ctx) => {
      const resolved = resolveAlertContextTarget(ctx) ?? lastMenuTarget;
      if (!resolved) return;
      window.dispatchEvent(
        new CustomEvent('gz:create-alert-at-price', {
          detail: { symbol: resolved.symbol, price: resolved.price },
        })
      );
    },
  });

  // 5b. Right-click copy price action (chart body + price axis)
  registerIcon(
    'gz-copy-doc',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.2"/><path d="M10.5 5.5V3.2A1.2 1.2 0 0 0 9.3 2H3.2A1.2 1.2 0 0 0 2 3.2v6.1a1.2 1.2 0 0 0 1.2 1.2h2.3"/></svg>'
  );

  const handleCopyPriceWhen = (ctx: WidgetContext): boolean => {
    const priceText = resolveCopyPriceText(ctx);
    if (!priceText) return false;
    lastCopyPriceText = priceText;
    dynamicCopyPriceLabel = tf('复制价格 {price}', 'Copy price {price}', { price: priceText });
    return true;
  };

  const handleCopyPriceRun = (ctx: WidgetContext): void => {
    const priceText = resolveCopyPriceText(ctx) ?? lastCopyPriceText;
    if (!priceText) return;
    void copyTextToClipboard(priceText).then((ok) => {
      ctx.toast(
        ok
          ? tf('已复制价格 {price}', 'Copied price {price}', { price: priceText })
          : t('复制价格失败', 'Failed to copy price'),
        ok ? 'success' : 'error'
      );
    });
  };

  registerWidgetAction({
    id: 'gz-copy-price-body',
    target: 'context:body',
    icon: 'gz-copy-doc',
    order: -99,
    get label() {
      return dynamicCopyPriceLabel;
    },
    when: handleCopyPriceWhen,
    run: handleCopyPriceRun,
  });

  registerWidgetAction({
    id: 'gz-copy-price-axis',
    target: 'context:price-axis',
    icon: 'gz-copy-doc',
    order: -50,
    get label() {
      return dynamicCopyPriceLabel;
    },
    when: handleCopyPriceWhen,
    run: handleCopyPriceRun,
  });

  // 6. Go-to historical date/time action (time axis + body context menu)
  registerIcon(
    'goto-time',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="11" rx="1.8"/><path d="M5 1.8v2.4M11 1.8v2.4M2 6.5h12"/><circle cx="8" cy="10.2" r="2.2"/><path d="M8 9.2v1l.8.5"/></svg>'
  );

  registerWidgetAction({
    id: 'gz-goto-time-axis',
    target: 'context:time-axis',
    icon: 'goto-time',
    order: -50,
    get label() {
      return t('跳转至指定时间... (Alt+G)', 'Go to Date/Time... (Alt+G)');
    },
    run: () => {
      window.dispatchEvent(new CustomEvent('gz:open-goto-time'));
    },
  });

  registerWidgetAction({
    id: 'gz-goto-time-body',
    target: 'context:body',
    icon: 'goto-time',
    order: -90,
    get label() {
      return t('跳转至历史时间... (Alt+G)', 'Go to Date/Time... (Alt+G)');
    },
    run: () => {
      window.dispatchEvent(new CustomEvent('gz:open-goto-time'));
    },
  });

  // 7. Drawing Copy / Paste (floating toolbar, context:body, and shared clipboard)
  registerIcon(
    'gz-paste-doc',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 3H3.8A1.3 1.3 0 0 0 2.5 4.3v8.4A1.3 1.3 0 0 0 3.8 14h8.4a1.3 1.3 0 0 0 1.3-1.3V4.3A1.3 1.3 0 0 0 12.2 3h-1.7"/><rect x="5.5" y="1.8" width="5" height="2.4" rx="0.8"/><path d="M8 6.5v4.6M5.9 9.1 8 11.2l2.1-2.1"/></svg>'
  );

  registerDrawingAction({
    id: 'gz-copy-drawing',
    icon: 'gz-copy-doc',
    order: -10,
    surfaces: ['toolbar', 'settings'],
    label: '复制绘图 (Ctrl+C)',
    run: (_ctx, drawing) => {
      window.dispatchEvent(
        new CustomEvent('gz:copy-drawing', { detail: { drawings: [drawing] } })
      );
    },
  });

  const resolveContextCopyDrawings = (ctx: WidgetContext): SerializedDrawingDoc[] => {
    const chart = ctx.chart;
    if (!chart?.drawings) return [];
    const rendererAny = chart.renderer as unknown as {
      renderer?: { userDrawings?: { hoveredId?: string | null } };
      userDrawings?: { hoveredId?: string | null };
    };
    const ctrlAny = (
      chart.drawings as unknown as {
        ctrl?: {
          selectedIds?: Set<string> | string[];
          port?: { hoveredId?: string | null } | null;
        };
      }
    ).ctrl;
    const rawSel = ctrlAny?.selectedIds;
    const selectedIds = rawSel ? (Array.isArray(rawSel) ? rawSel : Array.from(rawSel)) : [];
    const hoveredId =
      ctrlAny?.port?.hoveredId ??
      rendererAny?.renderer?.userDrawings?.hoveredId ??
      rendererAny?.userDrawings?.hoveredId ??
      null;
    const all = chart.drawings.all();

    if (hoveredId) {
      if (selectedIds.includes(hoveredId) && selectedIds.length > 1) {
        const set = new Set(selectedIds);
        return all.filter((d) => set.has(d.id));
      }
      const hovered = all.find((d) => d.id === hoveredId);
      if (hovered) return [hovered];
    }
    if (selectedIds.length > 0) {
      const set = new Set(selectedIds);
      return all.filter((d) => set.has(d.id));
    }
    return [];
  };

  const resolveHoveredDrawingDoc = (ctx: WidgetContext): SerializedDrawingDoc | null => {
    const chart = ctx.chart;
    if (!chart?.drawings?.supported) return null;
    const hoveredApi = (
      chart.drawings as unknown as {
        hovered?: () => { id?: string } | null;
      }
    ).hovered?.();
    if (hoveredApi?.id) {
      const match = chart.drawings.all().find((d) => d.id === hoveredApi.id);
      if (match) return match;
    }
    const rendererAny = chart.renderer as unknown as {
      renderer?: { userDrawings?: { hoveredId?: string | null } };
      userDrawings?: { hoveredId?: string | null };
    };
    const ctrlAny = (
      chart.drawings as unknown as { ctrl?: { port?: { hoveredId?: string | null } | null } }
    ).ctrl;
    const hoveredId =
      ctrlAny?.port?.hoveredId ??
      rendererAny?.renderer?.userDrawings?.hoveredId ??
      rendererAny?.userDrawings?.hoveredId ??
      null;
    if (!hoveredId) return null;
    return chart.drawings.all().find((d) => d.id === hoveredId) ?? null;
  };

  registerIcon(
    'paper-buy',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12.5V3.5"/><path d="M4.2 7.2 8 3.5l3.8 3.7"/></svg>'
  );
  registerIcon(
    'paper-sell',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.5v9"/><path d="M4.2 8.8 8 12.5l3.8-3.7"/></svg>'
  );

  registerWidgetAction({
    id: 'gz-paper-quick-buy',
    target: 'context:body',
    icon: 'paper-buy',
    order: -98,
    get label() {
      return dynamicPaperBuyLabel;
    },
    when: (ctx) => {
      if (orderflowReplayActive) return false;
      if (!paperDisplaySettings.getSnapshot().showContextQuickOrder) return false;
      if (resolveHoveredDrawingDoc(ctx) != null) return false;
      const resolved = resolveAlertContextTarget(ctx);
      if (!resolved) return false;
      lastPaperMenuTarget = { symbol: resolved.symbol, price: resolved.price };
      dynamicPaperBuyLabel = tf('模拟买入 @ {price}', 'Paper Buy @ {price}', {
        price: formatAlertPrice(resolved.price),
      });
      return true;
    },
    run: (ctx) => {
      const resolved = resolveAlertContextTarget(ctx) ?? lastPaperMenuTarget;
      if (!resolved) return;
      window.dispatchEvent(
        new CustomEvent('gz:paper-quick-order', {
          detail: { symbol: resolved.symbol, price: resolved.price, side: 'long' },
        })
      );
    },
  });

  registerWidgetAction({
    id: 'gz-paper-quick-sell',
    target: 'context:body',
    icon: 'paper-sell',
    order: -97,
    get label() {
      return dynamicPaperSellLabel;
    },
    when: (ctx) => {
      if (orderflowReplayActive) return false;
      if (!paperDisplaySettings.getSnapshot().showContextQuickOrder) return false;
      if (resolveHoveredDrawingDoc(ctx) != null) return false;
      const resolved = resolveAlertContextTarget(ctx);
      if (!resolved) return false;
      lastPaperMenuTarget = { symbol: resolved.symbol, price: resolved.price };
      dynamicPaperSellLabel = tf('模拟卖出 @ {price}', 'Paper Sell @ {price}', {
        price: formatAlertPrice(resolved.price),
      });
      return true;
    },
    run: (ctx) => {
      const resolved = resolveAlertContextTarget(ctx) ?? lastPaperMenuTarget;
      if (!resolved) return;
      window.dispatchEvent(
        new CustomEvent('gz:paper-quick-order', {
          detail: { symbol: resolved.symbol, price: resolved.price, side: 'short' },
        })
      );
    },
  });

  let lastHoveredContextDrawingId: string | null = null;
  let dynamicLockLabel = '锁定绘图';
  registerIcon(
    'gz-hide-doc',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l12 12"/><path d="M6.6 4.2A7.2 7.2 0 0 1 8 4c3.6 0 6.1 4 6.1 4a11.3 11.3 0 0 1-1.9 2.5"/><path d="M9.9 11.7A6.7 6.7 0 0 1 8 12c-3.6 0-6.1-4-6.1-4a11.4 11.4 0 0 1 2.4-2.8"/></svg>'
  );

  const resolveContextActionDrawing = (ctx: WidgetContext): SerializedDrawingDoc | null => {
    const hovered = resolveHoveredDrawingDoc(ctx);
    if (hovered) {
      lastHoveredContextDrawingId = hovered.id;
      return hovered;
    }
    if (!lastHoveredContextDrawingId || !ctx.chart?.drawings?.supported) return null;
    return ctx.chart.drawings.all().find((d) => d.id === lastHoveredContextDrawingId) ?? null;
  };

  registerWidgetAction({
    id: 'gz-ctx-drawing-settings',
    target: 'context:body',
    icon: 'gear',
    order: -120,
    get label() {
      return t('绘图设置…', 'Drawing Settings…');
    },
    when: (ctx) => {
      const hovered = resolveHoveredDrawingDoc(ctx);
      lastHoveredContextDrawingId = hovered ? hovered.id : null;
      return hovered != null;
    },
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      const drawings = ctx.chart?.drawings as unknown as {
        openSettings?: (id: string) => void;
      };
      if (!d || !ctx.chart?.drawings) return;
      drawings.openSettings?.(d.id);
      window.setTimeout(() => {
        const panel = (
          ctx.chart as unknown as {
            drawings?: {
              ctrl?: {
                port?: {
                  popup?: { openPanel?: () => void };
                };
              };
            };
          }
        )?.drawings?.ctrl?.port?.popup;
        panel?.openPanel?.();
      }, 0);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-clone',
    target: 'context:body',
    icon: 'clone',
    order: -115,
    get label() {
      return t('克隆绘图', 'Clone Drawing');
    },
    when: (ctx) => resolveHoveredDrawingDoc(ctx) != null,
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      if (d) ctx.chart?.drawings.clone(d.id);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-front',
    target: 'context:body',
    icon: 'bring-front',
    order: -110,
    get label() {
      return t('置于顶层', 'Bring to Front');
    },
    when: (ctx) => resolveHoveredDrawingDoc(ctx) != null,
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      const drawings = ctx.chart?.drawings as unknown as {
        bringToFront?: (id: string) => void;
      };
      if (d) drawings.bringToFront?.(d.id);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-back',
    target: 'context:body',
    icon: 'send-back',
    order: -105,
    get label() {
      return t('置于底层', 'Send to Back');
    },
    when: (ctx) => resolveHoveredDrawingDoc(ctx) != null,
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      const drawings = ctx.chart?.drawings as unknown as {
        sendToBack?: (id: string) => void;
      };
      if (d) drawings.sendToBack?.(d.id);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-hide',
    target: 'context:body',
    icon: 'gz-hide-doc',
    order: -100,
    get label() {
      return t('隐藏绘图', 'Hide Drawing');
    },
    when: (ctx) => resolveHoveredDrawingDoc(ctx) != null,
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      const drawings = ctx.chart?.drawings as unknown as {
        show?: (id: string, visible: boolean) => void;
      };
      if (d) drawings.show?.(d.id, false);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-lock',
    target: 'context:body',
    icon: 'lock',
    order: -95,
    get label() {
      return dynamicLockLabel;
    },
    when: (ctx) => {
      const d = resolveHoveredDrawingDoc(ctx);
      if (!d) return false;
      dynamicLockLabel = d.locked
        ? t('解锁绘图', 'Unlock Drawing')
        : t('锁定绘图', 'Lock Drawing');
      return true;
    },
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      const drawings = ctx.chart?.drawings as unknown as {
        lock?: (id: string, locked: boolean) => void;
      };
      if (d) drawings.lock?.(d.id, !d.locked);
    },
  });

  registerWidgetAction({
    id: 'gz-ctx-drawing-delete',
    target: 'context:body',
    icon: 'trash',
    order: -75,
    get label() {
      return t('删除绘图', 'Delete Drawing');
    },
    when: (ctx) => resolveHoveredDrawingDoc(ctx) != null,
    run: (ctx) => {
      const d = resolveContextActionDrawing(ctx);
      if (d) ctx.chart?.drawings.remove(d.id);
    },
  });

  registerWidgetAction({
    id: 'gz-copy-context-drawing',
    target: 'context:body',
    icon: 'gz-copy-doc',
    order: -85,
    get label() {
      return dynamicCopyLabel;
    },
    when: (ctx) => {
      const targets = resolveContextCopyDrawings(ctx);
      if (targets.length === 0) return false;
      dynamicCopyLabel =
        targets.length > 1
          ? tf('复制 {n} 个绘图 (Ctrl+C)', 'Copy {n} drawings (Ctrl+C)', { n: targets.length })
          : t('复制绘图 (Ctrl+C)', 'Copy Drawing (Ctrl+C)');
      return true;
    },
    run: (ctx) => {
      const targets = resolveContextCopyDrawings(ctx);
      if (targets.length === 0) return;
      window.dispatchEvent(
        new CustomEvent('gz:copy-drawing', { detail: { drawings: targets } })
      );
    },
  });

  registerWidgetAction({
    id: 'gz-paste-drawings',
    target: 'context:body',
    icon: 'gz-paste-doc',
    order: -80,
    get label() {
      return dynamicPasteLabel;
    },
    when: (ctx) => {
      const entry = getDrawingClipboard();
      if (!entry || entry.drawings.length === 0) return false;
      lastPasteAnchor = ctx.pointer
        ? {
            time: ctx.pointer.time ?? null,
            price: ctx.pointer.price ?? null,
            paneId: ctx.pointer.paneId ?? null,
          }
        : null;
      dynamicPasteLabel =
        entry.drawings.length > 1
          ? tf('粘贴 {n} 个绘图 (Ctrl+V)', 'Paste {n} drawings (Ctrl+V)', { n: entry.drawings.length })
          : t('粘贴绘图 (Ctrl+V)', 'Paste Drawing (Ctrl+V)');
      return true;
    },
    run: (ctx) => {
      const anchor =
        ctx.pointer && (ctx.pointer.time != null || ctx.pointer.price != null)
          ? {
              time: ctx.pointer.time ?? null,
              price: ctx.pointer.price ?? null,
              paneId: ctx.pointer.paneId ?? null,
            }
          : lastPasteAnchor;
      window.dispatchEvent(
        new CustomEvent('gz:paste-drawings', { detail: { anchor } })
      );
    },
  });

  // 7.5. Export Chart Data (CSV) topbar action (next to screenshot)
  registerIcon(
    'gz-export-csv',
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2H4.2A1.2 1.2 0 0 0 3 3.2v9.6A1.2 1.2 0 0 0 4.2 14h7.6a1.2 1.2 0 0 0 1.2-1.2V5.5Z"/><path d="M9.5 2v3.5H13"/><path d="M8 7.5v4"/><path d="M6.3 9.9 8 11.6l1.7-1.7"/></svg>'
  );

  registerWidgetAction({
    id: 'gz-export-csv',
    target: 'topbar',
    align: 'right',
    icon: 'gz-export-csv',
    iconOnly: true,
    order: -5,
    get label() {
      return t('导出图表数据 (CSV)', 'Export Chart Data (CSV)');
    },
    run: () => {
      window.dispatchEvent(new CustomEvent('gz:open-export-csv'));
    },
  });

  // 8. Override built-in topbar screenshot slot -> copy PNG to clipboard (Shift+click downloads PNG)
  registerWidgetAction({
    id: 'screenshot',
    target: 'topbar',
    align: 'right',
    icon: 'camera',
    iconOnly: true,
    get label() {
      return t('复制截图到剪贴板 (Shift+点击下载)', 'Copy Screenshot (Shift+Click to download)');
    },
    run: () => {
      window.dispatchEvent(
        new CustomEvent('gz:copy-screenshot', {
          detail: { forceDownload: isShiftHeld() },
        })
      );
    },
  });
}
