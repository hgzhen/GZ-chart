import { sharedBarStore } from '@luxalgo/vela';
import type {
  BarRange,
  DataProvider,
  OHLCV,
  ProviderInfo,
  SymbolDescriptor,
  SymbolInfo,
} from '@luxalgo/vela/plugin';
import {
  normalizeCustomTimeframe,
  parseTimeframeToMs,
} from './customTimeframes';

type Unsubscribe = () => void;

export interface PublicCategoryTabMeta {
  id: string;
  label: string;
}

export interface PublicSourceTabMeta {
  id: string;
  label: string;
  shortLabel: string;
  badgeColor: string;
  tone: string;
  providerId: string;
  configured: boolean;
  marketParam?: string;
  categories: PublicCategoryTabMeta[];
}

export interface PublicProviderMeta {
  id: string;
  name: string;
  configured: boolean;
  isDefaultFallback?: boolean;
  is247?: boolean;
  supportsDepth?: boolean;
  defaultSymbol?: string | null;
  exchanges: string[];
  wrapperPrefix?: string | null;
  sourceTabs: PublicSourceTabMeta[];
  defaultCatalog: Record<string, SymbolDescriptor[]>;
}

export interface ProvidersMetaPayload {
  providers: PublicProviderMeta[];
  sourceTabs: PublicSourceTabMeta[];
  exchanges: string[];
  wrapperPrefixes: string[];
}

const PROVIDERS_META_STORAGE_KEY = 'gzchart-providers-meta-v1';

const FALLBACK_PROVIDERS_META: ProvidersMetaPayload = {
  providers: [
    {
      id: 'binance',
      name: 'Binance',
      configured: true,
      isDefaultFallback: true,
      is247: true,
      supportsDepth: true,
      defaultSymbol: 'BINANCE:BTCUSDT.P',
      exchanges: ['binance', 'binance_spot', 'binance_futures'],
      wrapperPrefix: null,
      sourceTabs: [
        {
          id: 'futures',
          label: 'Binance 合约',
          shortLabel: 'BN',
          badgeColor: '#F0B90B',
          tone: 'futures',
          providerId: 'binance',
          configured: true,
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
          providerId: 'binance',
          configured: true,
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
      defaultCatalog: {
        binance: [
          { ticker: 'BTCUSDT.P', description: 'BTC/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
          { ticker: 'ETHUSDT.P', description: 'ETH/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
          { ticker: 'SOLUSDT.P', description: 'SOL/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
          { ticker: 'BTCUSDT', description: 'BTC/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
        ],
        binance_futures: [
          { ticker: 'BTCUSDT.P', description: 'BTC/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
          { ticker: 'ETHUSDT.P', description: 'ETH/USDT (Binance 永续合约)', type: 'futures', prefix: 'BINANCE' },
        ],
        binance_spot: [
          { ticker: 'BTCUSDT', description: 'BTC/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
          { ticker: 'ETHUSDT', description: 'ETH/USDT (Binance 现货)', type: 'crypto', prefix: 'BINANCE' },
        ],
      },
    },
  ],
  sourceTabs: [],
  exchanges: ['binance', 'binance_spot', 'binance_futures'],
  wrapperPrefixes: [],
};
FALLBACK_PROVIDERS_META.sourceTabs = FALLBACK_PROVIDERS_META.providers.flatMap((p) => p.sourceTabs);

function loadCachedProvidersMeta(): ProvidersMetaPayload {
  if (typeof window === 'undefined') return FALLBACK_PROVIDERS_META;
  try {
    const raw = window.localStorage.getItem(PROVIDERS_META_STORAGE_KEY);
    if (!raw) return FALLBACK_PROVIDERS_META;
    const parsed = JSON.parse(raw) as Partial<ProvidersMetaPayload> | null;
    if (!parsed || !Array.isArray(parsed.providers) || parsed.providers.length === 0) {
      return FALLBACK_PROVIDERS_META;
    }
    return {
      providers: parsed.providers,
      sourceTabs: Array.isArray(parsed.sourceTabs)
        ? parsed.sourceTabs
        : parsed.providers.filter((p) => p.configured).flatMap((p) => p.sourceTabs || []),
      exchanges: Array.isArray(parsed.exchanges) ? parsed.exchanges : ['binance'],
      wrapperPrefixes: Array.isArray(parsed.wrapperPrefixes) ? parsed.wrapperPrefixes : [],
    };
  } catch {
    return FALLBACK_PROVIDERS_META;
  }
}

let loadedProvidersMeta: ProvidersMetaPayload = loadCachedProvidersMeta();
const providersMetaListeners = new Set<(meta: ProvidersMetaPayload) => void>();
let providersFetchInflight: Promise<ProvidersMetaPayload> | null = null;

export function getLoadedProvidersMeta(): ProvidersMetaPayload {
  return loadedProvidersMeta;
}

export function subscribeProvidersMeta(cb: (meta: ProvidersMetaPayload) => void): Unsubscribe {
  providersMetaListeners.add(cb);
  return () => {
    providersMetaListeners.delete(cb);
  };
}

export function getRegisteredExchanges(): Set<string> {
  const set = new Set<string>(['binance', 'binance_spot', 'binance_futures']);
  for (const ex of loadedProvidersMeta.exchanges) {
    if (ex) set.add(ex.toLowerCase());
  }
  return set;
}

export function extractExchangePrefix(symbol?: string | null): string | null {
  if (!symbol) return null;
  const s = symbol.trim();
  const idx = s.indexOf(':');
  if (idx <= 0) return null;
  return s.slice(0, idx).toLowerCase();
}

export function getProviderMetaForSymbol(symbol?: string | null): PublicProviderMeta | null {
  const fullSym = toFullSymbol(symbol || '');
  const prefix = extractExchangePrefix(fullSym);
  if (!prefix) {
    return loadedProvidersMeta.providers.find((p) => p.isDefaultFallback) ?? null;
  }
  return (
    loadedProvidersMeta.providers.find((p) =>
      (p.exchanges || []).some((e) => e.toLowerCase() === prefix)
    ) ?? null
  );
}

export function is247Symbol(symbol?: string | null): boolean {
  const fullSym = toFullSymbol(symbol || '');
  const meta = getProviderMetaForSymbol(fullSym);
  if (meta && typeof meta.is247 === 'boolean') return meta.is247;
  return fullSym.startsWith('BINANCE:') || fullSym.startsWith('OKX:') || fullSym.startsWith('BYBIT:');
}

export function supportsDepthForSymbol(symbol?: string | null): boolean {
  const fullSym = toFullSymbol(symbol || '');
  const meta = getProviderMetaForSymbol(fullSym);
  if (meta && typeof meta.supportsDepth === 'boolean') return meta.supportsDepth;
  return fullSym.startsWith('BINANCE:') || fullSym.startsWith('OKX:') || fullSym.startsWith('BYBIT:');
}

export async function fetchMarketProviders(): Promise<ProvidersMetaPayload> {
  if (providersFetchInflight) return providersFetchInflight;
  providersFetchInflight = (async () => {
    try {
      const res = await fetch('/api/market/providers');
      if (!res.ok) return loadedProvidersMeta;
      const json = (await res.json()) as Partial<ProvidersMetaPayload>;
      if (!json || !Array.isArray(json.providers) || json.providers.length === 0) {
        return loadedProvidersMeta;
      }
      const next: ProvidersMetaPayload = {
        providers: json.providers,
        sourceTabs: Array.isArray(json.sourceTabs)
          ? json.sourceTabs
          : json.providers.filter((p) => p.configured).flatMap((p) => p.sourceTabs || []),
        exchanges: Array.isArray(json.exchanges) ? json.exchanges : ['binance'],
        wrapperPrefixes: Array.isArray(json.wrapperPrefixes) ? json.wrapperPrefixes : [],
      };
      loadedProvidersMeta = next;
      try {
        window.localStorage.setItem(PROVIDERS_META_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      for (const cb of providersMetaListeners) {
        try {
          cb(next);
        } catch {
          // ignore listener errors
        }
      }
      return next;
    } catch {
      return loadedProvidersMeta;
    } finally {
      providersFetchInflight = null;
    }
  })();
  return providersFetchInflight;
}

function getDefaultWrapperPrefix(): string | null {
  for (const wp of loadedProvidersMeta.wrapperPrefixes) {
    if (wp && wp.trim()) return wp.trim().toUpperCase();
  }
  return null;
}

export function toVelaSymbol(exchange: string, symbol: string): string {
  const registered = getRegisteredExchanges();
  const wp = getDefaultWrapperPrefix();
  const cleanSym = symbol.trim().toUpperCase();
  if (cleanSym.includes(':')) {
    const colonIdx = cleanSym.indexOf(':');
    const ex = cleanSym.slice(0, colonIdx);
    const rest = cleanSym.slice(colonIdx + 1);
    if (registered.has(ex.toLowerCase())) {
      return `${ex.toUpperCase()}:${rest}`;
    }
    return wp ? `${wp}${ex.toUpperCase()}:${rest}` : `${ex.toUpperCase()}:${rest}`;
  }
  const cleanEx = exchange.trim().toUpperCase();
  if (!cleanEx) return `BINANCE:${cleanSym}`;
  if (registered.has(cleanEx.toLowerCase())) {
    return `${cleanEx}:${cleanSym}`;
  }
  return wp ? `${wp}${cleanEx}:${cleanSym}` : `${cleanEx}:${cleanSym}`;
}

export function toFullSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  if (!s) return '';
  for (const wp of loadedProvidersMeta.wrapperPrefixes) {
    const upper = wp.toUpperCase();
    if (upper && s.startsWith(upper)) {
      return s.slice(upper.length);
    }
  }
  const firstColon = s.indexOf(':');
  if (firstColon > 0 && firstColon <= 4) {
    const secondColon = s.indexOf(':', firstColon + 1);
    if (secondColon > firstColon + 1) {
      return s.slice(firstColon + 1);
    }
  }
  return s;
}

export function sameSymbol(a: string, b: string): boolean {
  const na = toFullSymbol(a);
  const nb = toFullSymbol(b);
  if (na === nb) return true;
  const tailA = na.includes(':') ? na.split(':').pop()! : na;
  const tailB = nb.includes(':') ? nb.split(':').pop()! : nb;
  return tailA === tailB && (!na.includes(':') || !nb.includes(':'));
}

let replayHistoryAnchorMs: number | null = null;
let barStorePatched = false;
const anchoredFetchCache = new Map<string, { at: number; bars: OHLCV[] }>();
const pendingHistoricalWindows = new Map<string, OHLCV[][]>();

function pendingWindowKey(symbol: string, timeframe: string): string {
  return `${toFullSymbol(symbol)}|${normalizeTf(timeframe)}`;
}

export function enqueuePendingHistoricalWindow(
  symbol: string,
  timeframe: string,
  bars: OHLCV[]
): void {
  const key = pendingWindowKey(symbol, timeframe);
  const queue = pendingHistoricalWindows.get(key) ?? [];
  queue.push(bars.map((b) => ({ ...b })));
  pendingHistoricalWindows.set(key, queue);
  sharedBarStore.clear();
}

function consumePendingHistoricalWindow(symbol: string, timeframe: string): OHLCV[] | null {
  const key = pendingWindowKey(symbol, timeframe);
  const queue = pendingHistoricalWindows.get(key);
  if (!queue || queue.length === 0) return null;
  const next = queue.shift() ?? null;
  if (queue.length === 0) {
    pendingHistoricalWindows.delete(key);
  }
  return next;
}

function ensureBarStoreReplayBypass(): void {
  if (barStorePatched) return;
  barStorePatched = true;
  const storeAny = sharedBarStore as unknown as {
    get: (key: string) => unknown;
  };
  const origGet = storeAny.get.bind(sharedBarStore);
  storeAny.get = (key: string) => {
    if (
      pendingHistoricalWindows.size > 0 ||
      (replayHistoryAnchorMs !== null && Date.now() - replayHistoryAnchorMs > 12 * 3_600_000)
    ) {
      return undefined;
    }
    return origGet(key);
  };
}

ensureBarStoreReplayBypass();

export function setReplayHistoryAnchor(anchorMs: number | null): void {
  const prev = replayHistoryAnchorMs;
  replayHistoryAnchorMs = anchorMs;
  if (
    (prev === null && anchorMs !== null) ||
    (prev !== null && anchorMs === null) ||
    (prev !== null && anchorMs !== null && Math.abs(anchorMs - prev) > 3 * 86_400_000)
  ) {
    sharedBarStore.clear();
    anchoredFetchCache.clear();
  }
}

export function getReplayHistoryAnchor(): number | null {
  return replayHistoryAnchorMs;
}

export function clearReplayBarCache(): void {
  sharedBarStore.clear();
  anchoredFetchCache.clear();
}

export function estimateTimeframeMs(tf: string): number {
  return tfMs(normalizeTf(tf));
}

const TF_MAP: Record<string, string> = {
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '45m': '45',
  '1h': '60',
  '1H': '60',
  '2h': '120',
  '2H': '120',
  '3h': '180',
  '3H': '180',
  '4h': '240',
  '4H': '240',
  '6h': '360',
  '6H': '360',
  '8h': '480',
  '8H': '480',
  '12h': '720',
  '12H': '720',
  '1d': 'D',
  '1D': 'D',
  D: 'D',
  '1w': 'W',
  '1W': 'W',
  W: 'W',
  '1mo': 'M',
  '1M': 'M',
  M: 'M',
};

function normalizeTf(tf: string): string {
  const exact = TF_MAP[tf];
  if (exact) return exact;
  const custom = normalizeCustomTimeframe(tf);
  if (custom) return custom;
  return TF_MAP[tf.toLowerCase()] ?? tf;
}

function tfMs(tvTf: string): number {
  return parseTimeframeToMs(tvTf);
}

class MarketPriceBus {
  private listeners = new Set<(symbol: string, price: number) => void>();
  private latest = new Map<string, number>();

  emit(symbol: string, price: number) {
    if (!Number.isFinite(price)) return;
    const key = toFullSymbol(symbol);
    this.latest.set(key, price);
    for (const cb of this.listeners) {
      try {
        cb(key, price);
      } catch {
        // ignore listener failure
      }
    }
  }

  getLatestPrice(symbol: string): number | undefined {
    const key = toFullSymbol(symbol);
    return this.latest.get(key);
  }

  onPrice(cb: (symbol: string, price: number) => void): Unsubscribe {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}

export const marketPriceBus = new MarketPriceBus();

export interface MarketRateLimitEvent {
  retryAfterSec: number;
  blockedUntil: number;
  message: string;
}

const rateLimitListeners = new Set<(ev: MarketRateLimitEvent) => void>();

export function emitMarketRateLimit(ev: MarketRateLimitEvent): void {
  for (const cb of rateLimitListeners) {
    try {
      cb(ev);
    } catch {
      // ignore listener errors
    }
  }
}

export function onMarketRateLimit(cb: (ev: MarketRateLimitEvent) => void): Unsubscribe {
  rateLimitListeners.add(cb);
  return () => {
    rateLimitListeners.delete(cb);
  };
}

async function parseRateLimitResponse(res: Response): Promise<MarketRateLimitEvent> {
  const fallbackSec = Number(res.headers.get('retry-after') || '30');
  let retryAfterSec = Number.isFinite(fallbackSec) && fallbackSec > 0 ? fallbackSec : 30;
  let blockedUntil = Date.now() + retryAfterSec * 1000;
  let message = `Binance 请求频率受限，请在 ${retryAfterSec}s 后继续`;
  try {
    const body = (await res.json()) as {
      retryAfterSec?: number;
      blockedUntil?: number;
      error?: string;
    };
    if (typeof body?.retryAfterSec === 'number' && Number.isFinite(body.retryAfterSec) && body.retryAfterSec > 0) {
      retryAfterSec = Math.ceil(body.retryAfterSec);
    }
    if (typeof body?.blockedUntil === 'number' && Number.isFinite(body.blockedUntil)) {
      blockedUntil = body.blockedUntil;
    }
    if (typeof body?.error === 'string' && body.error.trim()) {
      message = body.error.trim();
    }
  } catch {
    // ignore malformed json
  }
  const ev: MarketRateLimitEvent = { retryAfterSec, blockedUntil, message };
  emitMarketRateLimit(ev);
  return ev;
}

interface CandleSub {
  symbol: string;
  timeframe: string;
  callbacks: Set<(bar: OHLCV) => void>;
}

class TvStreamHub {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private subs = new Map<string, CandleSub>();

  private wsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/market`;
  }

  private ensureSocket() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.subs.size === 0) return;

    const ws = new WebSocket(this.wsUrl());
    this.ws = ws;

    ws.onopen = () => {
      for (const sub of this.subs.values()) {
        ws.send(
          JSON.stringify({
            type: 'sub_candle',
            symbol: sub.symbol,
            timeframe: sub.timeframe,
          })
        );
      }
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25_000);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string;
          symbol?: string;
          timeframe?: string;
          bar?: OHLCV;
        };
        if (msg.type === 'candle' && msg.symbol && msg.timeframe && msg.bar) {
          const key = `${msg.symbol}|${msg.timeframe}`;
          const sub = this.subs.get(key);
          if (!sub) return;
          marketPriceBus.emit(msg.symbol, msg.bar.close);
          for (const cb of sub.callbacks) {
            cb(msg.bar);
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (this.pingTimer != null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.ws === ws) this.ws = null;
      if (this.subs.size > 0 && this.reconnectTimer == null) {
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          this.ensureSocket();
        }, 2_000);
      }
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  }

  subscribe(symbol: string, timeframe: string, cb: (bar: OHLCV) => void): Unsubscribe {
    const key = `${symbol}|${timeframe}`;
    let sub = this.subs.get(key);
    const isNew = !sub;
    if (!sub) {
      sub = { symbol, timeframe, callbacks: new Set() };
      this.subs.set(key, sub);
    }
    sub.callbacks.add(cb);

    if (isNew) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'sub_candle', symbol, timeframe }));
      } else {
        this.ensureSocket();
      }
    }

    return () => {
      const cur = this.subs.get(key);
      if (!cur) return;
      cur.callbacks.delete(cb);
      if (cur.callbacks.size === 0) {
        this.subs.delete(key);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'unsub_candle', symbol, timeframe }));
        }
      }
      if (this.subs.size === 0) {
        if (this.reconnectTimer != null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.pingTimer != null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        try {
          this.ws?.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
    };
  }
}

const liveCatalogCache = new Map<string, { at: number; items: SymbolDescriptor[] }>();
const tvStreamHub = new TvStreamHub();

export function subscribeLiveCandles(
  symbol: string,
  timeframe: string,
  cb: (bar: OHLCV) => void
): Unsubscribe {
  return tvStreamHub.subscribe(toFullSymbol(symbol), normalizeTf(timeframe), cb);
}

export async function fetchCatchupBars(
  symbol: string,
  timeframe: string,
  fromMs: number,
  toMs = Date.now()
): Promise<OHLCV[]> {
  const fullSym = toFullSymbol(symbol);
  if (!fullSym || !Number.isFinite(fromMs) || fromMs >= toMs) return [];
  const tvTf = normalizeTf(timeframe);
  const params = new URLSearchParams({
    symbol: fullSym,
    timeframe: tvTf,
    from: String(Math.floor(fromMs / 1000)),
    to: String(Math.floor(toMs / 1000)),
    limit: '1000',
  });
  try {
    const res = await fetch(`/api/market/candles?${params.toString()}`);
    if (res.status === 429) {
      await parseRateLimitResponse(res);
      return [];
    }
    if (!res.ok) return [];
    const json = (await res.json()) as { bars?: OHLCV[] };
    const bars = Array.isArray(json.bars) ? json.bars : [];
    return bars
      .filter((b) => b && Number.isFinite(b.time) && Number.isFinite(b.close))
      .slice()
      .sort((a, b) => a.time - b.time);
  } catch {
    return [];
  }
}

export class MarketDataProvider implements DataProvider {
  private readonly exchangePrefix: string;
  private readonly catalog: SymbolDescriptor[];

  constructor(exchangePrefix = '', catalog: SymbolDescriptor[] = []) {
    this.exchangePrefix = exchangePrefix.toUpperCase();
    this.catalog = catalog;
  }

  private fullSymbolOf(ticker: string): string {
    const t = ticker.trim().toUpperCase();
    if (t.includes(':')) return t;
    return this.exchangePrefix ? `${this.exchangePrefix}:${t}` : t;
  }

  info(): ProviderInfo {
    const label = this.exchangePrefix || 'Binance';
    return {
      name: (this.exchangePrefix || 'binance').toLowerCase(),
      displayName: label,
      requiresApiKey: false,
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    const lowerPrefix = this.exchangePrefix.toLowerCase();
    if (lowerPrefix === 'binance_spot' || lowerPrefix === 'binance_futures') {
      return [];
    }
    const meta = getLoadedProvidersMeta();
    const matchedProvider = meta.providers.find(
      (p) =>
        p.exchanges[0] === lowerPrefix ||
        (p.wrapperPrefix && p.wrapperPrefix.replace(/:$/, '').toLowerCase() === lowerPrefix)
    );
    if (matchedProvider && matchedProvider.configured) {
      const market = matchedProvider.id;
      const defaultPrefix = this.exchangePrefix || 'BINANCE';
      const cached = liveCatalogCache.get(market);
      if (cached && Date.now() - cached.at < 5 * 60_000) {
        return cached.items;
      }
      try {
        const res = await fetch(`/api/market/catalog?market=${encodeURIComponent(market)}`);
        if (res.ok) {
          const json = (await res.json()) as {
            items?: Array<{ ticker: string; description: string; type: string; prefix?: string }>;
          };
          if (Array.isArray(json.items) && json.items.length > 0) {
            const list: SymbolDescriptor[] = json.items.slice(0, 2500).map((it) => ({
              ticker: it.ticker,
              description: it.description,
              type: it.type || 'crypto',
              prefix: it.prefix || defaultPrefix,
            }));
            liveCatalogCache.set(market, { at: Date.now(), items: list });
            return list;
          }
        }
      } catch {
        // Fallback to bundled catalog below
      }
    }
    return this.catalog;
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    const fullSym = this.fullSymbolOf(ticker);
    try {
      const res = await fetch(`/api/market/info?symbol=${encodeURIComponent(fullSym)}`);
      if (!res.ok) return undefined;
      const json = (await res.json()) as {
        info?: {
          description?: string;
          type?: string;
          timezone?: string;
          session?: string;
          pricescale?: number;
          minmov?: number;
          currency_code?: string;
          base_currency?: string;
        };
      };
      const raw = json.info;
      if (!raw) return undefined;
      const pricescale = Number(raw.pricescale) || 100;
      const minmov = Number(raw.minmov) || 1;
      const [prefixPart, cleanTicker] = fullSym.includes(':')
        ? fullSym.split(':', 2)
        : [this.exchangePrefix || 'TV', fullSym];
      return {
        ticker,
        tickerid: fullSym,
        prefix: prefixPart,
        description: raw.description || cleanTicker,
        type: raw.type || 'index',
        basecurrency: raw.base_currency,
        currency: raw.currency_code || 'USD',
        pricescale,
        minmov,
        mintick: minmov / pricescale,
        timezone: raw.timezone || 'Etc/UTC',
        session: raw.session || '24x7',
        volume: true,
        ohlc: true,
      };
    } catch {
      return undefined;
    }
  }

  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    const fullSym = this.fullSymbolOf(ticker);
    const tvTf = normalizeTf(timeframe);

    if (range?.from == null && range?.to == null) {
      const preloaded = consumePendingHistoricalWindow(fullSym, tvTf);
      if (preloaded) {
        return preloaded;
      }
    }

    const params = new URLSearchParams({
      symbol: fullSym,
      timeframe: tvTf,
    });

    const stepMs = tfMs(tvTf);
    const isHistoricalReplay =
      replayHistoryAnchorMs !== null && Date.now() - replayHistoryAnchorMs > 500 * stepMs;

    // Guard 1: During anchored historical replay, reject open-ended forward tail-refreshes
    // starting at/after the anchor so Vela cannot overwrite or extend past the cut window.
    if (
      isHistoricalReplay &&
      replayHistoryAnchorMs !== null &&
      range?.from != null &&
      range?.to == null &&
      range.from >= replayHistoryAnchorMs
    ) {
      return [];
    }

    const isWindowAnchored =
      isHistoricalReplay && range?.from == null && range?.to == null;

    if (range?.from != null) {
      params.set('from', String(Math.floor(range.from / 1000)));
      if (range.to != null) {
        params.set('to', String(Math.floor(range.to / 1000)));
      }
    } else if (range?.to != null && range.to < Date.now() - 180_000) {
      const count = Math.min(Math.max(1, range.limit ?? 500), 25000);
      params.set('to', String(Math.floor(range.to / 1000)));
      params.set('count', String(count));
    } else if (isWindowAnchored && replayHistoryAnchorMs !== null) {
      const anchor = replayHistoryAnchorMs;
      const requestedLimit = Math.max(200, Math.min(range?.limit ?? 1500, 5000));
      const targetTotal = Math.max(200, requestedLimit - 20);
      const targetWarmupBars = Math.min(500, Math.floor(targetTotal * 0.35));
      const targetForwardBars = Math.max(100, targetTotal - targetWarmupBars);
      const isAlwaysOpen = is247Symbol(fullSym);
      const gapFactor = isAlwaysOpen ? 1.05 : stepMs >= 3_600_000 ? 1.65 : 1.5;
      const warmupMs = isAlwaysOpen
        ? Math.max(stepMs * 50, targetWarmupBars * stepMs * gapFactor)
        : Math.max(5 * 86_400_000, targetWarmupBars * stepMs * gapFactor);
      const forwardMs = isAlwaysOpen
        ? Math.max(stepMs * 100, targetForwardBars * stepMs * gapFactor)
        : Math.max(7 * 86_400_000, targetForwardBars * stepMs * gapFactor);
      const fromMs = Math.max(0, anchor - warmupMs);
      const toMs = Math.min(Date.now(), anchor + forwardMs);

      const bucketKey = Math.floor(anchor / Math.max(stepMs, 3_600_000));
      const cacheKey = `${fullSym}|${tvTf}|${bucketKey}|${targetTotal}`;
      const hit = anchoredFetchCache.get(cacheKey);
      if (hit && Date.now() - hit.at < 5 * 60_000) {
        return hit.bars.map((b) => ({ ...b }));
      }

      params.set('from', String(Math.floor(fromMs / 1000)));
      params.set('to', String(Math.floor(toMs / 1000)));

      try {
        const res = await fetch(`/api/market/candles?${params.toString()}`);
        if (res.status === 429) {
          await parseRateLimitResponse(res);
          return [];
        }
        if (!res.ok) return [];
        const json = (await res.json()) as { bars?: OHLCV[] };
        const bars = Array.isArray(json.bars) ? json.bars : [];
        let cutIdx = 0;
        while (cutIdx < bars.length && bars[cutIdx].time <= anchor) cutIdx += 1;
        const before = bars.slice(Math.max(0, cutIdx - targetWarmupBars), cutIdx);
        const after = bars.slice(cutIdx, cutIdx + Math.max(100, targetTotal - before.length));
        const windowBars = [...before, ...after];
        if (windowBars.length > 0) {
          if (anchoredFetchCache.size > 40) {
            const firstKey = anchoredFetchCache.keys().next().value;
            if (firstKey !== undefined) anchoredFetchCache.delete(firstKey);
          }
          anchoredFetchCache.set(cacheKey, { at: Date.now(), bars: windowBars });
        }
        return windowBars.map((b) => ({ ...b }));
      } catch {
        return [];
      }
    } else {
      const count = Math.min(Math.max(1, range?.limit ?? 1500), 25000);
      params.set('count', String(count));
    }

    try {
      const res = await fetch(`/api/market/candles?${params.toString()}`);
      if (res.status === 429) {
        await parseRateLimitResponse(res);
        return [];
      }
      if (!res.ok) return [];
      const json = (await res.json()) as { bars?: OHLCV[] };
      const bars = Array.isArray(json.bars) ? json.bars : [];
      if (
        !isWindowAnchored &&
        bars.length > 0 &&
        (range?.to == null || range.to >= Date.now() - 180_000)
      ) {
        marketPriceBus.emit(fullSym, bars[bars.length - 1].close);
      }
      return bars;
    } catch {
      return [];
    }
  }

  subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): Unsubscribe {
    const fullSym = this.fullSymbolOf(ticker);
    const tvTf = normalizeTf(timeframe);
    return tvStreamHub.subscribe(fullSym, tvTf, onBar);
  }
}

export async function fetchForwardReplayBars(
  symbol: string,
  timeframe: string,
  afterTimeMs: number,
  targetBars = 1000
): Promise<{
  bars: OHLCV[];
  caughtUp: boolean;
  rateLimited?: MarketRateLimitEvent;
}> {
  const fullSym = toFullSymbol(symbol);
  const tvTf = normalizeTf(timeframe);
  const stepMs = tfMs(tvTf);
  const isAlwaysOpen = is247Symbol(fullSym);
  const now = Date.now();
  const nearNowTol = Math.max(2 * stepMs, 60_000);

  if (!fullSym || afterTimeMs >= now - nearNowTol) {
    return { bars: [], caughtUp: true };
  }

  const fromMs = afterTimeMs + Math.max(1000, Math.floor(stepMs * 0.5));
  let windowEndMs = Math.min(now, afterTimeMs + targetBars * stepMs * (isAlwaysOpen ? 1.05 : 1.6));

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const params = new URLSearchParams({
      symbol: fullSym,
      timeframe: tvTf,
      from: String(Math.floor(fromMs / 1000)),
      to: String(Math.floor(windowEndMs / 1000)),
    });
    const res = await fetch(`/api/market/candles?${params.toString()}`);
    if (res.status === 429) {
      const rateLimited = await parseRateLimitResponse(res);
      return { bars: [], caughtUp: false, rateLimited };
    }
    if (!res.ok) {
      return { bars: [], caughtUp: false };
    }
    const json = (await res.json()) as { bars?: OHLCV[] };
    const bars = Array.isArray(json.bars)
      ? json.bars.filter((b) => b && Number.isFinite(b.time) && b.time > afterTimeMs)
      : [];

    if (bars.length > 0) {
      return { bars, caughtUp: false };
    }

    if (windowEndMs >= now - nearNowTol) {
      return { bars: [], caughtUp: true };
    }

    // Widen across weekend/holiday gaps on non-24/7 markets
    windowEndMs = Math.min(now, windowEndMs + 7 * 86_400_000);
  }

  return { bars: [], caughtUp: windowEndMs >= now - nearNowTol };
}

export async function fetchHistoricalWindow(
  symbol: string,
  timeframe: string,
  anchorMs: number,
  opts: { beforeBars?: number; afterBars?: number } = {}
): Promise<{
  bars: OHLCV[];
  rateLimited?: MarketRateLimitEvent;
}> {
  const fullSym = toFullSymbol(symbol);
  const tvTf = normalizeTf(timeframe);
  const stepMs = tfMs(tvTf);
  const isAlwaysOpen = is247Symbol(fullSym);
  const beforeTarget = Math.max(50, opts.beforeBars ?? 750);
  const afterTarget = Math.max(50, opts.afterBars ?? 750);
  const now = Date.now();
  const gapFactor = isAlwaysOpen ? 1.05 : stepMs >= 3_600_000 ? 1.7 : 1.55;

  let beforePadMs = isAlwaysOpen
    ? Math.max(stepMs * 60, beforeTarget * stepMs * gapFactor)
    : Math.max(5 * 86_400_000, beforeTarget * stepMs * gapFactor);
  let afterPadMs = isAlwaysOpen
    ? Math.max(stepMs * 60, afterTarget * stepMs * gapFactor)
    : Math.max(5 * 86_400_000, afterTarget * stepMs * gapFactor);

  let bestBars: OHLCV[] = [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const fromMs = Math.max(0, anchorMs - beforePadMs);
    const toMs = Math.min(now, anchorMs + afterPadMs);
    const params = new URLSearchParams({
      symbol: fullSym,
      timeframe: tvTf,
      from: String(Math.floor(fromMs / 1000)),
      to: String(Math.floor(toMs / 1000)),
    });
    const res = await fetch(`/api/market/candles?${params.toString()}`);
    if (res.status === 429) {
      const rateLimited = await parseRateLimitResponse(res);
      return { bars: [], rateLimited };
    }
    if (!res.ok) {
      return { bars: [] };
    }
    const json = (await res.json()) as { bars?: OHLCV[] };
    const bars = Array.isArray(json.bars)
      ? json.bars.filter((b) => b && Number.isFinite(b.time))
      : [];
    if (bars.length > bestBars.length) {
      bestBars = bars;
    }

    let cutIdx = 0;
    while (cutIdx < bars.length && bars[cutIdx].time <= anchorMs) cutIdx += 1;
    const beforeCount = cutIdx;
    const afterCount = bars.length - cutIdx;

    if (
      (beforeCount >= Math.min(200, beforeTarget) && afterCount >= Math.min(200, afterTarget)) ||
      isAlwaysOpen ||
      (fromMs === 0 && toMs >= now - 60_000)
    ) {
      const before = bars.slice(Math.max(0, cutIdx - beforeTarget), cutIdx);
      const after = bars.slice(cutIdx, cutIdx + afterTarget);
      return { bars: [...before, ...after] };
    }

    // Widen across long weekend/holiday closures on non-24/7 markets
    beforePadMs += 7 * 86_400_000;
    afterPadMs += 7 * 86_400_000;
  }

  if (bestBars.length === 0) return { bars: [] };
  let cutIdx = 0;
  while (cutIdx < bestBars.length && bestBars[cutIdx].time <= anchorMs) cutIdx += 1;
  const before = bestBars.slice(Math.max(0, cutIdx - beforeTarget), cutIdx);
  const after = bestBars.slice(cutIdx, cutIdx + afterTarget);
  return { bars: [...before, ...after] };
}

export async function fetchOlderHistoricalBars(
  symbol: string,
  timeframe: string,
  beforeTimeMs: number,
  targetBars = 1000
): Promise<{
  bars: OHLCV[];
  exhausted: boolean;
  failed?: boolean;
  rateLimited?: MarketRateLimitEvent;
}> {
  const fullSym = toFullSymbol(symbol);
  const tvTf = normalizeTf(timeframe);
  const toMs = Math.floor(beforeTimeMs) - 1000;
  if (!fullSym || toMs <= 0) {
    return { bars: [], exhausted: true };
  }

  const reqCount = Math.min(Math.max(1, Math.floor(targetBars) + 2), 15000);
  const params = new URLSearchParams({
    symbol: fullSym,
    timeframe: tvTf,
    to: String(Math.floor(toMs / 1000)),
    count: String(reqCount),
  });

  try {
    const res = await fetch(`/api/market/candles?${params.toString()}`);
    if (res.status === 429) {
      const rateLimited = await parseRateLimitResponse(res);
      return { bars: [], exhausted: false, rateLimited };
    }
    if (!res.ok) {
      return { bars: [], exhausted: false, failed: true };
    }
    const json = (await res.json()) as { bars?: OHLCV[] };
    const byTime = new Map<number, OHLCV>();
    if (Array.isArray(json.bars)) {
      for (const b of json.bars) {
        if (b && Number.isFinite(b.time) && b.time < beforeTimeMs) {
          byTime.set(b.time, b);
        }
      }
    }
    const sorted = [...byTime.values()].sort((a, b) => a.time - b.time);
    if (sorted.length === 0) {
      return { bars: [], exhausted: true };
    }
    return {
      bars: sorted.length > targetBars ? sorted.slice(-targetBars) : sorted,
      exhausted: false,
    };
  } catch {
    return { bars: [], exhausted: false, failed: true };
  }
}

export async function fetchNewerHistoricalBars(
  symbol: string,
  timeframe: string,
  afterTimeMs: number,
  targetBars = 750
): Promise<{
  bars: OHLCV[];
  caughtUp: boolean;
  rateLimited?: MarketRateLimitEvent;
}> {
  return fetchForwardReplayBars(symbol, timeframe, afterTimeMs, targetBars);
}

export function getMergedDefaultCatalogs(): Record<string, SymbolDescriptor[]> {
  const merged: Record<string, SymbolDescriptor[]> = {};
  for (const p of loadedProvidersMeta.providers) {
    if (!p.defaultCatalog) continue;
    for (const [k, list] of Object.entries(p.defaultCatalog)) {
      if (Array.isArray(list)) {
        merged[k.toLowerCase()] = list;
      }
    }
  }
  return merged;
}

export function createMarketProviders(
  extraExchanges: Array<string | null | undefined> = []
): Record<string, () => DataProvider> {
  const providers: Record<string, () => DataProvider> = {};
  const registered = getRegisteredExchanges();
  for (const ex of extraExchanges) {
    if (ex && ex.trim()) {
      registered.add(ex.trim().toLowerCase());
    }
  }
  const catalogs = getMergedDefaultCatalogs();
  for (const name of registered) {
    providers[name] = () => new MarketDataProvider(name.toUpperCase(), catalogs[name] ?? []);
  }
  return providers;
}
