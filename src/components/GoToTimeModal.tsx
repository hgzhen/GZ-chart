import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Loader2, Play, RotateCcw, X } from 'lucide-react';
import {
  epochMsToWallTime,
  formatUtcOffsetLabel,
  getBrowserTimeZone,
  wallTimeToEpochMs,
  type TimezoneChoice,
} from '../chart/timezoneUtils';
import { useLocale } from '../i18n';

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

const RELATIVE_PRESETS: Array<{ labelZh: string; labelEn: string; deltaMs: number }> = [
  { labelZh: '-1小时', labelEn: '-1h', deltaMs: 3_600_000 },
  { labelZh: '-6小时', labelEn: '-6h', deltaMs: 6 * 3_600_000 },
  { labelZh: '-1天', labelEn: '-1d', deltaMs: 86_400_000 },
  { labelZh: '-1周', labelEn: '-1w', deltaMs: 7 * 86_400_000 },
  { labelZh: '-1月', labelEn: '-1M', deltaMs: 30 * 86_400_000 },
  { labelZh: '-3月', labelEn: '-3M', deltaMs: 90 * 86_400_000 },
  { labelZh: '-1年', labelEn: '-1Y', deltaMs: 365 * 86_400_000 },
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
  const { t } = useLocale();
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
    return `${t('图表', 'Chart')}(${formatUtcOffsetLabel(chartTimeZone || localTimeZone, parsedTargetMs)}): ${chartWall.displayStr} · UTC: ${utcWall.displayStr}`;
  })();

  const executeJump = async (mode: 'browse' | 'replay') => {
    if (loading) return;
    if (parsedTargetMs === null) {
      setErrorMsg(t('请输入有效的日期和分钟时间（格式 YYYY-MM-DD 与 HH:mm）', 'Enter a valid date and time (YYYY-MM-DD and HH:mm)'));
      return;
    }
    if (parsedTargetMs > Date.now()) {
      setErrorMsg(t('目标时间不能晚于当前实时时间', 'Target time cannot be in the future'));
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
        setErrorMsg(res.error || t('跳转失败，未能加载该时间段 K 线', 'Failed to load candles for this timestamp'));
        return;
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('跳转请求失败', 'Jump request failed'));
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
        aria-label={t('跳转至指定历史时间', 'Go to Date/Time')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="of-dock-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <CalendarClock size={15} color="#3b82f6" />
            <span>{t('跳转至指定历史时间', 'Go to Date/Time')}</span>
            <span className="of-kbd">Alt+G</span>
          </span>
          <button
            type="button"
            className="of-ws-icon-btn"
            disabled={loading}
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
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
            <span className="of-goto-tf">{t('周期', 'TF')} {timeframe}</span>
          </div>

          <div className="of-goto-tz-row" role="group" aria-label={t('输入时区', 'Timezone')}>
            <span className="of-goto-label">{t('时间按', 'Zone')}</span>
            <div className="of-goto-tz-tabs">
              <button
                type="button"
                className={`of-chip ${tzChoice === 'chart' ? 'active' : ''}`}
                disabled={loading}
                onClick={() => handleTzChange('chart')}
              >
                {t('跟随图表', 'Chart')} ({formatUtcOffsetLabel(chartTimeZone || localTimeZone)})
              </button>
              <button
                type="button"
                className={`of-chip ${tzChoice === 'local' ? 'active' : ''}`}
                disabled={loading}
                onClick={() => handleTzChange('local')}
              >
                {t('本地', 'Local')} ({formatUtcOffsetLabel(localTimeZone)})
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
              <span>{t('日期', 'Date')}</span>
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
              <span>{t('时间（精确到分）', 'Time (HH:mm)')}</span>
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
              placeholder={t('快速输入/粘贴，如 2025-06-10 14:30', 'Quick paste, e.g. 2025-06-10 14:30')}
              value={quickPaste}
              disabled={loading}
              onChange={(e) => handleQuickPasteChange(e.target.value)}
            />
          </div>

          <div className="of-goto-presets">
            {RELATIVE_PRESETS.map((p) => (
              <button
                key={p.labelEn}
                type="button"
                className="of-rb-chip"
                disabled={loading}
                onClick={() => applyTimestampMs(Date.now() - p.deltaMs)}
              >
                {t(p.labelZh, p.labelEn)}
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
              {t('取消', 'Cancel')}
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
                  <span>{t('仅跳转查看', 'View Only')}</span>
                </button>
                <button
                  type="submit"
                  className="of-btn of-btn-primary"
                  disabled={loading || parsedTargetMs === null}
                >
                  {loading ? <Loader2 size={13} className="of-spin" /> : <Play size={13} />}
                  <span>{loading ? t('正在加载 K 线…', 'Loading bars…') : t('从该时间开始回放', 'Start Replay Here')}</span>
                </button>
              </>
            ) : (
              <button
                type="submit"
                className="of-btn of-btn-primary"
                disabled={loading || parsedTargetMs === null}
              >
                {loading ? <Loader2 size={13} className="of-spin" /> : <CalendarClock size={13} />}
                <span>{loading ? t('正在加载前后 K 线…', 'Loading bars…') : t('跳转到该时间', 'Jump to Time')}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
