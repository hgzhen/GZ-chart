import fs from 'node:fs';
import path from 'node:path';
import { getDataDir, getSessionUser, hasCsrfHeader } from './auth.mjs';

const MAX_SYNC_BYTES = 5 * 1024 * 1024;
const MAX_SSE_PER_USER = 12;
const SSE_HEARTBEAT_MS = 25_000;

/** @type {Map<string, Set<{ res: import('node:http').ServerResponse; cleanup: () => void }>>} */
const syncSubscribers = new Map();
/** @type {Set<(uid: string, state: any) => void>} */
const syncUpdateListeners = new Set();

export function onSyncStateUpdated(listener) {
  if (typeof listener === 'function') {
    syncUpdateListeners.add(listener);
  }
  return () => {
    syncUpdateListeners.delete(listener);
  };
}

function writeSseEvent(res, eventName, payloadObj) {
  if (!res || res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payloadObj)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcastSyncUpdate(uid, payloadObj) {
  const subs = syncSubscribers.get(uid);
  if (!subs || subs.size === 0) return;
  for (const sub of Array.from(subs)) {
    const ok = writeSseEvent(sub.res, 'sync_update', payloadObj);
    if (!ok) {
      sub.cleanup();
    }
  }
}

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

function isValidSyncRecord(parsed) {
  return Boolean(
    parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.state &&
      typeof parsed.state === 'object' &&
      !Array.isArray(parsed.state) &&
      parsed.state.storage &&
      typeof parsed.state.storage === 'object' &&
      !Array.isArray(parsed.state.storage)
  );
}

function readSyncFileStatus(filePath) {
  if (!fs.existsSync(filePath)) return { status: 'missing' };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!isValidSyncRecord(parsed)) {
      return { status: 'corrupt', error: 'Invalid sync record structure' };
    }
    return { status: 'ok', record: parsed };
  } catch (err) {
    return { status: 'corrupt', error: err?.message || 'Failed to parse sync file' };
  }
}

function readValidUserSyncFile(uid) {
  const { current: currentPath, prev: prevPath } = getSyncPaths(uid);
  const curRes = readSyncFileStatus(currentPath);
  if (curRes.status === 'ok') {
    return { status: 'ok', record: curRes.record, recoveredFromPrev: false };
  }
  const prevRes = readSyncFileStatus(prevPath);
  if (prevRes.status === 'ok') {
    if (curRes.status === 'corrupt') {
      console.warn(`[SyncStore] 主同步文件损坏，已从 .prev.json 恢复 uid=${uid}: ${curRes.error}`);
    }
    return { status: 'ok', record: prevRes.record, recoveredFromPrev: true };
  }
  if (curRes.status === 'missing' && prevRes.status === 'missing') {
    return { status: 'missing' };
  }
  return {
    status: 'corrupt',
    error: curRes.status === 'corrupt' ? curRes.error : prevRes.error,
  };
}

function writeSyncAtomic(uid, nextRecord) {
  const { current, prev } = getSyncPaths(uid);
  // Only rotate the previous backup when current is valid so a corrupt file never wipes prev.
  if (readSyncFileStatus(current).status === 'ok') {
    try {
      const prevTmp = `${prev}.${process.pid}.${Date.now()}.tmp`;
      fs.copyFileSync(current, prevTmp);
      fs.renameSync(prevTmp, prev);
    } catch {
      // best-effort backup of previous valid revision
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

  if (pathname === '/api/sync/events' && req.method === 'GET') {
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    let subs = syncSubscribers.get(user.id);
    if (!subs) {
      subs = new Set();
      syncSubscribers.set(user.id, subs);
    }
    while (subs.size >= MAX_SSE_PER_USER) {
      const oldest = subs.values().next().value;
      if (!oldest) break;
      oldest.cleanup();
      try {
        oldest.res.end();
      } catch {
        // ignore closed response
      }
    }

    let cleaned = false;
    let heartbeat = null;
    const entry = {
      res,
      cleanup: () => {
        if (cleaned) return;
        cleaned = true;
        if (heartbeat !== null) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        const curSet = syncSubscribers.get(user.id);
        if (curSet) {
          curSet.delete(entry);
          if (curSet.size === 0) {
            syncSubscribers.delete(user.id);
          }
        }
      },
    };
    subs.add(entry);

    const curRes = readValidUserSyncFile(user.id);
    if (curRes.status === 'missing') {
      writeSseEvent(res, 'sync_meta', {
        exists: false,
        revision: 0,
        updatedAt: 0,
        deviceId: null,
        clientHash: null,
      });
    } else if (curRes.status === 'ok') {
      const current = curRes.record;
      writeSseEvent(res, 'sync_meta', {
        exists: true,
        revision: Number(current.revision || 0),
        updatedAt: Number(current.updatedAt || 0),
        deviceId: current.deviceId || null,
        clientHash: current.clientHash || null,
      });
    } else {
      console.error(`[SyncStore] SSE sync_meta skipped due to corrupt sync files uid=${user.id}: ${curRes.error}`);
    }

    heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        entry.cleanup();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        entry.cleanup();
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref?.();

    req.on('close', entry.cleanup);
    res.on('close', entry.cleanup);
    return true;
  }

  if (pathname === '/api/sync/meta' && req.method === 'GET') {
    const loaded = readValidUserSyncFile(user.id);
    if (loaded.status === 'corrupt') {
      sendSyncJson(res, 500, {
        error: '云端同步文件损坏且无可用备份，已中止自动覆盖以保护数据',
      });
      return true;
    }
    if (loaded.status === 'missing') {
      sendSyncJson(res, 200, {
        exists: false,
        revision: 0,
        updatedAt: 0,
        deviceId: null,
        clientHash: null,
      });
      return true;
    }
    const current = loaded.record;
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
    const loaded = readValidUserSyncFile(user.id);
    if (loaded.status === 'corrupt') {
      sendSyncJson(res, 500, {
        error: '云端同步文件损坏且无可用备份，已中止自动覆盖以保护数据',
      });
      return true;
    }
    if (loaded.status === 'missing') {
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
    const current = loaded.record;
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

    const loaded = readValidUserSyncFile(user.id);
    if (loaded.status === 'corrupt' && !force) {
      sendSyncJson(res, 500, {
        error: '云端同步文件损坏且无可用备份，已中止自动覆盖以保护数据',
      });
      return true;
    }
    const current = loaded.status === 'ok' ? loaded.record : null;
    const currentRev = Number(current?.revision || 0);

    // Never exempt same deviceId from optimistic concurrency checks (multiple browser tabs
    // can share localStorage deviceId while holding stale in-memory state).
    if (!force && current && currentRev > 0 && baseRevision !== currentRev) {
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
    broadcastSyncUpdate(user.id, {
      revision: nextRevision,
      updatedAt,
      deviceId,
      clientHash,
    });
    for (const listener of syncUpdateListeners) {
      try {
        listener(user.id, nextRecord.state);
      } catch {
        // ignore listener errors
      }
    }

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

export function createDefaultSyncState() {
  return {
    version: 1,
    theme: 'dark',
    tabs: [
      {
        id: 'main',
        name: 'Main',
        symbol: 'BINANCE:BTCUSDT.P',
        timeframe: '5',
      },
    ],
    activeTabId: 'main',
    storage: {},
  };
}

export function readUserSyncRecord(uid) {
  const cleanUid = String(uid || '').trim();
  const loaded = readValidUserSyncFile(cleanUid);
  if (loaded.status === 'corrupt') {
    const err = new Error('云端同步文件损坏且无可用备份');
    err.code = 'SYNC_CORRUPT';
    err.status = 500;
    err.statusCode = 500;
    throw err;
  }
  if (loaded.status === 'missing') {
    return {
      exists: false,
      revision: 0,
      updatedAt: 0,
      deviceId: null,
      clientHash: null,
      state: createDefaultSyncState(),
    };
  }
  const current = loaded.record;
  const cloned = JSON.parse(JSON.stringify(current.state));
  if (!cloned.storage || typeof cloned.storage !== 'object') {
    cloned.storage = {};
  }
  if (!Array.isArray(cloned.tabs) || cloned.tabs.length === 0) {
    cloned.tabs = createDefaultSyncState().tabs;
  }
  if (!cloned.activeTabId || !cloned.tabs.some((t) => t.id === cloned.activeTabId)) {
    cloned.activeTabId = cloned.tabs[0].id;
  }
  return {
    exists: true,
    revision: Number(current.revision || 0),
    updatedAt: Number(current.updatedAt || 0),
    deviceId: current.deviceId || null,
    clientHash: current.clientHash || null,
    state: cloned,
  };
}

export function commitUserSyncState(uid, nextState, opts = {}) {
  const cleanUid = String(uid || '').trim();
  const loaded = readValidUserSyncFile(cleanUid);
  if (loaded.status === 'corrupt') {
    const err = new Error('云端同步文件损坏且无可用备份');
    err.code = 'SYNC_CORRUPT';
    err.status = 500;
    err.statusCode = 500;
    throw err;
  }
  const current = loaded.status === 'ok' ? loaded.record : null;
  const currentRev = Number(current?.revision || 0);
  if (typeof opts.expectedRevision === 'number' && currentRev !== opts.expectedRevision) {
    const err = new Error(`Sync revision conflict: expected ${opts.expectedRevision}, got ${currentRev}`);
    err.code = 'SYNC_CONFLICT';
    err.status = 409;
    err.statusCode = 409;
    err.serverRevision = currentRev;
    throw err;
  }
  const nextRevision = currentRev + 1;
  const updatedAt = Date.now();
  const deviceId = String(opts.deviceId || 'agent-mcp').slice(0, 80) || 'agent-mcp';
  const clientHash =
    typeof opts.clientHash === 'string' && opts.clientHash ? opts.clientHash.slice(0, 80) : null;

  const nextRecord = {
    uid: cleanUid,
    revision: nextRevision,
    updatedAt,
    deviceId,
    clientHash,
    state: nextState,
  };

  writeSyncAtomic(cleanUid, nextRecord);
  broadcastSyncUpdate(cleanUid, {
    revision: nextRevision,
    updatedAt,
    deviceId,
    clientHash,
  });
  for (const listener of syncUpdateListeners) {
    try {
      listener(cleanUid, nextRecord.state);
    } catch {
      // ignore listener errors
    }
  }

  return {
    revision: nextRevision,
    updatedAt,
    deviceId,
  };
}

export function listSyncedUserIds() {
  const dir = getSyncDir();
  try {
    const files = fs.readdirSync(dir);
    const out = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      if (file.endsWith('.prev.json') || file.includes('.tmp')) continue;
      const uid = file.slice(0, -'.json'.length);
      if (uid) out.push(uid);
    }
    return out;
  } catch {
    return [];
  }
}

export function readUserSyncedAlerts(uid) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const loaded = readValidUserSyncFile(cleanUid);
  const record = loaded.status === 'ok' ? loaded.record : null;
  const storage = record?.state?.storage;
  if (!storage || typeof storage !== 'object') return null;
  const rawJson = storage['gzchart-alerts-v1'] || storage['dmcharts-alerts-v1'];
  if (typeof rawJson !== 'string' || !rawJson) {
    return {
      updatedAt: Number(record?.updatedAt || 0),
      alerts: [],
      logs: [],
    };
  }
  try {
    const parsed = JSON.parse(rawJson);
    return {
      updatedAt: Number(record?.updatedAt || 0),
      alerts: Array.isArray(parsed?.alerts) ? parsed.alerts : [],
      logs: Array.isArray(parsed?.logs) ? parsed.logs : [],
    };
  } catch {
    return {
      updatedAt: Number(record?.updatedAt || 0),
      alerts: [],
      logs: [],
    };
  }
}

export function applyServerAlertTriggerToSync(uid, updatedAlert, logEntry) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || !updatedAlert) return false;
  const loaded = readValidUserSyncFile(cleanUid);
  const record = loaded.status === 'ok' ? loaded.record : null;
  if (!record || !record.state || typeof record.state.storage !== 'object') {
    return false;
  }

  const storage = { ...record.state.storage };
  const rawJson = storage['gzchart-alerts-v1'] || storage['dmcharts-alerts-v1'];
  let parsed = { alerts: [], logs: [] };
  if (typeof rawJson === 'string' && rawJson) {
    try {
      const obj = JSON.parse(rawJson);
      if (obj && typeof obj === 'object') {
        parsed = {
          alerts: Array.isArray(obj.alerts) ? obj.alerts : [],
          logs: Array.isArray(obj.logs) ? obj.logs : [],
        };
      }
    } catch {
      parsed = { alerts: [], logs: [] };
    }
  }

  let matched = false;
  const nextAlerts = parsed.alerts.map((a) => {
    if (!a || a.id !== updatedAlert.id) return a;
    matched = true;
    return {
      ...a,
      status: updatedAlert.status ?? a.status,
      triggeredAt: updatedAlert.triggeredAt ?? a.triggeredAt,
      triggeredPrice: updatedAlert.triggeredPrice ?? a.triggeredPrice,
      lastEvalPrice: updatedAlert.lastEvalPrice ?? a.lastEvalPrice,
      lastNotifiedAt: updatedAlert.lastNotifiedAt ?? a.lastNotifiedAt,
    };
  });
  if (!matched) {
    nextAlerts.unshift(updatedAlert);
  }

  const nextLogs = logEntry
    ? [logEntry, ...parsed.logs.filter((l) => l && l.id !== logEntry.id)].slice(0, 100)
    : parsed.logs.slice(0, 100);

  storage['gzchart-alerts-v1'] = JSON.stringify({
    alerts: nextAlerts,
    logs: nextLogs,
  });

  const nextRevision = Number(record.revision || 0) + 1;
  const updatedAt = Date.now();
  const nextRecord = {
    ...record,
    revision: nextRevision,
    updatedAt,
    deviceId: 'server-alert-engine',
    clientHash: null,
    state: {
      ...record.state,
      storage,
    },
  };

  writeSyncAtomic(cleanUid, nextRecord);
  broadcastSyncUpdate(cleanUid, {
    revision: nextRevision,
    updatedAt,
    deviceId: 'server-alert-engine',
    clientHash: null,
  });
  return true;
}
