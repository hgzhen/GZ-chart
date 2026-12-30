import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  getBinanceCandles,
  getBinanceCatalog,
  getBinanceCategoryCounts,
  getBinanceDepth,
  getBinanceQuotes,
  getBinanceRateLimitStatus,
  getBinanceSymbolInfo,
  isBinanceSymbol,
  searchBinanceSymbols,
  watchBinanceCandle,
  watchBinanceQuotes,
} from './binance.mjs';
import {
  exchangeCtraderOAuthCode,
  getCtraderCandles,
  getCtraderCatalog,
  getCtraderCategoryCounts,
  getCtraderQuotes,
  getCtraderStatus,
  getCtraderSymbolInfo,
  hasCtraderSymbol,
  loadEnvFile,
  searchCtraderSymbols,
  watchCtraderCandle,
  watchCtraderQuotes,
} from './ctrader.mjs';
import {
  getTradingViewCandles,
  getTradingViewCatalog,
  getTradingViewCategoryCounts,
  getTradingViewQuotes,
  getTradingViewStatus,
  getTradingViewSymbolInfo,
  isTradingViewSymbol,
  searchTradingViewSymbols,
  watchTradingViewCandle,
  watchTradingViewQuotes,
} from './tradingview.mjs';
import { getSessionUser, handleAuthRoute, hasCsrfHeader } from './auth.mjs';
import { handleSyncRoute } from './syncStore.mjs';
import { handleAgentRoute } from './agentApi.mjs';
import { fetchWechatFollowers } from './wechatNotify.mjs';
import {
  getAlertEnginePublicHealth,
  getAlertEngineStatus,
  saveDirectUserAlerts,
  sendDailyHealthCheck,
  sendTestWechatAlert,
  startAlertEngine,
} from './alertEngine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

loadEnvFile(ROOT_DIR);

// Simple TTL caches
const searchCache = new Map();
const infoCache = new Map();
const quotesCache = new Map();

function getCached(map, key, ttlMs) {
  const hit = map.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  return undefined;
}

function setCached(map, key, value, maxSize = 300) {
  if (map.size >= maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, { at: Date.now(), value });
}

function sendJson(res, status, data) {
  if (res.headersSent || res.writableEnded || res.destroyed) {
    try {
      res.end();
    } catch {
      // ignore
    }
    return;
  }
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error('请求体过大');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('无效的 JSON 请求体');
        err.status = 400;
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    sendJson(res, 404, { error: 'Not found (run npm run build for static dist)' });
    return;
  }
  let targetPath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!targetPath.startsWith(DIST_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(targetPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(targetPath).pipe(res);
}

function normalizeMarketRoute(pathname) {
  if (pathname.startsWith('/api/market/')) {
    return `/api/${pathname.slice('/api/market/'.length)}`;
  }
  if (pathname.startsWith('/api/tv/')) {
    return `/api/${pathname.slice('/api/tv/'.length)}`;
  }
  return pathname;
}

function parseRequestUrl(req) {
  const rawUrl = req?.url || '/';
  const rawHost = String(req?.headers?.host || 'localhost').trim() || 'localhost';
  try {
    return new URL(rawUrl, `http://${rawHost}`);
  } catch {
    try {
      return new URL(rawUrl, 'http://localhost');
    } catch {
      return new URL('http://localhost/');
    }
  }
}

const server = http.createServer(async (req, res) => {
  const parsed = parseRequestUrl(req);
  const pathname = parsed.pathname;
  const route = normalizeMarketRoute(pathname);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-GZ-Requested-With, X-DM-Requested-With',
    });
    res.end();
    return;
  }

  try {
    if (pathname.startsWith('/api/auth/')) {
      await handleAuthRoute(req, res, pathname, readJsonBody);
      return;
    }

    if (pathname.startsWith('/api/sync/')) {
      await handleSyncRoute(req, res, pathname, readJsonBody);
      return;
    }

    if (pathname.startsWith('/api/agent/')) {
      await handleAgentRoute(req, res, pathname, parsed, readJsonBody, {
        fetchLatestPrice: async (sym) => {
          const quoteMap = isTradingViewSymbol(sym)
            ? await getTradingViewQuotes([sym])
            : isBinanceSymbol(sym)
              ? await getBinanceQuotes([sym])
              : getCtraderStatus().configured
                ? await getCtraderQuotes([sym])
                : {};
          const q = quoteMap[sym] || Object.values(quoteMap)[0];
          const p = Number(q?.lp ?? q?.lastPrice ?? q?.price);
          return Number.isFinite(p) && p > 0 ? p : undefined;
        },
      });
      return;
    }

    if (pathname === '/api/alerts/status' && req.method === 'GET') {
      const user = getSessionUser(req);
      if (!user) {
        sendJson(res, 401, { error: '未登录或会话已过期' });
        return;
      }
      sendJson(res, 200, getAlertEngineStatus(user.id));
      return;
    }

    if (pathname === '/api/alerts/sync' && req.method === 'PUT') {
      const user = getSessionUser(req);
      if (!user) {
        sendJson(res, 401, { error: '未登录或会话已过期' });
        return;
      }
      if (!hasCsrfHeader(req)) {
        sendJson(res, 403, { error: 'Forbidden' });
        return;
      }
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      if (!Array.isArray(body?.alerts)) {
        sendJson(res, 400, { error: 'alerts 必须是数组' });
        return;
      }
      const summary = saveDirectUserAlerts(user.id, {
        alerts: body.alerts,
        logs: Array.isArray(body.logs) ? body.logs : [],
      });
      sendJson(res, 200, { ok: true, ...summary });
      return;
    }

    if (pathname === '/api/alerts/wechat/followers' && req.method === 'GET') {
      const user = getSessionUser(req);
      if (!user) {
        sendJson(res, 401, { error: '未登录或会话已过期' });
        return;
      }
      const data = await fetchWechatFollowers();
      sendJson(res, 200, { ok: true, ...data });
      return;
    }

    if (pathname === '/api/alerts/wechat/test' && req.method === 'POST') {
      const user = getSessionUser(req);
      if (!user) {
        sendJson(res, 401, { error: '未登录或会话已过期' });
        return;
      }
      if (!hasCsrfHeader(req)) {
        sendJson(res, 403, { error: 'Forbidden' });
        return;
      }
      const body = await readJsonBody(req, 64 * 1024);
      const result =
        body?.type === 'daily'
          ? await sendDailyHealthCheck({ openId: body?.openId })
          : await sendTestWechatAlert({
              openId: body?.openId,
              symbol: body?.symbol,
              price: body?.price,
              message: body?.message,
            });
      sendJson(res, result.ok ? 200 : 502, result);
      return;
    }

    if (route === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        time: Date.now(),
        primarySource: 'binance',
        binanceRateLimit: getBinanceRateLimitStatus(),
        ctrader: getCtraderStatus(),
        tradingview: getTradingViewStatus(),
        alerts: getAlertEnginePublicHealth(),
      });
      return;
    }

    if (pathname === '/api/ctrader/status') {
      sendJson(res, 200, getCtraderStatus());
      return;
    }

    if (pathname === '/api/ctrader/callback') {
      const code = parsed.searchParams.get('code');
      const errMsg = parsed.searchParams.get('error_description') || parsed.searchParams.get('error');
      const redirectUri = `http://${req.headers.host || 'localhost:3001'}/api/ctrader/callback`;
      let statusHtml = '';
      if (errMsg) {
        statusHtml = `<p style="color:#f23645">授权失败：${errMsg}</p>`;
      } else if (code) {
        try {
          await exchangeCtraderOAuthCode(code, redirectUri);
          statusHtml = `<p style="color:#089981;font-weight:600">cTrader OAuth 授权成功！Access Token 已自动写入本地 .env 并刷新连接，你可以关闭此页面并返回图表。</p>`;
        } catch (ex) {
          statusHtml = `<p style="color:#f59e0b">已收到授权码 code：<code>${code}</code></p><p>自动换取 Token 时提示：${ex?.message || ex}</p>`;
        }
      } else {
        statusHtml = `<p>未检测到授权码参数 (?code=...)</p>`;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><body style="font-family:sans-serif;background:#151619;color:#e8e8e8;padding:32px"><h2>GZchart · cTrader Open API</h2>${statusHtml}</body></html>`
      );
      return;
    }

const CATEGORY_COUNT_KEYS = ['all', 'crypto', 'stock', 'tradfi', 'index', 'forex', 'metal', 'commodity'];

function mergeCategoryCounts(...maps) {
  const out = {};
  for (const k of CATEGORY_COUNT_KEYS) out[k] = 0;
  for (const m of maps) {
    if (!m || typeof m !== 'object') continue;
    for (const k of CATEGORY_COUNT_KEYS) {
      out[k] += Number(m[k] || 0);
    }
  }
  return out;
}

function dedupeSymbolItems(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!it?.symbol || seen.has(it.symbol)) continue;
    seen.add(it.symbol);
    out.push(it);
  }
  return out;
}

    if (route === '/api/catalog') {
      const market = (parsed.searchParams.get('market') || parsed.searchParams.get('source') || 'all')
        .trim()
        .toLowerCase();
      const category = (parsed.searchParams.get('category') || 'all').trim().toLowerCase();
      if (market === 'tradingview' || market === 'tv') {
        const items = getTradingViewCatalog(category);
        sendJson(res, 200, { items, source: 'tradingview' });
        return;
      }
      if (market === 'ctrader' || market === 'icmarkets') {
        const items = getCtraderStatus().configured
          ? await getCtraderCatalog(category).catch(() => [])
          : [];
        sendJson(res, 200, { items, source: 'ctrader' });
        return;
      }
      if (market === 'all') {
        const [binRes, ctRes] = await Promise.allSettled([
          getBinanceCatalog('all', category),
          getCtraderStatus().configured ? getCtraderCatalog(category) : Promise.resolve([]),
        ]);
        const binItems = binRes.status === 'fulfilled' ? binRes.value : [];
        const ctItems = ctRes.status === 'fulfilled' ? ctRes.value : [];
        const tvItems = getTradingViewCatalog(category);
        sendJson(res, 200, {
          items: [...binItems, ...ctItems, ...tvItems],
          source: 'mixed',
        });
        return;
      }
      const items = await getBinanceCatalog(market, category);
      sendJson(res, 200, { items, source: 'binance' });
      return;
    }

    if (route === '/api/search') {
      const q = (parsed.searchParams.get('q') || '').trim();
      const market = (parsed.searchParams.get('market') || parsed.searchParams.get('source') || 'all')
        .trim()
        .toLowerCase();
      const category = (parsed.searchParams.get('category') || 'all').trim().toLowerCase();
      const limit = Math.min(
        Math.max(10, Number(parsed.searchParams.get('limit') || 80) || 80),
        200
      );
      const ctConfigured = getCtraderStatus().configured;
      const key = `${ctConfigured ? 'ct1' : 'ct0'}|${market}|${category}|${q.toLowerCase()}|${limit}`;
      let payload = getCached(searchCache, key, 60_000);
      if (!payload) {
        let items = [];
        let categoryCounts;
        if (market === 'tradingview' || market === 'tv') {
          items = await searchTradingViewSymbols(q, category, limit);
          categoryCounts = getTradingViewCategoryCounts();
        } else if (market === 'ctrader' || market === 'icmarkets') {
          const [itemsRes, countsRes] = await Promise.all([
            ctConfigured ? searchCtraderSymbols(q, category, limit).catch(() => []) : [],
            ctConfigured ? getCtraderCategoryCounts().catch(() => mergeCategoryCounts()) : mergeCategoryCounts(),
          ]);
          items = itemsRes;
          categoryCounts = countsRes;
        } else if (market === 'all') {
          const tvCounts = getTradingViewCategoryCounts();
          const countsPromise = Promise.allSettled([
            getBinanceCategoryCounts('all'),
            ctConfigured ? getCtraderCategoryCounts() : Promise.resolve(mergeCategoryCounts()),
          ]).then(([bRes, cRes]) =>
            mergeCategoryCounts(
              bRes.status === 'fulfilled' ? bRes.value : null,
              cRes.status === 'fulfilled' ? cRes.value : null,
              tvCounts
            )
          );

          let itemsPromise;
          if (!q && (!category || category === 'all')) {
            itemsPromise = Promise.allSettled([
              ctConfigured ? searchCtraderSymbols('', 'all', 14) : Promise.resolve([]),
              Promise.resolve(getTradingViewCatalog('index').slice(0, 12)),
              searchBinanceSymbols('', 'um', 'crypto', 16),
              searchBinanceSymbols('', 'um', 'stock', 12),
              searchBinanceSymbols('', 'um', 'metal', 6),
              searchBinanceSymbols('', 'spot', 'crypto', 8),
              searchBinanceSymbols('', 'spot', 'stock', 8),
            ]).then((settled) =>
              dedupeSymbolItems(
                settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
              ).slice(0, limit)
            );
          } else {
            itemsPromise = Promise.allSettled([
              searchBinanceSymbols(q, 'all', category, limit),
              ctConfigured ? searchCtraderSymbols(q, category, Math.ceil(limit / 2)) : Promise.resolve([]),
              searchTradingViewSymbols(q, category, Math.ceil(limit / 2)),
            ]).then(([binRes, ctRes, tvRes]) => {
              const binItems = binRes.status === 'fulfilled' ? binRes.value : [];
              const ctItems = ctRes.status === 'fulfilled' ? ctRes.value : [];
              const tvItems = tvRes.status === 'fulfilled' ? tvRes.value : [];
              const qUpper = q.toUpperCase();
              const isExact = (it) =>
                qUpper &&
                (it.ticker?.toUpperCase() === qUpper ||
                  it.symbol?.toUpperCase() === qUpper ||
                  it.apiSymbol?.toUpperCase() === qUpper);

              if (!q) {
                return dedupeSymbolItems([
                  ...ctItems.slice(0, Math.ceil(limit / 3)),
                  ...tvItems.slice(0, Math.ceil(limit / 3)),
                  ...binItems,
                ]).slice(0, limit);
              }
              return dedupeSymbolItems([
                ...ctItems.filter(isExact),
                ...tvItems.filter(isExact),
                ...binItems.filter(isExact),
                ...ctItems.slice(0, 20),
                ...tvItems.slice(0, 25),
                ...binItems,
              ]).slice(0, limit);
            });
          }

          const [resolvedItems, resolvedCounts] = await Promise.all([itemsPromise, countsPromise]);
          items = resolvedItems;
          categoryCounts = resolvedCounts;
        } else {
          const [resolvedItems, resolvedCounts] = await Promise.all([
            searchBinanceSymbols(q, market, category, limit),
            getBinanceCategoryCounts(market).catch(() => mergeCategoryCounts()),
          ]);
          items = resolvedItems;
          categoryCounts = resolvedCounts;
        }
        payload = { items, categoryCounts };
        setCached(searchCache, key, payload, 250);
      }
      const source =
        market === 'tradingview' || market === 'tv'
          ? 'tradingview'
          : market === 'ctrader' || market === 'icmarkets'
            ? 'ctrader'
            : market === 'all'
              ? 'mixed'
              : 'binance';
      sendJson(res, 200, {
        items: payload.items,
        categoryCounts: payload.categoryCounts,
        total: payload.items.length,
        source,
      });
      return;
    }

    if (route === '/api/info') {
      const symbol = (parsed.searchParams.get('symbol') || '').trim();
      if (!symbol) {
        sendJson(res, 400, { error: 'Missing symbol' });
        return;
      }
      if (isTradingViewSymbol(symbol)) {
        const key = `tv|${symbol.toUpperCase()}`;
        let info = getCached(infoCache, key, 10 * 60_000);
        if (!info) {
          info = await getTradingViewSymbolInfo(symbol).catch(() => null);
          if (info) setCached(infoCache, key, info, 300);
        }
        if (!info) {
          const clean = symbol.toUpperCase().replace(/^TV:/, '');
          const colonIdx = clean.indexOf(':');
          const prefix = colonIdx !== -1 ? clean.slice(0, colonIdx) : 'TVC';
          const ticker = colonIdx !== -1 ? clean.slice(colonIdx + 1) : clean;
          info = {
            ticker,
            tickerid: clean,
            prefix,
            description: `${ticker} (TradingView)`,
            type: 'index',
            pricescale: 100,
            minmov: 1,
            timezone: 'Etc/UTC',
            session: '24x5',
          };
        }
        sendJson(res, 200, { info, source: 'tradingview' });
        return;
      }
      if (!isBinanceSymbol(symbol)) {
        const key = `ct|${symbol.toUpperCase()}`;
        let info = getCached(infoCache, key, 10 * 60_000);
        if (!info && getCtraderStatus().configured) {
          info = await getCtraderSymbolInfo(symbol).catch(() => null);
          if (info) setCached(infoCache, key, info, 300);
        }
        if (!info) {
          const cleanTicker = symbol.includes(':') ? symbol.split(':', 2)[1] : symbol;
          info = {
            ticker: cleanTicker,
            tickerid: symbol.toUpperCase(),
            prefix: symbol.includes(':') ? symbol.split(':', 2)[0].toUpperCase() : 'ICMARKETS',
            description: `${cleanTicker} (cTrader)`,
            type: 'cfd',
            pricescale: 100,
            minmov: 1,
            timezone: 'Etc/UTC',
            session: '24x5',
          };
        }
        sendJson(res, 200, { info, source: 'ctrader' });
        return;
      }

      const key = symbol.toUpperCase();
      let info = getCached(infoCache, key, 10 * 60_000);
      if (!info) {
        info = await getBinanceSymbolInfo(symbol);
        setCached(infoCache, key, info, 300);
      }
      sendJson(res, 200, { info, source: 'binance' });
      return;
    }

    if (route === '/api/depth') {
      const symbol = (parsed.searchParams.get('symbol') || '').trim();
      const limit = Number(parsed.searchParams.get('limit') || 10);
      if (!symbol) {
        sendJson(res, 400, { error: 'Missing symbol' });
        return;
      }
      if (!isBinanceSymbol(symbol)) {
        sendJson(res, 503, { error: 'Orderbook depth is currently available for Binance markets only' });
        return;
      }
      const depth = await getBinanceDepth(symbol, Number.isFinite(limit) ? limit : 10);
      sendJson(res, 200, { ...depth, source: 'binance' });
      return;
    }

    if (route === '/api/candles') {
      const symbol = (parsed.searchParams.get('symbol') || '').trim();
      const timeframe = (parsed.searchParams.get('timeframe') || '5').trim();
      const countParam = parsed.searchParams.get('count');
      const fromParam = parsed.searchParams.get('from');
      const toParam = parsed.searchParams.get('to');

      if (!symbol) {
        sendJson(res, 400, { error: 'Missing symbol' });
        return;
      }

      const fromSec = fromParam != null && Number.isFinite(Number(fromParam)) ? Number(fromParam) : null;
      const toSec = toParam != null && Number.isFinite(Number(toParam)) ? Number(toParam) : null;
      const reqCount = countParam != null && Number.isFinite(Number(countParam)) ? Number(countParam) : 1500;

      if (isTradingViewSymbol(symbol)) {
        const tvRes = await getTradingViewCandles({
          symbol,
          timeframe,
          fromMs: fromSec !== null ? fromSec * 1000 : undefined,
          toMs: toSec !== null ? toSec * 1000 : undefined,
          count: reqCount,
        });
        sendJson(res, 200, {
          bars: tvRes.bars,
          source: 'tradingview',
          symbol: tvRes.symbol,
        });
        return;
      }

      const isCtraderExplicit =
        symbol.toUpperCase().startsWith('ICMARKETS:') || symbol.toUpperCase().startsWith('CTRADER:');

      if (isCtraderExplicit || (!isBinanceSymbol(symbol) && (await hasCtraderSymbol(symbol)))) {
        if (!getCtraderStatus().configured) {
          sendJson(res, 503, {
            error: 'cTrader Open API is pending approval / not yet authorized with an Access Token.',
            source: 'ctrader',
          });
          return;
        }
        const ctRes = await getCtraderCandles({
          symbol,
          timeframe,
          fromMs: fromSec !== null ? fromSec * 1000 : undefined,
          toMs: toSec !== null ? toSec * 1000 : undefined,
          count: reqCount,
        });
        if (ctRes.ok) {
          sendJson(res, 200, { bars: ctRes.bars, source: 'ctrader', symbol: ctRes.ctraderSymbol });
          return;
        }
        sendJson(res, 503, {
          error: ctRes.error || 'Failed to fetch cTrader candles',
          source: 'ctrader',
        });
        return;
      }

      const binRes = await getBinanceCandles({
        symbol,
        timeframe,
        fromMs: fromSec !== null ? fromSec * 1000 : undefined,
        toMs: toSec !== null ? toSec * 1000 : undefined,
        count: reqCount,
      });
      sendJson(res, 200, {
        bars: binRes.bars,
        source: 'binance',
        market: binRes.market,
        symbol: binRes.symbol,
      });
      return;
    }

    if (route === '/api/quotes') {
      const raw = (parsed.searchParams.get('symbols') || '').trim();
      const symbols = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (symbols.length === 0) {
        sendJson(res, 200, { quotes: {}, source: 'binance' });
        return;
      }

      const utcDayKey = Math.floor(Date.now() / 86_400_000);
      const cacheKey = `${utcDayKey}|${getCtraderStatus().configured ? 'ct1' : 'ct0'}|${symbols.join(',')}`;
      let quotes = getCached(quotesCache, cacheKey, 1_500);
      if (!quotes) {
        const tvSyms = symbols.filter((s) => isTradingViewSymbol(s));
        const binSyms = symbols.filter((s) => !isTradingViewSymbol(s) && isBinanceSymbol(s));
        const ctSyms = symbols.filter((s) => !isTradingViewSymbol(s) && !isBinanceSymbol(s));
        const [binRes, ctRes, tvRes] = await Promise.allSettled([
          binSyms.length > 0 ? getBinanceQuotes(binSyms) : Promise.resolve({}),
          ctSyms.length > 0 && getCtraderStatus().configured
            ? getCtraderQuotes(ctSyms)
            : Promise.resolve({}),
          tvSyms.length > 0 ? getTradingViewQuotes(tvSyms) : Promise.resolve({}),
        ]);
        quotes = {
          ...(binRes.status === 'fulfilled' ? binRes.value : {}),
          ...(ctRes.status === 'fulfilled' ? ctRes.value : {}),
          ...(tvRes.status === 'fulfilled' ? tvRes.value : {}),
        };
        setCached(quotesCache, cacheKey, quotes, 100);
      }
      sendJson(res, 200, { quotes, source: 'mixed' });
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Unknown API route' });
      return;
    }

    serveStatic(req, res, pathname);
  } catch (err) {
    console.error(`[Market Server] ${pathname} error:`, err?.message || err);
    if (res.headersSent || res.writableEnded || res.destroyed) {
      try {
        res.end();
      } catch {
        // ignore
      }
      return;
    }
    if (err?.isRateLimit) {
      const retrySec = Math.max(1, Math.ceil(err.retryAfterSec || 30));
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Retry-After': String(retrySec),
      });
      res.end(
        JSON.stringify({
          error: err.message || 'Binance rate limit cooldown',
          rateLimited: true,
          status: err.status || 429,
          market: err.market || 'um',
          retryAfterSec: retrySec,
          blockedUntil: err.blockedUntil || Date.now() + retrySec * 1000,
        })
      );
      return;
    }
    if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
      res.writeHead(err.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ error: err.message || 'Bad request' }));
      return;
    }
    sendJson(res, 502, { error: err?.message || 'Market bridge error' });
  }
});

// WebSocket multiplexing for /ws/market and /ws/tv
const wss = new WebSocketServer({ noServer: true });
const candleRooms = new Map(); // key: `${symbol}|${timeframe}` -> { clients, watcher, starting, symbol, timeframe, lastBar }
const clientState = new WeakMap(); // ws -> { candleKeys: Set<string>, quoteWatcher }

async function ensureCandleWatcher(key, symbol, timeframe) {
  const isTv = isTradingViewSymbol(symbol);
  const isBin = !isTv && isBinanceSymbol(symbol);
  if (!isTv && !isBin && !getCtraderStatus().configured) return;
  const room = candleRooms.get(key);
  if (!room || room.watcher || room.starting) return;
  room.starting = true;
  const srcLabel = isTv ? 'TradingView' : isBin ? 'Binance' : 'cTrader';
  try {
    const handlers = {
      onBar: (bar) => {
        const prev = room.lastBar;
        if (
          prev &&
          prev.time === bar.time &&
          prev.open === bar.open &&
          prev.high === bar.high &&
          prev.low === bar.low &&
          prev.close === bar.close &&
          prev.volume === bar.volume
        ) {
          return;
        }
        room.lastBar = bar;
        const payload = JSON.stringify({ type: 'candle', symbol, timeframe, bar });
        for (const clientWs of room.clients) {
          if (clientWs.readyState === 1) {
            clientWs.send(payload);
          }
        }
      },
      onError: (err) => {
        console.warn(`[${srcLabel} WS] candle watcher error (${key}):`, err?.message || err);
      },
    };
    const watcher = isTv
      ? await watchTradingViewCandle(symbol, timeframe, handlers)
      : isBin
        ? await watchBinanceCandle(symbol, timeframe, handlers)
        : await watchCtraderCandle(symbol, timeframe, handlers);
    if (!candleRooms.has(key) || room.clients.size === 0) {
      await watcher.stop().catch(() => {});
    } else {
      room.watcher = watcher;
    }
  } catch (err) {
    console.warn(`[${srcLabel} WS] failed to start candle watcher (${key}):`, err?.message || err);
  } finally {
    room.starting = false;
  }
}

function unsubscribeCandle(ws, key) {
  const st = clientState.get(ws);
  st?.candleKeys.delete(key);
  const room = candleRooms.get(key);
  if (!room) return;
  room.clients.delete(ws);
  if (room.clients.size === 0) {
    candleRooms.delete(key);
    if (room.watcher) {
      room.watcher.stop().catch(() => {});
      room.watcher = null;
    }
  }
}

async function stopQuoteWatcher(ws) {
  const st = clientState.get(ws);
  if (!st) return;
  st.quoteGen = (st.quoteGen || 0) + 1;
  if (!st.quoteWatcher) return;
  const w = st.quoteWatcher;
  st.quoteWatcher = null;
  await w.stop().catch(() => {});
}

wss.on('connection', (ws) => {
  clientState.set(ws, { candleKeys: new Set(), quoteWatcher: null, quoteGen: 0 });

  ws.on('message', async (rawMsg) => {
    let msg;
    try {
      msg = JSON.parse(String(rawMsg));
    } catch {
      return;
    }

    const st = clientState.get(ws);
    if (!st) return;

    if (msg.type === 'ping') {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }

    if (msg.type === 'sub_candle' && msg.symbol && msg.timeframe) {
      const symbol = String(msg.symbol).trim();
      const timeframe = String(msg.timeframe).trim();
      const key = `${symbol}|${timeframe}`;
      st.candleKeys.add(key);

      let room = candleRooms.get(key);
      if (!room) {
        room = { clients: new Set(), watcher: null, starting: false, symbol, timeframe, lastBar: null };
        candleRooms.set(key, room);
      }
      room.clients.add(ws);
      if (room.lastBar && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'candle', symbol, timeframe, bar: room.lastBar }));
      }
      void ensureCandleWatcher(key, symbol, timeframe);
      return;
    }

    if (msg.type === 'unsub_candle' && msg.symbol && msg.timeframe) {
      const key = `${String(msg.symbol).trim()}|${String(msg.timeframe).trim()}`;
      unsubscribeCandle(ws, key);
      return;
    }

    if (msg.type === 'sub_quote' && Array.isArray(msg.symbols) && msg.symbols.length > 0) {
      await stopQuoteWatcher(ws);
      const myGen = st.quoteGen;
      const allSyms = msg.symbols.map((s) => String(s).trim()).filter(Boolean);
      const tvSyms = allSyms.filter((s) => isTradingViewSymbol(s));
      const binSyms = allSyms.filter((s) => !isTradingViewSymbol(s) && isBinanceSymbol(s));
      const ctSyms = allSyms.filter(
        (s) => !isTradingViewSymbol(s) && !isBinanceSymbol(s) && getCtraderStatus().configured
      );
      if (binSyms.length === 0 && ctSyms.length === 0 && tvSyms.length === 0) return;

      try {
        const handlers = {
          onData: (symbol, quote) => {
            if (ws.readyState === 1 && st.quoteGen === myGen) {
              ws.send(JSON.stringify({ type: 'quote', symbol, quote }));
            }
          },
          onError: (err) => {
            if (ws.readyState === 1 && st.quoteGen === myGen) {
              ws.send(JSON.stringify({ type: 'error', message: err?.message || 'Quote stream error' }));
            }
          },
        };
        const settled = await Promise.allSettled([
          binSyms.length > 0 ? watchBinanceQuotes(binSyms, handlers) : Promise.resolve(null),
          ctSyms.length > 0 ? watchCtraderQuotes(ctSyms, handlers) : Promise.resolve(null),
          tvSyms.length > 0 ? watchTradingViewQuotes(tvSyms, handlers) : Promise.resolve(null),
        ]);
        const activeHandles = [];
        let firstErr = null;
        for (const r of settled) {
          if (r.status === 'fulfilled' && r.value) activeHandles.push(r.value);
          else if (r.status === 'rejected' && !firstErr) firstErr = r.reason;
        }
        const combined = {
          async stop() {
            await Promise.allSettled(activeHandles.map((h) => h.stop()));
          },
        };
        if (ws.readyState !== 1 || st.quoteGen !== myGen) {
          await combined.stop().catch(() => {});
          return;
        }
        if (activeHandles.length === 0) {
          if (firstErr) {
            ws.send(JSON.stringify({ type: 'error', message: firstErr?.message || 'Failed to start quote stream' }));
          }
          return;
        }
        st.quoteWatcher = combined;
      } catch (err) {
        if (ws.readyState === 1 && st.quoteGen === myGen) {
          ws.send(JSON.stringify({ type: 'error', message: err?.message || 'Failed to start quote stream' }));
        }
      }
      return;
    }

    if (msg.type === 'unsub_quote') {
      await stopQuoteWatcher(ws);
    }
  });

  ws.on('close', () => {
    const st = clientState.get(ws);
    if (!st) return;
    for (const key of [...st.candleKeys]) {
      unsubscribeCandle(ws, key);
    }
    void stopQuoteWatcher(ws);
  });
});

server.on('upgrade', (req, socket, head) => {
  const parsed = parseRequestUrl(req);
  if (parsed.pathname === '/ws/market' || parsed.pathname === '/ws/tv') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Market Bridge] Listening on http://0.0.0.0:${PORT} (Binance primary + cTrader Open API)`);
  void startAlertEngine().catch((err) => {
    console.error('[AlertEngine] 启动失败:', err?.message || err);
  });
});
