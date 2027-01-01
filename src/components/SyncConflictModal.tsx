import { Cloud, CloudDownload, CloudUpload, HardDrive, X } from 'lucide-react';
import {
  summarizeSyncState,
  type SyncedStatePayload,
} from '../chart/cloudSync';
import { getIntlLocale, t, tf, useLocale } from '../i18n';

export interface SyncConflictModalProps {
  open: boolean;
  localState: SyncedStatePayload | null;
  cloudState: SyncedStatePayload | null;
  cloudUpdatedAt: number;
  busy: boolean;
  onUseCloud: () => void;
  onUseLocal: () => void;
  onCancel?: () => void;
}

function formatTime(ts: number): string {
  if (!ts) return t('未知时间', 'Unknown');
  return new Date(ts).toLocaleString(getIntlLocale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function SyncConflictModal({
  open,
  localState,
  cloudState,
  cloudUpdatedAt,
  busy,
  onUseCloud,
  onUseLocal,
  onCancel,
}: SyncConflictModalProps) {
  useLocale();
  if (!open || !localState || !cloudState) return null;

  const localSum = summarizeSyncState(localState);
  const cloudSum = summarizeSyncState(cloudState);

  return (
    <div
      className="of-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('选择要保留的配置版本', 'Choose configuration version to keep')}
      data-testid="sync-conflict-modal"
    >
      <div
        className="of-modal of-sync-conflict-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="of-modal-header">
          <div className="of-modal-title-wrap">
            <Cloud size={16} className="of-modal-icon" />
            <span className="of-modal-title">{t('检测到本地与云端均有自定义配置', 'Local & Cloud Sync Conflict')}</span>
          </div>
          {onCancel && (
            <button
              type="button"
              className="of-modal-close"
              onClick={onCancel}
              disabled={busy}
              aria-label={t('暂不处理', 'Later')}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="of-sync-conflict-body">
          <p className="of-auth-desc">
            {t(
              '当前设备与云端账号各自保留了不同的布局或自选设置，请选择本次要保留哪一份作为最新同步基准：',
              'This device and your cloud account have different saved data. Choose which version to keep:'
            )}
          </p>

          <div className="of-sync-compare-grid">
            <div className="of-sync-compare-card is-cloud">
              <div className="of-sync-compare-head">
                <Cloud size={14} />
                <span>{t('云端版本', 'Cloud Version')}</span>
              </div>
              <div className="of-sync-compare-time">
                {t('更新时间：', 'Updated: ')}{formatTime(cloudUpdatedAt)}
              </div>
              <ul className="of-sync-compare-stats">
                <li>{tf('工作区标签：{n} 个', 'Workspace tabs: {n}', { n: cloudSum.tabCount })}</li>
                <li>{tf('自选标的：{n} 个', 'Watchlist items: {n}', { n: cloudSum.watchlistCount })}</li>
                <li>{tf('图表画线：{n} 条', 'Drawings: {n}', { n: cloudSum.drawingCount })}</li>
                <li>{tf('价格预警：{n} 条', 'Alerts: {n}', { n: cloudSum.alertCount })}</li>
                <li>{tf('自定义周期：{n} 个', 'Custom timeframes: {n}', { n: cloudSum.customTfCount })}</li>
              </ul>
            </div>

            <div className="of-sync-compare-card is-local">
              <div className="of-sync-compare-head">
                <HardDrive size={14} />
                <span>{t('当前本地版本', 'Local Version')}</span>
              </div>
              <div className="of-sync-compare-time">{t('当前浏览器实时配置', 'Current browser state')}</div>
              <ul className="of-sync-compare-stats">
                <li>{tf('工作区标签：{n} 个', 'Workspace tabs: {n}', { n: localSum.tabCount })}</li>
                <li>{tf('自选标的：{n} 个', 'Watchlist items: {n}', { n: localSum.watchlistCount })}</li>
                <li>{tf('图表画线：{n} 条', 'Drawings: {n}', { n: localSum.drawingCount })}</li>
                <li>{tf('价格预警：{n} 条', 'Alerts: {n}', { n: localSum.alertCount })}</li>
                <li>{tf('自定义周期：{n} 个', 'Custom timeframes: {n}', { n: localSum.customTfCount })}</li>
              </ul>
            </div>
          </div>

          <div className="of-sync-conflict-note">
            {t(
              '若选择使用云端数据，系统会自动先在当前浏览器留存一份本地备份；若选择覆盖云端，服务端也会自动保留上一个云端版本备份。',
              'Choosing Cloud keeps a local backup first; choosing Local keeps the previous cloud backup on the server.'
            )}
          </div>

          <div className="of-sync-conflict-actions">
            <button
              type="button"
              className="of-auth-submit-btn"
              data-testid="sync-use-cloud"
              disabled={busy}
              onClick={onUseCloud}
            >
              <CloudDownload size={14} />
              <span>{busy ? t('正在应用...', 'Applying...') : t('使用云端数据（推荐）', 'Use Cloud (Recommended)')}</span>
            </button>
            <button
              type="button"
              className="of-chip of-sync-local-btn"
              data-testid="sync-use-local"
              disabled={busy}
              onClick={onUseLocal}
            >
              <CloudUpload size={14} />
              <span>{t('用当前本地数据覆盖云端', 'Overwrite Cloud with Local')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
