import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const PAYLOAD = {
  PROTO_ERROR_RES: 50,
  HEARTBEAT_EVENT: 51,
  APPLICATION_AUTH_REQ: 2100,
  APPLICATION_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102,
  ACCOUNT_AUTH_RES: 2103,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOLS_LIST_RES: 2115,
  SYMBOL_BY_ID_REQ: 2116,
  SYMBOL_BY_ID_RES: 2117,
  SUBSCRIBE_SPOTS_REQ: 2127,
  SUBSCRIBE_SPOTS_RES: 2128,
  UNSUBSCRIBE_SPOTS_REQ: 2129,
  UNSUBSCRIBE_SPOTS_RES: 2130,
  SPOT_EVENT: 2131,
  SUBSCRIBE_LIVE_TRENDBAR_REQ: 2135,
  SUBSCRIBE_LIVE_TRENDBAR_RES: 2136,
  GET_TRENDBARS_REQ: 2137,
  GET_TRENDBARS_RES: 2138,
  OA_ERROR_RES: 2142,
  GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ: 2149,
  GET_ACCOUNTS_BY_ACCESS_TOKEN_RES: 2150,
  ASSET_CLASS_LIST_REQ: 2153,
  ASSET_CLASS_LIST_RES: 2154,
  SYMBOL_CATEGORY_LIST_REQ: 2160,
  SYMBOL_CATEGORY_LIST_RES: 2161,
  UNSUBSCRIBE_LIVE_TRENDBAR_REQ: 2165,
  UNSUBSCRIBE_LIVE_TRENDBAR_RES: 2166,
  REFRESH_TOKEN_REQ: 2173,
  REFRESH_TOKEN_RES: 2174,
};

const TF_CONFIG = {
  '1': { period: 1, enumName: 'M1', chunkMs: 2 * 86_400_000, stepMs: 60_000 },
  '2': { period: 2, enumName: 'M2', chunkMs: 3 * 86_400_000, stepMs: 2 * 60_000 },
  '3': { period: 3, enumName: 'M3', chunkMs: 5 * 86_400_000, stepMs: 3 * 60_000 },
  '4': { period: 4, enumName: 'M4', chunkMs: 5 * 86_400_000, stepMs: 4 * 60_000 },
  '5': { period: 5, enumName: 'M5', chunkMs: 6 * 86_400_000, stepMs: 5 * 60_000 },
  '10': { period: 6, enumName: 'M10', chunkMs: 10 * 86_400_000, stepMs: 10 * 60_000 },
  '15': { period: 7, enumName: 'M15', chunkMs: 14 * 86_400_000, stepMs: 15 * 60_000 },
  '30': { period: 8, enumName: 'M30', chunkMs: 21 * 86_400_000, stepMs: 30 * 60_000 },
  '45': { resampleFrom: '15', mult: 3, stepMs: 45 * 60_000 },
  '60': { period: 9, enumName: 'H1', chunkMs: 45 * 86_400_000, stepMs: 60 * 60_000 },
  '120': { resampleFrom: '60', mult: 2, stepMs: 120 * 60_000 },
  '180': { resampleFrom: '60', mult: 3, stepMs: 180 * 60_000 },
  '240': { period: 10, enumName: 'H4', chunkMs: 180 * 86_400_000, stepMs: 240 * 60_000 },
  '360': { resampleFrom: '60', mult: 6, stepMs: 360 * 60_000 },
  '720': { period: 11, enumName: 'H12', chunkMs: 360 * 86_400_000, stepMs: 720 * 60_000 },
  D: { period: 12, enumName: 'D1', chunkMs: 1000 * 86_400_000, stepMs: 86_400_000 },
  W: { period: 13, enumName: 'W1', chunkMs: 1800 * 86_400_000, stepMs: 7 * 86_400_000 },
  M: { period: 14, enumName: 'MN1', chunkMs: 3650 * 86_400_000, stepMs: 30 * 86_400_000 },
};

const CTRADER_NATIVE_BASES = [
  [10080, 'W'],
  [1440, 'D'],
  [720, '720'],
  [240, '240'],
  [60, '60'],
  [30, '30'],
  [15, '15'],
  [10, '10'],
  [5, '5'],
  [4, '4'],
  [3, '3'],
  [2, '2'],
  [1, '1'],
];

const PERIOD_TO_TF_KEY = new Map();
for (const [k, cfg] of Object.entries(TF_CONFIG)) {
  if (cfg.period != null) {
    PERIOD_TO_TF_KEY.set(cfg.period, k);
    PERIOD_TO_TF_KEY.set(String(cfg.period), k);
  }
  if (cfg.enumName) {
    PERIOD_TO_TF_KEY.set(cfg.enumName, k);
    PERIOD_TO_TF_KEY.set(cfg.enumName.toUpperCase(), k);
  }
}

const SYMBOL_ALIASES = {
  USTEC: ['USTEC', 'NAS100', 'US100', 'USTEC.CASH', 'NDX'],
  US30: ['US30', 'DJ30', 'WALLST30', 'US30.CASH'],
  US500: ['US500', 'SPX500', 'SP500', 'US500.CASH'],
  USOIL: ['USOIL', 'WTI', 'XTIUSD', 'CL'],
  UKOIL: ['UKOIL', 'BRENT', 'XBRUSD'],
  XAUUSD: ['XAUUSD', 'GOLD'],
  XAGUSD: ['XAGUSD', 'SILVER'],
};

const CTRADER_KEYWORD_HINTS = [
  ['USTEC', ['纳指', '纳斯达克', 'NAS100', 'US100', 'NDX']],
  ['US30', ['道指', '道琼斯', 'DJ30']],
  ['US500', ['标普', 'SPX', 'SP500']],
  ['XAUUSD', ['黄金', '金价', 'GOLD']],
  ['XAGUSD', ['白银', 'SILVER']],
  ['XTIUSD', ['美油', 'WTI', '原油', 'USOIL', 'OIL']],
  ['XBRUSD', ['布油', '布伦特', 'BRENT', 'UKOIL', 'OIL']],
  ['XNGUSD', ['天然气', 'NATGAS', 'GAS']],
];

const POPULAR_CTRADER = [
  'USTEC',
  'XAUUSD',
  'US30',
  'US500',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'XAGUSD',
  'XTIUSD',
  'XBRUSD',
  'USOIL',
  'AUDUSD',
  'USDCAD',
  'USDCHF',
  'GER40',
  'DE40',
  'TECDE30',
  'UK100',
  'BTCUSD',
  'ETHUSD',
];

let envRootDir = process.cwd();
let cacheRootDir = path.join(envRootDir, 'server', '.cache', 'ctrader');

export function loadEnvFile(rootDir) {
  envRootDir = rootDir;
  cacheRootDir = path.join(rootDir, 'server', '.cache', 'ctrader');
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

export function updateEnvVars(updates) {
  const envPath = path.join(envRootDir, '.env');
  const map = new Map();
  if (fs.existsSync(envPath)) {
    for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq > 0) {
        map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
      }
    }
  }
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined && v !== null && String(v).length > 0) {
      map.set(k, String(v));
      process.env[k] = String(v);
    }
  }
  const out = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  fs.writeFileSync(envPath, out, 'utf8');
}

function normalizeTimeframeKey(tf) {
  const raw = String(tf || '5').trim();
  if (raw === 'D' || raw === '1D' || raw === 'd' || raw === '1d' || raw === 'D1') return 'D';
  if (raw === 'W' || raw === '1W' || raw === 'w' || raw === '1w' || raw === 'W1') return 'W';
  if (raw === 'M' || raw === '1M' || raw === '1mo' || raw === 'mo' || raw === 'MN1') return 'M';
  const moUpper = /^(\d+)M$/.exec(raw) || /^(\d+)mo$/i.exec(raw);
  if (moUpper) return `${parseInt(moUpper[1], 10)}M`;
  const unitMatch = /^(\d+)([mhdw])$/i.exec(raw);
  if (unitMatch) {
    const n = parseInt(unitMatch[1], 10);
    const u = unitMatch[2].toLowerCase();
    if (u === 'm') return String(n);
    if (u === 'h') return String(n * 60);
    if (u === 'd') return String(n * 1440);
    if (u === 'w') return String(n * 10080);
  }
  return raw;
}

function resolveCtraderTf(tf) {
  const tfKey = normalizeTimeframeKey(tf);
  if (TF_CONFIG[tfKey]) {
    return { tfKey, cfg: TF_CONFIG[tfKey] };
  }

  const moMatch = /^(\d+)M$/.exec(tfKey);
  if (moMatch) {
    const months = Math.min(12, Math.max(1, parseInt(moMatch[1], 10)));
    return {
      tfKey,
      cfg:
        months === 1
          ? TF_CONFIG.M
          : {
              resampleFrom: 'M',
              mult: months,
              stepMs: months * 30 * 86_400_000,
              monthlyFactor: months,
            },
    };
  }

  if (/^\d+$/.test(tfKey)) {
    const mins = parseInt(tfKey, 10);
    if (mins >= 86400 && mins % 43200 === 0 && mins / 43200 <= 12) {
      const months = mins / 43200;
      return {
        tfKey,
        cfg:
          months === 1
            ? TF_CONFIG.M
            : {
                resampleFrom: 'M',
                mult: months,
                stepMs: months * 30 * 86_400_000,
                monthlyFactor: months,
              },
      };
    }
    if (mins >= 1 && mins <= 525_600) {
      for (const [baseMin, baseKey] of CTRADER_NATIVE_BASES) {
        if (mins % baseMin === 0) {
          const mult = mins / baseMin;
          if (mult === 1) {
            return { tfKey: baseKey, cfg: TF_CONFIG[baseKey] };
          }
          if (mult > 60) {
            throw new Error(`Unsupported custom timeframe multiplier (${mult}x) for ${tf}`);
          }
          return {
            tfKey,
            cfg: {
              resampleFrom: baseKey,
              mult,
              stepMs: mins * 60_000,
            },
          };
        }
      }
    }
  }

  return { tfKey: '5', cfg: TF_CONFIG['5'] };
}

function sanitizeCacheName(name) {
  return String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function inferCtraderCategory(name) {
  const s = String(name || '').toUpperCase();
  if (/USTEC|NAS100|US100|US30|DJ30|US500|SPX|SP500|GER40|DE40|TECDE|MIDDE|UK100|JP225|HK50|AUS200|STOXX|FRA40|NDX|CA60|CHINAH|NETH25|SWI20|ESP35|IT40|F40/.test(s)) {
    return { category: 'index', categoryLabel: '股指', type: 'index' };
  }
  if (/XAU|XAG|XPT|XPD|GOLD|SILVER/.test(s)) {
    return { category: 'metal', categoryLabel: '贵金属', type: 'commodity' };
  }
  if (/USOIL|UKOIL|XTI|XBR|XNG|WTI|BRENT|NGAS|COPPER|OIL/.test(s)) {
    return { category: 'commodity', categoryLabel: '原油/大宗', type: 'commodity' };
  }
  if (/BTC|ETH|SOL|XRP|BNB|ADA|DOGE|LTC|BCH|AAVE|DOT|LINK|AVAX|UNI|SHIB/.test(s)) {
    return { category: 'crypto', categoryLabel: '加密货币', type: 'crypto' };
  }
  return { category: 'forex', categoryLabel: '外汇', type: 'forex' };
}

function mapCtraderAssetClass(assetClassName, symbolName) {
  const ac = String(assetClassName || '').trim().toLowerCase();
  if (ac) {
    if (ac.includes('indic') || ac === 'index') {
      return { category: 'index', categoryLabel: '股指', type: 'index' };
    }
    if (ac.includes('forex') || ac === 'fx') {
      return { category: 'forex', categoryLabel: '外汇', type: 'forex' };
    }
    if (ac.includes('metal')) {
      return { category: 'metal', categoryLabel: '贵金属', type: 'commodity' };
    }
    if (ac.includes('oil') || ac.includes('commod') || ac.includes('energ')) {
      return { category: 'commodity', categoryLabel: '原油/大宗', type: 'commodity' };
    }
    if (ac.includes('crypto')) {
      return { category: 'crypto', categoryLabel: '加密货币', type: 'crypto' };
    }
    if (ac.includes('stock') || ac.includes('share') || ac.includes('equit')) {
      return { category: 'stock', categoryLabel: '股票', type: 'stock' };
    }
    if (ac.includes('etf')) {
      return { category: 'tradfi', categoryLabel: 'ETF', type: 'etf' };
    }
    if (ac.includes('bond') || ac.includes('future')) {
      return { category: 'tradfi', categoryLabel: '债券/期货', type: 'futures' };
    }
  }
  return inferCtraderCategory(symbolName);
}

function ctraderBucketKey(timeMs, bucketMs, monthlyFactor) {
  if (monthlyFactor && monthlyFactor > 1) {
    const d = new Date(timeMs + 3 * 3_600_000);
    return Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / monthlyFactor);
  }
  if (bucketMs >= 86_400_000) {
    const days = Math.max(1, Math.round(bucketMs / 86_400_000));
    const dayIndex = Math.floor((timeMs + 3 * 3_600_000) / 86_400_000);
    return Math.floor(dayIndex / days);
  }
  return Math.floor(timeMs / bucketMs) * bucketMs;
}

function resampleBars(bars, bucketMs, opts) {
  if (bars.length === 0) return [];
  const monthlyFactor = opts?.monthlyFactor;
  const preserveFirstTime = Boolean(monthlyFactor || bucketMs >= 86_400_000);
  const buckets = new Map();
  for (const b of bars) {
    const key = ctraderBucketKey(b.time, bucketMs, monthlyFactor);
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, {
        time: preserveFirstTime ? b.time : key,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      });
    } else {
      if (b.high > prev.high) prev.high = b.high;
      if (b.low < prev.low) prev.low = b.low;
      prev.close = b.close;
      prev.volume += b.volume ?? 0;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

class CTraderClient {
  constructor() {
    this.ws = null;
    this.authenticated = false;
    this.connGen = 0;
    this.connectPromise = null;
    this.refreshTokenPromise = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.pending = new Map();
    this.msgSeq = 0;
    this.heartbeatTimer = null;
    this.warmCleanupTimer = null;
    this.env = 'demo';
    this.accountId = null;
    this.broker = '';
    this.symbolsByName = new Map(); // UPPER_NAME -> { symbolId, symbolName, digits, description }
    this.symbolsById = new Map(); // symbolId -> entry
    this.symbolsLoadedFromDisk = false;
    this.connectFailBackoffUntil = 0;
    this.lastError = null;
    this.lastReqAt = 0;
    this.requestQueue = Promise.resolve();
    this.diskCache = new Map();
    this.diskCacheTimers = new Map();
    this.diskCacheWriteChains = new Map();

    this.latestSpots = new Map(); // symbolId -> { bid, ask, lp, sessionClose, ch, chp, market: 'ctrader', updatedAt }
    this.spotWaiters = new Map(); // symbolId -> Set<() => void>
    this.spotListeners = new Map(); // symbolId -> Set<(spot) => void>
    this.trendbarListeners = new Map(); // `${symbolId}|${baseTfKey}` -> Set<(bar) => void>
    this.spotSubCounts = new Map(); // symbolId -> number
    this.warmSpotSubs = new Map(); // symbolId -> lastUsedMs
    this.trendbarSubCounts = new Map(); // `${symbolId}|${baseTfKey}` -> number
  }

  hasCredentials() {
    return Boolean(
      process.env.CTRADER_CLIENT_ID &&
        process.env.CTRADER_CLIENT_SECRET &&
        process.env.CTRADER_ACCESS_TOKEN
    );
  }

  getStatus() {
    return {
      configured: this.hasCredentials(),
      connected: Boolean(
        this.authenticated && this.ws && this.ws.readyState === WebSocket.OPEN && this.accountId
      ),
      env: this.env,
      accountId: this.accountId,
      broker: this.broker || null,
      symbolCount: this.symbolsByName.size,
      error: this.lastError,
    };
  }

  hasActiveSubscriptions() {
    return (
      this.spotSubCounts.size > 0 ||
      this.trendbarSubCounts.size > 0 ||
      this.spotListeners.size > 0 ||
      this.trendbarListeners.size > 0
    );
  }

  scheduleAutoReconnect() {
    if (
      !this.hasCredentials() ||
      !this.hasActiveSubscriptions() ||
      this.reconnectTimer ||
      this.connectPromise
    ) {
      return;
    }
    const delayMs = Math.min(60_000, 3_000 * Math.pow(2, Math.min(this.reconnectAttempts, 4)));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.hasActiveSubscriptions()) return;
      this.connectFailBackoffUntil = 0;
      void this.ensureConnected().catch(() => {
        this.scheduleAutoReconnect();
      });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  closeSocket(targetWs = null) {
    if (targetWs && this.ws !== targetWs) {
      try {
        targetWs.terminate();
      } catch {
        // ignore
      }
      return;
    }
    this.authenticated = false;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.warmCleanupTimer) {
      clearInterval(this.warmCleanupTimer);
      this.warmCleanupTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('cTrader socket closed'));
    }
    this.pending.clear();
    if (ws) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
  }

  openSocket(host) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`wss://${host}:5036`);
      const onOpen = () => {
        ws.off('error', onErr);
        resolve(ws);
      };
      const onErr = (err) => {
        ws.off('open', onOpen);
        reject(err);
      };
      ws.once('open', onOpen);
      ws.once('error', onErr);
    });
  }

  handleSpotEvent(payload) {
    const symbolId = Number(payload?.symbolId);
    if (!Number.isFinite(symbolId)) return;
    const entry = this.symbolsById.get(symbolId);
    const digits = typeof entry?.digits === 'number' ? entry.digits : entry?.symbolName?.includes('JPY') ? 3 : 2;
    const scale = Math.pow(10, Math.min(Math.max(digits, 0), 8));
    const round = (val) => Math.round(val * scale) / scale;

    const prev = this.latestSpots.get(symbolId) || { market: 'ctrader' };
    const next = { ...prev, market: 'ctrader', updatedAt: Date.now() };

    if (payload.bid != null && Number.isFinite(Number(payload.bid))) {
      next.bid = round(Number(payload.bid) / 100_000);
    }
    if (payload.ask != null && Number.isFinite(Number(payload.ask))) {
      next.ask = round(Number(payload.ask) / 100_000);
    }
    if (payload.sessionClose != null && Number.isFinite(Number(payload.sessionClose))) {
      next.sessionClose = round(Number(payload.sessionClose) / 100_000);
    }

    if (typeof next.bid === 'number' && typeof next.ask === 'number') {
      next.lp = round((next.bid + next.ask) / 2);
    } else if (typeof next.bid === 'number') {
      next.lp = next.bid;
    } else if (typeof next.ask === 'number') {
      next.lp = next.ask;
    }

    if (Array.isArray(payload.trendbar) && payload.trendbar.length > 0) {
      const liveCloseFallback =
        typeof next.bid === 'number' ? next.bid : typeof next.lp === 'number' ? next.lp : null;
      for (const tb of payload.trendbar) {
        const tfKey = PERIOD_TO_TF_KEY.get(tb.period) ?? PERIOD_TO_TF_KEY.get(String(tb.period || '').toUpperCase());
        const decodedList = this.decodeTrendbars([tb], digits, liveCloseFallback);
        const bar = decodedList[0];
        if (!bar) continue;
        if (next.lp == null) next.lp = bar.close;
        if (tfKey) {
          const listeners = this.trendbarListeners.get(`${symbolId}|${tfKey}`);
          if (listeners) {
            for (const cb of listeners) {
              try {
                cb(bar);
              } catch {
                // ignore subscriber errors
              }
            }
          }
        }
      }
    }

    if (typeof next.sessionClose === 'number' && next.sessionClose > 0 && typeof next.lp === 'number') {
      next.ch = round(next.lp - next.sessionClose);
      next.chp = Math.round(((next.lp - next.sessionClose) / next.sessionClose) * 10_000) / 100;
    }

    this.latestSpots.set(symbolId, next);

    const waiters = this.spotWaiters.get(symbolId);
    if (waiters && waiters.size > 0) {
      this.spotWaiters.delete(symbolId);
      for (const done of waiters) done();
    }

    const spotCbs = this.spotListeners.get(symbolId);
    if (spotCbs && spotCbs.size > 0) {
      for (const cb of spotCbs) {
        try {
          cb({ ...next });
        } catch {
          // ignore listener failure
        }
      }
    }
  }

  attachHandlers(ws, gen) {
    this.ws = ws;
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.payloadType === PAYLOAD.SPOT_EVENT && msg.payload) {
        this.handleSpotEvent(msg.payload);
        return;
      }
      const msgId = msg.clientMsgId;
      if (msgId && this.pending.has(msgId)) {
        const entry = this.pending.get(msgId);
        clearTimeout(entry.timer);
        this.pending.delete(msgId);
        if (
          msg.payloadType === PAYLOAD.OA_ERROR_RES ||
          msg.payloadType === PAYLOAD.PROTO_ERROR_RES
        ) {
          const p = msg.payload || {};
          entry.reject(
            new Error(
              `cTrader error [${p.errorCode || msg.payloadType}]: ${p.description || 'Unknown'}`
            )
          );
        } else {
          entry.resolve(msg);
        }
      }
    });

    ws.on('close', () => {
      if (this.ws === ws) {
        this.closeSocket(ws);
        if (this.connGen === gen) {
          this.connectPromise = null;
        }
        if (this.hasActiveSubscriptions()) {
          this.scheduleAutoReconnect();
        }
      }
    });

    ws.on('error', (err) => {
      this.lastError = err?.message || 'WebSocket error';
    });

    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            clientMsgId: `hb-${Date.now()}`,
            payloadType: PAYLOAD.HEARTBEAT_EVENT,
            payload: {},
          })
        );
      }
    }, 20_000);

    this.warmCleanupTimer = setInterval(() => {
      void this.cleanupWarmSpots();
    }, 30_000);
  }

  sendRaw(ws, payloadType, payload, timeoutMs = 15_000) {
    const clientMsgId = `ct-${++this.msgSeq}-${Date.now()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new Error(`cTrader request ${payloadType} timed out`));
      }, timeoutMs);
      this.pending.set(clientMsgId, { resolve, reject, timer });
      ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
    });
  }

  async refreshAccessToken() {
    if (this.refreshTokenPromise) {
      return this.refreshTokenPromise;
    }
    const clientId = process.env.CTRADER_CLIENT_ID;
    const clientSecret = process.env.CTRADER_CLIENT_SECRET;
    const refreshToken = process.env.CTRADER_REFRESH_TOKEN;
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error('Missing CTRADER_REFRESH_TOKEN for token refresh');
    }
    const run = (async () => {
      const url = new URL('https://openapi.ctrader.com/apps/token');
      url.searchParams.set('grant_type', 'refresh_token');
      url.searchParams.set('refresh_token', refreshToken);
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('client_secret', clientSecret);

      const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
      const json = await res.json();
      if (!res.ok || json.errorCode || !json.accessToken) {
        throw new Error(json.description || json.error || `Token refresh failed (${res.status})`);
      }
      updateEnvVars({
        CTRADER_ACCESS_TOKEN: json.accessToken,
        ...(json.refreshToken ? { CTRADER_REFRESH_TOKEN: json.refreshToken } : {}),
      });
      return json.accessToken;
    })().finally(() => {
      if (this.refreshTokenPromise === run) {
        this.refreshTokenPromise = null;
      }
    });
    this.refreshTokenPromise = run;
    return run;
  }

  isAuthTokenError(err) {
    const msg = String(err?.message || err).toUpperCase();
    return (
      msg.includes('ACCESS_TOKEN') ||
      msg.includes('CH_ACCESS_TOKEN_INVALID') ||
      msg.includes('OA_AUTH') ||
      msg.includes('EXPIRED')
    );
  }

  isRouteOrConnectionError(err) {
    const msg = String(err?.message || err).toUpperCase();
    return (
      msg.includes('CANT_ROUTE_REQUEST') ||
      msg.includes('CANNOT ROUTE') ||
      msg.includes('SOCKET CLOSED') ||
      msg.includes('NOT CONNECTED') ||
      msg.includes('TIMED OUT') ||
      msg.includes('ECONNRESET') ||
      msg.includes('EPIPE')
    );
  }

  loadSymbolsFromDisk() {
    if (this.symbolsLoadedFromDisk) return;
    this.symbolsLoadedFromDisk = true;
    try {
      const filePath = path.join(cacheRootDir, '_symbols.json');
      if (!fs.existsSync(filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (!Array.isArray(parsed) || parsed.length === 0) return;
      if (this.symbolsByName.size === 0) {
        for (const entry of parsed) {
          if (!entry || !entry.symbolName) continue;
          this.symbolsByName.set(String(entry.symbolName).toUpperCase(), entry);
          if (entry.symbolId) {
            this.symbolsById.set(Number(entry.symbolId), entry);
          }
        }
      }
    } catch {
      // ignore malformed symbol cache
    }
  }

  saveSymbolsToDisk() {
    if (this.symbolsByName.size === 0) return;
    try {
      fs.mkdirSync(cacheRootDir, { recursive: true });
      const filePath = path.join(cacheRootDir, '_symbols.json');
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify([...this.symbolsByName.values()]), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      // ignore symbol cache write failures
    }
  }

  findDiskCachedSymbolEntry(cleaned) {
    if (!cleaned) return null;
    this.loadSymbolsFromDisk();

    const candidates = [cleaned, ...(SYMBOL_ALIASES[cleaned] || [])];
    for (const cand of candidates) {
      const hit = this.symbolsByName.get(cand);
      if (hit) return hit;
    }

    try {
      if (fs.existsSync(cacheRootDir)) {
        const files = fs.readdirSync(cacheRootDir);
        for (const cand of candidates) {
          const prefix = `${sanitizeCacheName(cand)}_`;
          if (files.some((f) => f.startsWith(prefix) && f.endsWith('.json'))) {
            const cls = inferCtraderCategory(cand);
            const digits = cand.includes('JPY')
              ? 3
              : cls.category === 'forex'
                ? 5
                : 2;
            return {
              symbolId: 0,
              symbolName: cand,
              description: `${cand} (Cached)`,
              digits,
              brokerAssetClass: null,
              category: cls.category,
              categoryLabel: cls.categoryLabel,
              type: cls.type,
              offlineOnly: true,
            };
          }
        }
      }
    } catch {
      // ignore cache scan failure
    }
    return null;
  }

  async ensureConnected() {
    if (!this.hasCredentials()) {
      throw new Error('cTrader Open API credentials are not configured in .env');
    }
    if (
      this.authenticated &&
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      this.accountId &&
      this.symbolsByName.size > 0
    ) {
      return;
    }
    if (Date.now() < this.connectFailBackoffUntil) {
      throw new Error(this.lastError || 'cTrader error [CANT_ROUTE_REQUEST]: Cannot route request');
    }
    if (!this.connectPromise) {
      const p = this.connectFlow()
        .then(() => {
          if (this.connectPromise === p) {
            this.connectFailBackoffUntil = 0;
          }
        })
        .catch((err) => {
          if (this.connectPromise === p) {
            this.closeSocket();
            this.connectPromise = null;
            this.lastError = err?.message || String(err);
            if (this.isRouteOrConnectionError(err)) {
              this.connectFailBackoffUntil = Date.now() + 15_000;
            }
          }
          throw err;
        });
      this.connectPromise = p;
    }
    return this.connectPromise;
  }

  async connectFlow() {
    const myGen = ++this.connGen;
    this.authenticated = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocket();
    const clientId = process.env.CTRADER_CLIENT_ID;
    const clientSecret = process.env.CTRADER_CLIENT_SECRET;
    let accessToken = process.env.CTRADER_ACCESS_TOKEN;
    const preferredAccount = process.env.CTRADER_ACCOUNT_ID
      ? Number(process.env.CTRADER_ACCOUNT_ID)
      : null;
    const preferredLogin = process.env.CTRADER_TRADER_LOGIN
      ? Number(process.env.CTRADER_TRADER_LOGIN)
      : null;

    let env = process.env.CTRADER_ENV === 'live' ? 'live' : 'demo';
    let host = env === 'live' ? 'live.ctraderapi.com' : 'demo.ctraderapi.com';
    let ws = await this.openSocket(host);
    if (this.connGen !== myGen) {
      this.closeSocket(ws);
      throw new Error('cTrader connection superseded');
    }
    this.attachHandlers(ws, myGen);

    await this.sendRaw(ws, PAYLOAD.APPLICATION_AUTH_REQ, { clientId, clientSecret });

    let accRes;
    try {
      accRes = await this.sendRaw(ws, PAYLOAD.GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ, {
        accessToken,
      });
    } catch (err) {
      if (this.isAuthTokenError(err) && process.env.CTRADER_REFRESH_TOKEN) {
        accessToken = await this.refreshAccessToken();
        accRes = await this.sendRaw(ws, PAYLOAD.GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ, {
          accessToken,
        });
      } else {
        throw err;
      }
    }

    const accounts = accRes?.payload?.ctidTraderAccount || [];
    if (accounts.length === 0) {
      throw new Error('No trading accounts linked to this cTrader access token');
    }

    let picked = preferredAccount
      ? accounts.find((a) => Number(a.ctidTraderAccountId) === preferredAccount)
      : null;
    if (!picked && preferredLogin) {
      picked =
        accounts.find(
          (a) =>
            Number(a.traderLogin) === preferredLogin &&
            Boolean(a.isLive) === (env === 'live')
        ) ||
        accounts.find((a) => Number(a.traderLogin) === preferredLogin) ||
        null;
    }
    if (!picked) {
      picked =
        accounts.find(
          (a) =>
            String(a.brokerTitleShort || '').toLowerCase().includes('ic markets') &&
            Boolean(a.isLive) === (env === 'live')
        ) ||
        accounts.find((a) =>
          String(a.brokerTitleShort || '').toLowerCase().includes('ic markets')
        ) ||
        accounts[0];
    }

    const chosenIsLive = Boolean(picked.isLive);
    const chosenEnv = chosenIsLive ? 'live' : 'demo';
    if (chosenEnv !== env) {
      this.closeSocket(ws);
      env = chosenEnv;
      host = env === 'live' ? 'live.ctraderapi.com' : 'demo.ctraderapi.com';
      ws = await this.openSocket(host);
      if (this.connGen !== myGen) {
        this.closeSocket(ws);
        throw new Error('cTrader connection superseded');
      }
      this.attachHandlers(ws, myGen);
      await this.sendRaw(ws, PAYLOAD.APPLICATION_AUTH_REQ, { clientId, clientSecret });
    }

    this.env = env;
    this.accountId = Number(picked.ctidTraderAccountId);
    this.broker = String(picked.brokerTitleShort || (chosenIsLive ? 'cTrader Live' : 'cTrader Demo'));

    try {
      await this.sendRaw(ws, PAYLOAD.ACCOUNT_AUTH_REQ, {
        ctidTraderAccountId: this.accountId,
        accessToken,
      });
    } catch (err) {
      if (this.isAuthTokenError(err) && process.env.CTRADER_REFRESH_TOKEN) {
        accessToken = await this.refreshAccessToken();
        await this.sendRaw(ws, PAYLOAD.ACCOUNT_AUTH_REQ, {
          ctidTraderAccountId: this.accountId,
          accessToken,
        });
      } else {
        throw err;
      }
    }

    const [symRes, acRes, scRes] = await Promise.all([
      this.sendRaw(ws, PAYLOAD.SYMBOLS_LIST_REQ, {
        ctidTraderAccountId: this.accountId,
        includeArchivedSymbols: false,
      }),
      this.sendRaw(ws, PAYLOAD.ASSET_CLASS_LIST_REQ, {
        ctidTraderAccountId: this.accountId,
      }).catch(() => null),
      this.sendRaw(ws, PAYLOAD.SYMBOL_CATEGORY_LIST_REQ, {
        ctidTraderAccountId: this.accountId,
      }).catch(() => null),
    ]);

    const assetClassNameById = new Map();
    for (const ac of acRes?.payload?.assetClass || []) {
      assetClassNameById.set(Number(ac.id), String(ac.name || '').trim());
    }
    const categoryToAssetClassId = new Map();
    for (const sc of scRes?.payload?.symbolCategory || []) {
      categoryToAssetClassId.set(Number(sc.id), Number(sc.assetClassId));
    }

    const symbols = symRes?.payload?.symbol || [];
    this.symbolsByName.clear();
    this.symbolsById.clear();
    for (const s of symbols) {
      if (s.enabled === false) continue;
      const name = String(s.symbolName || '').trim();
      if (!name) continue;
      const catId = Number(s.symbolCategoryId);
      const assetClassId = categoryToAssetClassId.get(catId);
      const brokerAssetClass =
        assetClassId != null ? assetClassNameById.get(assetClassId) || '' : '';
      const cls = mapCtraderAssetClass(brokerAssetClass, name);
      const entry = {
        symbolId: Number(s.symbolId),
        symbolName: name,
        description: String(s.description || '').trim() || `${name} (${this.broker})`,
        digits: typeof s.digits === 'number' ? s.digits : null,
        brokerAssetClass: brokerAssetClass || null,
        category: cls.category,
        categoryLabel: cls.categoryLabel,
        type: cls.type,
      };
      this.symbolsByName.set(name.toUpperCase(), entry);
      this.symbolsById.set(entry.symbolId, entry);
    }
    if (this.connGen !== myGen || this.ws !== ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('cTrader connection closed before auth completed');
    }
    this.authenticated = true;
    this.reconnectAttempts = 0;
    this.lastError = null;
    this.saveSymbolsToDisk();
    void this.resubscribeActiveStreams();
  }

  async resubscribeActiveStreams() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.accountId) return;
    const allSpotIds = new Set([...this.spotSubCounts.keys(), ...this.warmSpotSubs.keys()]);
    for (const symbolId of allSpotIds) {
      try {
        await this.sendRawRateLimited(PAYLOAD.SUBSCRIBE_SPOTS_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId: [symbolId],
          subscribeToSpotTimestamp: true,
        });
      } catch {
        // ignore already subscribed
      }
    }
    for (const key of this.trendbarSubCounts.keys()) {
      const [idStr, tfKey] = key.split('|');
      const symbolId = Number(idStr);
      const cfg = TF_CONFIG[tfKey];
      if (!Number.isFinite(symbolId) || !cfg?.enumName) continue;
      try {
        await this.sendRawRateLimited(PAYLOAD.SUBSCRIBE_LIVE_TRENDBAR_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId,
          period: cfg.enumName,
        });
      } catch {
        // ignore transient subscribe error
      }
    }
  }

  sendRawRateLimited(payloadType, payload) {
    const run = async () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.accountId) {
        throw new Error('cTrader socket not connected');
      }
      const waitMs = Math.max(0, 225 - (Date.now() - this.lastReqAt));
      if (waitMs > 0) await sleep(waitMs);
      this.lastReqAt = Date.now();
      return this.sendRaw(this.ws, payloadType, payload, 20_000);
    };
    const next = this.requestQueue.then(run, run);
    this.requestQueue = next.catch(() => {});
    return next;
  }

  enqueueRequest(payloadType, payload) {
    const run = async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await this.ensureConnected();
        const waitMs = Math.max(0, 225 - (Date.now() - this.lastReqAt));
        if (waitMs > 0) await sleep(waitMs);
        this.lastReqAt = Date.now();

        const sendPayload =
          payload && typeof payload === 'object' && 'ctidTraderAccountId' in payload
            ? { ...payload, ctidTraderAccountId: this.accountId }
            : payload;

        try {
          return await this.sendRaw(this.ws, payloadType, sendPayload, 20_000);
        } catch (err) {
          this.lastError = err?.message || String(err);
          if (attempt === 0 && this.isRouteOrConnectionError(err)) {
            this.closeSocket();
            this.connectPromise = null;
            this.connectFailBackoffUntil = 0;
            await sleep(600);
            continue;
          }
          throw err;
        }
      }
    };
    const next = this.requestQueue.then(run, run);
    this.requestQueue = next.catch(() => {});
    return next;
  }

  async resolveSymbol(rawSymbol, opts = {}) {
    const allowOffline = Boolean(opts?.allowOffline);
    let online = false;
    try {
      await this.ensureConnected();
      online = true;
    } catch (err) {
      if (!allowOffline) throw err;
    }

    const cleaned = String(rawSymbol || '')
      .trim()
      .toUpperCase()
      .replace(/^ICMARKETS:/, '')
      .replace(/^CTRADER:/, '');

    if (!online) {
      return this.findDiskCachedSymbolEntry(cleaned);
    }

    let entry = this.symbolsByName.get(cleaned);
    if (!entry) {
      const aliasList = SYMBOL_ALIASES[cleaned] || [];
      for (const candidate of aliasList) {
        entry = this.symbolsByName.get(candidate);
        if (entry) break;
      }
    }
    if (!entry) {
      for (const [k, v] of this.symbolsByName.entries()) {
        if (k.startsWith(`${cleaned}.`) || k === `${cleaned}_SB`) {
          entry = v;
          break;
        }
      }
    }
    if (!entry) return null;

    if (entry.digits == null && online && entry.symbolId > 0) {
      try {
        const res = await this.enqueueRequest(PAYLOAD.SYMBOL_BY_ID_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId: [entry.symbolId],
        });
        const full = res?.payload?.symbol?.[0];
        if (full && typeof full.digits === 'number') {
          entry.digits = full.digits;
        } else {
          entry.digits = entry.symbolName.includes('JPY') ? 3 : 2;
        }
      } catch {
        entry.digits = entry.symbolName.includes('JPY') ? 3 : 2;
      }
    }
    return entry;
  }

  async ensureSpotSubscribed(symbolId, warmOnly = false) {
    await this.ensureConnected();
    const wasSubscribed = (this.spotSubCounts.get(symbolId) || 0) > 0 || this.warmSpotSubs.has(symbolId);
    if (warmOnly) {
      this.warmSpotSubs.set(symbolId, Date.now());
    } else {
      this.spotSubCounts.set(symbolId, (this.spotSubCounts.get(symbolId) || 0) + 1);
    }
    if (wasSubscribed) return;

    try {
      await this.enqueueRequest(PAYLOAD.SUBSCRIBE_SPOTS_REQ, {
        ctidTraderAccountId: this.accountId,
        symbolId: [symbolId],
        subscribeToSpotTimestamp: true,
      });
    } catch (err) {
      const msg = String(err?.message || err);
      if (!msg.includes('ALREADY_SUBSCRIBED')) {
        if (warmOnly) this.warmSpotSubs.delete(symbolId);
        else {
          const cur = (this.spotSubCounts.get(symbolId) || 1) - 1;
          if (cur <= 0) this.spotSubCounts.delete(symbolId);
          else this.spotSubCounts.set(symbolId, cur);
        }
        throw err;
      }
    }
  }

  async releaseSpotSubscription(symbolId) {
    const cur = (this.spotSubCounts.get(symbolId) || 1) - 1;
    if (cur > 0) {
      this.spotSubCounts.set(symbolId, cur);
      return;
    }
    this.spotSubCounts.delete(symbolId);
    if (this.warmSpotSubs.has(symbolId)) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.accountId) return;
    try {
      await this.sendRawRateLimited(PAYLOAD.UNSUBSCRIBE_SPOTS_REQ, {
        ctidTraderAccountId: this.accountId,
        symbolId: [symbolId],
      });
    } catch {
      // ignore teardown errors
    }
  }

  async cleanupWarmSpots() {
    const now = Date.now();
    const expired = [];
    for (const [symbolId, ts] of this.warmSpotSubs.entries()) {
      if (now - ts > 90_000) {
        this.warmSpotSubs.delete(symbolId);
        if ((this.spotSubCounts.get(symbolId) || 0) === 0) {
          expired.push(symbolId);
        }
      }
    }
    if (expired.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN && this.accountId) {
      try {
        await this.sendRawRateLimited(PAYLOAD.UNSUBSCRIBE_SPOTS_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId: expired,
        });
      } catch {
        // ignore
      }
    }
  }

  async getCatalog(categoryFilter = 'all') {
    await this.ensureConnected();
    const cat = String(categoryFilter || 'all').trim().toLowerCase();
    const list = [];
    for (const entry of this.symbolsByName.values()) {
      const cls =
        entry.category && entry.type
          ? {
              category: entry.category,
              categoryLabel: entry.categoryLabel,
              type: entry.type,
            }
          : mapCtraderAssetClass(entry.brokerAssetClass, entry.symbolName);
      if (cat && cat !== 'all' && cls.category !== cat) continue;
      list.push({
        symbol: `ICMARKETS:${entry.symbolName}`,
        ticker: entry.symbolName,
        exchange: 'ICMARKETS',
        prefix: 'ICMARKETS',
        source: 'ctrader',
        market: 'ctrader',
        category: cls.category,
        categoryLabel: cls.categoryLabel,
        brokerAssetClass: entry.brokerAssetClass || null,
        type: cls.type,
        description: `${entry.description} (IC Markets · ${cls.categoryLabel})`,
      });
    }
    list.sort((a, b) => {
      const ia = POPULAR_CTRADER.indexOf(a.ticker.toUpperCase());
      const ib = POPULAR_CTRADER.indexOf(b.ticker.toUpperCase());
      if (ia !== -1 || ib !== -1) {
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      }
      return a.ticker.localeCompare(b.ticker);
    });
    return list;
  }

  async getCategoryCounts() {
    const list = await this.getCatalog('all');
    const counts = {
      all: list.length,
      crypto: 0,
      stock: 0,
      tradfi: 0,
      index: 0,
      forex: 0,
      metal: 0,
      commodity: 0,
    };
    for (const item of list) {
      if (item.category && counts[item.category] != null) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }

  async searchSymbols(query, categoryFilter = 'all', limit = 80) {
    const catalog = await this.getCatalog(categoryFilter);
    const maxItems = Math.min(Math.max(1, Number(limit) || 80), 200);
    const q = String(query || '').trim().toUpperCase().replace(/^(ICMARKETS|CTRADER):/, '');
    if (!q) return catalog.slice(0, maxItems);

    const scored = [];
    for (const item of catalog) {
      const t = item.ticker.toUpperCase();
      const d = item.description.toUpperCase();
      const catUpper = String(item.categoryLabel || '').toUpperCase();
      const acUpper = String(item.brokerAssetClass || '').toUpperCase();
      const hintMatch = CTRADER_KEYWORD_HINTS.some(
        ([symKey, kws]) => t === symKey && kws.some((kw) => q.includes(kw.toUpperCase()))
      );
      let score = 0;
      if (t === q) score += 1000;
      else if (t.startsWith(q)) score += 500;
      else if (hintMatch) score += 450;
      else if (t.includes(q)) score += 250;
      else if (d.includes(q) || catUpper.includes(q) || acUpper.includes(q)) score += 100;
      else continue;

      const pop = POPULAR_CTRADER.indexOf(t);
      if (pop !== -1) score += 30 - pop;
      scored.push({ score, item });
    }
    scored.sort((a, b) => b.score - a.score || a.item.ticker.localeCompare(b.item.ticker));
    return scored.slice(0, maxItems).map((x) => x.item);
  }

  async getSymbolInfo(rawSymbol) {
    const entry = await this.resolveSymbol(rawSymbol, { allowOffline: true });
    if (!entry) return null;
    const digits = typeof entry.digits === 'number' ? entry.digits : 2;
    const cls =
      entry.category && entry.type
        ? entry
        : mapCtraderAssetClass(entry.brokerAssetClass, entry.symbolName);
    return {
      ticker: entry.symbolName,
      tickerid: `ICMARKETS:${entry.symbolName}`,
      prefix: 'ICMARKETS',
      exchange: 'ICMARKETS',
      description: `${entry.description} (IC Markets · ${cls.categoryLabel})`,
      type: cls.type,
      category: cls.category,
      categoryLabel: cls.categoryLabel,
      market: 'ctrader',
      pricescale: 10 ** Math.min(Math.max(digits, 0), 8),
      minmov: 1,
      timezone: 'Etc/UTC',
      session: '24x5',
    };
  }

  async getQuotes(symbols) {
    const list = (Array.isArray(symbols) ? symbols : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    let online = false;
    try {
      await this.ensureConnected();
      online = true;
    } catch {
      online = false;
    }

    const resolved = [];
    const waitIds = [];

    for (const raw of list) {
      const entry = await this.resolveSymbol(raw, { allowOffline: true });
      if (!entry) continue;
      resolved.push({ raw, entry });
      if (online && entry.symbolId > 0) {
        try {
          await this.ensureSpotSubscribed(entry.symbolId, true);
          if (!this.latestSpots.has(entry.symbolId)) {
            waitIds.push(entry.symbolId);
          }
        } catch {
          // ignore spot subscribe error; fall back to cached spot/bar below
        }
      }
    }

    if (waitIds.length > 0) {
      await Promise.all(
        waitIds.map(
          (symbolId) =>
            new Promise((resolve) => {
              if (this.latestSpots.has(symbolId)) {
                resolve();
                return;
              }
              let set = this.spotWaiters.get(symbolId);
              if (!set) {
                set = new Set();
                this.spotWaiters.set(symbolId, set);
              }
              const timer = setTimeout(() => {
                set.delete(done);
                resolve();
              }, 1_200);
              const done = () => {
                clearTimeout(timer);
                resolve();
              };
              set.add(done);
            })
        )
      );
    }

    const quotes = {};
    for (const { raw, entry } of resolved) {
      const snap = entry.symbolId > 0 ? this.latestSpots.get(entry.symbolId) : null;
      if (snap) {
        quotes[raw] = {
          lp: snap.lp,
          bid: snap.bid,
          ask: snap.ask,
          ch: snap.ch,
          chp: snap.chp,
          market: 'ctrader',
        };
        continue;
      }
      // Fallback to latest cached bar close when offline / weekend maintenance
      for (const tfTry of ['5', '15', '60', '1', '240', 'D']) {
        const mem = this.getDiskCache(entry.symbolName, tfTry);
        if (mem.bars.length > 0) {
          const lastBar = mem.bars[mem.bars.length - 1];
          quotes[raw] = {
            lp: lastBar.close,
            bid: lastBar.close,
            ask: lastBar.close,
            ch: null,
            chp: null,
            market: 'ctrader',
          };
          break;
        }
      }
    }
    return quotes;
  }

  async watchQuotes(symbols, { onData, onError }) {
    const list = (Array.isArray(symbols) ? symbols : [])
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    if (list.length === 0) return { async stop() {} };

    let stopped = false;
    const cleanups = [];

    try {
      await this.ensureConnected();
      for (const raw of list) {
        if (stopped) break;
        const entry = await this.resolveSymbol(raw);
        if (!entry) continue;

        let listeners = this.spotListeners.get(entry.symbolId);
        if (!listeners) {
          listeners = new Set();
          this.spotListeners.set(entry.symbolId, listeners);
        }
        const cb = (spot) => {
          if (!stopped) onData(raw, spot);
        };
        listeners.add(cb);
        try {
          await this.ensureSpotSubscribed(entry.symbolId, false);
        } catch (err) {
          listeners.delete(cb);
          if (listeners.size === 0) this.spotListeners.delete(entry.symbolId);
          throw err;
        }
        const existing = this.latestSpots.get(entry.symbolId);
        if (existing && !stopped) {
          onData(raw, { ...existing });
        }

        cleanups.push(async () => {
          const cur = this.spotListeners.get(entry.symbolId);
          cur?.delete(cb);
          if (cur && cur.size === 0) this.spotListeners.delete(entry.symbolId);
          await this.releaseSpotSubscription(entry.symbolId);
        });
      }
    } catch (err) {
      if (cleanups.length > 0) {
        await Promise.allSettled(cleanups.splice(0).map((fn) => fn()));
      }
      onError?.(err);
    }

    return {
      stop: async () => {
        if (stopped) return;
        stopped = true;
        await Promise.allSettled(cleanups.splice(0).map((fn) => fn()));
      },
    };
  }

  async watchCandle(symbol, timeframe, { onBar, onError }) {
    const { tfKey, cfg } = resolveCtraderTf(timeframe);
    const baseTfKey = cfg.resampleFrom || tfKey;
    const baseCfg = TF_CONFIG[baseTfKey] || TF_CONFIG['5'];

    let stopped = false;
    let activeEntry = null;
    let listenerCb = null;
    let listenerAdded = false;
    let spotAcquired = false;
    let trendbarIncremented = false;
    const subKeyOf = (id) => `${id}|${baseTfKey}`;

    const cleanupSubscription = async () => {
      if (!activeEntry) return;
      const sKey = subKeyOf(activeEntry.symbolId);
      if (listenerAdded && listenerCb) {
        listenerAdded = false;
        const listeners = this.trendbarListeners.get(sKey);
        listeners?.delete(listenerCb);
        if (listeners && listeners.size === 0) this.trendbarListeners.delete(sKey);
      }
      if (trendbarIncremented) {
        trendbarIncremented = false;
        const cur = (this.trendbarSubCounts.get(sKey) || 1) - 1;
        if (cur > 0) {
          this.trendbarSubCounts.set(sKey, cur);
        } else {
          this.trendbarSubCounts.delete(sKey);
          if (this.ws && this.ws.readyState === WebSocket.OPEN && this.accountId) {
            try {
              await this.sendRawRateLimited(PAYLOAD.UNSUBSCRIBE_LIVE_TRENDBAR_REQ, {
                ctidTraderAccountId: this.accountId,
                symbolId: activeEntry.symbolId,
                period: baseCfg.enumName,
              });
            } catch {
              // ignore teardown errors
            }
          }
        }
      }
      if (spotAcquired) {
        spotAcquired = false;
        await this.releaseSpotSubscription(activeEntry.symbolId);
      }
    };

    const isResampled = Boolean(cfg.resampleFrom);
    let activeBucketKey = null;
    let activeBucketTime = null;
    const activeSubBars = new Map();
    let warmupDone = !isResampled;
    const pendingSubBars = [];

    const mergeAndEmit = (subBar) => {
      if (stopped) return;
      if (!isResampled) {
        onBar(subBar);
        return;
      }
      const bucketMs = cfg.stepMs;
      const preserveFirst = Boolean(cfg.monthlyFactor || bucketMs >= 86_400_000);
      const bucketKey = ctraderBucketKey(subBar.time, bucketMs, cfg.monthlyFactor);
      if (activeBucketKey !== bucketKey) {
        activeBucketKey = bucketKey;
        activeBucketTime = preserveFirst ? subBar.time : bucketKey;
        activeSubBars.clear();
      } else if (preserveFirst && (activeBucketTime == null || subBar.time < activeBucketTime)) {
        activeBucketTime = subBar.time;
      }
      activeSubBars.set(subBar.time, subBar);
      const ordered = [...activeSubBars.values()].sort((a, b) => a.time - b.time);
      if (ordered.length === 0) return;
      let high = ordered[0].high;
      let low = ordered[0].low;
      let volume = 0;
      for (const b of ordered) {
        if (b.high > high) high = b.high;
        if (b.low < low) low = b.low;
        volume += b.volume ?? 0;
      }
      onBar({
        time: activeBucketTime ?? ordered[0].time,
        open: ordered[0].open,
        high,
        low,
        close: ordered[ordered.length - 1].close,
        volume,
      });
    };

    try {
      const entry = await this.resolveSymbol(symbol);
      if (!entry) {
        throw new Error(`cTrader symbol not found: ${symbol}`);
      }
      if (stopped) return { async stop() {} };
      activeEntry = entry;

      const sKey = subKeyOf(entry.symbolId);
      let listeners = this.trendbarListeners.get(sKey);
      if (!listeners) {
        listeners = new Set();
        this.trendbarListeners.set(sKey, listeners);
      }

      listenerCb = (subBar) => {
        if (stopped) return;
        if (!isResampled) {
          onBar(subBar);
          return;
        }
        if (!warmupDone) {
          pendingSubBars.push(subBar);
          if (pendingSubBars.length > 500) pendingSubBars.shift();
          return;
        }
        mergeAndEmit(subBar);
      };
      listeners.add(listenerCb);
      listenerAdded = true;

      if (isResampled) {
        const now = Date.now();
        const bucketMs = cfg.stepMs;
        const targetBucketKey = ctraderBucketKey(now, bucketMs, cfg.monthlyFactor);
        let warmupStart;
        if (cfg.monthlyFactor && cfg.monthlyFactor > 1) {
          const d = new Date(now + 3 * 3_600_000);
          const idx = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / cfg.monthlyFactor) * cfg.monthlyFactor;
          warmupStart = Date.UTC(Math.floor(idx / 12), idx % 12, 1) - 86_400_000;
        } else if (bucketMs >= 86_400_000) {
          const days = Math.max(1, Math.round(bucketMs / 86_400_000));
          const dayIdx = Math.floor((now + 3 * 3_600_000) / 86_400_000);
          warmupStart = Math.floor(dayIdx / days) * days * 86_400_000 - 3 * 3_600_000;
        } else {
          warmupStart = Math.floor(now / bucketMs) * bucketMs;
        }
        this.fetchNativeRange(entry, baseTfKey, warmupStart, now)
          .then((bars) => {
            if (stopped || !Array.isArray(bars)) return;
            const preserveFirst = Boolean(cfg.monthlyFactor || bucketMs >= 86_400_000);
            for (const b of bars) {
              if (!b || !Number.isFinite(b.close)) continue;
              if (ctraderBucketKey(b.time, bucketMs, cfg.monthlyFactor) !== targetBucketKey) continue;
              activeBucketKey = targetBucketKey;
              if (preserveFirst) {
                activeBucketTime = activeBucketTime == null ? b.time : Math.min(activeBucketTime, b.time);
              } else {
                activeBucketTime = targetBucketKey;
              }
              activeSubBars.set(b.time, b);
            }
          })
          .catch(() => {
            // Proceed gracefully with live bars if warmup fails
          })
          .finally(() => {
            if (stopped) return;
            warmupDone = true;
            const queued = pendingSubBars.splice(0);
            for (const sb of queued) {
              mergeAndEmit(sb);
            }
          });
      }

      await this.ensureSpotSubscribed(entry.symbolId, false);
      spotAcquired = true;
      const prevCnt = this.trendbarSubCounts.get(sKey) || 0;
      this.trendbarSubCounts.set(sKey, prevCnt + 1);
      trendbarIncremented = true;
      if (prevCnt === 0) {
        try {
          await this.enqueueRequest(PAYLOAD.SUBSCRIBE_LIVE_TRENDBAR_REQ, {
            ctidTraderAccountId: this.accountId,
            symbolId: entry.symbolId,
            period: baseCfg.enumName,
          });
        } catch (err) {
          if (!String(err?.message || err).includes('ALREADY_SUBSCRIBED')) {
            throw err;
          }
        }
      }
    } catch (err) {
      await cleanupSubscription().catch(() => {});
      onError?.(err);
    }

    return {
      stop: async () => {
        if (stopped) return;
        stopped = true;
        await cleanupSubscription();
      },
    };
  }

  getDiskCache(symbolName, tfKey) {
    const cacheKey = `${symbolName}|${tfKey}`;
    let mem = this.diskCache.get(cacheKey);
    if (mem) {
      // LRU touch
      this.diskCache.delete(cacheKey);
      this.diskCache.set(cacheKey, mem);
      return mem;
    }

    mem = { bars: [], covered: [] };
    const filePath = path.join(
      cacheRootDir,
      `${sanitizeCacheName(symbolName)}_${sanitizeCacheName(tfKey)}.json`
    );
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          mem.bars = parsed;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.bars)) mem.bars = parsed.bars;
          if (Array.isArray(parsed.covered)) mem.covered = parsed.covered;
        }
      } catch {
        // ignore malformed cache file
      }
    }
    this.diskCache.set(cacheKey, mem);
    while (this.diskCache.size > 12) {
      const oldestKey = this.diskCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.diskCache.delete(oldestKey);
    }
    return mem;
  }

  scheduleDiskCachePersist(cacheKey, filePath, mem) {
    const existingTimer = this.diskCacheTimers.get(cacheKey);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      this.diskCacheTimers.delete(cacheKey);
      const snapshot = JSON.stringify({
        bars: mem.bars.slice(),
        covered: mem.covered.slice(),
      });
      const prevChain = this.diskCacheWriteChains.get(cacheKey) || Promise.resolve();
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      const nextChain = prevChain
        .then(async () => {
          await fs.promises.mkdir(cacheRootDir, { recursive: true });
          await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
          await fs.promises.rename(tmpPath, filePath);
        })
        .catch(async () => {
          try {
            await fs.promises.unlink(tmpPath);
          } catch {
            // ignore cleanup failure
          }
        })
        .finally(() => {
          if (this.diskCacheWriteChains.get(cacheKey) === nextChain) {
            this.diskCacheWriteChains.delete(cacheKey);
          }
        });
      this.diskCacheWriteChains.set(cacheKey, nextChain);
    }, 500);
    if (typeof timer.unref === 'function') timer.unref();
    this.diskCacheTimers.set(cacheKey, timer);
  }

  mergeCoveredRange(ranges, fromMs, toMs) {
    const sorted = [...ranges, [fromMs, toMs]].sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [s, e] of sorted) {
      const last = out[out.length - 1];
      if (!last || s > last[1] + 60_000) {
        out.push([s, e]);
      } else if (e > last[1]) {
        last[1] = e;
      }
    }
    return out;
  }

  isRangeCovered(ranges, fromMs, toMs) {
    for (const [s, e] of ranges) {
      if (s <= fromMs && e >= toMs) return true;
    }
    return false;
  }

  mergeIntoDiskCache(symbolName, tfKey, incoming, coveredFrom, coveredTo) {
    const mem = this.getDiskCache(symbolName, tfKey);
    if (incoming && incoming.length > 0) {
      const byTime = new Map();
      for (const b of mem.bars) byTime.set(b.time, b);
      for (const b of incoming) byTime.set(b.time, b);
      mem.bars = [...byTime.values()].sort((a, b) => a.time - b.time);
    }
    if (coveredFrom !== undefined && coveredTo !== undefined && coveredTo > coveredFrom) {
      mem.covered = this.mergeCoveredRange(mem.covered, coveredFrom, coveredTo);
    }

    const cacheKey = `${symbolName}|${tfKey}`;
    const filePath = path.join(
      cacheRootDir,
      `${sanitizeCacheName(symbolName)}_${sanitizeCacheName(tfKey)}.json`
    );
    this.scheduleDiskCachePersist(cacheKey, filePath, mem);
  }

  decodeTrendbars(rawList, digits, liveCloseFallback = null) {
    const scale = Math.pow(10, Math.min(Math.max(digits ?? 2, 0), 8));
    const round = (val) => Math.round(val * scale) / scale;
    const out = [];
    for (const tb of rawList || []) {
      const mins = Number(tb.utcTimestampInMinutes);
      if (!Number.isFinite(mins) || mins <= 0) continue;
      const lowInt = Number(tb.low ?? 0);
      const openInt = lowInt + Number(tb.deltaOpen ?? 0);
      const highInt = lowInt + Number(tb.deltaHigh ?? 0);
      const lowVal = round(lowInt / 100_000);
      const highVal = round(highInt / 100_000);
      const closeVal =
        tb.deltaClose != null
          ? round((lowInt + Number(tb.deltaClose)) / 100_000)
          : liveCloseFallback != null
            ? round(liveCloseFallback)
            : lowVal;
      out.push({
        time: mins * 60_000,
        open: round(openInt / 100_000),
        high: liveCloseFallback != null ? Math.max(highVal, closeVal) : highVal,
        low: liveCloseFallback != null ? Math.min(lowVal, closeVal) : lowVal,
        close: closeVal,
        volume: Number(tb.volume ?? 0),
      });
    }
    return out;
  }

  async fetchNativeRange(symEntry, tfKey, fromMs, toMs) {
    const cfg = TF_CONFIG[tfKey];
    if (!cfg || !cfg.period) {
      throw new Error(`Unsupported native cTrader period: ${tfKey}`);
    }

    const mem = this.getDiskCache(symEntry.symbolName, tfKey);
    const safeEnd = Math.min(Date.now(), Math.floor(toMs));
    const isHistorical = safeEnd < Date.now() - cfg.stepMs * 2;
    const cachedSlice = mem.bars.filter((b) => b.time >= fromMs && b.time <= safeEnd);

    if (isHistorical && this.isRangeCovered(mem.covered, fromMs, safeEnd)) {
      return cachedSlice;
    }

    if (symEntry.offlineOnly || Date.now() < this.connectFailBackoffUntil) {
      if (cachedSlice.length > 0) return cachedSlice;
      throw new Error(this.lastError || 'cTrader error [CANT_ROUTE_REQUEST]: Cannot route request');
    }

    const collected = new Map();
    let curFrom = Math.max(0, Math.floor(fromMs));
    const endMs = safeEnd;
    let guard = 0;

    try {
      while (curFrom < endMs && guard < 40) {
        guard += 1;
        const curTo = Math.min(endMs, curFrom + cfg.chunkMs);
        const res = await this.enqueueRequest(PAYLOAD.GET_TRENDBARS_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId: symEntry.symbolId,
          period: cfg.enumName,
          fromTimestamp: curFrom,
          toTimestamp: curTo,
        });
        const decoded = this.decodeTrendbars(res?.payload?.trendbar || [], symEntry.digits);
        for (const b of decoded) {
          collected.set(b.time, b);
        }
        curFrom = curTo;
      }
    } catch (err) {
      const partial = [...collected.values()].sort((a, b) => a.time - b.time);
      if (partial.length > 0) {
        this.mergeIntoDiskCache(symEntry.symbolName, tfKey, partial);
      }
      const fallback = this.getDiskCache(symEntry.symbolName, tfKey).bars.filter(
        (b) => b.time >= fromMs && b.time <= endMs
      );
      if (fallback.length > 0) {
        return fallback;
      }
      throw err;
    }

    const result = [...collected.values()].sort((a, b) => a.time - b.time);
    const startMs = Math.floor(fromMs);
    const rawCoveredEnd = curFrom >= endMs ? endMs : curFrom;
    const coveredEnd = isHistorical ? rawCoveredEnd : Math.min(rawCoveredEnd, endMs - cfg.stepMs);
    this.mergeIntoDiskCache(
      symEntry.symbolName,
      tfKey,
      result,
      coveredEnd > startMs ? startMs : undefined,
      coveredEnd > startMs ? coveredEnd : undefined
    );
    return result.filter((b) => b.time >= fromMs && b.time <= endMs);
  }

  async fetchNativeCount(symEntry, tfKey, toMs, count) {
    const cfg = TF_CONFIG[tfKey];
    if (!cfg || !cfg.period) {
      throw new Error(`Unsupported native cTrader period: ${tfKey}`);
    }

    const mem = this.getDiskCache(symEntry.symbolName, tfKey);
    const safeEnd = Math.min(Date.now(), Math.floor(toMs));
    const isHistorical = safeEnd < Date.now() - cfg.stepMs * 2;
    const cachedUpTo = mem.bars.filter((b) => b.time <= safeEnd);

    if (isHistorical && cachedUpTo.length >= count) {
      const tail = cachedUpTo.slice(-count);
      if (this.isRangeCovered(mem.covered, tail[0].time, safeEnd)) {
        return tail;
      }
    }

    if (symEntry.offlineOnly || Date.now() < this.connectFailBackoffUntil) {
      if (cachedUpTo.length > 0) return cachedUpTo.slice(-count);
      throw new Error(this.lastError || 'cTrader error [CANT_ROUTE_REQUEST]: Cannot route request');
    }

    const collected = new Map();
    let curTo = safeEnd;
    let earliestFetchedFrom = safeEnd;
    let emptyStreak = 0;
    let guard = 0;

    try {
      while (collected.size < count && emptyStreak < 5 && guard < 35 && curTo > 946_684_800_000) {
        guard += 1;
        const curFrom = Math.max(946_684_800_000, curTo - cfg.chunkMs);
        const res = await this.enqueueRequest(PAYLOAD.GET_TRENDBARS_REQ, {
          ctidTraderAccountId: this.accountId,
          symbolId: symEntry.symbolId,
          period: cfg.enumName,
          fromTimestamp: curFrom,
          toTimestamp: curTo,
        });
        const decoded = this.decodeTrendbars(res?.payload?.trendbar || [], symEntry.digits);
        if (decoded.length === 0) {
          emptyStreak += 1;
        } else {
          emptyStreak = 0;
          earliestFetchedFrom = curFrom;
          for (const b of decoded) {
            collected.set(b.time, b);
          }
        }
        curTo = curFrom - 1;
      }
    } catch (err) {
      const partial = [...collected.values()].sort((a, b) => a.time - b.time);
      if (partial.length > 0) {
        this.mergeIntoDiskCache(symEntry.symbolName, tfKey, partial);
      }
      const fallback = this.getDiskCache(symEntry.symbolName, tfKey).bars.filter(
        (b) => b.time <= safeEnd
      );
      if (fallback.length > 0) {
        return fallback.slice(-count);
      }
      throw err;
    }

    const sorted = [...collected.values()].sort((a, b) => a.time - b.time);
    this.mergeIntoDiskCache(
      symEntry.symbolName,
      tfKey,
      sorted,
      earliestFetchedFrom,
      safeEnd < Date.now() - cfg.stepMs * 2 ? safeEnd : safeEnd - cfg.stepMs
    );
    return sorted.slice(-count);
  }

  async getCandles({ symbol, timeframe, fromMs, toMs, count }) {
    const symEntry = await this.resolveSymbol(symbol, { allowOffline: true });
    if (!symEntry) {
      return { ok: false, reason: 'symbol_not_found', bars: [] };
    }

    const { cfg, tfKey } = resolveCtraderTf(timeframe);

    if (cfg.resampleFrom) {
      const baseKey = cfg.resampleFrom;
      const mult = cfg.mult;
      if (fromMs != null && toMs != null) {
        const baseBars = await this.fetchNativeRange(symEntry, baseKey, fromMs, toMs);
        return {
          ok: true,
          bars: resampleBars(baseBars, cfg.stepMs, cfg),
          ctraderSymbol: symEntry.symbolName,
        };
      }
      const end = toMs != null ? toMs : Date.now();
      const targetCount = Math.min(Math.max(1, count || 1500), 10000);
      const baseCount = Math.min(targetCount * mult, 30000);
      const baseBars = await this.fetchNativeCount(symEntry, baseKey, end, baseCount);
      return {
        ok: true,
        bars: resampleBars(baseBars, cfg.stepMs, cfg).slice(-targetCount),
        ctraderSymbol: symEntry.symbolName,
      };
    }

    if (fromMs != null) {
      const end = toMs != null ? toMs : Date.now();
      const bars = await this.fetchNativeRange(symEntry, tfKey, fromMs, end);
      return { ok: true, bars, ctraderSymbol: symEntry.symbolName };
    }

    const end = toMs != null ? toMs : Date.now();
    const targetCount = Math.min(Math.max(1, count || 1500), 30000);
    const bars = await this.fetchNativeCount(symEntry, tfKey, end, targetCount);
    return { ok: true, bars, ctraderSymbol: symEntry.symbolName };
  }
}

export const ctraderClient = new CTraderClient();

export function getCtraderStatus() {
  return ctraderClient.getStatus();
}

export async function hasCtraderSymbol(symbol) {
  if (!ctraderClient.hasCredentials()) return false;
  try {
    const resolved = await ctraderClient.resolveSymbol(symbol, { allowOffline: true });
    return Boolean(resolved);
  } catch {
    return false;
  }
}

export async function getCtraderCatalog(categoryFilter = 'all') {
  return ctraderClient.getCatalog(categoryFilter);
}

export async function getCtraderCategoryCounts() {
  return ctraderClient.getCategoryCounts();
}

export async function searchCtraderSymbols(q, categoryFilter = 'all', limit = 80) {
  return ctraderClient.searchSymbols(q, categoryFilter, limit);
}

export async function getCtraderSymbolInfo(symbol) {
  return ctraderClient.getSymbolInfo(symbol);
}

export async function getCtraderCandles(opts) {
  return ctraderClient.getCandles(opts);
}

export async function getCtraderQuotes(symbols) {
  return ctraderClient.getQuotes(symbols);
}

export async function watchCtraderCandle(symbol, timeframe, handlers) {
  return ctraderClient.watchCandle(symbol, timeframe, handlers);
}

export async function watchCtraderQuotes(symbols, handlers) {
  return ctraderClient.watchQuotes(symbols, handlers);
}

export async function exchangeCtraderOAuthCode(code, redirectUri) {
  const clientId = process.env.CTRADER_CLIENT_ID;
  const clientSecret = process.env.CTRADER_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('Missing CTRADER_CLIENT_ID or CTRADER_CLIENT_SECRET in .env');
  }
  const url = new URL('https://openapi.ctrader.com/apps/token');
  url.searchParams.set('grant_type', 'authorization_code');
  url.searchParams.set('code', code);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('client_secret', clientSecret);
  url.searchParams.set('redirect_uri', redirectUri);

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
  });
  const json = await res.json();
  if (!res.ok || json.errorCode || !json.accessToken) {
    throw new Error(json.description || json.error || `OAuth token exchange failed (${res.status})`);
  }
  updateEnvVars({
    CTRADER_ACCESS_TOKEN: json.accessToken,
    CTRADER_REFRESH_TOKEN: json.refreshToken || '',
  });
  ctraderClient.closeSocket();
  ctraderClient.connectPromise = null;
  return json;
}
