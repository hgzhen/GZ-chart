import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Loader2, Play, RotateCcw, X } from 'lucide-react';
import {
  epochMsToWallTime,
  formatUtcOffsetLabel,
  getBrowserTimeZone,
  wallTimeToEpochMs,
  type TimezoneChoice,
} from '../chart/timezoneUtils';

export interface GoToTimeModalProps {
  open: boolean;
  symbol: string;
  timeframe: string;
  chartTimeZone: string;
  replayOpen: boolean;
  initialTimestampMs?: number | null;
  onClose: () => void;
  onJumpBrowse: (
    targetMs: number,
    resolvedTimeZone: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onJumpReplay: (targetMs: number) => Promise<void>;
}

const RELATIVE_PRESETS: Array<{ label: string; deltaMs: number }> = [
  { label: '-1小时', deltaMs: 3_600_000 },
  { label: '-6小时', deltaMs: 6 * 3_600_000 },
  { label: '-1天', deltaMs: 86_400_000 },
  { label: '-1周', deltaMs: 7 * 86_400_000 },
  { label: '-1月', deltaMs: 30 * 86_400_000 },
  { label: '-3月', deltaMs: 90 * 86_400_000 },
  { label: '-1年', deltaMs: 365 * 86_400_000 },
];

function parseDateTimeInputs(
  dateStr: string,
  timeStr: string,
  timeZone: string
): number | null {
  const dm = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!dm || !tm) return null;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const ms = wallTimeToEpochMs(year, month, day, hour, minute, timeZone);
  return Number.isFinite(ms) ? ms : null;
}

export function GoToTimeModal({
  open,
  symbol,
  timeframe,
  chartTimeZone,
  replayOpen,
  initialTimestampMs,
  onClose,
  onJumpBrowse,
  onJumpReplay,
}: GoToTimeModalProps) {
  const [tzChoice, setTzChoice] = useState<TimezoneChoice>('chart');
  const [dateInput, setDateInput] = useState('');
  const [timeInput, setTimeInput] = useState('00:00');
  const [quickPaste, setQuickPaste] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  const localTimeZone = useMemo(() => getBrowserTimeZone(), []);
  const resolvedZone = useMemo(() => {
    if (tzChoice === 'utc') return 'Etc/UTC';
    if (tzChoice === 'local') return localTimeZone;
    return chartTimeZone || localTimeZone;
  }, [tzChoice, chartTimeZone, localTimeZone]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setQuickPaste('');
    const defaultMs =
      initialTimestampMs && Number.isFinite(initialTimestampMs)
        ? initialTimestampMs
        : Date.now() - 86_400_000;
    const wall = epochMsToWallTime(defaultMs, resolvedZone);
    setDateInput(wall.dateStr);
    setTimeInput(wall.timeStr);
    const raf = window.requestAnimationFrame(() => {
      dateInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, loading, onClose]);

  if (!open) return null;

  const handleTzChange = (nextChoice: TimezoneChoice) => {
    const prevMs = parseDateTimeInputs(dateInput, timeInput, resolvedZone);
    setTzChoice(nextChoice);
    setErrorMsg(null);
    if (prevMs !== null) {
      const nextZone =
        nextChoice === 'utc'
          ? 'Etc/UTC'
          : nextChoice === 'local'
            ? localTimeZone
            : chartTimeZone || localTimeZone;
      const wall = epochMsToWallTime(prevMs, nextZone);
      setDateInput(wall.dateStr);
      setTimeInput(wall.timeStr);
    }
  };

  const applyTimestampMs = (ms: number) => {
    const clamped = Math.min(Date.now() - 60_000, ms);
    const wall = epochMsToWallTime(clamped, resolvedZone);
    setDateInput(wall.dateStr);
    setTimeInput(wall.timeStr);
    setErrorMsg(null);
  };

  const handleQuickPasteChange = (val: string) => {
    setQuickPaste(val);
    setErrorMsg(null);
    const trimmed = val.trim();
    // Accept "YYYY-MM-DD HH:mm" or "YYYY/MM/DD HH:mm" or ISO-like
    const m = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2}))?/);
    if (m) {
      const pad = (s: string) => s.padStart(2, '0');
      const dStr = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
      setDateInput(dStr);
      if (m[4] !== undefined && m[5] !== undefined) {
        setTimeInput(`${pad(m[4])}:${pad(m[5])}`);
      }
    }
  };

  const parsedTargetMs = parseDateTimeInputs(dateInput, timeInput, resolvedZone);
  const previewText = (() => {
    if (parsedTargetMs === null) return null;
    const chartWall = epochMsToWallTime(parsedTargetMs, chartTimeZone || localTimeZone);
    const utcWall = epochMsToWallTime(parsedTargetMs, 'Etc/UTC');
    return `图表(${formatUtcOffsetLabel(chartTimeZone || localTimeZone, parsedTargetMs)}): ${chartWall.displayStr} · UTC: ${utcWall.displayStr}`;
  })();

  const executeJump = async (mode: 'browse' | 'replay') => {
    if (loading) return;
    if (parsedTargetMs === null) {
      setErrorMsg('请输入有效的日期和分钟时间（格式 YYYY-MM-DD 与 HH:mm）');
      return;
    }
    if (parsedTargetMs > Date.now()) {
      setErrorMsg('目标时间不能晚于当前实时时间');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      if (mode === 'replay') {
        await onJumpReplay(parsedTargetMs);
        onClose();
        return;
      }
      const res = await onJumpBrowse(parsedTargetMs, resolvedZone);
      if (!res.ok) {
        setErrorMsg(res.error || '跳转失败，未能加载该时间段 K 线');
        return;
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '跳转请求失败');
    } finally {
      setLoading(false);
    }
  };

  const maxDateStr = epochMsToWallTime(Date.now(), resolvedZone).dateStr;

  return (
    <div className="of-modal-backdrop" onClick={() => !loading && onClose()}>
      <div
        className="of-modal of-goto-modal"
        role="dialog"
        aria-modal="true"
        aria-label="跳转至指定历史时间"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="of-dock-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <CalendarClock size={15} color="#3b82f6" />
            <span>跳转至指定历史时间</span>
            <span className="of-kbd">Alt+G</span>
          </span>
          <button
            type="button"
            className="of-ws-icon-btn"
            disabled={loading}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        <form
          className="of-goto-body"
          onSubmit={(e) => {
            e.preventDefault();
            void executeJump(replayOpen ? 'replay' : 'browse');
          }}
        >
          <div className="of-goto-meta">
            <span className="of-goto-sym">{symbol}</span>
            <span className="of-goto-tf">周期 {timeframe}</span>
          </div>

          <div className="of-goto-tz-row" role="group" aria-label="输入时区">
            <span className="of-goto-label">时间按</span>
            <div className="of-goto-tz-tabs">
              <button
                type="button"
                className={`of-chip ${tzChoice === 'chart' ? 'active' : ''}`}
                disabled={loading}
                onClick={() => handleTzChange('chart')}
              >
                跟随图表 ({formatUtcOffsetLabel(chartTimeZone || localTimeZone)})
              </button>
              <button
                type="button"
                className={`of-chip ${tzChoice === 'local' ? 'active' : ''}`}
                disabled={loading}
                onClick={() => handleTzChange('local')}
              >
                本地 ({formatUtcOffsetLabel(localTimeZone)})
              </button>
              <button
                type="button"
                className={`of-chip ${tzChoice === 'utc' ? 'active' : ''}`}
                disabled={loading}
                onClick={() => handleTzChange('utc')}
              >
                UTC
              </button>
            </div>
          </div>

          <div className="of-goto-inputs">
            <label className="of-goto-field">
              <span>日期</span>
              <input
                ref={dateInputRef}
                type="date"
                className="of-input of-mono"
                value={dateInput}
                max={maxDateStr}
                disabled={loading}
                onChange={(e) => {
                  setDateInput(e.target.value);
                  setErrorMsg(null);
                }}
              />
            </label>

            <label className="of-goto-field of-goto-field-time">
              <span>时间（精确到分）</span>
              <input
                type="time"
                step={60}
                className="of-input of-mono"
                value={timeInput}
                disabled={loading}
                onChange={(e) => {
                  setTimeInput(e.target.value);
                  setErrorMsg(null);
                }}
              />
            </label>
          </div>

          <div className="of-goto-paste-wrap">
            <input
              type="text"
              className="of-input of-mono"
              placeholder="快速输入/粘贴，如 2025-06-10 14:30"
              value={quickPaste}
              disabled={loading}
              onChange={(e) => handleQuickPasteChange(e.target.value)}
            />
          </div>

          <div className="of-goto-presets">
            {RELATIVE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="of-rb-chip"
                disabled={loading}
                onClick={() => applyTimestampMs(Date.now() - p.deltaMs)}
              >
                {p.label}
              </button>
            ))}
          </div>

          {previewText && (
            <div className="of-goto-preview of-mono">{previewText}</div>
          )}

          {errorMsg && <div className="of-goto-error">{errorMsg}</div>}

          <div className="of-goto-actions">
            <button
              type="button"
              className="of-btn"
              disabled={loading}
              onClick={onClose}
            >
              取消
            </button>

            {replayOpen ? (
              <>
                <button
                  type="button"
                  className="of-btn"
                  disabled={loading || parsedTargetMs === null}
                  onClick={() => void executeJump('browse')}
                >
                  <RotateCcw size={13} />
                  <span>仅跳转查看</span>
                </button>
                <button
                  type="submit"
                  className="of-btn of-btn-primary"
                  disabled={loading || parsedTargetMs === null}
                >
                  {loading ? <Loader2 size={13} className="of-spin" /> : <Play size={13} />}
                  <span>{loading ? '正在加载 K 线…' : '从该时间开始回放'}</span>
                </button>
              </>
            ) : (
              <button
                type="submit"
                className="of-btn of-btn-primary"
                disabled={loading || parsedTargetMs === null}
              >
                {loading ? <Loader2 size={13} className="of-spin" /> : <CalendarClock size={13} />}
                <span>{loading ? '正在加载前后 K 线…' : '跳转到该时间'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
