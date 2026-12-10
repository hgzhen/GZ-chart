import { notifySyncedStorageChange } from './cloudSync';

export type TradePnlDisplayMode = 'money' | 'percent' | 'r' | 'full';
export type TradeLabelAlignment = 'right' | 'left';

export interface PaperTradeDisplaySettings {
  showPositions: boolean;
  showPendingOrders: boolean;
  showSlTpLines: boolean;
  showSlTpZones: boolean;
  showExecutionMarkers: boolean;
  showContextQuickOrder: boolean;
  pnlDisplayMode: TradePnlDisplayMode;
  labelAlignment: TradeLabelAlignment;
}

export const PAPER_DISPLAY_SETTINGS_KEY = 'gzchart-paper-display-settings-v1';

export const DEFAULT_PAPER_DISPLAY_SETTINGS: PaperTradeDisplaySettings = {
  showPositions: true,
  showPendingOrders: true,
  showSlTpLines: true,
  showSlTpZones: true,
  showExecutionMarkers: true,
  showContextQuickOrder: true,
  pnlDisplayMode: 'money',
  labelAlignment: 'right',
};

const VALID_PNL_MODES = new Set<TradePnlDisplayMode>(['money', 'percent', 'r', 'full']);
const VALID_ALIGNMENTS = new Set<TradeLabelAlignment>(['right', 'left']);

export function sanitizePaperDisplaySettings(raw: unknown): PaperTradeDisplaySettings {
  const obj =
    raw && typeof raw === 'object' ? (raw as Partial<PaperTradeDisplaySettings>) : {};
  return {
    showPositions:
      typeof obj.showPositions === 'boolean'
        ? obj.showPositions
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showPositions,
    showPendingOrders:
      typeof obj.showPendingOrders === 'boolean'
        ? obj.showPendingOrders
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showPendingOrders,
    showSlTpLines:
      typeof obj.showSlTpLines === 'boolean'
        ? obj.showSlTpLines
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showSlTpLines,
    showSlTpZones:
      typeof obj.showSlTpZones === 'boolean'
        ? obj.showSlTpZones
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showSlTpZones,
    showExecutionMarkers:
      typeof obj.showExecutionMarkers === 'boolean'
        ? obj.showExecutionMarkers
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showExecutionMarkers,
    showContextQuickOrder:
      typeof obj.showContextQuickOrder === 'boolean'
        ? obj.showContextQuickOrder
        : DEFAULT_PAPER_DISPLAY_SETTINGS.showContextQuickOrder,
    pnlDisplayMode:
      typeof obj.pnlDisplayMode === 'string' &&
      VALID_PNL_MODES.has(obj.pnlDisplayMode as TradePnlDisplayMode)
        ? (obj.pnlDisplayMode as TradePnlDisplayMode)
        : DEFAULT_PAPER_DISPLAY_SETTINGS.pnlDisplayMode,
    labelAlignment:
      typeof obj.labelAlignment === 'string' &&
      VALID_ALIGNMENTS.has(obj.labelAlignment as TradeLabelAlignment)
        ? (obj.labelAlignment as TradeLabelAlignment)
        : DEFAULT_PAPER_DISPLAY_SETTINGS.labelAlignment,
  };
}

export function formatPositionPnlBadge(
  pnlInfo: { netEstPnl: number; returnPct: number; rNow: number | null },
  mode: TradePnlDisplayMode
): string {
  const moneyStr = `${pnlInfo.netEstPnl >= 0 ? '+' : '-'}$${Math.abs(pnlInfo.netEstPnl).toFixed(2)}`;
  if (mode === 'money') return moneyStr;

  const pctStr = `${pnlInfo.returnPct >= 0 ? '+' : '-'}${Math.abs(pnlInfo.returnPct).toFixed(2)}%`;
  if (mode === 'percent') return pctStr;

  const hasR = pnlInfo.rNow !== null && Number.isFinite(pnlInfo.rNow);
  const rStr = hasR
    ? `${(pnlInfo.rNow as number) >= 0 ? '+' : '-'}${Math.abs(pnlInfo.rNow as number).toFixed(2)}R`
    : null;

  if (mode === 'r') {
    return rStr ?? moneyStr;
  }

  return rStr ? `${moneyStr} (${pctStr} · ${rStr})` : `${moneyStr} (${pctStr})`;
}

function sameSettings(
  a: PaperTradeDisplaySettings,
  b: PaperTradeDisplaySettings
): boolean {
  return (
    a.showPositions === b.showPositions &&
    a.showPendingOrders === b.showPendingOrders &&
    a.showSlTpLines === b.showSlTpLines &&
    a.showSlTpZones === b.showSlTpZones &&
    a.showExecutionMarkers === b.showExecutionMarkers &&
    a.showContextQuickOrder === b.showContextQuickOrder &&
    a.pnlDisplayMode === b.pnlDisplayMode &&
    a.labelAlignment === b.labelAlignment
  );
}

export class PaperDisplaySettingsStore {
  private settings: PaperTradeDisplaySettings = { ...DEFAULT_PAPER_DISPLAY_SETTINGS };
  private listeners = new Set<() => void>();

  constructor(autoLoad = true) {
    if (autoLoad) {
      this.load();
    }
  }

  private load(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(PAPER_DISPLAY_SETTINGS_KEY);
      if (!raw) return;
      this.settings = sanitizePaperDisplaySettings(JSON.parse(raw));
    } catch {
      // ignore malformed storage
    }
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(PAPER_DISPLAY_SETTINGS_KEY, JSON.stringify(this.settings));
      notifySyncedStorageChange(PAPER_DISPLAY_SETTINGS_KEY);
    } catch {
      // ignore quota failures
    }
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  }

  getSnapshot(): PaperTradeDisplaySettings {
    return this.settings;
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  update(patch: Partial<PaperTradeDisplaySettings>): void {
    const next = sanitizePaperDisplaySettings({ ...this.settings, ...patch });
    if (sameSettings(this.settings, next)) return;
    this.settings = next;
    this.persist();
    this.emit();
  }

  reset(): void {
    this.update({ ...DEFAULT_PAPER_DISPLAY_SETTINGS });
  }

  reloadFromStorage(): void {
    const prev = this.settings;
    let next: PaperTradeDisplaySettings = { ...DEFAULT_PAPER_DISPLAY_SETTINGS };
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(PAPER_DISPLAY_SETTINGS_KEY);
        if (raw) {
          next = sanitizePaperDisplaySettings(JSON.parse(raw));
        }
      }
    } catch {
      // ignore corrupted storage
    }
    if (sameSettings(prev, next)) return;
    this.settings = next;
    this.emit();
  }
}

export const paperDisplaySettings = new PaperDisplaySettingsStore(true);

if (typeof window !== 'undefined') {
  window.addEventListener('gz:cloud-sync-applied', () => {
    paperDisplaySettings.reloadFromStorage();
  });
}
