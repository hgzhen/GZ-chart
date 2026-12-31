import { sameTvSymbol } from './tradingViewProvider';
import { normalizeSyncGroupId, type SyncGroupId } from './multiWindowSync';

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
  syncGroup?: SyncGroupId;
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

export const CLOUD_SYNC_APPLIED_EVENT = 'gz:cloud-sync-applied';
export const WORKSPACE_TABS_KEY = 'gzchart-workspace-tabs-v1';
const SYNC_META_KEY = 'gzchart-sync-meta-v1';
const PREAPPLY_BACKUP_KEY = 'gzchart-sync-preapply-backup-v1';
const AUTO_SYNC_ENABLED_KEY = 'gzchart-auto-sync-enabled-v1';

const EXACT_SYNC_KEYS = new Set([
  WORKSPACE_TABS_KEY,
  'gzchart-watchlist-v2',
  'gzchart-personal-indicators-v1',
  'gzchart-custom-timeframes-v1',
  'gzchart-active-style-v1',
  'gzchart-chart-templates-v1',
  'gzchart-alerts-v1',
  'gzchart-replay-broker-v1',
  'gzchart-replay-saves-v1',
  'gzchart-paper-broker-v1',
  'gzchart-paper-display-settings-v1',
  'gzchart-price-line-settings-v1',
  'gzchart-dpop-pos-v1',
]);

const PREFIX_SYNC_KEYS = ['gzchart-mkt-', 'gzchart-sym-drawings-', 'gzchart-vp-sync-init:'];

const EXCLUDED_SYNC_KEYS = new Set([
  'gzchart-drawing-clipboard-v1',
  SYNC_META_KEY,
  PREAPPLY_BACKUP_KEY,
  AUTO_SYNC_ENABLED_KEY,
]);

export function mapLegacyStorageKey(key: string): string {
  if (key.startsWith('dmcharts-vp-sync-init:dmcharts-mkt-')) {
    return `gzchart-vp-sync-init:gzchart-mkt-${key.slice('dmcharts-vp-sync-init:dmcharts-mkt-'.length)}`;
  }
  if (key.startsWith('dmcharts-vp-sync-init:')) {
    return `gzchart-vp-sync-init:${mapLegacyStorageKey(key.slice('dmcharts-vp-sync-init:'.length))}`;
  }
  if (key.startsWith('dmcharts-')) {
    return `gzchart-${key.slice('dmcharts-'.length)}`;
  }
  return key;
}

export function migrateLegacyLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('dmcharts-')) {
        legacyKeys.push(k);
      }
    }
    if (legacyKeys.length === 0) return;

    for (const oldKey of legacyKeys) {
      const newKey = mapLegacyStorageKey(oldKey);
      const val = window.localStorage.getItem(oldKey);
      if (val !== null && window.localStorage.getItem(newKey) === null) {
        window.localStorage.setItem(newKey, val);
      }
      window.localStorage.removeItem(oldKey);
    }
  } catch {
    // ignore storage access errors
  }
}

if (typeof window !== 'undefined') {
  migrateLegacyLocalStorage();
}

export function normalizeCloudStateKeys(state: SyncedStatePayload): SyncedStatePayload {
  const rawStorage = state.storage || {};
  const normalizedStorage: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawStorage)) {
    if (typeof v !== 'string') continue;
    if (!k.startsWith('dmcharts-')) {
      normalizedStorage[k] = v;
    }
  }
  for (const [k, v] of Object.entries(rawStorage)) {
    if (typeof v !== 'string') continue;
    if (k.startsWith('dmcharts-')) {
      const mapped = mapLegacyStorageKey(k);
      if (!(mapped in normalizedStorage)) {
        normalizedStorage[mapped] = v;
      }
    }
  }
  return {
    ...state,
    storage: normalizedStorage,
  };
}

export function getAutoSyncEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(AUTO_SYNC_ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAutoSyncEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_SYNC_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function loadPreApplyBackup(): SyncedStatePayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREAPPLY_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncedStatePayload | null;
    if (
      !parsed ||
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.tabs) ||
      !parsed.storage ||
      typeof parsed.storage !== 'object'
    ) {
      return null;
    }
    return normalizeCloudStateKeys(parsed);
  } catch {
    return null;
  }
}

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
      .map((t) => {
        const sg = normalizeSyncGroupId((t as SavedWorkspaceTab).syncGroup);
        return sg !== 'none'
          ? {
              id: t.id,
              name: t.name,
              symbol: t.symbol,
              timeframe: t.timeframe,
              syncGroup: sg,
            }
          : {
              id: t.id,
              name: t.name,
              symbol: t.symbol,
              timeframe: t.timeframe,
            };
      });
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

function readChartDrawingsList(chart: { drawings?: unknown } | null | undefined): unknown[] {
  const raw = chart?.drawings;
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray((raw as { drawings?: unknown[] }).drawings)) {
    return (raw as { drawings: unknown[] }).drawings;
  }
  return [];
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
    const wlRaw = storage['gzchart-watchlist-v2'];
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
    const alRaw = storage['gzchart-alerts-v1'];
    if (alRaw) {
      const al = JSON.parse(alRaw) as unknown[];
      if (Array.isArray(al)) alertCount = al.length;
    }
  } catch {
    // ignore
  }

  let customTfCount = 0;
  try {
    const tfRaw = storage['gzchart-custom-timeframes-v1'];
    if (tfRaw) {
      const tfs = JSON.parse(tfRaw) as unknown[];
      if (Array.isArray(tfs)) customTfCount = tfs.length;
    }
  } catch {
    // ignore
  }

  let drawingCount = 0;
  for (const [k, val] of Object.entries(storage)) {
    if (!k.startsWith('gzchart-mkt-') || !val) continue;
    try {
      const ws = JSON.parse(val) as { charts?: Array<{ drawings?: unknown }> } | null;
      if (Array.isArray(ws?.charts)) {
        for (const c of ws.charts) {
          drawingCount += readChartDrawingsList(c).length;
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
  if (storage['gzchart-chart-templates-v1']) return true;
  if (storage['gzchart-active-style-v1']) return true;
  if (storage['gzchart-paper-display-settings-v1']) return true;

  const summary = summarizeSyncState(state);
  if (
    summary.watchlistCount > 0 ||
    summary.alertCount > 0 ||
    summary.customTfCount > 0 ||
    summary.drawingCount > 0
  ) {
    return true;
  }

  for (const brokerKey of ['gzchart-replay-broker-v1', 'gzchart-paper-broker-v1']) {
    try {
      const rbRaw = storage[brokerKey];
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
  }

  if (storage['gzchart-personal-indicators-v1']) {
    try {
      const pi = JSON.parse(storage['gzchart-personal-indicators-v1']) as unknown[];
      if (Array.isArray(pi) && pi.length > 0) return true;
    } catch {
      // ignore
    }
  }

  if (storage['gzchart-price-line-settings-v1']) {
    try {
      const pls = JSON.parse(storage['gzchart-price-line-settings-v1']) as { mode?: string } | null;
      if (pls?.mode === 'custom') return true;
    } catch {
      // ignore
    }
  }

  for (const [k, val] of Object.entries(storage)) {
    if (!k.startsWith('gzchart-mkt-') || !val) continue;
    try {
      const ws = JSON.parse(val) as {
        layout?: string;
        charts?: Array<{
          symbol?: string;
          timeframe?: string;
          indicators?: unknown[];
          drawings?: unknown;
          ext?: Record<string, unknown>;
        }>;
      } | null;
      if (!ws) continue;
      if (ws.layout && ws.layout !== '1') return true;
      if (Array.isArray(ws.charts)) {
        if (ws.charts.length > 1) return true;
        if (ws.charts.some((c) => Boolean(c?.ext?.['gz-pine-scripts']))) return true;
        const c0 = ws.charts[0];
        if (c0) {
          if (c0.symbol && c0.symbol !== 'BINANCE:BTCUSDT.P') return true;
          if (c0.timeframe && c0.timeframe !== '5') return true;
          if (readChartDrawingsList(c0).length > 0) return true;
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

const PAGE_INSTANCE_ID = (() => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `tab-${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
})();

export function getPageInstanceId(): string {
  return PAGE_INSTANCE_ID;
}

let suppressVelaStorageWritesUntil = 0;
const pendingSuppressedVelaWrites = new Map<string, string | null>();

export function resetSuppressedVelaStorageWrites(): void {
  pendingSuppressedVelaWrites.clear();
}

export function suppressSyncedVelaStorageWrites(durationMs = 1000): void {
  suppressVelaStorageWritesUntil = Math.max(
    suppressVelaStorageWritesUntil,
    Date.now() + durationMs
  );
}

export function clearSyncedVelaStorageWriteSuppression(): void {
  suppressVelaStorageWritesUntil = 0;
  pendingSuppressedVelaWrites.clear();
}

/**
 * Ends the Vela storage write suppression window and flushes any writes that arrived
 * during suppression (preventing user edits made right after a remote sync from being dropped).
 */
export function flushSuppressedVelaStorageWrites(): boolean {
  suppressVelaStorageWritesUntil = 0;
  if (pendingSuppressedVelaWrites.size === 0 || typeof window === 'undefined') {
    return false;
  }
  const entries = [...pendingSuppressedVelaWrites.entries()];
  pendingSuppressedVelaWrites.clear();
  let changed = false;
  for (const [key, value] of entries) {
    try {
      if (value === null) {
        if (window.localStorage.getItem(key) !== null) {
          window.localStorage.removeItem(key);
          notifyStorageChange(key);
          changed = true;
        }
      } else if (window.localStorage.getItem(key) !== value) {
        window.localStorage.setItem(key, value);
        notifyStorageChange(key);
        changed = true;
      }
    } catch {
      // ignore storage quota errors
    }
  }
  return changed;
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
      if (Date.now() < suppressVelaStorageWritesUntil) {
        pendingSuppressedVelaWrites.set(key, value);
        return;
      }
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
      if (Date.now() < suppressVelaStorageWritesUntil) {
        pendingSuppressedVelaWrites.set(key, null);
        return;
      }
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

export interface ApplyCloudStateOptions {
  preserveViewport?: boolean;
  currentActiveTabId?: string;
  saveBackup?: boolean;
}

export interface ApplyCloudStateResult {
  tabs: SavedWorkspaceTab[];
  activeTabId: string;
  theme: 'dark' | 'light';
  activeTabChanged: boolean;
  activeWorkspaceDoc: Record<string, unknown> | null;
  activeWorkspaceChanged: boolean;
  remoteFocusedSymbol: string | null;
  remoteFocusedTabId: string | null;
  backupSaved: boolean;
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

interface ChartCellLike extends Record<string, unknown> {
  id?: string;
  symbol?: string;
  provider?: string;
  timeframe?: string;
  session?: string;
}

function resolveCellSymbol(cell: ChartCellLike | undefined): string {
  if (!cell) return '';
  const sym = typeof cell.symbol === 'string' ? cell.symbol.trim() : '';
  if (!sym) return '';
  if (sym.includes(':')) return sym;
  const prov = typeof cell.provider === 'string' ? cell.provider.trim().toUpperCase() : '';
  return prov ? `${prov}:${sym}` : sym;
}

function findMatchingCloudCell(
  cloudCharts: ChartCellLike[],
  localSymbol: string,
  localId?: string
): ChartCellLike | null {
  if (!localSymbol) return null;
  const byId = localId ? cloudCharts.find((c) => c.id === localId) : undefined;
  if (byId && sameTvSymbol(resolveCellSymbol(byId), localSymbol)) {
    return byId;
  }
  return cloudCharts.find((c) => sameTvSymbol(resolveCellSymbol(c), localSymbol)) ?? null;
}

function mergeActiveWorkspacePreservingViewport(
  localRaw: string | null,
  cloudRaw: string | null
): {
  mergedRaw: string | null;
  mergedDoc: Record<string, unknown> | null;
  changed: boolean;
  remoteFocusedSymbol: string | null;
  preservedActiveSymbol: string | null;
  preservedActiveTimeframe: string | null;
} {
  const localDoc = safeParseJsonObject(localRaw);
  const cloudDoc = safeParseJsonObject(cloudRaw);
  if (!cloudDoc) {
    return {
      mergedRaw: localRaw ?? null,
      mergedDoc: localDoc,
      changed: false,
      remoteFocusedSymbol: null,
      preservedActiveSymbol: null,
      preservedActiveTimeframe: null,
    };
  }
  if (!localDoc || !Array.isArray(localDoc.charts) || !Array.isArray(cloudDoc.charts)) {
    const serialized = JSON.stringify(cloudDoc);
    return {
      mergedRaw: serialized,
      mergedDoc: cloudDoc,
      changed: localRaw !== serialized,
      remoteFocusedSymbol: null,
      preservedActiveSymbol: null,
      preservedActiveTimeframe: null,
    };
  }

  const localCharts = localDoc.charts as ChartCellLike[];
  const cloudCharts = cloudDoc.charts as ChartCellLike[];
  const localActiveId = typeof localDoc.activeCellId === 'string' ? localDoc.activeCellId : '';
  const localActiveCell = localCharts.find((c) => c.id === localActiveId) ?? localCharts[0];
  const cloudActiveId = typeof cloudDoc.activeCellId === 'string' ? cloudDoc.activeCellId : '';
  const cloudActiveCell = cloudCharts.find((c) => c.id === cloudActiveId) ?? cloudCharts[0];

  const localActiveSym = resolveCellSymbol(localActiveCell);
  const cloudActiveSym = resolveCellSymbol(cloudActiveCell);
  const sameShape =
    localDoc.layout === cloudDoc.layout && localCharts.length === cloudCharts.length;

  let mergedDoc: Record<string, unknown>;
  let remoteFocusedSymbol: string | null = null;

  if (sameShape) {
    const mergedCharts = localCharts.map((lc, idx) => {
      const lcSym = resolveCellSymbol(lc);
      const matched = findMatchingCloudCell(cloudCharts, lcSym, lc.id);
      if (matched) {
        return {
          ...matched,
          id: lc.id ?? matched.id,
          symbol: lc.symbol ?? matched.symbol,
          provider: lc.provider ?? matched.provider,
          timeframe: lc.timeframe ?? matched.timeframe,
          session: lc.session ?? matched.session,
        };
      }
      const counterpart = cloudCharts[idx];
      const counterpartSym = resolveCellSymbol(counterpart);
      if (!remoteFocusedSymbol && counterpartSym && lcSym && !sameTvSymbol(counterpartSym, lcSym)) {
        remoteFocusedSymbol = counterpartSym;
      }
      return lc;
    });

    mergedDoc = {
      ...cloudDoc,
      layout: localDoc.layout,
      trackSizes: localDoc.trackSizes,
      activeCellId: localDoc.activeCellId,
      charts: mergedCharts,
    };
  } else {
    const activeMatched = findMatchingCloudCell(cloudCharts, localActiveSym, localActiveCell?.id);
    if (activeMatched) {
      const mergedCharts = cloudCharts.map((cc) => {
        const ccSym = resolveCellSymbol(cc);
        const lcMatch = localCharts.find((lc) => sameTvSymbol(resolveCellSymbol(lc), ccSym));
        if (!lcMatch) return cc;
        return {
          ...cc,
          symbol: lcMatch.symbol ?? cc.symbol,
          provider: lcMatch.provider ?? cc.provider,
          timeframe: lcMatch.timeframe ?? cc.timeframe,
          session: lcMatch.session ?? cc.session,
        };
      });
      mergedDoc = {
        ...cloudDoc,
        charts: mergedCharts,
      };
    } else {
      // Cloud changed active symbol + layout; keep local charts untouched and sync shared workspace prefs only.
      mergedDoc = {
        ...localDoc,
        favorites: cloudDoc.favorites ?? localDoc.favorites,
        timeframeFavorites: cloudDoc.timeframeFavorites ?? localDoc.timeframeFavorites,
        drawingTools: cloudDoc.drawingTools ?? localDoc.drawingTools,
        timezone: cloudDoc.timezone ?? localDoc.timezone,
        panels: cloudDoc.panels ?? localDoc.panels,
      };
      if (cloudActiveSym && (!localActiveSym || !sameTvSymbol(cloudActiveSym, localActiveSym))) {
        remoteFocusedSymbol = cloudActiveSym;
      }
    }
  }

  const mergedSerialized = JSON.stringify(mergedDoc);
  const localSerialized = JSON.stringify(localDoc);
  const finalActiveCharts = (mergedDoc.charts as ChartCellLike[]) ?? localCharts;
  const finalActiveId = typeof mergedDoc.activeCellId === 'string' ? mergedDoc.activeCellId : '';
  const finalActiveCell = finalActiveCharts.find((c) => c.id === finalActiveId) ?? finalActiveCharts[0];

  return {
    mergedRaw: mergedSerialized,
    mergedDoc,
    changed: mergedSerialized !== localSerialized,
    remoteFocusedSymbol,
    preservedActiveSymbol: resolveCellSymbol(finalActiveCell) || null,
    preservedActiveTimeframe:
      typeof finalActiveCell?.timeframe === 'string' ? finalActiveCell.timeframe : null,
  };
}

export function applyCloudStateToLocal(
  cloudState: SyncedStatePayload,
  defaultTabs: SavedWorkspaceTab[],
  options?: ApplyCloudStateOptions
): ApplyCloudStateResult {
  const preserveViewport = Boolean(options?.preserveViewport);
  const saveBackup = options?.saveBackup !== false;
  let backupSaved = false;

  const savedBefore =
    typeof window !== 'undefined'
      ? loadSavedWorkspaceTabs(defaultTabs)
      : { tabs: defaultTabs, activeTabId: defaultTabs[0]?.id ?? 'main' };
  const prevActiveTabId = options?.currentActiveTabId || savedBefore.activeTabId;

  if (typeof window !== 'undefined' && saveBackup) {
    const curTheme = document.documentElement.getAttribute('data-of-theme') === 'light' ? 'light' : 'dark';
    const backup = collectLocalSyncState(savedBefore.tabs, savedBefore.activeTabId, curTheme);
    try {
      window.localStorage.setItem(PREAPPLY_BACKUP_KEY, JSON.stringify(backup));
      backupSaved = true;
    } catch {
      // ignore storage quota failures for optional safety backup
    }
  }

  const normalizedCloudState = normalizeCloudStateKeys(cloudState);
  const incomingStorage = { ...(normalizedCloudState.storage || {}) };
  let nextTabs =
    Array.isArray(normalizedCloudState.tabs) && normalizedCloudState.tabs.length > 0
      ? normalizedCloudState.tabs.map((t) => ({ ...t }))
      : defaultTabs.map((t) => ({ ...t }));
  const cloudActiveTabId = nextTabs.some((t) => t.id === normalizedCloudState.activeTabId)
    ? normalizedCloudState.activeTabId
    : nextTabs[0].id;

  const nextActiveTabId =
    preserveViewport && nextTabs.some((t) => t.id === prevActiveTabId)
      ? prevActiveTabId
      : cloudActiveTabId;
  const activeTabChanged = prevActiveTabId !== nextActiveTabId;
  const activeWsKey = `gzchart-mkt-${nextActiveTabId}`;

  const nextTheme: 'dark' | 'light' = normalizedCloudState.theme === 'light' ? 'light' : 'dark';

  const localActiveRaw =
    typeof window !== 'undefined' ? window.localStorage.getItem(activeWsKey) : null;
  let activeWorkspaceDoc: Record<string, unknown> | null = null;
  let activeWorkspaceChanged = false;
  let remoteFocusedSymbol: string | null = null;
  const remoteFocusedTabId: string | null =
    preserveViewport && cloudActiveTabId !== nextActiveTabId ? cloudActiveTabId : null;

  if (preserveViewport) {
    if (remoteFocusedTabId) {
      const remoteTab = nextTabs.find((t) => t.id === remoteFocusedTabId);
      if (remoteTab?.symbol) {
        remoteFocusedSymbol = remoteTab.symbol;
      }
    }
    const merged = mergeActiveWorkspacePreservingViewport(
      localActiveRaw,
      incomingStorage[activeWsKey] ?? null
    );
    if (merged.mergedRaw !== null) {
      incomingStorage[activeWsKey] = merged.mergedRaw;
    }
    activeWorkspaceDoc = merged.mergedDoc;
    activeWorkspaceChanged = merged.changed;
    if (!remoteFocusedSymbol && merged.remoteFocusedSymbol) {
      remoteFocusedSymbol = merged.remoteFocusedSymbol;
    }
    if (merged.preservedActiveSymbol) {
      nextTabs = nextTabs.map((t) =>
        t.id === nextActiveTabId
          ? {
              ...t,
              symbol: merged.preservedActiveSymbol!,
              timeframe: merged.preservedActiveTimeframe || t.timeframe,
            }
          : t
      );
    }
  } else {
    const cloudActiveRaw = incomingStorage[activeWsKey] ?? null;
    activeWorkspaceDoc = safeParseJsonObject(cloudActiveRaw);
    activeWorkspaceChanged = localActiveRaw !== cloudActiveRaw;
  }

  if (typeof window !== 'undefined') {
    const prevSnapshot = new Map<string, string>();
    const existingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (isSyncedStorageKey(k)) {
        existingKeys.push(k);
        const val = window.localStorage.getItem(k);
        if (typeof val === 'string') prevSnapshot.set(k, val);
      }
    }
    const prevTabsRaw = window.localStorage.getItem(WORKSPACE_TABS_KEY);
    if (typeof prevTabsRaw === 'string') {
      prevSnapshot.set(WORKSPACE_TABS_KEY, prevTabsRaw);
    }

    const writtenKeys = new Set<string>();
    suppressStorageHook = true;
    try {
      for (const [k, v] of Object.entries(incomingStorage)) {
        if (isSyncedStorageKey(k) && typeof v === 'string') {
          window.localStorage.setItem(k, v);
          writtenKeys.add(k);
        }
      }
      window.localStorage.setItem(
        WORKSPACE_TABS_KEY,
        JSON.stringify({ tabs: nextTabs, activeTabId: nextActiveTabId })
      );
      writtenKeys.add(WORKSPACE_TABS_KEY);
      for (const k of existingKeys) {
        if (!(k in incomingStorage)) {
          window.localStorage.removeItem(k);
        }
      }
    } catch (err) {
      // Transactional rollback: restore all prior synced keys so quota errors never leave mixed state.
      try {
        for (const k of writtenKeys) {
          if (!prevSnapshot.has(k)) {
            window.localStorage.removeItem(k);
          }
        }
        for (const [k, v] of prevSnapshot.entries()) {
          window.localStorage.setItem(k, v);
        }
      } catch {
        // ignore secondary rollback failure
      }
      throw err;
    } finally {
      suppressStorageHook = false;
    }

    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_APPLIED_EVENT));
  }

  return {
    tabs: nextTabs,
    activeTabId: nextActiveTabId,
    theme: nextTheme,
    activeTabChanged,
    activeWorkspaceDoc,
    activeWorkspaceChanged,
    remoteFocusedSymbol,
    remoteFocusedTabId,
    backupSaved,
  };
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
      'X-GZ-Requested-With': '1',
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
      'X-GZ-Requested-With': '1',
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
      'X-GZ-Requested-With': '1',
    },
  });
}

export interface SyncRemoteEvent {
  exists?: boolean;
  revision: number;
  updatedAt: number;
  deviceId: string | null;
  clientHash: string | null;
}

export function subscribeCloudSyncEvents(handlers: {
  onMeta?: (ev: SyncRemoteEvent) => void;
  onUpdate?: (ev: SyncRemoteEvent) => void;
  onStatusChange?: (connected: boolean) => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  const source = new EventSource('/api/sync/events');

  const handleParsedEvent = (
    raw: Event,
    cb?: (ev: SyncRemoteEvent) => void
  ) => {
    if (!cb) return;
    const msg = raw as MessageEvent<string>;
    if (!msg?.data) return;
    try {
      const parsed = JSON.parse(msg.data) as SyncRemoteEvent;
      if (parsed && typeof parsed === 'object') {
        cb(parsed);
      }
    } catch {
      // ignore malformed SSE event payload
    }
  };

  const onOpen = () => {
    handlers.onStatusChange?.(true);
  };
  const onError = () => {
    handlers.onStatusChange?.(false);
  };
  const onMetaEvt = (ev: Event) => handleParsedEvent(ev, handlers.onMeta);
  const onUpdateEvt = (ev: Event) => handleParsedEvent(ev, handlers.onUpdate);

  source.addEventListener('open', onOpen);
  source.addEventListener('error', onError);
  source.addEventListener('sync_meta', onMetaEvt);
  source.addEventListener('sync_update', onUpdateEvt);

  return () => {
    source.removeEventListener('open', onOpen);
    source.removeEventListener('error', onError);
    source.removeEventListener('sync_meta', onMetaEvt);
    source.removeEventListener('sync_update', onUpdateEvt);
    source.close();
  };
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
  if (data.state) {
    data.state = normalizeCloudStateKeys(data.state);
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
      'X-GZ-Requested-With': '1',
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
