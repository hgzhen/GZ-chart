import path from 'node:path';
import WebSocket from 'ws';
import {
  aggregateBars,
  createProviderDiskCache,
  isRangeCovered,
  mergeBars,
  mergeRanges,
} from './_diskCache.mjs';

const REST_BASES = [
  process.env.OKX_API_BASE,
  'https://www.okx.com',
  'https://app.okx.com',
].filter(Boolean);

const WS_BUSINESS_URL = process.env.OKX_WS_BUSINESS_URL || 'wss://ws.okx.com/ws/v5/business';
const WS_PUBLIC_URL = process.env.OKX_WS_PUBLIC_URL || 'wss://ws.okx.com/ws/v5/public';

const UTC_DAY_MS = 86_400_000;
const UTC_DAILY_CACHE_MAX = 400;
const UTC_DAILY_FAIL_BACKOFF_MS = 30_000;
const UTC_DAILY_NO_TODAY_REFRESH_MS = 5 * 60_000;
const UTC_DAILY_CONCURRENCY = 6;
const INSTRUMENTS_TTL_MS = 30 * 60_000;
const TICKERS_TTL_MS = 3_000;

const TF_CONFIG = {
  '1': { bar: '1m', stepMs: 60_000, factor: 1 },
  '1m': { bar: '1m', stepMs: 60_000, factor: 1 },
  '3': { bar: '3m', stepMs: 180_000, factor: 1 },
  '3m': { bar: '3m', stepMs: 180_000, factor: 1 },
  '5': { bar: '5m', stepMs: 300_000, factor: 1 },
  '5m': { bar: '5m', stepMs: 300_000, factor: 1 },
  '15': { bar: '15m', stepMs: 900_000, factor: 1 },
  '15m': { bar: '15m', stepMs: 900_000, factor: 1 },
  '30': { bar: '30m', stepMs: 1_800_000, factor: 1 },
  '30m': { bar: '30m', stepMs: 1_800_000, factor: 1 },
  '45': { bar: '15m', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '45m': { bar: '15m', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '60': { bar: '1H', stepMs: 3_600_000, factor: 1 },
  '1h': { bar: '1H', stepMs: 3_600_000, factor: 1 },
  '1H': { bar: '1H', stepMs: 3_600_000, factor: 1 },
  '120': { bar: '2H', stepMs: 7_200_000, factor: 1 },
  '2h': { bar: '2H', stepMs: 7_200_000, factor: 1 },
  '2H': { bar: '2H', stepMs: 7_200_000, factor: 1 },
  '180': { bar: '1H', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3h': { bar: '1H', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3H': { bar: '1H', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '240': { bar: '4H', stepMs: 14_400_000, factor: 1 },
  '4h': { bar: '4H', stepMs: 14_400_000, factor: 1 },
  '4H': { bar: '4H', stepMs: 14_400_000, factor: 1 },
  '360': { bar: '6Hutc', stepMs: 21_600_000, factor: 1 },
  '6h': { bar: '6Hutc', stepMs: 21_600_000, factor: 1 },
  '6H': { bar: '6Hutc', stepMs: 21_600_000, factor: 1 },
  '480': { bar: '4H', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '8h': { bar: '4H', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '8H': { bar: '4H', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '720': { bar: '12Hutc', stepMs: 43_200_000, factor: 1 },
  '12h': { bar: '12Hutc', stepMs: 43_200_000, factor: 1 },
  '12H': { bar: '12Hutc', stepMs: 43_200_000, factor: 1 },
  D: { bar: '1Dutc', stepMs: UTC_DAY_MS, factor: 1 },
  '1D': { bar: '1Dutc', stepMs: UTC_DAY_MS, factor: 1 },
  '1d': { bar: '1Dutc', stepMs: UTC_DAY_MS, factor: 1 },
  '4320': { bar: '3Dutc', stepMs: 3 * UTC_DAY_MS, factor: 1 },
  '3d': { bar: '3Dutc', stepMs: 3 * UTC_DAY_MS, factor: 1 },
  '3D': { bar: '3Dutc', stepMs: 3 * UTC_DAY_MS, factor: 1 },
  W: { bar: '1Wutc', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  '1W': { bar: '1Wutc', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  '1w': { bar: '1Wutc', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  M: { bar: '1Mutc', stepMs: 30 * UTC_DAY_MS, factor: 1 },
  '1M': { bar: '1Mutc', stepMs: 30 * UTC_DAY_MS, factor: 1 },
  '1mo': { bar: '1Mutc', stepMs: 30 * UTC_DAY_MS, factor: 1 },
};

const POPULAR_RANK = [
  'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'OKB', 'SUI', 'BNB', 'ADA', 'AVAX',
  'LINK', 'LTC', 'BCH', 'DOT', 'PEPE', 'ARB', 'OP', 'TON', 'APT', 'UNI',
];

const OKX_DEFAULT_CATALOG = {
  okx: [
    { ticker: 'BTCUSDT.P', description: 'BTC/USDT (OKX 永续合约)', type: 'futures', prefix: 'OKX' },
    { ticker: 'ETHUSDT.P', description: 'ETH/USDT (OKX 永续合约)', type: 'futures', prefix: 'OKX' },
    { ticker: 'SOLUSDT.P', description: 'SOL/USDT (OKX 永续合约)', type: 'futures', prefix: 'OKX' },
    { ticker: 'XRPUSDT.P', description: 'XRP/USDT (OKX 永续合约)', type: 'futures', prefix: 'OKX' },
    { ticker: 'DOGEUSDT.P', description: 'DOGE/USDT (OKX 永续合约)', type: 'futures', prefix: 'OKX' },
    { ticker: 'BTCUSDT', description: 'BTC/USDT (OKX 现货)', type: 'crypto', prefix: 'OKX' },
    { ticker: 'ETHUSDT', description: 'ETH/USDT (OKX 现货)', type: 'crypto', prefix: 'OKX' },
    { ticker: 'SOLUSDT', description: 'SOL/USDT (OKX 现货)', type: 'crypto', prefix: 'OKX' },
  ],
};

function resolveTf(tf) {
  const key = String(tf || '60').trim();
  return TF_CONFIG[key] || TF_CONFIG[key.toLowerCase()] || TF_CONFIG['60'];
}

function classifyBase(base) {
  const b = String(base || '').toUpperCase();
  if (/^(XAU|XAG|PAXG|XAUT)/.test(b)) {
    return { category: 'metal', categoryLabel: '贵金属' };
  }
  return { category: 'crypto', categoryLabel: '加密货币' };
}

function priceScaleFromTick(tickSz) {
  const s = String(tickSz || '').trim();
  if (!s || !s.includes('.')) return 1;
  const trimmed = s.replace(/0+$/, '');
  const idx = trimmed.indexOf('.');
  if (idx === -1) return 1;
  const decimals = trimmed.length - idx - 1;
  return Math.pow(10, Math.min(Math.max(decimals, 0), 10));
}

function utcDayStartMs(now = Date.now()) {
  return Math.floor(now / UTC_DAY_MS) * UTC_DAY_MS;
}

function isBaselineValidForDay(entry, todayStart, now = Date.now()) {
  return Boolean(
    entry &&
      Number.isFinite(entry.prevClose) &&
      entry.prevClose > 0 &&
      (entry.dayStartMs === todayStart ||
        (entry.dayStartMs === todayStart + UTC_DAY_MS && entry.dayStartMs - now < 60_000))
  );
}

function needsBaselineRefresh(entry, todayStart, now = Date.now()) {
  if (!isBaselineValidForDay(entry, todayStart, now)) return true;
  if (!entry.hasTodayBar && now - (entry.fetchedAt || 0) >= UTC_DAILY_NO_TODAY_REFRESH_MS) {
    return true;
  }
  return false;
}

function parseOkxBar(row, isSwap) {
  const time = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  const volume = Number(isSwap ? (row[6] ?? row[5] ?? 0) : (row[5] ?? 0));
  if (!Number.isFinite(time) || !Number.isFinite(close)) return null;
  return {
    time,
    open: Number.isFinite(open) ? open : close,
    high: Number.isFinite(high) ? high : close,
    low: Number.isFinite(low) ? low : close,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
  };
}

function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

export function createProvider(ctx = {}) {
  const WsCtor = ctx.WebSocket || WebSocket;
  const cacheDir = path.join(ctx.cacheRoot || path.join(ctx.serverDir || process.cwd(), '.cache'), 'okx');
  const diskCache = createProviderDiskCache({
    cacheDir,
    maxMemEntries: 16,
    maxBarsPerSeries: 15_000,
    maxDiskFiles: 30,
  });

  let activeBaseIdx = 0;
  const instrumentsCache = new Map(); // instType -> { at, list, byCanonical, byInstId }
  const instrumentsInflight = new Map();
  const tickersCache = new Map(); // instType -> { at, map }
  const utcDailyCache = new Map();
  const utcDailyInflight = new Map();
  const utcDailyFailBackoff = new Map();

  function setUtcDailyCache(key, entry) {
    utcDailyCache.delete(key);
    utcDailyCache.set(key, entry);
    while (utcDailyCache.size > UTC_DAILY_CACHE_MAX) {
      const oldest = utcDailyCache.keys().next().value;
      if (oldest === undefined) break;
      utcDailyCache.delete(oldest);
    }
  }

  function setUtcDailyFailBackoff(key, retryAt) {
    utcDailyFailBackoff.delete(key);
    utcDailyFailBackoff.set(key, retryAt);
    while (utcDailyFailBackoff.size > UTC_DAILY_CACHE_MAX) {
      const oldest = utcDailyFailBackoff.keys().next().value;
      if (oldest === undefined) break;
      utcDailyFailBackoff.delete(oldest);
    }
  }

  async function okxFetchJson(pathname, timeoutMs = 10_000) {
    let lastErr = null;
    for (let i = 0; i < REST_BASES.length; i += 1) {
      const idx = (activeBaseIdx + i) % REST_BASES.length;
      const base = REST_BASES[idx];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(`${base}${pathname}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json();
        if (json && json.code !== undefined && String(json.code) !== '0') {
          throw new Error(`OKX code ${json.code}: ${json.msg || 'error'}`);
        }
        activeBaseIdx = idx;
        return json;
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('OKX REST request failed');
  }

  async function loadInstruments(instType) {
    const cached = instrumentsCache.get(instType);
    if (cached && Date.now() - cached.at < INSTRUMENTS_TTL_MS) {
      return cached;
    }
    if (instrumentsInflight.has(instType)) {
      return instrumentsInflight.get(instType);
    }
    const task = (async () => {
      try {
        const json = await okxFetchJson(`/api/v5/public/instruments?instType=${instType}`, 12_000);
        const rows = Array.isArray(json?.data) ? json.data : [];
        const list = [];
        const byCanonical = new Map();
        const byInstId = new Map();

        for (const r of rows) {
          if (!r || r.state !== 'live' || !r.instId) continue;
          const instId = String(r.instId).toUpperCase();
          const isSwap = instType === 'SWAP';
          const parts = instId.split('-');
          const base = isSwap ? String(parts[0] || '').toUpperCase() : String(r.baseCcy || parts[0] || '').toUpperCase();
          const quote = isSwap ? String(parts[1] || '').toUpperCase() : String(r.quoteCcy || parts[1] || '').toUpperCase();
          if (!base || !quote) continue;
          const ticker = isSwap ? `${base}${quote}.P` : `${base}${quote}`;
          const canonical = `OKX:${ticker}`;
          const cls = classifyBase(base);
          const item = {
            symbol: canonical,
            ticker,
            instId,
            instType,
            isSwap,
            exchange: 'OKX',
            prefix: 'OKX',
            source: 'okx',
            market: isSwap ? 'okx_futures' : 'okx_spot',
            base,
            quote,
            settleCcy: r.settleCcy || quote,
            ctType: r.ctType || '',
            tickSz: r.tickSz || '0.01',
            pricescale: priceScaleFromTick(r.tickSz),
            category: cls.category,
            categoryLabel: cls.categoryLabel,
            type: isSwap ? 'futures' : 'crypto',
            description: isSwap
              ? `${base}/${quote} (OKX ${r.ctType === 'inverse' ? '币本位永续' : '永续合约'})`
              : `${base}/${quote} (OKX 现货)`,
          };
          list.push(item);
          byCanonical.set(canonical, item);
          byCanonical.set(ticker, item);
          byInstId.set(instId, item);
        }

        const entry = { at: Date.now(), list, byCanonical, byInstId };
        instrumentsCache.set(instType, entry);
        return entry;
      } catch (err) {
        if (cached) return cached;
        throw err;
      } finally {
        instrumentsInflight.delete(instType);
      }
    })();
    instrumentsInflight.set(instType, task);
    return task;
  }

  function heuristicParseSymbol(raw) {
    const s = String(raw || '').trim().toUpperCase();
    const rest = s.startsWith('OKX:') ? s.slice(4) : s;
    if (!rest) return null;
    if (rest.endsWith('-SWAP')) {
      const parts = rest.split('-');
      const base = parts[0] || '';
      const quote = parts[1] || 'USDT';
      return {
        symbol: `OKX:${base}${quote}.P`,
        ticker: `${base}${quote}.P`,
        instId: rest,
        instType: 'SWAP',
        isSwap: true,
        pricescale: 100,
      };
    }
    if (rest.includes('-')) {
      const parts = rest.split('-');
      const base = parts[0] || '';
      const quote = parts[1] || 'USDT';
      return {
        symbol: `OKX:${base}${quote}`,
        ticker: `${base}${quote}`,
        instId: rest,
        instType: 'SPOT',
        isSwap: false,
        pricescale: 100,
      };
    }
    const isSwap = rest.endsWith('.P') || rest.endsWith('.PERP');
    const clean = rest.replace(/\.(P|PERP)$/i, '');
    const m = clean.match(/^([A-Z0-9]+?)(USDT|USDC|USD|BTC|ETH|EUR)$/);
    if (!m) return null;
    const [, base, quote] = m;
    return {
      symbol: isSwap ? `OKX:${base}${quote}.P` : `OKX:${base}${quote}`,
      ticker: isSwap ? `${base}${quote}.P` : `${base}${quote}`,
      instId: isSwap ? `${base}-${quote}-SWAP` : `${base}-${quote}`,
      instType: isSwap ? 'SWAP' : 'SPOT',
      isSwap,
      pricescale: 100,
    };
  }

  async function resolveInstrument(rawSymbol) {
    const s = String(rawSymbol || '').trim().toUpperCase();
    const rest = s.startsWith('OKX:') ? s.slice(4) : s;
    if (!rest) return null;
    const isLikelySwap = rest.endsWith('.P') || rest.endsWith('.PERP') || rest.endsWith('-SWAP');
    const order = isLikelySwap ? ['SWAP', 'SPOT'] : ['SPOT', 'SWAP'];

    for (const instType of order) {
      try {
        const inst = await loadInstruments(instType);
        const hit =
          inst.byCanonical.get(`OKX:${rest}`) ||
          inst.byCanonical.get(rest) ||
          inst.byInstId.get(rest);
        if (hit) return hit;
      } catch {
        // fall through to heuristic
      }
    }
    return heuristicParseSymbol(s);
  }

  async function getCatalog(marketFilter = 'all', categoryFilter = 'all') {
    const m = String(marketFilter || 'all').toLowerCase();
    const cat = String(categoryFilter || 'all').toLowerCase();
    const types = m === 'okx_futures' ? ['SWAP'] : m === 'okx_spot' ? ['SPOT'] : ['SWAP', 'SPOT'];
    const settled = await Promise.allSettled(types.map((t) => loadInstruments(t)));
    let items = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') items.push(...r.value.list);
    }
    if (cat && cat !== 'all') {
      items = items.filter((it) => it.category === cat);
    }
    return items.sort((a, b) => {
      const ra = POPULAR_RANK.indexOf(a.base);
      const rb = POPULAR_RANK.indexOf(b.base);
      if (ra !== -1 || rb !== -1) {
        return (ra === -1 ? 999 : ra) - (rb === -1 ? 999 : rb);
      }
      if (a.quote === 'USDT' && b.quote !== 'USDT') return -1;
      if (b.quote === 'USDT' && a.quote !== 'USDT') return 1;
      return a.ticker.localeCompare(b.ticker);
    });
  }

  async function getCategoryCounts(marketFilter = 'all') {
    const items = await getCatalog(marketFilter, 'all');
    const counts = { all: items.length, crypto: 0, stock: 0, tradfi: 0, index: 0, forex: 0, metal: 0, commodity: 0 };
    for (const it of items) {
      if (counts[it.category] !== undefined) counts[it.category] += 1;
    }
    return counts;
  }

  async function searchSymbols(query = '', marketFilter = 'all', categoryFilter = 'all', limit = 60) {
    const items = await getCatalog(marketFilter, categoryFilter);
    const q = String(query || '').trim().toUpperCase().replace(/^OKX:/, '');
    if (!q) {
      const usdtFirst = items.filter((it) => it.quote === 'USDT');
      return (usdtFirst.length > 0 ? usdtFirst : items).slice(0, limit);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const it of items) {
      const hay = `${it.ticker} ${it.instId} ${it.base} ${it.description} ${it.categoryLabel}`.toUpperCase();
      if (!tokens.every((tok) => hay.includes(tok))) continue;
      let score = 0;
      if (it.ticker === q || it.instId === q) score = 100;
      else if (it.base === q && it.quote === 'USDT' && it.isSwap) score = 95;
      else if (it.base === q && it.quote === 'USDT') score = 90;
      else if (it.ticker.startsWith(q)) score = 80;
      else if (it.base.startsWith(q)) score = 70;
      else score = 40;
      if (it.quote === 'USDT') score += 5;
      if (it.isSwap) score += 2;
      scored.push({ it, score });
    }
    scored.sort((a, b) => b.score - a.score || a.it.ticker.localeCompare(b.it.ticker));
    return scored.slice(0, limit).map((s) => s.it);
  }

  async function getSymbolInfo(rawSymbol) {
    const info = await resolveInstrument(rawSymbol);
    if (!info) return null;
    return {
      symbol: info.symbol,
      ticker: info.ticker,
      exchange: 'OKX',
      description: info.description || info.ticker,
      type: info.type || (info.isSwap ? 'futures' : 'crypto'),
      session: '24x7',
      timezone: 'UTC',
      pricescale: info.pricescale || 100,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
    };
  }

  async function getCandles({ symbol, timeframe, fromMs, toMs, count = 1500 }) {
    const info = await resolveInstrument(symbol);
    if (!info) throw new Error(`Unknown OKX symbol: ${symbol}`);
    const tf = resolveTf(timeframe);
    const cacheKey = `${info.instId}|${tf.bar}`;
    const series = diskCache.loadSeries(cacheKey);
    const now = Date.now();
    const effToMs = Number.isFinite(toMs) ? Math.min(toMs, now) : now;
    const isLatestRequest = !Number.isFinite(toMs) || now - effToMs < tf.stepMs * 2;
    const targetRaw = Math.min(Math.max(10, Math.ceil(count * tf.factor) + tf.factor * 2), 3000);
    const estFromMs = Number.isFinite(fromMs) ? fromMs : effToMs - targetRaw * tf.stepMs;

    const finalize = (rawBars) => {
      let out = rawBars;
      if (Number.isFinite(fromMs)) out = out.filter((b) => b.time >= fromMs);
      if (Number.isFinite(toMs)) out = out.filter((b) => b.time <= effToMs);
      if (tf.bucketMs) {
        out = aggregateBars(out, tf.bucketMs);
      }
      if (!Number.isFinite(fromMs) && out.length > count) {
        out = out.slice(-count);
      }
      return {
        bars: out,
        source: 'okx',
        market: info.isSwap ? 'okx_futures' : 'okx_spot',
        symbol: info.symbol,
      };
    };

    // Serve directly from bounded disk/memory cache when covered
    if (!isLatestRequest && isRangeCovered(series.coveredRanges, estFromMs, effToMs)) {
      return finalize(series.bars);
    }
    if (isLatestRequest && series.bars.length > 0) {
      const newest = series.bars[series.bars.length - 1];
      if (now - newest.time < Math.min(tf.stepMs * 0.5, 15_000)) {
        const sliced = series.bars.filter((b) => b.time <= effToMs);
        if (sliced.length >= targetRaw) {
          return finalize(sliced);
        }
      }
    }

    const fetched = [];
    let oldestTs = null;
    let earliestFetched = null;
    let newestFetched = null;

    if (isLatestRequest) {
      const firstJson = await okxFetchJson(
        `/api/v5/market/candles?instId=${encodeURIComponent(info.instId)}&bar=${encodeURIComponent(tf.bar)}&limit=300`
      );
      const rows = Array.isArray(firstJson?.data) ? firstJson.data : [];
      for (const r of rows) {
        const b = parseOkxBar(r, info.isSwap);
        if (!b) continue;
        fetched.push(b);
        if (oldestTs === null || b.time < oldestTs) oldestTs = b.time;
        if (earliestFetched === null || b.time < earliestFetched) earliestFetched = b.time;
        if (newestFetched === null || b.time > newestFetched) newestFetched = b.time;
      }
      if (rows.length < 300) {
        oldestTs = null; // exhausted
      }
    } else {
      oldestTs = Math.floor(effToMs) + 1;
    }

    let pages = 0;
    const maxPages = 30;
    while (oldestTs !== null && pages < maxPages) {
      const needMoreByCount = !Number.isFinite(fromMs) && fetched.length < targetRaw;
      const needMoreByFrom = Number.isFinite(fromMs) && oldestTs > fromMs;
      if (!needMoreByCount && !needMoreByFrom) break;

      if (pages >= 5) {
        await new Promise((r) => setTimeout(r, 80));
      }
      const histJson = await okxFetchJson(
        `/api/v5/market/history-candles?instId=${encodeURIComponent(info.instId)}&bar=${encodeURIComponent(tf.bar)}&after=${oldestTs}&limit=100`
      );
      const rows = Array.isArray(histJson?.data) ? histJson.data : [];
      pages += 1;
      if (rows.length === 0) break;

      let minPageTs = Infinity;
      for (const r of rows) {
        const b = parseOkxBar(r, info.isSwap);
        if (!b) continue;
        fetched.push(b);
        if (b.time < minPageTs) minPageTs = b.time;
        if (earliestFetched === null || b.time < earliestFetched) earliestFetched = b.time;
        if (newestFetched === null || b.time > newestFetched) newestFetched = b.time;
      }
      if (!Number.isFinite(minPageTs) || minPageTs >= oldestTs || rows.length < 100) {
        break;
      }
      oldestTs = minPageTs;
    }

    if (fetched.length > 0) {
      const merged = mergeBars(series.bars, fetched);
      const nextRanges = mergeRanges(
        [
          ...series.coveredRanges,
          ...(earliestFetched !== null && newestFetched !== null
            ? [{ from: earliestFetched, to: newestFetched }]
            : []),
        ],
        tf.stepMs
      );
      const result = finalize(merged);
      series.bars = merged;
      series.coveredRanges = nextRanges;
      diskCache.saveSeries(cacheKey, series, tf.stepMs);
      return result;
    }

    return finalize(series.bars);
  }

  async function fetchUtcDailyBaseline(instId, isSwap, todayStart) {
    const key = instId;
    const now = Date.now();
    const existing = utcDailyCache.get(key);
    const backoffUntil = utcDailyFailBackoff.get(key) || 0;
    if (backoffUntil > now) return existing || null;
    if (backoffUntil > 0) utcDailyFailBackoff.delete(key);

    const inflightKey = `${key}|${todayStart}`;
    if (utcDailyInflight.has(inflightKey)) return utcDailyInflight.get(inflightKey);

    const task = (async () => {
      try {
        const json = await okxFetchJson(
          `/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=1Dutc&limit=2`,
          8_000
        );
        const rows = Array.isArray(json?.data) ? json.data : [];
        const parsed = rows
          .map((r) => parseOkxBar(r, isSwap))
          .filter(Boolean)
          .sort((a, b) => a.time - b.time);
        if (parsed.length === 0) {
          setUtcDailyFailBackoff(key, Date.now() + UTC_DAILY_FAIL_BACKOFF_MS);
          return existing || null;
        }
        const fetchedAt = Date.now();
        const newest = parsed[parsed.length - 1];
        const prevEntry = utcDailyCache.get(key);
        let nextEntry;
        if (newest.time >= todayStart) {
          const prevClose = parsed.length >= 2 ? parsed[parsed.length - 2].close : newest.open;
          if (!Number.isFinite(prevClose) || prevClose <= 0) {
            setUtcDailyFailBackoff(key, fetchedAt + UTC_DAILY_FAIL_BACKOFF_MS);
            return prevEntry || null;
          }
          const keepLive =
            prevEntry &&
            prevEntry.dayStartMs === newest.time &&
            prevEntry.hasTodayBar &&
            (prevEntry.wsUpdatedAt || 0) > fetchedAt;
          nextEntry = {
            dayStartMs: newest.time,
            prevClose,
            open: newest.open,
            high: keepLive ? prevEntry.high : newest.high,
            low: keepLive ? prevEntry.low : newest.low,
            volume: keepLive ? prevEntry.volume : newest.volume,
            hasTodayBar: true,
            fetchedAt,
            wsUpdatedAt: keepLive ? prevEntry.wsUpdatedAt : fetchedAt,
          };
        } else {
          if (!Number.isFinite(newest.close) || newest.close <= 0) {
            setUtcDailyFailBackoff(key, fetchedAt + UTC_DAILY_FAIL_BACKOFF_MS);
            return prevEntry || null;
          }
          nextEntry = {
            dayStartMs: todayStart,
            prevClose: newest.close,
            open: null,
            high: null,
            low: null,
            volume: 0,
            hasTodayBar: false,
            fetchedAt,
            wsUpdatedAt: 0,
          };
        }
        setUtcDailyCache(key, nextEntry);
        utcDailyFailBackoff.delete(key);
        return nextEntry;
      } catch {
        setUtcDailyFailBackoff(key, Date.now() + UTC_DAILY_FAIL_BACKOFF_MS);
        return utcDailyCache.get(key) || null;
      }
    })().finally(() => {
      utcDailyInflight.delete(inflightKey);
    });

    utcDailyInflight.set(inflightKey, task);
    return task;
  }

  async function ensureUtcDailyBaselines(items) {
    const now = Date.now();
    const todayStart = utcDayStartMs(now);
    const toFetch = items.filter((it) =>
      needsBaselineRefresh(utcDailyCache.get(it.instId), todayStart, now)
    );
    if (toFetch.length === 0) return;

    let cursor = 0;
    const workers = Math.min(UTC_DAILY_CONCURRENCY, toFetch.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (cursor < toFetch.length) {
          const idx = cursor++;
          const it = toFetch[idx];
          if (!it) break;
          await fetchUtcDailyBaseline(it.instId, it.isSwap, todayStart);
        }
      })
    );
  }

  function buildNormalizedQuote(lp, entry, ticker, now = Date.now()) {
    const todayStart = utcDayStartMs(now);
    const valid = isBaselineValidForDay(entry, todayStart, now);
    const sodUtc0 = Number(ticker?.sodUtc0);
    const prevClose = valid
      ? entry.prevClose
      : Number.isFinite(sodUtc0) && sodUtc0 > 0
        ? sodUtc0
        : null;
    const openPrice = valid && entry.hasTodayBar && Number.isFinite(entry.open)
      ? entry.open
      : prevClose;

    let highPrice = null;
    let lowPrice = null;
    let volume = null;
    if (valid && entry.hasTodayBar) {
      if (Number.isFinite(lp)) {
        if (!Number.isFinite(entry.high) || lp > entry.high) entry.high = lp;
        if (!Number.isFinite(entry.low) || lp < entry.low) entry.low = lp;
      }
      highPrice = Number.isFinite(entry.high) ? entry.high : lp;
      lowPrice = Number.isFinite(entry.low) ? entry.low : lp;
      volume = Number.isFinite(entry.volume) ? entry.volume : 0;
    } else if (ticker) {
      const h = Number(ticker.high24h);
      const l = Number(ticker.low24h);
      const v = Number(ticker.volCcy24h ?? ticker.vol24h);
      if (Number.isFinite(h)) highPrice = h;
      if (Number.isFinite(l)) lowPrice = l;
      if (Number.isFinite(v)) volume = v;
    }

    const ch =
      Number.isFinite(lp) && Number.isFinite(prevClose) && prevClose > 0
        ? lp - prevClose
        : null;
    const chp =
      Number.isFinite(ch) && Number.isFinite(prevClose) && prevClose > 0
        ? (ch / prevClose) * 100
        : null;

    const bid = Number(ticker?.bidPx);
    const ask = Number(ticker?.askPx);
    const bidSize = Number(ticker?.bidSz);
    const askSize = Number(ticker?.askSz);

    return {
      ...(Number.isFinite(lp) ? { lp } : {}),
      ...(Number.isFinite(ch) ? { ch } : {}),
      ...(Number.isFinite(chp) ? { chp } : {}),
      ...(Number.isFinite(openPrice) ? { open_price: openPrice } : {}),
      ...(Number.isFinite(prevClose) ? { prev_close_price: prevClose } : {}),
      ...(Number.isFinite(highPrice) ? { high_price: highPrice } : {}),
      ...(Number.isFinite(lowPrice) ? { low_price: lowPrice } : {}),
      ...(Number.isFinite(volume) ? { volume } : {}),
      ...(Number.isFinite(bid) ? { bid } : {}),
      ...(Number.isFinite(ask) ? { ask } : {}),
      ...(Number.isFinite(bidSize) ? { bid_size: bidSize } : {}),
      ...(Number.isFinite(askSize) ? { ask_size: askSize } : {}),
      ts: now,
    };
  }

  async function loadTickersByType(instType) {
    const cached = tickersCache.get(instType);
    if (cached && Date.now() - cached.at < TICKERS_TTL_MS) return cached.map;
    const json = await okxFetchJson(`/api/v5/market/tickers?instType=${instType}`, 8_000);
    const map = new Map();
    for (const r of Array.isArray(json?.data) ? json.data : []) {
      if (r?.instId) map.set(String(r.instId).toUpperCase(), r);
    }
    tickersCache.set(instType, { at: Date.now(), map });
    return map;
  }

  async function getQuotes(symbols) {
    const list = (Array.isArray(symbols) ? symbols : []).filter(Boolean);
    if (list.length === 0) return {};
    const resolved = (await Promise.all(list.map((s) => resolveInstrument(s)))).filter(Boolean);
    if (resolved.length === 0) return {};

    const needTypes = new Set(resolved.map((r) => r.instType));
    const tickerMaps = new Map();
    await Promise.allSettled(
      [...needTypes].map(async (t) => {
        tickerMaps.set(t, await loadTickersByType(t));
      })
    );
    await ensureUtcDailyBaselines(resolved);

    const out = {};
    const now = Date.now();
    for (const info of resolved) {
      const ticker = tickerMaps.get(info.instType)?.get(info.instId);
      const lp = Number(ticker?.last);
      if (!Number.isFinite(lp)) continue;
      out[info.symbol] = buildNormalizedQuote(lp, utcDailyCache.get(info.instId), ticker, now);
    }
    return out;
  }

  async function getDepth(rawSymbol, limit = 10) {
    const info = await resolveInstrument(rawSymbol);
    if (!info) throw new Error(`Unknown OKX symbol: ${rawSymbol}`);
    const sz = Math.min(Math.max(1, Math.floor(limit) || 10), 400);
    const json = await okxFetchJson(
      `/api/v5/market/books?instId=${encodeURIComponent(info.instId)}&sz=${sz}`,
      6_000
    );
    const book = json?.data?.[0] || {};
    const bids = (Array.isArray(book.bids) ? book.bids : [])
      .slice(0, sz)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    const asks = (Array.isArray(book.asks) ? book.asks : [])
      .slice(0, sz)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    return { bids, asks };
  }

  function openManagedOkxWs(url, subscribeArgs, { onMessage, onError }) {
    let ws = null;
    let stopped = false;
    let reconnectTimer = null;
    let pingTimer = null;
    let retryMs = 1500;

    const cleanupTimers = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connect = () => {
      if (stopped) return;
      try {
        ws = new WsCtor(url);
      } catch (err) {
        onError?.(err);
        reconnectTimer = setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, 15_000);
        return;
      }

      ws.on('open', () => {
        retryMs = 1500;
        for (const chunk of chunkArray(subscribeArgs, 20)) {
          try {
            ws.send(JSON.stringify({ op: 'subscribe', args: chunk }));
          } catch {
            // ignore
          }
        }
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('ping');
            } catch {
              // ignore
            }
          }
        }, 20_000);
        if (typeof pingTimer.unref === 'function') pingTimer.unref();
      });

      ws.on('message', (data) => {
        const text = String(data || '');
        if (text === 'pong') return;
        try {
          const frame = JSON.parse(text);
          if (frame?.event === 'error') {
            onError?.(new Error(frame.msg || 'OKX WS error'));
            return;
          }
          onMessage?.(frame);
        } catch {
          // ignore non-json frames
        }
      });

      ws.on('error', (err) => {
        onError?.(err);
      });

      ws.on('close', () => {
        cleanupTimers();
        if (!stopped) {
          reconnectTimer = setTimeout(connect, retryMs);
          retryMs = Math.min(retryMs * 2, 15_000);
        }
      });
    };

    connect();

    return {
      async stop() {
        stopped = true;
        cleanupTimers();
        try {
          ws?.close();
        } catch {
          // ignore
        }
      },
    };
  }

  async function watchCandle(rawSymbol, timeframe, { onBar, onError }) {
    const info = await resolveInstrument(rawSymbol);
    if (!info) throw new Error(`Unknown OKX symbol: ${rawSymbol}`);
    const tf = resolveTf(timeframe);
    const channel = `candle${tf.bar}`;
    const subParts = new Map(); // rawBarTime -> bar (for composite aggregation)
    let activeBucketTime = null;

    const handle = openManagedOkxWs(
      WS_BUSINESS_URL,
      [{ channel, instId: info.instId }],
      {
        onError,
        onMessage: (frame) => {
          if (!frame?.arg || frame.arg.channel !== channel || frame.arg.instId !== info.instId) return;
          for (const row of Array.isArray(frame.data) ? frame.data : []) {
            const bar = parseOkxBar(row, info.isSwap);
            if (!bar) continue;
            if (!tf.bucketMs) {
              onBar?.(bar);
              continue;
            }
            const bt = Math.floor(bar.time / tf.bucketMs) * tf.bucketMs;
            if (activeBucketTime !== null && bt !== activeBucketTime) {
              for (const k of subParts.keys()) {
                if (k < bt) subParts.delete(k);
              }
            }
            activeBucketTime = bt;
            subParts.set(bar.time, bar);
            const parts = [...subParts.values()]
              .filter((p) => Math.floor(p.time / tf.bucketMs) * tf.bucketMs === bt)
              .sort((a, b) => a.time - b.time);
            if (parts.length === 0) continue;
            const agg = {
              time: bt,
              open: parts[0].open,
              high: Math.max(...parts.map((p) => p.high)),
              low: Math.min(...parts.map((p) => p.low)),
              close: parts[parts.length - 1].close,
              volume: parts.reduce((acc, p) => acc + (p.volume || 0), 0),
            };
            onBar?.(agg);
          }
        },
      }
    );

    return handle;
  }

  async function watchQuotes(symbols, { onData, onError }) {
    const list = [...new Set((Array.isArray(symbols) ? symbols : []).filter(Boolean))];
    if (list.length === 0) return { async stop() {} };
    const resolved = (await Promise.all(list.map((s) => resolveInstrument(s)))).filter(Boolean);
    if (resolved.length === 0) return { async stop() {} };

    void ensureUtcDailyBaselines(resolved).catch(() => {});

    const byInstId = new Map();
    const args = [];
    const singleMode = resolved.length === 1;
    for (const info of resolved) {
      byInstId.set(info.instId, info);
      args.push({ channel: 'tickers', instId: info.instId });
      if (singleMode) {
        args.push({ channel: 'books5', instId: info.instId });
      }
    }

    const lastTickerByInst = new Map();

    return openManagedOkxWs(WS_PUBLIC_URL, args, {
      onError,
      onMessage: (frame) => {
        const ch = frame?.arg?.channel;
        const instId = String(frame?.arg?.instId || '').toUpperCase();
        const info = byInstId.get(instId);
        if (!info || !Array.isArray(frame.data) || frame.data.length === 0) return;

        if (ch === 'tickers') {
          const ticker = frame.data[0];
          lastTickerByInst.set(instId, ticker);
          const lp = Number(ticker?.last);
          if (!Number.isFinite(lp)) return;
          const entry = utcDailyCache.get(instId);
          if (entry && entry.hasTodayBar) entry.wsUpdatedAt = Date.now();
          onData?.(info.symbol, buildNormalizedQuote(lp, entry, ticker, Date.now()));
        } else if (ch === 'books5') {
          const book = frame.data[0];
          const bids = (Array.isArray(book?.bids) ? book.bids : [])
            .slice(0, 10)
            .map((r) => [Number(r[0]), Number(r[1])])
            .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
          const asks = (Array.isArray(book?.asks) ? book.asks : [])
            .slice(0, 10)
            .map((r) => [Number(r[0]), Number(r[1])])
            .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
          const prevTicker = lastTickerByInst.get(instId);
          const lp = Number(prevTicker?.last);
          const patch = {
            bids,
            asks,
            ...(bids[0] ? { bid: bids[0][0], bid_size: bids[0][1] } : {}),
            ...(asks[0] ? { ask: asks[0][0], ask_size: asks[0][1] } : {}),
            ts: Date.now(),
          };
          if (Number.isFinite(lp)) {
            onData?.(
              info.symbol,
              { ...buildNormalizedQuote(lp, utcDailyCache.get(instId), prevTicker, Date.now()), ...patch }
            );
          } else {
            onData?.(info.symbol, patch);
          }
        }
      },
    });
  }

  return {
    id: 'okx',
    name: 'OKX',
    priority: 20,
    is247: true,
    defaultSymbol: 'OKX:BTCUSDT.P',
    exchanges: ['okx'],
    sourceTabs: [
      {
        id: 'okx_futures',
        label: 'OKX 合约',
        shortLabel: 'OK',
        badgeColor: '#16A34A',
        tone: 'futures',
        marketParam: 'okx_futures',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'metal', label: '贵金属' },
        ],
      },
      {
        id: 'okx_spot',
        label: 'OKX 现货',
        shortLabel: 'OK',
        badgeColor: '#0D9488',
        tone: 'spot',
        marketParam: 'okx_spot',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'metal', label: '贵金属' },
        ],
      },
    ],
    defaultCatalog: OKX_DEFAULT_CATALOG,
    isConfigured: () => true,
    getStatus: () => ({ enabled: true, configured: true }),
    matchesSymbol: (sym) => String(sym || '').trim().toUpperCase().startsWith('OKX:'),
    matchesMarketFilter: (m) => ['okx', 'okx_futures', 'okx_spot'].includes(m),
    getCatalog,
    getCategoryCounts,
    getFeaturedSymbols: async () => {
      const settled = await Promise.allSettled([
        searchSymbols('', 'okx_futures', 'crypto', 12),
        searchSymbols('', 'okx_spot', 'crypto', 8),
      ]);
      return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    },
    searchSymbols,
    getSymbolInfo,
    getCandles,
    getQuotes,
    getDepth,
    watchCandle,
    watchQuotes,
  };
}
