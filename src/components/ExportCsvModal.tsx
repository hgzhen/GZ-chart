import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileSpreadsheet, X } from 'lucide-react';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import {
  copyCsvToClipboard,
  countBarsForRange,
  downloadCsvFiles,
  exportWorkspaceCsvs,
  inspectChartExportMeta,
  type CsvRangeMode,
  type CsvScopeMode,
} from '../chart/csvExport';
import { useLocale } from '../i18n';

export interface ExportCsvModalProps {
  open: boolean;
  ws: VelaWorkspace | null;
  onClose: () => void;
}

const RANGE_OPTIONS: Array<{ id: CsvRangeMode; labelZh: string; labelEn: string }> = [
  { id: 'all', labelZh: '全部已加载', labelEn: 'All Loaded' },
  { id: 'visible', labelZh: '仅可视区间', labelEn: 'Visible Range' },
  { id: 'last200', labelZh: '最近 200 根', labelEn: 'Last 200' },
  { id: 'last500', labelZh: '最近 500 根', labelEn: 'Last 500' },
  { id: 'last1500', labelZh: '最近 1500 根', labelEn: 'Last 1500' },
];

export function ExportCsvModal({ open, ws, onClose }: ExportCsvModalProps) {
  const { t, tf } = useLocale();
  const [scope, setScope] = useState<CsvScopeMode>('active');
  const [rangeMode, setRangeMode] = useState<CsvRangeMode>('all');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<'download' | 'copy' | null>(null);

  const meta = useMemo(() => {
    if (!open) return null;
    return inspectChartExportMeta(ws);
  }, [open, ws]);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    setBusyAction(null);
    setScope('active');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !meta) return null;

  const isMultiPane = meta.panes.length > 1;
  const effectiveScope: CsvScopeMode = isMultiPane ? scope : 'active';
  const selectedPanes =
    effectiveScope === 'all_panes'
      ? meta.panes
      : meta.panes.filter((p) => p.isActive).slice(0, 1);

  const handleDownload = () => {
    if (!ws || busyAction) return;
    setBusyAction('download');
    try {
      const results = exportWorkspaceCsvs(ws, effectiveScope, rangeMode);
      if (results.length === 0 || results.every((r) => r.rowCount === 0)) {
        setStatusMsg({ kind: 'err', text: t('当前选定范围暂无可导出的 K 线数据', 'No bars available in selected range') });
        return;
      }
      downloadCsvFiles(results);
      const totalRows = results.reduce((sum, r) => sum + r.rowCount, 0);
      setStatusMsg({
        kind: 'ok',
        text:
          results.length > 1
            ? tf('已触发下载 {files} 个 CSV 文件（共 {rows} 行）', 'Downloaded {files} CSV files ({rows} rows)', { files: results.length, rows: totalRows })
            : tf('已下载 {name}（{rows} 行）', 'Downloaded {name} ({rows} rows)', { name: results[0].filename, rows: totalRows }),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopy = async () => {
    if (!ws || busyAction) return;
    setBusyAction('copy');
    try {
      const results = exportWorkspaceCsvs(ws, effectiveScope, rangeMode);
      if (results.length === 0 || results.every((r) => r.rowCount === 0)) {
        setStatusMsg({ kind: 'err', text: t('当前选定范围暂无可复制的 K 线数据', 'No bars available to copy') });
        return;
      }
      const ok = await copyCsvToClipboard(results, meta.timeZoneLabel);
      const totalRows = results.reduce((sum, r) => sum + r.rowCount, 0);
      if (ok) {
        setStatusMsg({
          kind: 'ok',
          text:
            results.length > 1
              ? tf('已复制 {files} 个窗格 CSV 到剪贴板（共 {rows} 行）', 'Copied {files} panes ({rows} rows)', { files: results.length, rows: totalRows })
              : tf('已复制 {rows} 行 CSV 到剪贴板', 'Copied {rows} CSV rows', { rows: totalRows }),
        });
      } else {
        setStatusMsg({
          kind: 'err',
          text: t('剪贴板写入失败，请改用「下载 CSV」', 'Clipboard write failed — use Download CSV'),
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="of-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="of-modal of-csv-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('导出图表数据 (CSV)', 'Export Chart Data (CSV)')}
        data-testid="export-csv-modal"
      >
        <div className="of-modal-header">
          <div className="of-modal-title-wrap">
            <FileSpreadsheet size={16} className="of-modal-icon" />
            <span>{t('导出图表数据 (CSV)', 'Export Chart Data (CSV)')}</span>
            {meta.isReplay && (
              <span className="of-csv-replay-badge" data-testid="export-csv-replay-badge">
                {t('回放模式 · 仅导出已回放 K 线', 'Replay · Revealed bars only')}
              </span>
            )}
          </div>
          <button
            type="button"
            className="of-modal-close"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="of-csv-body">
          {isMultiPane && (
            <div className="of-csv-section">
              <div className="of-csv-label">{t('导出窗格', 'Panes')}</div>
              <div className="of-csv-pills" role="group" aria-label={t('导出窗格范围', 'Pane scope')}>
                <button
                  type="button"
                  data-testid="export-csv-scope-active"
                  className={`of-csv-pill${effectiveScope === 'active' ? ' active' : ''}`}
                  onClick={() => setScope('active')}
                >
                  {t('当前激活图表', 'Active Chart')}
                </button>
                <button
                  type="button"
                  data-testid="export-csv-scope-all"
                  className={`of-csv-pill${effectiveScope === 'all_panes' ? ' active' : ''}`}
                  onClick={() => setScope('all_panes')}
                >
                  {tf('全部布局窗格（{n} 个）', 'All Panes ({n})', { n: meta.panes.length })}
                </button>
              </div>
            </div>
          )}

          <div className="of-csv-section">
            <div className="of-csv-label">{t('K 线区间', 'Bar Range')}</div>
            <div className="of-csv-pills" role="group" aria-label={t('导出K线区间', 'Export bar range')}>
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`export-csv-range-${opt.id}`}
                  className={`of-csv-pill${rangeMode === opt.id ? ' active' : ''}`}
                  onClick={() => setRangeMode(opt.id)}
                >
                  {t(opt.labelZh, opt.labelEn)}
                </button>
              ))}
            </div>
          </div>

          <div className="of-csv-preview" data-testid="export-csv-preview">
            <div className="of-csv-preview-head">
              <span>{t('导出内容预览', 'Preview')}</span>
              <span className="of-mono">{t('时区', 'TZ')} {meta.timeZoneLabel}</span>
            </div>
            <div className="of-csv-pane-list">
              {selectedPanes.map((pane) => {
                const rows = countBarsForRange(pane.totalBars, pane.visibleBars, rangeMode);
                return (
                  <div key={pane.cellId} className="of-csv-pane-card">
                    <div className="of-csv-pane-top">
                      <span className="of-csv-pane-sym">
                        {pane.symbol} · {pane.timeframeLabel}
                      </span>
                      <span className="of-csv-pane-rows of-mono">{tf('{n} 根 K 线', '{n} bars', { n: rows })}</span>
                    </div>
                    <div className="of-csv-cols">
                      <span className="of-csv-col-chip base">
                        time, timestamp, OHLCV
                      </span>
                      {pane.indicatorColumns.length > 0 ? (
                        pane.indicatorColumns.map((col, idx) => (
                          <span key={`${col}-${idx}`} className="of-csv-col-chip ind">
                            {col}
                          </span>
                        ))
                      ) : (
                        <span className="of-csv-col-empty">{t('未挂载其他指标', 'No indicators')}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {statusMsg && (
            <div
              className={`of-csv-status ${statusMsg.kind}`}
              data-testid="export-csv-status"
            >
              {statusMsg.kind === 'ok' && <Check size={14} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div className="of-csv-actions">
            <button
              type="button"
              className="of-btn-ghost of-csv-btn"
              data-testid="export-csv-copy"
              disabled={busyAction !== null}
              onClick={() => void handleCopy()}
            >
              <Copy size={14} />
              <span>{t('复制到剪贴板', 'Copy to Clipboard')}</span>
            </button>
            <button
              type="button"
              className="of-btn-primary of-csv-btn"
              data-testid="export-csv-download"
              disabled={busyAction !== null}
              onClick={handleDownload}
            >
              <Download size={14} />
              <span>{t('下载 CSV', 'Download CSV')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
