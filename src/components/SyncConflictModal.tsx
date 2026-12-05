import { Cloud, CloudDownload, CloudUpload, HardDrive, X } from 'lucide-react';
import {
  summarizeSyncState,
  type SyncedStatePayload,
} from '../chart/cloudSync';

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
  if (!ts) return '未知时间';
  return new Date(ts).toLocaleString('zh-CN', {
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
  if (!open || !localState || !cloudState) return null;

  const localSum = summarizeSyncState(localState);
  const cloudSum = summarizeSyncState(cloudState);

  return (
    <div
      className="of-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="选择要保留的配置版本"
      data-testid="sync-conflict-modal"
    >
      <div
        className="of-modal of-sync-conflict-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="of-modal-header">
          <div className="of-modal-title-wrap">
            <Cloud size={16} className="of-modal-icon" />
            <span className="of-modal-title">检测到本地与云端均有自定义配置</span>
          </div>
          {onCancel && (
            <button
              type="button"
              className="of-modal-close"
              onClick={onCancel}
              disabled={busy}
              aria-label="暂不处理"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="of-sync-conflict-body">
          <p className="of-auth-desc">
            当前设备与云端账号各自保留了不同的布局或自选设置，请选择本次要保留哪一份作为最新同步基准：
          </p>

          <div className="of-sync-compare-grid">
            <div className="of-sync-compare-card is-cloud">
              <div className="of-sync-compare-head">
                <Cloud size={14} />
                <span>云端版本</span>
              </div>
              <div className="of-sync-compare-time">
                更新时间：{formatTime(cloudUpdatedAt)}
              </div>
              <ul className="of-sync-compare-stats">
                <li>工作区标签：{cloudSum.tabCount} 个</li>
                <li>自选标的：{cloudSum.watchlistCount} 个</li>
                <li>图表画线：{cloudSum.drawingCount} 条</li>
                <li>价格预警：{cloudSum.alertCount} 条</li>
                <li>自定义周期：{cloudSum.customTfCount} 个</li>
              </ul>
            </div>

            <div className="of-sync-compare-card is-local">
              <div className="of-sync-compare-head">
                <HardDrive size={14} />
                <span>当前本地版本</span>
              </div>
              <div className="of-sync-compare-time">当前浏览器实时配置</div>
              <ul className="of-sync-compare-stats">
                <li>工作区标签：{localSum.tabCount} 个</li>
                <li>自选标的：{localSum.watchlistCount} 个</li>
                <li>图表画线：{localSum.drawingCount} 条</li>
                <li>价格预警：{localSum.alertCount} 条</li>
                <li>自定义周期：{localSum.customTfCount} 个</li>
              </ul>
            </div>
          </div>

          <div className="of-sync-conflict-note">
            若选择使用云端数据，系统会自动先在当前浏览器留存一份本地备份；若选择覆盖云端，服务端也会自动保留上一个云端版本备份。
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
              <span>{busy ? '正在应用...' : '使用云端数据（推荐）'}</span>
            </button>
            <button
              type="button"
              className="of-chip of-sync-local-btn"
              data-testid="sync-use-local"
              disabled={busy}
              onClick={onUseLocal}
            >
              <CloudUpload size={14} />
              <span>用当前本地数据覆盖云端</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
