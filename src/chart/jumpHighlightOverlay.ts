import { registerRendererLayer, type OHLCV, type RendererLayerArgs } from '@luxalgo/vela/plugin';

export interface JumpHighlightTarget {
  cellId: string;
  symbol: string;
  barTime: number;
  targetTime: number;
  label: string;
}

let layerRegistered = false;
const highlightsByCell = new Map<string, JumpHighlightTarget>();
const redrawListeners = new Set<() => void>();

export function setJumpHighlight(cellId: string, target: JumpHighlightTarget | null): void {
  if (target) {
    highlightsByCell.set(cellId, target);
  } else {
    highlightsByCell.delete(cellId);
  }
  for (const cb of redrawListeners) cb();
}

export function getJumpHighlight(cellId: string): JumpHighlightTarget | undefined {
  return highlightsByCell.get(cellId);
}

export function clearAllJumpHighlights(): void {
  if (highlightsByCell.size === 0) return;
  highlightsByCell.clear();
  for (const cb of redrawListeners) cb();
}

function findBarIndex(bars: readonly OHLCV[], time: number): number | null {
  if (bars.length === 0) return null;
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
  if (ans >= 0) return ans;
  return 0;
}

export function registerJumpHighlightLayer(): void {
  if (layerRegistered) return;
  layerRegistered = true;

  registerRendererLayer({
    id: 'jump-target-highlight',
    placement: 'above-data',
    create: () => {
      let canvas: HTMLCanvasElement | null = null;
      let lastArgs: RendererLayerArgs | null = null;

      const draw = (args: RendererLayerArgs) => {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        lastArgs = args;
        const dpr = args.coords.dpr || window.devicePixelRatio || 1;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const cellEl = canvas.closest('.vela-cell');
        const cellId = cellEl?.getAttribute('data-gz-cell-id') || '';
        let target: JumpHighlightTarget | undefined;

        if (cellId) {
          target = highlightsByCell.get(cellId);
        } else if (!cellEl || cellEl.getAttribute('data-active') === '1') {
          target = highlightsByCell.values().next().value;
        }

        if (!target || args.bars.length === 0) {
          ctx.restore();
          return;
        }

        const idx = findBarIndex(args.bars, target.barTime);
        if (idx === null) {
          ctx.restore();
          return;
        }

        const { coords, bounds } = args;
        const plotWidth = coords.width || canvas.width / dpr;
        const x = coords.logicalToX(idx);
        if (x < -40 || x > plotWidth + 40) {
          ctx.restore();
          return;
        }

        const prevX = idx > 0 ? coords.logicalToX(idx - 1) : x - 8;
        const nextX = idx < args.bars.length - 1 ? coords.logicalToX(idx + 1) : x + 8;
        const spacing = Math.max(4, Math.min(24, Math.abs(nextX - prevX) * 0.45));

        ctx.scale(dpr, dpr);
        ctx.beginPath();
        ctx.rect(0, bounds.top, plotWidth, bounds.height);
        ctx.clip();

        // Soft vertical candle column highlight
        ctx.fillStyle = 'rgba(41, 98, 255, 0.13)';
        ctx.fillRect(x - spacing / 2, bounds.top, spacing, bounds.height);

        // Crisp vertical dashed marker line
        ctx.save();
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x, bounds.top);
        ctx.lineTo(x, bounds.top + bounds.height);
        ctx.stroke();
        ctx.restore();

        // Top floating target badge
        const text = `⌖ ${target.label}`;
        ctx.font = '600 11px "IBM Plex Mono", Inter, sans-serif';
        const tw = ctx.measureText(text).width;
        const padX = 8;
        const pillW = tw + padX * 2;
        const pillH = 20;
        const pillX = Math.max(6, Math.min(plotWidth - pillW - 6, x - pillW / 2));
        const pillY = bounds.top + 8;

        ctx.save();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.92)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 5);
        ctx.fill();

        ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, pillX + padX, pillY + pillH / 2 + 0.5);
        ctx.restore();

        ctx.restore();
      };

      const onUpdate = () => {
        if (lastArgs) draw(lastArgs);
      };
      redrawListeners.add(onUpdate);

      return {
        mount(el) {
          canvas = el;
        },
        render(args) {
          draw(args);
        },
        destroy() {
          redrawListeners.delete(onUpdate);
          canvas = null;
          lastArgs = null;
        },
      };
    },
  });
}
