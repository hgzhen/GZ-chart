import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  CandlestickChart,
  Moon,
  Rewind,
  Sun,
} from 'lucide-react';
import type { TopbarPortalTargets } from '../chart/VelaHost';
import type { SyncGroupId } from '../chart/multiWindowSync';
import { useLocale } from '../i18n';

export interface WorkspaceTab {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
  syncGroup?: SyncGroupId;
}

interface WorkspaceTabStripProps {
  authSlot?: ReactNode;
  mobileSlot?: ReactNode;
  hidden?: boolean;
  theme: 'dark' | 'light';
  replayOpen: boolean;
  paperOpen: boolean;
  paperPositionCount?: number;
  paperUnrealizedPnl?: number;
  historicalActive?: boolean;
  velaTopbarSlotRef: RefObject<HTMLDivElement | null>;
  topbarPortals: TopbarPortalTargets;
  onToggleTheme: () => void;
  onToggleReplay: () => void;
  onTogglePaper: () => void;
  onOpenGoToTime: () => void;
}

export function WorkspaceTabStrip({
  authSlot,
  mobileSlot,
  hidden = false,
  theme,
  replayOpen,
  paperOpen,
  paperPositionCount = 0,
  paperUnrealizedPnl = 0,
  historicalActive = false,
  velaTopbarSlotRef,
  topbarPortals,
  onToggleTheme,
  onToggleReplay,
  onTogglePaper,
  onOpenGoToTime,
}: WorkspaceTabStripProps) {
  const { t } = useLocale();
  return (
    <div
      className={`of-chart-topbar of-unified-topbar${hidden ? ' is-hidden' : ''}`}
      aria-label={t('顶部工具栏', 'Top toolbar')}
    >
      <div className="of-chart-topbar-left">
        {authSlot}
        <span className="of-tb-divider" aria-hidden="true" />
      </div>

      {mobileSlot ? <div className="of-ws-mobile-slot">{mobileSlot}</div> : null}

      <div ref={velaTopbarSlotRef} className="of-ws-vela-slot" />

      <div className="of-chart-topbar-right" />

      {topbarPortals.leftActionsEl &&
        createPortal(
          <>
            <button
              type="button"
              className={`of-chip ${replayOpen ? 'active' : ''}`}
              onClick={onToggleReplay}
              title={t('K线回放与模拟交易验证系统', 'Bar Replay & strategy testing')}
            >
              <Rewind size={15} />
              <span className="of-tb-action-label">{replayOpen ? t('回放 ✓', 'Replay ✓') : t('回放', 'Replay')}</span>
            </button>

            <button
              type="button"
              data-testid="ws-paper-trade-btn"
              className={`of-chip of-pt-top-chip ${paperOpen && !replayOpen ? 'active' : ''} ${
                paperPositionCount > 0 ? (paperUnrealizedPnl >= 0 ? 'has-pos-up' : 'has-pos-down') : ''
              }`}
              onClick={onTogglePaper}
              title={t(
                '虚拟账户实时模拟交易面板（支持多品种后台撮合、杠杆与滑点设置）',
                'Real-time paper trading panel (multi-symbol matching, leverage & slippage)'
              )}
            >
              <CandlestickChart size={15} />
              <span className="of-tb-action-label">{t('模拟交易', 'Paper Trading')}</span>
              {paperPositionCount > 0 && (
                <span className="of-tb-pos-count">({paperPositionCount})</span>
              )}
            </button>

            <button
              type="button"
              className={`of-chip ${historicalActive ? 'active' : ''}`}
              onClick={onOpenGoToTime}
              title={t('跳转至指定历史时间 K 线，精确到分钟 (Alt+G)', 'Go to historical date/time (Alt+G)')}
            >
              <CalendarClock size={15} />
              <span className="of-tb-action-label">{t('跳转时间', 'Go to Time')}</span>
            </button>
          </>,
          topbarPortals.leftActionsEl
        )}

      {topbarPortals.themeEl &&
        createPortal(
          <button
            type="button"
            className="vela-widget-tool of-tb-theme-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? t('切换亮色主题', 'Switch to light theme') : t('切换暗色主题', 'Switch to dark theme')}
            aria-label={theme === 'dark' ? t('切换亮色主题', 'Switch to light theme') : t('切换暗色主题', 'Switch to dark theme')}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>,
          topbarPortals.themeEl
        )}
    </div>
  );
}
