import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export const CANDLE_WICK_W_CSS = 1;
export const CANDLE_BODY_RATIO = 0.8;

const CANDLE_BODY_MIN_SPACING = 3;
const CANDLE_AGG_MAX_SPACING = 1;

export interface CrispCandleGeometry {
  wickX: number;
  wickW: number;
  bodyX: number;
  bodyW: number;
  center: number;
}

function snapY(yCss: number, dpr: number): number {
  return Math.round(yCss * dpr) / dpr;
}

function candleTier(spacing: number): 'aggregate' | 'wick' | 'full' {
  if (spacing < CANDLE_AGG_MAX_SPACING) return 'aggregate';
  if (spacing < CANDLE_BODY_MIN_SPACING) return 'wick';
  return 'full';
}

/**
 * Computes TradingView-style crisp candlestick geometry:
 * - Standard 1px CSS wick (snapped to device pixels)
 * - 0.80 body fill ratio (instead of Vela's 0.70)
 * - Symmetric parity alignment with wickDev to eliminate 1px drift / jitter
 */
export function computeCrispCandleGeometry(
  xCss: number,
  spacing: number,
  dpr: number,
  bodyScale = 1
): CrispCandleGeometry {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const wickDev = Math.max(1, Math.round(CANDLE_WICK_W_CSS * safeDpr));
  const wickLeftDev = Math.round(xCss * safeDpr - wickDev / 2);

  const pitchDev = spacing * safeDpr;
  const minGapDev = Math.max(1, Math.round(safeDpr));
  const maxBodyDev = Math.max(wickDev, Math.floor(pitchDev) - minGapDev);
  const rawBodyDev = spacing * CANDLE_BODY_RATIO * bodyScale * safeDpr;
  let bodyDev = Math.max(wickDev, Math.min(maxBodyDev, Math.round(rawBodyDev)));

  if ((bodyDev - wickDev) % 2 !== 0) {
    const canUp = bodyDev + 1 <= maxBodyDev;
    const canDown = bodyDev - 1 > wickDev;
    if (canUp && canDown) {
      const distUp = Math.abs(bodyDev + 1 - rawBodyDev);
      const distDown = Math.abs(bodyDev - 1 - rawBodyDev);
      bodyDev = distUp <= distDown ? bodyDev + 1 : bodyDev - 1;
    } else if (canUp) {
      bodyDev += 1;
    } else if (canDown) {
      bodyDev -= 1;
    }
  }

  const sideDev = Math.floor((bodyDev - wickDev) / 2);
  return {
    wickX: wickLeftDev / safeDpr,
    wickW: wickDev / safeDpr,
    bodyX: (wickLeftDev - sideDev) / safeDpr,
    bodyW: bodyDev / safeDpr,
    center: (wickLeftDev + wickDev / 2) / safeDpr,
  };
}

type RgbaTuple = [number, number, number, number];
const FALLBACK_RGBA: RgbaTuple = [0, 0, 0, 1];
const COLOR_CACHE_CAP = 4096;
const colorCache = new Map<string, RgbaTuple>();
let probeCtx: CanvasRenderingContext2D | null = null;

function getProbeCtx(): CanvasRenderingContext2D | null {
  if (probeCtx) return probeCtx;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  probeCtx = canvas.getContext('2d', { willReadFrequently: true });
  return probeCtx;
}

function parseRgba01(css: string): RgbaTuple {
  if (!css) return FALLBACK_RGBA;
  const hit = colorCache.get(css);
  if (hit) return hit;

  const s = css.trim();
  let parsed: RgbaTuple | null = null;

  let m = /^#([0-9a-f]{3}|[0-9a-f]{4})$/i.exec(s);
  if (m) {
    const h = m[1];
    parsed = [
      parseInt(h[0] + h[0], 16) / 255,
      parseInt(h[1] + h[1], 16) / 255,
      parseInt(h[2] + h[2], 16) / 255,
      h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1,
    ];
  }

  if (!parsed) {
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
    if (m) {
      const h = m[1];
      parsed = [
        parseInt(h.slice(0, 2), 16) / 255,
        parseInt(h.slice(2, 4), 16) / 255,
        parseInt(h.slice(4, 6), 16) / 255,
        m[2] ? parseInt(m[2], 16) / 255 : 1,
      ];
    }
  }

  if (!parsed) {
    m = /^rgba?\(([^)]+)\)$/i.exec(s);
    if (m) {
      const parts = m[1].split(/[\s,/]+/).filter(Boolean).map((p) => parseFloat(p));
      if (parts.length >= 3 && parts.slice(0, 3).every((v) => Number.isFinite(v))) {
        const a = parts.length >= 4 && Number.isFinite(parts[3]) ? parts[3] : 1;
        parsed = [
          Math.max(0, Math.min(255, parts[0])) / 255,
          Math.max(0, Math.min(255, parts[1])) / 255,
          Math.max(0, Math.min(255, parts[2])) / 255,
          Math.max(0, Math.min(1, a)),
        ];
      }
    }
  }

  if (!parsed) {
    const ctx = getProbeCtx();
    if (ctx) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000000';
      ctx.fillStyle = s;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      parsed = [data[0] / 255, data[1] / 255, data[2] / 255, data[3] / 255];
    } else {
      parsed = FALLBACK_RGBA;
    }
  }

  if (colorCache.size >= COLOR_CACHE_CAP) {
    colorCache.clear();
  }
  colorCache.set(css, parsed);
  return parsed;
}

interface CandleStyleShape {
  bodyVisible?: boolean;
  borderVisible?: boolean;
  borderUpColor?: string;
  borderDownColor?: string;
  wickVisible?: boolean;
  wickUpColor?: string;
  wickDownColor?: string;
  upColor?: string;
  downColor?: string;
}

function effectiveCandlePaint(
  base: CandleStyleShape,
  override: CandleStyleShape | null | undefined,
  themeUp: string,
  themeDown: string
): { up: string; down: string; candle: CandleStyleShape } {
  if (!override) return { up: themeUp, down: themeDown, candle: base };
  return {
    up: override.upColor ?? themeUp,
    down: override.downColor ?? themeDown,
    candle: {
      bodyVisible: override.bodyVisible ?? base.bodyVisible,
      borderVisible: override.borderVisible ?? base.borderVisible,
      borderUpColor: override.borderUpColor ?? base.borderUpColor,
      borderDownColor: override.borderDownColor ?? base.borderDownColor,
      wickVisible: override.wickVisible ?? base.wickVisible,
      wickUpColor: override.wickUpColor ?? base.wickUpColor,
      wickDownColor: override.wickDownColor ?? base.wickDownColor,
    },
  };
}

function candleStickExtent(cs: CandleStyleShape): 'range' | 'body' | 'none' {
  if (cs.wickVisible) return 'range';
  return cs.bodyVisible || cs.borderVisible ? 'body' : 'none';
}

function candleStickColor(
  cs: CandleStyleShape,
  extent: 'range' | 'body',
  isUp: boolean,
  bodyColor: string
): string {
  if (extent === 'range') return (isUp ? cs.wickUpColor : cs.wickDownColor) ?? bodyColor;
  if (cs.bodyVisible) return bodyColor;
  return (isUp ? cs.borderUpColor : cs.borderDownColor) ?? bodyColor;
}

interface BatchBuilderLike {
  alpha: number;
  rect: (x: number, y: number, w: number, h: number, color: RgbaTuple) => void;
  rectStroke: (x: number, y: number, w: number, h: number, lw: number, color: RgbaTuple) => void;
}

interface BackendRuntime {
  candleBodyAlpha?: number;
  candleStructureAlpha?: number;
  candleBodyScale?: number;
  emitCandles?: (
    b: BatchBuilderLike,
    scene: Record<string, any>,
    bars: Array<Record<string, any>>,
    i0: number,
    i1: number,
    coords: Record<string, any>,
    pane: Record<string, any>,
    theme: Record<string, any>,
    barColors: Map<number, string>
  ) => void;
  emitCandlesAggregated?: (...args: any[]) => void;
  __gzOrigEmitCandles?: BackendRuntime['emitCandles'];
  drawCandles?: (
    ctx: CanvasRenderingContext2D,
    scene: Record<string, any>,
    bars: Array<Record<string, any>>,
    i0: number,
    i1: number,
    coords: Record<string, any>,
    pane: Record<string, any>,
    theme: Record<string, any>,
    barColors: Map<number, string>
  ) => void;
  drawCandlesAggregated?: (...args: any[]) => void;
  __gzOrigDrawCandles?: BackendRuntime['drawCandles'];
}

interface RendererPortRuntime {
  backend?: BackendRuntime;
  scheduler?: { invalidate?: (level: number) => void };
  createGeometryBackend?: () => unknown;
  __gzOrigCreateGeometryBackend?: () => unknown;
  swapToCanvas2dFallback?: () => unknown;
  __gzOrigSwapToCanvas2dFallback?: () => unknown;
}

function patchBackend(backend: BackendRuntime | undefined, patchedBackends: Set<BackendRuntime>): void {
  if (!backend) return;

  if (typeof backend.emitCandles === 'function' && !backend.__gzOrigEmitCandles) {
    backend.__gzOrigEmitCandles = backend.emitCandles;
    patchedBackends.add(backend);
    backend.emitCandles = function patchedEmitCandles(
      b,
      scene,
      bars,
      i0,
      i1,
      coords,
      pane,
      theme,
      barColors
    ) {
      const spacing = coords.bodySpacing();
      const tier = candleTier(spacing);
      const paint = effectiveCandlePaint(
        scene.style.candle,
        scene.candleOverride,
        theme.upColor,
        theme.downColor
      );
      const up = paint.up;
      const down = paint.down;
      const cs = paint.candle;
      const stick = candleStickExtent(cs);
      if (stick === 'none') return;

      const bodyAlpha = this.candleBodyAlpha ?? 1;
      const structAlpha = this.candleStructureAlpha ?? 1;
      const bodyScale = this.candleBodyScale ?? 1;
      const bodyStickAlpha = cs.bodyVisible ? bodyAlpha : structAlpha;

      if (tier === 'aggregate') {
        if (stick === 'body') b.alpha = bodyStickAlpha;
        this.emitCandlesAggregated?.(
          b,
          bars,
          i0,
          i1,
          coords,
          pane,
          (bar: Record<string, any>) => {
            const isUp = bar.close >= bar.open;
            return candleStickColor(
              cs,
              stick,
              isUp,
              barColors.get(bar.time) ?? (isUp ? up : down)
            );
          },
          stick
        );
        return;
      }

      const drawBody = tier === 'full';
      const bodyStick = !drawBody && stick === 'body';
      const fading = structAlpha > bodyAlpha + 1e-3;
      const upC = parseRgba01(up);
      const downC = parseRgba01(down);
      const wickUpC = cs.wickUpColor ? parseRgba01(cs.wickUpColor) : null;
      const wickDownC = cs.wickDownColor ? parseRgba01(cs.wickDownColor) : null;
      const borderUpC = cs.borderUpColor ? parseRgba01(cs.borderUpColor) : null;
      const borderDownC = cs.borderDownColor ? parseRgba01(cs.borderDownColor) : null;
      const dpr = coords.dpr;

      for (let i = i0; i <= i1; i += 1) {
        const bar = bars[i];
        if (!bar || bar.high <= bar.low) continue;
        const g = computeCrispCandleGeometry(coords.logicalToX(i), spacing, dpr, bodyScale);
        const isUp = bar.close >= bar.open;
        const dirC = isUp ? upC : downC;
        const bc = barColors.get(bar.time);
        const c = bc ? parseRgba01(bc) : dirC;
        let bodyTop = 0;
        let bodyH = 0;
        if (drawBody || bodyStick) {
          const oY = coords.priceToY(bar.open, pane.scale, pane.bounds);
          const cY = coords.priceToY(bar.close, pane.scale, pane.bounds);
          bodyTop = snapY(Math.min(oY, cY), dpr);
          bodyH = Math.max(1 / dpr, snapY(Math.max(oY, cY), dpr) - bodyTop);
        }
        if (bodyStick) {
          b.alpha = bodyStickAlpha;
          const stickC = cs.bodyVisible ? c : (isUp ? borderUpC : borderDownC) ?? c;
          b.rect(g.wickX, bodyTop, g.wickW, bodyH, stickC);
        } else if (cs.wickVisible) {
          const hY = snapY(coords.priceToY(bar.high, pane.scale, pane.bounds), dpr);
          const lY = snapY(coords.priceToY(bar.low, pane.scale, pane.bounds), dpr);
          const wickTop = Math.min(hY, lY);
          const wickBottom = Math.max(hY, lY);
          b.alpha = structAlpha;
          const wCol = (isUp ? wickUpC : wickDownC) ?? (drawBody ? dirC : c);
          if (drawBody) {
            b.rect(g.wickX, wickTop, g.wickW, Math.max(0, bodyTop - wickTop), wCol);
            b.rect(
              g.wickX,
              bodyTop + bodyH,
              g.wickW,
              Math.max(0, wickBottom - (bodyTop + bodyH)),
              wCol
            );
          } else {
            b.rect(g.wickX, wickTop, g.wickW, wickBottom - wickTop, wCol);
          }
        }
        if (drawBody) {
          if (cs.bodyVisible) {
            b.alpha = bodyAlpha;
            b.rect(g.bodyX, bodyTop, g.bodyW, bodyH, c);
          }
          if (cs.borderVisible || (fading && cs.bodyVisible)) {
            b.alpha = structAlpha;
            const bord = cs.borderVisible ? (isUp ? borderUpC : borderDownC) ?? c : c;
            const bw = Math.max(0, g.bodyW - 1);
            const bh = Math.max(0, bodyH - 1);
            b.rectStroke(g.bodyX + 0.5, bodyTop + 0.5, bw, bh, 1, bord);
          }
        }
      }
    };
  }

  if (typeof backend.drawCandles === 'function' && !backend.__gzOrigDrawCandles) {
    backend.__gzOrigDrawCandles = backend.drawCandles;
    patchedBackends.add(backend);
    backend.drawCandles = function patchedDrawCandles(
      ctx,
      scene,
      bars,
      i0,
      i1,
      coords,
      pane,
      theme,
      barColors
    ) {
      const spacing = coords.bodySpacing();
      const tier = candleTier(spacing);
      const paint = effectiveCandlePaint(
        scene.style.candle,
        scene.candleOverride,
        theme.upColor,
        theme.downColor
      );
      const cs = paint.candle;
      const stick = candleStickExtent(cs);
      if (stick === 'none') return;

      const bodyAlpha = this.candleBodyAlpha ?? 1;
      const structAlpha = this.candleStructureAlpha ?? 1;
      const bodyScale = this.candleBodyScale ?? 1;
      const bodyStickAlpha = cs.bodyVisible ? bodyAlpha : structAlpha;

      if (tier === 'aggregate') {
        if (stick === 'body') ctx.globalAlpha = bodyStickAlpha;
        this.drawCandlesAggregated?.(
          ctx,
          bars,
          i0,
          i1,
          coords,
          pane,
          (bar: Record<string, any>) => {
            const up = bar.close >= bar.open;
            return candleStickColor(
              cs,
              stick,
              up,
              barColors.get(bar.time) ?? (up ? paint.up : paint.down)
            );
          },
          stick
        );
        return;
      }

      const drawBody = tier === 'full';
      const bodyStick = !drawBody && stick === 'body';
      const fading = structAlpha > bodyAlpha + 1e-3;
      const dpr = coords.dpr;

      for (let i = i0; i <= i1; i += 1) {
        const bar = bars[i];
        if (!bar || bar.high <= bar.low) continue;
        const g = computeCrispCandleGeometry(coords.logicalToX(i), spacing, dpr, bodyScale);
        const x = g.center;
        const up = bar.close >= bar.open;
        const dir = up ? paint.up : paint.down;
        const bc = barColors.get(bar.time);
        const color = bc ?? dir;
        let top = 0;
        let bodyH = 0;
        if (drawBody || bodyStick) {
          const oY = coords.priceToY(bar.open, pane.scale, pane.bounds);
          const cY = coords.priceToY(bar.close, pane.scale, pane.bounds);
          top = snapY(Math.min(oY, cY), dpr);
          bodyH = Math.max(1 / dpr, snapY(Math.max(oY, cY), dpr) - top);
        }
        if (bodyStick) {
          ctx.globalAlpha = bodyStickAlpha;
          ctx.strokeStyle = candleStickColor(cs, 'body', up, color);
          ctx.lineWidth = g.wickW;
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, top + bodyH);
          ctx.stroke();
        } else if (cs.wickVisible) {
          const wick = (up ? cs.wickUpColor : cs.wickDownColor) ?? (drawBody ? dir : color);
          const hY = snapY(coords.priceToY(bar.high, pane.scale, pane.bounds), dpr);
          const lY = snapY(coords.priceToY(bar.low, pane.scale, pane.bounds), dpr);
          const wickTop = Math.min(hY, lY);
          const wickBottom = Math.max(hY, lY);
          ctx.globalAlpha = structAlpha;
          ctx.strokeStyle = wick;
          ctx.lineWidth = g.wickW;
          ctx.beginPath();
          if (drawBody) {
            if (wickTop < top) {
              ctx.moveTo(x, wickTop);
              ctx.lineTo(x, top);
            }
            if (wickBottom > top + bodyH) {
              ctx.moveTo(x, top + bodyH);
              ctx.lineTo(x, wickBottom);
            }
          } else {
            ctx.moveTo(x, wickTop);
            ctx.lineTo(x, wickBottom);
          }
          ctx.stroke();
        }
        if (drawBody) {
          if (cs.bodyVisible) {
            ctx.globalAlpha = bodyAlpha;
            ctx.fillStyle = color;
            ctx.fillRect(g.bodyX, top, g.bodyW, bodyH);
          }
          if (cs.borderVisible || (fading && cs.bodyVisible)) {
            ctx.globalAlpha = structAlpha;
            ctx.strokeStyle = cs.borderVisible
              ? (up ? cs.borderUpColor : cs.borderDownColor) ?? color
              : color;
            ctx.lineWidth = 1;
            const bw = Math.max(0, g.bodyW - 1);
            const bh = Math.max(0, bodyH - 1);
            ctx.strokeRect(g.bodyX + 0.5, top + 0.5, bw, bh);
          }
        }
      }
    };
  }
}

/**
 * Patches Vela's WebGL2 (`emitCandles`) and Canvas2D (`drawCandles`) backends on every cell
 * in the workspace to render TradingView-style 1px wicks and 0.80 body width ratio with
 * centered pixel-snapped symmetry.
 */
export function installCrispCandleGeometry(ws: VelaWorkspace): () => void {
  const patchedBackends = new Set<BackendRuntime>();
  const patchedPorts = new Set<RendererPortRuntime>();
  const cellMap = new Map<string, { port: RendererPortRuntime; backend?: BackendRuntime }>();

  const restoreBackend = (backend: BackendRuntime | undefined) => {
    if (!backend) return;
    if (backend.__gzOrigEmitCandles) {
      backend.emitCandles = backend.__gzOrigEmitCandles;
      delete backend.__gzOrigEmitCandles;
    }
    if (backend.__gzOrigDrawCandles) {
      backend.drawCandles = backend.__gzOrigDrawCandles;
      delete backend.__gzOrigDrawCandles;
    }
    patchedBackends.delete(backend);
  };

  const restorePort = (port: RendererPortRuntime | undefined) => {
    if (!port) return;
    if (port.__gzOrigCreateGeometryBackend) {
      port.createGeometryBackend = port.__gzOrigCreateGeometryBackend;
      delete port.__gzOrigCreateGeometryBackend;
    }
    if (port.__gzOrigSwapToCanvas2dFallback) {
      port.swapToCanvas2dFallback = port.__gzOrigSwapToCanvas2dFallback;
      delete port.__gzOrigSwapToCanvas2dFallback;
    }
    patchedPorts.delete(port);
  };

  const patchCell = (cell: { id?: string; chart?: unknown }) => {
    const port = (cell.chart as unknown as { rendererPort?: RendererPortRuntime } | undefined)
      ?.rendererPort;
    if (!port) return;
    const cellId = cell.id;
    if (cellId) {
      const prev = cellMap.get(cellId);
      if (prev && prev.port !== port) {
        restoreBackend(prev.backend);
        restorePort(prev.port);
      }
      cellMap.set(cellId, { port, backend: port.backend });
    }
    patchedPorts.add(port);
    patchBackend(port.backend, patchedBackends);

    if (typeof port.createGeometryBackend === 'function' && !port.__gzOrigCreateGeometryBackend) {
      const origCreate = port.createGeometryBackend;
      port.__gzOrigCreateGeometryBackend = origCreate;
      port.createGeometryBackend = function patchedCreateGeometryBackend() {
        const prevBackend = this.backend;
        const res = origCreate.call(this);
        if (prevBackend && prevBackend !== this.backend) {
          restoreBackend(prevBackend);
        }
        patchBackend(this.backend, patchedBackends);
        if (cellId) {
          cellMap.set(cellId, { port: this, backend: this.backend });
        }
        return res;
      };
    }

    if (
      typeof port.swapToCanvas2dFallback === 'function' &&
      !port.__gzOrigSwapToCanvas2dFallback
    ) {
      const origSwap = port.swapToCanvas2dFallback;
      port.__gzOrigSwapToCanvas2dFallback = origSwap;
      port.swapToCanvas2dFallback = function patchedSwapToCanvas2dFallback() {
        const prevBackend = this.backend;
        const res = origSwap.call(this);
        if (prevBackend && prevBackend !== this.backend) {
          restoreBackend(prevBackend);
        }
        patchBackend(this.backend, patchedBackends);
        if (cellId) {
          cellMap.set(cellId, { port: this, backend: this.backend });
        }
        return res;
      };
    }

    port.scheduler?.invalidate?.(2);
  };

  const patchAll = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      patchCell(cell);
    }
  };

  patchAll();

  const wsTyped = ws as unknown as {
    on?: (evt: string, cb: (payload?: { id?: string; cell?: { id?: string } }) => void) => () => void;
  };
  const unsubCreated = wsTyped.on?.('cell:created', patchAll);
  const unsubDestroyed = wsTyped.on?.('cell:destroyed', (payload) => {
    const id = payload?.id || payload?.cell?.id;
    if (!id) return;
    const entry = cellMap.get(id);
    if (!entry) return;
    restoreBackend(entry.backend);
    restoreBackend(entry.port.backend);
    restorePort(entry.port);
    cellMap.delete(id);
  });

  return () => {
    unsubCreated?.();
    unsubDestroyed?.();
    for (const backend of [...patchedBackends]) {
      restoreBackend(backend);
    }
    for (const port of [...patchedPorts]) {
      restorePort(port);
      port.scheduler?.invalidate?.(2);
    }
    cellMap.clear();
  };
}
