import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadEnvFile } from './env.mjs';
import { initProviderRegistry, providerRegistry } from './providers/registry.mjs';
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
const CACHE_ROOT = path.join(__dirname, '.cache');
const DOWNLOADS_DIR = path.resolve(
  process.env.DESKTOP_DOWNLOADS_DIR || path.join(__dirname, '.downloads')
);
const LOCAL_RELEASES_DIR = path.join(ROOT_DIR, 'desktop-client', 'releases');
const ALLOWED_INSTALLER_EXTS = new Set(['.exe', '.msi', '.zip', '.dmg', '.appimage']);
const DEFAULT_DESKTOP_GITHUB_RELEASES_URL =
  'https://github.com/hgzhen/GZ-chart/tree/main/desktop-client/releases';
const DEFAULT_DESKTOP_GITHUB_FILE_URL =
  'https://github.com/hgzhen/GZ-chart/raw/main/desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe';
const PORT = Number(process.env.PORT || 3001);

loadEnvFile(ROOT_DIR);

function parseInstallerVersion(fileName, fallbackDir = '') {
  const m = String(fileName || '').match(/(\d+\.\d+\.\d+)/);
  if (m) return `V${m[1]}`;
  const d = String(fallbackDir || '').match(/^(V?\d+(?:\.\d+)*)$/i);
  if (d) return d[1].toUpperCase().startsWith('V') ? d[1].toUpperCase() : `V${d[1]}`;
  return 'V1.04';
}

function findHostedInstaller() {
  try {
    if (fs.existsSync(DOWNLOADS_DIR) && fs.statSync(DOWNLOADS_DIR).isDirectory()) {
      const files = fs
        .readdirSync(DOWNLOADS_DIR)
        .filter((f) => !f.startsWith('.') && (f.toLowerCase().endsWith('.exe') || f.toLowerCase().endsWith('.msi')))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      if (files.length > 0) {
        const fileName = files[0];
        const filePath = path.join(DOWNLOADS_DIR, fileName);
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          return {
            filePath,
            fileName,
            fileSizeBytes: stat.size,
            version: parseInstallerVersion(fileName),
          };
        }
      }
    }
  } catch {
    // ignore unreadable downloads dir
  }

  try {
    if (fs.existsSync(LOCAL_RELEASES_DIR) && fs.statSync(LOCAL_RELEASES_DIR).isDirectory()) {
      const dirs = fs
        .readdirSync(LOCAL_RELEASES_DIR)
        .filter((d) => /^v?\d+/i.test(d))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const dir of dirs) {
        const fullDir = path.join(LOCAL_RELEASES_DIR, dir);
        if (!fs.statSync(fullDir).isDirectory()) continue;
        const files = fs
          .readdirSync(fullDir)
          .filter((f) => !f.startsWith('.') && (f.toLowerCase().endsWith('.exe') || f.toLowerCase().endsWith('.msi')))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        if (files.length > 0) {
          const fileName = files[0];
          const filePath = path.join(fullDir, fileName);
          const stat = fs.statSync(filePath);
          if (stat.isFile()) {
            return {
              filePath,
              fileName,
              fileSizeBytes: stat.size,
              version: parseInstallerVersion(fileName, dir),
            };
          }
        }
      }
    }
  } catch {
    // ignore unreadable releases dir
  }

  return null;
}

function getDesktopDownloadMeta() {
  const rawUrl = (process.env.DESKTOP_DOWNLOAD_URL || '').trim();
  if (rawUrl.toLowerCase() === 'off' || rawUrl.toLowerCase() === 'false') {
    return { enabled: false };
  }
  const githubUrl = (process.env.DESKTOP_GITHUB_RELEASES_URL || DEFAULT_DESKTOP_GITHUB_RELEASES_URL).trim();
  const envVersion = (process.env.DESKTOP_APP_VERSION || '').trim();
  const hosted = findHostedInstaller();

  if (rawUrl) {
    return {
      enabled: true,
      version: envVersion || hosted?.version || 'V1.04',
      platform: 'Windows 10/11 (x64)',
      fileName: hosted?.fileName || 'GZchart_1.0.4_x64-setup.exe',
      fileSizeBytes: hosted?.fileSizeBytes ?? null,
      downloadUrl: rawUrl,
      source: 'custom',
      githubUrl,
    };
  }

  if (hosted) {
    return {
      enabled: true,
      version: envVersion || hosted.version,
      platform: 'Windows 10/11 (x64)',
      fileName: hosted.fileName,
      fileSizeBytes: hosted.fileSizeBytes,
      downloadUrl: `/downloads/${encodeURIComponent(hosted.fileName)}`,
      source: 'self-hosted',
      githubUrl,
    };
  }

  return {
    enabled: true,
    version: envVersion || 'V1.04',
    platform: 'Windows 10/11 (x64)',
    fileName: 'GZchart_1.0.4_x64-setup.exe',
    fileSizeBytes: null,
    downloadUrl: DEFAULT_DESKTOP_GITHUB_FILE_URL,
    source: 'github',
    githubUrl,
  };
}
await initProviderRegistry({ rootDir: ROOT_DIR, serverDir: __dirname, cacheRoot: CACHE_ROOT });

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

function providerStateKey() {
  return providerRegistry
    .getProviders()
    .map((p) => `${p.id}:${providerRegistry.isProviderConfigured(p) ? 1 : 0}`)
    .join(',');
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
          const quoteMap = await providerRegistry.getQuotesForSymbols([sym]);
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

    if (pathname === '/api/app/download-info' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      });
      res.end(JSON.stringify(getDesktopDownloadMeta()));
      return;
    }

    if (pathname.startsWith('/downloads/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const rawName = pathname.slice('/downloads/'.length);
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        sendJson(res, 400, { error: 'Invalid filename' });
        return;
      }
      if (
        !decodedName ||
        decodedName.includes('/') ||
        decodedName.includes('\\') ||
        decodedName.includes('..') ||
        decodedName.startsWith('.')
      ) {
        sendJson(res, 400, { error: 'Invalid filename' });
        return;
      }
      const ext = path.extname(decodedName).toLowerCase();
      if (!ALLOWED_INSTALLER_EXTS.has(ext)) {
        sendJson(res, 404, { error: 'Installer not found' });
        return;
      }

      let targetPath = null;
      const hosted = findHostedInstaller();
      if (hosted && hosted.fileName === decodedName) {
        targetPath = hosted.filePath;
      } else {
        const candidate = path.resolve(DOWNLOADS_DIR, decodedName);
        if (
          candidate.startsWith(DOWNLOADS_DIR + path.sep) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          targetPath = candidate;
        }
      }

      if (!targetPath) {
        sendJson(res, 404, { error: 'Installer not found' });
        return;
      }

      const stat = fs.statSync(targetPath);
      const safeHeaderName = path.basename(targetPath).replace(/["\r\n]/g, '');
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(stat.size),
        'Content-Disposition': `attachment; filename="${safeHeaderName}"`,
        'Cache-Control': 'public, max-age=300',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(targetPath).pipe(res);
      return;
    }

    if (route === '/api/providers' && req.method === 'GET') {
      sendJson(res, 200, providerRegistry.getPublicProvidersMeta());
      return;
    }

    if (route === '/api/health') {
      const statuses = providerRegistry.getAllStatuses();
      const active = providerRegistry.getActiveProviders();
      sendJson(res, 200, {
        ok: true,
        time: Date.now(),
        primarySource: active[0]?.id || 'none',
        providers: statuses,
        ...(statuses.binance?.rateLimit ? { binanceRateLimit: statuses.binance.rateLimit } : {}),
        alerts: getAlertEnginePublicHealth(),
      });
      return;
    }

    if (route === '/api/catalog') {
      const market = (parsed.searchParams.get('market') || parsed.searchParams.get('source') || 'all')
        .trim()
        .toLowerCase();
      const category = (parsed.searchParams.get('category') || 'all').trim().toLowerCase();
      const result = await providerRegistry.getCatalogAll({ market, category });
      sendJson(res, 200, result);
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
      const key = `${providerStateKey()}|${market}|${category}|${q.toLowerCase()}|${limit}`;
      let payload = getCached(searchCache, key, 60_000);
      if (!payload) {
        payload = await providerRegistry.searchAll({ q, market, category, limit });
        setCached(searchCache, key, payload, 250);
      }
      sendJson(res, 200, {
        items: payload.items,
        categoryCounts: payload.categoryCounts,
        total: payload.items.length,
        source: payload.source,
      });
      return;
    }

    if (route === '/api/info') {
      const symbol = (parsed.searchParams.get('symbol') || '').trim();
      if (!symbol) {
        sendJson(res, 400, { error: 'Missing symbol' });
        return;
      }
      const provider = await providerRegistry.resolveProviderAsync(symbol);
      if (!provider) {
        sendJson(res, 503, { error: 'No market data provider available for symbol' });
        return;
      }
      const key = `${provider.id}|${symbol.toUpperCase()}`;
      let info = getCached(infoCache, key, 10 * 60_000);
      if (!info) {
        info = await provider.getSymbolInfo(symbol);
        if (info) setCached(infoCache, key, info, 300);
      }
      sendJson(res, 200, { info, source: provider.id });
      return;
    }

    if (route === '/api/depth') {
      const symbol = (parsed.searchParams.get('symbol') || '').trim();
      const limit = Number(parsed.searchParams.get('limit') || 10);
      if (!symbol) {
        sendJson(res, 400, { error: 'Missing symbol' });
        return;
      }
      const provider = await providerRegistry.resolveProviderAsync(symbol);
      if (!provider || typeof provider.getDepth !== 'function') {
        sendJson(res, 503, { error: 'Orderbook depth is not available for this market provider' });
        return;
      }
      const depth = await provider.getDepth(symbol, Number.isFinite(limit) ? limit : 10);
      sendJson(res, 200, { ...depth, source: provider.id });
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

      const provider = await providerRegistry.resolveProviderAsync(symbol);
      if (!provider) {
        sendJson(res, 503, { error: 'No market data provider available for symbol' });
        return;
      }
      if (!providerRegistry.isProviderConfigured(provider)) {
        sendJson(res, 503, {
          error: `Provider "${provider.name}" is not configured.`,
          source: provider.id,
        });
        return;
      }

      const result = await provider.getCandles({
        symbol,
        timeframe,
        fromMs: fromSec !== null ? fromSec * 1000 : undefined,
        toMs: toSec !== null ? toSec * 1000 : undefined,
        count: reqCount,
      });
      sendJson(res, 200, {
        bars: result.bars,
        source: result.source || provider.id,
        ...(result.market ? { market: result.market } : {}),
        symbol: result.symbol || symbol,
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
        sendJson(res, 200, { quotes: {}, source: 'none' });
        return;
      }

      const utcDayKey = Math.floor(Date.now() / 86_400_000);
      const cacheKey = `${utcDayKey}|${providerStateKey()}|${symbols.join(',')}`;
      let quotes = getCached(quotesCache, cacheKey, 1_500);
      if (!quotes) {
        quotes = await providerRegistry.getQuotesForSymbols(symbols);
        setCached(quotesCache, cacheKey, quotes, 100);
      }
      sendJson(res, 200, { quotes, source: 'mixed' });
      return;
    }

    // Allow loaded providers to serve custom routes (e.g. OAuth callbacks / provider status)
    if (pathname.startsWith('/api/')) {
      const handled = await providerRegistry.handleProviderRoute(req, res, pathname, parsed, {
        sendJson,
      });
      if (handled) return;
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
          error: err.message || 'Upstream rate limit cooldown',
          rateLimited: true,
          status: err.status || 429,
          market: err.market || 'um',
          retryAfterSec: retrySec,
          blockedUntil: err.blockedUntil || Date.now() + retrySec * 1000,
        })
      );
      return;
    }
    if (typeof err?.status === 'number' && err.status >= 400 && err.status < 600) {
      sendJson(res, err.status, { error: err.message || 'Request failed' });
      return;
    }
    sendJson(res, 502, { error: err?.message || 'Market bridge error' });
  }
});

// WebSocket multiplexing for /ws/market and /ws/tv
const wss = new WebSocketServer({ noServer: true });
const candleRooms = new Map(); // key: `${symbol}|${timeframe}` -> { clients, watcher, starting, symbol, timeframe, lastBar }
const clientState = new WeakMap(); // ws -> { candleKeys: Set<string>, quoteWatcher, quoteGen }

async function ensureCandleWatcher(key, symbol, timeframe) {
  const provider = await providerRegistry.resolveProviderAsync(symbol);
  if (!provider || !providerRegistry.isProviderConfigured(provider)) return;
  const room = candleRooms.get(key);
  if (!room || room.watcher || room.starting) return;
  room.starting = true;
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
        console.warn(`[${provider.name} WS] candle watcher error (${key}):`, err?.message || err);
      },
    };
    const watcher = await provider.watchCandle(symbol, timeframe, handlers);
    if (!candleRooms.has(key) || room.clients.size === 0) {
      await watcher.stop().catch(() => {});
    } else {
      room.watcher = watcher;
    }
  } catch (err) {
    console.warn(`[${provider.name} WS] failed to start candle watcher (${key}):`, err?.message || err);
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

      const buckets = new Map();
      for (const sym of allSyms) {
        const provider = providerRegistry.resolveProviderSync(sym) || providerRegistry.getFallbackProvider();
        if (!provider || !providerRegistry.isProviderConfigured(provider)) continue;
        let list = buckets.get(provider);
        if (!list) {
          list = [];
          buckets.set(provider, list);
        }
        list.push(sym);
      }
      if (buckets.size === 0) return;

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
        const settled = await Promise.allSettled(
          [...buckets.entries()].map(([provider, syms]) => provider.watchQuotes(syms, handlers))
        );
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
  const loadedIds = providerRegistry.getProviders().map((p) => {
    const ok = providerRegistry.isProviderConfigured(p);
    return ok ? p.id : `${p.id}(unconfigured)`;
  });
  console.log(
    `[Market Bridge] Listening on http://0.0.0.0:${PORT} (providers: ${loadedIds.join(', ') || 'none'})`
  );
  void startAlertEngine().catch((err) => {
    console.error('[AlertEngine] 启动失败:', err?.message || err);
  });
});
