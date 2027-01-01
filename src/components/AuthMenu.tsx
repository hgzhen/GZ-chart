import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  CloudUpload,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { AuthUser, SyncStatus } from '../chart/cloudSync';
import { getIntlLocale, t, tf, useLocale } from '../i18n';

export interface AuthMenuProps {
  user: AuthUser | null;
  authLoading: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number;
  syncError: string | null;
  remoteNewerAt: number | null;
  autoSyncEnabled: boolean;
  deferredSyncPending?: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  onOpenAuthModal: () => void;
  onOpenAgentToken?: () => void;
  onSyncPushNow: () => void;
  onSyncPullNow: () => void;
  onLogout: () => void;
}

function formatRelativeTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return t('尚未同步', 'Not synced yet');
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return t('刚刚已同步', 'Synced just now');
  if (diffSec < 60) return tf('{n} 秒前同步', 'Synced {n}s ago', { n: diffSec });
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return tf('{n} 分钟前同步', 'Synced {n}m ago', { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return tf('{n} 小时前同步', 'Synced {n}h ago', { n: diffHr });
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function getStatusLabel(
  syncStatus: SyncStatus,
  lastSyncedAt: number,
  syncError: string | null
): string {
  if (syncStatus === 'syncing') return t('正在同步到云端...', 'Syncing to cloud...');
  if (syncStatus === 'remote_newer') return t('检测到另一台设备有更新', 'Newer update on another device');
  if (syncStatus === 'conflict') return t('存在同步版本冲突，请处理', 'Sync conflict detected');
  if (syncStatus === 'error') return syncError || t('云端同步异常', 'Cloud sync error');
  if (syncStatus === 'synced') return formatRelativeTime(lastSyncedAt);
  return t('已开启云端同步', 'Cloud sync enabled');
}

export function AuthMenu({
  user,
  authLoading,
  syncStatus,
  lastSyncedAt,
  syncError,
  remoteNewerAt,
  autoSyncEnabled,
  deferredSyncPending,
  onToggleAutoSync,
  onOpenAuthModal,
  onOpenAgentToken,
  onSyncPushNow,
  onSyncPullNow,
  onLogout,
}: AuthMenuProps) {
  useLocale();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) {
    return (
      <div className="of-auth-menu" ref={rootRef}>
        <button
          type="button"
          className="of-auth-login-btn"
          data-testid="auth-login-btn"
          onClick={onOpenAuthModal}
          disabled={authLoading}
          title={t('登录或注册账号，跨设备同步图表布局与自选列表', 'Sign in or register to sync layouts and watchlists')}
        >
          <LogIn size={13} />
          <span>{authLoading ? t('检查中', 'Checking') : t('登录', 'Sign In')}</span>
        </button>
      </div>
    );
  }

  const initial = (user.username.trim().charAt(0) || 'U').toUpperCase();
  const statusText = getStatusLabel(syncStatus, lastSyncedAt, syncError);

  return (
    <div className="of-auth-menu" ref={rootRef}>
      <button
        type="button"
        className="of-auth-avatar-btn"
        data-testid="auth-avatar-btn"
        onClick={() => setOpen((o) => !o)}
        title={`${user.username} · ${statusText}`}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span
          className="of-auth-avatar-circle"
          style={{ backgroundColor: user.avatarColor || '#2962ff' }}
        >
          {initial}
        </span>
        <span
          className={`of-auth-sync-dot is-${syncStatus}`}
          data-testid="auth-sync-dot"
        />
      </button>

      {open && (
        <div
          className="of-auth-dropdown"
          role="menu"
          data-testid="auth-dropdown"
        >
          <div className="of-auth-dd-header">
            <span
              className="of-auth-avatar-circle of-auth-avatar-circle--lg"
              style={{ backgroundColor: user.avatarColor || '#2962ff' }}
            >
              {initial}
            </span>
            <div className="of-auth-dd-user">
              <div className="of-auth-dd-name">{user.username}</div>
              <div className={`of-auth-dd-status is-${syncStatus}`}>
                {syncStatus === 'syncing' ? (
                  <RefreshCw size={11} className="of-spin" />
                ) : syncStatus === 'remote_newer' || syncStatus === 'conflict' || syncStatus === 'error' ? (
                  <AlertTriangle size={11} />
                ) : (
                  <Cloud size={11} />
                )}
                <span>{statusText}</span>
              </div>
              {remoteNewerAt && syncStatus === 'remote_newer' && (
                <div className="of-auth-dd-sub">
                  {t('云端更新时间：', 'Updated: ')}
                  {new Date(remoteNewerAt).toLocaleTimeString(getIntlLocale(), { hour12: false })}
                </div>
              )}
            </div>
          </div>

          <div className="of-auth-dd-actions">
            <button
              type="button"
              role="switch"
              aria-checked={autoSyncEnabled}
              className="of-auth-dd-toggle"
              data-testid="auth-auto-sync-toggle"
              onClick={() => onToggleAutoSync(!autoSyncEnabled)}
            >
              <div className="of-auth-dd-toggle-text">
                <span>{t('实时自动同步', 'Auto Sync')}</span>
                <span className="of-auth-dd-toggle-sub">
                  {autoSyncEnabled
                    ? deferredSyncPending
                      ? t('回放/操作结束后自动同步', 'Syncs after replay/action finishes')
                      : t('云端更新免确认 · 冲突以云端为准', 'Silent updates · Cloud wins conflicts')
                    : t('已暂停 · 发现更新时手动确认', 'Paused · Confirm updates manually')}
                </span>
              </div>
              <span className={`of-switch${autoSyncEnabled ? ' is-checked' : ''}`}>
                <span className="of-switch-thumb" />
              </span>
            </button>

            <button
              type="button"
              className="of-auth-dd-item"
              data-testid="sync-push-now"
              disabled={syncStatus === 'syncing'}
              onClick={() => {
                setOpen(false);
                onSyncPushNow();
              }}
            >
              <CloudUpload size={14} />
              <span>{t('立即保存到云端', 'Save to Cloud Now')}</span>
            </button>

            <button
              type="button"
              className="of-auth-dd-item"
              data-testid="sync-pull-now"
              disabled={syncStatus === 'syncing'}
              onClick={() => {
                setOpen(false);
                onSyncPullNow();
              }}
            >
              <CloudDownload size={14} />
              <span>{t('从云端拉取最新', 'Pull Latest from Cloud')}</span>
            </button>

            {onOpenAgentToken && (
              <button
                type="button"
                className="of-auth-dd-item"
                data-testid="auth-agent-token-btn"
                onClick={() => {
                  setOpen(false);
                  onOpenAgentToken();
                }}
              >
                <KeyRound size={14} />
                <span>Agent API Token (MCP)</span>
              </button>
            )}
          </div>

          <div className="of-auth-dd-sep" />

          <div className="of-auth-dd-actions">
            <button
              type="button"
              className="of-auth-dd-item of-auth-dd-item--danger"
              data-testid="auth-logout-btn"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
            >
              <LogOut size={14} />
              <span>{t('退出登录', 'Sign Out')}</span>
            </button>
          </div>
          <div className="of-auth-dd-foot">{t('退出后会保留当前设备上的本地布局与自选', 'Local layouts and watchlists stay on this device')}</div>
        </div>
      )}
    </div>
  );
}
