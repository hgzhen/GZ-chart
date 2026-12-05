import { useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  Scissors,
  SkipForward,
  X,
} from 'lucide-react';
import { formatOverlayPrice } from '../chart/replayOverlay';
import type { ReplayNotice } from '../chart/replayExtender';

export interface ReplayBarProps {
  symbol: string;
  replayActive: boolean;
  playing: boolean;
  pickingCut: boolean;
  replayLoading?: boolean;
  replayNotice?: ReplayNotice | null;
  cursorTime: number | null;
  remaining: number;
  intervalMs: number;
  currentPrice?: number;
  panelExpanded: boolean;
  onTogglePickCut: () => void;
  onQuickStart: (barsBack: number | 'half') => void;
  onJumpToDate: (dateTimeStr: string) => void;
  onOpenGoToTime?: () => void;
  onTogglePlay: () => void;
  onStep: () => void;
  onChangeSpeed: (intervalMs: number) => void;
  onTogglePanel: () => void;
  onExitReplay: () => void;
}

const SPEED_OPTIONS: Array<{ label: string; ms: number }> = [
  { label: '0.5x', ms: 2000 },
  { label: '1x', ms: 1000 },
  { label: '2x', ms: 500 },
  { label: '5x', ms: 200 },
  { label: '10x', ms: 100 },
];

function formatCursorTime(ts: number | null): string {
  if (!ts || !Number.isFinite(ts)) return '--';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ReplayBar({
  symbol,
  replayActive,
  playing,
  pickingCut,
  replayLoading = false,
  replayNotice = null,
  cursorTime,
  remaining,
  intervalMs,
  currentPrice,
  panelExpanded,
  onTogglePickCut,
  onQuickStart,
  onJumpToDate,
  onOpenGoToTime,
  onTogglePlay,
  onStep,
  onChangeSpeed,
  onTogglePanel,
  onExitReplay,
}: ReplayBarProps) {
  const [dateInput, setDateInput] = useState('2024-06-10');
  const [timeInput, setTimeInput] = useState('00:00');

  return (
    <div className="of-replay-bar" role="toolbar" aria-label="K线回放控制条">
      <div className="of-rb-group">
        <span className={`of-rb-badge ${pickingCut ? 'picking' : replayActive ? 'live' : ''}`}>
          {pickingCut ? '选择回放起点' : replayActive ? '回放中' : 'K线回放'}
        </span>

        <button
          type="button"
          className={`of-btn of-rb-btn ${pickingCut ? 'of-btn-primary' : ''}`}
          disabled={replayLoading}
          onClick={onTogglePickCut}
          title="点击图表任意 K 线切入回放"
        >
          <Scissors size={13} />
          <span>{pickingCut ? '正在选点 (Esc取消)' : '选择起点'}</span>
        </button>

        {pickingCut && (
          <span className="of-rb-hint">请直接在图表中点击一根历史 K 线作为回放起点</span>
        )}

        <div className="of-rb-quick">
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart(100)}
            title="从倒数第 100 根 K 线开始回放"
          >
            回退100根
          </button>
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart(300)}
            title="从倒数第 300 根 K 线开始回放"
          >
            回退300根
          </button>
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart('half')}
            title="从当前已加载历史数据的中点开始回放"
          >
            从中间开始
          </button>
        </div>

        <div className="of-rb-date-wrap" title="直接跳转到指定历史日期与分钟进行全周期回放 (Alt+G)">
          <Calendar size={12} color="var(--of-text-muted)" />
          <input
            type="date"
            className="of-rb-date"
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
            max={new Date().toISOString().slice(0, 10)}
          />
          <input
            type="time"
            step={60}
            className="of-rb-time"
            value={timeInput}
            onChange={(e) => setTimeInput(e.target.value)}
          />
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading || !dateInput}
            onClick={() => onJumpToDate(`${dateInput} ${timeInput || '00:00'}`)}
          >
            跳转
          </button>
          {onOpenGoToTime && (
            <button
              type="button"
              className="of-rb-chip"
              disabled={replayLoading}
              onClick={onOpenGoToTime}
              title="打开高级时间跳转弹窗 (Alt+G)"
            >
              Alt+G
            </button>
          )}
        </div>

        {replayLoading && (
          <span className="of-rb-loading">
            <Loader2 size={12} className="of-spin" />
            <span>正在加载历史K线…</span>
          </span>
        )}
      </div>

      <div className="of-rb-group">
        <button
          type="button"
          className={`of-btn of-rb-btn ${playing ? 'of-btn-primary' : ''}`}
          disabled={!replayActive}
          onClick={onTogglePlay}
          title="播放 / 暂停 (Space)"
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
          <span>{playing ? '暂停' : '播放'}</span>
        </button>

        <button
          type="button"
          className="of-btn of-rb-btn"
          disabled={!replayActive}
          onClick={onStep}
          title="前进 1 根 K 线 (→)"
        >
          <SkipForward size={13} />
          <span>步进</span>
        </button>

        <div className="of-rb-speeds" role="group" aria-label="回放倍速">
          {SPEED_OPTIONS.map((sp) => (
            <button
              key={sp.ms}
              type="button"
              className={`of-rb-speed-btn ${intervalMs === sp.ms ? 'active' : ''}`}
              onClick={() => onChangeSpeed(sp.ms)}
              title={`每根 K 线间隔 ${sp.ms}ms`}
            >
              {sp.label}
            </button>
          ))}
        </div>

        {replayActive && (
          <div className="of-rb-progress of-mono" title={`当前品种: ${symbol}`}>
            <span>{formatCursorTime(cursorTime)}</span>
            <span className="of-rb-sep">·</span>
            <span>剩余 {remaining} 根</span>
            {currentPrice !== undefined && (
              <>
                <span className="of-rb-sep">·</span>
                <span>{formatOverlayPrice(currentPrice)}</span>
              </>
            )}
          </div>
        )}

        {replayNotice && (
          <span
            data-testid="rb-notice"
            className={`of-rb-notice ${replayNotice.kind}`}
            title={replayNotice.text}
          >
            {replayNotice.kind === 'extending' && <Loader2 size={11} className="of-spin" />}
            <span>{replayNotice.text}</span>
          </span>
        )}
      </div>

      <div className="of-rb-group">
        <button
          type="button"
          className={`of-chip ${panelExpanded ? 'active' : ''}`}
          onClick={onTogglePanel}
          title="展开 / 收起虚拟交易与绩效分析面板"
        >
          {panelExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          <span>模拟交易面板</span>
        </button>

        <button
          type="button"
          className="of-btn of-rb-btn of-rb-exit"
          onClick={onExitReplay}
          title="退出回放模式并返回实时行情"
        >
          <X size={13} />
          <span>退出回放</span>
        </button>
      </div>
    </div>
  );
}
