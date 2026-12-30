import fs from 'node:fs';
import path from 'node:path';
import { computeUid, findUsernameByUid, getDataDir } from './auth.mjs';
import { isBinanceSymbol, watchBinanceQuotes } from './binance.mjs';
import { getCtraderStatus, watchCtraderQuotes } from './ctrader.mjs';
import { isTradingViewSymbol, watchTradingViewQuotes } from './tradingview.mjs';
import {
  applyServerAlertTriggerToSync,
  listSyncedUserIds,
  onSyncStateUpdated,
  readUserSyncedAlerts,
} from './syncStore.mjs';
import {
  buildChartJumpUrl,
  buildPriceAlertTemplateData,
  formatBeijingTime,
  getBeijingDateParts,
  getWechatConfig,
  getWechatStatus,
  sendWechatTemplateMessage,
} from './wechatNotify.mjs';

const MAX_LOGS = 100;
const HEALTH_INTERVAL_MS = 60_000;
const DAILY_CHECK_TICK_MS = 30_000;
const RUNTIME_FLUSH_DEBOUNCE_MS = 2000;

export const CONDITION_LABELS = {
  crossing: '穿过',
  crossing_up: '上穿',
  crossing_down: '下穿',
  greater_than: '高于',
  less_than: '低于',
};

function normalizeSymbol(symbol) {
  const s = String(symbol || '').trim().toUpperCase();
  if (!s) return '';
  return s.startsWith('TV:') ? s.slice(3) : s;
}

function displayFromSymbol(fullSym) {
  const idx = fullSym.indexOf(':');
  return idx !== -1 ? fullSym.slice(idx + 1) : fullSym;
}

function symbolsMatch(a, b) {
  const na = normalizeSymbol(a);
  const nb = normalizeSymbol(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (!na.includes(':') || !nb.includes(':')) {
    return displayFromSymbol(na) === displayFromSymbol(nb);
  }
  return false;
}

export function formatAlertPrice(price) {
  const num = Number(price);
  if (!Number.isFinite(num)) return '--';
  const abs = Math.abs(num);
  let minFrac = 2;
  let maxFrac = 2;
  if (abs > 0 && abs < 1) {
    minFrac = 4;
    maxFrac = 5;
  } else if (abs >= 1 && abs < 20) {
    minFrac = 2;
    maxFrac = 4;
  }
  return num.toLocaleString('en-US', {
    minimumFractionDigits: minFrac,
    maximumFractionDigits: maxFrac,
  });
}

function formatAlertTitle(alert) {
  if (alert.name && alert.name.trim()) return alert.name.trim();
  const label = CONDITION_LABELS[alert.condition] || alert.condition;
  return `${alert.display} ${label} ${formatAlertPrice(alert.targetPrice)}`;
}

function normalizeCondition(raw) {
  if (
    raw === 'crossing' ||
    raw === 'crossing_up' ||
    raw === 'crossing_down' ||
    raw === 'greater_than' ||
    raw === 'less_than'
  ) {
    return raw;
  }
  return 'crossing';
}

function normalizeAlert(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const symbol = normalizeSymbol(raw.symbol);
  const targetPrice = Number(raw.targetPrice);
  if (!symbol || !Number.isFinite(targetPrice)) return null;

  const condition = normalizeCondition(raw.condition);
  const frequency = raw.frequency === 'every_time' ? 'every_time' : 'once';
  const status =
    raw.status === 'active' || raw.status === 'triggered' || raw.status === 'paused'
      ? raw.status
      : 'active';

  return {
    id:
      typeof raw.id === 'string' && raw.id
        ? raw.id
        : `alt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    symbol,
    display:
      typeof raw.display === 'string' && raw.display
        ? raw.display
        : displayFromSymbol(symbol),
    condition,
    targetPrice,
    frequency,
    status,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : undefined,
    message: typeof raw.message === 'string' && raw.message.trim() ? raw.message.trim() : undefined,
    sound: raw.sound !== false,
    notifyBrowser: raw.notifyBrowser !== false,
    notifyWechat: raw.notifyWechat !== false,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    triggeredAt: Number.isFinite(Number(raw.triggeredAt)) ? Number(raw.triggeredAt) : undefined,
    triggeredPrice: Number.isFinite(Number(raw.triggeredPrice))
      ? Number(raw.triggeredPrice)
      : undefined,
    lastEvalPrice: Number.isFinite(Number(raw.lastEvalPrice))
      ? Number(raw.lastEvalPrice)
      : undefined,
    lastNotifiedAt: Number.isFinite(Number(raw.lastNotifiedAt))
      ? Number(raw.lastNotifiedAt)
      : undefined,
  };
}

export function isConditionMet(condition, prevPrice, price, target) {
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

export function getAlertEngineConfig() {
  const rawUsers = String(process.env.WECHAT_ALERT_USER || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedUids = rawUsers.length > 0 ? new Set(rawUsers.map((u) => computeUid(u))) : null;

  const rawCooldown = Number(process.env.WECHAT_ALERT_COOLDOWN_SEC ?? 300);
  const cooldownSec = Number.isFinite(rawCooldown) ? Math.max(10, Math.floor(rawCooldown)) : 300;

  const resetRequired =
    String(process.env.WECHAT_ALERT_RESET_REQUIRED ?? 'true').trim().toLowerCase() !== 'false';

  const dailyCheckEnabled =
    String(process.env.WECHAT_DAILY_CHECK_ENABLED ?? 'true').trim().toLowerCase() !== 'false';

  const rawTime = String(process.env.WECHAT_DAILY_CHECK_TIME || '09:00').trim();
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(rawTime);
  const dailyCheckTime = m
    ? `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`
    : '09:00';

  return {
    allowedUsers: rawUsers,
    allowedUids,
    cooldownSec,
    cooldownMs: cooldownSec * 1000,
    resetRequired,
    dailyCheckEnabled,
    dailyCheckTime,
  };
}

function getDirectAlertsDir() {
  const dir = path.join(getDataDir(), 'alerts-direct');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getDirectAlertsPath(uid) {
  return path.join(getDirectAlertsDir(), `${uid}.json`);
}

function getRuntimeFilePath() {
  return path.join(getDataDir(), 'alerts-runtime.json');
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function listDirectUserIds() {
  const dir = getDirectAlertsDir();
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && !f.includes('.tmp'))
      .map((f) => f.slice(0, -'.json'.length))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function loadMergedUserAlerts(uid) {
  const syncData = readUserSyncedAlerts(uid);
  const directData = readJsonSafe(getDirectAlertsPath(uid));

  let chosen = null;
  if (syncData && directData) {
    chosen =
      Number(directData.updatedAt || 0) >= Number(syncData.updatedAt || 0)
        ? directData
        : syncData;
  } else {
    chosen = directData || syncData;
  }

  if (!chosen) return [];
  const rawAlerts = Array.isArray(chosen.alerts) ? chosen.alerts : [];
  return rawAlerts.map(normalizeAlert).filter(Boolean);
}

function saveDirectAlertTrigger(uid, updatedAlert, logEntry) {
  const filePath = getDirectAlertsPath(uid);
  const existing = readJsonSafe(filePath);
  if (!existing || !Array.isArray(existing.alerts)) return false;

  let matched = false;
  const nextAlerts = existing.alerts.map((a) => {
    if (!a || a.id !== updatedAlert.id) return a;
    matched = true;
    return {
      ...a,
      status: updatedAlert.status ?? a.status,
      triggeredAt: updatedAlert.triggeredAt ?? a.triggeredAt,
      triggeredPrice: updatedAlert.triggeredPrice ?? a.triggeredPrice,
      lastEvalPrice: updatedAlert.lastEvalPrice ?? a.lastEvalPrice,
      lastNotifiedAt: updatedAlert.lastNotifiedAt ?? a.lastNotifiedAt,
    };
  });
  if (!matched) nextAlerts.unshift(updatedAlert);

  const prevLogs = Array.isArray(existing.logs) ? existing.logs : [];
  const nextLogs = logEntry
    ? [logEntry, ...prevLogs.filter((l) => l && l.id !== logEntry.id)].slice(0, MAX_LOGS)
    : prevLogs.slice(0, MAX_LOGS);

  writeJsonAtomic(filePath, {
    uid,
    updatedAt: Date.now(),
    alerts: nextAlerts,
    logs: nextLogs,
  });
  return true;
}

// Engine state
let running = false;
let unsubscribeSyncHook = null;
let healthTimer = null;
let dailyCheckTimer = null;
let runtimeFlushTimer = null;
let reconcilePromise = Promise.resolve();

/** @type {Map<string, any[]>} uid -> PriceAlert[] */
const userAlertsMap = new Map();
let runtimeState = {
  entries: {},
  conditionCooldowns: {},
  lastDailyCheckDate: '',
};

let binWatcher = null;
let binWatchedKey = '';
let binLastError = null;
let ctWatcher = null;
let ctWatchedKey = '';
let ctNeedsRetry = false;
let ctLastError = null;
let tvWatcher = null;
let tvWatchedKey = '';
let tvNeedsRetry = false;

function loadRuntimeState() {
  const parsed = readJsonSafe(getRuntimeFilePath());
  runtimeState = {
    entries: parsed?.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
    conditionCooldowns:
      parsed?.conditionCooldowns && typeof parsed.conditionCooldowns === 'object'
        ? parsed.conditionCooldowns
        : {},
    lastDailyCheckDate:
      typeof parsed?.lastDailyCheckDate === 'string' ? parsed.lastDailyCheckDate : '',
  };
}

function flushRuntimeStateNow() {
  if (runtimeFlushTimer !== null) {
    clearTimeout(runtimeFlushTimer);
    runtimeFlushTimer = null;
  }
  try {
    writeJsonAtomic(getRuntimeFilePath(), runtimeState);
  } catch {
    // ignore runtime persistence failure
  }
}

function scheduleRuntimeFlush() {
  if (runtimeFlushTimer !== null) return;
  runtimeFlushTimer = setTimeout(() => {
    runtimeFlushTimer = null;
    flushRuntimeStateNow();
  }, RUNTIME_FLUSH_DEBOUNCE_MS);
  runtimeFlushTimer.unref?.();
}

function isUidMonitored(uid, cfg = getAlertEngineConfig()) {
  if (!uid) return false;
  if (!cfg.allowedUids) return true;
  return cfg.allowedUids.has(uid);
}

function refreshUserAlertsFromDisk(uid) {
  const alerts = loadMergedUserAlerts(uid);
  userAlertsMap.set(uid, alerts);
  return alerts;
}

function refreshAllUsersFromDisk() {
  userAlertsMap.clear();
  const uids = new Set([...listSyncedUserIds(), ...listDirectUserIds()]);
  for (const uid of uids) {
    refreshUserAlertsFromDisk(uid);
  }
}

function collectActiveWatchSymbols() {
  const cfg = getAlertEngineConfig();
  const syms = new Set();
  for (const [uid, alerts] of userAlertsMap.entries()) {
    if (!isUidMonitored(uid, cfg)) continue;
    for (const alert of alerts) {
      if (alert.status === 'active' && alert.notifyWechat !== false) {
        syms.add(alert.symbol);
      }
    }
  }
  return [...syms].sort();
}

function extractQuotePrice(quote) {
  if (!quote || typeof quote !== 'object') return undefined;
  const candidates = [quote.lp, quote.last, quote.price, quote.bid, quote.ask];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

async function applySubscriptionReconcile() {
  if (!running) return;
  const allSyms = collectActiveWatchSymbols();
  const tvSyms = allSyms.filter((s) => isTradingViewSymbol(s));
  const binSyms = allSyms.filter((s) => !isTradingViewSymbol(s) && isBinanceSymbol(s));
  const ctConfigured = getCtraderStatus().configured;
  const ctSyms = ctConfigured
    ? allSyms.filter((s) => !isTradingViewSymbol(s) && !isBinanceSymbol(s))
    : [];

  const nextBinKey = binSyms.join(',');
  const nextCtKey = ctSyms.join(',');
  const nextTvKey = tvSyms.join(',');

  if (nextBinKey !== binWatchedKey) {
    if (binWatcher) {
      try {
        await binWatcher.stop();
      } catch {
        // ignore stop errors
      }
      binWatcher = null;
      binWatchedKey = '';
    }
    if (binSyms.length > 0 && running) {
      try {
        binLastError = null;
        const handle = await watchBinanceQuotes(binSyms, {
          onData: (sym, quote) => {
            const price = extractQuotePrice(quote);
            if (price !== undefined) {
              evaluatePrice(sym, price);
            }
          },
          onError: (err) => {
            binLastError = err?.message || 'Binance quote stream error';
          },
        });
        if (running) {
          binWatcher = handle;
          binWatchedKey = nextBinKey;
        } else {
          await handle.stop().catch(() => {});
        }
      } catch (err) {
        binLastError = err?.message || 'Failed to subscribe Binance quotes';
      }
    }
  }

  if (nextCtKey !== ctWatchedKey || (ctSyms.length > 0 && (ctNeedsRetry || !getCtraderStatus().connected))) {
    ctNeedsRetry = false;
    if (ctWatcher) {
      try {
        await ctWatcher.stop();
      } catch {
        // ignore stop errors
      }
      ctWatcher = null;
      ctWatchedKey = '';
    }
    if (ctSyms.length > 0 && running) {
      try {
        ctLastError = null;
        let errored = false;
        const handle = await watchCtraderQuotes(ctSyms, {
          onData: (sym, quote) => {
            const price = extractQuotePrice(quote);
            if (price !== undefined) {
              evaluatePrice(sym, price);
            }
          },
          onError: (err) => {
            errored = true;
            ctNeedsRetry = true;
            ctLastError = err?.message || 'cTrader quote stream error';
          },
        });
        if (!running) {
          await handle.stop().catch(() => {});
        } else if (errored) {
          await handle.stop().catch(() => {});
          ctNeedsRetry = true;
        } else {
          ctWatcher = handle;
          ctWatchedKey = nextCtKey;
        }
      } catch (err) {
        ctNeedsRetry = true;
        ctLastError = err?.message || 'Failed to subscribe cTrader quotes';
      }
    }
  }

  if (nextTvKey !== tvWatchedKey || (tvSyms.length > 0 && tvNeedsRetry)) {
    tvNeedsRetry = false;
    if (tvWatcher) {
      try {
        await tvWatcher.stop();
      } catch {
        // ignore stop errors
      }
      tvWatcher = null;
      tvWatchedKey = '';
    }
    if (tvSyms.length > 0 && running) {
      try {
        const handle = await watchTradingViewQuotes(tvSyms, {
          onData: (sym, quote) => {
            const price = extractQuotePrice(quote);
            if (price !== undefined) {
              evaluatePrice(sym, price);
            }
          },
          onError: () => {
            tvNeedsRetry = true;
          },
        });
        if (running) {
          tvWatcher = handle;
          tvWatchedKey = nextTvKey;
        } else {
          await handle.stop().catch(() => {});
        }
      } catch {
        tvNeedsRetry = true;
      }
    }
  }
}

export function reconcileSubscriptions() {
  reconcilePromise = reconcilePromise
    .catch(() => {})
    .then(() => applySubscriptionReconcile());
  return reconcilePromise;
}

export function evaluatePrice(
  symbol,
  price,
  { now = Date.now(), sendPush = sendWechatTemplateMessage } = {}
) {
  if (!Number.isFinite(Number(price)) || Number(price) <= 0) return [];
  const numericPrice = Number(price);
  const cfg = getAlertEngineConfig();
  const triggeredResults = [];
  let runtimeDirty = false;
  let shouldPersistRuntimeNow = false;
  let needsReconcile = false;

  for (const [uid, alerts] of userAlertsMap.entries()) {
    if (!isUidMonitored(uid, cfg) || !Array.isArray(alerts) || alerts.length === 0) continue;

    let userAlertsChanged = false;
    const nextAlerts = alerts.map((alert) => {
      if (
        alert.status !== 'active' ||
        alert.notifyWechat === false ||
        !symbolsMatch(alert.symbol, symbol)
      ) {
        return alert;
      }

      const entryKey = `${uid}:${alert.id}`;
      const sig = `${alert.symbol}|${alert.condition}|${alert.targetPrice}`;
      let entry = runtimeState.entries[entryKey];
      if (!entry || entry.sig !== sig) {
        entry = {
          sig,
          lastEvalPrice:
            Number.isFinite(Number(alert.lastEvalPrice))
              ? Number(alert.lastEvalPrice)
              : undefined,
          lastNotifiedAt:
            Number.isFinite(Number(alert.lastNotifiedAt))
              ? Number(alert.lastNotifiedAt)
              : 0,
          armed: true,
        };
        runtimeState.entries[entryKey] = entry;
        runtimeDirty = true;
      }

      const prevPrice =
        Number.isFinite(Number(entry.lastEvalPrice))
          ? Number(entry.lastEvalPrice)
          : undefined;

      const hit = isConditionMet(alert.condition, prevPrice, numericPrice, alert.targetPrice);

      if (!hit) {
        if (entry.armed === false) {
          entry.armed = true;
          runtimeDirty = true;
        }
        if (entry.lastEvalPrice !== numericPrice) {
          entry.lastEvalPrice = numericPrice;
          runtimeDirty = true;
        }
        return alert;
      }

      const isThresholdCond =
        alert.condition === 'greater_than' || alert.condition === 'less_than';

      if (cfg.resetRequired && isThresholdCond && entry.armed === false) {
        if (entry.lastEvalPrice !== numericPrice) {
          entry.lastEvalPrice = numericPrice;
          runtimeDirty = true;
        }
        return alert;
      }

      const condKey = `${uid}|${alert.symbol}|${alert.condition}|${alert.targetPrice}`;
      const lastEntryPushAt = Number(entry.lastNotifiedAt || 0);
      const lastCondPushAt = Number(runtimeState.conditionCooldowns[condKey] || 0);
      const lastRelevantPushAt = Math.max(lastEntryPushAt, lastCondPushAt);

      if (
        alert.frequency === 'every_time' &&
        lastRelevantPushAt > 0 &&
        now - lastRelevantPushAt < cfg.cooldownMs
      ) {
        if (entry.lastEvalPrice !== numericPrice) {
          entry.lastEvalPrice = numericPrice;
          runtimeDirty = true;
        }
        return alert;
      }

      // Trigger!
      entry.lastEvalPrice = numericPrice;
      entry.lastNotifiedAt = now;
      if (isThresholdCond) {
        entry.armed = false;
      }
      runtimeState.conditionCooldowns[condKey] = now;
      runtimeDirty = true;
      shouldPersistRuntimeNow = true;
      userAlertsChanged = true;

      const condText = `${CONDITION_LABELS[alert.condition] || alert.condition} ${formatAlertPrice(alert.targetPrice)}`;
      const title = formatAlertTitle(alert);
      const remarkText =
        alert.message?.trim() ||
        `${alert.frequency === 'once' ? '仅提醒一次（已自动停止）' : `持续提醒（冷却 ${cfg.cooldownSec}s）`} · 点击查看实时 K 线`;

      const logEntry = {
        id: `alog-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        alertId: alert.id,
        symbol: alert.symbol,
        display: alert.display,
        title,
        message:
          alert.message?.trim() ||
          `${alert.display} 当前价格 ${formatAlertPrice(numericPrice)}（目标 ${condText}）`,
        condition: alert.condition,
        targetPrice: alert.targetPrice,
        triggeredPrice: numericPrice,
        triggeredAt: now,
      };

      const nextStatus = alert.frequency === 'once' ? 'triggered' : 'active';
      if (nextStatus !== 'active') {
        needsReconcile = true;
      }

      const updatedAlert = {
        ...alert,
        status: nextStatus,
        triggeredAt: now,
        triggeredPrice: numericPrice,
        lastEvalPrice: numericPrice,
        lastNotifiedAt: now,
      };

      try {
        saveDirectAlertTrigger(uid, updatedAlert, logEntry);
      } catch {
        // ignore direct write error
      }
      try {
        applyServerAlertTriggerToSync(uid, updatedAlert, logEntry);
      } catch {
        // ignore sync write-back error
      }

      triggeredResults.push({
        uid,
        alertId: alert.id,
        symbol: alert.symbol,
        triggeredPrice: numericPrice,
      });

      const wechatCfg = getWechatConfig();
      if (wechatCfg.pushReady) {
        const pushData = buildPriceAlertTemplateData({
          symbolText: alert.symbol,
          priceText: formatAlertPrice(numericPrice),
          conditionText: condText,
          timeText: formatBeijingTime(now),
          remarkText,
        });
        const jumpUrl = buildChartJumpUrl(alert.symbol);
        void sendPush({
          url: jumpUrl,
          data: pushData,
          label: `${alert.display} ${condText}`,
        }).catch((err) => {
          console.error('[AlertEngine] 微信告警推送异常:', err?.message || err);
        });
      }

      return updatedAlert;
    });

    if (userAlertsChanged) {
      userAlertsMap.set(uid, nextAlerts);
    }
  }

  if (shouldPersistRuntimeNow) {
    flushRuntimeStateNow();
  } else if (runtimeDirty) {
    scheduleRuntimeFlush();
  }

  if (needsReconcile && running) {
    void reconcileSubscriptions();
  }

  return triggeredResults;
}

export function saveDirectUserAlerts(uid, payload) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) throw new Error('无效的用户 ID');
  const rawAlerts = Array.isArray(payload?.alerts) ? payload.alerts : [];
  const rawLogs = Array.isArray(payload?.logs) ? payload.logs : [];
  const normalizedAlerts = rawAlerts.map(normalizeAlert).filter(Boolean);

  writeJsonAtomic(getDirectAlertsPath(cleanUid), {
    uid: cleanUid,
    updatedAt: Date.now(),
    alerts: normalizedAlerts,
    logs: rawLogs.slice(0, MAX_LOGS),
  });

  userAlertsMap.set(cleanUid, normalizedAlerts);
  if (running) {
    void reconcileSubscriptions();
  }
  return {
    alertsCount: normalizedAlerts.length,
    activeAlerts: normalizedAlerts.filter(
      (a) => a.status === 'active' && a.notifyWechat !== false
    ).length,
  };
}

export async function sendTestWechatAlert({
  openId,
  symbol = 'ICMARKETS:USTEC',
  price = '26888.50',
  message,
} = {}) {
  const cleanSym = normalizeSymbol(symbol) || 'ICMARKETS:USTEC';
  const openIds = openId
    ? String(openId)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const data = buildPriceAlertTemplateData({
    symbolText: cleanSym,
    priceText: String(price),
    conditionText: '测试触发 · 链路验证',
    timeText: formatBeijingTime(Date.now()),
    remarkText:
      message ||
      '这是一条来自 GZchart VPS 后端的微信测试号联调通知，点击卡片可直接返回看盘页。',
  });

  return sendWechatTemplateMessage({
    openIds,
    url: buildChartJumpUrl(cleanSym),
    data,
    label: `测试推送 ${cleanSym}`,
  });
}

export async function sendDailyHealthCheck({
  now = Date.now(),
  sendPush = sendWechatTemplateMessage,
  openId,
} = {}) {
  const cfg = getAlertEngineConfig();
  const activeCount = getActiveAlertCount(cfg);
  const watchedSyms = collectActiveWatchSymbols();
  const ctStatus = getCtraderStatus();
  const openIds = openId
    ? String(openId)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const data = buildPriceAlertTemplateData({
    symbolText: watchedSyms.length > 0 ? watchedSyms.slice(0, 3).join(' / ') : '全市场待命',
    priceText: `监控在线 (${watchedSyms.length} 个品种)`,
    conditionText: `每日在线自检 · 活跃告警 ${activeCount} 条`,
    timeText: formatBeijingTime(now),
    remarkText: `cTrader: ${ctStatus.connected ? '已连接' : ctStatus.configured ? '待重连/休市' : '未配置'} | 冷却: ${cfg.cooldownSec}s | 点击返回 GZchart`,
  });

  return sendPush({
    openIds,
    url: buildChartJumpUrl(watchedSyms[0] || ''),
    data,
    label: '每日看盘监控在线自检',
  });
}

let dailyCheckInFlight = false;
let dailyCheckRetryAfterMs = 0;

export async function checkDailyHealthTick({
  now = Date.now(),
  sendPush = sendWechatTemplateMessage,
} = {}) {
  if (dailyCheckInFlight || now < dailyCheckRetryAfterMs) return false;
  const cfg = getAlertEngineConfig();
  if (!cfg.dailyCheckEnabled) return false;
  const wechatCfg = getWechatConfig();
  if (!wechatCfg.pushReady) return false;

  const { dateKey, hhmm } = getBeijingDateParts(now);
  if (runtimeState.lastDailyCheckDate === dateKey) return false;
  if (hhmm < cfg.dailyCheckTime) return false;

  dailyCheckInFlight = true;
  try {
    const res = await sendDailyHealthCheck({ now, sendPush });
    if (res && res.ok === true) {
      runtimeState.lastDailyCheckDate = dateKey;
      dailyCheckRetryAfterMs = 0;
      flushRuntimeStateNow();
      return true;
    }
    dailyCheckRetryAfterMs = now + 15 * 60_000;
    console.warn('[AlertEngine] 每日在线自检发送未成功，15 分钟后重试');
    return false;
  } catch (err) {
    dailyCheckRetryAfterMs = now + 15 * 60_000;
    console.error('[AlertEngine] 每日在线自检发送失败，15 分钟后重试:', err?.message || err);
    return false;
  } finally {
    dailyCheckInFlight = false;
  }
}

function getActiveAlertCount(cfg = getAlertEngineConfig()) {
  let count = 0;
  for (const [uid, alerts] of userAlertsMap.entries()) {
    if (!isUidMonitored(uid, cfg)) continue;
    for (const a of alerts) {
      if (a.status === 'active' && a.notifyWechat !== false) {
        count += 1;
      }
    }
  }
  return count;
}

export function getAlertEngineStatus(requestUid = null) {
  const cfg = getAlertEngineConfig();
  const wechat = getWechatStatus();
  const watchedSymbols = collectActiveWatchSymbols();
  const activeAlerts = getActiveAlertCount(cfg);

  let reqUserAlerts = 0;
  if (requestUid && userAlertsMap.has(requestUid)) {
    reqUserAlerts = userAlertsMap
      .get(requestUid)
      .filter((a) => a.status === 'active' && a.notifyWechat !== false).length;
  }

  const monitoredUsernames = [];
  if (cfg.allowedUids) {
    for (const uid of cfg.allowedUids) {
      monitoredUsernames.push(findUsernameByUid(uid) || uid);
    }
  }

  return {
    running,
    wechatConfigured: wechat.configured,
    wechatPushReady: wechat.pushReady,
    userMonitored: requestUid ? isUidMonitored(requestUid, cfg) : true,
    monitoredUsersMode: cfg.allowedUids ? 'allowlist' : 'all',
    monitoredUserCount: cfg.allowedUids ? cfg.allowedUids.size : userAlertsMap.size,
    activeAlerts,
    yourActiveWechatAlerts: reqUserAlerts,
    watchedSymbols,
    cooldownSec: cfg.cooldownSec,
    resetRequired: cfg.resetRequired,
    dailyCheckEnabled: cfg.dailyCheckEnabled,
    dailyCheckTime: cfg.dailyCheckTime,
    lastDailyCheckDate: runtimeState.lastDailyCheckDate || null,
    streams: {
      binanceWatching: binWatchedKey ? binWatchedKey.split(',') : [],
      binanceLastError: binLastError,
      ctraderWatching: ctWatchedKey ? ctWatchedKey.split(',') : [],
      ctraderNeedsRetry: ctNeedsRetry,
      ctraderLastError: ctLastError,
    },
    wechat: {
      openIdCount: wechat.openIdCount,
      templateConfigured: wechat.templateConfigured,
      tokenCached: wechat.tokenCached,
      tokenExpiresAt: wechat.tokenExpiresAt,
      lastPushAt: wechat.lastPushAt,
      lastError: wechat.lastError,
      recentPushes: wechat.recentPushes,
    },
  };
}

export function getAlertEnginePublicHealth() {
  const cfg = getAlertEngineConfig();
  const wechat = getWechatStatus();
  return {
    running,
    wechatConfigured: wechat.configured,
    wechatPushReady: wechat.pushReady,
    activeAlerts: getActiveAlertCount(cfg),
    watchedSymbolCount: collectActiveWatchSymbols().length,
    dailyCheckEnabled: cfg.dailyCheckEnabled,
    lastPushAt: wechat.lastPushAt,
  };
}

export async function startAlertEngine() {
  if (running) return;
  running = true;
  loadRuntimeState();
  refreshAllUsersFromDisk();

  unsubscribeSyncHook = onSyncStateUpdated((uid) => {
    refreshUserAlertsFromDisk(uid);
    if (running) {
      void reconcileSubscriptions();
    }
  });

  await reconcileSubscriptions();

  healthTimer = setInterval(() => {
    if (!running) return;
    const allSyms = collectActiveWatchSymbols();
    const needsCt = allSyms.some((s) => !isTradingViewSymbol(s) && !isBinanceSymbol(s));
    const needsTv = allSyms.some((s) => isTradingViewSymbol(s));
    if (
      ctNeedsRetry ||
      tvNeedsRetry ||
      (needsCt && (!ctWatcher || !getCtraderStatus().connected)) ||
      (needsTv && !tvWatcher)
    ) {
      void reconcileSubscriptions();
    }
  }, HEALTH_INTERVAL_MS);
  healthTimer.unref?.();

  dailyCheckTimer = setInterval(() => {
    if (!running) return;
    void checkDailyHealthTick();
  }, DAILY_CHECK_TICK_MS);
  dailyCheckTimer.unref?.();

  setTimeout(() => {
    if (running) void checkDailyHealthTick();
  }, 5000).unref?.();

  const status = getAlertEngineStatus();
  console.log(
    `[AlertEngine] 已启动 24h 后台告警监控 (活跃微信告警: ${status.activeAlerts}, 监控品种: ${status.watchedSymbols.length}, 微信推送就绪: ${status.wechatPushReady})`
  );
}

export async function stopAlertEngine() {
  running = false;
  if (unsubscribeSyncHook) {
    unsubscribeSyncHook();
    unsubscribeSyncHook = null;
  }
  if (healthTimer !== null) {
    clearInterval(healthTimer);
    healthTimer = null;
  }
  if (dailyCheckTimer !== null) {
    clearInterval(dailyCheckTimer);
    dailyCheckTimer = null;
  }
  flushRuntimeStateNow();

  if (binWatcher) {
    await binWatcher.stop().catch(() => {});
    binWatcher = null;
    binWatchedKey = '';
  }
  if (ctWatcher) {
    await ctWatcher.stop().catch(() => {});
    ctWatcher = null;
    ctWatchedKey = '';
  }
  if (tvWatcher) {
    await tvWatcher.stop().catch(() => {});
    tvWatcher = null;
    tvWatchedKey = '';
  }
}

export function resetAlertEngineForTests() {
  userAlertsMap.clear();
  runtimeState = {
    entries: {},
    conditionCooldowns: {},
    lastDailyCheckDate: '',
  };
  binLastError = null;
  ctLastError = null;
  ctNeedsRetry = false;
  tvNeedsRetry = false;
}
