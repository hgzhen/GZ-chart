import { useEffect, useState } from 'react';
import { CLOUD_SYNC_APPLIED_EVENT, notifySyncedStorageChange } from './cloudSync';

export const PERSONAL_INDICATORS_KEY = 'gzchart-personal-indicators-v1';
export const PERSONAL_INDICATORS_CHANGED_EVENT = 'gzchart-personal-indicators-changed';

export interface PersonalIndicatorItem {
  id: string;
  name: string;
  source: string;
  language: 'pine';
  createdAt: number;
  updatedAt: number;
}

export interface SavePersonalIndicatorInput {
  id?: string | null;
  name?: string;
  source: string;
}

const memoryStorageFallback = new Map<string, string>();

function readRawStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // fallback below
  }
  return memoryStorageFallback.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    } else {
      memoryStorageFallback.set(key, value);
    }
  } catch {
    memoryStorageFallback.set(key, value);
  }
  notifySyncedStorageChange(key);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PERSONAL_INDICATORS_CHANGED_EVENT));
  }
}

/**
 * Extract the display title from a Pine script's `indicator(...)` / `strategy(...)`
 * or `study(...)` declaration, returning an empty string if none is declared.
 */
export function extractPineIndicatorTitle(source: string): string {
  const src = String(source || '');
  const declMatch = /\b(?:indicator|strategy|study)\s*\(([^)]*)\)/i.exec(src);
  if (!declMatch) return '';
  const args = declMatch[1] || '';

  const namedTitle = /\b(?:title|shorttitle)\s*=\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')/i.exec(
    args
  );
  if (namedTitle) {
    return (namedTitle[1] ?? namedTitle[2] ?? '').replace(/\\(["'])/g, '$1').trim();
  }

  const positional = /^\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')/.exec(args);
  if (positional) {
    return (positional[1] ?? positional[2] ?? '').replace(/\\(["'])/g, '$1').trim();
  }

  return '';
}

function generateId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `pi-${crypto.randomUUID().slice(0, 8)}`;
    }
  } catch {
    // ignore
  }
  return `pi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizePersonalItem(raw: unknown): PersonalIndicatorItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
  const source = typeof r.source === 'string' ? r.source : '';
  if (!id || !source.trim()) return null;
  const nameRaw = typeof r.name === 'string' ? r.name.trim() : '';
  const name = nameRaw || extractPineIndicatorTitle(source) || '未命名指标';
  const now = Date.now();
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : now;
  const updatedAt =
    typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : createdAt;
  return {
    id,
    name,
    source,
    language: 'pine',
    createdAt,
    updatedAt,
  };
}

function sortItems(items: PersonalIndicatorItem[]): PersonalIndicatorItem[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
}

export function loadPersonalIndicators(): PersonalIndicatorItem[] {
  const raw = readRawStorage(PERSONAL_INDICATORS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: PersonalIndicatorItem[] = [];
    for (const entry of parsed) {
      const item = normalizePersonalItem(entry);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return sortItems(out);
  } catch {
    return [];
  }
}

export function getPersonalIndicatorById(id: string | null | undefined): PersonalIndicatorItem | null {
  if (!id) return null;
  return loadPersonalIndicators().find((item) => item.id === id) ?? null;
}

export function savePersonalIndicator(input: SavePersonalIndicatorInput): PersonalIndicatorItem {
  const source = String(input.source ?? '');
  if (!source.trim()) {
    throw new Error('脚本源码不能为空');
  }
  const items = loadPersonalIndicators();
  const now = Date.now();
  const existingIdx = input.id ? items.findIndex((x) => x.id === input.id) : -1;
  const requestedName = typeof input.name === 'string' ? input.name.trim() : '';
  const resolvedName =
    requestedName ||
    (existingIdx >= 0 ? items[existingIdx].name : '') ||
    extractPineIndicatorTitle(source) ||
    '未命名指标';

  if (existingIdx >= 0) {
    const updated: PersonalIndicatorItem = {
      ...items[existingIdx],
      name: resolvedName,
      source,
      updatedAt: now,
    };
    const next = [...items];
    next[existingIdx] = updated;
    writeRawStorage(PERSONAL_INDICATORS_KEY, JSON.stringify(sortItems(next)));
    return updated;
  }

  const created: PersonalIndicatorItem = {
    id: generateId(),
    name: resolvedName,
    source,
    language: 'pine',
    createdAt: now,
    updatedAt: now,
  };
  writeRawStorage(PERSONAL_INDICATORS_KEY, JSON.stringify(sortItems([created, ...items])));
  return created;
}

export function renamePersonalIndicator(id: string, name: string): PersonalIndicatorItem | null {
  const nextName = name.trim();
  if (!nextName) return null;
  const items = loadPersonalIndicators();
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  const updated: PersonalIndicatorItem = {
    ...items[idx],
    name: nextName,
    updatedAt: Date.now(),
  };
  const next = [...items];
  next[idx] = updated;
  writeRawStorage(PERSONAL_INDICATORS_KEY, JSON.stringify(sortItems(next)));
  return updated;
}

export function deletePersonalIndicator(id: string): boolean {
  const items = loadPersonalIndicators();
  const next = items.filter((x) => x.id !== id);
  if (next.length === items.length) return false;
  writeRawStorage(PERSONAL_INDICATORS_KEY, JSON.stringify(next));
  return true;
}

export function subscribePersonalIndicators(
  cb: (items: PersonalIndicatorItem[]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => cb(loadPersonalIndicators());
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === PERSONAL_INDICATORS_KEY) emit();
  };
  window.addEventListener(PERSONAL_INDICATORS_CHANGED_EVENT, emit);
  window.addEventListener(CLOUD_SYNC_APPLIED_EVENT, emit);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PERSONAL_INDICATORS_CHANGED_EVENT, emit);
    window.removeEventListener(CLOUD_SYNC_APPLIED_EVENT, emit);
    window.removeEventListener('storage', onStorage);
  };
}

export function usePersonalIndicators(): PersonalIndicatorItem[] {
  const [items, setItems] = useState<PersonalIndicatorItem[]>(() => loadPersonalIndicators());
  useEffect(() => {
    setItems(loadPersonalIndicators());
    return subscribePersonalIndicators(setItems);
  }, []);
  return items;
}
