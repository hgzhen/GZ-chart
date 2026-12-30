import {
  getCandles,
  getQuotes,
  getSymbolInfo,
  searchMarkets,
  TradingViewClient,
  watchCandles,
  watchQuotes,
} from '@mathieuc/tradingview';

const EXPLICIT_BINANCE_PREFIXES = new Set([
  'BINANCE',
  'BINANCE_SPOT',
  'BINANCE_FUTURES',
]);

const EXPLICIT_CTRADER_PREFIXES = new Set(['ICMARKETS', 'CTRADER']);

/**
 * Curated global indices, macro rates, index futures/ETFs, and crypto-cap indices
 * available via TradingView anonymous/authenticated feeds.
 */
const TV_CURATED_SYMBOLS = [
  // US & Global Equity Indices
  { symbol: 'SP:SPX', ticker: 'SPX', exchange: 'SP', category: 'index', type: 'index', description: 'S&P 500 Index (标普500指数)' },
  { symbol: 'NASDAQ:NDX', ticker: 'NDX', exchange: 'NASDAQ', category: 'index', type: 'index', description: 'Nasdaq 100 Index (纳斯达克100指数)' },
  { symbol: 'NASDAQ:IXIC', ticker: 'IXIC', exchange: 'NASDAQ', category: 'index', type: 'index', description: 'Nasdaq Composite Index (纳斯达克综合指数)' },
  { symbol: 'DJ:DJI', ticker: 'DJI', exchange: 'DJ', category: 'index', type: 'index', description: 'Dow Jones Industrial Average (道琼斯工业指数)' },
  { symbol: 'TVC:RUT', ticker: 'RUT', exchange: 'TVC', category: 'index', type: 'index', description: 'Russell 2000 Index (罗素2000小盘股指数)' },
  { symbol: 'TVC:VIX', ticker: 'VIX', exchange: 'TVC', category: 'index', type: 'index', description: 'CBOE Volatility Index (恐慌指数 VIX)' },
  // Dollar & Sovereign Yields
  { symbol: 'TVC:DXY', ticker: 'DXY', exchange: 'TVC', category: 'index', type: 'index', description: 'US Dollar Index (美元指数)' },
  { symbol: 'TVC:US10Y', ticker: 'US10Y', exchange: 'TVC', category: 'tradfi', type: 'bond', description: 'US 10-Year Treasury Yield (10年期美债收益率)' },
  { symbol: 'TVC:US02Y', ticker: 'US02Y', exchange: 'TVC', category: 'tradfi', type: 'bond', description: 'US 2-Year Treasury Yield (2年期美债收益率)' },
  { symbol: 'TVC:US30Y', ticker: 'US30Y', exchange: 'TVC', category: 'tradfi', type: 'bond', description: 'US 30-Year Treasury Yield (30年期美债收益率)' },
  // Asia-Pacific & Europe Indices
  { symbol: 'HSI:HSI', ticker: 'HSI', exchange: 'HSI', category: 'index', type: 'index', description: 'Hang Seng Index (香港恒生指数)' },
  { symbol: 'HSI:HSTECH', ticker: 'HSTECH', exchange: 'HSI', category: 'index', type: 'index', description: 'Hang Seng TECH Index (恒生科技指数)' },
  { symbol: 'SSE:000001', ticker: '000001', exchange: 'SSE', category: 'index', type: 'index', description: 'SSE Composite Index (上证综合指数)' },
  { symbol: 'SZSE:399001', ticker: '399001', exchange: 'SZSE', category: 'index', type: 'index', description: 'SZSE Component Index (深证成指)' },
  { symbol: 'SSE:000300', ticker: '000300', exchange: 'SSE', category: 'index', type: 'index', description: 'CSI 300 Index (沪深300指数)' },
  { symbol: 'TVC:NI225', ticker: 'NI225', exchange: 'TVC', category: 'index', type: 'index', description: 'Nikkei 225 Index (日经225指数)' },
  { symbol: 'TVC:KOSPI', ticker: 'KOSPI', exchange: 'TVC', category: 'index', type: 'index', description: 'Korea KOSPI Index (韩国综合股价指数)' },
  { symbol: 'XETR:DAX', ticker: 'DAX', exchange: 'XETR', category: 'index', type: 'index', description: 'Germany DAX 40 Index (德国DAX指数)' },
  { symbol: 'FTSE:UKX', ticker: 'UKX', exchange: 'FTSE', category: 'index', type: 'index', description: 'FTSE 100 Index (英国富时100指数)' },
  { symbol: 'EURONEXT:PX1', ticker: 'PX1', exchange: 'EURONEXT', category: 'index', type: 'index', description: 'CAC 40 Index (法国CAC40指数)' },
  // Index Futures & Core ETFs
  { symbol: 'CME_MINI:ES1!', ticker: 'ES1!', exchange: 'CME_MINI', category: 'index', type: 'futures', description: 'E-Mini S&P 500 Futures (标普500股指期货)' },
  { symbol: 'CME_MINI:NQ1!', ticker: 'NQ1!', exchange: 'CME_MINI', category: 'index', type: 'futures', description: 'E-Mini Nasdaq-100 Futures (纳指100股指期货)' },
  { symbol: 'CBOT_MINI:YM1!', ticker: 'YM1!', exchange: 'CBOT_MINI', category: 'index', type: 'futures', description: 'E-Mini Dow Jones Futures (道指期货)' },
  { symbol: 'AMEX:SPY', ticker: 'SPY', exchange: 'AMEX', category: 'tradfi', type: 'fund', description: 'SPDR S&P 500 ETF Trust (标普500 ETF)' },
  { symbol: 'NASDAQ:QQQ', ticker: 'QQQ', exchange: 'NASDAQ', category: 'tradfi', type: 'fund', description: 'Invesco QQQ Trust (纳指100 ETF)' },
  // Crypto Total Market Cap & Macro Commodities
  { symbol: 'CRYPTOCAP:TOTAL', ticker: 'TOTAL', exchange: 'CRYPTOCAP', category: 'crypto', type: 'crypto', description: 'Crypto Total Market Cap (加密货币总市值)' },
  { symbol: 'CRYPTOCAP:TOTAL2', ticker: 'TOTAL2', exchange: 'CRYPTOCAP', category: 'crypto', type: 'crypto', description: 'Crypto Market Cap Excl. BTC (山寨总市值)' },
  { symbol: 'CRYPTOCAP:BTC.D', ticker: 'BTC.D', exchange: 'CRYPTOCAP', category: 'crypto', type: 'crypto', description: 'Bitcoin Dominance % (比特币市占率)' },
  { symbol: 'TVC:GOLD', ticker: 'GOLD', exchange: 'TVC', category: 'metal', type: 'cfd', description: 'Gold Spot USD (现货黄金 · TVC)' },
  { symbol: 'TVC:SILVER', ticker: 'SILVER', exchange: 'TVC', category: 'metal', type: 'cfd', description: 'Silver Spot USD (现货白银 · TVC)' },
  { symbol: 'TVC:USOIL', ticker: 'USOIL', exchange: 'TVC', category: 'commodity', type: 'cfd', description: 'WTI Crude Oil (WTI美原油 · TVC)' },
];

const CATEGORY_LABELS = {
  crypto: '加密货币',
  stock: '股票',
  tradfi: 'ETF/传统金融',
  index: '股指',
  forex: '外汇',
  metal: '贵金属',
  commodity: '原油/大宗',
};

const searchCache = new Map(); // key -> { at, value }
const infoCache = new Map(); // sym -> { at, value }
const candleCache = new Map(); // key -> { at, bars }
const quoteCache = new Map(); // sym -> { at, value }

let sharedClient = null;
let sharedClientPromise = null;

function getCredentials() {
  const session = String(process.env.TV_SESSION || '').trim();
  const signature = String(process.env.TV_SIGNATURE || '').trim();
  if (session && signature) {
    return { session, signature };
  }
  return undefined;
}

export function getTradingViewStatus() {
  const creds = getCredentials();
  return {
    enabled: true,
    mode: creds ? 'authenticated' : 'anonymous',
    diskCache: false,
  };
}

export function stripTvPrefix(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  return s.startsWith('TV:') ? s.slice(3) : s;
}

/**
 * Routes symbols to TradingView when they carry a `TV:` prefix OR an explicit
 * exchange prefix (`EXCHANGE:SYMBOL`) other than Binance and IC Markets/cTrader.
 */
export function isTradingViewSymbol(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || !s.includes(':')) return false;
  const colonIdx = s.indexOf(':');
  const prefix = s.slice(0, colonIdx);
  if (prefix === 'TV') return true;
  if (EXPLICIT_BINANCE_PREFIXES.has(prefix)) return false;
  if (EXPLICIT_CTRADER_PREFIXES.has(prefix)) return false;
  return true;
}

async function getSharedClient() {
  if (sharedClient && !sharedClient.isClosed) {
    return sharedClient;
  }
  if (sharedClientPromise) {
    return sharedClientPromise;
  }
  sharedClientPromise = (async () => {
    const creds = getCredentials();
    const client = new TradingViewClient({
      ...(creds ? { credentials: creds } : {}),
      connectTimeoutMs: 12_000,
      inactivityTimeoutMs: 55_000,
    });
    client.on('error', () => {
      if (sharedClient === client) {
        sharedClient = null;
      }
    });
    client.on('close', () => {
      if (sharedClient === client) {
        sharedClient = null;
      }
    });
    await client.ready;
    sharedClient = client;
    return client;
  })().finally(() => {
    sharedClientPromise = null;
  });
  return sharedClientPromise;
}

function setBoundedCache(map, key, val, maxEntries) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function cleanHtml(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function classifyTvItem(symbol, typeRaw, description = '') {
  const t = String(typeRaw || '').toLowerCase();
  const s = String(symbol || '').toUpperCase();
  const desc = String(description || '').toLowerCase();
  const exchange = s.includes(':') ? s.split(':', 2)[0] : '';

  if (exchange === 'CRYPTOCAP' || t === 'crypto') {
    return 'crypto';
  }
  if (t === 'index' || t === 'economic') {
    return 'index';
  }
  if (t === 'bond' || t === 'fund' || t === 'etf') {
    return 'tradfi';
  }
  if (t === 'forex') {
    return 'forex';
  }
  if (t === 'commodity') {
    if (/gold|silver|platinum|palladium|xau|xag|xpt|xpd/i.test(s) || /gold|silver/i.test(desc)) {
      return 'metal';
    }
    return 'commodity';
  }
  if (t === 'futures') {
    if (/^(ES|NQ|YM|RTY|FDAX|NIY|HSI|MHI|NK|VX)/i.test(s.split(':').pop() || '')) {
      return 'index';
    }
    if (/^(GC|SI|HG|PA|PL)/i.test(s.split(':').pop() || '')) {
      return 'metal';
    }
    return 'commodity';
  }
  if (t === 'cfd') {
    if (/^(XAU|XAG|GOLD|SILVER)/i.test(s.split(':').pop() || '')) return 'metal';
    if (/^(USOIL|UKOIL|WTI|BRENT|NGAS)/i.test(s.split(':').pop() || '')) return 'commodity';
    if (/^(SPX|NAS|NDX|US30|US500|US100|GER|UK100|JPN|HK50|CN50)/i.test(s.split(':').pop() || '')) {
      return 'index';
    }
    return 'tradfi';
  }
  if (t === 'stock' || t === 'dr') {
    return 'stock';
  }
  return 'index';
}

function toSearchHit(raw) {
  const cleanId = cleanHtml(raw.id || raw.symbol || '').toUpperCase();
  const colonIdx = cleanId.indexOf(':');
  const exchange = cleanHtml(raw.exchange || (colonIdx !== -1 ? cleanId.slice(0, colonIdx) : 'TVC')).toUpperCase();
  const ticker = cleanHtml(raw.ticker || (colonIdx !== -1 ? cleanId.slice(colonIdx + 1) : cleanId)).toUpperCase();
  const fullSym = cleanId.includes(':') ? cleanId : `${exchange}:${ticker}`;
  const description = cleanHtml(raw.description || ticker);
  const category = raw.category || classifyTvItem(fullSym, raw.type, description);
  return {
    symbol: fullSym,
    ticker,
    exchange,
    prefix: exchange,
    market: 'tradingview',
    source: 'tradingview',
    category,
    categoryLabel: CATEGORY_LABELS[category] || '股指',
    type: raw.type || category,
    description: `${description}${raw.country ? ` (${raw.country})` : ''}`,
  };
}

export function getTradingViewCatalog(categoryFilter = 'all') {
  const cat = String(categoryFilter || 'all').trim().toLowerCase();
  return TV_CURATED_SYMBOLS.map(toSearchHit).filter((item) => cat === 'all' || item.category === cat);
}

export function getTradingViewCategoryCounts() {
  const counts = {
    all: TV_CURATED_SYMBOLS.length,
    crypto: 0,
    stock: 0,
    tradfi: 0,
    index: 0,
    forex: 0,
    metal: 0,
    commodity: 0,
  };
  for (const item of TV_CURATED_SYMBOLS) {
    if (item.category in counts) {
      counts[item.category] += 1;
    }
  }
  return counts;
}

const TV_SEARCH_TYPE_MAP = {
  index: 'index',
  stock: 'stock',
  forex: 'forex',
  crypto: 'crypto',
  commodity: 'commodity',
  tradfi: 'fund',
};

export async function searchTradingViewSymbols(q, categoryFilter = 'all', limit = 80) {
  const query = String(q || '').trim();
  const cat = String(categoryFilter || 'all').trim().toLowerCase();
  const maxItems = Math.min(Math.max(10, Number(limit) || 80), 200);

  if (!query) {
    return getTradingViewCatalog(cat).slice(0, maxItems);
  }

  const cacheKey = `${cat}|${query.toLowerCase()}|${maxItems}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60_000) {
    return cached.value;
  }

  // Local curated matches first (exact/prefix matches bubble cleanly to the top)
  const qLower = query.toLowerCase();
  const localMatches = TV_CURATED_SYMBOLS.map(toSearchHit).filter((item) => {
    if (cat !== 'all' && item.category !== cat) return false;
    const hay = `${item.ticker} ${item.symbol} ${item.description} ${item.exchange}`.toLowerCase();
    return hay.includes(qLower);
  });

  let remoteHits = [];
  try {
    const searchType = TV_SEARCH_TYPE_MAP[cat];
    const results = await searchMarkets(query, {
      ...(searchType ? { type: searchType } : {}),
    });
    if (Array.isArray(results)) {
      remoteHits = results.map((r) =>
        toSearchHit({
          id: r.id,
          exchange: r.exchange || r.fullExchange,
          ticker: r.symbol,
          description: r.description,
          type: r.type,
          country: r.country,
        })
      );
      if (cat !== 'all') {
        const strictlyFiltered = remoteHits.filter((it) => it.category === cat);
        if (strictlyFiltered.length > 0 || !searchType) {
          remoteHits = strictlyFiltered;
        }
      }
    }
  } catch {
    // Fallback cleanly to curated local index matches if HTTP search is throttled
  }

  const merged = [];
  const seen = new Set();
  for (const hit of [...localMatches, ...remoteHits]) {
    if (seen.has(hit.symbol)) continue;
    seen.add(hit.symbol);
    merged.push(hit);
    if (merged.length >= maxItems) break;
  }

  setBoundedCache(searchCache, cacheKey, { at: Date.now(), value: merged }, 200);
  return merged;
}

function mapTimeframeToTv(rawTf) {
  const tf = String(rawTf || '60').trim();
  const upper = tf.toUpperCase();
  if (upper === '1D' || upper === 'D') return { nativeTf: 'D', resampleFactor: 1, stepMs: 86_400_000, monthlyFactor: 0 };
  if (upper === '1W' || upper === 'W') return { nativeTf: 'W', resampleFactor: 1, stepMs: 7 * 86_400_000, monthlyFactor: 0 };
  if (upper === '1M' || upper === 'M') return { nativeTf: 'M', resampleFactor: 1, stepMs: 30 * 86_400_000, monthlyFactor: 1 };

  const multiMonthMatch = /^(\d+)M$/.exec(tf);
  if (multiMonthMatch) {
    const months = Number(multiMonthMatch[1]);
    if (months >= 1 && months <= 12) {
      return {
        nativeTf: 'M',
        resampleFactor: months,
        stepMs: months * 30 * 86_400_000,
        monthlyFactor: months,
      };
    }
  }

  let mins = NaN;
  if (/^\d+$/.test(upper)) {
    mins = Number(upper);
    if (mins >= 86400 && mins % 43200 === 0 && mins / 43200 <= 12) {
      const months = mins / 43200;
      return {
        nativeTf: 'M',
        resampleFactor: months,
        stepMs: months * 30 * 86_400_000,
        monthlyFactor: months,
      };
    }
  } else if (/^\d+[mM]$/.test(tf)) {
    mins = Number(tf.slice(0, -1));
  } else if (/^\d+[hH]$/.test(tf)) {
    mins = Number(tf.slice(0, -1)) * 60;
  } else if (/^\d+[dD]$/.test(tf)) {
    const days = Number(tf.slice(0, -1));
    if (days === 1) return { nativeTf: 'D', resampleFactor: 1, stepMs: 86_400_000, monthlyFactor: 0 };
    return { nativeTf: 'D', resampleFactor: days, stepMs: days * 86_400_000, monthlyFactor: 0 };
  }

  const nativeMinutes = new Set([1, 3, 5, 15, 30, 45, 60, 120, 180, 240]);
  if (Number.isFinite(mins) && mins > 0) {
    if (nativeMinutes.has(mins)) {
      return { nativeTf: String(mins), resampleFactor: 1, stepMs: mins * 60_000, monthlyFactor: 0 };
    }
    if (mins % 60 === 0) {
      const hours = mins / 60;
      if (hours % 4 === 0) {
        return { nativeTf: '240', resampleFactor: hours / 4, stepMs: mins * 60_000, monthlyFactor: 0 };
      }
      return { nativeTf: '60', resampleFactor: hours, stepMs: mins * 60_000, monthlyFactor: 0 };
    }
    if (mins % 5 === 0 && mins > 5 && mins < 60) {
      return { nativeTf: '5', resampleFactor: mins / 5, stepMs: mins * 60_000, monthlyFactor: 0 };
    }
    return { nativeTf: '1', resampleFactor: mins, stepMs: mins * 60_000, monthlyFactor: 0 };
  }

  return { nativeTf: '60', resampleFactor: 1, stepMs: 3_600_000, monthlyFactor: 0 };
}

function monthlyBucketStart(ms, months) {
  const d = new Date(ms);
  const idx = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months) * months;
  return Date.UTC(Math.floor(idx / 12), idx % 12, 1);
}

function resampleMonthlyBars(bars, months) {
  if (!Array.isArray(bars) || bars.length === 0 || !months || months <= 1) return bars;
  const buckets = new Map();
  for (const b of bars) {
    const key = monthlyBucketStart(b.time, months);
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, {
        time: key,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
      });
    } else {
      prev.high = Math.max(prev.high, b.high);
      prev.low = Math.min(prev.low, b.low);
      prev.close = b.close;
      prev.volume += b.volume || 0;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

function normalizeCandleTimeMs(rawTime) {
  const t = Number(rawTime);
  if (!Number.isFinite(t)) return 0;
  return t > 1e12 ? Math.round(t) : Math.round(t * 1000);
}

function normalizeCandle(raw) {
  const time = normalizeCandleTimeMs(raw?.time);
  const open = Number(raw?.open);
  const high = Number(raw?.high);
  const low = Number(raw?.low);
  const close = Number(raw?.close);
  const volume = Number.isFinite(Number(raw?.volume)) ? Number(raw.volume) : 0;
  if (!time || !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) {
    return null;
  }
  return { time, open, high, low, close, volume };
}

function resampleBars(bars, bucketMs, tf) {
  if (tf?.monthlyFactor && tf.monthlyFactor > 1) {
    return resampleMonthlyBars(bars, tf.monthlyFactor);
  }
  if (!Array.isArray(bars) || bars.length === 0 || bucketMs <= 0) return bars;
  const buckets = new Map();
  for (const b of bars) {
    const key = Math.floor(b.time / bucketMs) * bucketMs;
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, {
        time: key,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
      });
    } else {
      prev.high = Math.max(prev.high, b.high);
      prev.low = Math.min(prev.low, b.low);
      prev.close = b.close;
      prev.volume += b.volume || 0;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

export async function getTradingViewSymbolInfo(rawSymbol) {
  const tvSym = stripTvPrefix(rawSymbol);
  if (!tvSym) return null;

  const cached = infoCache.get(tvSym);
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    return cached.value;
  }

  let rawInfo;
  try {
    const client = await getSharedClient();
    rawInfo = await getSymbolInfo({ symbol: tvSym, client, timeoutMs: 10_000 });
  } catch {
    rawInfo = await getSymbolInfo({
      symbol: tvSym,
      ...(getCredentials() ? { credentials: getCredentials() } : {}),
      timeoutMs: 10_000,
    });
  }

  const colonIdx = tvSym.indexOf(':');
  const fallbackEx = colonIdx !== -1 ? tvSym.slice(0, colonIdx) : 'TVC';
  const fallbackTicker = colonIdx !== -1 ? tvSym.slice(colonIdx + 1) : tvSym;
  const pricescale = Number(rawInfo?.pricescale) || 100;
  const minmov = Number(rawInfo?.minmov) || 1;
  const prefix = String(rawInfo?.listed_exchange || rawInfo?.exchange || fallbackEx).toUpperCase();

  const normalized = {
    ticker: String(rawInfo?.name || fallbackTicker),
    tickerid: tvSym,
    prefix,
    description: String(rawInfo?.description || rawInfo?.short_description || fallbackTicker),
    type: String(rawInfo?.type || 'index'),
    pricescale,
    minmov,
    currency_code: String(rawInfo?.currency_code || rawInfo?.currency_id || 'USD'),
    base_currency: rawInfo?.base_currency,
    timezone: String(rawInfo?.timezone || 'Etc/UTC'),
    session: String(rawInfo?.session || '24x5'),
  };

  setBoundedCache(infoCache, tvSym, { at: Date.now(), value: normalized }, 300);
  return normalized;
}

export async function getTradingViewCandles({
  symbol,
  timeframe = '60',
  fromMs,
  toMs,
  count = 1500,
}) {
  const tvSym = stripTvPrefix(symbol);
  if (!tvSym) return { bars: [], symbol: tvSym };

  const mapped = mapTimeframeToTv(timeframe);
  const reqCount = Math.min(Math.max(10, Number(count) || 1500), 5000);
  const fetchCount = Math.min(reqCount * mapped.resampleFactor, 5000);

  const cacheKey = `${tvSym}|${mapped.nativeTf}|${reqCount}|${fromMs ?? ''}|${toMs ?? ''}|${mapped.resampleFactor}`;
  const cached = candleCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 20_000) {
    return { bars: cached.bars, symbol: tvSym };
  }

  const query = {
    symbol: tvSym,
    timeframe: mapped.nativeTf,
    ...(fromMs != null && Number.isFinite(Number(fromMs))
      ? { from: Math.floor(Number(fromMs) / 1000) }
      : { count: fetchCount }),
    ...(toMs != null && Number.isFinite(Number(toMs))
      ? { to: Math.floor(Number(toMs) / 1000) }
      : {}),
    maxCount: 5000,
    timeoutMs: 12_000,
  };

  let rawCandles = [];
  try {
    const client = await getSharedClient();
    rawCandles = await getCandles({ ...query, client });
  } catch (firstErr) {
    const msg = String(firstErr?.message || '');
    if (toMs != null && /access limit|no_data|timeout/i.test(msg)) {
      return { bars: [], symbol: tvSym };
    }
    try {
      rawCandles = await getCandles({
        ...query,
        ...(getCredentials() ? { credentials: getCredentials() } : {}),
      });
    } catch (secondErr) {
      const msg2 = String(secondErr?.message || '');
      if (toMs != null && /access limit|no_data|timeout/i.test(msg2)) {
        return { bars: [], symbol: tvSym };
      }
      throw secondErr;
    }
  }

  let bars = [];
  for (const c of Array.isArray(rawCandles) ? rawCandles : []) {
    const norm = normalizeCandle(c);
    if (norm) bars.push(norm);
  }
  bars.sort((a, b) => a.time - b.time);

  if (mapped.resampleFactor > 1) {
    bars = resampleBars(bars, mapped.stepMs, mapped);
  }
  if (fromMs != null && Number.isFinite(Number(fromMs))) {
    const minT = Number(fromMs);
    bars = bars.filter((b) => b.time >= minT);
  }
  if (toMs != null && Number.isFinite(Number(toMs))) {
    const maxT = Number(toMs);
    bars = bars.filter((b) => b.time <= maxT);
  }
  if (bars.length > reqCount) {
    bars = bars.slice(-reqCount);
  }

  setBoundedCache(candleCache, cacheKey, { at: Date.now(), bars }, 24);
  return { bars, symbol: tvSym };
}

function formatTvQuote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lp = Number.isFinite(Number(raw.lp)) ? Number(raw.lp) : null;
  const prevClose = Number.isFinite(Number(raw.prev_close_price))
    ? Number(raw.prev_close_price)
    : null;
  const ch = Number.isFinite(Number(raw.ch))
    ? Number(raw.ch)
    : lp !== null && prevClose !== null
      ? lp - prevClose
      : null;
  const chp = Number.isFinite(Number(raw.chp))
    ? Number(raw.chp)
    : lp !== null && prevClose !== null && prevClose !== 0
      ? ((lp - prevClose) / prevClose) * 100
      : null;

  return {
    lp,
    lastPrice: lp,
    ch,
    chp,
    bid: Number.isFinite(Number(raw.bid)) ? Number(raw.bid) : null,
    ask: Number.isFinite(Number(raw.ask)) ? Number(raw.ask) : null,
    open: Number.isFinite(Number(raw.open_price)) ? Number(raw.open_price) : null,
    high: Number.isFinite(Number(raw.high_price)) ? Number(raw.high_price) : null,
    low: Number.isFinite(Number(raw.low_price)) ? Number(raw.low_price) : null,
    prevClose,
    volume: Number.isFinite(Number(raw.volume)) ? Number(raw.volume) : 0,
    market: 'tradingview',
  };
}

export async function getTradingViewQuotes(symbols) {
  const inputList = Array.isArray(symbols) ? symbols : [];
  const entries = inputList
    .map((raw) => ({ raw: String(raw || '').trim(), tvSym: stripTvPrefix(raw) }))
    .filter((x) => x.raw && x.tvSym);
  if (entries.length === 0) return {};

  const now = Date.now();
  const quotes = {};
  const stale = [];
  for (const item of entries) {
    const cached = quoteCache.get(item.tvSym);
    if (cached && now - cached.at < 2_500) {
      quotes[item.raw] = cached.value;
    } else {
      stale.push(item);
    }
  }
  if (stale.length === 0) return quotes;

  const uniqueTvSyms = [...new Set(stale.map((x) => x.tvSym))];
  let fetched = {};
  try {
    const client = await getSharedClient();
    fetched = await getQuotes({ symbols: uniqueTvSyms, client, timeoutMs: 4_500 });
  } catch {
    try {
      fetched = await getQuotes({
        symbols: uniqueTvSyms,
        ...(getCredentials() ? { credentials: getCredentials() } : {}),
        timeoutMs: 4_500,
      });
    } catch {
      fetched = {};
    }
  }

  for (const item of stale) {
    const rawQ = fetched?.[item.tvSym] ?? fetched?.[item.raw];
    const formatted = formatTvQuote(rawQ);
    if (formatted) {
      setBoundedCache(quoteCache, item.tvSym, { at: now, value: formatted }, 300);
      quotes[item.raw] = formatted;
    }
  }

  return quotes;
}

export async function watchTradingViewCandle(symbol, timeframe, handlers = {}) {
  const tvSym = stripTvPrefix(symbol);
  if (!tvSym) {
    return { async stop() {} };
  }

  const mapped = mapTimeframeToTv(timeframe);
  const count = mapped.resampleFactor > 1 ? Math.min(Math.max(10, mapped.resampleFactor * 5), 120) : 5;
  const client = await getSharedClient().catch(() => null);
  let lastKey = '';

  const watcher = await watchCandles(
    {
      symbol: tvSym,
      timeframe: mapped.nativeTf,
      count,
      ...(client ? { client } : {}),
      ...(!client && getCredentials() ? { credentials: getCredentials() } : {}),
      timeoutMs: 12_000,
    },
    {
      onData: (candles) => {
        if (!Array.isArray(candles) || candles.length === 0) return;
        let normBars = [];
        for (const c of candles) {
          const n = normalizeCandle(c);
          if (n) normBars.push(n);
        }
        if (normBars.length === 0) return;
        normBars.sort((a, b) => a.time - b.time);
        if (mapped.resampleFactor > 1) {
          normBars = resampleBars(normBars, mapped.stepMs, mapped);
        }
        const latest = normBars[normBars.length - 1];
        if (!latest) return;
        const k = `${latest.time}|${latest.open}|${latest.high}|${latest.low}|${latest.close}|${latest.volume}`;
        if (k === lastKey) return;
        lastKey = k;
        handlers.onBar?.(latest);
      },
      onError: (err) => {
        handlers.onError?.(err);
      },
    }
  );

  return {
    async stop() {
      await watcher.stop().catch(() => {});
    },
  };
}

export async function watchTradingViewQuotes(symbols, handlers = {}) {
  const entries = (Array.isArray(symbols) ? symbols : [])
    .map((raw) => ({ raw: String(raw || '').trim(), tvSym: stripTvPrefix(raw) }))
    .filter((x) => x.raw && x.tvSym);
  if (entries.length === 0) {
    return { async stop() {} };
  }

  const rawByTv = new Map();
  for (const item of entries) {
    const arr = rawByTv.get(item.tvSym) || [];
    arr.push(item.raw);
    rawByTv.set(item.tvSym, arr);
  }

  const client = await getSharedClient().catch(() => null);
  const watcher = await watchQuotes(
    {
      symbols: [...rawByTv.keys()],
      ...(client ? { client } : {}),
      ...(!client && getCredentials() ? { credentials: getCredentials() } : {}),
      timeoutMs: 10_000,
    },
    {
      onData: (tvSym, rawQuote) => {
        const formatted = formatTvQuote(rawQuote);
        if (!formatted) return;
        setBoundedCache(quoteCache, tvSym, { at: Date.now(), value: formatted }, 300);
        const rawList = rawByTv.get(tvSym) || [tvSym];
        for (const rawSym of rawList) {
          handlers.onData?.(rawSym, formatted);
        }
      },
      onError: (err) => {
        handlers.onError?.(err);
      },
    }
  );

  return {
    async stop() {
      await watcher.stop().catch(() => {});
    },
  };
}
