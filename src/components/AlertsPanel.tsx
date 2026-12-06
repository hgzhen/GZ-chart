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
import { toFullTvSymbol, tvPriceBus } from '../chart/tradingViewProvider';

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
  const n = toFullTvSymbol(sym);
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
    s.startsWith('ICMARKETS:') &&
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
  const [formSymbol, setFormSymbol] = useState(() => toFullTvSymbol(activeSymbol));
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
    if (toFullTvSymbol(formSymbol) === toFullTvSymbol(activeSymbol) && lastPrice !== undefined) {
      setFormRefPrice(lastPrice);
    }
  }, [formOpen, formSymbol, activeSymbol, lastPrice]);

  const openCreateForm = useCallback(
    (draft?: { symbol?: string; price?: number }) => {
      const sym = toFullTvSymbol(draft?.symbol || activeSymbol);
      const curPrice =
        sym === toFullTvSymbol(activeSymbol) &&
        lastPrice !== undefined &&
        Number.isFinite(lastPrice)
          ? lastPrice
          : tvPriceBus.getLatestPrice(sym);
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
      toFullTvSymbol(alert.symbol) === toFullTvSymbol(activeSymbol) && lastPrice !== undefined
        ? lastPrice
        : tvPriceBus.getLatestPrice(alert.symbol);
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
      const full = toFullTvSymbol(pickedSym);
      setFormSymbol(full);
      setFormError(null);
      const cachedPrice =
        full === toFullTvSymbol(activeSymbol) && lastPrice !== undefined
          ? lastPrice
          : tvPriceBus.getLatestPrice(full);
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
          tvPriceBus.emit(full, lp);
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
      setFormError('请输入有效的目标价格');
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
              ? 'VPS 微信推送尚未配置完整（请在 .env 填入微信测试号参数）'
              : !backendStatus.userMonitored
                ? 'VPS 微信监控已启用（当前账号不在 WECHAT_ALERT_USER 监听名单）'
                : `VPS 24h 微信监控在线 · 冷却 ${backendStatus.cooldownSec}s`}
          </span>
        </div>
      )}

      {env.supported && env.permission !== 'granted' && (
        <div className="of-alerts-perm-bar" data-testid="alerts-perm-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <Bell size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {env.permission === 'denied'
                ? '浏览器桌面通知已被拦截，请在地址栏设置允许'
                : '桌面通知尚未授权'}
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
              允许通知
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
          <span>警报</span>
          <span className="of-chip-count of-mono">{alerts.length}</span>
        </button>
        <button
          type="button"
          data-testid="alerts-tab-logs"
          className={`of-alerts-tab ${tab === 'logs' ? 'active' : ''}`}
          onClick={() => setTab('logs')}
        >
          <span>警报日志</span>
          {logs.length > 0 && <span className="of-chip-count of-mono">{logs.length}</span>}
        </button>
      </div>

      {tab === 'alerts' && (
        <>
          <div className="of-alerts-filter-row">
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'all', label: '全部', count: alerts.length },
                  { id: 'active', label: '运行中', count: activeCount },
                  { id: 'stopped', label: '已停止', count: stoppedCount },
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
                清除已触发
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
                <span>{editingId ? '编辑警报' : '创建价格警报'}</span>
                <button
                  type="button"
                  className="of-ws-icon-btn"
                  onClick={() => setFormOpen(false)}
                  title="取消"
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
                      现价 {formatAlertPrice(formRefPrice)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="of-btn of-btn-xs"
                  data-testid="alert-form-pick-symbol"
                  onClick={handlePickSymbolForForm}
                >
                  更换标的
                </button>
              </div>

              <div className="of-alerts-form-grid">
                <label className="of-alerts-field">
                  <span>触发条件</span>
                  <select
                    className="of-input"
                    data-testid="alert-form-condition"
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value as AlertCondition)}
                  >
                    {(Object.keys(CONDITION_LABELS) as AlertCondition[]).map((c) => (
                      <option key={c} value={c}>
                        {CONDITION_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="of-alerts-field">
                  <span>目标价格</span>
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
                    placeholder="输入价格..."
                  />
                </label>
              </div>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[
                  { label: '-1%', pct: -0.01 },
                  { label: '-0.5%', pct: -0.005 },
                  { label: '现价', pct: 0 },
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
                <span style={{ fontSize: 11, color: 'var(--of-text-muted)' }}>触发频率</span>
                <div className="of-rp-seg">
                  <button
                    type="button"
                    data-testid="alert-form-freq-once"
                    className={formFrequency === 'once' ? 'active' : ''}
                    onClick={() => setFormFrequency('once')}
                  >
                    仅一次
                  </button>
                  <button
                    type="button"
                    data-testid="alert-form-freq-every"
                    className={formFrequency === 'every_time' ? 'active' : ''}
                    onClick={() => setFormFrequency('every_time')}
                  >
                    每次
                  </button>
                </div>
              </div>

              <label className="of-alerts-field">
                <span>警报名称（可选）</span>
                <input
                  className="of-input"
                  data-testid="alert-form-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="留空则默认显示「标的 穿过 价格」"
                />
              </label>

              <label className="of-alerts-field">
                <span>通知消息（可选）</span>
                <input
                  className="of-input"
                  data-testid="alert-form-message"
                  value={formMessage}
                  onChange={(e) => setFormMessage(e.target.value)}
                  placeholder="触发时展示的自定义提醒内容"
                />
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    checked={formNotifyBrowser}
                    onChange={(e) => setFormNotifyBrowser(e.target.checked)}
                  />
                  <span>桌面通知</span>
                </label>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    data-testid="alert-form-notify-wechat"
                    checked={formNotifyWechat}
                    onChange={(e) => setFormNotifyWechat(e.target.checked)}
                  />
                  <span>微信推送</span>
                </label>
                <label className="of-rp-check">
                  <input
                    type="checkbox"
                    checked={formSound}
                    onChange={(e) => setFormSound(e.target.checked)}
                  />
                  <span>提示音</span>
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
                  取消
                </button>
                <button
                  type="submit"
                  className="of-btn of-btn-primary of-btn-xs"
                  data-testid="alert-form-submit"
                >
                  {editingId ? '保存修改' : '创建警报'}
                </button>
              </div>
            </form>
          )}

          <div className="of-alerts-list" data-testid="alerts-list">
            {visibleAlerts.length === 0 ? (
              <div className="of-watch-empty" data-testid="alerts-empty-state">
                <div>
                  {alerts.length === 0
                    ? '暂无价格警报，点击下方按钮设置盯盘提醒。'
                    : '当前状态筛选下暂无警报。'}
                </div>
                {alerts.length === 0 && !formOpen && (
                  <div style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="of-btn of-btn-primary of-btn-xs"
                        data-testid="alerts-empty-create-btn"
                        onClick={() => openCreateForm()}
                      >
                        <Plus size={12} /> 创建警报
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
                          title={alert.status === 'active' ? '暂停警报' : '重启警报'}
                          onClick={() => toggleAlertStatus(alert.id)}
                        >
                          {alert.status === 'active' ? <Pause size={11} /> : <Play size={11} />}
                        </button>
                        <button
                          type="button"
                          className="of-watch-group-action"
                          data-testid={`alert-edit-${alert.id}`}
                          title="编辑警报"
                          onClick={() => openEditForm(alert)}
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          className="of-watch-group-action danger"
                          data-testid={`alert-delete-${alert.id}`}
                          title="删除警报"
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
                        {STATUS_LABELS[alert.status]}
                      </span>
                      {alert.notifyWechat !== false && (
                        <>
                          <span className="of-alerts-dot">•</span>
                          <span style={{ color: '#089981', fontWeight: 500 }}>微信</span>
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
              触发历史 ({logs.length})
            </span>
            {logs.length > 0 && (
              <button
                type="button"
                className="of-rp-link"
                data-testid="alerts-clear-logs-btn"
                onClick={clearAlertLogs}
              >
                清空日志
              </button>
            )}
          </div>

          <div className="of-alerts-list" data-testid="alerts-logs-list">
            {logs.length === 0 ? (
              <div className="of-watch-empty">暂无警报触发记录</div>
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
                      触发价 {formatAlertPrice(log.triggeredPrice)}
                    </span>
                  </div>
                  <div className="of-alerts-row-meta">
                    <AlertSymbolIcon symbol={log.symbol} display={log.display} />
                    <span className="of-alerts-meta-sym">{log.display}</span>
                    <span className="of-alerts-dot">•</span>
                    <span className="of-alerts-status status-triggered">已触发</span>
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
              title="关闭提示"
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
