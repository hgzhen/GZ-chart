import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_COOKIE_NAME = 'gz_session';
const LEGACY_SESSION_COOKIE_NAME = 'dm_session';
const SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_ATTEMPTS = 15;
const USERNAME_RE = /^[\p{L}\p{N}_-]{2,24}$/u;
const BEARER_TOKEN_RE = /^Bearer\s+(gzpat_([a-f0-9]{8})_([a-f0-9]{64}))$/i;

const AVATAR_PALETTE = [
  '#2962ff',
  '#089981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#ef4444',
  '#10b981',
];

const authRateMap = new Map(); // ip -> number[]
let cachedSessionSecret = null;

export function getDataDir() {
  const envDir = process.env.GZCHART_DATA_DIR || process.env.DMCHARTS_DATA_DIR;
  const dir = envDir
    ? path.resolve(envDir)
    : path.resolve(__dirname, '.data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getUsersDir() {
  const dir = path.join(getDataDir(), 'users');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSessionSecret() {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  if (cachedSessionSecret) return cachedSessionSecret;

  const keyFile = path.join(getDataDir(), 'session_secret.key');
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return cachedSessionSecret;
      }
    }
  } catch {
    // regenerate below if unreadable
  }

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    const tmpPath = `${keyFile}.tmp`;
    fs.writeFileSync(tmpPath, generated, { mode: 0o600 });
    fs.renameSync(tmpPath, keyFile);
    try {
      fs.chmodSync(keyFile, 0o600);
    } catch {
      // ignore chmod failures on Windows
    }
  } catch {
    // still usable in memory for current process
  }
  cachedSessionSecret = generated;
  return cachedSessionSecret;
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function computeUid(username) {
  const normalized = String(username || '').trim().toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 32);
}

export function findUsernameByUid(uid) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const userFile = path.join(getUsersDir(), `${cleanUid}.json`);
  if (!fs.existsSync(userFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    return typeof parsed?.username === 'string' && parsed.username ? parsed.username : null;
  } catch {
    return null;
  }
}

function pickAvatarColor(uid) {
  const byte = parseInt(uid.slice(0, 2), 16) || 0;
  return AVATAR_PALETTE[byte % AVATAR_PALETTE.length];
}

function scryptAsync(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString('hex'));
    });
  });
}

function signSessionPayload(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest();
  let actualSig;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(actualSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      !/^[a-f0-9]{32}$/.test(parsed.uid) ||
      typeof parsed.username !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      id: parsed.uid,
      username: parsed.username,
      avatarColor: typeof parsed.avatarColor === 'string' ? parsed.avatarColor : pickAvatarColor(parsed.uid),
    };
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function hashApiToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function getBearerToken(req) {
  const authHeader = req?.headers?.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const m = BEARER_TOKEN_RE.exec(authHeader.trim());
  if (!m) return null;
  return {
    token: m[1],
    uidPrefix: m[2].toLowerCase(),
  };
}

function getCookieSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME] || cookies[LEGACY_SESSION_COOKIE_NAME];
  const user = verifySessionToken(token);
  if (!user) return null;
  const userFile = path.join(getUsersDir(), `${user.id}.json`);
  if (!fs.existsSync(userFile)) return null;
  return { ...user, authMethod: 'cookie' };
}

function getBearerSessionUser(req) {
  const parsed = getBearerToken(req);
  if (!parsed) return null;
  const usersDir = getUsersDir();
  let files;
  try {
    files = fs.readdirSync(usersDir);
  } catch {
    return null;
  }
  const actualHashHex = hashApiToken(parsed.token);
  const actualBuf = Buffer.from(actualHashHex, 'hex');

  for (const file of files) {
    if (!file.startsWith(parsed.uidPrefix) || !file.endsWith('.json')) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(usersDir, file), 'utf8'));
      if (!record || typeof record.apiTokenHash !== 'string' || !record.apiTokenHash) continue;
      const expectedBuf = Buffer.from(record.apiTokenHash, 'hex');
      if (expectedBuf.length !== actualBuf.length) continue;
      if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) continue;
      return {
        id: record.id,
        username: record.username,
        avatarColor: record.avatarColor || pickAvatarColor(record.id),
        authMethod: 'bearer',
      };
    } catch {
      // ignore corrupted user record
    }
  }
  return null;
}

export function getSessionUser(req) {
  return getCookieSessionUser(req) ?? getBearerSessionUser(req);
}

export function isBearerAuth(req) {
  return Boolean(getBearerSessionUser(req));
}

export function hasCsrfHeader(req) {
  const headerVal = req.headers['x-gz-requested-with'] || req.headers['x-dm-requested-with'] || '';
  return String(headerVal) === '1';
}

function isHttpsRequest(req) {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return xfProto === 'https' || Boolean(req.socket?.encrypted);
}

function buildSessionCookie(token, maxAgeSec, isSecure, cookieName = SESSION_COOKIE_NAME) {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function sendAuthJson(res, status, data, setCookieHeader = null) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (setCookieHeader) {
    headers['Set-Cookie'] = setCookieHeader;
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function getClientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket?.remoteAddress || 'unknown';
}

function checkAuthRateLimit(ip) {
  const now = Date.now();
  const prev = authRateMap.get(ip) || [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_ATTEMPTS) {
    authRateMap.set(ip, recent);
    return false;
  }
  recent.push(now);
  if (authRateMap.size > 500) {
    const oldestKey = authRateMap.keys().next().value;
    if (oldestKey !== undefined) authRateMap.delete(oldestKey);
  }
  authRateMap.set(ip, recent);
  return true;
}

function issueUserCookie(req, record) {
  const nowSec = Math.floor(Date.now() / 1000);
  const token = signSessionPayload({
    uid: record.id,
    username: record.username,
    avatarColor: record.avatarColor,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  });
  return buildSessionCookie(token, SESSION_TTL_SEC, isHttpsRequest(req));
}

export async function handleAuthRoute(req, res, pathname, readJsonBody) {
  if (pathname === '/api/auth/me' && req.method === 'GET') {
    const user = getSessionUser(req);
    sendAuthJson(res, 200, {
      user: user ? { id: user.id, username: user.username, avatarColor: user.avatarColor } : null,
    });
    return true;
  }

  if (pathname === '/api/auth/api-token') {
    const cookieUser = getCookieSessionUser(req);
    if (!cookieUser) {
      sendAuthJson(res, 401, { error: '请先在网页登录账号后再管理 Agent API Token' });
      return true;
    }
    const userFile = path.join(getUsersDir(), `${cookieUser.id}.json`);
    let record;
    try {
      record = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    } catch {
      sendAuthJson(res, 404, { error: '用户数据不存在' });
      return true;
    }

    if (req.method === 'GET') {
      sendAuthJson(res, 200, {
        configured: Boolean(record.apiTokenHash),
        prefix: record.apiTokenPrefix || null,
        createdAt: Number(record.apiTokenCreatedAt || 0) || null,
      });
      return true;
    }

    if (!hasCsrfHeader(req)) {
      sendAuthJson(res, 403, { error: 'Forbidden' });
      return true;
    }

    if (req.method === 'POST') {
      const rawToken = `gzpat_${cookieUser.id.slice(0, 8)}_${crypto.randomBytes(32).toString('hex')}`;
      const createdAt = Date.now();
      const prefix = `${rawToken.slice(0, 19)}...`;
      record.apiTokenHash = hashApiToken(rawToken);
      record.apiTokenPrefix = prefix;
      record.apiTokenCreatedAt = createdAt;
      writeJsonAtomic(userFile, record);
      sendAuthJson(res, 200, {
        ok: true,
        token: rawToken,
        prefix,
        createdAt,
      });
      return true;
    }

    if (req.method === 'DELETE') {
      delete record.apiTokenHash;
      delete record.apiTokenPrefix;
      delete record.apiTokenCreatedAt;
      writeJsonAtomic(userFile, record);
      sendAuthJson(res, 200, { ok: true, configured: false });
      return true;
    }
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    if (!hasCsrfHeader(req)) {
      sendAuthJson(res, 403, { error: 'Forbidden' });
      return true;
    }
    const isSecure = isHttpsRequest(req);
    const cleared = [
      buildSessionCookie('', 0, isSecure, SESSION_COOKIE_NAME),
      buildSessionCookie('', 0, isSecure, LEGACY_SESSION_COOKIE_NAME),
    ];
    sendAuthJson(res, 200, { ok: true }, cleared);
    return true;
  }

  if (pathname === '/api/auth/register' && req.method === 'POST') {
    if (!hasCsrfHeader(req)) {
      sendAuthJson(res, 403, { error: 'Forbidden' });
      return true;
    }
    if (!checkAuthRateLimit(getClientIp(req))) {
      sendAuthJson(res, 429, { error: '请求过于频繁，请 1 分钟后再试' });
      return true;
    }

    const body = await readJsonBody(req, 32 * 1024);
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');

    if (!USERNAME_RE.test(username)) {
      sendAuthJson(res, 400, { error: '用户名需为 2~24 位中英文、数字、下划线或短横线' });
      return true;
    }
    if (password.length < 6 || password.length > 128) {
      sendAuthJson(res, 400, { error: '密码长度需在 6~128 位之间' });
      return true;
    }

    const uid = computeUid(username);
    const userFile = path.join(getUsersDir(), `${uid}.json`);
    if (fs.existsSync(userFile)) {
      sendAuthJson(res, 409, { error: '该用户名已被注册' });
      return true;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = await scryptAsync(password, salt);
    const now = Date.now();
    const record = {
      id: uid,
      username,
      normalizedUsername: username.toLowerCase(),
      avatarColor: pickAvatarColor(uid),
      passwordSalt: salt,
      passwordHash,
      createdAt: now,
      lastLoginAt: now,
    };
    writeJsonAtomic(userFile, record);

    const cookie = issueUserCookie(req, record);
    sendAuthJson(
      res,
      201,
      {
        user: {
          id: record.id,
          username: record.username,
          avatarColor: record.avatarColor,
        },
      },
      cookie
    );
    return true;
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    if (!hasCsrfHeader(req)) {
      sendAuthJson(res, 403, { error: 'Forbidden' });
      return true;
    }
    if (!checkAuthRateLimit(getClientIp(req))) {
      sendAuthJson(res, 429, { error: '登录尝试过于频繁，请 1 分钟后再试' });
      return true;
    }

    const body = await readJsonBody(req, 32 * 1024);
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');
    if (!username || !password) {
      sendAuthJson(res, 400, { error: '请输入用户名和密码' });
      return true;
    }

    const uid = computeUid(username);
    const userFile = path.join(getUsersDir(), `${uid}.json`);
    if (!fs.existsSync(userFile)) {
      sendAuthJson(res, 401, { error: '用户名或密码错误' });
      return true;
    }

    let record;
    try {
      record = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    } catch {
      sendAuthJson(res, 401, { error: '用户名或密码错误' });
      return true;
    }

    const computedHex = await scryptAsync(password, String(record.passwordSalt || ''));
    const expectedBuf = Buffer.from(String(record.passwordHash || ''), 'hex');
    const computedBuf = Buffer.from(computedHex, 'hex');
    if (
      expectedBuf.length === 0 ||
      expectedBuf.length !== computedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, computedBuf)
    ) {
      sendAuthJson(res, 401, { error: '用户名或密码错误' });
      return true;
    }

    record.lastLoginAt = Date.now();
    try {
      writeJsonAtomic(userFile, record);
    } catch {
      // ignore non-fatal lastLoginAt write errors
    }

    const cookie = issueUserCookie(req, record);
    sendAuthJson(
      res,
      200,
      {
        user: {
          id: record.id,
          username: record.username,
          avatarColor: record.avatarColor || pickAvatarColor(record.id),
        },
      },
      cookie
    );
    return true;
  }

  sendAuthJson(res, 404, { error: 'Unknown auth endpoint' });
  return true;
}
