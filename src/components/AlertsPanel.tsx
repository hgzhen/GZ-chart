import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import {
  getNotificationEnvStatus,
  requestBrowserNotificationPermission,
  useAlertToasts,
  dismissAlertToast,
  type NotificationEnvStatus,
} from '../chart/alertNotifications';
import {
  CONDITION_LABELS,
  STATUS_LABELS,
  formatAlertPrice,
  formatAlertTimestamp,
  formatAlertTitle,
  useAlerts,
  type AlertCondition,
  type AlertFrequency,
  type PriceAlert,
} from '../chart/alertStore';
import { toFullSymbol, marketPriceBus } from '../chart/marketProvider';
import { useLocale } from '../i18n';

const COND_LABEL_EN: Record<AlertCondition, string> = {
  crossing: 'Crossing',
  crossing_up: 'Crossing Up',
  crossing_down: 'Crossing Down',
  greater_than: 'Greater Than',
  less_than: 'Less Than',
};

const STATUS_LABEL_EN: Record<PriceAlert['status'], string> = {
  active: 'Active',
  paused: 'Paused',
  triggered: 'Triggered',
};

export interface AlertCreateDraft {
  seq: number;
  symbol?: string;
  price?: number;
}

interface AlertsPanelProps {
  activeSymbol: string;
  lastPrice?: number;
  createTriggerSeq: number;
  externalDraft?: AlertCreateDraft | null;
  onSelectSymbol: (symbol: string) => void;
  onPickSymbol: (onPicked: (symbol: string) => void) => void;
}

interface BackendAlertStatus {
  running: boolean;
  wechatConfigured: boolean;
  wechatPushReady: boolean;
  userMonitored: boolean;
  cooldownSec: number;
  dailyCheckEnabled: boolean;
  dailyCheckTime: string;
  activeAlerts: number;
}

function getDisplayFromSymbol(sym: string): string {
  const n = toFullSymbol(sym);
  const idx = n.indexOf(':');
  return idx !== -1 ? n.slice(idx + 1) : n;
}

function formatInputPrice(p?: number): string {
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) return '';
  if (p < 2) return String(Number(p.toFixed(5)));
  if (p < 50) return String(Number(p.toFixed(4)));
  return String(Number(p.toFixed(2)));
}

function AlertSymbolIcon({ symbol, display }: { symbol: string; display: string }) {
  const d = display.toUpperCase();
  const s = symbol.toUpperCase();

  if (d.includes('USTEC') || d.includes('NAS100') || d.includes('US100')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--index" title={display}>
        100
      </span>
    );
  }
  if (d.includes('US30')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--index" title={display}>
        30
      </span>
    );
  }
  if (d.includes('US500') || d.includes('SPX')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--index" title={display}>
        500
      </span>
    );
  }
  if (d.startsWith('XAU') || d.startsWith('PAXG') || d.startsWith('XAUT')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--gold" title={display}>
        Au
      </span>
    );
  }
  if (d.startsWith('XAG')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--silver" title={display}>
        Ag
      </span>
    );
  }
  if (d.startsWith('BTC')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--btc" title={display}>
        ₿
      </span>
    );
  }
  if (d.startsWith('ETH')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--eth" title={display}>
        Ξ
      </span>
    );
  }
  if (d.startsWith('SOL')) {
    return (
      <span className="of-alerts-icon of-alerts-icon--sol" title={display}>
        S
      </span>
    );
  }
  if (
    !s.startsWith('BINANCE:') &&
    /^[A-Z]{6}$/.test(d) &&
    !d.startsWith('XTI') &&
    !d.startsWith('XBR') &&
    !d.startsWith('XNG')
  ) {
    return (
      <span className="of-alerts-icon of-alerts-icon--fx" title={display}>
        {d.slice(0, 2)}
      </span>
    );
  }

  return (
    <span className="of-alerts-icon of-alerts-icon--generic" title={display}>
      {d.slice(0, 2)}
    </span>
  );
}

export function AlertsPanel({
  activeSymbol,
  lastPrice,
  createTriggerSeq,
  externalDraft = null,
  onSelectSymbol,
  onPickSymbol,
}: AlertsPanelProps) {
  const { t, tf } = useLocale();
  const {
    alerts,
    logs,
    createAlert,
    updateAlert,
    toggleAlertStatus,
    removeAlert,
    clearTriggeredAlerts,
    clearAlertLogs,
  } = useAlerts();

  const [tab, setTab] = useState<'alerts' | 'logs'>('alerts');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'stopped'>('all');
  const [env, setEnv] = useState<NotificationEnvStatus>(() => getNotificationEnvStatus());

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formSymbol, setFormSymbol] = useState(() => toFullSymbol(activeSymbol));
  const [formCondition, setFormCondition] = useState<AlertCondition>('crossing');
  const [formPrice, setFormPrice] = useState(() => formatInputPrice(lastPrice));
  const [formFrequency, setFormFrequency] = useState<AlertFrequency>('once');
  const [formName, setFormName] = useState('');
  const [formMessage, setFormMessage] = useState('');
  const [formNotifyBrowser, setFormNotifyBrowser] = useState(true);
  const [formNotifyWechat, setFormNotifyWechat] = useState(true);
  const [formSound, setFormSound] = useState(true);
  const [formRefPrice, setFormRefPrice] = useState<number | undefined>(lastPrice);
  const [formError, setFormError] = useState<string | null>(null);
  const [backendStatus, setBackendStatus] = useState<BackendAlertStatus | null>(null);

  const prevSeqRef = useRef(createTriggerSeq);
  const prevExternalSeqRef = useRef(0);
  const priceInputRef = useRef<HTMLInputElement | null>(null);

  const refreshEnv = useCallback(() => {
    setEnv(getNotificationEnvStatus());
  }, []);

  const refreshBackendStatus = useCallback(() => {
    void fetch('/api/alerts/status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: BackendAlertStatus | null) => {
        if (data && typeof data === 'object') {
          setBackendStatus(data);
        } else {
          setBackendStatus(null);
        }
      })
      .catch(() => {
        // ignore unauthenticated or offline status check
      });
  }, []);

  useEffect(() => {
    refreshEnv();
    refreshBackendStatus();
    const onFocusOrVis = () => refreshEnv();
    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    return () => {
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
    };
  }, [refreshEnv, refreshBackendStatus]);

  // Keep reference price synced while form is open for active symbol
  useEffect(() => {
    if (!formOpen) return;
    if (toFullSymbol(formSymbol) === toFullSymbol(activeSymbol) && lastPrice !== undefined) {
      setFormRefPrice(lastPrice);
    }
  }, [formOpen, formSymbol, activeSymbol, lastPrice]);

  const openCreateForm = useCallback(
    (draft?: { symbol?: string; price?: number }) => {
      const sym = toFullSymbol(draft?.symbol || activeSymbol);
      const curPrice =
        sym === toFullSymbol(activeSymbol) &&
        lastPrice !== undefined &&
        Number.isFinite(lastPrice)
          ? lastPrice
          : marketPriceBus.getLatestPrice(sym);
      const prefillPrice =
        draft?.price !== undefined && Number.isFinite(draft.price) && draft.price > 0
          ? draft.price
          : curPrice;

      setTab('alerts');
      setEditingId(null);
      setFormSymbol(sym);
      setFormCondition('crossing');
      setFormPrice(formatInputPrice(prefillPrice));
      setFormRefPrice(curPrice);
      setFormFrequency('once');
      setFormName('');
      setFormMessage('');
      setFormNotifyBrowser(true);
      setFormNotifyWechat(true);
      setFormSound(true);
      setFormError(null);
      setFormOpen(true);

      window.setTimeout(() => {
        priceInputRef.current?.focus();
      }, 0);
    },
    [activeSymbol, lastPrice]
  );

  const openEditForm = (alert: PriceAlert) => {
    const curPrice =
      toFullSymbol(alert.symbol) === toFullSymbol(activeSymbol) && lastPrice !== undefined
        ? lastPrice
        : marketPriceBus.getLatestPrice(alert.symbol);
    setEditingId(alert.id);
    setFormSymbol(alert.symbol);
    setFormCondition(alert.condition);
    setFormPrice(String(alert.targetPrice));
    setFormRefPrice(curPrice);
    setFormFrequency(alert.frequency);
    setFormName(alert.name || '');
    setFormMessage(alert.message || '');
    setFormNotifyBrowser(alert.notifyBrowser);
    setFormNotifyWechat(alert.notifyWechat !== false);
    setFormSound(alert.sound);
    setFormError(null);
    setFormOpen(true);
  };

  useEffect(() => {
    if (createTriggerSeq > prevSeqRef.current) {
      prevSeqRef.current = createTriggerSeq;
      openCreateForm();
    }
  }, [createTriggerSeq, openCreateForm]);

  useEffect(() => {
    if (externalDraft && externalDraft.seq > prevExternalSeqRef.current) {
      prevExternalSeqRef.current = externalDraft.seq;
      openCreateForm({ symbol: externalDraft.symbol, price: externalDraft.price });
    }
  }, [externalDraft, openCreateForm]);

  const handlePickSymbolForForm = () => {
    onPickSymbol(async (pickedSym) => {
      const full = toFullSymbol(pickedSym);
      setFormSymbol(full);
      setFormError(null);
      const cachedPrice =
        full === toFullSymbol(activeSymbol) && lastPrice !== undefined
          ? lastPrice
          : marketPriceBus.getLatestPrice(full);
      if (cachedPrice !== undefined) {
        setFormRefPrice(cachedPrice);
        if (!editingId) setFormPrice(formatInputPrice(cachedPrice));
        return;
      }
      try {
        const res = await fetch(`/api/market/quotes?symbols=${encodeURIComponent(full)}`);
        if (!res.ok) return;
        const json = (await res.json()) as { quotes?: Record<string, { lp?: number }> };
        const lp = json.quotes?.[full]?.lp;
        if (typeof lp === 'number' && Number.isFinite(lp)) {
          marketPriceBus.emit(full, lp);
          setFormRefPrice(lp);
          if (!editingId) setFormPrice(formatInputPrice(lp));
        }
      } catch {
        // leave current input intact if quote fetch fails
      }
    });
  };

  const applyPriceOffset = (pct: number) => {
    const base =
      formRefPrice !== undefined && Number.isFinite(formRefPrice)
        ? formRefPrice
        : Number(formPrice);
    if (!Number.isFinite(base) || base <= 0) return;
    const next = base * (1 + pct);
    setFormPrice(formatInputPrice(next));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const numPrice = Number(formPrice.replace(/,/g, '').trim());
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      setFormError(t('请输入有效的目标价格', 'Enter a valid target price'));
      return;
    }

    if (formNotifyBrowser && getNotificationEnvStatus().permission === 'default') {
      await requestBrowserNotificationPermission();
      refreshEnv();
    }

    if (editingId) {
      updateAlert(editingId, {
        symbol: formSymbol,
        condition: formCondition,
        targetPrice: numPrice,
        frequency: formFrequency,
        name: formName.trim() || undefined,
        message: formMessage.trim() || undefined,
        notifyBrowser: formNotifyBrowser,
        notifyWechat: formNotifyWechat,
        sound: formSound,
      });
    } else {
      createAlert({
        symbol: formSymbol,
        condition: formCondition,
        targetPrice: numPrice,
        frequency: formFrequency,
        name: formName.trim() || undefined,
        message: formMessage.trim() || undefined,
        notifyBrowser: formNotifyBrowser,
        notifyWechat: formNotifyWechat,
        sound: formSound,
        currentPrice: formRefPrice,
      });
    }

    setFormOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const activeCount = alerts.filter((a) => a.status === 'active').length;
  const triggeredCount = alerts.filter((a) => a.status === 'triggered').length;
  const stoppedCount = alerts.length - activeCount;

  const visibleAlerts = alerts.filter((a) => {
    if (statusFilter === 'active') return a.status === 'active';
    if (statusFilter === 'stopped') return a.status === 'triggered' || a.status === 'paused';
    return true;
  });

  return (
    <div className="of-alerts-root" data-testid="alerts-panel">
      {backendStatus?.running && (
        <div
          className="of-alerts-perm-bar"
          data-testid="alerts-wechat-status"
          style={
            backendStatus.wechatPushReady && backendStatus.userMonitored
              ? {
                  borderColor: 'rgba(8, 153, 129, 0.35)',
                  background: 'rgba(8, 153, 129, 0.1)',
                }
              : undefined
          }
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {!backendStatus.wechatPushReady
              ? t('VPS 微信推送尚未配置完整（请在 .env 填入微信测试号参数）', 'Server WeChat push not configured (.env)')
              : !backendStatus.userMonitored
                ? t('VPS 微信监控已启用（当前账号不在 WECHAT_ALERT_USER 监听名单）', 'Server WeChat monitor active (account not in WECHAT_ALERT_USER)')
                : tf('VPS 24h 微信监控在线 · 冷却 {s}s', 'Server 24/7 alert monitor online · cooldown {s}s', { s: backendStatus.cooldownSec })}
          </span>
        </div>
      )}

      {env.supported && env.permission !== 'granted' && (
        <div className="of-alerts-perm-bar" data-testid="alerts-perm-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <Bell size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {env.permission === 'denied'
                ? t('浏览器桌面通知已被拦截，请在地址栏设置允许', 'Browser notifications blocked — allow in address bar')
                : t('桌面通知尚未授权', 'Desktop notifications not enabled')}
            </span>
          </div>
          {env.permission === 'default' && (
            <button
              type="button"
              className="of-btn of-btn-xs"
              data-testid="alerts-enable-perm-btn"
              onClick={() => {
                void requestBrowserNotificationPermission().then(() => refreshEnv());
              }}
            >
              {t('允许通知', 'Enable')}
            </button>
          )}
        </div>
      )}

      <div className="of-alerts-tabs">
        <button
          type="button"
          data-testid="alerts-tab-rules"
          className={`of-alerts-tab ${tab === 'alerts' ? 'active' : ''}`}
          onClick={() => setTab('alerts')}
        >
          <span>{t('警报', 'Alerts')}</span>
          <span className="of-chip-count of-mono">{alerts.length}</span>
        </button>
        <button
          type="button"
          data-testid="alerts-tab-logs"
          className={`of-alerts-tab ${tab === 'logs' ? 'active' : ''}`}
          onClick={() => setTab('logs')}
        >
          <span>{t('警报日志', 'Alert Log')}</span>
          {logs.length > 0 && <span className="of-chip-count of-mono">{logs.length}</span>}
        </button>
      </div>

      {tab === 'alerts' && (
        <>
          <div className="of-alerts-filter-row">
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: t('全部', 'All'), count: alerts.length },
                  { id: 'active', label: t('运行中', 'Active'), count: activeCount },
                  { id: 'stopped', label: t('已停止', 'Stopped'), count: stoppedCount },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`alerts-filter-${f.id}`}
                  className={`of-chip of-chip-sm ${statusFilter === f.id ? 'active' : ''}`}
                  onClick={() => setStatusFilter(f.id)}
                >
                  <span>{f.label}</span>
                  <span className="of-chip-count of-mono">{f.count}</span>
                </button>
              ))}
            </div>
            {triggeredCount > 0 && (
              <button
                type="button"
                className="of-rp-link"
                data-testid="alerts-clear-triggered-btn"
                onClick={clearTriggeredAlerts}
              >
                {t('清除已触发', 'Clear Triggered')}
              </button>
            )}
          </div>

          {formOpen && (
            <form
              className="of-alerts-form"
              data-testid="alerts-form"
              onSubmit={(e) => void handleSubmitForm(e)}
            >
              <div className="of-alerts-form-head">
                <span>{editingId ? t('编辑警报', 'Edit Alert') : t('创建价格警报', 'Create Price Alert')}</span>
                <button
                  type="button"
                  className="of-ws-icon-btn"
                  onClick={() => setFormOpen(false)}
                  title={t('取消', 'Cancel')}
                >
                  <X size={13} />
                </button>
              </div>

              <div className="of-alerts-symbol-pick">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <AlertSymbolIcon
                    symbol={formSymbol}
                    display={getDisplayFromSymbol(formSymbol)}
                  />
                  <span className="of-mono" style={{ fontWeight: 600, fontSize: 12 }}>
                    {getDisplayFromSymbol(formSymbol)}
                  </span>
                  {formRefPrice !== undefined && (
                    <span className="of-mono" style={{ fontSize: 11, color: 'var(--of-text-muted)' }}>
                      {t('现价', 'Last')} {formatAlertPrice(formRefPrice)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="of-btn of-btn-xs"
                  data-testid="alert-form-pick-symbol"
                  onClick={handlePickSymbolForForm}
                >
                  {t('更换标的', 'Change')}
                </button>
              </div>

              <div className="of-alerts-form-grid">
                <label className="of-alerts-field">
                  <span>{t('触发条件', 'Condition')}</span>
                  <select
                    className="of-input"
                    data-testid="alert-form-condition"
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value as AlertCondition)}
                  >
                    {(Object.keys(CONDITION_LABELS) as AlertCondition[]).map((c) => (
                      <option key={c} value={c}>
                        {t(CONDITION_LABELS[c], COND_LABEL_EN[c])}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="of-alerts-field">
                  <span>{t('目标价格', 'Target Price')}</span>
                  <input
                    ref={priceInputRef}
                    className="of-input of-mono"
                    data-testid="alert-form-price"
                    type="number"
                    step="any"
                    value={formPrice}
                    onChange={(e) => {
                      setFormError(null);
                      setFormPrice(e.target.value);
                    }}
                    placeholder={t('输入价格...', 'Enter price...')}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[
                  { label: '-1%', pct: -0.01 },
                  { label: '-0.5%', pct: -0.005 },
                  { label: t('现价', 'Last'), pct: 0 },
                  { label: '+0.5%', pct: 0.005 },
                  { label: '+1%', pct: 0.01 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="of-rb-chip of-mono"
                    onClick={() => applyPriceOffset(preset.pct)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="of-alerts-freq-row">
                <span style={{ fontSize: 11, color: 'var(--of-text-muted)' }}>{t('触发频率', 'Frequency')}</span>
                <div className="of-rp-seg">
                  <button
                    type="button"
                    data-testid="alert-form-freq-once"
                    className={formFrequency === 'once' ? 'active' : ''}
                    onClick={() => setFormFrequency('once')}
                  >
                    {t('仅一次', 'Once')}
                  </button>
                  <button
                    type="button"
                    data-testid="alert-form-freq-every"
                    className={formFrequency === 'every_time' ? 'active' : ''}
                    onClick={() => setFormFrequency('every_time')}
                  >
                    {t('每次', 'Every Time')}
                  </button>
                </div>
              </div>

              <label className="of-alerts-field">
                <span>{t('警报名称（可选）', 'Alert Name (optional)')}</span>
                <input
                  className="of-input"
                  data-testid="alert-form-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder={t('留空则默认显示「标的 穿过 价格」', 'Defaults to "Symbol condition price"')}
                />
              </label>

              <label className="of-alerts-field">
                <span>{t('通知消息（可选）', 'Message (optional)')}</span>
                <input
                  className="of-input"
                  data-testid="alert-form-message"
                  value={formMessage}
                  onChange={(e) => setFormMessage(e.target.value)}
                  placeholder={t('触发时展示的自定义提醒内容', 'Custom notification text')}
                />
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    checked={formNotifyBrowser}
                    onChange={(e) => setFormNotifyBrowser(e.target.checked)}
                  />
                  <span>{t('桌面通知', 'Browser')}</span>
                </label>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    data-testid="alert-form-notify-wechat"
                    checked={formNotifyWechat}
                    onChange={(e) => setFormNotifyWechat(e.target.checked)}
                  />
                  <span>{t('微信推送', 'WeChat')}</span>
                </label>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    checked={formSound}
                    onChange={(e) => setFormSound(e.target.checked)}
                  />
                  <span>{t('提示音', 'Sound')}</span>
                </label>
              </div>

              {formError && (
                <div style={{ fontSize: 11, color: 'var(--of-down)' }}>{formError}</div>
              )}

              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 2 }}>
                <button
                  type="button"
                  className="of-btn of-btn-xs"
                  onClick={() => setFormOpen(false)}
                >
                  {t('取消', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="of-btn of-btn-primary of-btn-xs"
                  data-testid="alert-form-submit"
                >
                  {editingId ? t('保存修改', 'Save') : t('创建警报', 'Create Alert')}
                </button>
              </div>
            </form>
          )}

          <div className="of-alerts-list" data-testid="alerts-list">
            {visibleAlerts.length === 0 ? (
              <div className="of-watch-empty" data-testid="alerts-empty-state">
                <div>
                  {alerts.length === 0
                    ? t('暂无价格警报，点击下方按钮设置盯盘提醒。', 'No price alerts yet. Create one below.')
                    : t('当前状态筛选下暂无警报。', 'No alerts match this filter.')}
                </div>
                {alerts.length === 0 && !formOpen && (
                  <div style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="of-btn of-btn-primary of-btn-xs"
                        data-testid="alerts-empty-create-btn"
                        onClick={() => openCreateForm()}
                      >
                        <Plus size={12} /> {t('创建警报', 'Create Alert')}
                      </button>
                  </div>
                )}
              </div>
            ) : (
              visibleAlerts.map((alert) => {
                const title = formatAlertTitle(alert);
                const ts = formatAlertTimestamp(alert.triggeredAt || alert.createdAt);
                return (
                  <div
                    key={alert.id}
                    data-testid={`alert-row-${alert.id}`}
                    className="of-alerts-row"
                    onClick={() => onSelectSymbol(alert.symbol)}
                  >
                    <div className="of-alerts-row-top">
                      <span className="of-alerts-row-title">{title}</span>
                      <div
                        className="of-alerts-row-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="of-watch-group-action"
                          data-testid={`alert-toggle-${alert.id}`}
                          title={alert.status === 'active' ? t('暂停警报', 'Pause') : t('重启警报', 'Resume')}
                          onClick={() => toggleAlertStatus(alert.id)}
                        >
                          {alert.status === 'active' ? <Pause size={11} /> : <Play size={11} />}
                        </button>
                        <button
                          type="button"
                          className="of-watch-group-action"
                          data-testid={`alert-edit-${alert.id}`}
                          title={t('编辑警报', 'Edit')}
                          onClick={() => openEditForm(alert)}
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          className="of-watch-group-action danger"
                          data-testid={`alert-delete-${alert.id}`}
                          title={t('删除警报', 'Delete')}
                          onClick={() => removeAlert(alert.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>

                    <div className="of-alerts-row-meta">
                      <AlertSymbolIcon symbol={alert.symbol} display={alert.display} />
                      <span className="of-alerts-meta-sym">{alert.display}</span>
                      <span className="of-alerts-dot">•</span>
                      <span className={`of-alerts-status status-${alert.status}`}>
                        {t(STATUS_LABELS[alert.status], STATUS_LABEL_EN[alert.status])}
                      </span>
                      {alert.notifyWechat !== false && (
                        <>
                          <span className="of-alerts-dot">•</span>
                          <span style={{ color: '#089981', fontWeight: 500 }}>{t('微信', 'WeChat')}</span>
                        </>
                      )}
                      <span className="of-alerts-dot">•</span>
                      <span className="of-alerts-time">{ts}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {tab === 'logs' && (
        <div className="of-alerts-logs-wrap">
          <div className="of-alerts-filter-row">
            <span style={{ fontSize: 11, color: 'var(--of-text-muted)' }}>
              {t('触发历史', 'History')} ({logs.length})
            </span>
            {logs.length > 0 && (
              <button
                type="button"
                className="of-rp-link"
                data-testid="alerts-clear-logs-btn"
                onClick={clearAlertLogs}
              >
                {t('清空日志', 'Clear Log')}
              </button>
            )}
          </div>

          <div className="of-alerts-list" data-testid="alerts-logs-list">
            {logs.length === 0 ? (
              <div className="of-watch-empty">{t('暂无警报触发记录', 'No triggered alerts yet')}</div>
            ) : (
              logs.map((log) => (
                <div
                  key={log.id}
                  data-testid={`alert-log-${log.id}`}
                  className="of-alerts-row"
                  onClick={() => onSelectSymbol(log.symbol)}
                >
                  <div className="of-alerts-row-top">
                    <span className="of-alerts-row-title">{log.title}</span>
                    <span className="of-alerts-log-price of-mono">
                      {t('触发价', 'At')} {formatAlertPrice(log.triggeredPrice)}
                    </span>
                  </div>
                  <div className="of-alerts-row-meta">
                    <AlertSymbolIcon symbol={log.symbol} display={log.display} />
                    <span className="of-alerts-meta-sym">{log.display}</span>
                    <span className="of-alerts-dot">•</span>
                    <span className="of-alerts-status status-triggered">{t('已触发', 'Triggered')}</span>
                    <span className="of-alerts-dot">•</span>
                    <span className="of-alerts-time">
                      {formatAlertTimestamp(log.triggeredAt)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AlertToastStack() {
  const { t } = useLocale();
  const { toasts } = useAlertToasts();
  if (toasts.length === 0) return null;

  return (
    <div className="of-toast-stack" data-testid="alert-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`of-toast tone-${toast.tone}`} role="status">
          <div className="of-toast-head">
            <span className="of-toast-title">{toast.title}</span>
            <button
              type="button"
              className="of-ws-icon-btn"
              onClick={() => dismissAlertToast(toast.id)}
              title={t('关闭提示', 'Dismiss')}
            >
              <X size={13} />
            </button>
          </div>
          <div className="of-toast-body">{toast.body}</div>
        </div>
      ))}
    </div>
  );
}
