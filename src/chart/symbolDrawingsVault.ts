import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { CLOUD_SYNC_APPLIED_EVENT, notifySyncedStorageChange } from './cloudSync';

interface SerializedDrawingsDoc {
  version: number;
  drawings: unknown[];
  groups?: unknown[];
}

interface SymbolDrawingsVaultDoc {
  version: 1;
  bySymbol: Record<string, SerializedDrawingsDoc>;
}

const SYMBOL_VAULT_PREFIX = 'gzchart-sym-drawings-';

function normalizeSymbolKey(raw: string | null | undefined): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  return s.startsWith('TV:') ? s.slice(3) : s;
}

function normalizeDrawingsDoc(raw: unknown): SerializedDrawingsDoc {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as { drawings?: unknown; groups?: unknown };
    const drawings = Array.isArray(obj.drawings) ? [...obj.drawings] : [];
    const groups = Array.isArray(obj.groups) && obj.groups.length > 0 ? [...obj.groups] : undefined;
    return groups ? { version: 1, drawings, groups } : { version: 1, drawings };
  }
  return { version: 1, drawings: [] };
}

function readVault(vaultKey: string): SymbolDrawingsVaultDoc {
  if (typeof window === 'undefined') return { version: 1, bySymbol: {} };
  try {
    const raw = window.localStorage.getItem(vaultKey);
    if (!raw) return { version: 1, bySymbol: {} };
    const parsed = JSON.parse(raw) as { bySymbol?: Record<string, unknown> } | null;
    const bySymbol: Record<string, SerializedDrawingsDoc> = {};
    if (parsed && typeof parsed === 'object' && parsed.bySymbol && typeof parsed.bySymbol === 'object') {
      for (const [sym, doc] of Object.entries(parsed.bySymbol)) {
        const key = normalizeSymbolKey(sym);
        if (key) bySymbol[key] = normalizeDrawingsDoc(doc);
      }
    }
    return { version: 1, bySymbol };
  } catch {
    return { version: 1, bySymbol: {} };
  }
}

function writeVault(vaultKey: string, doc: SymbolDrawingsVaultDoc, notify = true): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(vaultKey, JSON.stringify(doc));
    if (notify) notifySyncedStorageChange(vaultKey);
  } catch {
    // ignore quota errors
  }
}

interface CellLike {
  id: string;
  chart: {
    symbol?: string;
    drawings?: {
      toJSON?: () => SerializedDrawingsDoc;
      fromJSON?: (doc: SerializedDrawingsDoc) => void;
    };
    on?: (evt: string, cb: (payload?: Record<string, unknown>) => void) => () => void;
  };
}

export function installSymbolDrawingsVault(ws: VelaWorkspace, persistKey: string): () => void {
  const tabId = persistKey.startsWith('gzchart-mkt-')
    ? persistKey.slice('gzchart-mkt-'.length)
    : persistKey;
  const vaultKey = `${SYMBOL_VAULT_PREFIX}${tabId}`;

  const wsAny = ws as unknown as {
    cells?: () => CellLike[];
    active?: CellLike | null;
    on?: (evt: string, cb: () => void) => () => void;
  };

  const unsubs: Array<() => void> = [];
  const hookedCharts = new WeakSet<object>();
  const swappingCells = new Set<string>();
  const cellSymbolMap = new Map<string, string>();
  let cloudApplyUntil = 0;

  const onCloudSyncApplied = () => {
    cloudApplyUntil = Date.now() + 2000;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(CLOUD_SYNC_APPLIED_EVENT, onCloudSyncApplied);
    unsubs.push(() => window.removeEventListener(CLOUD_SYNC_APPLIED_EVENT, onCloudSyncApplied));
  }

  const saveCellSymbolDoc = (cell: CellLike, symbolKey: string, notify = true) => {
    if (!symbolKey || !cell.chart.drawings?.toJSON) return;
    const vault = readVault(vaultKey);
    const currentDoc = normalizeDrawingsDoc(cell.chart.drawings.toJSON());
    const prevSerialized = JSON.stringify(vault.bySymbol[symbolKey] ?? null);
    const nextSerialized = JSON.stringify(currentDoc);
    if (prevSerialized === nextSerialized) return;
    vault.bySymbol[symbolKey] = currentDoc;
    writeVault(vaultKey, vault, notify);
  };

  const hookCell = (cell: CellLike) => {
    if (!cell?.chart || hookedCharts.has(cell.chart)) return;
    hookedCharts.add(cell.chart);

    const initSym = normalizeSymbolKey(cell.chart.symbol);
    if (initSym) {
      cellSymbolMap.set(cell.id, initSym);
      const initDoc = normalizeDrawingsDoc(cell.chart.drawings?.toJSON?.());
      const vault = readVault(vaultKey);
      if (initDoc.drawings.length > 0 || !(initSym in vault.bySymbol)) {
        vault.bySymbol[initSym] = initDoc;
        writeVault(vaultKey, vault, false);
      }
    }

    const onDrawingMutated = (payload?: Record<string, unknown>) => {
      if (swappingCells.has(cell.id) || Date.now() < cloudApplyUntil) return;
      if (payload?.cause === 'load') return;
      const curSym = normalizeSymbolKey(cell.chart.symbol) || cellSymbolMap.get(cell.id) || '';
      if (curSym) {
        saveCellSymbolDoc(cell, curSym, true);
      }
    };

    for (const evt of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:replaced']) {
      const u = cell.chart.on?.(evt, onDrawingMutated);
      if (typeof u === 'function') unsubs.push(u);
    }

    const uMarket = cell.chart.on?.('market:changed', (payload) => {
      const prevObj = payload?.prev as { symbol?: string } | undefined;
      const prevSym =
        normalizeSymbolKey(prevObj?.symbol) || cellSymbolMap.get(cell.id) || '';
      const nextSym = normalizeSymbolKey(
        (typeof payload?.symbol === 'string' ? payload.symbol : undefined) || cell.chart.symbol
      );
      if (!nextSym) return;
      if (prevSym === nextSym) {
        cellSymbolMap.set(cell.id, nextSym);
        return;
      }

      if (Date.now() < cloudApplyUntil) {
        cellSymbolMap.set(cell.id, nextSym);
        return;
      }

      if (prevSym) {
        saveCellSymbolDoc(cell, prevSym, false);
      }
      const vault = readVault(vaultKey);
      const nextDoc = vault.bySymbol[nextSym] ?? { version: 1, drawings: [] };
      cellSymbolMap.set(cell.id, nextSym);
      if (cell.chart.drawings?.fromJSON) {
        swappingCells.add(cell.id);
        try {
          cell.chart.drawings.fromJSON(nextDoc);
        } finally {
          swappingCells.delete(cell.id);
        }
      }
    });
    if (typeof uMarket === 'function') unsubs.push(uMarket);
  };

  const scanCells = () => {
    const cells =
      typeof wsAny.cells === 'function' ? wsAny.cells() : wsAny.active ? [wsAny.active] : [];
    for (const cell of cells) {
      hookCell(cell);
    }
  };

  scanCells();
  const uCreated = wsAny.on?.('cell:created', scanCells);
  if (typeof uCreated === 'function') unsubs.push(uCreated);

  return () => {
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // ignore
      }
    }
  };
}
