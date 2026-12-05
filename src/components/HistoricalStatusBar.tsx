import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  ChevronUp,
  EyeOff,
  Loader2,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { ActiveHistoricalStatus } from '../chart/historicalJump';

export interface HistoricalStatusBarProps {
  status: ActiveHistoricalStatus | null;
  isFullscreen: boolean;
  onExitHistorical: (cellId: string) => void;
  onClearHighlight: (cellId: string) => void;
  onReopenGoTo: () => void;
  onStartReplayHere: (timestampMs: number) => void;
}

export function HistoricalStatusBar({
  status,
  isFullscreen,
  onExitHistorical,
  onClearHighlight,
  onReopenGoTo,
  onStartReplayHere,
}: HistoricalStatusBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!status) {
      setMenuOpen(false);
    }
  }, [status]);

  useEffect(() => {
    if (!status || isFullscreen) {
      setSlotEl(null);
      return;
    }

    const chartCol = document.querySelector('.of-chart-column');
    const observeRoot = chartCol ?? document.body;
    let activeSlot: HTMLElement | null = null;

    const ensureSlot = () => {
      const bottombar = (chartCol ?? document).querySelector('.vela-widget-bottombar');
      const anchorTarget =
        bottombar?.querySelector('[data-of-sessions-slot="1"]') ??
        bottombar?.querySelector('.vela-bb-tz');

      if (!bottombar || !anchorTarget) {
        if (activeSlot && !activeSlot.isConnected) {
          activeSlot = null;
          setSlotEl(null);
        }
        return;
      }

      let slot = bottombar.querySelector<HTMLElement>('[data-of-hist-slot="1"]');
      if (!slot) {
        slot = document.createElement('span');
        slot.className = 'of-hist-slot';
        slot.setAttribute('data-of-hist-slot', '1');
        bottombar.insertBefore(slot, anchorTarget);
      } else if (slot.nextElementSibling !== anchorTarget) {
        bottombar.insertBefore(slot, anchorTarget);
      }

      if (activeSlot !== slot) {
        activeSlot = slot;
        setSlotEl(slot);
      }
    };

    ensureSlot();
    const observer = new MutationObserver(() => ensureSlot());
    observer.observe(observeRoot, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (activeSlot?.isConnected) {
        activeSlot.remove();
      }
      activeSlot = null;
    };
  }, [Boolean(status), isFullscreen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Node && anchorRef.current?.contains(target)) {
        return;
      }
      setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown, true);
    return () => window.removeEventListener('mousedown', onPointerDown, true);
  }, [menuOpen]);

  if (!status) return null;

  // In fullscreen Vela hides the bottombar, so show a minimal bottom-right pill
  if (isFullscreen) {
    return (
      <div className="of-hist-fs-pill" role="status" aria-live="polite">
        <span className="of-hist-dot" />
        <span className="of-mono">{status.label}</span>
        {status.extending && <Loader2 size={12} className="of-spin" />}
        <button
          type="button"
          className="of-btn of-btn-primary of-hist-return"
          onClick={() => onExitHistorical(status.cellId)}
          title="退出历史浏览，恢复最新实时行情"
        >
          <RotateCcw size={11} />
          <span>回到最新</span>
        </button>
      </div>
    );
  }

  if (!slotEl) return null;

  return createPortal(
    <div ref={anchorRef} className="of-hist-anchor" role="status" aria-live="polite">
      <div className="of-hist-pill-group">
        <button
          type="button"
          className="of-hist-menu-trigger"
          onClick={() => setMenuOpen((o) => !o)}
          title={`历史浏览中 (${status.label}) — 点击展开更多操作`}
        >
          <span className="of-hist-dot" />
          <span className="of-hist-label">历史</span>
          <span className="of-mono">{status.label}</span>
          {status.extending ? (
            <Loader2 size={11} className="of-spin" />
          ) : (
            <ChevronUp
              size={12}
              style={{
                transform: menuOpen ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.12s',
              }}
            />
          )}
        </button>

        <button
          type="button"
          className="of-hist-return-inline"
          onClick={() => onExitHistorical(status.cellId)}
          title="退出历史浏览，恢复最新实时行情"
        >
          <RotateCcw size={11} />
          <span>回到最新</span>
        </button>
      </div>

      {menuOpen && (
        <div className="of-hist-popover">
          <div className="of-hist-pop-title">
            <span>历史浏览 · {status.symbol}</span>
            <span className="of-mono">{status.label}</span>
          </div>

          {status.hasHighlight && (
            <button
              type="button"
              className="of-hist-pop-item"
              onClick={() => {
                onClearHighlight(status.cellId);
                setMenuOpen(false);
              }}
            >
              <EyeOff size={13} />
              <span>清除图表定位竖线标记</span>
            </button>
          )}

          <button
            type="button"
            className="of-hist-pop-item"
            onClick={() => {
              setMenuOpen(false);
              onReopenGoTo();
            }}
          >
            <CalendarClock size={13} />
            <span>跳转到其他历史时间</span>
            <span className="of-kbd">Alt+G</span>
          </button>

          <button
            type="button"
            className="of-hist-pop-item"
            onClick={() => {
              setMenuOpen(false);
              onStartReplayHere(status.snappedTime);
            }}
          >
            <Play size={13} />
            <span>从此时间点开启 K 线回放</span>
          </button>

          <button
            type="button"
            className="of-hist-pop-item of-hist-pop-primary"
            onClick={() => {
              setMenuOpen(false);
              onExitHistorical(status.cellId);
            }}
          >
            <RotateCcw size={13} />
            <span>回到最新实时行情</span>
          </button>
        </div>
      )}
    </div>,
    slotEl
  );
}
