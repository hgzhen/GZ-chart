import fs from 'node:fs';
import path from 'node:path';
import { getDataDir, getSessionUser, hasCsrfHeader } from './auth.mjs';

const MAX_SYNC_BYTES = 5 * 1024 * 1024;

function getSyncDir() {
  const dir = path.join(getDataDir(), 'sync');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSyncPaths(uid) {
  const dir = getSyncDir();
  return {
    current: path.join(dir, `${uid}.json`),
    prev: path.join(dir, `${uid}.prev.json`),
  };
}

function readSyncFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSyncAtomic(uid, nextRecord) {
  const { current, prev } = getSyncPaths(uid);
  if (fs.existsSync(current)) {
    try {
      const prevTmp = `${prev}.${process.pid}.${Date.now()}.tmp`;
      fs.copyFileSync(current, prevTmp);
      fs.renameSync(prevTmp, prev);
    } catch {
      // best-effort backup of previous revision
    }
  }
  const curTmp = `${current}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(curTmp, JSON.stringify(nextRecord), 'utf8');
  fs.renameSync(curTmp, current);
}

function sendSyncJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

export async function handleSyncRoute(req, res, pathname, readJsonBody) {
  const user = getSessionUser(req);
  if (!user) {
    sendSyncJson(res, 401, { error: '未登录或会话已过期' });
    return true;
  }

  const { current: currentPath } = getSyncPaths(user.id);

  if (pathname === '/api/sync/meta' && req.method === 'GET') {
    const current = readSyncFile(currentPath);
    if (!current) {
      sendSyncJson(res, 200, {
        exists: false,
        revision: 0,
        updatedAt: 0,
        deviceId: null,
        clientHash: null,
      });
      return true;
    }
    sendSyncJson(res, 200, {
      exists: true,
      revision: Number(current.revision || 0),
      updatedAt: Number(current.updatedAt || 0),
      deviceId: current.deviceId || null,
      clientHash: current.clientHash || null,
    });
    return true;
  }

  if (pathname === '/api/sync/state' && req.method === 'GET') {
    const current = readSyncFile(currentPath);
    if (!current || !current.state) {
      sendSyncJson(res, 200, {
        exists: false,
        revision: 0,
        updatedAt: 0,
        deviceId: null,
        clientHash: null,
        state: null,
      });
      return true;
    }
    sendSyncJson(res, 200, {
      exists: true,
      revision: Number(current.revision || 0),
      updatedAt: Number(current.updatedAt || 0),
      deviceId: current.deviceId || null,
      clientHash: current.clientHash || null,
      state: current.state,
    });
    return true;
  }

  if (pathname === '/api/sync/state' && req.method === 'PUT') {
    if (!hasCsrfHeader(req)) {
      sendSyncJson(res, 403, { error: 'Forbidden' });
      return true;
    }

    const body = await readJsonBody(req, MAX_SYNC_BYTES);
    const state = body?.state;
    if (
      !state ||
      typeof state !== 'object' ||
      !state.storage ||
      typeof state.storage !== 'object'
    ) {
      sendSyncJson(res, 400, { error: '无效的同步数据结构' });
      return true;
    }

    const baseRevision = Number(body?.baseRevision || 0);
    const force = Boolean(body?.force);
    const deviceId = String(body?.deviceId || '').slice(0, 80) || null;
    const clientHash = String(body?.clientHash || '').slice(0, 80) || null;

    const current = readSyncFile(currentPath);
    const currentRev = Number(current?.revision || 0);

    if (
      !force &&
      current &&
      currentRev > 0 &&
      baseRevision !== currentRev &&
      (!deviceId || current.deviceId !== deviceId)
    ) {
      sendSyncJson(res, 409, {
        error: 'conflict',
        serverRevision: currentRev,
        serverUpdatedAt: Number(current.updatedAt || 0),
        serverDeviceId: current.deviceId || null,
      });
      return true;
    }

    const nextRevision = currentRev + 1;
    const updatedAt = Date.now();
    const nextRecord = {
      uid: user.id,
      revision: nextRevision,
      updatedAt,
      deviceId,
      clientHash,
      state,
    };
    writeSyncAtomic(user.id, nextRecord);

    sendSyncJson(res, 200, {
      ok: true,
      revision: nextRevision,
      updatedAt,
    });
    return true;
  }

  sendSyncJson(res, 404, { error: 'Unknown sync endpoint' });
  return true;
}
