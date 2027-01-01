import { useEffect, useState, type FormEvent } from 'react';
import { Lock, LogIn, User, UserPlus, X } from 'lucide-react';
import { loginAccount, registerAccount, type AuthUser } from '../chart/cloudSync';
import { useLocale } from '../i18n';

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthSuccess: (user: AuthUser) => void;
}

export function AuthModal({ open, onClose, onAuthSuccess }: AuthModalProps) {
  const { t } = useLocale();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanUser = username.trim();
    if (cleanUser.length < 2 || cleanUser.length > 24) {
      setError(t('用户名需为 2~24 位字符', 'Username must be 2–24 characters'));
      return;
    }
    if (password.length < 6) {
      setError(t('密码至少需要 6 位', 'Password must be at least 6 characters'));
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setError(t('两次输入的密码不一致', 'Passwords do not match'));
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const user =
        mode === 'register'
          ? await registerAccount(cleanUser, password)
          : await loginAccount(cleanUser, password);
      setPassword('');
      setConfirmPassword('');
      onAuthSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('操作失败，请重试', 'Request failed, please try again'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="of-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('账号登录与云端同步', 'Account & Cloud Sync')}
      data-testid="auth-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="of-modal of-auth-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="of-modal-header">
          <div className="of-modal-title-wrap">
            {mode === 'login' ? (
              <LogIn size={16} className="of-modal-icon" />
            ) : (
              <UserPlus size={16} className="of-modal-icon" />
            )}
            <span className="of-modal-title">
              {mode === 'login' ? t('登录云端工作区', 'Sign In to Cloud Sync') : t('注册新账号', 'Create Account')}
            </span>
          </div>
          <button
            type="button"
            className="of-modal-close"
            onClick={() => {
              if (!submitting) onClose();
            }}
            aria-label={t('关闭', 'Close')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="of-auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`of-auth-tab ${mode === 'login' ? 'active' : ''}`}
            data-testid="auth-tab-login"
            onClick={() => setMode('login')}
          >
            {t('登录已有账号', 'Sign In')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`of-auth-tab ${mode === 'register' ? 'active' : ''}`}
            data-testid="auth-tab-register"
            onClick={() => setMode('register')}
          >
            {t('注册新账号', 'Register')}
          </button>
        </div>

        <form className="of-auth-form" onSubmit={handleSubmit}>
          <p className="of-auth-desc">
            {t(
              '登录后将自动在多设备间同步标签页、图表布局、画线、指标、自选列表、自定义周期、样式模板、预警与回放记录。',
              'Sign in to sync tabs, layouts, drawings, indicators, watchlists, custom timeframes, templates, alerts, and replay saves across devices.'
            )}
          </p>

          <label className="of-auth-field">
            <span>{t('用户名', 'Username')}</span>
            <div className="of-auth-input-wrap">
              <User size={14} />
              <input
                type="text"
                name="username"
                autoComplete="username"
                placeholder={t('2~24 位中英文、数字、_ 或 -', '2–24 letters, digits, _ or -')}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={submitting}
                autoFocus
                data-testid="auth-username-input"
              />
            </div>
          </label>

          <label className="of-auth-field">
            <span>{t('密码', 'Password')}</span>
            <div className="of-auth-input-wrap">
              <Lock size={14} />
              <input
                type="password"
                name="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={t('至少 6 位字符', 'At least 6 characters')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                data-testid="auth-password-input"
              />
            </div>
          </label>

          {mode === 'register' && (
            <label className="of-auth-field">
              <span>{t('确认密码', 'Confirm Password')}</span>
              <div className="of-auth-input-wrap">
                <Lock size={14} />
                <input
                  type="password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  placeholder={t('再次输入密码', 'Re-enter password')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={submitting}
                  data-testid="auth-confirm-input"
                />
              </div>
            </label>
          )}

          {error && (
            <div className="of-auth-error" data-testid="auth-error">
              {error}
            </div>
          )}

          <div className="of-auth-actions">
            <button
              type="button"
              className="of-chip"
              onClick={() => {
                if (!submitting) onClose();
              }}
              disabled={submitting}
            >
              {t('先以访客看盘', 'Continue as Guest')}
            </button>
            <button
              type="submit"
              className="of-auth-submit-btn"
              disabled={submitting}
              data-testid="auth-submit-btn"
            >
              {submitting
                ? t('提交中...', 'Submitting...')
                : mode === 'login'
                  ? t('登录并同步', 'Sign In & Sync')
                  : t('注册并登录', 'Create & Sign In')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
