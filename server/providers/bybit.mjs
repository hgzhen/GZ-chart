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
  process.env.BYBIT_API_BASE,
  'https://api.bybit.com',
  'https://api.bytick.com',
].filter(Boolean);

const WS_PUBLIC_BASE = process.env.BYBIT_WS_PUBLIC_BASE || 'wss://stream.bybit.com/v5/public';

const UTC_DAY_MS = 86_400_000;
const UTC_DAILY_CACHE_MAX = 400;
const UTC_DAILY_FAIL_BACKOFF_MS = 30_000;
const UTC_DAILY_NO_TODAY_REFRESH_MS = 5 * 60_000;
const UTC_DAILY_CONCURRENCY = 6;
const INSTRUMENTS_TTL_MS = 30 * 60_000;
const TICKERS_TTL_MS = 3_000;

const TF_CONFIG = {
  '1': { interval: '1', stepMs: 60_000, factor: 1 },
  '1m': { interval: '1', stepMs: 60_000, factor: 1 },
  '3': { interval: '3', stepMs: 180_000, factor: 1 },
  '3m': { interval: '3', stepMs: 180_000, factor: 1 },
  '5': { interval: '5', stepMs: 300_000, factor: 1 },
  '5m': { interval: '5', stepMs: 300_000, factor: 1 },
  '15': { interval: '15', stepMs: 900_000, factor: 1 },
  '15m': { interval: '15', stepMs: 900_000, factor: 1 },
  '30': { interval: '30', stepMs: 1_800_000, factor: 1 },
  '30m': { interval: '30', stepMs: 1_800_000, factor: 1 },
  '45': { interval: '15', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '45m': { interval: '15', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '60': { interval: '60', stepMs: 3_600_000, factor: 1 },
  '1h': { interval: '60', stepMs: 3_600_000, factor: 1 },
  '1H': { interval: '60', stepMs: 3_600_000, factor: 1 },
  '120': { interval: '120', stepMs: 7_200_000, factor: 1 },
  '2h': { interval: '120', stepMs: 7_200_000, factor: 1 },
  '2H': { interval: '120', stepMs: 7_200_000, factor: 1 },
  '180': { interval: '60', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3h': { interval: '60', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3H': { interval: '60', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '240': { interval: '240', stepMs: 14_400_000, factor: 1 },
  '4h': { interval: '240', stepMs: 14_400_000, factor: 1 },
  '4H': { interval: '240', stepMs: 14_400_000, factor: 1 },
  '360': { interval: '360', stepMs: 21_600_000, factor: 1 },
  '6h': { interval: '360', stepMs: 21_600_000, factor: 1 },
  '6H': { interval: '360', stepMs: 21_600_000, factor: 1 },
  '480': { interval: '240', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '8h': { interval: '240', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '8H': { interval: '240', stepMs: 14_400_000, factor: 2, bucketMs: 28_800_000 },
  '720': { interval: '720', stepMs: 43_200_000, factor: 1 },
  '12h': { interval: '720', stepMs: 43_200_000, factor: 1 },
  '12H': { interval: '720', stepMs: 43_200_000, factor: 1 },
  D: { interval: 'D', stepMs: UTC_DAY_MS, factor: 1 },
  '1D': { interval: 'D', stepMs: UTC_DAY_MS, factor: 1 },
  '1d': { interval: 'D', stepMs: UTC_DAY_MS, factor: 1 },
  '4320': { interval: 'D', stepMs: UTC_DAY_MS, factor: 3, bucketMs: 3 * UTC_DAY_MS },
  '3d': { interval: 'D', stepMs: UTC_DAY_MS, factor: 3, bucketMs: 3 * UTC_DAY_MS },
  '3D': { interval: 'D', stepMs: UTC_DAY_MS, factor: 3, bucketMs: 3 * UTC_DAY_MS },
  W: { interval: 'W', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  '1W': { interval: 'W', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  '1w': { interval: 'W', stepMs: 7 * UTC_DAY_MS, factor: 1 },
  M: { interval: 'M', stepMs: 30 * UTC_DAY_MS, factor: 1 },
  '1M': { interval: 'M', stepMs: 30 * UTC_DAY_MS, factor: 1 },
  '1mo': { interval: 'M', stepMs: 30 * UTC_DAY_MS, factor: 1 },
};

const POPULAR_RANK = [
  'BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'SUI', 'BNB', 'ADA', 'AVAX', 'LINK',
  'LTC', 'BCH', 'DOT', 'PEPE', 'ARB', 'OP', 'TON', 'APT', 'UNI', 'NEAR',
];

const BYBIT_DEFAULT_CATALOG = {
  bybit: [
    { ticker: 'BTCUSDT.P', description: 'BTC/USDT (Bybit 永续合约)', type: 'futures', prefix: 'BYBIT' },
    { ticker: 'ETHUSDT.P', description: 'ETH/USDT (Bybit 永续合约)', type: 'futures', prefix: 'BYBIT' },
    { ticker: 'SOLUSDT.P', description: 'SOL/USDT (Bybit 永续合约)', type: 'futures', prefix: 'BYBIT' },
    { ticker: 'XRPUSDT.P', description: 'XRP/USDT (Bybit 永续合约)', type: 'futures', prefix: 'BYBIT' },
    { ticker: 'DOGEUSDT.P', description: 'DOGE/USDT (Bybit 永续合约)', type: 'futures', prefix: 'BYBIT' },
    { ticker: 'BTCUSDT', description: 'BTC/USDT (Bybit 现货)', type: 'crypto', prefix: 'BYBIT' },
    { ticker: 'ETHUSDT', description: 'ETH/USDT (Bybit 现货)', type: 'crypto', prefix: 'BYBIT' },
    { ticker: 'SOLUSDT', description: 'SOL/USDT (Bybit 现货)', type: 'crypto', prefix: 'BYBIT' },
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

function parseBybitBar(row) {
  const time = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  const volume = Number(row[5] ?? 0);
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
  const cacheDir = path.join(ctx.cacheRoot || path.join(ctx.serverDir || process.cwd(), '.cache'), 'bybit');
  const diskCache = createProviderDiskCache({
    cacheDir,
    maxMemEntries: 16,
    maxBarsPerSeries: 15_000,
    maxDiskFiles: 30,
  });

  let activeBaseIdx = 0;
  const instrumentsCache = new Map(); // category -> { at, list, byCanonical, byApiSymbol }
  const instrumentsInflight = new Map();
  const tickersCache = new Map(); // category -> { at, map }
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

  async function bybitFetchJson(pathname, timeoutMs = 10_000) {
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
        if (json && json.retCode !== undefined && Number(json.retCode) !== 0) {
          throw new Error(`Bybit retCode ${json.retCode}: ${json.retMsg || 'error'}`);
        }
        activeBaseIdx = idx;
        return json;
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('Bybit REST request failed');
  }

  async function loadInstruments(bybitCategory) {
    const cached = instrumentsCache.get(bybitCategory);
    if (cached && Date.now() - cached.at < INSTRUMENTS_TTL_MS) return cached;
    if (instrumentsInflight.has(bybitCategory)) return instrumentsInflight.get(bybitCategory);

    const task = (async () => {
      try {
        const isFutures = bybitCategory === 'linear' || bybitCategory === 'inverse';
        const list = [];
        const byCanonical = new Map();
        const byApiSymbol = new Map();
        let cursor = '';

        for (let page = 0; page < 5; page += 1) {
          const qs = new URLSearchParams({ category: bybitCategory, limit: '1000' });
          if (cursor) qs.set('cursor', cursor);
          const json = await bybitFetchJson(`/v5/market/instruments-info?${qs.toString()}`, 12_000);
          const rows = Array.isArray(json?.result?.list) ? json.result.list : [];

          for (const r of rows) {
            if (!r || r.status !== 'Trading' || !r.symbol) continue;
            if (bybitCategory === 'linear' && r.contractType !== 'LinearPerpetual') continue;
            if (bybitCategory === 'inverse' && r.contractType !== 'InversePerpetual') continue;

            const apiSymbol = String(r.symbol).toUpperCase();
            const base = String(r.baseCoin || '').toUpperCase();
            const quote = String(r.quoteCoin || '').toUpperCase();
            if (!base || !quote) continue;
            const ticker = isFutures ? `${apiSymbol}.P` : apiSymbol;
            const canonical = `BYBIT:${ticker}`;
            const cls = classifyBase(base);
            const tickSz = r.priceFilter?.tickSize || '0.01';
            const item = {
              symbol: canonical,
              ticker,
              apiSymbol,
              bybitCategory,
              isFutures,
              exchange: 'BYBIT',
              prefix: 'BYBIT',
              source: 'bybit',
              market: isFutures ? 'bybit_futures' : 'bybit_spot',
              base,
              quote,
              tickSz,
              pricescale: priceScaleFromTick(tickSz),
              category: cls.category,
              categoryLabel: cls.categoryLabel,
              type: isFutures ? 'futures' : 'crypto',
              description: isFutures
                ? `${base}/${quote} (Bybit ${bybitCategory === 'inverse' ? '反向永续' : '永续合约'})`
                : `${base}/${quote} (Bybit 现货)`,
            };
            list.push(item);
            byCanonical.set(canonical, item);
            byCanonical.set(ticker, item);
            byApiSymbol.set(apiSymbol, item);
          }

          cursor = String(json?.result?.nextPageCursor || '').trim();
          if (!cursor || rows.length < 1000) break;
        }

        const entry = { at: Date.now(), list, byCanonical, byApiSymbol };
        instrumentsCache.set(bybitCategory, entry);
        return entry;
      } catch (err) {
        if (cached) return cached;
        throw err;
      } finally {
        instrumentsInflight.delete(bybitCategory);
      }
    })();

    instrumentsInflight.set(bybitCategory, task);
    return task;
  }

  function heuristicParseSymbol(raw) {
    const s = String(raw || '').trim().toUpperCase();
    const rest = s.startsWith('BYBIT:') ? s.slice(6) : s;
    if (!rest) return null;
    const isFutures = rest.endsWith('.P') || rest.endsWith('.PERP');
    const apiSymbol = rest.replace(/\.(P|PERP)$/i, '');
    const isInverse = isFutures && apiSymbol.endsWith('USD') && !apiSymbol.endsWith('USDT') && !apiSymbol.endsWith('USDC');
    const bybitCategory = isFutures ? (isInverse ? 'inverse' : 'linear') : 'spot';
    return {
      symbol: isFutures ? `BYBIT:${apiSymbol}.P` : `BYBIT:${apiSymbol}`,
      ticker: isFutures ? `${apiSymbol}.P` : apiSymbol,
      apiSymbol,
      bybitCategory,
      isFutures,
      pricescale: 100,
    };
  }

  async function resolveInstrument(rawSymbol) {
    const s = String(rawSymbol || '').trim().toUpperCase();
    const rest = s.startsWith('BYBIT:') ? s.slice(6) : s;
    if (!rest) return null;
    const isLikelyFutures = rest.endsWith('.P') || rest.endsWith('.PERP');
    const order = isLikelyFutures ? ['linear', 'inverse', 'spot'] : ['spot', 'linear', 'inverse'];
    const apiClean = rest.replace(/\.(P|PERP)$/i, '');

    for (const cat of order) {
      try {
        const inst = await loadInstruments(cat);
        const hit =
          inst.byCanonical.get(`BYBIT:${rest}`) ||
          inst.byCanonical.get(rest) ||
          inst.byApiSymbol.get(apiClean);
        if (hit) return hit;
      } catch {
        // fallback to heuristic
      }
    }
    return heuristicParseSymbol(s);
  }

  async function getCatalog(marketFilter = 'all', categoryFilter = 'all') {
    const m = String(marketFilter || 'all').toLowerCase();
    const cat = String(categoryFilter || 'all').toLowerCase();
    const categories =
      m === 'bybit_futures'
        ? ['linear', 'inverse']
        : m === 'bybit_spot'
          ? ['spot']
          : ['linear', 'inverse', 'spot'];
    const settled = await Promise.allSettled(categories.map((c) => loadInstruments(c)));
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
    const q = String(query || '').trim().toUpperCase().replace(/^BYBIT:/, '');
    if (!q) {
      const usdtFirst = items.filter((it) => it.quote === 'USDT');
      return (usdtFirst.length > 0 ? usdtFirst : items).slice(0, limit);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const it of items) {
      const hay = `${it.ticker} ${it.apiSymbol} ${it.base} ${it.description} ${it.categoryLabel}`.toUpperCase();
      if (!tokens.every((tok) => hay.includes(tok))) continue;
      let score = 0;
      if (it.ticker === q || it.apiSymbol === q) score = 100;
      else if (it.base === q && it.quote === 'USDT' && it.isFutures) score = 95;
      else if (it.base === q && it.quote === 'USDT') score = 90;
      else if (it.ticker.startsWith(q)) score = 80;
      else if (it.base.startsWith(q)) score = 70;
      else score = 40;
      if (it.quote === 'USDT') score += 5;
      if (it.isFutures && it.bybitCategory === 'linear') score += 2;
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
      exchange: 'BYBIT',
      description: info.description || info.ticker,
      type: info.type || (info.isFutures ? 'futures' : 'crypto'),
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
    if (!info) throw new Error(`Unknown Bybit symbol: ${symbol}`);
    const tf = resolveTf(timeframe);
    const cacheKey = `${info.bybitCategory}|${info.apiSymbol}|${tf.interval}`;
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
        source: 'bybit',
        market: info.isFutures ? 'bybit_futures' : 'bybit_spot',
        symbol: info.symbol,
      };
    };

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
    let endCursor = isLatestRequest ? null : Math.floor(effToMs);
    let earliestFetched = null;
    let newestFetched = null;
    const maxPages = 20;

    for (let page = 0; page < maxPages; page += 1) {
      const qs = new URLSearchParams({
        category: info.bybitCategory,
        symbol: info.apiSymbol,
        interval: tf.interval,
        limit: '1000',
      });
      if (endCursor !== null) {
        qs.set('end', String(endCursor));
      }
      if (page >= 4) {
        await new Promise((r) => setTimeout(r, 60));
      }
      const json = await bybitFetchJson(`/v5/market/kline?${qs.toString()}`);
      const rows = Array.isArray(json?.result?.list) ? json.result.list : [];
      if (rows.length === 0) break;

      let minPageTs = Infinity;
      for (const r of rows) {
        const b = parseBybitBar(r);
        if (!b) continue;
        fetched.push(b);
        if (b.time < minPageTs) minPageTs = b.time;
        if (earliestFetched === null || b.time < earliestFetched) earliestFetched = b.time;
        if (newestFetched === null || b.time > newestFetched) newestFetched = b.time;
      }

      if (!Number.isFinite(minPageTs) || rows.length < 1000) break;
      const needMoreByCount = !Number.isFinite(fromMs) && fetched.length < targetRaw;
      const needMoreByFrom = Number.isFinite(fromMs) && minPageTs > fromMs;
      if (!needMoreByCount && !needMoreByFrom) break;
      endCursor = minPageTs - 1;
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

  async function fetchUtcDailyBaseline(bybitCategory, apiSymbol, todayStart) {
    const key = `${bybitCategory}|${apiSymbol}`;
    const now = Date.now();
    const existing = utcDailyCache.get(key);
    const backoffUntil = utcDailyFailBackoff.get(key) || 0;
    if (backoffUntil > now) return existing || null;
    if (backoffUntil > 0) utcDailyFailBackoff.delete(key);

    const inflightKey = `${key}|${todayStart}`;
    if (utcDailyInflight.has(inflightKey)) return utcDailyInflight.get(inflightKey);

    const task = (async () => {
      try {
        const qs = new URLSearchParams({
          category: bybitCategory,
          symbol: apiSymbol,
          interval: 'D',
          limit: '2',
        });
        const json = await bybitFetchJson(`/v5/market/kline?${qs.toString()}`, 8_000);
        const rows = Array.isArray(json?.result?.list) ? json.result.list : [];
        const parsed = rows.map(parseBybitBar).filter(Boolean).sort((a, b) => a.time - b.time);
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
      needsBaselineRefresh(utcDailyCache.get(`${it.bybitCategory}|${it.apiSymbol}`), todayStart, now)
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
          await fetchUtcDailyBaseline(it.bybitCategory, it.apiSymbol, todayStart);
        }
      })
    );
  }

  function buildNormalizedQuote(lp, entry, ticker, now = Date.now()) {
    const todayStart = utcDayStartMs(now);
    const valid = isBaselineValidForDay(entry, todayStart, now);
    const prev24 = Number(ticker?.prevPrice24h);
    const prevClose = valid
      ? entry.prevClose
      : Number.isFinite(prev24) && prev24 > 0
        ? prev24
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
      const h = Number(ticker.highPrice24h);
      const l = Number(ticker.lowPrice24h);
      const v = Number(ticker.volume24h);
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

    const bid = Number(ticker?.bid1Price);
    const ask = Number(ticker?.ask1Price);
    const bidSize = Number(ticker?.bid1Size);
    const askSize = Number(ticker?.ask1Size);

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

  async function loadTickersByCategory(bybitCategory) {
    const cached = tickersCache.get(bybitCategory);
    if (cached && Date.now() - cached.at < TICKERS_TTL_MS) return cached.map;
    const json = await bybitFetchJson(`/v5/market/tickers?category=${bybitCategory}`, 8_000);
    const map = new Map();
    for (const r of Array.isArray(json?.result?.list) ? json.result.list : []) {
      if (r?.symbol) map.set(String(r.symbol).toUpperCase(), r);
    }
    tickersCache.set(bybitCategory, { at: Date.now(), map });
    return map;
  }

  async function getQuotes(symbols) {
    const list = (Array.isArray(symbols) ? symbols : []).filter(Boolean);
    if (list.length === 0) return {};
    const resolved = (await Promise.all(list.map((s) => resolveInstrument(s)))).filter(Boolean);
    if (resolved.length === 0) return {};

    const needCats = new Set(resolved.map((r) => r.bybitCategory));
    const tickerMaps = new Map();
    await Promise.allSettled(
      [...needCats].map(async (cat) => {
        tickerMaps.set(cat, await loadTickersByCategory(cat));
      })
    );
    await ensureUtcDailyBaselines(resolved);

    const out = {};
    const now = Date.now();
    for (const info of resolved) {
      const ticker = tickerMaps.get(info.bybitCategory)?.get(info.apiSymbol);
      const lp = Number(ticker?.lastPrice);
      if (!Number.isFinite(lp)) continue;
      const entry = utcDailyCache.get(`${info.bybitCategory}|${info.apiSymbol}`);
      out[info.symbol] = buildNormalizedQuote(lp, entry, ticker, now);
    }
    return out;
  }

  async function getDepth(rawSymbol, limit = 10) {
    const info = await resolveInstrument(rawSymbol);
    if (!info) throw new Error(`Unknown Bybit symbol: ${rawSymbol}`);
    const sz = Math.min(Math.max(1, Math.floor(limit) || 10), 200);
    const json = await bybitFetchJson(
      `/v5/market/orderbook?category=${info.bybitCategory}&symbol=${encodeURIComponent(info.apiSymbol)}&limit=${sz}`,
      6_000
    );
    const bids = (Array.isArray(json?.result?.b) ? json.result.b : [])
      .slice(0, sz)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    const asks = (Array.isArray(json?.result?.a) ? json.result.a : [])
      .slice(0, sz)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1]));
    return { bids, asks };
  }

  function openManagedBybitWs(url, subscribeArgs, { onMessage, onError }) {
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
        for (const chunk of chunkArray(subscribeArgs, 10)) {
          try {
            ws.send(JSON.stringify({ op: 'subscribe', args: chunk }));
          } catch {
            // ignore
          }
        }
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ op: 'ping' }));
            } catch {
              // ignore
            }
          }
        }, 20_000);
        if (typeof pingTimer.unref === 'function') pingTimer.unref();
      });

      ws.on('message', (data) => {
        try {
          const frame = JSON.parse(String(data || ''));
          if (frame?.op === 'pong' || frame?.ret_msg === 'pong') return;
          if (frame?.op === 'subscribe' && frame.success === false) {
            onError?.(new Error(frame.ret_msg || 'Bybit WS subscribe failed'));
            return;
          }
          onMessage?.(frame);
        } catch {
          // ignore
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
    if (!info) throw new Error(`Unknown Bybit symbol: ${rawSymbol}`);
    const tf = resolveTf(timeframe);
    const topic = `kline.${tf.interval}.${info.apiSymbol}`;
    const url = `${WS_PUBLIC_BASE}/${info.bybitCategory}`;
    const subParts = new Map();
    let activeBucketTime = null;

    return openManagedBybitWs(url, [topic], {
      onError,
      onMessage: (frame) => {
        if (frame?.topic !== topic || !Array.isArray(frame.data)) return;
        for (const d of frame.data) {
          const time = Number(d?.start);
          const close = Number(d?.close);
          if (!Number.isFinite(time) || !Number.isFinite(close)) continue;
          const bar = {
            time,
            open: Number.isFinite(Number(d.open)) ? Number(d.open) : close,
            high: Number.isFinite(Number(d.high)) ? Number(d.high) : close,
            low: Number.isFinite(Number(d.low)) ? Number(d.low) : close,
            close,
            volume: Number.isFinite(Number(d.volume)) ? Number(d.volume) : 0,
          };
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
          onBar?.({
            time: bt,
            open: parts[0].open,
            high: Math.max(...parts.map((p) => p.high)),
            low: Math.min(...parts.map((p) => p.low)),
            close: parts[parts.length - 1].close,
            volume: parts.reduce((acc, p) => acc + (p.volume || 0), 0),
          });
        }
      },
    });
  }

  async function watchQuotes(symbols, { onData, onError }) {
    const list = [...new Set((Array.isArray(symbols) ? symbols : []).filter(Boolean))];
    if (list.length === 0) return { async stop() {} };
    const resolved = (await Promise.all(list.map((s) => resolveInstrument(s)))).filter(Boolean);
    if (resolved.length === 0) return { async stop() {} };

    void ensureUtcDailyBaselines(resolved).catch(() => {});

    const byCategory = new Map();
    for (const info of resolved) {
      let arr = byCategory.get(info.bybitCategory);
      if (!arr) {
        arr = [];
        byCategory.set(info.bybitCategory, arr);
      }
      arr.push(info);
    }

    const singleMode = resolved.length === 1;
    const handles = [];

    for (const [cat, items] of byCategory.entries()) {
      const byApi = new Map(items.map((it) => [it.apiSymbol, it]));
      const tickerState = new Map();
      const orderBooks = new Map(); // apiSymbol -> { bids: Map, asks: Map }
      const args = [];
      for (const it of items) {
        args.push(`tickers.${it.apiSymbol}`, `kline.D.${it.apiSymbol}`);
        if (singleMode) {
          args.push(`orderbook.50.${it.apiSymbol}`);
        }
      }

      const handle = openManagedBybitWs(`${WS_PUBLIC_BASE}/${cat}`, args, {
        onError,
        onMessage: (frame) => {
          const topic = String(frame?.topic || '');
          if (!topic || !frame?.data) return;

          if (topic.startsWith('tickers.')) {
            const apiSymbol = topic.slice('tickers.'.length).toUpperCase();
            const info = byApi.get(apiSymbol);
            if (!info) return;
            const prev = tickerState.get(apiSymbol) || {};
            const merged = frame.type === 'snapshot' ? { ...frame.data } : { ...prev, ...frame.data };
            tickerState.set(apiSymbol, merged);
            const lp = Number(merged.lastPrice);
            if (!Number.isFinite(lp)) return;
            const entry = utcDailyCache.get(`${cat}|${apiSymbol}`);
            if (entry && entry.hasTodayBar) entry.wsUpdatedAt = Date.now();
            onData?.(info.symbol, buildNormalizedQuote(lp, entry, merged, Date.now()));
          } else if (topic.startsWith('kline.D.')) {
            const apiSymbol = topic.slice('kline.D.'.length).toUpperCase();
            const info = byApi.get(apiSymbol);
            if (!info || !Array.isArray(frame.data) || frame.data.length === 0) return;
            const d = frame.data[0];
            const barTime = Number(d?.start);
            const todayStart = utcDayStartMs(Date.now());
            if (!Number.isFinite(barTime) || barTime < todayStart) return;
            const key = `${cat}|${apiSymbol}`;
            const cur = utcDailyCache.get(key);
            if (cur && isBaselineValidForDay(cur, todayStart)) {
              cur.open = Number.isFinite(Number(d.open)) ? Number(d.open) : cur.open;
              cur.high = Number.isFinite(Number(d.high)) ? Number(d.high) : cur.high;
              cur.low = Number.isFinite(Number(d.low)) ? Number(d.low) : cur.low;
              cur.volume = Number.isFinite(Number(d.volume)) ? Number(d.volume) : cur.volume;
              cur.hasTodayBar = true;
              cur.wsUpdatedAt = Date.now();
            }
          } else if (topic.startsWith('orderbook.50.')) {
            const apiSymbol = topic.slice('orderbook.50.'.length).toUpperCase();
            const info = byApi.get(apiSymbol);
            if (!info) return;
            let book = orderBooks.get(apiSymbol);
            if (!book || frame.type === 'snapshot') {
              book = { bids: new Map(), asks: new Map() };
              orderBooks.set(apiSymbol, book);
            }
            for (const [pStr, qStr] of Array.isArray(frame.data.b) ? frame.data.b : []) {
              const p = Number(pStr);
              const q = Number(qStr);
              if (!Number.isFinite(p)) continue;
              if (!Number.isFinite(q) || q <= 0) book.bids.delete(p);
              else book.bids.set(p, q);
            }
            for (const [pStr, qStr] of Array.isArray(frame.data.a) ? frame.data.a : []) {
              const p = Number(pStr);
              const q = Number(qStr);
              if (!Number.isFinite(p)) continue;
              if (!Number.isFinite(q) || q <= 0) book.asks.delete(p);
              else book.asks.set(p, q);
            }
            const bids = [...book.bids.entries()].sort((a, b) => b[0] - a[0]).slice(0, 10);
            const asks = [...book.asks.entries()].sort((a, b) => a[0] - b[0]).slice(0, 10);
            const prevTicker = tickerState.get(apiSymbol);
            const lp = Number(prevTicker?.lastPrice);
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
                { ...buildNormalizedQuote(lp, utcDailyCache.get(`${cat}|${apiSymbol}`), prevTicker, Date.now()), ...patch }
              );
            } else {
              onData?.(info.symbol, patch);
            }
          }
        },
      });
      handles.push(handle);
    }

    return {
      async stop() {
        await Promise.allSettled(handles.map((h) => h.stop()));
      },
    };
  }

  return {
    id: 'bybit',
    name: 'Bybit',
    priority: 30,
    is247: true,
    defaultSymbol: 'BYBIT:BTCUSDT.P',
    exchanges: ['bybit'],
    sourceTabs: [
      {
        id: 'bybit_futures',
        label: 'Bybit 合约',
        shortLabel: 'BY',
        badgeColor: '#F97316',
        tone: 'futures',
        marketParam: 'bybit_futures',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'metal', label: '贵金属' },
        ],
      },
      {
        id: 'bybit_spot',
        label: 'Bybit 现货',
        shortLabel: 'BY',
        badgeColor: '#EA580C',
        tone: 'spot',
        marketParam: 'bybit_spot',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'metal', label: '贵金属' },
        ],
      },
    ],
    defaultCatalog: BYBIT_DEFAULT_CATALOG,
    isConfigured: () => true,
    getStatus: () => ({ enabled: true, configured: true }),
    matchesSymbol: (sym) => String(sym || '').trim().toUpperCase().startsWith('BYBIT:'),
    matchesMarketFilter: (m) => ['bybit', 'bybit_futures', 'bybit_spot'].includes(m),
    getCatalog,
    getCategoryCounts,
    getFeaturedSymbols: async () => {
      const settled = await Promise.allSettled([
        searchSymbols('', 'bybit_futures', 'crypto', 12),
        searchSymbols('', 'bybit_spot', 'crypto', 8),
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
