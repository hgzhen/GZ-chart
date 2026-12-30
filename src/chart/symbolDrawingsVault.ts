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
  symbol?: string;
  chart: {
    symbol?: string;
    market?: { symbol?: string } | null;
    drawings?: {
      toJSON?: () => SerializedDrawingsDoc;
      fromJSON?: (doc: SerializedDrawingsDoc) => void;
    };
    on?: (evt: string, cb: (payload?: Record<string, unknown>) => void) => () => void;
  };
}

function resolveCellSymbol(cell: CellLike | null | undefined): string {
  if (!cell) return '';
  return (
    normalizeSymbolKey(cell.symbol) ||
    normalizeSymbolKey(cell.chart?.market?.symbol) ||
    normalizeSymbolKey(cell.chart?.symbol)
  );
}

export function installSymbolDrawingsVault(ws: VelaWorkspace, persistKey: string): () => void {
  const tabId = persistKey.startsWith('gzchart-mkt-')
    ? persistKey.slice('gzchart-mkt-'.length)
    : persistKey;
  const vaultKey = `${SYMBOL_VAULT_PREFIX}${tabId}`;

  const wsAny = ws as unknown as {
    cells?: () => CellLike[];
    active?: CellLike | null;
    on?: (evt: string, cb: (payload?: { id?: string; cell?: CellLike }) => void) => () => void;
  };

  const unsubs: Array<() => void> = [];
  const hookedCharts = new WeakSet<object>();
  const swappingCells = new Set<string>();
  const loadedDrawingSymbol = new Map<string, string>();
  let cloudApplyUntil = 0;

  const getCells = () =>
    typeof wsAny.cells === 'function' ? wsAny.cells() : wsAny.active ? [wsAny.active] : [];

  const onCloudSyncApplied = () => {
    cloudApplyUntil = Date.now() + 2000;
    for (const cell of getCells()) {
      const sym = resolveCellSymbol(cell);
      if (sym) loadedDrawingSymbol.set(cell.id, sym);
    }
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

    const initSym = resolveCellSymbol(cell);
    if (initSym) {
      loadedDrawingSymbol.set(cell.id, initSym);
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
      // Always persist under the symbol whose drawing document is actually loaded.
      const loadedSym = loadedDrawingSymbol.get(cell.id) || resolveCellSymbol(cell);
      if (loadedSym) {
        saveCellSymbolDoc(cell, loadedSym, true);
      }
    };

    for (const evt of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:replaced']) {
      const u = cell.chart.on?.(evt, onDrawingMutated);
      if (typeof u === 'function') unsubs.push(u);
    }

    const uMarket = cell.chart.on?.('market:changed', (payload) => {
      // Do NOT trust payload.prev.symbol: fast A -> B -> C switches can cancel B before
      // B emits market:changed, leaving A's drawings still loaded inside the chart.
      const prevLoadedSym = loadedDrawingSymbol.get(cell.id) || '';
      const nextSym = normalizeSymbolKey(
        (typeof payload?.symbol === 'string' ? payload.symbol : undefined) || resolveCellSymbol(cell)
      );
      if (!nextSym) return;
      if (prevLoadedSym === nextSym) return;

      if (Date.now() < cloudApplyUntil) {
        loadedDrawingSymbol.set(cell.id, nextSym);
        return;
      }

      if (prevLoadedSym) {
        saveCellSymbolDoc(cell, prevLoadedSym, false);
      }
      const vault = readVault(vaultKey);
      const nextDoc = vault.bySymbol[nextSym] ?? { version: 1, drawings: [] };
      if (cell.chart.drawings?.fromJSON) {
        swappingCells.add(cell.id);
        try {
          cell.chart.drawings.fromJSON(nextDoc);
          loadedDrawingSymbol.set(cell.id, nextSym);
        } finally {
          swappingCells.delete(cell.id);
        }
      } else {
        loadedDrawingSymbol.set(cell.id, nextSym);
      }
    });
    if (typeof uMarket === 'function') unsubs.push(uMarket);
  };

  const scanCells = () => {
    for (const cell of getCells()) {
      hookCell(cell);
    }
  };

  scanCells();
  const uCreated = wsAny.on?.('cell:created', scanCells);
  if (typeof uCreated === 'function') unsubs.push(uCreated);
  const uDestroyed = wsAny.on?.('cell:destroyed', (payload) => {
    const id = payload?.id || payload?.cell?.id;
    if (id) {
      loadedDrawingSymbol.delete(id);
      swappingCells.delete(id);
    }
  });
  if (typeof uDestroyed === 'function') unsubs.push(uDestroyed);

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
