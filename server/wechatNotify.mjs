import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDataDir } from './auth.mjs';

const WECHAT_API_BASE = 'https://api.weixin.qq.com/cgi-bin';
const TOKEN_REFRESH_MARGIN_MS = 300_000;
const REQUEST_TIMEOUT_MS = 12_000;
const RETRY_DELAYS_MS = [1500, 4000];
const MAX_RECENT_PUSHES = 20;
const TOKEN_EXPIRED_ERRCODES = new Set([40001, 42001, 40014]);

let tokenCache = null; // { appIdHash, accessToken, expiresAt }
let refreshPromise = null;
const recentPushes = [];
let lastPushAt = 0;
let lastError = null;

function hashAppId(appId) {
  return crypto.createHash('sha256').update(String(appId || '')).digest('hex').slice(0, 16);
}

function getTokenFilePath() {
  return path.join(getDataDir(), 'wechat-token.json');
}

export function resetWechatTokenCacheForTests() {
  tokenCache = null;
  refreshPromise = null;
  recentPushes.length = 0;
  lastPushAt = 0;
  lastError = null;
}

export function maskSecretValue(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}***${s.slice(-4)}`;
}

export function getWechatConfig() {
  const appId = String(process.env.WECHAT_APP_ID || '').trim();
  const appSecret = String(process.env.WECHAT_APP_SECRET || '').trim();
  const openIds = String(process.env.WECHAT_OPEN_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const templateId = String(process.env.WECHAT_TEMPLATE_ID || '').trim();
  const appBaseUrl = String(process.env.APP_BASE_URL || 'https://chart.154034.xyz')
    .trim()
    .replace(/\/+$/, '');

  return {
    appId,
    appSecret,
    openIds,
    templateId,
    appBaseUrl: appBaseUrl || 'https://chart.154034.xyz',
    configured: Boolean(appId && appSecret),
    pushReady: Boolean(appId && appSecret && openIds.length > 0 && templateId),
  };
}

function readDiskTokenCache(expectedAppIdHash) {
  const filePath = getTokenFilePath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (
      parsed &&
      parsed.appIdHash === expectedAppIdHash &&
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken &&
      Number.isFinite(Number(parsed.expiresAt))
    ) {
      return {
        appIdHash: parsed.appIdHash,
        accessToken: parsed.accessToken,
        expiresAt: Number(parsed.expiresAt),
      };
    }
  } catch {
    // ignore corrupt token cache file
  }
  return null;
}

function writeDiskTokenCache(record) {
  const filePath = getTokenFilePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore chmod failures on Windows
    }
  } catch {
    // non-fatal if disk write fails; memory cache remains valid
  }
}

function clearTokenCache() {
  tokenCache = null;
  const filePath = getTokenFilePath();
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}

function isTokenUsable(entry, expectedAppIdHash) {
  return (
    Boolean(entry) &&
    entry.appIdHash === expectedAppIdHash &&
    typeof entry.accessToken === 'string' &&
    entry.accessToken.length > 0 &&
    Date.now() < entry.expiresAt - TOKEN_REFRESH_MARGIN_MS
  );
}

async function fetchJsonWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, rawText: text };
  } finally {
    clearTimeout(timer);
  }
}

export async function getAccessToken({ forceRefresh = false } = {}) {
  const cfg = getWechatConfig();
  if (!cfg.configured) {
    throw new Error('未配置 WECHAT_APP_ID 或 WECHAT_APP_SECRET');
  }

  const appIdHash = hashAppId(cfg.appId);
  if (!forceRefresh) {
    if (isTokenUsable(tokenCache, appIdHash)) {
      return tokenCache.accessToken;
    }
    const diskEntry = readDiskTokenCache(appIdHash);
    if (isTokenUsable(diskEntry, appIdHash)) {
      tokenCache = diskEntry;
      return diskEntry.accessToken;
    }
  }

  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const tokenUrl =
        `${WECHAT_API_BASE}/token?grant_type=client_credential` +
        `&appid=${encodeURIComponent(cfg.appId)}` +
        `&secret=${encodeURIComponent(cfg.appSecret)}`;
      const { ok, status, json } = await fetchJsonWithTimeout(tokenUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      if (!ok) {
        throw new Error(`微信 access_token HTTP ${status}`);
      }
      if (!json || typeof json !== 'object') {
        throw new Error('微信 access_token 返回了非 JSON 响应');
      }
      if (json.errcode && Number(json.errcode) !== 0) {
        throw new Error(`微信 access_token 错误 (${json.errcode}): ${json.errmsg || '未知错误'}`);
      }
      if (typeof json.access_token !== 'string' || !json.access_token) {
        throw new Error('微信 access_token 响应缺少 token 字段');
      }

      const expiresInSec = Math.max(60, Number(json.expires_in || 7200));
      const record = {
        appIdHash,
        accessToken: json.access_token,
        expiresAt: Date.now() + expiresInSec * 1000,
      };
      tokenCache = record;
      writeDiskTokenCache(record);
      return record.accessToken;
    } catch (err) {
      lastError = {
        at: Date.now(),
        message: err?.message || String(err),
      };
      throw err;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function callWechatApi(fn) {
  let token = await getAccessToken();
  let res = await fn(token);
  if (res?.json && TOKEN_EXPIRED_ERRCODES.has(Number(res.json.errcode))) {
    clearTokenCache();
    token = await getAccessToken({ forceRefresh: true });
    res = await fn(token);
  }
  return res;
}

function recordPushOutcome(entry) {
  recentPushes.unshift(entry);
  if (recentPushes.length > MAX_RECENT_PUSHES) {
    recentPushes.length = MAX_RECENT_PUSHES;
  }
  lastPushAt = entry.at;
  if (!entry.ok && entry.error) {
    lastError = { at: entry.at, message: entry.error };
  } else if (entry.ok) {
    lastError = null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendToSingleOpenId({ openId, templateId, url, data, label }) {
  const payload = {
    touser: openId,
    template_id: templateId,
    ...(url ? { url } : {}),
    data,
  };

  let attempt = 0;
  while (true) {
    try {
      const res = await callWechatApi((token) =>
        fetchJsonWithTimeout(
          `${WECHAT_API_BASE}/message/template/send?access_token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(payload),
          }
        )
      );

      const errcode = Number(res?.json?.errcode ?? 0);
      const retryableHttp = res.status >= 500;
      const retryableCode = errcode === -1;

      if (res.ok && res.json && errcode === 0) {
        const entry = {
          at: Date.now(),
          ok: true,
          openId: maskSecretValue(openId),
          label: label || '',
          msgid: res.json.msgid ?? null,
        };
        recordPushOutcome(entry);
        return { ok: true, openId, msgid: res.json.msgid ?? null };
      }

      const errMsg = res?.json
        ? `WeChat errcode ${errcode}: ${res.json.errmsg || '发送失败'}`
        : `WeChat HTTP ${res.status}`;

      if ((retryableHttp || retryableCode) && attempt < RETRY_DELAYS_MS.length) {
        const delayMs = RETRY_DELAYS_MS[attempt];
        attempt += 1;
        await sleep(delayMs);
        continue;
      }

      console.error(`[WeChatNotify] 模板消息发送失败 (${maskSecretValue(openId)}): ${errMsg}`);
      recordPushOutcome({
        at: Date.now(),
        ok: false,
        openId: maskSecretValue(openId),
        label: label || '',
        error: errMsg,
      });
      return { ok: false, openId, errcode, error: errMsg };
    } catch (err) {
      const errMsg = err?.message || String(err);
      if (attempt < RETRY_DELAYS_MS.length) {
        const delayMs = RETRY_DELAYS_MS[attempt];
        attempt += 1;
        await sleep(delayMs);
        continue;
      }
      console.error(`[WeChatNotify] 模板消息请求异常 (${maskSecretValue(openId)}): ${errMsg}`);
      recordPushOutcome({
        at: Date.now(),
        ok: false,
        openId: maskSecretValue(openId),
        label: label || '',
        error: errMsg,
      });
      return { ok: false, openId, error: errMsg };
    }
  }
}

export async function sendWechatTemplateMessage({
  openIds,
  templateId,
  url,
  data,
  label,
}) {
  const cfg = getWechatConfig();
  if (!cfg.configured) {
    throw new Error('未配置 WECHAT_APP_ID 或 WECHAT_APP_SECRET');
  }
  const targetTemplateId = String(templateId || cfg.templateId || '').trim();
  if (!targetTemplateId) {
    throw new Error('未配置 WECHAT_TEMPLATE_ID');
  }
  const targetOpenIds = (Array.isArray(openIds) && openIds.length > 0 ? openIds : cfg.openIds)
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  if (targetOpenIds.length === 0) {
    throw new Error('未配置 WECHAT_OPEN_ID');
  }

  const results = [];
  for (const openId of targetOpenIds) {
    results.push(
      await sendToSingleOpenId({
        openId,
        templateId: targetTemplateId,
        url,
        data,
        label,
      })
    );
  }

  return {
    ok: results.some((r) => r.ok),
    allOk: results.every((r) => r.ok),
    results,
  };
}

export async function fetchWechatFollowers() {
  const cfg = getWechatConfig();
  if (!cfg.configured) {
    throw new Error('未配置 WECHAT_APP_ID 或 WECHAT_APP_SECRET');
  }

  const allOpenIds = [];
  let nextOpenId = '';
  let total = 0;

  for (let page = 0; page < 5; page += 1) {
    const res = await callWechatApi((token) => {
      const qs = nextOpenId ? `&next_openid=${encodeURIComponent(nextOpenId)}` : '';
      return fetchJsonWithTimeout(
        `${WECHAT_API_BASE}/user/get?access_token=${encodeURIComponent(token)}${qs}`,
        { method: 'GET', headers: { Accept: 'application/json' } }
      );
    });

    if (!res.ok || !res.json) {
      throw new Error(`获取关注用户列表失败 (HTTP ${res.status})`);
    }
    if (res.json.errcode && Number(res.json.errcode) !== 0) {
      throw new Error(`微信接口错误 (${res.json.errcode}): ${res.json.errmsg || '未知错误'}`);
    }

    total = Number(res.json.total || 0);
    const batch = Array.isArray(res.json?.data?.openid) ? res.json.data.openid : [];
    for (const id of batch) {
      if (typeof id === 'string' && id && !allOpenIds.includes(id)) {
        allOpenIds.push(id);
      }
    }

    const next = typeof res.json.next_openid === 'string' ? res.json.next_openid.trim() : '';
    if (!next || batch.length === 0 || allOpenIds.length >= total) {
      break;
    }
    nextOpenId = next;
  }

  const users = [];
  const detailLimit = Math.min(allOpenIds.length, 20);
  for (let i = 0; i < allOpenIds.length; i += 1) {
    const openId = allOpenIds[i];
    if (i >= detailLimit) {
      users.push({ openId });
      continue;
    }
    try {
      const infoRes = await callWechatApi((token) =>
        fetchJsonWithTimeout(
          `${WECHAT_API_BASE}/user/info?access_token=${encodeURIComponent(token)}` +
            `&openid=${encodeURIComponent(openId)}&lang=zh_CN`,
          { method: 'GET', headers: { Accept: 'application/json' } }
        )
      );
      if (infoRes.ok && infoRes.json && !infoRes.json.errcode) {
        users.push({
          openId,
          nickname: infoRes.json.nickname || '',
          subscribe: infoRes.json.subscribe,
          subscribeTime: infoRes.json.subscribe_time
            ? formatBeijingTime(Number(infoRes.json.subscribe_time) * 1000)
            : undefined,
        });
      } else {
        users.push({ openId });
      }
    } catch {
      users.push({ openId });
    }
  }

  return {
    total: total || allOpenIds.length,
    count: allOpenIds.length,
    openIds: allOpenIds,
    users,
  };
}

export function formatBeijingTime(ms = Date.now()) {
  const safeMs = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
  const bj = new Date(safeMs + 8 * 3600_000);
  const yyyy = bj.getUTCFullYear();
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  const ss = String(bj.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

export function getBeijingDateParts(ms = Date.now()) {
  const safeMs = Number.isFinite(Number(ms)) ? Number(ms) : Date.now();
  const bj = new Date(safeMs + 8 * 3600_000);
  const yyyy = bj.getUTCFullYear();
  const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mi = String(bj.getUTCMinutes()).padStart(2, '0');
  return {
    dateKey: `${yyyy}-${mm}-${dd}`,
    hhmm: `${hh}:${mi}`,
  };
}

export function buildChartJumpUrl(symbol, timeframe) {
  const cfg = getWechatConfig();
  if (!symbol) return cfg.appBaseUrl;
  const params = new URLSearchParams();
  params.set('symbol', String(symbol));
  if (timeframe) {
    params.set('tf', String(timeframe));
  }
  return `${cfg.appBaseUrl}/?${params.toString()}`;
}

export function buildPriceAlertTemplateData({
  symbolText,
  priceText,
  conditionText,
  timeText,
  remarkText,
}) {
  return {
    symbol: { value: String(symbolText || '') },
    price: { value: String(priceText || '') },
    condition: { value: String(conditionText || '') },
    time: { value: String(timeText || '') },
    remark: { value: String(remarkText || '') },
  };
}

export function getWechatStatus() {
  const cfg = getWechatConfig();
  const appIdHash = cfg.appId ? hashAppId(cfg.appId) : '';
  const memValid = cfg.configured && isTokenUsable(tokenCache, appIdHash);
  let expiresAt = memValid ? tokenCache.expiresAt : 0;
  if (!memValid && cfg.configured) {
    const disk = readDiskTokenCache(appIdHash);
    if (isTokenUsable(disk, appIdHash)) {
      expiresAt = disk.expiresAt;
    }
  }
  return {
    configured: cfg.configured,
    pushReady: cfg.pushReady,
    appIdMasked: maskSecretValue(cfg.appId),
    openIdCount: cfg.openIds.length,
    openIdsMasked: cfg.openIds.map((id) => maskSecretValue(id)),
    templateConfigured: Boolean(cfg.templateId),
    appBaseUrl: cfg.appBaseUrl,
    tokenCached: expiresAt > Date.now(),
    tokenExpiresAt: expiresAt || null,
    lastPushAt: lastPushAt || null,
    lastError,
    recentPushes: recentPushes.slice(0, 10),
  };
}
