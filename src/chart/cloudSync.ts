export interface AuthUser {
  id: string;
  username: string;
  avatarColor: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'remote_newer' | 'conflict' | 'error';

export interface SavedWorkspaceTab {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
}

export interface SyncedStatePayload {
  schemaVersion: 1;
  tabs: SavedWorkspaceTab[];
  activeTabId: string;
  theme: 'dark' | 'light';
  storage: Record<string, string>;
}

export interface CloudMetaResponse {
  exists: boolean;
  revision: number;
  updatedAt: number;
  deviceId: string | null;
  clientHash: string | null;
}

export interface CloudStateResponse extends CloudMetaResponse {
  state: SyncedStatePayload | null;
}

export interface SyncSummary {
  tabCount: number;
  watchlistCount: number;
  alertCount: number;
  customTfCount: number;
  drawingCount: number;
}

export interface LocalSyncMeta {
  deviceId: string;
  lastSyncedUid: string | null;
  lastSyncedRevision: number;
  lastSyncedHash: string | null;
  lastSyncedAt: number;
}

export const CLOUD_SYNC_APPLIED_EVENT = 'dm:cloud-sync-applied';
export const WORKSPACE_TABS_KEY = 'dmcharts-workspace-tabs-v1';
const SYNC_META_KEY = 'dmcharts-sync-meta-v1';
const PREAPPLY_BACKUP_KEY = 'dmcharts-sync-preapply-backup-v1';

const EXACT_SYNC_KEYS = new Set([
  WORKSPACE_TABS_KEY,
  'dmcharts-watchlist-v2',
  'dmcharts-custom-timeframes-v1',
  'dmcharts-active-style-v1',
  'dmcharts-chart-templates-v1',
  'dmcharts-alerts-v1',
  'dmcharts-replay-broker-v1',
  'dmcharts-dpop-pos-v1',
]);

const PREFIX_SYNC_KEYS = ['dmcharts-mkt-', 'dmcharts-vp-sync-init:'];

const EXCLUDED_SYNC_KEYS = new Set([
  'dmcharts-drawing-clipboard-v1',
  SYNC_META_KEY,
  PREAPPLY_BACKUP_KEY,
]);

export function isSyncedStorageKey(key: string | null | undefined): key is string {
  if (!key || EXCLUDED_SYNC_KEYS.has(key)) return false;
  if (EXACT_SYNC_KEYS.has(key)) return true;
  return PREFIX_SYNC_KEYS.some((p) => key.startsWith(p));
}

export function loadSavedWorkspaceTabs(defaultTabs: SavedWorkspaceTab[]): {
  tabs: SavedWorkspaceTab[];
  activeTabId: string;
} {
  if (typeof window === 'undefined') {
    return { tabs: defaultTabs, activeTabId: defaultTabs[0]?.id ?? 'main' };
  }
  try {
    const raw = window.localStorage.getItem(WORKSPACE_TABS_KEY);
    if (!raw) {
      return { tabs: defaultTabs, activeTabId: defaultTabs[0]?.id ?? 'main' };
    }
    const parsed = JSON.parse(raw) as { tabs?: unknown; activeTabId?: unknown } | null;
    const rawTabs = Array.isArray(parsed?.tabs) ? parsed.tabs : [];
    const tabs: SavedWorkspaceTab[] = rawTabs
      .filter(
        (t): t is SavedWorkspaceTab =>
          Boolean(
            t &&
              typeof t === 'object' &&
              typeof (t as SavedWorkspaceTab).id === 'string' &&
              (t as SavedWorkspaceTab).id &&
              typeof (t as SavedWorkspaceTab).name === 'string' &&
              typeof (t as SavedWorkspaceTab).symbol === 'string' &&
              typeof (t as SavedWorkspaceTab).timeframe === 'string'
          )
      )
      .map((t) => ({
        id: t.id,
        name: t.name,
        symbol: t.symbol,
        timeframe: t.timeframe,
      }));
    if (tabs.length === 0) {
      return { tabs: defaultTabs, activeTabId: defaultTabs[0]?.id ?? 'main' };
    }
    const reqActive = typeof parsed?.activeTabId === 'string' ? parsed.activeTabId : '';
    const activeTabId = tabs.some((t) => t.id === reqActive) ? reqActive : tabs[0].id;
    return { tabs, activeTabId };
  } catch {
    return { tabs: defaultTabs, activeTabId: defaultTabs[0]?.id ?? 'main' };
  }
}

export function saveWorkspaceTabs(tabs: SavedWorkspaceTab[], activeTabId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify({ tabs, activeTabId });
    if (window.localStorage.getItem(WORKSPACE_TABS_KEY) === serialized) return;
    window.localStorage.setItem(WORKSPACE_TABS_KEY, serialized);
    notifySyncedStorageChange(WORKSPACE_TABS_KEY);
  } catch {
    // ignore storage errors
  }
}

function makeDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev-${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getLocalSyncMeta(): LocalSyncMeta {
  const fallback: LocalSyncMeta = {
    deviceId: makeDeviceId(),
    lastSyncedUid: null,
    lastSyncedRevision: 0,
    lastSyncedHash: null,
    lastSyncedAt: 0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(SYNC_META_KEY);
    if (!raw) {
      window.localStorage.setItem(SYNC_META_KEY, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<LocalSyncMeta> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.deviceId) {
      window.localStorage.setItem(SYNC_META_KEY, JSON.stringify(fallback));
      return fallback;
    }
    return {
      deviceId: String(parsed.deviceId),
      lastSyncedUid: typeof parsed.lastSyncedUid === 'string' ? parsed.lastSyncedUid : null,
      lastSyncedRevision: Number(parsed.lastSyncedRevision || 0),
      lastSyncedHash: typeof parsed.lastSyncedHash === 'string' ? parsed.lastSyncedHash : null,
      lastSyncedAt: Number(parsed.lastSyncedAt || 0),
    };
  } catch {
    return fallback;
  }
}

export function updateLocalSyncMeta(patch: Partial<LocalSyncMeta>): LocalSyncMeta {
  const next: LocalSyncMeta = {
    ...getLocalSyncMeta(),
    ...patch,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SYNC_META_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function collectLocalSyncState(
  tabs: SavedWorkspaceTab[],
  activeTabId: string,
  theme: 'dark' | 'light'
): SyncedStatePayload {
  const storage: Record<string, string> = {};
  if (typeof window !== 'undefined') {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (isSyncedStorageKey(k)) keys.push(k);
    }
    keys.sort();
    for (const k of keys) {
      const val = window.localStorage.getItem(k);
      if (typeof val === 'string') {
        storage[k] = val;
      }
    }
  }
  storage[WORKSPACE_TABS_KEY] = JSON.stringify({ tabs, activeTabId });
  return {
    schemaVersion: 1,
    tabs: tabs.map((t) => ({ ...t })),
    activeTabId,
    theme,
    storage,
  };
}

function hashSegment(str: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function computeStateHash(state: SyncedStatePayload): string {
  const sortedStorage: Record<string, string> = {};
  for (const k of Object.keys(state.storage || {}).sort()) {
    sortedStorage[k] = state.storage[k];
  }
  const canonical = JSON.stringify({
    schemaVersion: 1,
    tabs: state.tabs,
    activeTabId: state.activeTabId,
    theme: state.theme,
    storage: sortedStorage,
  });
  return (
    hashSegment(canonical, 0x811c9dc5) +
    hashSegment(canonical, 0x9e3779b1) +
    hashSegment(`${canonical.length}:${canonical}`, 0x85ebca6b)
  );
}

export function summarizeSyncState(state: SyncedStatePayload | null | undefined): SyncSummary {
  if (!state) {
    return {
      tabCount: 0,
      watchlistCount: 0,
      alertCount: 0,
      customTfCount: 0,
      drawingCount: 0,
    };
  }
  const storage = state.storage || {};
  const tabCount = Array.isArray(state.tabs) && state.tabs.length > 0 ? state.tabs.length : 1;

  let watchlistCount = 0;
  try {
    const wlRaw = storage['dmcharts-watchlist-v2'];
    if (wlRaw) {
      const wl = JSON.parse(wlRaw) as { items?: unknown[] } | unknown[];
      if (Array.isArray(wl)) watchlistCount = wl.length;
      else if (Array.isArray(wl?.items)) watchlistCount = wl.items.length;
    }
  } catch {
    // ignore parse error
  }

  let alertCount = 0;
  try {
    const alRaw = storage['dmcharts-alerts-v1'];
    if (alRaw) {
      const al = JSON.parse(alRaw) as unknown[];
      if (Array.isArray(al)) alertCount = al.length;
    }
  } catch {
    // ignore
  }

  let customTfCount = 0;
  try {
    const tfRaw = storage['dmcharts-custom-timeframes-v1'];
    if (tfRaw) {
      const tfs = JSON.parse(tfRaw) as unknown[];
      if (Array.isArray(tfs)) customTfCount = tfs.length;
    }
  } catch {
    // ignore
  }

  let drawingCount = 0;
  for (const [k, val] of Object.entries(storage)) {
    if (!k.startsWith('dmcharts-mkt-') || !val) continue;
    try {
      const ws = JSON.parse(val) as { charts?: Array<{ drawings?: unknown[] }> } | null;
      if (Array.isArray(ws?.charts)) {
        for (const c of ws.charts) {
          if (Array.isArray(c?.drawings)) drawingCount += c.drawings.length;
        }
      }
    } catch {
      // ignore
    }
  }

  return { tabCount, watchlistCount, alertCount, customTfCount, drawingCount };
}

export function hasMeaningfulLocalCustomization(state: SyncedStatePayload): boolean {
  const storage = state.storage || {};
  if (Array.isArray(state.tabs) && state.tabs.length > 1) return true;
  if (state.theme === 'light') return true;
  if (storage['dmcharts-chart-templates-v1']) return true;
  if (storage['dmcharts-active-style-v1']) return true;

  const summary = summarizeSyncState(state);
  if (
    summary.watchlistCount > 0 ||
    summary.alertCount > 0 ||
    summary.customTfCount > 0 ||
    summary.drawingCount > 0
  ) {
    return true;
  }

  try {
    const rbRaw = storage['dmcharts-replay-broker-v1'];
    if (rbRaw) {
      const rb = JSON.parse(rbRaw) as {
        positions?: unknown[];
        pendingOrders?: unknown[];
        closedTrades?: unknown[];
      } | null;
      if (
        (Array.isArray(rb?.positions) && rb.positions.length > 0) ||
        (Array.isArray(rb?.pendingOrders) && rb.pendingOrders.length > 0) ||
        (Array.isArray(rb?.closedTrades) && rb.closedTrades.length > 0)
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }

  for (const [k, val] of Object.entries(storage)) {
    if (!k.startsWith('dmcharts-mkt-') || !val) continue;
    try {
      const ws = JSON.parse(val) as {
        layout?: string;
        charts?: Array<{
          symbol?: string;
          timeframe?: string;
          indicators?: unknown[];
          drawings?: unknown[];
        }>;
      } | null;
      if (!ws) continue;
      if (ws.layout && ws.layout !== '1') return true;
      if (Array.isArray(ws.charts)) {
        if (ws.charts.length > 1) return true;
        const c0 = ws.charts[0];
        if (c0) {
          if (c0.symbol && c0.symbol !== 'BINANCE:BTCUSDT.P') return true;
          if (c0.timeframe && c0.timeframe !== '5') return true;
          if (Array.isArray(c0.drawings) && c0.drawings.length > 0) return true;
          if (Array.isArray(c0.indicators) && c0.indicators.length > 1) return true;
        }
      }
    } catch {
      // ignore
    }
  }

  return false;
}

let suppressStorageHook = false;
let storageHookInstalled = false;
const storageListeners = new Set<(key: string) => void>();

function notifyStorageChange(key: string | null | undefined): void {
  if (suppressStorageHook || !isSyncedStorageKey(key)) return;
  for (const cb of storageListeners) {
    try {
      cb(key);
    } catch {
      // ignore subscriber failure
    }
  }
}

function ensureStorageHook(): void {
  if (storageHookInstalled || typeof window === 'undefined') return;
  storageHookInstalled = true;
  try {
    const proto = Storage.prototype;
    const origSetItem = proto.setItem;
    const origRemoveItem = proto.removeItem;
    proto.setItem = function patchedSetItem(key: string, value: string): void {
      origSetItem.call(this, key, value);
      if (this === window.localStorage) {
        notifyStorageChange(key);
      }
    };
    proto.removeItem = function patchedRemoveItem(key: string): void {
      origRemoveItem.call(this, key);
      if (this === window.localStorage) {
        notifyStorageChange(key);
      }
    };
  } catch {
    // ignore environments where Storage.prototype is sealed
  }
}

export function notifySyncedStorageChange(key: string | null | undefined): void {
  notifyStorageChange(key);
}

export function createSyncedVelaStorage() {
  return {
    get(key: string): string | null {
      try {
        return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    },
    set(key: string, value: string): void {
      try {
        if (typeof window !== 'undefined') {
          if (window.localStorage.getItem(key) === value) return;
          window.localStorage.setItem(key, value);
          notifySyncedStorageChange(key);
        }
      } catch {
        // ignore storage quota errors
      }
    },
    remove(key: string): void {
      try {
        if (typeof window !== 'undefined') {
          if (window.localStorage.getItem(key) === null) return;
          window.localStorage.removeItem(key);
          notifySyncedStorageChange(key);
        }
      } catch {
        // ignore storage errors
      }
    },
  };
}

export function subscribeSyncedStorageChanges(cb: (key: string) => void): () => void {
  ensureStorageHook();
  storageListeners.add(cb);
  return () => {
    storageListeners.delete(cb);
  };
}

export function applyCloudStateToLocal(
  cloudState: SyncedStatePayload,
  defaultTabs: SavedWorkspaceTab[]
): { tabs: SavedWorkspaceTab[]; activeTabId: string; theme: 'dark' | 'light' } {
  if (typeof window !== 'undefined') {
    const saved = loadSavedWorkspaceTabs(defaultTabs);
    const curTheme = document.documentElement.getAttribute('data-of-theme') === 'light' ? 'light' : 'dark';
    const backup = collectLocalSyncState(saved.tabs, saved.activeTabId, curTheme);
    try {
      window.localStorage.setItem(PREAPPLY_BACKUP_KEY, JSON.stringify(backup));
    } catch {
      // ignore quota failures for optional safety backup
    }
  }

  const incomingStorage = cloudState.storage || {};
  const nextTabs =
    Array.isArray(cloudState.tabs) && cloudState.tabs.length > 0
      ? cloudState.tabs.map((t) => ({ ...t }))
      : defaultTabs;
  const nextActiveTabId = nextTabs.some((t) => t.id === cloudState.activeTabId)
    ? cloudState.activeTabId
    : nextTabs[0].id;
  const nextTheme: 'dark' | 'light' = cloudState.theme === 'light' ? 'light' : 'dark';

  if (typeof window !== 'undefined') {
    suppressStorageHook = true;
    try {
      const existingKeys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (isSyncedStorageKey(k)) existingKeys.push(k);
      }
      for (const k of existingKeys) {
        if (!(k in incomingStorage)) {
          window.localStorage.removeItem(k);
        }
      }
      for (const [k, v] of Object.entries(incomingStorage)) {
        if (isSyncedStorageKey(k) && typeof v === 'string') {
          window.localStorage.setItem(k, v);
        }
      }
      window.localStorage.setItem(
        WORKSPACE_TABS_KEY,
        JSON.stringify({ tabs: nextTabs, activeTabId: nextActiveTabId })
      );
    } finally {
      suppressStorageHook = false;
    }

    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_APPLIED_EVENT));
  }

  return { tabs: nextTabs, activeTabId: nextActiveTabId, theme: nextTheme };
}

async function parseJsonSafe<T>(res: Response): Promise<T & { error?: string }> {
  try {
    return (await res.json()) as T & { error?: string };
  } catch {
    return {} as T & { error?: string };
  }
}

export async function fetchAuthMe(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/me', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await parseJsonSafe<{ user?: AuthUser | null }>(res);
  return data.user ?? null;
}

export async function registerAccount(
  username: string,
  password: string
): Promise<AuthUser> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-DM-Requested-With': '1',
    },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonSafe<{ user?: AuthUser }>(res);
  if (!res.ok || !data.user) {
    throw new Error(data.error || `注册失败 (${res.status})`);
  }
  return data.user;
}

export async function loginAccount(
  username: string,
  password: string
): Promise<AuthUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-DM-Requested-With': '1',
    },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonSafe<{ user?: AuthUser }>(res);
  if (!res.ok || !data.user) {
    throw new Error(data.error || `登录失败 (${res.status})`);
  }
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'X-DM-Requested-With': '1',
    },
  });
}

export async function fetchSyncMeta(): Promise<CloudMetaResponse> {
  const res = await fetch('/api/sync/meta', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await parseJsonSafe<CloudMetaResponse>(res);
  if (!res.ok) {
    const err = new Error(data.error || `获取同步版本失败 (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchSyncState(): Promise<CloudStateResponse> {
  const res = await fetch('/api/sync/state', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await parseJsonSafe<CloudStateResponse>(res);
  if (!res.ok) {
    const err = new Error(data.error || `拉取云端数据失败 (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export type PushSyncResult =
  | { ok: true; revision: number; updatedAt: number }
  | { ok: false; conflict: true; serverRevision: number; serverUpdatedAt: number };

export async function pushSyncState(params: {
  baseRevision: number;
  force: boolean;
  deviceId: string;
  clientHash: string;
  state: SyncedStatePayload;
  keepalive?: boolean;
}): Promise<PushSyncResult> {
  const bodyStr = JSON.stringify({
    baseRevision: params.baseRevision,
    force: params.force,
    deviceId: params.deviceId,
    clientHash: params.clientHash,
    state: params.state,
  });
  const useKeepalive = Boolean(params.keepalive && bodyStr.length < 58 * 1024);

  const res = await fetch('/api/sync/state', {
    method: 'PUT',
    credentials: 'same-origin',
    keepalive: useKeepalive,
    headers: {
      'Content-Type': 'application/json',
      'X-DM-Requested-With': '1',
    },
    body: bodyStr,
  });
  const data = await parseJsonSafe<{
    ok?: boolean;
    revision?: number;
    updatedAt?: number;
    serverRevision?: number;
    serverUpdatedAt?: number;
  }>(res);

  if (res.status === 409) {
    return {
      ok: false,
      conflict: true,
      serverRevision: Number(data.serverRevision || 0),
      serverUpdatedAt: Number(data.serverUpdatedAt || 0),
    };
  }
  if (!res.ok || !data.ok) {
    const err = new Error(data.error || `保存到云端失败 (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return {
    ok: true,
    revision: Number(data.revision || 0),
    updatedAt: Number(data.updatedAt || Date.now()),
  };
}
