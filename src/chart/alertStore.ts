import { useEffect, useMemo, useState } from 'react';
import { toFullSymbol, marketPriceBus } from './marketProvider';
import { notifySyncedStorageChange } from './cloudSync';
import {
  playAlertChime,
  pushAlertToast,
  sendBrowserNotification,
} from './alertNotifications';

export type AlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater_than'
  | 'less_than';

export type AlertFrequency = 'once' | 'every_time';
export type AlertStatus = 'active' | 'triggered' | 'paused';

export interface PriceAlert {
  id: string;
  symbol: string;
  display: string;
  condition: AlertCondition;
  targetPrice: number;
  frequency: AlertFrequency;
  status: AlertStatus;
  name?: string;
  message?: string;
  sound: boolean;
  notifyBrowser: boolean;
  notifyWechat: boolean;
  createdAt: number;
  triggeredAt?: number;
  triggeredPrice?: number;
  lastEvalPrice?: number;
  lastNotifiedAt?: number;
}

export interface AlertLogEntry {
  id: string;
  alertId: string;
  symbol: string;
  display: string;
  title: string;
  message: string;
  condition: AlertCondition;
  targetPrice: number;
  triggeredPrice: number;
  triggeredAt: number;
}

interface AlertStoreState {
  alerts: PriceAlert[];
  logs: AlertLogEntry[];
}

export const CONDITION_LABELS: Record<AlertCondition, string> = {
  crossing: '穿过',
  crossing_up: '上穿',
  crossing_down: '下穿',
  greater_than: '高于',
  less_than: '低于',
};

export const STATUS_LABELS: Record<AlertStatus, string> = {
  active: '运行中',
  triggered: '停止 — 已触发',
  paused: '已停止',
};

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const STORAGE_KEY = 'gzchart-alerts-v1';
const COOLDOWN_MS = 60_000;
const MAX_LOGS = 100;

export function formatAlertPrice(price: number): string {
  if (!Number.isFinite(price)) return '--';
  const abs = Math.abs(price);
  let maxFrac = 2;
  let minFrac = 2;
  if (abs > 0 && abs < 1) {
    minFrac = 4;
    maxFrac = 5;
  } else if (abs >= 1 && abs < 20) {
    minFrac = 2;
    maxFrac = 4;
  }
  return price.toLocaleString('en-US', {
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  });
}

export function formatAlertTitle(alert: Pick<PriceAlert, 'display' | 'condition' | 'targetPrice' | 'name'>): string {
  if (alert.name && alert.name.trim()) return alert.name.trim();
  return `${alert.display} ${CONDITION_LABELS[alert.condition]} ${formatAlertPrice(alert.targetPrice)}`;
}

export function formatAlertTimestamp(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '--';
  const wd = WEEKDAYS_ZH[d.getDay()];
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${wd} ${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function displayFromSymbol(fullSym: string): string {
  const idx = fullSym.indexOf(':');
  return idx !== -1 ? fullSym.slice(idx + 1) : fullSym;
}

function symbolsMatch(a: string, b: string): boolean {
  const na = toFullSymbol(a);
  const nb = toFullSymbol(b);
  if (na === nb) return true;
  if (!na.includes(':') || !nb.includes(':')) {
    return displayFromSymbol(na) === displayFromSymbol(nb);
  }
  return false;
}

function normalizeAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const symbol = typeof o.symbol === 'string' ? toFullSymbol(o.symbol) : '';
  const targetPrice = Number(o.targetPrice);
  if (!symbol || !Number.isFinite(targetPrice)) return null;

  const condition: AlertCondition =
    o.condition === 'crossing' ||
    o.condition === 'crossing_up' ||
    o.condition === 'crossing_down' ||
    o.condition === 'greater_than' ||
    o.condition === 'less_than'
      ? o.condition
      : 'crossing';

  const frequency: AlertFrequency =
    o.frequency === 'once' || o.frequency === 'every_time' ? o.frequency : 'once';

  const status: AlertStatus =
    o.status === 'active' || o.status === 'triggered' || o.status === 'paused'
      ? o.status
      : 'active';

  return {
    id:
      typeof o.id === 'string' && o.id
        ? o.id
        : `alt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    symbol,
    display:
      typeof o.display === 'string' && o.display ? o.display : displayFromSymbol(symbol),
    condition,
    targetPrice,
    frequency,
    status,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : undefined,
    message: typeof o.message === 'string' && o.message.trim() ? o.message.trim() : undefined,
    sound: o.sound !== false,
    notifyBrowser: o.notifyBrowser !== false,
    notifyWechat: o.notifyWechat !== false,
    createdAt: Number.isFinite(Number(o.createdAt)) ? Number(o.createdAt) : Date.now(),
    triggeredAt: Number.isFinite(Number(o.triggeredAt)) ? Number(o.triggeredAt) : undefined,
    triggeredPrice: Number.isFinite(Number(o.triggeredPrice))
      ? Number(o.triggeredPrice)
      : undefined,
    lastEvalPrice: Number.isFinite(Number(o.lastEvalPrice))
      ? Number(o.lastEvalPrice)
      : undefined,
    lastNotifiedAt: Number.isFinite(Number(o.lastNotifiedAt))
      ? Number(o.lastNotifiedAt)
      : undefined,
  };
}

function normalizeLog(raw: unknown): AlertLogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const symbol = typeof o.symbol === 'string' ? toFullSymbol(o.symbol) : '';
  const targetPrice = Number(o.targetPrice);
  const triggeredPrice = Number(o.triggeredPrice);
  if (!symbol || !Number.isFinite(targetPrice) || !Number.isFinite(triggeredPrice)) return null;

  const condition: AlertCondition =
    o.condition === 'crossing' ||
    o.condition === 'crossing_up' ||
    o.condition === 'crossing_down' ||
    o.condition === 'greater_than' ||
    o.condition === 'less_than'
      ? o.condition
      : 'crossing';

  return {
    id:
      typeof o.id === 'string' && o.id
        ? o.id
        : `alog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    alertId: typeof o.alertId === 'string' ? o.alertId : '',
    symbol,
    display:
      typeof o.display === 'string' && o.display ? o.display : displayFromSymbol(symbol),
    title: typeof o.title === 'string' ? o.title : `${displayFromSymbol(symbol)} ${CONDITION_LABELS[condition]} ${formatAlertPrice(targetPrice)}`,
    message: typeof o.message === 'string' ? o.message : '',
    condition,
    targetPrice,
    triggeredPrice,
    triggeredAt: Number.isFinite(Number(o.triggeredAt)) ? Number(o.triggeredAt) : Date.now(),
  };
}

function readAlertsFromStorage(): AlertStoreState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { alerts: [], logs: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { alerts: [], logs: [] };
    const obj = parsed as { alerts?: unknown; logs?: unknown };
    const alerts = (Array.isArray(obj.alerts) ? obj.alerts : [])
      .map(normalizeAlert)
      .filter((x): x is PriceAlert => x !== null);
    const logs = (Array.isArray(obj.logs) ? obj.logs : [])
      .map(normalizeLog)
      .filter((x): x is AlertLogEntry => x !== null)
      .slice(0, MAX_LOGS);
    return { alerts, logs };
  } catch {
    return { alerts: [], logs: [] };
  }
}

let memoryState: AlertStoreState | null = null;
const listeners = new Set<() => void>();
let backendSyncTimer: number | null = null;

function scheduleBackendAlertSync(next: AlertStoreState): void {
  if (typeof window === 'undefined') return;
  if (backendSyncTimer !== null) {
    window.clearTimeout(backendSyncTimer);
  }
  backendSyncTimer = window.setTimeout(() => {
    backendSyncTimer = null;
    void fetch('/api/alerts/sync', {
      method: 'PUT',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-GZ-Requested-With': '1',
      },
      body: JSON.stringify({
        alerts: next.alerts,
        logs: next.logs,
      }),
    }).catch(() => {
      // ignore if offline or unauthenticated
    });
  }, 350);
}

function getSnapshot(): AlertStoreState {
  if (memoryState === null) {
    memoryState = readAlertsFromStorage();
  }
  return memoryState;
}

function commitState(next: AlertStoreState): void {
  memoryState = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    notifySyncedStorageChange(STORAGE_KEY);
    scheduleBackendAlertSync(next);
  } catch {
    // ignore storage quota failure
  }
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  }
}

if (typeof window !== 'undefined') {
  const reloadAlerts = () => {
    memoryState = readAlertsFromStorage();
    for (const cb of listeners) {
      try {
        cb();
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) reloadAlerts();
  });
  window.addEventListener('gz:cloud-sync-applied', reloadAlerts);
}

export interface CreateAlertInput {
  symbol: string;
  condition: AlertCondition;
  targetPrice: number;
  frequency: AlertFrequency;
  name?: string;
  message?: string;
  sound?: boolean;
  notifyBrowser?: boolean;
  notifyWechat?: boolean;
  currentPrice?: number;
}

export function createAlert(input: CreateAlertInput): PriceAlert {
  const fullSym = toFullSymbol(input.symbol);
  const display = displayFromSymbol(fullSym);
  const seedPrice =
    input.currentPrice !== undefined && Number.isFinite(input.currentPrice)
      ? input.currentPrice
      : marketPriceBus.getLatestPrice(fullSym);

  const alert: PriceAlert = {
    id: `alt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    symbol: fullSym,
    display,
    condition: input.condition,
    targetPrice: input.targetPrice,
    frequency: input.frequency,
    status: 'active',
    name: input.name?.trim() || undefined,
    message: input.message?.trim() || undefined,
    sound: input.sound !== false,
    notifyBrowser: input.notifyBrowser !== false,
    notifyWechat: input.notifyWechat !== false,
    createdAt: Date.now(),
    lastEvalPrice: seedPrice,
  };

  const cur = getSnapshot();
  commitState({
    alerts: [alert, ...cur.alerts],
    logs: cur.logs,
  });

  if (
    (alert.condition === 'greater_than' || alert.condition === 'less_than') &&
    seedPrice !== undefined
  ) {
    queueMicrotask(() => {
      evaluatePriceForAlerts(fullSym, seedPrice);
    });
  }

  return alert;
}

export function updateAlert(
  id: string,
  patch: Partial<Omit<PriceAlert, 'id' | 'createdAt'>>
): void {
  const cur = getSnapshot();
  let changed = false;
  const nextAlerts = cur.alerts.map((a) => {
    if (a.id !== id) return a;
    changed = true;
    const nextSymbol = patch.symbol ? toFullSymbol(patch.symbol) : a.symbol;
    const resetEval =
      patch.symbol !== undefined ||
      patch.condition !== undefined ||
      patch.targetPrice !== undefined;
    return {
      ...a,
      ...patch,
      symbol: nextSymbol,
      display: displayFromSymbol(nextSymbol),
      lastEvalPrice: resetEval ? marketPriceBus.getLatestPrice(nextSymbol) : a.lastEvalPrice,
      lastNotifiedAt: resetEval ? undefined : a.lastNotifiedAt,
    };
  });
  if (!changed) return;
  commitState({ alerts: nextAlerts, logs: cur.logs });
}

export function toggleAlertStatus(id: string): void {
  const cur = getSnapshot();
  let reactivatedSym: string | null = null;
  let reactivatedCond: AlertCondition | null = null;
  const nextAlerts = cur.alerts.map((a) => {
    if (a.id !== id) return a;
    if (a.status === 'active') {
      return { ...a, status: 'paused' as const };
    }
    reactivatedSym = a.symbol;
    reactivatedCond = a.condition;
    return {
      ...a,
      status: 'active' as const,
      lastEvalPrice: marketPriceBus.getLatestPrice(a.symbol),
      lastNotifiedAt: undefined,
    };
  });
  commitState({ alerts: nextAlerts, logs: cur.logs });

  if (
    reactivatedSym &&
    (reactivatedCond === 'greater_than' || reactivatedCond === 'less_than')
  ) {
    const latest = marketPriceBus.getLatestPrice(reactivatedSym);
    if (latest !== undefined) {
      queueMicrotask(() => evaluatePriceForAlerts(reactivatedSym!, latest));
    }
  }
}

export function removeAlert(id: string): void {
  const cur = getSnapshot();
  const nextAlerts = cur.alerts.filter((a) => a.id !== id);
  if (nextAlerts.length === cur.alerts.length) return;
  commitState({ alerts: nextAlerts, logs: cur.logs });
}

export function clearTriggeredAlerts(): void {
  const cur = getSnapshot();
  const nextAlerts = cur.alerts.filter((a) => a.status !== 'triggered');
  if (nextAlerts.length === cur.alerts.length) return;
  commitState({ alerts: nextAlerts, logs: cur.logs });
}

export function clearAlertLogs(): void {
  const cur = getSnapshot();
  if (cur.logs.length === 0) return;
  commitState({ alerts: cur.alerts, logs: [] });
}

function isConditionMet(
  condition: AlertCondition,
  prevPrice: number | undefined,
  price: number,
  target: number
): boolean {
  if (!Number.isFinite(price) || !Number.isFinite(target)) return false;
  switch (condition) {
    case 'greater_than':
      return price > target;
    case 'less_than':
      return price < target;
    case 'crossing_up':
      return prevPrice !== undefined && prevPrice < target && price >= target;
    case 'crossing_down':
      return prevPrice !== undefined && prevPrice > target && price <= target;
    case 'crossing':
    default:
      if (prevPrice === undefined) return false;
      return (
        (prevPrice < target && price >= target) ||
        (prevPrice > target && price <= target) ||
        (prevPrice !== target && price === target)
      );
  }
}

export function evaluatePriceForAlerts(symbol: string, price: number): void {
  if (!Number.isFinite(price)) return;
  const cur = getSnapshot();
  if (cur.alerts.length === 0) return;

  const now = Date.now();
  let mutated = false;
  let shouldPersist = false;
  const newLogs: AlertLogEntry[] = [];
  const toNotify: Array<{
    title: string;
    body: string;
    sound: boolean;
    notifyBrowser: boolean;
    tag: string;
  }> = [];

  const nextAlerts = cur.alerts.map((alert) => {
    if (alert.status !== 'active' || !symbolsMatch(alert.symbol, symbol)) {
      return alert;
    }

    const prevPrice = alert.lastEvalPrice;
    const hit = isConditionMet(alert.condition, prevPrice, price, alert.targetPrice);

    if (!hit) {
      if (prevPrice === price) return alert;
      mutated = true;
      return { ...alert, lastEvalPrice: price };
    }

    // Cooldown guard for every_time alerts
    if (
      alert.frequency === 'every_time' &&
      alert.lastNotifiedAt !== undefined &&
      now - alert.lastNotifiedAt < COOLDOWN_MS
    ) {
      if (prevPrice === price) return alert;
      mutated = true;
      return { ...alert, lastEvalPrice: price };
    }

    mutated = true;
    shouldPersist = true;
    const title = formatAlertTitle(alert);
    const body =
      alert.message?.trim() ||
      `${alert.display} 当前价格 ${formatAlertPrice(price)}（目标 ${CONDITION_LABELS[alert.condition]} ${formatAlertPrice(alert.targetPrice)}）`;

    newLogs.push({
      id: `alog-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      alertId: alert.id,
      symbol: alert.symbol,
      display: alert.display,
      title,
      message: body,
      condition: alert.condition,
      targetPrice: alert.targetPrice,
      triggeredPrice: price,
      triggeredAt: now,
    });

    toNotify.push({
      title,
      body,
      sound: alert.sound,
      notifyBrowser: alert.notifyBrowser,
      tag: `gzchart-alert-${alert.id}`,
    });

    return {
      ...alert,
      status: alert.frequency === 'once' ? ('triggered' as const) : ('active' as const),
      triggeredAt: now,
      triggeredPrice: price,
      lastEvalPrice: price,
      lastNotifiedAt: now,
    };
  });

  if (!mutated) return;

  const nextState: AlertStoreState = {
    alerts: nextAlerts,
    logs: [...newLogs, ...cur.logs].slice(0, MAX_LOGS),
  };

  if (shouldPersist) {
    commitState(nextState);
  } else {
    memoryState = nextState;
    for (const cb of listeners) {
      try {
        cb();
      } catch {
        // ignore subscriber errors
      }
    }
  }

  for (const n of toNotify) {
    pushAlertToast({
      title: n.title,
      body: n.body,
      tone: 'warn',
    });
    if (n.notifyBrowser) {
      void sendBrowserNotification({
        title: n.title,
        body: n.body,
        tag: n.tag,
        sound: n.sound,
      });
    } else if (n.sound) {
      void playAlertChime();
    }
  }
}

export function useAlerts() {
  const [state, setState] = useState<AlertStoreState>(() => getSnapshot());

  useEffect(() => {
    const sync = () => setState(getSnapshot());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    alerts: state.alerts,
    logs: state.logs,
    createAlert,
    updateAlert,
    toggleAlertStatus,
    removeAlert,
    clearTriggeredAlerts,
    clearAlertLogs,
  };
}

/**
 * Mount once at the root App component so active price alerts evaluate continuously
 * both on active-chart WebSocket ticks and background quote polls.
 */
export function usePriceAlertEngine(): void {
  const { alerts } = useAlerts();

  useEffect(() => {
    return marketPriceBus.onPrice((sym, price) => {
      evaluatePriceForAlerts(sym, price);
    });
  }, []);

  const activeSymbolsCsv = useMemo(() => {
    const unique = [
      ...new Set(alerts.filter((a) => a.status === 'active').map((a) => a.symbol)),
    ];
    return unique.join(',');
  }, [alerts]);

  useEffect(() => {
    if (!activeSymbolsCsv) return;
    let alive = true;

    const pollQuotes = async () => {
      try {
        const res = await fetch(
          `/api/market/quotes?symbols=${encodeURIComponent(activeSymbolsCsv)}`
        );
        if (!res.ok || !alive) return;
        const json = (await res.json()) as {
          quotes?: Record<string, { lp?: number }>;
        };
        const qMap = json.quotes;
        if (!qMap || !alive) return;
        for (const [sym, q] of Object.entries(qMap)) {
          if (typeof q?.lp === 'number' && Number.isFinite(q.lp)) {
            marketPriceBus.emit(sym, q.lp);
            evaluatePriceForAlerts(sym, q.lp);
          }
        }
      } catch {
        // ignore transient network glitches
      }
    };

    void pollQuotes();
    const timer = window.setInterval(pollQuotes, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeSymbolsCsv]);
}
