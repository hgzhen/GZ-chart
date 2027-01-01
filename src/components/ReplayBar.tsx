import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Scissors,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import { formatOverlayPrice } from '../chart/replayOverlay';
import type { ReplayNotice } from '../chart/replayExtender';
import {
  formatReplaySaveTime,
  formatReplayShortTime,
  formatReplaySymbolShort,
  formatReplayTfLabel,
  type ReplaySaveRecord,
} from '../chart/replaySavesStore';
import { t, tf, useLocale } from '../i18n';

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
  autoCheckpoint: ReplaySaveRecord | null;
  manualSaves: ReplaySaveRecord[];
  onTogglePickCut: () => void;
  onQuickStart: (barsBack: number | 'half') => void;
  onJumpToDate: (dateTimeStr: string) => void;
  onOpenGoToTime?: () => void;
  onTogglePlay: () => void;
  onStep: () => void;
  onChangeSpeed: (intervalMs: number) => void;
  onTogglePanel: () => void;
  onResumeRecord: (record: ReplaySaveRecord) => void;
  onSaveManualRecord: (name?: string) => void;
  onRenameManualRecord: (id: string, nextName: string) => void;
  onDeleteManualRecord: (id: string) => void;
  onClearAutoCheckpoint: () => void;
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

function formatRecordStats(rec: ReplaySaveRecord, includeClosed = false): string {
  const snap = rec.brokerSnapshot;
  const pos = snap.positions.length;
  const ord = snap.pendingOrders.length;
  const trd = snap.closedTrades.length;
  const bal = Math.round(snap.balance).toLocaleString('en-US');
  const parts = [tf('持仓 {n}', 'Pos {n}', { n: pos }), tf('挂单 {n}', 'Ord {n}', { n: ord })];
  if (includeClosed) parts.push(tf('已平 {n}', 'Closed {n}', { n: trd }));
  parts.push(`${t('余额', 'Bal')} $${bal}`);
  return parts.join(' · ');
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
  autoCheckpoint,
  manualSaves,
  onTogglePickCut,
  onQuickStart,
  onJumpToDate,
  onOpenGoToTime,
  onTogglePlay,
  onStep,
  onChangeSpeed,
  onTogglePanel,
  onResumeRecord,
  onSaveManualRecord,
  onRenameManualRecord,
  onDeleteManualRecord,
  onClearAutoCheckpoint,
  onExitReplay,
}: ReplayBarProps) {
  useLocale();
  const [dateInput, setDateInput] = useState('2024-06-10');
  const [timeInput, setTimeInput] = useState('00:00');
  const [savesOpen, setSavesOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 76, left: 16 });
  const [creatingSave, setCreatingSave] = useState(false);
  const [saveNameInput, setSaveNameInput] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const saveInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const totalSavesCount = (autoCheckpoint ? 1 : 0) + manualSaves.length;

  const updateDropdownPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.min(356, Math.max(260, window.innerWidth - 16));
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);
    const left = Math.min(Math.max(8, rect.right - menuWidth), maxLeft);
    const top = Math.round(rect.bottom + 6);
    setMenuPos({ top, left });
  }, []);

  useEffect(() => {
    if (!savesOpen) {
      setCreatingSave(false);
      setSaveNameInput('');
      setEditingId(null);
      setEditingName('');
      return;
    }
    updateDropdownPosition();
    const onResizeOrScroll = () => updateDropdownPosition();
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setSavesOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editingId) {
        e.stopPropagation();
        setEditingId(null);
        setEditingName('');
        return;
      }
      if (creatingSave) {
        e.stopPropagation();
        setCreatingSave(false);
        setSaveNameInput('');
        return;
      }
      setSavesOpen(false);
    };
    window.addEventListener('resize', onResizeOrScroll);
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [savesOpen, creatingSave, editingId, updateDropdownPosition]);

  useEffect(() => {
    if (creatingSave) {
      window.setTimeout(() => saveInputRef.current?.focus(), 0);
    }
  }, [creatingSave]);

  useEffect(() => {
    if (editingId) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [editingId]);

  const handleConfirmSave = () => {
    onSaveManualRecord(saveNameInput);
    setCreatingSave(false);
    setSaveNameInput('');
  };

  const handleConfirmRename = () => {
    if (!editingId) return;
    const clean = editingName.trim().slice(0, 40);
    if (clean) {
      onRenameManualRecord(editingId, clean);
    }
    setEditingId(null);
    setEditingName('');
  };

  const handleTriggerResume = (rec: ReplaySaveRecord) => {
    setSavesOpen(false);
    onResumeRecord(rec);
  };

  return (
    <div className="of-replay-bar" role="toolbar" aria-label={t('K线回放控制条', 'Bar Replay Toolbar')}>
      <div className="of-rb-group">
        <span className={`of-rb-badge ${pickingCut ? 'picking' : replayActive ? 'live' : ''}`}>
          {pickingCut ? t('选择回放起点', 'Select Cut Bar') : replayActive ? t('回放中', 'Replaying') : t('K线回放', 'Bar Replay')}
        </span>

        <button
          type="button"
          className={`of-btn of-rb-btn ${pickingCut ? 'of-btn-primary' : ''}`}
          disabled={replayLoading}
          onClick={onTogglePickCut}
          title={t('点击图表任意 K 线切入回放', 'Click any bar on chart to start replay')}
        >
          <Scissors size={13} />
          <span>{pickingCut ? t('正在选点 (Esc取消)', 'Picking (Esc cancel)') : t('选择起点', 'Pick Bar')}</span>
        </button>

        {autoCheckpoint && !replayActive && (
          <button
            type="button"
            className="of-btn of-rb-btn of-rb-resume-btn"
            data-testid="rb-resume-last-btn"
            disabled={replayLoading}
            onClick={() => onResumeRecord(autoCheckpoint)}
            title={`${t('恢复上次断点：', 'Resume checkpoint: ')}${autoCheckpoint.symbol} ${formatReplayTfLabel(autoCheckpoint.timeframe)} @ ${formatReplaySaveTime(autoCheckpoint.cursorTime)}（${formatRecordStats(autoCheckpoint)}）`}
          >
            <RotateCcw size={12} />
            <span>{t('续播上次', 'Resume')}</span>
            <span className="of-rb-resume-sub of-mono">
              {formatReplaySymbolShort(autoCheckpoint.symbol)}{' '}
              {formatReplayTfLabel(autoCheckpoint.timeframe)} ·{' '}
              {formatReplayShortTime(autoCheckpoint.cursorTime)}
              {autoCheckpoint.brokerSnapshot.positions.length > 0
                ? ` · ${t('持仓', 'Pos')}${autoCheckpoint.brokerSnapshot.positions.length}`
                : ''}
            </span>
          </button>
        )}

        {pickingCut && (
          <span className="of-rb-hint">{t('请直接在图表中点击一根历史 K 线作为回放起点', 'Click a historical bar to start replay')}</span>
        )}

        <div className="of-rb-quick">
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart(100)}
            title={t('从倒数第 100 根 K 线开始回放', 'Start 100 bars back')}
          >
            {t('回退100根', '-100 bars')}
          </button>
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart(300)}
            title={t('从倒数第 300 根 K 线开始回放', 'Start 300 bars back')}
          >
            {t('回退300根', '-300 bars')}
          </button>
          <button
            type="button"
            className="of-rb-chip"
            disabled={replayLoading}
            onClick={() => onQuickStart('half')}
            title={t('从当前已加载历史数据的中点开始回放', 'Start from midpoint')}
          >
            {t('从中间开始', 'Midpoint')}
          </button>
        </div>

        <div className="of-rb-date-wrap" title={t('直接跳转到指定历史日期与分钟进行全周期回放 (Alt+G)', 'Jump to date/time for replay (Alt+G)')}>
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
            {t('跳转', 'Go')}
          </button>
          {onOpenGoToTime && (
            <button
              type="button"
              className="of-rb-chip"
              disabled={replayLoading}
              onClick={onOpenGoToTime}
              title={t('打开高级时间跳转弹窗 (Alt+G)', 'Open Go to Time modal (Alt+G)')}
            >
              Alt+G
            </button>
          )}
        </div>

        {replayLoading && (
          <span className="of-rb-loading">
            <Loader2 size={12} className="of-spin" />
            <span>{t('正在加载历史K线…', 'Loading historical bars…')}</span>
          </span>
        )}
      </div>

      <div className="of-rb-group">
        <button
          type="button"
          className={`of-btn of-rb-btn ${playing ? 'of-btn-primary' : ''}`}
          disabled={!replayActive}
          onClick={onTogglePlay}
          title={t('播放 / 暂停 (Space)', 'Play / Pause (Space)')}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
          <span>{playing ? t('暂停', 'Pause') : t('播放', 'Play')}</span>
        </button>

        <button
          type="button"
          className="of-btn of-rb-btn"
          disabled={!replayActive}
          onClick={onStep}
          title={t('前进 1 根 K 线 (→)', 'Step forward 1 bar (→)')}
        >
          <SkipForward size={13} />
          <span>{t('步进', 'Step')}</span>
        </button>

        <div className="of-rb-speeds" role="group" aria-label={t('回放倍速', 'Replay speed')}>
          {SPEED_OPTIONS.map((sp) => (
            <button
              key={sp.ms}
              type="button"
              className={`of-rb-speed-btn ${intervalMs === sp.ms ? 'active' : ''}`}
              onClick={() => onChangeSpeed(sp.ms)}
              title={tf('每根 K 线间隔 {ms}ms', '{ms}ms per bar', { ms: sp.ms })}
            >
              {sp.label}
            </button>
          ))}
        </div>

        {replayActive && (
          <div className="of-rb-progress of-mono" title={symbol}>
            <span>{formatCursorTime(cursorTime)}</span>
            <span className="of-rb-sep">·</span>
            <span>{tf('剩余 {n} 根', '{n} left', { n: remaining })}</span>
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
          ref={triggerRef}
          type="button"
          className={`of-chip of-rb-saves-btn ${savesOpen ? 'active' : ''}`}
          data-testid="rb-saves-trigger"
          aria-haspopup="menu"
          aria-expanded={savesOpen}
          disabled={replayLoading}
          onClick={() => {
            if (!savesOpen) updateDropdownPosition();
            setSavesOpen((v) => !v);
          }}
          title={t('查看上次自动断点与已保存的回放存档（含当时订单快照）', 'View auto-checkpoint and saved replay states')}
        >
          <History size={13} />
          <span>{t('回放记录', 'Saves')}</span>
          {totalSavesCount > 0 && (
            <span className="of-rb-saves-count of-mono">({totalSavesCount})</span>
          )}
          <ChevronDown size={12} />
        </button>

        <button
          type="button"
          className={`of-chip ${panelExpanded ? 'active' : ''}`}
          onClick={onTogglePanel}
          title={t('展开 / 收起虚拟交易与绩效分析面板', 'Toggle replay trading panel')}
        >
          {panelExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          <span>{t('模拟交易面板', 'Trading Panel')}</span>
        </button>

        <button
          type="button"
          className="of-btn of-rb-btn of-rb-exit"
          onClick={onExitReplay}
          title={t('退出回放模式并返回实时行情（自动保留本次断点与订单快照）', 'Exit replay and return to live market')}
        >
          <X size={13} />
          <span>{t('退出回放', 'Exit Replay')}</span>
        </button>
      </div>

      {savesOpen && (
        <div
          ref={dropdownRef}
          className="of-rb-saves-dropdown"
          data-testid="rb-saves-dropdown"
          role="menu"
          aria-label={t('回放记录', 'Replay Saves')}
          style={{ top: menuPos.top, left: menuPos.left }}
        >
          <div className="of-rb-save-dd-header">
            <span className="of-rb-save-dd-title">{t('回放存档与续播', 'Replay Checkpoints')}</span>
            <span className="of-rb-save-dd-sub of-mono">{tf('{n} 条记录', '{n} saved', { n: totalSavesCount })}</span>
          </div>

          {replayActive && cursorTime && (
            <div className="of-rb-save-section">
              {!creatingSave ? (
                <button
                  type="button"
                  className="of-rb-save-create-btn"
                  data-testid="rb-save-current-btn"
                  onClick={() => {
                    setEditingId(null);
                    setCreatingSave(true);
                  }}
                >
                  <Bookmark size={13} />
                  <span>{t('保存当前进度为存档', 'Save Checkpoint')}</span>
                </button>
              ) : (
                <form
                  className="of-rb-save-create-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleConfirmSave();
                  }}
                >
                  <input
                    ref={saveInputRef}
                    type="text"
                    className="of-ws-dd-input"
                    data-testid="rb-save-name-input"
                    maxLength={40}
                    value={saveNameInput}
                    onChange={(e) => setSaveNameInput(e.target.value)}
                    placeholder={t('输入存档名称（留空自动命名）', 'Name (optional)')}
                  />
                  <button
                    type="submit"
                    className="of-ws-dd-confirm-btn primary"
                    data-testid="rb-save-submit"
                  >
                    {t('保存', 'Save')}
                  </button>
                  <button
                    type="button"
                    className="of-ws-dd-confirm-btn"
                    onClick={() => {
                      setCreatingSave(false);
                      setSaveNameInput('');
                    }}
                  >
                    {t('取消', 'Cancel')}
                  </button>
                </form>
              )}
            </div>
          )}

          {autoCheckpoint && (
            <div className="of-rb-save-section">
              <div className="of-rb-save-card" data-testid="rb-auto-checkpoint-card">
                <div className="of-rb-save-card-main">
                  <div className="of-rb-save-card-title-row">
                    <span className="of-rb-save-pill">{t('上次自动断点', 'Auto Checkpoint')}</span>
                    <span className="of-rb-save-time of-mono">
                      {formatReplaySymbolShort(autoCheckpoint.symbol)}{' '}
                      {formatReplayTfLabel(autoCheckpoint.timeframe)}
                    </span>
                  </div>
                  <div className="of-rb-save-meta of-mono">
                    {formatReplaySaveTime(autoCheckpoint.cursorTime)}
                  </div>
                  <div className="of-rb-save-stats">
                    {formatRecordStats(autoCheckpoint, true)}
                  </div>
                </div>
                <div className="of-rb-save-actions">
                  <button
                    type="button"
                    className="of-ws-dd-confirm-btn primary"
                    data-testid="rb-auto-resume-btn"
                    onClick={() => handleTriggerResume(autoCheckpoint)}
                  >
                    {t('续播', 'Resume')}
                  </button>
                  <button
                    type="button"
                    className="of-ws-dd-action-btn danger"
                    data-testid="rb-auto-clear-btn"
                    title={t('清除自动断点', 'Clear checkpoint')}
                    onClick={onClearAutoCheckpoint}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="of-rb-save-list-head">
            <span>{t('手动存档', 'Manual Saves')} ({manualSaves.length})</span>
          </div>

          <div className="of-rb-save-list" data-testid="rb-manual-saves-list">
            {manualSaves.length === 0 ? (
              <div className="of-rb-save-empty">
                {t('暂无手动存档；回放时可随时保存多个时间段节点（含当时持仓/挂单）', 'No manual saves yet.')}
              </div>
            ) : (
              manualSaves.map((rec) => {
                const isEditing = editingId === rec.id;
                if (isEditing) {
                  return (
                    <form
                      key={rec.id}
                      className="of-ws-dd-inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleConfirmRename();
                      }}
                    >
                      <input
                        ref={renameInputRef}
                        type="text"
                        className="of-ws-dd-input"
                        data-testid="rb-save-rename-input"
                        maxLength={40}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        placeholder={t('输入存档名称', 'Save name')}
                      />
                      <button
                        type="submit"
                        className="of-ws-dd-action-btn confirm"
                        data-testid="rb-save-rename-save"
                        title={t('保存', 'Save')}
                      >
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        className="of-ws-dd-action-btn"
                        title={t('取消', 'Cancel')}
                        onClick={() => {
                          setEditingId(null);
                          setEditingName('');
                        }}
                      >
                        <X size={13} />
                      </button>
                    </form>
                  );
                }

                return (
                  <div
                    key={rec.id}
                    className="of-rb-save-item"
                    data-testid={`rb-save-item-${rec.id}`}
                  >
                    <div className="of-rb-save-item-info">
                      <div className="of-rb-save-item-name" title={rec.name}>
                        {rec.name}
                      </div>
                      <div className="of-rb-save-meta of-mono">
                        {formatReplaySymbolShort(rec.symbol)}{' '}
                        {formatReplayTfLabel(rec.timeframe)} ·{' '}
                        {formatReplaySaveTime(rec.cursorTime)}
                      </div>
                      <div className="of-rb-save-stats">{formatRecordStats(rec, true)}</div>
                    </div>

                    <div className="of-rb-save-actions">
                      <button
                        type="button"
                        className="of-ws-dd-confirm-btn primary"
                        data-testid={`rb-save-resume-${rec.id}`}
                        onClick={() => handleTriggerResume(rec)}
                      >
                        {t('续播', 'Resume')}
                      </button>
                      <button
                        type="button"
                        className="of-ws-dd-action-btn"
                        data-testid={`rb-save-rename-${rec.id}`}
                        title={t('重命名存档', 'Rename save')}
                        onClick={() => {
                          setCreatingSave(false);
                          setEditingId(rec.id);
                          setEditingName(rec.name);
                        }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        className="of-ws-dd-action-btn danger"
                        data-testid={`rb-save-delete-${rec.id}`}
                        title={t('删除存档', 'Delete save')}
                        onClick={() => onDeleteManualRecord(rec.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
