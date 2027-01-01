import WebSocket from 'ws';

const REST_BASES = {
  spot: [
    process.env.BINANCE_SPOT_BASE,
    'https://data-api.binance.vision/api/v3',
    'https://www.binance.com/api/v3',
    'https://www.binance.info/api/v3',
    'https://api.binance.com/api/v3',
  ].filter(Boolean),
  um: [
    process.env.BINANCE_FAPI_BASE,
    'https://www.binance.com/fapi/v1',
    'https://www.binance.info/fapi/v1',
    'https://fapi.binance.com/fapi/v1',
  ].filter(Boolean),
  cm: [
    process.env.BINANCE_DAPI_BASE,
    'https://www.binance.com/dapi/v1',
    'https://www.binance.info/dapi/v1',
    'https://dapi.binance.com/dapi/v1',
  ].filter(Boolean),
};

const SPOT_WS_BASES = [
  'wss://data-stream.binance.vision',
  'wss://stream.binance.com:9443',
];
const UM_WS_MARKET_BASE = 'wss://fstream.binance.com/market';
const UM_WS_PUBLIC_BASE = 'wss://fstream.binance.com/public';
const CM_WS_BASE = 'wss://dstream.binance.com';

const TF_CONFIG = {
  '1': { interval: '1m', stepMs: 60_000, factor: 1 },
  '1m': { interval: '1m', stepMs: 60_000, factor: 1 },
  '3': { interval: '3m', stepMs: 180_000, factor: 1 },
  '3m': { interval: '3m', stepMs: 180_000, factor: 1 },
  '5': { interval: '5m', stepMs: 300_000, factor: 1 },
  '5m': { interval: '5m', stepMs: 300_000, factor: 1 },
  '15': { interval: '15m', stepMs: 900_000, factor: 1 },
  '15m': { interval: '15m', stepMs: 900_000, factor: 1 },
  '30': { interval: '30m', stepMs: 1_800_000, factor: 1 },
  '30m': { interval: '30m', stepMs: 1_800_000, factor: 1 },
  '45': { interval: '15m', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '45m': { interval: '15m', stepMs: 900_000, factor: 3, bucketMs: 2_700_000 },
  '60': { interval: '1h', stepMs: 3_600_000, factor: 1 },
  '1h': { interval: '1h', stepMs: 3_600_000, factor: 1 },
  '1H': { interval: '1h', stepMs: 3_600_000, factor: 1 },
  '120': { interval: '2h', stepMs: 7_200_000, factor: 1 },
  '2h': { interval: '2h', stepMs: 7_200_000, factor: 1 },
  '2H': { interval: '2h', stepMs: 7_200_000, factor: 1 },
  '180': { interval: '1h', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3h': { interval: '1h', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '3H': { interval: '1h', stepMs: 3_600_000, factor: 3, bucketMs: 10_800_000 },
  '240': { interval: '4h', stepMs: 14_400_000, factor: 1 },
  '4h': { interval: '4h', stepMs: 14_400_000, factor: 1 },
  '4H': { interval: '4h', stepMs: 14_400_000, factor: 1 },
  '360': { interval: '6h', stepMs: 21_600_000, factor: 1 },
  '6h': { interval: '6h', stepMs: 21_600_000, factor: 1 },
  '6H': { interval: '6h', stepMs: 21_600_000, factor: 1 },
  '480': { interval: '8h', stepMs: 28_800_000, factor: 1 },
  '8h': { interval: '8h', stepMs: 28_800_000, factor: 1 },
  '8H': { interval: '8h', stepMs: 28_800_000, factor: 1 },
  '720': { interval: '12h', stepMs: 43_200_000, factor: 1 },
  '12h': { interval: '12h', stepMs: 43_200_000, factor: 1 },
  '12H': { interval: '12h', stepMs: 43_200_000, factor: 1 },
  D: { interval: '1d', stepMs: 86_400_000, factor: 1 },
  '1D': { interval: '1d', stepMs: 86_400_000, factor: 1 },
  '1d': { interval: '1d', stepMs: 86_400_000, factor: 1 },
  '4320': { interval: '3d', stepMs: 3 * 86_400_000, factor: 1 },
  '3d': { interval: '3d', stepMs: 3 * 86_400_000, factor: 1 },
  '3D': { interval: '3d', stepMs: 3 * 86_400_000, factor: 1 },
  W: { interval: '1w', stepMs: 7 * 86_400_000, factor: 1 },
  '1W': { interval: '1w', stepMs: 7 * 86_400_000, factor: 1 },
  '1w': { interval: '1w', stepMs: 7 * 86_400_000, factor: 1 },
  M: { interval: '1M', stepMs: 30 * 86_400_000, factor: 1 },
  '1M': { interval: '1M', stepMs: 30 * 86_400_000, factor: 1 },
  '1mo': { interval: '1M', stepMs: 30 * 86_400_000, factor: 1 },
};

const BINANCE_NATIVE_BASES = [
  [10080, '1w'],
  [4320, '3d'],
  [1440, '1d'],
  [720, '12h'],
  [480, '8h'],
  [360, '6h'],
  [240, '4h'],
  [120, '2h'],
  [60, '1h'],
  [30, '30m'],
  [15, '15m'],
  [5, '5m'],
  [3, '3m'],
  [1, '1m'],
];

const POPULAR_BASES = [
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'SUI', 'ADA', 'AVAX', 'LINK',
  'DOT', 'UNI', 'PEPE', 'ARB', 'OP', 'WIF', 'TRX', 'LTC', 'BCH',
];

const POPULAR_TRADFI_BASES = [
  'TSLA', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'AMD', 'AVGO', 'TSM',
  'MSTR', 'COIN', 'PLTR', 'INTC', 'HOOD', 'BABA', 'NFLX', 'ORCL', 'DIS', 'UBER',
  'QQQ', 'SPY', 'IWM', 'SOXL', 'TQQQ', 'SQQQ', 'SMH', 'SOXX', 'EWY', 'EWJ',
  'XAU', 'XAG', 'XPT', 'XPD', 'PAXG', 'XAUT', 'CL', 'BZ', 'NATGAS', 'COPPER',
  'EUR', 'EURI', 'BTCDOM',
];

const BINANCE_METAL_BASES = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'PAXG', 'XAUT']);
const BINANCE_COMMODITY_BASES = new Set(['CL', 'BZ', 'NATGAS', 'COPPER']);
const BINANCE_ETF_INDEX_BASES = new Set([
  'QQQ', 'SPY', 'IWM', 'TQQQ', 'SQQQ', 'SOXL', 'SOXS', 'SOXX', 'SMH', 'EWY',
  'EWJ', 'EWT', 'EWZ', 'EWZS', 'EIDO', 'XLE', 'XBI', 'UVXY', 'URNM', 'KORU',
  'TZA', 'TMF', 'TBT', 'BITO', 'IBIT', 'GDX', 'IGV', 'ARTY', 'KODEX200',
  'CSOPSKHYNIX2L', 'CSOPSAMSUNG2L', 'NVDL', 'TSLL', 'AMDL', 'MSTU', 'BTCDOM', 'ALL',
]);
const BINANCE_FIAT_FX_BASES = new Set([
  'EUR', 'EURI', 'GBP', 'AUD', 'TRY', 'BRL', 'JPY', 'ARS', 'PLN', 'RON',
  'UAH', 'ZAR', 'MXN', 'COP', 'CZK', 'USDBRL', 'USDEX', 'USDC', 'FDUSD',
  'TUSD', 'USDP', 'USD1', 'RLUSD', 'BFUSD', 'USDE', 'BUSD', 'AEUR',
]);

function classifyBinanceSymbol(rawSym, market) {
  const baseAsset = String(rawSym?.baseAsset || '').toUpperCase();
  const contractType = String(rawSym?.contractType || '').toUpperCase();
  const subTypes = Array.isArray(rawSym?.underlyingSubType) ? rawSym.underlyingSubType : [];
  const permSets = Array.isArray(rawSym?.permissionSets) ? rawSym.permissionSets : [];
  const isSpotStockGroup =
    market === 'spot' && permSets.some((ps) => Array.isArray(ps) && ps.includes('TRD_GRP_261'));

  if (contractType === 'TRADIFI_PERPETUAL' || subTypes.includes('TradFi')) {
    if (BINANCE_METAL_BASES.has(baseAsset)) {
      return { category: 'metal', categoryLabel: '贵金属', type: 'commodity', isTradFi: true };
    }
    if (BINANCE_COMMODITY_BASES.has(baseAsset)) {
      return { category: 'commodity', categoryLabel: '原油/大宗', type: 'commodity', isTradFi: true };
    }
    if (BINANCE_ETF_INDEX_BASES.has(baseAsset) || BINANCE_FIAT_FX_BASES.has(baseAsset)) {
      return {
        category: 'tradfi',
        categoryLabel: 'ETF/传统金融',
        type: BINANCE_FIAT_FX_BASES.has(baseAsset) ? 'forex' : 'etf',
        isTradFi: true,
      };
    }
    return { category: 'stock', categoryLabel: '美股/股票合约', type: 'stock', isTradFi: true };
  }

  if (isSpotStockGroup) {
    const stem = baseAsset.endsWith('B') ? baseAsset.slice(0, -1) : baseAsset;
    if (BINANCE_ETF_INDEX_BASES.has(stem) || stem === 'USDE') {
      return { category: 'tradfi', categoryLabel: 'ETF代币', type: 'etf', isTradFi: true };
    }
    return { category: 'stock', categoryLabel: '股票代币', type: 'stock', isTradFi: true };
  }

  if (BINANCE_METAL_BASES.has(baseAsset)) {
    return { category: 'metal', categoryLabel: '贵金属/RWA', type: 'commodity', isTradFi: true };
  }

  if (subTypes.includes('Index') || (market === 'spot' && BINANCE_FIAT_FX_BASES.has(baseAsset))) {
    return {
      category: 'tradfi',
      categoryLabel: '指数/法币',
      type: BINANCE_FIAT_FX_BASES.has(baseAsset) ? 'forex' : 'etf',
      isTradFi: true,
    };
  }

  return {
    category: 'crypto',
    categoryLabel: '加密货币',
    type: market === 'spot' ? 'crypto' : 'futures',
    isTradFi: false,
  };
}

function getPopularityRank(entry) {
  if (entry.category === 'crypto') {
    const idx = POPULAR_BASES.indexOf(entry.baseAsset);
    return idx !== -1 ? idx : 1000;
  }
  const stem =
    (entry.category === 'stock' || entry.category === 'tradfi') && entry.baseAsset.endsWith('B')
      ? entry.baseAsset.slice(0, -1)
      : entry.baseAsset;
  const exactIdx = POPULAR_TRADFI_BASES.indexOf(entry.baseAsset);
  const stemIdx = POPULAR_TRADFI_BASES.indexOf(stem);
  const idx = exactIdx !== -1 ? exactIdx : stemIdx;
  return idx !== -1 ? 100 + idx : 1500;
}

const MARKET_LABELS = {
  um: 'USD-M 永续合约',
  cm: 'COIN-M 币本位合约',
  spot: '现货',
};

const preferredBaseByMarket = new Map();
const exchangeCache = new Map(); // market -> { at, items, byApiSymbol }
const exchangeInflight = new Map();
const quotesSnapshotCache = new Map(); // market -> { at, bySymbol }
const quotesInflight = new Map();
const historicalBarsCache = new Map(); // key -> { at, result }
const candlesInflight = new Map(); // key -> Promise
const klineSeriesCache = new Map(); // `${market}|${apiSymbol}|${interval}` -> { bars, coveredRanges }
const marketTickerStreams = new Map(); // market -> { bySymbol, handle, lastMsgAt, lastAccessAt, readyPromise, resolveReady }
const rateLimitByMarket = new Map(); // market -> { blockedUntil, usedWeight1m, usedWeightAt, lastStatus, lastMessage }

export class BinanceRateLimitError extends Error {
  constructor(message, { status = 429, market = 'um', blockedUntil = Date.now() + 30_000 } = {}) {
    super(message);
    this.name = 'BinanceRateLimitError';
    this.isRateLimit = true;
    this.status = status;
    this.market = market;
    this.blockedUntil = blockedUntil;
    this.retryAfterSec = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000));
  }
}

function getRateLimitState(market) {
  let st = rateLimitByMarket.get(market);
  if (!st) {
    st = {
      blockedUntil: 0,
      usedWeight1m: 0,
      usedWeightAt: 0,
      lastStatus: 0,
      lastMessage: '',
    };
    rateLimitByMarket.set(market, st);
  }
  return st;
}

export function getBinanceRateLimitStatus() {
  const now = Date.now();
  const out = {};
  for (const [market, st] of rateLimitByMarket.entries()) {
    const remainingSec = st.blockedUntil > now ? Math.ceil((st.blockedUntil - now) / 1000) : 0;
    out[market] = {
      rateLimited: remainingSec > 0,
      blockedUntil: remainingSec > 0 ? st.blockedUntil : 0,
      retryAfterSec: remainingSec,
      usedWeight1m: now - st.usedWeightAt < 65_000 ? st.usedWeight1m : 0,
      lastStatus: remainingSec > 0 ? st.lastStatus : 0,
      lastMessage: remainingSec > 0 ? st.lastMessage : '',
    };
  }
  return out;
}

function assertNotRateLimited(market) {
  const st = getRateLimitState(market);
  const now = Date.now();
  if (st.blockedUntil > now) {
    const sec = Math.max(1, Math.ceil((st.blockedUntil - now) / 1000));
    throw new BinanceRateLimitError(
      st.lastMessage || `Binance ${market} 请求频繁冷却中，请 ${sec}s 后重试`,
      { status: st.lastStatus || 429, market, blockedUntil: st.blockedUntil }
    );
  }
}

function recordWeightHeader(market, res) {
  const raw = res.headers.get('x-mbx-used-weight-1m') || res.headers.get('x-mbx-used-weight');
  if (!raw) return;
  const w = Number(raw);
  if (!Number.isFinite(w)) return;
  const st = getRateLimitState(market);
  st.usedWeight1m = w;
  st.usedWeightAt = Date.now();
}

function triggerRateLimit(market, status, res, detailText) {
  const st = getRateLimitState(market);
  const now = Date.now();
  let retryMs = status === 418 ? 120_000 : 30_000;

  const retryHeader = res.headers.get('retry-after');
  if (retryHeader) {
    const sec = Number(retryHeader);
    if (Number.isFinite(sec) && sec > 0) {
      retryMs = sec * 1000;
    } else {
      const parsedDate = Date.parse(retryHeader);
      if (Number.isFinite(parsedDate) && parsedDate > now) {
        retryMs = parsedDate - now;
      }
    }
  }

  let banUntil = 0;
  const m = String(detailText || '').match(/banned until (\d{10,15})/i);
  if (m) {
    const rawNum = Number(m[1]);
    if (Number.isFinite(rawNum)) {
      banUntil = m[1].length <= 10 ? rawNum * 1000 : rawNum;
    }
  }

  const blockedUntil = Math.max(st.blockedUntil || 0, banUntil || 0, now + retryMs);
  st.blockedUntil = blockedUntil;
  st.lastStatus = status;
  st.lastMessage = `Binance API ${status}: ${detailText}`;
  throw new BinanceRateLimitError(st.lastMessage, { status, market, blockedUntil });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveTf(tf) {
  const key = String(tf || '5').trim();
  if (TF_CONFIG[key]) return TF_CONFIG[key];
  if (!key.endsWith('M') && TF_CONFIG[key.toLowerCase()]) {
    return TF_CONFIG[key.toLowerCase()];
  }

  const moUpper = /^(\d+)M$/.exec(key) || /^(\d+)mo$/i.exec(key);
  if (moUpper) {
    const months = Math.min(12, Math.max(1, parseInt(moUpper[1], 10)));
    return months === 1
      ? TF_CONFIG.M
      : { interval: '1M', stepMs: 30 * 86_400_000, factor: months, monthlyFactor: months };
  }

  let totalMinutes = NaN;
  if (/^\d+$/.test(key)) {
    totalMinutes = parseInt(key, 10);
    if (totalMinutes >= 86400 && totalMinutes % 43200 === 0 && totalMinutes / 43200 <= 12) {
      const months = totalMinutes / 43200;
      return {
        interval: '1M',
        stepMs: 30 * 86_400_000,
        factor: months,
        monthlyFactor: months,
      };
    }
  } else {
    const m = /^(\d+)\s*([a-zA-Z]+)$/.exec(key);
    if (m) {
      const n = parseInt(m[1], 10);
      const u = m[2].toLowerCase();
      if (u === 'm' || u === 'min') totalMinutes = n;
      else if (u === 'h') totalMinutes = n * 60;
      else if (u === 'd') totalMinutes = n * 1440;
      else if (u === 'w') totalMinutes = n * 10080;
    }
  }

  if (Number.isFinite(totalMinutes) && totalMinutes >= 1 && totalMinutes <= 525_600) {
    for (const [baseMin, interval] of BINANCE_NATIVE_BASES) {
      if (totalMinutes % baseMin === 0) {
        const factor = totalMinutes / baseMin;
        if (factor === 1) {
          return { interval, stepMs: baseMin * 60_000, factor: 1 };
        }
        if (factor > 60) {
          throw new Error(`Unsupported custom timeframe factor (${factor}x) for ${key}`);
        }
        return {
          interval,
          stepMs: baseMin * 60_000,
          factor,
          bucketMs: totalMinutes * 60_000,
        };
      }
    }
  }

  return TF_CONFIG['5'];
}

export function isBinanceSymbol(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return false;
  return (
    s.startsWith('BINANCE:') ||
    s.startsWith('BINANCE_SPOT:') ||
    s.startsWith('BINANCE_FUTURES:')
  );
}

export function parseBinanceSymbol(raw) {
  const clean = String(raw || '').trim().toUpperCase();

  let prefix = '';
  let ticker = clean;
  if (clean.includes(':')) {
    const idx = clean.indexOf(':');
    prefix = clean.slice(0, idx);
    ticker = clean.slice(idx + 1);
  }

  let market = 'spot';
  let apiSymbol = ticker;

  if (ticker.endsWith('.PERP')) {
    apiSymbol = ticker.slice(0, -5);
    market = apiSymbol.includes('USD_') ? 'cm' : apiSymbol.endsWith('USD') ? 'cm' : 'um';
  } else if (ticker.endsWith('.P')) {
    apiSymbol = ticker.slice(0, -2);
    if (apiSymbol.endsWith('USD') && !apiSymbol.endsWith('USDT') && !apiSymbol.endsWith('TUSD') && !apiSymbol.endsWith('USDC') && !apiSymbol.endsWith('FDUSD')) {
      market = 'cm';
      apiSymbol = `${apiSymbol}_PERP`;
    } else {
      market = 'um';
    }
  } else if (/_PERP$/i.test(ticker) || /USD_\d{6}$/i.test(ticker)) {
    market = 'cm';
    apiSymbol = ticker;
  } else if (/USDT_\d{6}$/i.test(ticker) || prefix === 'BINANCE_FUTURES') {
    market = 'um';
    apiSymbol = ticker;
  } else if (prefix === 'BINANCE_SPOT') {
    market = 'spot';
    apiSymbol = ticker;
  }

  let canonicalTicker = apiSymbol;
  if (market === 'um' && !/_\d{6}$/.test(apiSymbol)) {
    canonicalTicker = `${apiSymbol}.P`;
  }

  return {
    market,
    apiSymbol,
    canonical: `BINANCE:${canonicalTicker}`,
    canonicalTicker,
    marketLabel: MARKET_LABELS[market],
    type: market === 'spot' ? 'crypto' : 'futures',
  };
}

async function binanceFetchJson(market, pathAndQuery, timeoutMs = 10_000) {
  assertNotRateLimited(market);
  const rl = getRateLimitState(market);
  if (rl.usedWeight1m >= 1800 && Date.now() - rl.usedWeightAt < 60_000) {
    await sleep(450);
  }

  const candidates = [...(REST_BASES[market] || REST_BASES.spot)];
  const preferred = preferredBaseByMarket.get(market);
  if (preferred) {
    const idx = candidates.indexOf(preferred);
    if (idx > 0) {
      candidates.splice(idx, 1);
      candidates.unshift(preferred);
    }
  }

  let lastErr = null;
  for (const base of candidates) {
    const url = `${base}${pathAndQuery}`;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json' },
      });
      recordWeightHeader(market, res);
      const text = await res.text();
      if (res.status === 429 || res.status === 418) {
        let detail = text.slice(0, 220);
        try {
          const parsed = JSON.parse(text);
          if (parsed?.msg) detail = `${parsed.msg} (code ${parsed.code})`;
        } catch {
          // keep text slice
        }
        // Never cascade 429/418 onto mirror domains sharing the same IP limit bucket
        triggerRateLimit(market, res.status, res, detail);
      }
      if (res.status === 451 || res.status === 403 || res.status >= 500) {
        lastErr = new Error(`Binance HTTP ${res.status} at ${base}`);
        continue;
      }
      if (!res.ok) {
        let detail = text.slice(0, 180);
        try {
          const parsed = JSON.parse(text);
          if (parsed?.msg) detail = `${parsed.msg} (code ${parsed.code})`;
        } catch {
          // keep text slice
        }
        throw new Error(`Binance API ${res.status}: ${detail}`);
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        lastErr = new Error(`Binance non-JSON response from ${base}`);
        continue;
      }
      preferredBaseByMarket.set(market, base);
      return json;
    } catch (err) {
      if (err?.isRateLimit || String(err?.message || err).startsWith('Binance API 4')) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error(`All Binance ${market} endpoints failed`);
}

function tickSizeToPricescale(tickStr) {
  if (!tickStr) return 100;
  const trimmed = String(tickStr).trim().replace(/0+$/, '');
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx === -1) return 1;
  const decimals = Math.min(8, trimmed.length - dotIdx - 1);
  return 10 ** decimals;
}

function normalizePriceScale(symMeta) {
  const filters = Array.isArray(symMeta?.filters) ? symMeta.filters : [];
  const priceFilter = filters.find((f) => f?.filterType === 'PRICE_FILTER');
  if (priceFilter?.tickSize) {
    return tickSizeToPricescale(priceFilter.tickSize);
  }
  if (typeof symMeta?.pricePrecision === 'number') {
    return 10 ** Math.min(8, Math.max(0, symMeta.pricePrecision));
  }
  if (typeof symMeta?.quotePrecision === 'number') {
    return 10 ** Math.min(8, Math.max(0, symMeta.quotePrecision));
  }
  return 100;
}

async function loadExchangeInfo(market) {
  const cached = exchangeCache.get(market);
  if (cached && Date.now() - cached.at < 30 * 60_000) {
    return cached;
  }
  if (exchangeInflight.has(market)) {
    return exchangeInflight.get(market);
  }

  const task = (async () => {
    const data = await binanceFetchJson(market, '/exchangeInfo', 14_000);
    const rawList = Array.isArray(data?.symbols) ? data.symbols : [];
    const items = [];
    const byApiSymbol = new Map();

    for (const s of rawList) {
      const apiSymbol = String(s?.symbol || '').toUpperCase();
      if (!apiSymbol) continue;
      if (market === 'spot') {
        if (s.status !== 'TRADING') continue;
      } else {
        const status = s.status || s.contractStatus;
        if (
          status !== 'TRADING' ||
          (s.contractType !== 'PERPETUAL' && s.contractType !== 'TRADIFI_PERPETUAL')
        ) {
          continue;
        }
      }

      const pricescale = normalizePriceScale(s);
      const baseAsset = String(s.baseAsset || '').toUpperCase();
      const quoteAsset = String(s.quoteAsset || '').toUpperCase();
      const ticker = market === 'um' ? `${apiSymbol}.P` : apiSymbol;
      const canonical = `BINANCE:${ticker}`;
      const marketTag =
        market === 'um' ? 'Binance 永续合约' : market === 'cm' ? 'Binance 币本位永续' : 'Binance 现货';
      const cls = classifyBinanceSymbol(s, market);

      const entry = {
        symbol: canonical,
        ticker,
        apiSymbol,
        source: 'binance',
        market,
        contractType: s.contractType || null,
        category: cls.category,
        categoryLabel: cls.categoryLabel,
        type: cls.type,
        exchange: 'BINANCE',
        prefix: 'BINANCE',
        baseAsset,
        quoteAsset,
        description: `${baseAsset}/${quoteAsset} (${marketTag} · ${cls.categoryLabel})`,
        pricescale,
        minmov: 1,
      };
      items.push(entry);
      byApiSymbol.set(apiSymbol, entry);
    }

    items.sort((a, b) => {
      const ra = getPopularityRank(a);
      const rb = getPopularityRank(b);
      if (ra !== rb) return ra - rb;
      if (a.quoteAsset === 'USDT' && b.quoteAsset !== 'USDT') return -1;
      if (a.quoteAsset !== 'USDT' && b.quoteAsset === 'USDT') return 1;
      return a.ticker.localeCompare(b.ticker);
    });

    const record = { at: Date.now(), items, byApiSymbol };
    exchangeCache.set(market, record);
    return record;
  })().finally(() => {
    exchangeInflight.delete(market);
  });

  exchangeInflight.set(market, task);
  return task;
}

function normalizeBinanceMarkets(marketFilter = 'all') {
  const m = String(marketFilter || 'all').trim().toLowerCase();
  if (m === 'spot' || m === 'binance_spot') return ['spot'];
  if (m === 'futures' || m === 'binance_futures') return ['um', 'cm'];
  if (m === 'um') return ['um'];
  if (m === 'cm') return ['cm'];
  return ['um', 'spot', 'cm'];
}

export async function getBinanceCatalog(marketFilter = 'all', categoryFilter = 'all') {
  const markets = normalizeBinanceMarkets(marketFilter);
  const cat = String(categoryFilter || 'all').trim().toLowerCase();

  const settled = await Promise.allSettled(markets.map((m) => loadExchangeInfo(m)));
  const merged = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      merged.push(...res.value.items);
    }
  }
  if (!cat || cat === 'all') return merged;
  return merged.filter((item) => item.category === cat);
}

export async function getBinanceCategoryCounts(marketFilter = 'all') {
  const list = await getBinanceCatalog(marketFilter, 'all');
  const counts = {
    all: list.length,
    crypto: 0,
    stock: 0,
    tradfi: 0,
    metal: 0,
    commodity: 0,
    index: 0,
    forex: 0,
  };
  for (const item of list) {
    if (item.category && counts[item.category] != null) {
      counts[item.category] += 1;
    }
  }
  return counts;
}

export async function searchBinanceSymbols(
  query,
  marketFilter = 'all',
  categoryFilter = 'all',
  limit = 80
) {
  const q = String(query || '').trim().toUpperCase();
  const maxItems = Math.min(Math.max(1, Number(limit) || 80), 200);
  const catalog = await getBinanceCatalog(marketFilter, categoryFilter);
  if (!q) {
    if (marketFilter === 'all' && (!categoryFilter || categoryFilter === 'all')) {
      const sorted = [...catalog].sort((a, b) => {
        const ra = getPopularityRank(a);
        const rb = getPopularityRank(b);
        if (ra !== rb) return ra - rb;
        if (a.market !== b.market) return a.market === 'um' ? -1 : b.market === 'um' ? 1 : 0;
        return a.ticker.localeCompare(b.ticker);
      });
      return sorted.slice(0, maxItems);
    }
    return catalog.slice(0, maxItems);
  }

  const qNorm = q.replace(/^BINANCE(_SPOT|_FUTURES)?:/, '').replace(/\.PERP$/, '.P');
  const qClean = qNorm.replace(/\.P$/, '').replace(/[/_-]/g, '');

  const scored = [];
  for (const item of catalog) {
    const tickerUpper = item.ticker.toUpperCase();
    const apiUpper = item.apiSymbol.toUpperCase();
    const descUpper = item.description.toUpperCase();
    const catUpper = String(item.categoryLabel || '').toUpperCase();
    const pairCompact = `${item.baseAsset}${item.quoteAsset}`.toUpperCase();

    let score = 0;
    if (tickerUpper === qNorm || item.symbol === q) score += 1200;
    else if (apiUpper === qClean || item.baseAsset === qClean) score += 1000;
    else if (tickerUpper.startsWith(qNorm) || apiUpper.startsWith(qClean)) score += 600;
    else if (pairCompact.includes(qClean) || apiUpper.includes(qClean)) score += 300;
    else if (descUpper.includes(qNorm) || catUpper.includes(qNorm)) score += 150;
    else continue;

    if (item.market === 'um') score += 60;
    else if (item.market === 'spot') score += 45;
    if (item.quoteAsset === 'USDT') score += 40;
    const rank = getPopularityRank(item);
    if (rank < 500) score += Math.max(1, 50 - Math.floor(rank / 4));

    scored.push({ score, item });
  }

  scored.sort((a, b) => b.score - a.score || a.item.ticker.localeCompare(b.item.ticker));
  return scored.slice(0, maxItems).map((s) => s.item);
}

export async function getBinanceSymbolInfo(rawSymbol) {
  const parsed = parseBinanceSymbol(rawSymbol);
  try {
    const infoMap = await loadExchangeInfo(parsed.market);
    const hit = infoMap.byApiSymbol.get(parsed.apiSymbol);
    if (hit) {
      return {
        ticker: parsed.canonicalTicker,
        tickerid: parsed.canonical,
        prefix: 'BINANCE',
        exchange: 'BINANCE',
        description: hit.description,
        type: hit.type,
        category: hit.category,
        categoryLabel: hit.categoryLabel,
        market: parsed.market,
        base_currency: hit.baseAsset,
        currency_code: hit.quoteAsset,
        pricescale: hit.pricescale,
        minmov: hit.minmov,
        timezone: 'Etc/UTC',
        session: '24x7',
      };
    }
  } catch {
    // fallback descriptor below
  }

  return {
    ticker: parsed.canonicalTicker,
    tickerid: parsed.canonical,
    prefix: 'BINANCE',
    exchange: 'BINANCE',
    description: `${parsed.apiSymbol} (${parsed.marketLabel})`,
    type: parsed.type,
    market: parsed.market,
    pricescale: parsed.apiSymbol.includes('DOGE') || parsed.apiSymbol.includes('XRP') ? 10000 : 100,
    minmov: 1,
    timezone: 'Etc/UTC',
    session: '24x7',
  };
}

function mapKlineRow(row) {
  return {
    time: Number(row[0]),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5] ?? 0),
  };
}

function monthlyBucketStart(ms, months) {
  const d = new Date(ms);
  const idx = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months) * months;
  return Date.UTC(Math.floor(idx / 12), idx % 12, 1);
}

function resampleMonthlyBars(bars, months) {
  if (!months || months <= 1 || bars.length === 0) return bars;
  const buckets = new Map();
  for (const b of bars) {
    const t = monthlyBucketStart(b.time, months);
    const prev = buckets.get(t);
    if (!prev) {
      buckets.set(t, {
        time: t,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      });
    } else {
      if (b.high > prev.high) prev.high = b.high;
      if (b.low < prev.low) prev.low = b.low;
      prev.close = b.close;
      prev.volume += b.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

function resampleBars(bars, bucketMs, tf) {
  if (tf?.monthlyFactor) return resampleMonthlyBars(bars, tf.monthlyFactor);
  if (!bucketMs || bars.length === 0) return bars;
  const buckets = new Map();
  for (const b of bars) {
    const t = Math.floor(b.time / bucketMs) * bucketMs;
    const prev = buckets.get(t);
    if (!prev) {
      buckets.set(t, {
        time: t,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      });
    } else {
      if (b.high > prev.high) prev.high = b.high;
      if (b.low < prev.low) prev.low = b.low;
      prev.close = b.close;
      prev.volume += b.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

function mergeCoveredRanges(ranges, stepMs) {
  if (!Array.isArray(ranges) || ranges.length === 0) return [];
  const valid = ranges
    .filter((r) => Array.isArray(r) && r.length === 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[1] >= r[0])
    .sort((a, b) => a[0] - b[0]);
  if (valid.length === 0) return [];
  const gapTol = Math.max(stepMs, 60_000) * 1.5;
  const out = [[valid[0][0], valid[0][1]]];
  for (let i = 1; i < valid.length; i += 1) {
    const [s, e] = valid[i];
    const last = out[out.length - 1];
    if (s <= last[1] + gapTol) {
      if (e > last[1]) last[1] = e;
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function subtractCoveredRanges(targetStart, targetEnd, coveredRanges, stepMs) {
  if (targetEnd < targetStart) return [];
  if (!Array.isArray(coveredRanges) || coveredRanges.length === 0) {
    return [[targetStart, targetEnd]];
  }
  const missing = [];
  let cursor = targetStart;
  const gapTol = Math.max(stepMs, 60_000);
  for (const [cs, ce] of coveredRanges) {
    if (ce < cursor) continue;
    if (cs > targetEnd) break;
    if (cs > cursor + gapTol) {
      missing.push([cursor, Math.min(targetEnd, cs - 1)]);
    }
    cursor = Math.max(cursor, ce + 1);
    if (cursor > targetEnd) break;
  }
  if (cursor <= targetEnd) {
    missing.push([cursor, targetEnd]);
  }
  return missing;
}

function isRangeFullyCovered(coveredRanges, startMs, endMs, stepMs) {
  return subtractCoveredRanges(startMs, endMs, coveredRanges, stepMs).length === 0;
}

function loadKlineSeriesCache(market, apiSymbol, interval) {
  const key = `${market}|${apiSymbol}|${interval}`;
  const mem = klineSeriesCache.get(key);
  if (mem) {
    // Refresh LRU order
    klineSeriesCache.delete(key);
    klineSeriesCache.set(key, mem);
    return mem;
  }

  const entry = { bars: [], coveredRanges: [] };
  if (klineSeriesCache.size >= 16) {
    const oldest = klineSeriesCache.keys().next().value;
    if (oldest !== undefined) klineSeriesCache.delete(oldest);
  }
  klineSeriesCache.set(key, entry);
  return entry;
}

function saveKlineSeriesCache(market, apiSymbol, interval, stepMs, entry) {
  const maxBars = 15_000;
  if (entry.bars.length > maxBars) {
    entry.bars = entry.bars.slice(-maxBars);
    const minTime = entry.bars[0]?.time ?? 0;
    entry.coveredRanges = mergeCoveredRanges(
      entry.coveredRanges
        .map(([s, e]) => [Math.max(s, minTime), e])
        .filter(([s, e]) => e >= s),
      stepMs
    );
  }
}

function mergeBarsIntoSeries(series, incomingBars) {
  if (!incomingBars.length) return;
  const map = new Map();
  for (const b of series.bars) map.set(b.time, b);
  for (const b of incomingBars) map.set(b.time, b);
  series.bars = [...map.values()].sort((a, b) => a.time - b.time);
}

export async function getBinanceCandles({ symbol, timeframe, fromMs, toMs, count = 1500 }) {
  const parsed = parseBinanceSymbol(symbol);
  const tf = resolveTf(timeframe);
  const factor = tf.factor || 1;
  // limit=1000 uses half the Binance Futures weight (5 vs 10 for 1500)
  const pageLimit = 1000;
  const reqCount = Math.min(Math.max(1, Number(count) || 1500), 15000);
  const fromNorm = fromMs != null ? Math.floor(fromMs) : '';
  const toNorm = toMs != null ? Math.floor(toMs) : '';
  const inflightKey = `${parsed.canonical}|${tf.interval}|${tf.bucketMs || 0}|${tf.monthlyFactor || 0}|${fromNorm}|${toNorm}|${reqCount}`;

  if (candlesInflight.has(inflightKey)) {
    return candlesInflight.get(inflightKey);
  }

  const task = (async () => {
    const closedBoundary = Date.now() - Math.max(120_000, 2 * tf.stepMs);
    const series = loadKlineSeriesCache(parsed.market, parsed.apiSymbol, tf.interval, tf.stepMs);
    let dirty = false;

    if (fromMs != null) {
      const effBucket = tf.bucketMs || (tf.monthlyFactor ? tf.monthlyFactor * 30 * 86_400_000 : tf.stepMs);
      const alignedFrom = Math.max(0, Math.floor(fromMs / effBucket) * effBucket);
      const endLimit = toMs != null ? Math.min(Date.now(), Math.floor(toMs)) : Date.now();
      const missingRanges = subtractCoveredRanges(alignedFrom, endLimit, series.coveredRanges, tf.stepMs);
      const maxRawBars = 9000 * factor;
      let totalPages = 0;
      const fetchedAll = [];

      for (const [subStart, subEnd] of missingRanges) {
        if (totalPages >= 8 || fetchedAll.length >= maxRawBars) break;
        let cursor = subStart;
        let hitLimit = false;
        let lastFetchedTime = subStart - 1;

        while (cursor <= subEnd && totalPages < 8 && fetchedAll.length < maxRawBars) {
          if (totalPages > 0) {
            const rl = getRateLimitState(parsed.market);
            await sleep(rl.usedWeight1m >= 1200 ? 250 : 75);
          }
          totalPages += 1;
          const qs = new URLSearchParams({
            symbol: parsed.apiSymbol,
            interval: tf.interval,
            startTime: String(cursor),
            endTime: String(subEnd),
            limit: String(pageLimit),
          });
          const rows = await binanceFetchJson(parsed.market, `/klines?${qs.toString()}`, 12_000);
          if (!Array.isArray(rows) || rows.length === 0) break;

          for (const r of rows) {
            const bar = mapKlineRow(r);
            fetchedAll.push(bar);
            if (bar.time > lastFetchedTime) lastFetchedTime = bar.time;
          }

          const lastTime = Number(rows[rows.length - 1][0]);
          if (rows.length < pageLimit || lastTime >= subEnd || lastTime < cursor) break;
          if (totalPages >= 8 || fetchedAll.length >= maxRawBars) {
            hitLimit = true;
            break;
          }
          cursor = lastTime + 1;
        }

        const safeCoveredEnd = Math.min(closedBoundary, hitLimit ? lastFetchedTime : subEnd);
        if (safeCoveredEnd >= subStart) {
          series.coveredRanges = mergeCoveredRanges(
            [...series.coveredRanges, [subStart, safeCoveredEnd]],
            tf.stepMs
          );
          dirty = true;
        }
      }

      if (fetchedAll.length > 0) {
        mergeBarsIntoSeries(series, fetchedAll);
        dirty = true;
      }

      // Filter from un-trimmed merged bars BEFORE saveKlineSeriesCache trims shared cache to 15,000 newest bars
      let bars = series.bars.filter((b) => b.time >= alignedFrom && b.time <= endLimit);
      if (tf.bucketMs || tf.monthlyFactor) {
        bars = resampleBars(bars, tf.bucketMs, tf);
      }
      if (dirty) {
        saveKlineSeriesCache(parsed.market, parsed.apiSymbol, tf.interval, tf.stepMs, series);
      }
      return {
        bars,
        market: parsed.market,
        symbol: parsed.canonical,
      };
    }

    const targetRaw = Math.min(reqCount * factor, 15000);
    const estEnd = toMs != null ? Math.floor(toMs) : null;
    if (estEnd != null && estEnd <= closedBoundary) {
      const estFrom = Math.max(0, estEnd - targetRaw * tf.stepMs);
      if (isRangeFullyCovered(series.coveredRanges, estFrom, estEnd, tf.stepMs)) {
        const cachedSlice = series.bars.filter((b) => b.time <= estEnd);
        if (cachedSlice.length >= targetRaw) {
          let bars = cachedSlice.slice(-targetRaw);
          if (tf.bucketMs || tf.monthlyFactor) {
            bars = resampleBars(bars, tf.bucketMs, tf);
          }
          if (bars.length > reqCount) bars = bars.slice(-reqCount);
          return {
            bars,
            market: parsed.market,
            symbol: parsed.canonical,
          };
        }
      }
    }

    const byTime = new Map();
    let endCursor = estEnd;
    let pages = 0;

    while (byTime.size < targetRaw && pages < 12) {
      if (pages > 0) {
        const rl = getRateLimitState(parsed.market);
        await sleep(rl.usedWeight1m >= 1200 ? 250 : 75);
      }
      pages += 1;
      const want = Math.min(pageLimit, targetRaw - byTime.size);
      const qs = new URLSearchParams({
        symbol: parsed.apiSymbol,
        interval: tf.interval,
        limit: String(want),
      });
      if (endCursor != null) {
        qs.set('endTime', String(endCursor));
      }
      const rows = await binanceFetchJson(parsed.market, `/klines?${qs.toString()}`, 12_000);
      if (!Array.isArray(rows) || rows.length === 0) break;

      for (const r of rows) {
        const bar = mapKlineRow(r);
        byTime.set(bar.time, bar);
      }

      const firstTime = Number(rows[0][0]);
      if (rows.length < want || firstTime <= 0) break;
      endCursor = firstTime - 1;
    }

    const rawSorted = [...byTime.values()].sort((a, b) => a.time - b.time);
    if (rawSorted.length > 0) {
      mergeBarsIntoSeries(series, rawSorted);
      const covStart = rawSorted[0].time;
      const covEnd = Math.min(rawSorted[rawSorted.length - 1].time, closedBoundary);
      if (covEnd >= covStart) {
        series.coveredRanges = mergeCoveredRanges(
          [...series.coveredRanges, [covStart, covEnd]],
          tf.stepMs
        );
      }
      saveKlineSeriesCache(parsed.market, parsed.apiSymbol, tf.interval, tf.stepMs, series);
    }

    let bars = rawSorted;
    if (tf.bucketMs || tf.monthlyFactor) {
      bars = resampleBars(bars, tf.bucketMs, tf);
    }
    if (bars.length > reqCount) {
      bars = bars.slice(-reqCount);
    }

    return {
      bars,
      market: parsed.market,
      symbol: parsed.canonical,
    };
  })().finally(() => {
    candlesInflight.delete(inflightKey);
  });

  candlesInflight.set(inflightKey, task);
  return task;
}

function getAllMarketTickerUrls(market) {
  if (market === 'um') {
    return [
      `${UM_WS_MARKET_BASE}/ws/!ticker@arr`,
      'wss://fstream.binance.com/ws/!ticker@arr',
    ];
  }
  if (market === 'cm') {
    return [`${CM_WS_BASE}/ws/!ticker@arr`];
  }
  return SPOT_WS_BASES.map((b) => `${b}/ws/!ticker@arr`);
}

function ensureMarketTickerStream(market) {
  let entry = marketTickerStreams.get(market);
  if (entry) {
    entry.lastAccessAt = Date.now();
    return entry;
  }

  let resolveReady;
  const readyPromise = new Promise((res) => {
    resolveReady = res;
  });

  entry = {
    bySymbol: new Map(),
    handle: null,
    lastMsgAt: 0,
    lastAccessAt: Date.now(),
    readyPromise,
    resolveReady,
    idleTimer: null,
  };

  entry.handle = openManagedStream(getAllMarketTickerUrls(market), {
    onMessage: (frame) => {
      const arr = Array.isArray(frame) ? frame : Array.isArray(frame?.data) ? frame.data : null;
      if (!arr || arr.length === 0) return;
      for (const t of arr) {
        const apiSym = String(t?.s || '').toUpperCase();
        const lp = Number(t?.c);
        if (!apiSym || !Number.isFinite(lp)) continue;
        const bid = Number(t?.b);
        const ask = Number(t?.a);
        const prev = entry.bySymbol.get(apiSym) || {};
        entry.bySymbol.set(apiSym, {
          ...prev,
          lp,
          ...(Number.isFinite(bid) ? { bid } : {}),
          ...(Number.isFinite(ask) ? { ask } : {}),
          ...(Number.isFinite(Number(t?.B)) ? { bid_size: Number(t.B) } : {}),
          ...(Number.isFinite(Number(t?.A)) ? { ask_size: Number(t.A) } : {}),
        });
      }
      entry.lastMsgAt = Date.now();
      entry.resolveReady();
    },
  });

  entry.idleTimer = setInterval(() => {
    if (Date.now() - entry.lastAccessAt > 10 * 60_000) {
      clearInterval(entry.idleTimer);
      marketTickerStreams.delete(market);
      void entry.handle?.stop();
    }
  }, 60_000);
  entry.idleTimer.unref?.();

  marketTickerStreams.set(market, entry);
  return entry;
}

const UTC_DAY_MS = 86_400_000;
const UTC_DAILY_CONCURRENCY = 6;
const UTC_DAILY_FAIL_BACKOFF_MS = 30_000;
const UTC_DAILY_NO_TODAY_REFRESH_MS = 60_000;
const UTC_DAILY_CACHE_MAX = 500;
const UTC_DAILY_BACKOFF_MAX = 500;

const utcDailyCache = new Map(); // `${market}|${apiSymbol}` -> { dayStartMs, prevClose, open, high, low, volume, quoteVolume, hasTodayBar, fetchedAt, wsUpdatedAt }
const utcDailyInflight = new Map(); // `${market}|${apiSymbol}|${dayStartMs}` -> Promise
const utcDailyFailBackoff = new Map(); // `${market}|${apiSymbol}` -> retryAfterMs

function setUtcDailyCache(key, entry) {
  utcDailyCache.delete(key);
  utcDailyCache.set(key, entry);
  while (utcDailyCache.size > UTC_DAILY_CACHE_MAX) {
    const oldestKey = utcDailyCache.keys().next().value;
    if (oldestKey === undefined) break;
    utcDailyCache.delete(oldestKey);
  }
}

function setUtcDailyFailBackoff(key, retryAfterMs) {
  const now = Date.now();
  if (utcDailyFailBackoff.size >= UTC_DAILY_BACKOFF_MAX) {
    for (const [k, exp] of utcDailyFailBackoff) {
      if (exp <= now) utcDailyFailBackoff.delete(k);
    }
  }
  utcDailyFailBackoff.delete(key);
  utcDailyFailBackoff.set(key, retryAfterMs);
  while (utcDailyFailBackoff.size > UTC_DAILY_BACKOFF_MAX) {
    const oldestKey = utcDailyFailBackoff.keys().next().value;
    if (oldestKey === undefined) break;
    utcDailyFailBackoff.delete(oldestKey);
  }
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

async function fetchUtcDailyBaseline(market, apiSymbol, todayStart) {
  const key = `${market}|${apiSymbol}`;
  const now = Date.now();
  const existing = utcDailyCache.get(key);
  const backoffUntil = utcDailyFailBackoff.get(key) || 0;
  if (backoffUntil > now) return existing || null;
  if (backoffUntil > 0) utcDailyFailBackoff.delete(key);

  const rl = getRateLimitState(market);
  if (rl.blockedUntil > now || rl.usedWeight1m >= 1800) {
    return existing || null;
  }

  const inflightKey = `${key}|${todayStart}`;
  if (utcDailyInflight.has(inflightKey)) {
    return utcDailyInflight.get(inflightKey);
  }

  const task = (async () => {
    try {
      const rows = await binanceFetchJson(
        market,
        `/klines?symbol=${encodeURIComponent(apiSymbol)}&interval=1d&limit=2`,
        8_000
      );
      if (!Array.isArray(rows) || rows.length === 0) {
        setUtcDailyFailBackoff(key, Date.now() + UTC_DAILY_FAIL_BACKOFF_MS);
        return utcDailyCache.get(key) || null;
      }

      const parsed = rows
        .map((r) => ({
          time: Number(r[0]),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[5] ?? 0),
          quoteVolume: Number(r[7] ?? 0),
        }))
        .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close))
        .sort((a, b) => a.time - b.time);

      if (parsed.length === 0) {
        setUtcDailyFailBackoff(key, Date.now() + UTC_DAILY_FAIL_BACKOFF_MS);
        return utcDailyCache.get(key) || null;
      }

      const fetchedAt = Date.now();
      const newest = parsed[parsed.length - 1];
      const prevEntry = utcDailyCache.get(key);
      let nextEntry;

      if (newest.time >= todayStart) {
        const effectiveDayStart = newest.time;
        const prevClose = parsed.length >= 2 ? parsed[parsed.length - 2].close : newest.open;
        if (!Number.isFinite(prevClose) || prevClose <= 0) {
          setUtcDailyFailBackoff(key, fetchedAt + UTC_DAILY_FAIL_BACKOFF_MS);
          return prevEntry || null;
        }
        const keepLiveWsStats =
          prevEntry &&
          prevEntry.dayStartMs === effectiveDayStart &&
          prevEntry.hasTodayBar &&
          (prevEntry.wsUpdatedAt || 0) > fetchedAt;
        nextEntry = {
          dayStartMs: effectiveDayStart,
          prevClose,
          open: Number.isFinite(newest.open) ? newest.open : null,
          high: keepLiveWsStats ? prevEntry.high : newest.high,
          low: keepLiveWsStats ? prevEntry.low : newest.low,
          volume: keepLiveWsStats ? prevEntry.volume : newest.volume,
          quoteVolume: keepLiveWsStats ? prevEntry.quoteVolume : newest.quoteVolume,
          hasTodayBar: true,
          fetchedAt,
          wsUpdatedAt: keepLiveWsStats ? prevEntry.wsUpdatedAt : fetchedAt,
        };
      } else {
        const prevClose = newest.close;
        if (!Number.isFinite(prevClose) || prevClose <= 0) {
          setUtcDailyFailBackoff(key, fetchedAt + UTC_DAILY_FAIL_BACKOFF_MS);
          return prevEntry || null;
        }
        nextEntry = {
          dayStartMs: todayStart,
          prevClose,
          open: null,
          high: null,
          low: null,
          volume: 0,
          quoteVolume: 0,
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

async function ensureUtcDailyBaselines(market, apiSymbols) {
  const list = [...new Set((apiSymbols || []).filter(Boolean))];
  if (list.length === 0) return;

  const now = Date.now();
  const todayStart = utcDayStartMs(now);
  const toFetch = list.filter((sym) => {
    const entry = utcDailyCache.get(`${market}|${sym}`);
    return needsBaselineRefresh(entry, todayStart, now);
  });
  if (toFetch.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(UTC_DAILY_CONCURRENCY, toFetch.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < toFetch.length) {
        const rl = getRateLimitState(market);
        if (rl.blockedUntil > Date.now() || rl.usedWeight1m >= 1800) break;
        const idx = cursor++;
        if (idx >= toFetch.length) break;
        await fetchUtcDailyBaseline(market, toFetch[idx], todayStart);
      }
    })
  );
}

function computeUtcQuoteFields(lp, entry, now = Date.now()) {
  const todayStart = utcDayStartMs(now);
  const hasValidBaseline = isBaselineValidForDay(entry, todayStart, now);
  const hasTodayStats = Boolean(
    entry &&
      entry.hasTodayBar &&
      (entry.dayStartMs === todayStart ||
        (entry.dayStartMs === todayStart + UTC_DAY_MS && entry.dayStartMs - now < 60_000))
  );

  if (hasTodayStats && Number.isFinite(lp)) {
    if (!Number.isFinite(entry.high) || lp > entry.high) entry.high = lp;
    if (!Number.isFinite(entry.low) || lp < entry.low) entry.low = lp;
  }

  let highPrice = null;
  let lowPrice = null;
  let volume = null;
  let quoteVolume = null;
  if (hasTodayStats) {
    highPrice = Number.isFinite(entry.high) ? entry.high : Number.isFinite(lp) ? lp : null;
    lowPrice = Number.isFinite(entry.low) ? entry.low : Number.isFinite(lp) ? lp : null;
    volume = Number.isFinite(entry.volume) ? entry.volume : 0;
    quoteVolume = Number.isFinite(entry.quoteVolume) ? entry.quoteVolume : 0;
  } else if (hasValidBaseline) {
    highPrice = Number.isFinite(lp) ? lp : null;
    lowPrice = Number.isFinite(lp) ? lp : null;
    volume = 0;
    quoteVolume = 0;
  }

  let ch = null;
  let chp = null;
  if (hasValidBaseline && Number.isFinite(lp)) {
    const rawCh = lp - entry.prevClose;
    ch = Math.abs(rawCh) < 1e-12 ? 0 : Number(rawCh.toFixed(10));
    const rawChp = (rawCh / entry.prevClose) * 100;
    chp = Math.abs(rawChp) < 1e-9 ? 0 : Number(rawChp.toFixed(6));
  }

  return {
    ch,
    chp,
    prev_close: hasValidBaseline ? entry.prevClose : null,
    utc_day_start: hasValidBaseline ? entry.dayStartMs : todayStart,
    high_price: highPrice,
    low_price: lowPrice,
    volume,
    quoteVolume,
  };
}

async function loadMarketSnapshot(market, requestedApiSymbols = null) {
  const wsEntry = ensureMarketTickerStream(market);
  if (wsEntry.bySymbol.size > 0 && Date.now() - wsEntry.lastMsgAt < 20_000) {
    return wsEntry.bySymbol;
  }

  // Wait briefly for zero-weight WS !ticker@arr stream on cold start
  await Promise.race([wsEntry.readyPromise, sleep(1_200)]);
  if (wsEntry.bySymbol.size > 0 && Date.now() - wsEntry.lastMsgAt < 20_000) {
    return wsEntry.bySymbol;
  }

  // Fallback to REST only with long 60s TTL, and never if rate-limited
  const cached = quotesSnapshotCache.get(market);
  if (cached && Date.now() - cached.at < 60_000) {
    return cached.bySymbol;
  }
  const rl = getRateLimitState(market);
  if (rl.blockedUntil > Date.now()) {
    return cached?.bySymbol || wsEntry.bySymbol;
  }
  if (quotesInflight.has(market)) {
    return quotesInflight.get(market);
  }

  // Small cold-start optimization: if only <= 4 symbols needed, fetch single-symbol tickers (weight 1 each)
  if (Array.isArray(requestedApiSymbols) && requestedApiSymbols.length > 0 && requestedApiSymbols.length <= 4) {
    const bySymbol = new Map(wsEntry.bySymbol);
    const results = await Promise.allSettled(
      requestedApiSymbols.map((sym) =>
        binanceFetchJson(market, `/ticker/24hr?symbol=${encodeURIComponent(sym)}`, 8_000)
      )
    );
    for (const r of results) {
      if (r.status !== 'fulfilled' || !r.value) continue;
      const t = r.value;
      const lp = Number(t.lastPrice);
      const apiSym = String(t.symbol || '').toUpperCase();
      if (!apiSym || !Number.isFinite(lp)) continue;
      bySymbol.set(apiSym, {
        lp,
        ...(Number.isFinite(Number(t.bidPrice)) ? { bid: Number(t.bidPrice) } : {}),
        ...(Number.isFinite(Number(t.askPrice)) ? { ask: Number(t.askPrice) } : {}),
      });
    }
    if (bySymbol.size > 0) return bySymbol;
  }

  const task = (async () => {
    const tickers = await binanceFetchJson(market, '/ticker/24hr', 10_000);
    const bySymbol = new Map();
    if (Array.isArray(tickers)) {
      for (const t of tickers) {
        const key = String(t?.symbol || '').toUpperCase();
        const lp = Number(t?.lastPrice);
        if (!key || !Number.isFinite(lp)) continue;
        bySymbol.set(key, {
          lp,
          ...(Number.isFinite(Number(t.bidPrice)) ? { bid: Number(t.bidPrice) } : {}),
          ...(Number.isFinite(Number(t.askPrice)) ? { ask: Number(t.askPrice) } : {}),
          ...(Number.isFinite(Number(t.bidQty)) ? { bid_size: Number(t.bidQty) } : {}),
          ...(Number.isFinite(Number(t.askQty)) ? { ask_size: Number(t.askQty) } : {}),
        });
      }
    }
    quotesSnapshotCache.set(market, { at: Date.now(), bySymbol });
    return bySymbol;
  })().finally(() => {
    quotesInflight.delete(market);
  });

  quotesInflight.set(market, task);
  return task;
}

export async function getBinanceQuotes(symbols) {
  const list = Array.isArray(symbols) ? symbols : [];
  const parsedList = list
    .map((raw) => ({ raw: String(raw || '').trim(), parsed: parseBinanceSymbol(raw) }))
    .filter((x) => x.raw);
  if (parsedList.length === 0) return {};

  const symsByMarket = new Map();
  for (const x of parsedList) {
    if (!symsByMarket.has(x.parsed.market)) symsByMarket.set(x.parsed.market, new Set());
    symsByMarket.get(x.parsed.market).add(x.parsed.apiSymbol);
  }

  const snapshots = new Map();
  await Promise.all(
    [...symsByMarket.entries()].map(async ([m, symSet]) => {
      const apiSyms = [...symSet];
      const [snapRes] = await Promise.allSettled([
        loadMarketSnapshot(m, apiSyms),
        ensureUtcDailyBaselines(m, apiSyms),
      ]);
      if (snapRes.status === 'fulfilled') {
        snapshots.set(m, snapRes.value);
      } else {
        const fallback = marketTickerStreams.get(m)?.bySymbol || quotesSnapshotCache.get(m)?.bySymbol || new Map();
        snapshots.set(m, fallback);
      }
    })
  );

  const now = Date.now();
  const quotes = {};
  for (const { raw, parsed } of parsedList) {
    const snap = snapshots.get(parsed.market)?.get(parsed.apiSymbol);
    if (snap) {
      const baseline = utcDailyCache.get(`${parsed.market}|${parsed.apiSymbol}`);
      const utcFields = computeUtcQuoteFields(snap.lp, baseline, now);
      quotes[raw] = {
        ...snap,
        ...utcFields,
        market: parsed.market,
      };
    }
  }
  return quotes;
}

export async function getBinanceDepth(rawSymbol, limit = 10) {
  const parsed = parseBinanceSymbol(rawSymbol);
  const validLimit = parsed.market === 'spot' ? Math.min(Math.max(5, limit), 100) : [5, 10, 20].includes(limit) ? limit : 10;
  const data = await binanceFetchJson(
    parsed.market,
    `/depth?symbol=${encodeURIComponent(parsed.apiSymbol)}&limit=${validLimit}`,
    8_000
  );
  const toLevels = (arr) =>
    (Array.isArray(arr) ? arr : [])
      .map(([p, q]) => [Number(p), Number(q)])
      .filter(([p, q]) => Number.isFinite(p) && Number.isFinite(q));

  return {
    symbol: parsed.canonical,
    market: parsed.market,
    bids: toLevels(data?.bids),
    asks: toLevels(data?.asks),
    lastUpdateId: data?.lastUpdateId,
  };
}

function openManagedStream(urlOrUrls, { onMessage, onError }) {
  const urls = Array.isArray(urlOrUrls) ? urlOrUrls : [urlOrUrls];
  let stopped = false;
  let ws = null;
  let reconnectTimer = null;
  let attempt = 0;
  let urlIdx = 0;

  const connect = () => {
    if (stopped) return;
    const url = urls[urlIdx % urls.length];
    const currentWs = new WebSocket(url, { handshakeTimeout: 8_000 });
    ws = currentWs;

    currentWs.on('open', () => {
      attempt = 0;
    });

    currentWs.on('message', (raw) => {
      if (stopped || ws !== currentWs) return;
      try {
        const msg = JSON.parse(String(raw));
        onMessage(msg);
      } catch {
        // ignore malformed WS frames
      }
    });

    const scheduleReconnect = () => {
      if (stopped || reconnectTimer) return;
      urlIdx = (urlIdx + 1) % urls.length;
      const delay = Math.min(10_000, 1_500 * 2 ** Math.min(attempt, 3));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    currentWs.on('error', (err) => {
      if (!stopped && onError) {
        onError(err);
      }
    });

    currentWs.on('close', () => {
      if (ws === currentWs) ws = null;
      scheduleReconnect();
    });
  };

  connect();

  return {
    async stop() {
      stopped = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    },
  };
}

export async function watchBinanceCandle(rawSymbol, timeframe, { onBar, onError }) {
  const parsed = parseBinanceSymbol(rawSymbol);
  const tf = resolveTf(timeframe);
  const stream = `${parsed.apiSymbol.toLowerCase()}@kline_${tf.interval}`;

  const urls =
    parsed.market === 'um'
      ? [`${UM_WS_MARKET_BASE}/stream?streams=${stream}`]
      : parsed.market === 'cm'
        ? [`${CM_WS_BASE}/stream?streams=${stream}`]
        : SPOT_WS_BASES.map((b) => `${b}/stream?streams=${stream}`);

  // Sub-bar map keeps live 45m / 3h / multi-month aggregation exact within the active bucket
  const isResampled = Boolean(tf.bucketMs || tf.monthlyFactor);
  let activeBucketStart = null;
  const activeSubBars = new Map();
  let stopped = false;
  let warmupDone = !isResampled;
  const pendingSubBars = [];

  const computeBucketStart = (ts) =>
    tf.monthlyFactor
      ? monthlyBucketStart(ts, tf.monthlyFactor)
      : Math.floor(ts / tf.bucketMs) * tf.bucketMs;

  const mergeAndEmit = (subBar) => {
    const bucketStart = computeBucketStart(subBar.time);
    if (activeBucketStart !== bucketStart) {
      activeBucketStart = bucketStart;
      activeSubBars.clear();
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
      volume += b.volume;
    }

    onBar({
      time: bucketStart,
      open: ordered[0].open,
      high,
      low,
      close: ordered[ordered.length - 1].close,
      volume,
    });
  };

  if (isResampled) {
    const now = Date.now();
    const initBucketStart = computeBucketStart(now);
    const estBars = Math.min(1000, Math.max(2, Math.ceil((now - initBucketStart) / tf.stepMs) + 2));
    const qs = new URLSearchParams({
      symbol: parsed.apiSymbol,
      interval: tf.interval,
      startTime: String(initBucketStart),
      endTime: String(now),
      limit: String(estBars),
    });
    binanceFetchJson(parsed.market, `/klines?${qs.toString()}`, 10_000)
      .then((rows) => {
        if (stopped || !Array.isArray(rows)) return;
        for (const r of rows) {
          const b = mapKlineRow(r);
          if (!Number.isFinite(b.close)) continue;
          const bStart = computeBucketStart(b.time);
          if (bStart === initBucketStart) {
            activeBucketStart = initBucketStart;
            activeSubBars.set(b.time, b);
          }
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

  const streamHandle = openManagedStream(urls, {
    onError,
    onMessage: (frame) => {
      if (stopped) return;
      const payload = frame?.data || frame;
      const k = payload?.k;
      if (!k) return;
      const subBar = {
        time: Number(k.t),
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v ?? 0),
      };
      if (!Number.isFinite(subBar.close)) return;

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
    },
  });

  return {
    stop: async () => {
      stopped = true;
      pendingSubBars.length = 0;
      await streamHandle.stop();
    },
  };
}

export async function watchBinanceQuotes(symbols, { onData, onError }) {
  const list = (Array.isArray(symbols) ? symbols : [])
    .map((raw) => ({ raw: String(raw || '').trim(), parsed: parseBinanceSymbol(raw) }))
    .filter((x) => x.raw);

  if (list.length === 0) {
    return { async stop() {} };
  }

  let stopped = false;
  const singleMode = list.length === 1;
  const stateByApi = new Map();
  const flushTimers = new Map();
  const handles = [];

  const getOrInitState = (market, apiSymbol, callers) => {
    const key = `${market}|${apiSymbol}`;
    let entry = stateByApi.get(key);
    if (!entry) {
      entry = { quote: { market }, callers: new Set(callers) };
      stateByApi.set(key, entry);
    } else {
      for (const c of callers) entry.callers.add(c);
    }
    return entry;
  };

  const emitPatch = (market, apiSymbol, patch, immediate = false) => {
    if (stopped) return;
    const key = `${market}|${apiSymbol}`;
    const entry = stateByApi.get(key);
    if (!entry) return;
    Object.assign(entry.quote, patch);

    const flush = () => {
      flushTimers.delete(key);
      if (stopped) return;
      const snapshot = { ...entry.quote };
      for (const rawSym of entry.callers) {
        onData(rawSym, snapshot);
      }
    };

    if (immediate) {
      if (flushTimers.has(key)) {
        clearTimeout(flushTimers.get(key));
        flushTimers.delete(key);
      }
      flush();
    } else if (!flushTimers.has(key)) {
      flushTimers.set(key, setTimeout(flush, 90));
    }
  };

  // Group callers by market and apiSymbol
  const byMarket = { spot: new Map(), um: new Map(), cm: new Map() };
  for (const { raw, parsed } of list) {
    const mMap = byMarket[parsed.market];
    if (!mMap.has(parsed.apiSymbol)) mMap.set(parsed.apiSymbol, new Set());
    mMap.get(parsed.apiSymbol).add(raw);
    getOrInitState(parsed.market, parsed.apiSymbol, [raw]);
  }

  // Seed initial REST snapshot & DOM levels cleanly before WS frames arrive
  void (async () => {
    try {
      const initialQuotes = await getBinanceQuotes(list.map((x) => x.raw));
      if (stopped) return;
      for (const { raw, parsed } of list) {
        const q = initialQuotes[raw];
        if (q) emitPatch(parsed.market, parsed.apiSymbol, q, true);
      }
      if (singleMode) {
        const depth = await getBinanceDepth(list[0].raw, 10);
        if (!stopped) {
          emitPatch(list[0].parsed.market, list[0].parsed.apiSymbol, {
            bids: depth.bids,
            asks: depth.asks,
          }, true);
        }
      }
    } catch {
      // WS stream continues regardless of initial seed error
    }
  })();

  const handlePayload = (market, frame) => {
    const d = frame?.data || frame;
    const streamName = String(frame?.stream || '');
    const apiSymbol = String(
      d?.s || streamName.split('@')[0] || ''
    ).toUpperCase();
    if (!apiSymbol) return;

    if (d?.e === 'kline' && d?.k?.i === '1d') {
      const k = d.k;
      const barStart = Number(k.t);
      const open = Number(k.o);
      const high = Number(k.h);
      const low = Number(k.l);
      const close = Number(k.c);
      const volume = Number(k.v ?? 0);
      const quoteVolume = Number(k.q ?? 0);
      const isClosed = Boolean(k.x);
      if (!Number.isFinite(barStart) || !Number.isFinite(close)) return;

      const now = Date.now();
      const cacheKey = `${market}|${apiSymbol}`;
      let entry = utcDailyCache.get(cacheKey);
      const todayStart = utcDayStartMs(now + 5_000);

      if (isClosed && barStart < todayStart) {
        // Daily candle just closed at UTC 00:00 — roll directly into the new UTC day without a REST call
        const nextDayStart = barStart + UTC_DAY_MS;
        entry = {
          dayStartMs: nextDayStart,
          prevClose: close,
          open: null,
          high: null,
          low: null,
          volume: 0,
          quoteVolume: 0,
          hasTodayBar: false,
          fetchedAt: now,
          wsUpdatedAt: now,
        };
        setUtcDailyCache(cacheKey, entry);
      } else {
        if (entry && entry.dayStartMs === barStart) {
          entry.open = Number.isFinite(open) ? open : entry.open;
          entry.high = Number.isFinite(high) ? high : entry.high;
          entry.low = Number.isFinite(low) ? low : entry.low;
          entry.volume = Number.isFinite(volume) ? volume : entry.volume;
          entry.quoteVolume = Number.isFinite(quoteVolume) ? quoteVolume : entry.quoteVolume;
          entry.hasTodayBar = true;
          entry.wsUpdatedAt = now;
        } else {
          // Day rolled over or missed prior bar close: keep today's stats and fetch prevClose via REST if missing
          entry = {
            dayStartMs: barStart,
            prevClose: 0,
            open: Number.isFinite(open) ? open : null,
            high: Number.isFinite(high) ? high : null,
            low: Number.isFinite(low) ? low : null,
            volume: Number.isFinite(volume) ? volume : 0,
            quoteVolume: Number.isFinite(quoteVolume) ? quoteVolume : 0,
            hasTodayBar: true,
            fetchedAt: 0,
            wsUpdatedAt: now,
          };
          setUtcDailyCache(cacheKey, entry);
          void ensureUtcDailyBaselines(market, [apiSymbol]).then(() => {
            if (stopped) return;
            const refreshed = utcDailyCache.get(cacheKey);
            const curState = stateByApi.get(cacheKey);
            const curLp = Number.isFinite(curState?.quote?.lp) ? curState.quote.lp : close;
            if (isBaselineValidForDay(refreshed, utcDayStartMs())) {
              emitPatch(market, apiSymbol, computeUtcQuoteFields(curLp, refreshed), true);
            }
          });
        }
      }

      emitPatch(market, apiSymbol, {
        lp: close,
        ...computeUtcQuoteFields(close, entry, now),
      });
    } else if (d?.e === 'aggTrade') {
      const lp = Number(d.p);
      if (!Number.isFinite(lp)) return;
      const entry = utcDailyCache.get(`${market}|${apiSymbol}`);
      emitPatch(
        market,
        apiSymbol,
        {
          lp,
          ...computeUtcQuoteFields(lp, entry),
        },
        false
      );
    } else if (d?.e === 'bookTicker' || (d?.b != null && d?.a != null && d?.s)) {
      emitPatch(market, apiSymbol, {
        bid: Number(d.b),
        bid_size: Number(d.B),
        ask: Number(d.a),
        ask_size: Number(d.A),
      });
    } else if (d?.e === 'depthUpdate' || (Array.isArray(d?.bids) && Array.isArray(d?.asks))) {
      const rawBids = d.b || d.bids || [];
      const rawAsks = d.a || d.asks || [];
      const bids = rawBids.slice(0, 10).map(([p, q]) => [Number(p), Number(q)]);
      const asks = rawAsks.slice(0, 10).map(([p, q]) => [Number(p), Number(q)]);
      emitPatch(market, apiSymbol, {
        bids,
        asks,
        ...(bids[0] ? { bid: bids[0][0], bid_size: bids[0][1] } : {}),
        ...(asks[0] ? { ask: asks[0][0], ask_size: asks[0][1] } : {}),
      });
    }
  };

  if (byMarket.um.size > 0) {
    const lowerSyms = [...byMarket.um.keys()].map((s) => s.toLowerCase());
    const marketStreams = lowerSyms.flatMap((s) =>
      singleMode ? [`${s}@kline_1d`, `${s}@aggTrade`] : [`${s}@kline_1d`]
    );
    const publicStreams = lowerSyms.flatMap((s) =>
      singleMode ? [`${s}@bookTicker`, `${s}@depth10@500ms`] : [`${s}@bookTicker`]
    );
    handles.push(
      openManagedStream(`${UM_WS_MARKET_BASE}/stream?streams=${marketStreams.join('/')}`, {
        onError,
        onMessage: (frame) => handlePayload('um', frame),
      }),
      openManagedStream(`${UM_WS_PUBLIC_BASE}/stream?streams=${publicStreams.join('/')}`, {
        onError,
        onMessage: (frame) => handlePayload('um', frame),
      })
    );
  }

  if (byMarket.spot.size > 0) {
    const lowerSyms = [...byMarket.spot.keys()].map((s) => s.toLowerCase());
    const streams = lowerSyms.flatMap((s) =>
      singleMode
        ? [`${s}@kline_1d`, `${s}@bookTicker`, `${s}@aggTrade`, `${s}@depth10@1000ms`]
        : [`${s}@kline_1d`, `${s}@bookTicker`]
    );
    handles.push(
      openManagedStream(
        SPOT_WS_BASES.map((b) => `${b}/stream?streams=${streams.join('/')}`),
        {
          onError,
          onMessage: (frame) => handlePayload('spot', frame),
        }
      )
    );
  }

  if (byMarket.cm.size > 0) {
    const lowerSyms = [...byMarket.cm.keys()].map((s) => s.toLowerCase());
    const streams = lowerSyms.flatMap((s) =>
      singleMode
        ? [`${s}@kline_1d`, `${s}@bookTicker`, `${s}@aggTrade`, `${s}@depth10@500ms`]
        : [`${s}@kline_1d`, `${s}@bookTicker`]
    );
    handles.push(
      openManagedStream(`${CM_WS_BASE}/stream?streams=${streams.join('/')}`, {
        onError,
        onMessage: (frame) => handlePayload('cm', frame),
      })
    );
  }

  return {
    async stop() {
      stopped = true;
      for (const timer of flushTimers.values()) clearTimeout(timer);
      flushTimers.clear();
      await Promise.allSettled(handles.map((h) => h.stop()));
    },
  };
}

const BINANCE_DEFAULT_CATALOG = {
  binance: [
    { ticker: 'BTCUSDT.P', description: 'BTC/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'ETHUSDT.P', description: 'ETH/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'SOLUSDT.P', description: 'SOL/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'BNBUSDT.P', description: 'BNB/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'XRPUSDT.P', description: 'XRP/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'DOGEUSDT.P', description: 'DOGE/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'SUIUSDT.P', description: 'SUI/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'BTCUSD_PERP', description: 'BTC/USD (Binance 币本位永续)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'ETHUSD_PERP', description: 'ETH/USD (Binance 币本位永续)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'TSLAUSDT.P', description: 'TSLA/USDT (Binance 永续合约 · 美股/股票合约)', type: 'stock', prefix: 'BINANCE' },
    { ticker: 'NVDAUSDT.P', description: 'NVDA/USDT (Binance 永续合约 · 美股/股票合约)', type: 'stock', prefix: 'BINANCE' },
    { ticker: 'XAUUSDT.P', description: 'XAU/USDT (Binance 永续合约 · 贵金属)', type: 'commodity', prefix: 'BINANCE' },
    { ticker: 'BTCUSDT', description: 'BTC/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'ETHUSDT', description: 'ETH/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'SOLUSDT', description: 'SOL/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'BNBUSDT', description: 'BNB/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
  ],
  binance_futures: [
    { ticker: 'BTCUSDT.P', description: 'BTC/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'ETHUSDT.P', description: 'ETH/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'SOLUSDT.P', description: 'SOL/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'BNBUSDT.P', description: 'BNB/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'BTCUSD_PERP', description: 'BTC/USD (Binance 币本位永续)', type: 'futures', prefix: 'BINANCE' },
    { ticker: 'ETHUSD_PERP', description: 'ETH/USD (Binance 币本位永续)', type: 'futures', prefix: 'BINANCE' },
  ],
  binance_spot: [
    { ticker: 'BTCUSDT', description: 'BTC/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'ETHUSDT', description: 'ETH/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'SOLUSDT', description: 'SOL/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'BNBUSDT', description: 'BNB/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'XRPUSDT', description: 'XRP/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
    { ticker: 'DOGEUSDT', description: 'DOGE/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
  ],
};

export function createProvider() {
  return {
    id: 'binance',
    name: 'Binance',
    priority: 10,
    isDefaultFallback: true,
    is247: true,
    defaultSymbol: 'BINANCE:BTCUSDT.P',
    exchanges: ['binance', 'binance_spot', 'binance_futures'],
    sourceTabs: [
      {
        id: 'futures',
        label: 'Binance 合约',
        shortLabel: 'BN',
        badgeColor: '#F0B90B',
        tone: 'futures',
        marketParam: 'futures',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'stock', label: '美股/股票合约' },
          { id: 'tradfi', label: 'ETF/传统金融' },
          { id: 'metal', label: '贵金属' },
          { id: 'commodity', label: '原油/大宗' },
        ],
      },
      {
        id: 'spot',
        label: 'Binance 现货',
        shortLabel: 'BN',
        badgeColor: '#D99B00',
        tone: 'spot',
        marketParam: 'spot',
        categories: [
          { id: 'all', label: '全部分类' },
          { id: 'crypto', label: '加密货币' },
          { id: 'stock', label: '股票代币' },
          { id: 'tradfi', label: 'ETF/法币' },
          { id: 'metal', label: '贵金属/RWA' },
        ],
      },
    ],
    defaultCatalog: BINANCE_DEFAULT_CATALOG,
    isConfigured: () => true,
    getStatus: () => ({
      enabled: true,
      configured: true,
      rateLimit: getBinanceRateLimitStatus(),
    }),
    matchesSymbol: (sym) => isBinanceSymbol(sym),
    matchesMarketFilter: (m) => ['binance', 'futures', 'spot', 'um', 'cm'].includes(m),
    getCatalog: (market, category) => getBinanceCatalog(market === 'binance' ? 'all' : market, category),
    getCategoryCounts: (market) => getBinanceCategoryCounts(market === 'binance' ? 'all' : market),
    getFeaturedSymbols: async () => {
      const settled = await Promise.allSettled([
        searchBinanceSymbols('', 'um', 'crypto', 16),
        searchBinanceSymbols('', 'um', 'stock', 12),
        searchBinanceSymbols('', 'um', 'metal', 6),
        searchBinanceSymbols('', 'spot', 'crypto', 8),
        searchBinanceSymbols('', 'spot', 'stock', 8),
      ]);
      return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    },
    searchSymbols: (q, market, category, limit) =>
      searchBinanceSymbols(q, market === 'binance' ? 'all' : market, category, limit),
    getSymbolInfo: (symbol) => getBinanceSymbolInfo(symbol),
    getCandles: async (opts) => {
      const binRes = await getBinanceCandles(opts);
      return {
        bars: binRes.bars,
        source: 'binance',
        market: binRes.market,
        symbol: binRes.symbol,
      };
    },
    getQuotes: (symbols) => getBinanceQuotes(symbols),
    getDepth: (symbol, limit) => getBinanceDepth(symbol, limit),
    watchCandle: (symbol, timeframe, handlers) => watchBinanceCandle(symbol, timeframe, handlers),
    watchQuotes: (symbols, handlers) => watchBinanceQuotes(symbols, handlers),
  };
}
