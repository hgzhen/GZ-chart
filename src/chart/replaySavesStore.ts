import { useEffect, useState } from 'react';
import { notifySyncedStorageChange } from './cloudSync';
import { sanitizeBrokerSnapshot, type ReplayBrokerSnapshot } from './replayBroker';
import { toFullTvSymbol } from './tradingViewProvider';

export const REPLAY_SAVES_STORAGE_KEY = 'gzchart-replay-saves-v1';
const MAX_MANUAL_SAVES = 30;
const AUTO_RECORD_ID = 'auto-checkpoint';

export interface ReplaySaveRecord {
  id: string;
  name: string;
  kind: 'auto' | 'manual';
  symbol: string;
  timeframe: string;
  cursorTime: number;
  intervalMs: number;
  savedAt: number;
  brokerSnapshot: ReplayBrokerSnapshot;
}

export interface ReplaySavesState {
  autoCheckpoint: ReplaySaveRecord | null;
  manualSaves: ReplaySaveRecord[];
}

export function formatReplaySymbolShort(symbol: string): string {
  const full = toFullTvSymbol(symbol || '');
  const idx = full.indexOf(':');
  return idx !== -1 ? full.slice(idx + 1) : full;
}

export function formatReplayTfLabel(tf: string): string {
  const s = String(tf || '5').trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (n >= 60 && n % 60 === 0) return `${n / 60}h`;
    return `${n}m`;
  }
  return s;
}

export function formatReplaySaveTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function formatReplayShortTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function makeSaveId(): string {
  return `rps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeSaveRecord(raw: unknown, forcedKind?: 'auto' | 'manual'): ReplaySaveRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const symbol = typeof o.symbol === 'string' ? toFullTvSymbol(o.symbol) : '';
  const cursorTime = Number(o.cursorTime);
  if (!symbol || !Number.isFinite(cursorTime) || cursorTime <= 0) return null;

  const kind: 'auto' | 'manual' =
    forcedKind ?? (o.kind === 'auto' ? 'auto' : 'manual');
  const timeframe = typeof o.timeframe === 'string' && o.timeframe.trim() ? o.timeframe.trim() : '5';
  const rawInterval = Number(o.intervalMs);
  const intervalMs = Number.isFinite(rawInterval) && rawInterval > 0 ? rawInterval : 1000;
  const rawSavedAt = Number(o.savedAt);
  const savedAt = Number.isFinite(rawSavedAt) && rawSavedAt > 0 ? rawSavedAt : Date.now();
  const defaultName =
    kind === 'auto'
      ? `${formatReplaySymbolShort(symbol)} ${formatReplayTfLabel(timeframe)} · 上次断点`
      : `${formatReplaySymbolShort(symbol)} ${formatReplayTfLabel(timeframe)} · ${formatReplayShortTime(cursorTime)}`;
  const name =
    typeof o.name === 'string' && o.name.trim()
      ? o.name.trim().slice(0, 40)
      : defaultName;

  return {
    id: kind === 'auto' ? AUTO_RECORD_ID : typeof o.id === 'string' && o.id ? o.id : makeSaveId(),
    name,
    kind,
    symbol,
    timeframe,
    cursorTime,
    intervalMs,
    savedAt,
    brokerSnapshot: sanitizeBrokerSnapshot(o.brokerSnapshot),
  };
}

function readSavesFromStorage(): ReplaySavesState {
  if (typeof window === 'undefined') {
    return { autoCheckpoint: null, manualSaves: [] };
  }
  try {
    const raw = window.localStorage.getItem(REPLAY_SAVES_STORAGE_KEY);
    if (!raw) return { autoCheckpoint: null, manualSaves: [] };
    const parsed = JSON.parse(raw) as Partial<ReplaySavesState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { autoCheckpoint: null, manualSaves: [] };
    }
    const autoCheckpoint = normalizeSaveRecord(parsed.autoCheckpoint, 'auto');
    const manualSaves = (Array.isArray(parsed.manualSaves) ? parsed.manualSaves : [])
      .map((item) => normalizeSaveRecord(item, 'manual'))
      .filter((x): x is ReplaySaveRecord => x !== null)
      .slice(0, MAX_MANUAL_SAVES);
    return { autoCheckpoint, manualSaves };
  } catch {
    return { autoCheckpoint: null, manualSaves: [] };
  }
}

let memoryState: ReplaySavesState | null = null;
const listeners = new Set<() => void>();

function getSnapshot(): ReplaySavesState {
  if (memoryState === null) {
    memoryState = readSavesFromStorage();
  }
  return memoryState;
}

function notifyListeners(): void {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  }
}

function commitState(next: ReplaySavesState, notifyCloud = true): void {
  memoryState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(REPLAY_SAVES_STORAGE_KEY, JSON.stringify(next));
      if (notifyCloud) {
        notifySyncedStorageChange(REPLAY_SAVES_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }
  notifyListeners();
}

if (typeof window !== 'undefined') {
  const reloadFromDisk = () => {
    memoryState = readSavesFromStorage();
    notifyListeners();
  };
  window.addEventListener('storage', (e) => {
    if (e.key === REPLAY_SAVES_STORAGE_KEY) reloadFromDisk();
  });
  window.addEventListener('gz:cloud-sync-applied', reloadFromDisk);
}

export interface SaveReplayProgressInput {
  name?: string;
  symbol: string;
  timeframe: string;
  cursorTime: number;
  intervalMs: number;
  brokerSnapshot: ReplayBrokerSnapshot;
}

export function saveAutoReplayCheckpoint(
  input: SaveReplayProgressInput,
  opts?: { notifyCloud?: boolean }
): ReplaySaveRecord | null {
  const fullSym = toFullTvSymbol(input.symbol || '');
  if (!fullSym || !Number.isFinite(input.cursorTime) || input.cursorTime <= 0) return null;

  const tf = String(input.timeframe || '5').trim() || '5';
  const record: ReplaySaveRecord = {
    id: AUTO_RECORD_ID,
    name: `${formatReplaySymbolShort(fullSym)} ${formatReplayTfLabel(tf)} · 上次断点`,
    kind: 'auto',
    symbol: fullSym,
    timeframe: tf,
    cursorTime: input.cursorTime,
    intervalMs: Number.isFinite(input.intervalMs) && input.intervalMs > 0 ? input.intervalMs : 1000,
    savedAt: Date.now(),
    brokerSnapshot: sanitizeBrokerSnapshot(input.brokerSnapshot),
  };

  const cur = getSnapshot();
  commitState(
    {
      autoCheckpoint: record,
      manualSaves: cur.manualSaves,
    },
    opts?.notifyCloud ?? true
  );
  return record;
}

export function clearAutoReplayCheckpoint(): void {
  const cur = getSnapshot();
  if (!cur.autoCheckpoint) return;
  commitState({ autoCheckpoint: null, manualSaves: cur.manualSaves }, true);
}

export function saveManualReplayRecord(input: SaveReplayProgressInput): ReplaySaveRecord | null {
  const fullSym = toFullTvSymbol(input.symbol || '');
  if (!fullSym || !Number.isFinite(input.cursorTime) || input.cursorTime <= 0) return null;

  const tf = String(input.timeframe || '5').trim() || '5';
  const cleanName = typeof input.name === 'string' ? input.name.trim().slice(0, 40) : '';
  const defaultName = `${formatReplaySymbolShort(fullSym)} ${formatReplayTfLabel(tf)} · ${formatReplayShortTime(input.cursorTime)}`;

  const record: ReplaySaveRecord = {
    id: makeSaveId(),
    name: cleanName || defaultName,
    kind: 'manual',
    symbol: fullSym,
    timeframe: tf,
    cursorTime: input.cursorTime,
    intervalMs: Number.isFinite(input.intervalMs) && input.intervalMs > 0 ? input.intervalMs : 1000,
    savedAt: Date.now(),
    brokerSnapshot: sanitizeBrokerSnapshot(input.brokerSnapshot),
  };

  const cur = getSnapshot();
  commitState(
    {
      autoCheckpoint: cur.autoCheckpoint,
      manualSaves: [record, ...cur.manualSaves].slice(0, MAX_MANUAL_SAVES),
    },
    true
  );
  return record;
}

export function renameManualReplayRecord(id: string, nextName: string): void {
  const clean = nextName.trim().slice(0, 40);
  if (!clean) return;
  const cur = getSnapshot();
  let changed = false;
  const nextManual = cur.manualSaves.map((item) => {
    if (item.id !== id) return item;
    if (item.name === clean) return item;
    changed = true;
    return { ...item, name: clean };
  });
  if (!changed) return;
  commitState({ autoCheckpoint: cur.autoCheckpoint, manualSaves: nextManual }, true);
}

export function deleteManualReplayRecord(id: string): void {
  const cur = getSnapshot();
  const nextManual = cur.manualSaves.filter((item) => item.id !== id);
  if (nextManual.length === cur.manualSaves.length) return;
  commitState({ autoCheckpoint: cur.autoCheckpoint, manualSaves: nextManual }, true);
}

export function useReplaySaves(): ReplaySavesState {
  const [state, setState] = useState<ReplaySavesState>(() => getSnapshot());

  useEffect(() => {
    const sync = () => setState(getSnapshot());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return state;
}
