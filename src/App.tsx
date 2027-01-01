import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getIntlLocale, useLocale, t as tr, tf as trf } from './i18n';
import { CloudDownload, Minimize2, RotateCcw, X } from 'lucide-react';
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { VelaHost, type ActiveMarketInfo, type HostReplayState, type TopbarPortalTargets } from './chart/VelaHost';
import { loadSavedStyle } from './chart/chartTemplates';
import {
  applyCloudStateToLocal,
  clearSyncedVelaStorageWriteSuppression,
  collectLocalSyncState,
  computeStateHash,
  fetchAuthMe,
  fetchSyncMeta,
  fetchSyncState,
  flushSuppressedVelaStorageWrites,
  getAutoSyncEnabled,
  getLocalSyncMeta,
  getPageInstanceId,
  hasMeaningfulLocalCustomization,
  loadPreApplyBackup,
  loadSavedWorkspaceTabs,
  logoutAccount,
  pushSyncState,
  resetSuppressedVelaStorageWrites,
  saveWorkspaceTabs,
  setAutoSyncEnabled,
  subscribeCloudSyncEvents,
  subscribeSyncedStorageChanges,
  suppressSyncedVelaStorageWrites,
  updateLocalSyncMeta,
  WORKSPACE_TABS_KEY,
  type AuthUser,
  type SyncedStatePayload,
  type SyncRemoteEvent,
  type SyncStatus,
} from './chart/cloudSync';
import { preparePineSource } from './chart/pineCompat';
import {
  attachPineInstanceToWorkspace,
  getPineHandleMeta,
  hotUpdatePersonalLinkedInstances,
  markWorkspaceStateDirty,
  PINE_INSTANCES_CHANGED_EVENT,
} from './chart/pinePersistence';
import type { PersonalIndicatorItem } from './chart/personalIndicatorsStore';
import type { ActiveHistoricalStatus, HistoricalJumpManager } from './chart/historicalJump';
import { getChartDisplayTimeZone, wallTimeToEpochMs } from './chart/timezoneUtils';
import {
  clearReplayBarCache,
  estimateTimeframeMs,
  getReplayHistoryAnchor,
  onMarketRateLimit,
  setReplayHistoryAnchor,
  toFullSymbol,
} from './chart/marketProvider';
import type { ReplayExtenderHandle, ReplayNotice } from './chart/replayExtender';
import { replayBroker, type ReplayBar as BrokerReplayBar } from './chart/replayBroker';
import {
  clearAutoReplayCheckpoint,
  deleteManualReplayRecord,
  renameManualReplayRecord,
  saveAutoReplayCheckpoint,
  saveManualReplayRecord,
  useReplaySaves,
  type ReplaySaveRecord,
} from './chart/replaySavesStore';
import { getActiveChartBars, getLatestChartBar, onActiveBarsUpdated, setTradeOverlayMode } from './chart/replayOverlay';
import { setOrderflowReplayActive } from './chart/orderflowPlugins';
import { paperBroker } from './chart/paperBroker';
import { paperMarketSync } from './chart/paperMarketSync';
import { playAlertChime, pushAlertToast } from './chart/alertNotifications';
import { usePriceAlertEngine } from './chart/alertStore';
import {
  DEFAULT_SYNC_GROUP_OPTIONS,
  loadSyncGroupsConfig,
  multiWindowSyncBus,
  normalizeSyncGroupId,
  saveSyncGroupsConfig,
  SYNC_GROUPS_STORAGE_KEY,
  type SyncColorGroup,
  type SyncGroupId,
  type SyncGroupOptions,
  type SyncGroupsConfig,
} from './chart/multiWindowSync';
import { BrowserTabBar } from './components/BrowserTabBar';
import { MobileHeaderBar } from './components/MobileHeaderBar';
import { WorkspaceTabStrip, type WorkspaceTab } from './components/WorkspaceTabStrip';
import { RightRail, type SidePanelId } from './components/RightRail';
import {
  SidePanels,
  type OpenSymbolSearchOpts,
  type PineEditorDraft,
  type PineRunOutcome,
  type ScriptIndicatorSummary,
} from './components/SidePanels';
import { DomWidget } from './components/DomWidget';
import { SessionsClock } from './components/SessionsClock';
import { HistoricalStatusBar } from './components/HistoricalStatusBar';
import { GoToTimeModal } from './components/GoToTimeModal';
import { ExportCsvModal } from './components/ExportCsvModal';
import { AlertToastStack, type AlertCreateDraft } from './components/AlertsPanel';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { ReplayBar } from './components/ReplayBar';
import { ReplayPanel } from './components/ReplayPanel';
import { PaperTradingPanel, type PaperQuickOrderDraft } from './components/PaperTradingPanel';
import { AuthMenu } from './components/AuthMenu';
import { AuthModal } from './components/AuthModal';
import { AgentTokenModal } from './components/AgentTokenModal';
import { SyncConflictModal } from './components/SyncConflictModal';
import type { MarketCategoryFilter, MarketSourceFilter } from './chart/watchlistStore';

const INITIAL_TABS: WorkspaceTab[] = [
  { id: 'main', name: 'Main', symbol: 'BINANCE:BTCUSDT.P', timeframe: '5' },
];

const WINDOW_ACTIVE_TAB_KEY = 'gzchart-window-active-tab-v1';

interface GzchartDesktopBridge {
  isDesktop?: boolean;
  openNewWindow?: (query?: string) => void;
}

function getDesktopBridge(): GzchartDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { __gzchartDesktop?: GzchartDesktopBridge }).__gzchartDesktop;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

function readInitialTabParam(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('tab')?.trim();
    return raw || null;
  } catch {
    return null;
  }
}

function readSessionActiveTabId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(WINDOW_ACTIVE_TAB_KEY)?.trim();
    return raw || null;
  } catch {
    return null;
  }
}

interface ClosedTabUndoSnapshot {
  tab: WorkspaceTab;
  index: number;
  storageEntries: Record<string, string>;
}

function getWorkspaceStorageKeys(tabId: string): string[] {
  return [
    `gzchart-mkt-${tabId}`,
    `gzchart-sym-drawings-${tabId}`,
    `gzchart-vp-sync-init:gzchart-mkt-${tabId}`,
    `dmcharts-mkt-${tabId}`,
    `dmcharts-vp-sync-init:dmcharts-mkt-${tabId}`,
  ];
}

interface DeepLinkTarget {
  symbol: string;
  timeframe?: string;
}

function readInitialDeepLinkTarget(): DeepLinkTarget | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawSym = params.get('symbol')?.trim();
    if (!rawSym) return null;
    const symbol = toFullSymbol(rawSym);
    if (!symbol) return null;
    const rawTf = params.get('tf')?.trim();
    return {
      symbol,
      timeframe: rawTf || undefined,
    };
  } catch {
    return null;
  }
}

function applyDeepLinkToTabs(
  saved: { tabs: WorkspaceTab[]; activeTabId: string },
  target: DeepLinkTarget
): { tabs: WorkspaceTab[]; activeTabId: string } {
  const existing = saved.tabs.find((t) => toFullSymbol(t.symbol) === target.symbol);
  if (existing) {
    return {
      tabs: saved.tabs.map((t) =>
        t.id === existing.id && target.timeframe ? { ...t, timeframe: target.timeframe } : t
      ),
      activeTabId: existing.id,
    };
  }
  const hasActive = saved.tabs.some((t) => t.id === saved.activeTabId);
  const targetId = hasActive ? saved.activeTabId : saved.tabs[0]?.id;
  if (!targetId) {
    return {
      tabs: [{ id: 'main', name: 'Main', symbol: target.symbol, timeframe: target.timeframe || '5' }],
      activeTabId: 'main',
    };
  }
  return {
    tabs: saved.tabs.map((t) =>
      t.id === targetId
        ? {
            ...t,
            symbol: target.symbol,
            timeframe: target.timeframe || t.timeframe,
          }
        : t
    ),
    activeTabId: targetId,
  };
}

export function App() {
  const { t, tf } = useLocale();
  const initialTabParam = useMemo(() => readInitialTabParam(), []);
  const initialDeepLink = useMemo(() => readInitialDeepLinkTarget(), []);
  const initialDeepLinkRef = useRef<DeepLinkTarget | null>(initialDeepLink);
  const initialSavedTabs = useMemo(() => {
    const base = loadSavedWorkspaceTabs(INITIAL_TABS);
    if (initialTabParam && base.tabs.some((t) => t.id === initialTabParam)) {
      return { tabs: base.tabs, activeTabId: initialTabParam };
    }
    if (initialDeepLink) return applyDeepLinkToTabs(base, initialDeepLink);
    const sessionTabId = readSessionActiveTabId();
    if (sessionTabId && base.tabs.some((t) => t.id === sessionTabId)) {
      return { tabs: base.tabs, activeTabId: sessionTabId };
    }
    return base;
  }, [initialTabParam, initialDeepLink]);

  useEffect(() => {
    if (!initialTabParam && !initialDeepLink) return;
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
    } catch {
      // ignore history errors
    }
  }, [initialTabParam, initialDeepLink]);
  const wsRef = useRef<VelaWorkspace | null>(null);
  const velaTopbarSlotRef = useRef<HTMLDivElement | null>(null);
  const [topbarPortals, setTopbarPortals] = useState<TopbarPortalTargets>({
    leftActionsEl: null,
    themeEl: null,
  });
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadSavedStyle()?.mode ?? 'dark');
  const [tabs, setTabs] = useState<WorkspaceTab[]>(initialSavedTabs.tabs);
  const [activeTabId, setActiveTabId] = useState(initialSavedTabs.activeTabId);
  const [syncGroupsConfig, setSyncGroupsConfig] = useState<SyncGroupsConfig>(() =>
    loadSyncGroupsConfig()
  );
  const [syncPeerCounts, setSyncPeerCounts] = useState<Record<SyncColorGroup, number>>(() =>
    multiWindowSyncBus.getGroupPeerCounts()
  );
  const [activePanel, setActivePanel] = useState<SidePanelId>(null);
  const [showDom, setShowDom] = useState(false);
  const [symbolSearch, setSymbolSearch] = useState<{
    open: boolean;
    query: string;
    source: MarketSourceFilter;
    category: MarketCategoryFilter;
    watchlistOnlyHint: boolean;
    targetGroupId: string | null;
    targetGroupName?: string;
    pickOverride: ((symbol: string) => void) | null;
  }>({
    open: false,
    query: '',
    source: 'all',
    category: 'all',
    watchlistOnlyHint: false,
    targetGroupId: null,
    targetGroupName: undefined,
    pickOverride: null,
  });
  const symbolSearchOpenRef = useRef(false);
  symbolSearchOpenRef.current = symbolSearch.open;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const replayOpenRef = useRef(false);
  replayOpenRef.current = replayOpen;
  const [paperOpen, setPaperOpen] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('gzchart-paper-panel-open') === '1';
    } catch {
      return false;
    }
  });
  const [paperPanelExpanded, setPaperPanelExpanded] = useState(true);
  const [paperQuickOrderDraft, setPaperQuickOrderDraft] = useState<PaperQuickOrderDraft | null>(null);
  const paperQuickOrderSeqRef = useRef(0);
  const paperSnap = useSyncExternalStore(
    (cb) => paperBroker.subscribe(cb),
    () => paperBroker.getSnapshot()
  );
  const paperUnrealizedPnl = paperBroker.getUnrealizedPnl(null);
  const [pickingReplayCut, setPickingReplayCut] = useState(false);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayPanelExpanded, setReplayPanelExpanded] = useState(true);
  const [replaySpeedMs, setReplaySpeedMs] = useState(1000);
  const replayExtenderRef = useRef<ReplayExtenderHandle | null>(null);
  const historicalJumpRef = useRef<HistoricalJumpManager | null>(null);
  const [historicalStatus, setHistoricalStatus] = useState<ActiveHistoricalStatus | null>(null);
  const [goToOpen, setGoToOpen] = useState(false);
  const [exportCsvOpen, setExportCsvOpen] = useState(false);
  const [replayNotice, setReplayNotice] = useState<ReplayNotice | null>(null);
  const [replayState, setReplayState] = useState<HostReplayState>({
    active: false,
    playing: false,
    cursorTime: null,
    remaining: 0,
    intervalMs: 1000,
  });
  const [currentReplayBar, setCurrentReplayBar] = useState<BrokerReplayBar | null>(() => getLatestChartBar());
  const [scriptIndicators, setScriptIndicators] = useState<ScriptIndicatorSummary[]>([]);
  const [pineDraft, setPineDraft] = useState<PineEditorDraft | null>(null);
  const [marketInfo, setMarketInfo] = useState<ActiveMarketInfo>({
    symbol: 'BINANCE:BTCUSDT.P',
    timeframe: '5',
    priceStyle: 'candles',
  });
  const marketSymbolRef = useRef(marketInfo.symbol);
  marketSymbolRef.current = marketInfo.symbol;
  const marketTimeframeRef = useRef(marketInfo.timeframe);
  marketTimeframeRef.current = marketInfo.timeframe;
  const marketLastPriceRef = useRef(marketInfo.lastPrice);
  marketLastPriceRef.current = marketInfo.lastPrice;
  const replayStateRef = useRef(replayState);
  replayStateRef.current = replayState;
  const replaySpeedMsRef = useRef(replaySpeedMs);
  replaySpeedMsRef.current = replaySpeedMs;
  const resumingReplayRef = useRef(false);
  const lastAutoCheckpointAtRef = useRef(0);
  const replaySaves = useReplaySaves();
  const crosshairPriceRef = useRef<number | null>(null);
  const alertDraftSeqRef = useRef(0);
  const [alertDraft, setAlertDraft] = useState<AlertCreateDraft | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [agentTokenOpen, setAgentTokenOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [remoteNewerInfo, setRemoteNewerInfo] = useState<{ revision: number; updatedAt: number } | null>(null);
  const [syncHydrationSeq, setSyncHydrationSeq] = useState(0);
  const [syncConflict, setSyncConflict] = useState<{
    localState: SyncedStatePayload;
    cloudState: SyncedStatePayload;
    cloudRevision: number;
    cloudUpdatedAt: number;
    cloudHash: string | null;
  } | null>(null);
  const [syncConflictBusy, setSyncConflictBusy] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() => getAutoSyncEnabled());
  const [deferredSyncPending, setDeferredSyncPending] = useState(false);
  const [syncToast, setSyncToast] = useState<{
    id: number;
    message: string;
    canUndo: boolean;
    switchCloudState?: {
      state: SyncedStatePayload;
      revision: number;
      updatedAt: number;
      hash: string | null;
    } | null;
  } | null>(null);
  const [syncToastHover, setSyncToastHover] = useState(false);

  const authUserRef = useRef<AuthUser | null>(null);
  authUserRef.current = authUser;
  const autoSyncEnabledRef = useRef<boolean>(autoSyncEnabled);
  autoSyncEnabledRef.current = autoSyncEnabled;
  const tabsRef = useRef<WorkspaceTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const themeRef = useRef<'dark' | 'light'>(theme);
  themeRef.current = theme;
  const syncPendingTimerRef = useRef<number | null>(null);
  const syncMaxWaitTimerRef = useRef<number | null>(null);
  const syncApplyingTimerRef = useRef<number | null>(null);
  const pointerResumeTimerRef = useRef<number | null>(null);
  const syncDirtyRef = useRef(false);
  const dirtyDuringApplyRef = useRef(false);
  const lastAppliedHashRef = useRef<string | null>(null);
  const appliedRevisionRef = useRef<number>(0);
  const appliedUidRef = useRef<string | null>(null);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const syncApplyingRef = useRef(false);
  const syncInflightRef = useRef(false);
  const livePullInflightRef = useRef(false);
  const lastMetaCheckRef = useRef(0);
  const syncReadyForAutoRef = useRef(false);
  const isPointerDownRef = useRef(false);
  const replayActiveRef = useRef(false);
  const pendingRemoteEventRef = useRef<SyncRemoteEvent | null>(null);
  const syncToastSeqRef = useRef(0);

  usePriceAlertEngine();

  const openCreateAlertAt = useCallback((symbol: string, price?: number) => {
    setIsFullscreen((fs) => {
      if (fs) wsRef.current?.setFullscreen(false);
      return false;
    });
    const seq = ++alertDraftSeqRef.current;
    setAlertDraft({ seq, symbol, price });
    setActivePanel('alerts');
  }, []);

  useEffect(() => {
    const onCreateEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ symbol?: string; price?: number }>).detail;
      if (!detail) return;
      openCreateAlertAt(detail.symbol || marketSymbolRef.current, detail.price);
    };
    window.addEventListener('gz:create-alert-at-price', onCreateEvt);
    return () => window.removeEventListener('gz:create-alert-at-price', onCreateEvt);
  }, [openCreateAlertAt]);

  useEffect(() => {
    if (activePanel !== 'alerts') {
      setAlertDraft(null);
    }
  }, [activePanel]);

  useEffect(() => {
    const onAltA = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'a') return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      e.preventDefault();
      openCreateAlertAt(
        marketSymbolRef.current,
        crosshairPriceRef.current ?? marketLastPriceRef.current
      );
    };
    window.addEventListener('keydown', onAltA);
    return () => window.removeEventListener('keydown', onAltA);
  }, [openCreateAlertAt]);

  useEffect(() => {
    document.documentElement.setAttribute('data-of-theme', theme);
  }, [theme]);

  useEffect(() => {
    const priceStr =
      marketInfo.lastPrice !== undefined
        ? marketInfo.lastPrice.toLocaleString('en-US', { maximumFractionDigits: 2 })
        : '';
    document.title = `${marketInfo.symbol}${priceStr ? ` ${priceStr}` : ''} · GZchart`;
  }, [marketInfo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'g') {
        const target = e.target;
        if (target instanceof HTMLElement) {
          const tag = target.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
            return;
          }
        }
        e.preventDefault();
        setGoToOpen((o) => !o);
      }
    };
    const onOpenGoToEvt = () => setGoToOpen(true);
    const onOpenExportCsvEvt = () => setExportCsvOpen(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('gz:open-goto-time', onOpenGoToEvt);
    window.addEventListener('gz:open-export-csv', onOpenExportCsvEvt);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('gz:open-goto-time', onOpenGoToEvt);
      window.removeEventListener('gz:open-export-csv', onOpenExportCsvEvt);
    };
  }, []);

  useEffect(() => {
    const onToggleFullscreenKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code !== 'KeyF' && e.key.toLowerCase() !== 'f') return;
      if (goToOpen || exportCsvOpen || symbolSearchOpenRef.current) return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      const ws = wsRef.current as unknown as {
        toggleFullscreen?: () => void;
        setFullscreen: (on: boolean) => void;
        fullscreen: boolean;
      } | null;
      if (!ws) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (typeof ws.toggleFullscreen === 'function') {
        ws.toggleFullscreen();
      } else {
        ws.setFullscreen(!ws.fullscreen);
      }
    };
    window.addEventListener('keydown', onToggleFullscreenKey, true);
    return () => window.removeEventListener('keydown', onToggleFullscreenKey, true);
  }, [goToOpen, exportCsvOpen, authModalOpen, Boolean(syncConflict)]);

  const tabsInitMountedRef = useRef(false);
  const fromStorageEventRef = useRef(false);
  const lastLocalMarketRef = useRef<{ tabId: string; symbol: string; timeframe: string } | null>(null);
  const [closedTabUndoStack, setClosedTabUndoStack] = useState<ClosedTabUndoSnapshot[]>([]);
  const closedTabUndoStackRef = useRef<ClosedTabUndoSnapshot[]>([]);
  closedTabUndoStackRef.current = closedTabUndoStack;
  const pendingTabCleanupTimersRef = useRef<Map<string, number>>(new Map());

  const cancelPendingTabCleanup = useCallback((tabId: string) => {
    const timer = pendingTabCleanupTimersRef.current.get(tabId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pendingTabCleanupTimersRef.current.delete(tabId);
    }
  }, []);

  const invalidateUndoEntry = useCallback(
    (tabId: string) => {
      cancelPendingTabCleanup(tabId);
      setClosedTabUndoStack((prev) =>
        prev.some((e) => e.tab.id === tabId) ? prev.filter((e) => e.tab.id !== tabId) : prev
      );
    },
    [cancelPendingTabCleanup]
  );

  const clearWorkspaceLocalStorage = useCallback((tabId: string) => {
    if (typeof window === 'undefined' || !tabId) return;
    for (const key of getWorkspaceStorageKeys(tabId)) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore storage cleanup errors
      }
    }
  }, []);

  const finalizeClosedTabCleanup = useCallback(
    (tabId: string) => {
      cancelPendingTabCleanup(tabId);
      setClosedTabUndoStack((prev) =>
        prev.some((e) => e.tab.id === tabId) ? prev.filter((e) => e.tab.id !== tabId) : prev
      );
      const stillInMem = tabsRef.current.some((t) => t.id === tabId);
      const stillInDisk = loadSavedWorkspaceTabs(INITIAL_TABS).tabs.some((t) => t.id === tabId);
      if (!stillInMem && !stillInDisk) {
        clearWorkspaceLocalStorage(tabId);
      }
    },
    [cancelPendingTabCleanup, clearWorkspaceLocalStorage]
  );

  useEffect(() => {
    try {
      window.sessionStorage.setItem(WINDOW_ACTIVE_TAB_KEY, activeTabId);
    } catch {
      // ignore sessionStorage errors
    }
  }, [activeTabId]);

  useEffect(() => {
    if (fromStorageEventRef.current) {
      fromStorageEventRef.current = false;
      return;
    }
    saveWorkspaceTabs(tabs, activeTabId);
    if (!tabsInitMountedRef.current) {
      tabsInitMountedRef.current = true;
      return;
    }
    if (authUserRef.current && syncReadyForAutoRef.current && !syncApplyingRef.current) {
      scheduleAutoSyncRef.current?.();
    }
  }, [tabs, activeTabId, theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== WORKSPACE_TABS_KEY) return;
      const synced = loadSavedWorkspaceTabs(INITIAL_TABS);
      for (const t of synced.tabs) {
        invalidateUndoEntry(t.id);
      }
      const currentSerialized = JSON.stringify(tabsRef.current);
      const nextSerialized = JSON.stringify(synced.tabs);
      if (currentSerialized !== nextSerialized) {
        fromStorageEventRef.current = true;
        setTabs(synced.tabs);
      }
      if (!synced.tabs.some((t) => t.id === activeTabIdRef.current) && synced.tabs.length > 0) {
        fromStorageEventRef.current = true;
        setActiveTabId(synced.tabs[0].id);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [invalidateUndoEntry]);

  useEffect(() => {
    const flushPendingDeletes = () => {
      const pendingIds = Array.from(pendingTabCleanupTimersRef.current.keys());
      for (const tabId of pendingIds) {
        cancelPendingTabCleanup(tabId);
        const stillInMem = tabsRef.current.some((t) => t.id === tabId);
        const stillInDisk = loadSavedWorkspaceTabs(INITIAL_TABS).tabs.some((t) => t.id === tabId);
        if (!stillInMem && !stillInDisk) {
          clearWorkspaceLocalStorage(tabId);
        }
      }
    };
    window.addEventListener('beforeunload', flushPendingDeletes);
    return () => {
      window.removeEventListener('beforeunload', flushPendingDeletes);
      flushPendingDeletes();
    };
  }, [cancelPendingTabCleanup, clearWorkspaceLocalStorage]);

  const flushVelaPersist = useCallback(() => {
    const wsAny = wsRef.current as unknown as { persistNow?: () => void } | null;
    try {
      wsAny?.persistNow?.();
    } catch {
      // ignore if workspace unavailable
    }
  }, []);

  const handleSilentRemotePullRef = useRef<
    | ((
        triggerEv?: SyncRemoteEvent | null,
        opts?: { forceIgnoreRevision?: boolean }
      ) => Promise<'applied' | 'deferred' | 'noop' | 'error'>)
    | null
  >(null);

  const pushLocalToCloud = useCallback(
    async (opts?: {
      force?: boolean;
      keepalive?: boolean;
      allowDuringApply?: boolean;
      overrideUser?: AuthUser | null;
      overrideState?: SyncedStatePayload;
    }) => {
      const user = opts?.overrideUser ?? authUserRef.current;
      if (!user || (syncApplyingRef.current && !opts?.allowDuringApply && !opts?.force)) {
        return false;
      }
      if (syncInflightRef.current && !opts?.force) {
        syncDirtyRef.current = true;
        return false;
      }

      if (syncPendingTimerRef.current !== null) {
        window.clearTimeout(syncPendingTimerRef.current);
        syncPendingTimerRef.current = null;
      }
      if (syncMaxWaitTimerRef.current !== null) {
        window.clearTimeout(syncMaxWaitTimerRef.current);
        syncMaxWaitTimerRef.current = null;
      }
      syncDirtyRef.current = false;
      if (!opts?.overrideState) {
        flushVelaPersist();
      }

      const localState =
        opts?.overrideState ??
        collectLocalSyncState(
          tabsRef.current,
          activeTabIdRef.current,
          themeRef.current
        );
      const localHash = computeStateHash(localState);
      const meta = getLocalSyncMeta();

      if (
        !opts?.force &&
        meta.lastSyncedUid === user.id &&
        meta.lastSyncedHash === localHash &&
        meta.lastSyncedRevision > 0
      ) {
        syncReadyForAutoRef.current = true;
        if (meta.lastSyncedAt > 0) {
          setLastSyncedAt((prev) => (prev > 0 ? prev : meta.lastSyncedAt));
        }
        setSyncStatus((cur) => (cur === 'remote_newer' || cur === 'conflict' ? cur : 'synced'));
        return true;
      }

      syncInflightRef.current = true;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const pageInstanceId = getPageInstanceId();
        const baseRevision =
          appliedUidRef.current === user.id
            ? appliedRevisionRef.current
            : meta.lastSyncedUid === user.id
              ? meta.lastSyncedRevision
              : 0;
        const res = await pushSyncState({
          baseRevision,
          force: Boolean(opts?.force),
          deviceId: pageInstanceId,
          clientHash: localHash,
          state: localState,
          keepalive: opts?.keepalive,
        });

        if (!res.ok) {
          if (autoSyncEnabledRef.current) {
            const pullRes = await handleSilentRemotePullRef.current?.(null, {
              forceIgnoreRevision: true,
            });
            if (pullRes === 'noop') {
              return true;
            }
            if (pullRes === 'applied') {
              // Cloud replaced pending local edits; do not report local push as succeeded.
              return false;
            }
            if (pullRes === 'deferred') {
              setSyncStatus('remote_newer');
              return false;
            }
            setSyncError('自动拉取云端最新版本失败');
            setSyncStatus('error');
            return false;
          }

          syncReadyForAutoRef.current = false;
          setSyncStatus('conflict');
          setRemoteNewerInfo({
            revision: res.serverRevision,
            updatedAt: res.serverUpdatedAt,
          });
          try {
            const cloud = await fetchSyncState();
            if (cloud.exists && cloud.state) {
              setSyncConflict({
                localState,
                cloudState: cloud.state,
                cloudRevision: cloud.revision,
                cloudUpdatedAt: cloud.updatedAt,
                cloudHash: cloud.clientHash,
              });
            }
          } catch {
            // keep conflict banner visible even if snapshot fetch fails
          }
          return false;
        }

        appliedUidRef.current = user.id;
        appliedRevisionRef.current = res.revision;
        lastAppliedHashRef.current = localHash;
        updateLocalSyncMeta({
          lastSyncedUid: user.id,
          lastSyncedRevision: res.revision,
          lastSyncedHash: localHash,
          lastSyncedAt: res.updatedAt,
        });
        try {
          syncChannelRef.current?.postMessage({
            type: 'pushed',
            uid: user.id,
            revision: res.revision,
            updatedAt: res.updatedAt,
            deviceId: pageInstanceId,
            clientHash: localHash,
          });
        } catch {
          // ignore BroadcastChannel errors
        }
        syncReadyForAutoRef.current = true;
        setLastSyncedAt(res.updatedAt);
        setRemoteNewerInfo(null);
        setSyncStatus('synced');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '云端同步失败';
        setSyncError(msg);
        setSyncStatus('error');
        return false;
      } finally {
        syncInflightRef.current = false;
        if (syncDirtyRef.current && authUserRef.current && syncReadyForAutoRef.current) {
          if (syncPendingTimerRef.current === null) {
            syncPendingTimerRef.current = window.setTimeout(() => {
              syncPendingTimerRef.current = null;
              void pushLocalToCloud();
            }, 1500);
          }
        }
      }
    },
    [flushVelaPersist]
  );
  const pushLocalToCloudRef = useRef(pushLocalToCloud);
  pushLocalToCloudRef.current = pushLocalToCloud;

  const isUserBusyForSilentSync = useCallback(() => {
    if (isPointerDownRef.current || replayActiveRef.current) return true;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl instanceof HTMLElement) {
      const tag = activeEl.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl.isContentEditable) {
        return true;
      }
    }
    return false;
  }, []);

  const showSyncToast = useCallback(
    (payload: {
      message: string;
      canUndo: boolean;
      switchCloudState?: {
        state: SyncedStatePayload;
        revision: number;
        updatedAt: number;
        hash: string | null;
      } | null;
    }) => {
      const id = ++syncToastSeqRef.current;
      setSyncToast({ id, ...payload });
    },
    []
  );

  useEffect(() => {
    if (!syncToast || syncToastHover) return;
    const timer = window.setTimeout(() => {
      setSyncToast((cur) => (cur?.id === syncToast.id ? null : cur));
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [syncToast, syncToastHover]);

  const applyCloudSnapshot = useCallback(
    (
      user: AuthUser,
      cloudState: SyncedStatePayload,
      revision: number,
      updatedAt: number,
      cloudHash: string | null,
      opts?: {
        mode?: 'initial' | 'live' | 'manual' | 'undo';
        fromAgent?: boolean;
        showToast?: boolean;
        toastMessage?: string;
      }
    ) => {
      const mode = opts?.mode ?? 'manual';
      const preserveViewport = mode === 'live' && !opts?.fromAgent;
      const saveBackup = mode !== 'undo';

      syncApplyingRef.current = true;
      if (syncApplyingTimerRef.current !== null) {
        window.clearTimeout(syncApplyingTimerRef.current);
        syncApplyingTimerRef.current = null;
      }
      if (syncPendingTimerRef.current !== null) {
        window.clearTimeout(syncPendingTimerRef.current);
        syncPendingTimerRef.current = null;
      }
      if (syncMaxWaitTimerRef.current !== null) {
        window.clearTimeout(syncMaxWaitTimerRef.current);
        syncMaxWaitTimerRef.current = null;
      }
      syncDirtyRef.current = false;
      dirtyDuringApplyRef.current = false;
      pendingRemoteEventRef.current = null;
      setDeferredSyncPending(false);

      let appliedSucceeded = false;
      try {
        let applied: ReturnType<typeof applyCloudStateToLocal>;
        try {
          applied = applyCloudStateToLocal(cloudState, INITIAL_TABS, {
            preserveViewport,
            currentActiveTabId: activeTabIdRef.current,
            saveBackup,
          });
        } catch (err) {
          const msg =
            err instanceof Error && err.name === 'QuotaExceededError'
              ? '本地存储空间不足，无法应用云端数据，已自动回滚保留原状态'
              : '应用云端数据失败，已自动回滚保留原状态';
          setSyncError(msg);
          setSyncStatus('error');
          if (opts?.showToast) {
            showSyncToast({ message: msg, canUndo: false, switchCloudState: null });
          }
          return;
        }
        appliedSucceeded = true;
        const pendingDeepLink = mode === 'initial' ? initialDeepLinkRef.current : null;
        if (pendingDeepLink) {
          initialDeepLinkRef.current = null;
          const overridden = applyDeepLinkToTabs(
            { tabs: applied.tabs, activeTabId: applied.activeTabId },
            pendingDeepLink
          );
          applied.tabs = overridden.tabs;
          applied.activeTabId = overridden.activeTabId;
          applied.activeTabChanged = true;
        }
        const appliedState = collectLocalSyncState(
          applied.tabs,
          applied.activeTabId,
          applied.theme
        );
        const postApplyHash = computeStateHash(appliedState);
        const finalHash = preserveViewport ? postApplyHash : cloudHash || postApplyHash;

        appliedUidRef.current = user.id;
        appliedRevisionRef.current = revision;
        lastAppliedHashRef.current = finalHash;
        updateLocalSyncMeta({
          lastSyncedUid: user.id,
          lastSyncedRevision: revision,
          lastSyncedHash: finalHash,
          lastSyncedAt: updatedAt,
        });
        for (const t of applied.tabs) {
          invalidateUndoEntry(t.id);
        }
        tabsRef.current = applied.tabs;
        activeTabIdRef.current = applied.activeTabId;
        themeRef.current = applied.theme;
        setTabs(applied.tabs);
        setActiveTabId(applied.activeTabId);
        setTheme(applied.theme);
        setLastSyncedAt(updatedAt);
        setRemoteNewerInfo(null);
        setSyncConflict(null);
        setSyncError(null);
        setSyncStatus('synced');
        syncReadyForAutoRef.current = true;

        const ws = wsRef.current as unknown as {
          applyState?: (doc: unknown) => void;
        } | null;
        const canApplyInPlace =
          mode === 'live' &&
          !applied.activeTabChanged &&
          Boolean(ws?.applyState) &&
          Boolean(applied.activeWorkspaceDoc);
        if (canApplyInPlace) {
          if (applied.activeWorkspaceChanged) {
            try {
              resetSuppressedVelaStorageWrites();
              suppressSyncedVelaStorageWrites(1500);
              ws!.applyState!(applied.activeWorkspaceDoc);
            } catch {
              suppressSyncedVelaStorageWrites(1500);
              setSyncHydrationSeq((s) => s + 1);
            }
          }
        } else if (applied.activeWorkspaceChanged || applied.activeTabChanged || !ws) {
          resetSuppressedVelaStorageWrites();
          suppressSyncedVelaStorageWrites(1500);
          setSyncHydrationSeq((s) => s + 1);
        }

        if (opts?.showToast) {
          const message =
            opts.toastMessage ||
            (applied.remoteFocusedSymbol
              ? `云端已在其他品种更新（${applied.remoteFocusedSymbol}），当前视角未切换`
              : '已自动同步云端最新绘图与布局');
          showSyncToast({
            message,
            canUndo: saveBackup && applied.backupSaved,
            switchCloudState: applied.remoteFocusedSymbol
              ? {
                  state: cloudState,
                  revision,
                  updatedAt,
                  hash: cloudHash,
                }
              : null,
          });
        }
      } finally {
        if (!appliedSucceeded) {
          syncApplyingRef.current = false;
        } else {
          syncApplyingTimerRef.current = window.setTimeout(() => {
            syncApplyingTimerRef.current = null;
            syncApplyingRef.current = false;
            const hadVelaFlush = flushSuppressedVelaStorageWrites();
            const wasDirty = dirtyDuringApplyRef.current;
            dirtyDuringApplyRef.current = false;
            if ((hadVelaFlush || wasDirty) && authUserRef.current && syncReadyForAutoRef.current) {
              const curState = collectLocalSyncState(
                tabsRef.current,
                activeTabIdRef.current,
                themeRef.current
              );
              const curHash = computeStateHash(curState);
              if (curHash !== lastAppliedHashRef.current) {
                scheduleAutoSyncRef.current();
              }
            }
          }, 1500);
        }
      }
    },
    [showSyncToast]
  );

  const pullFromCloudNow = useCallback(
    async (opts?: { forceApply?: boolean }) => {
      const user = authUserRef.current;
      if (!user) return;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const cloud = await fetchSyncState();
        if (!cloud.exists || !cloud.state) {
          await pushLocalToCloud({ force: true, overrideUser: user });
          return;
        }
        if (opts?.forceApply) {
          applyCloudSnapshot(
            user,
            cloud.state,
            cloud.revision,
            cloud.updatedAt,
            cloud.clientHash,
            { mode: 'manual', showToast: false }
          );
          return;
        }

        flushVelaPersist();
        const localState = collectLocalSyncState(
          tabsRef.current,
          activeTabIdRef.current,
          themeRef.current
        );
        const localHash = computeStateHash(localState);
        const meta = getLocalSyncMeta();
        if (
          autoSyncEnabledRef.current ||
          cloud.clientHash === localHash ||
          !hasMeaningfulLocalCustomization(localState) ||
          (meta.lastSyncedUid === user.id && meta.lastSyncedHash === localHash)
        ) {
          applyCloudSnapshot(
            user,
            cloud.state,
            cloud.revision,
            cloud.updatedAt,
            cloud.clientHash,
            { mode: 'manual', showToast: false }
          );
        } else {
          syncReadyForAutoRef.current = false;
          setSyncStatus('conflict');
          setSyncConflict({
            localState,
            cloudState: cloud.state,
            cloudRevision: cloud.revision,
            cloudUpdatedAt: cloud.updatedAt,
            cloudHash: cloud.clientHash,
          });
        }
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : '拉取云端数据失败');
        setSyncStatus('error');
      }
    },
    [applyCloudSnapshot, flushVelaPersist, pushLocalToCloud]
  );

  const runInitialCloudSync = useCallback(
    async (user: AuthUser) => {
      syncReadyForAutoRef.current = false;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        flushVelaPersist();
        const cloud = await fetchSyncState();
        if (!authUserRef.current || authUserRef.current.id !== user.id) return;

        const localState = collectLocalSyncState(
          tabsRef.current,
          activeTabIdRef.current,
          themeRef.current
        );
        const localHash = computeStateHash(localState);
        const meta = getLocalSyncMeta();

        if (!cloud.exists || !cloud.state) {
          await pushLocalToCloud({ force: true, overrideUser: user });
          return;
        }

        if (cloud.clientHash && cloud.clientHash === localHash) {
          appliedUidRef.current = user.id;
          appliedRevisionRef.current = cloud.revision;
          lastAppliedHashRef.current = cloud.clientHash;
          updateLocalSyncMeta({
            lastSyncedUid: user.id,
            lastSyncedRevision: cloud.revision,
            lastSyncedHash: cloud.clientHash,
            lastSyncedAt: cloud.updatedAt,
          });
          setLastSyncedAt(cloud.updatedAt);
          setSyncStatus('synced');
          syncReadyForAutoRef.current = true;
          return;
        }

        if (
          meta.lastSyncedUid === user.id &&
          meta.lastSyncedRevision === cloud.revision
        ) {
          appliedUidRef.current = user.id;
          appliedRevisionRef.current = cloud.revision;
          await pushLocalToCloud({ force: false, overrideUser: user });
          return;
        }

        if (!hasMeaningfulLocalCustomization(localState)) {
          applyCloudSnapshot(
            user,
            cloud.state,
            cloud.revision,
            cloud.updatedAt,
            cloud.clientHash,
            { mode: 'initial', showToast: false }
          );
          return;
        }

        if (autoSyncEnabledRef.current) {
          applyCloudSnapshot(
            user,
            cloud.state,
            cloud.revision,
            cloud.updatedAt,
            cloud.clientHash,
            {
              mode: 'initial',
              showToast: true,
              toastMessage: '已自动同步云端最新布局',
            }
          );
          return;
        }

        setSyncStatus('conflict');
        setSyncConflict({
          localState,
          cloudState: cloud.state,
          cloudRevision: cloud.revision,
          cloudUpdatedAt: cloud.updatedAt,
          cloudHash: cloud.clientHash,
        });
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : '连接云端同步失败');
        setSyncStatus('error');
      }
    },
    [applyCloudSnapshot, flushVelaPersist, pushLocalToCloud]
  );

  useEffect(() => {
    let active = true;
    void fetchAuthMe()
      .then((user) => {
        if (!active) return;
        setAuthUser(user);
        authUserRef.current = user;
        setAuthLoading(false);
        if (user) {
          void runInitialCloudSync(user);
        }
      })
      .catch(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [runInitialCloudSync]);

  const scheduleAutoSync = useCallback(() => {
    if (!authUserRef.current || !syncReadyForAutoRef.current) {
      return;
    }
    if (syncApplyingRef.current) {
      dirtyDuringApplyRef.current = true;
      return;
    }
    syncDirtyRef.current = true;
    if (syncPendingTimerRef.current !== null) {
      window.clearTimeout(syncPendingTimerRef.current);
    }
    syncPendingTimerRef.current = window.setTimeout(() => {
      syncPendingTimerRef.current = null;
      if (syncMaxWaitTimerRef.current !== null) {
        window.clearTimeout(syncMaxWaitTimerRef.current);
        syncMaxWaitTimerRef.current = null;
      }
      void pushLocalToCloud();
    }, 2000);

    if (syncMaxWaitTimerRef.current === null) {
      syncMaxWaitTimerRef.current = window.setTimeout(() => {
        syncMaxWaitTimerRef.current = null;
        if (syncPendingTimerRef.current !== null) {
          window.clearTimeout(syncPendingTimerRef.current);
          syncPendingTimerRef.current = null;
        }
        void pushLocalToCloud();
      }, 5000);
    }
  }, [pushLocalToCloud]);
  const scheduleAutoSyncRef = useRef(scheduleAutoSync);
  scheduleAutoSyncRef.current = scheduleAutoSync;

  const handleSilentRemotePull = useCallback(
    async (
      triggerEv?: SyncRemoteEvent | null,
      opts?: { forceIgnoreRevision?: boolean }
    ): Promise<'applied' | 'deferred' | 'noop' | 'error'> => {
      const user = authUserRef.current;
      if (!user || !autoSyncEnabledRef.current) return 'noop';
      if (isUserBusyForSilentSync()) {
        if (triggerEv) {
          pendingRemoteEventRef.current = triggerEv;
        } else if (!pendingRemoteEventRef.current) {
          pendingRemoteEventRef.current = {
            revision: 0,
            updatedAt: Date.now(),
            deviceId: null,
            clientHash: null,
          };
        }
        setDeferredSyncPending(true);
        return 'deferred';
      }
      if (livePullInflightRef.current || syncApplyingRef.current) {
        if (triggerEv) pendingRemoteEventRef.current = triggerEv;
        return 'deferred';
      }

      livePullInflightRef.current = true;
      let queuedEvAfter: SyncRemoteEvent | null = null;
      let outcome: 'applied' | 'deferred' | 'noop' | 'error' = 'noop';
      try {
        const cloud = await fetchSyncState();
        if (!authUserRef.current || authUserRef.current.id !== user.id) return 'noop';
        if (!cloud.exists || !cloud.state) return 'noop';

        if (isUserBusyForSilentSync()) {
          pendingRemoteEventRef.current = {
            revision: cloud.revision,
            updatedAt: cloud.updatedAt,
            deviceId: cloud.deviceId,
            clientHash: cloud.clientHash,
          };
          setDeferredSyncPending(true);
          return 'deferred';
        }

        flushVelaPersist();
        const localState = collectLocalSyncState(
          tabsRef.current,
          activeTabIdRef.current,
          themeRef.current
        );
        const localHash = computeStateHash(localState);
        const meta = getLocalSyncMeta();

        if (cloud.clientHash && cloud.clientHash === localHash) {
          appliedUidRef.current = user.id;
          appliedRevisionRef.current = cloud.revision;
          lastAppliedHashRef.current = cloud.clientHash;
          updateLocalSyncMeta({
            lastSyncedUid: user.id,
            lastSyncedRevision: cloud.revision,
            lastSyncedHash: cloud.clientHash,
            lastSyncedAt: cloud.updatedAt,
          });
          setLastSyncedAt(cloud.updatedAt);
          setRemoteNewerInfo(null);
          setSyncConflict(null);
          setSyncStatus('synced');
          pendingRemoteEventRef.current = null;
          setDeferredSyncPending(false);
          return 'noop';
        }

        const pageAppliedRev = appliedUidRef.current === user.id ? appliedRevisionRef.current : 0;
        if (
          opts?.forceIgnoreRevision ||
          cloud.revision > Math.max(meta.lastSyncedRevision, pageAppliedRev) ||
          meta.lastSyncedUid !== user.id
        ) {
          const isFromAgentActive = cloud.deviceId === 'agent-mcp';
          const isFromAgentBg = cloud.deviceId === 'agent-mcp-bg';
          applyCloudSnapshot(
            user,
            cloud.state,
            cloud.revision,
            cloud.updatedAt,
            cloud.clientHash,
            {
              mode: 'live',
              fromAgent: isFromAgentActive,
              showToast: true,
              toastMessage: isFromAgentActive
                ? '已自动同步 Agent 最新绘图与交易操作'
                : isFromAgentBg
                  ? 'Agent 已更新后台工作区绘图'
                  : opts?.forceIgnoreRevision
                    ? '检测到云端有更新，已以云端最新为准同步'
                    : undefined,
            }
          );
          outcome = 'applied';
        }
      } catch {
        // ignore transient network failure; fallback poll will retry
        outcome = 'error';
      } finally {
        livePullInflightRef.current = false;
        const queued = pendingRemoteEventRef.current;
        if (queued && !isUserBusyForSilentSync()) {
          const curMeta = getLocalSyncMeta();
          if (queued.revision > curMeta.lastSyncedRevision) {
            queuedEvAfter = queued;
            pendingRemoteEventRef.current = null;
          }
        }
      }

      if (queuedEvAfter) {
        window.setTimeout(() => {
          void handleSilentRemotePullRef.current?.(queuedEvAfter);
        }, 120);
      }
      return outcome;
    },
    [applyCloudSnapshot, flushVelaPersist, isUserBusyForSilentSync]
  );
  handleSilentRemotePullRef.current = handleSilentRemotePull;

  const processRemoteMetaEvent = useCallback(
    (remote: SyncRemoteEvent, source: 'sse_meta' | 'sse_update' | 'poll' | 'focus') => {
      const user = authUserRef.current;
      if (!user || !remote.revision) return;
      if (!syncReadyForAutoRef.current) {
        if (source === 'sse_update') {
          pendingRemoteEventRef.current = remote;
        }
        return;
      }
      const isSamePage = Boolean(remote.deviceId && remote.deviceId === getPageInstanceId());
      if (isSamePage) return;
      const localAppliedRev =
        appliedUidRef.current === user.id ? appliedRevisionRef.current : 0;
      if (localAppliedRev > 0 && remote.revision <= localAppliedRev) {
        return;
      }

      if (autoSyncEnabledRef.current) {
        void handleSilentRemotePull(remote);
      } else {
        setRemoteNewerInfo({ revision: remote.revision, updatedAt: remote.updatedAt });
        setSyncStatus('remote_newer');
      }
    },
    [handleSilentRemotePull]
  );

  useEffect(() => {
    const unsubStorage = subscribeSyncedStorageChanges(() => {
      scheduleAutoSync();
    });

    const checkRemoteUpdates = async (forceCheck = false) => {
      const user = authUserRef.current;
      if (!user || !syncReadyForAutoRef.current) return;
      const now = Date.now();
      if (!forceCheck && now - lastMetaCheckRef.current < 15_000) return;
      lastMetaCheckRef.current = now;
      try {
        const remote = await fetchSyncMeta();
        if (!remote.exists) return;
        processRemoteMetaEvent(remote, forceCheck ? 'poll' : 'focus');
      } catch {
        // ignore transient network failure during focus check
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (authUserRef.current && syncReadyForAutoRef.current) {
          void pushLocalToCloud({ keepalive: true });
        }
      } else if (document.visibilityState === 'visible') {
        void checkRemoteUpdates();
      }
    };

    const onFocus = () => {
      void checkRemoteUpdates();
    };

    const onBeforeUnload = () => {
      if (authUserRef.current && syncReadyForAutoRef.current) {
        void pushLocalToCloud({ keepalive: true });
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('gzchart-sync-tabs');
        syncChannelRef.current = bc;
        bc.onmessage = (ev: MessageEvent) => {
          const data = ev?.data as
            | {
                type?: string;
                uid?: string;
                revision?: number;
                updatedAt?: number;
                deviceId?: string;
                clientHash?: string | null;
              }
            | undefined;
          const user = authUserRef.current;
          if (!data || data.type !== 'pushed' || !user || data.uid !== user.id) return;
          if (!data.revision || data.deviceId === getPageInstanceId()) return;
          processRemoteMetaEvent(
            {
              revision: data.revision,
              updatedAt: Number(data.updatedAt || Date.now()),
              deviceId: data.deviceId || null,
              clientHash: data.clientHash || null,
            },
            'sse_update'
          );
        };
      }
    } catch {
      syncChannelRef.current = null;
    }

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsubStorage();
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
        if (syncChannelRef.current === bc) syncChannelRef.current = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (syncPendingTimerRef.current !== null) {
        window.clearTimeout(syncPendingTimerRef.current);
        syncPendingTimerRef.current = null;
      }
      if (syncMaxWaitTimerRef.current !== null) {
        window.clearTimeout(syncMaxWaitTimerRef.current);
        syncMaxWaitTimerRef.current = null;
      }
    };
  }, [processRemoteMetaEvent, pushLocalToCloud, scheduleAutoSync]);

  useEffect(() => {
    if (!authUser) return;
    const unsubSse = subscribeCloudSyncEvents({
      onMeta: (ev) => processRemoteMetaEvent(ev, 'sse_meta'),
      onUpdate: (ev) => processRemoteMetaEvent(ev, 'sse_update'),
    });

    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const user = authUserRef.current;
      if (!user || !syncReadyForAutoRef.current) return;
      void fetchSyncMeta()
        .then((remote) => {
          if (remote.exists) {
            processRemoteMetaEvent(remote, 'poll');
          }
        })
        .catch(() => {
          // ignore transient network failure
        });
    }, 20_000);

    return () => {
      unsubSse();
      window.clearInterval(pollTimer);
    };
  }, [authUser, processRemoteMetaEvent]);

  useEffect(() => {
    const flushDeferredIfIdle = (delayMs: number) => {
      if (!pendingRemoteEventRef.current || !autoSyncEnabledRef.current) return;
      if (pointerResumeTimerRef.current !== null) {
        window.clearTimeout(pointerResumeTimerRef.current);
      }
      pointerResumeTimerRef.current = window.setTimeout(() => {
        pointerResumeTimerRef.current = null;
        if (pendingRemoteEventRef.current && !isUserBusyForSilentSync()) {
          const ev = pendingRemoteEventRef.current;
          pendingRemoteEventRef.current = null;
          setDeferredSyncPending(false);
          void handleSilentRemotePull(ev, { forceIgnoreRevision: true });
        }
      }, delayMs);
    };

    const onPointerDown = () => {
      isPointerDownRef.current = true;
      if (pointerResumeTimerRef.current !== null) {
        window.clearTimeout(pointerResumeTimerRef.current);
        pointerResumeTimerRef.current = null;
      }
    };

    const onPointerUp = () => {
      isPointerDownRef.current = false;
      flushDeferredIfIdle(350);
    };

    const onFocusOut = () => {
      flushDeferredIfIdle(250);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('focusout', onFocusOut, true);
      if (pointerResumeTimerRef.current !== null) {
        window.clearTimeout(pointerResumeTimerRef.current);
        pointerResumeTimerRef.current = null;
      }
    };
  }, [handleSilentRemotePull, isUserBusyForSilentSync]);

  useEffect(() => {
    const wasActive = replayActiveRef.current;
    replayActiveRef.current = replayState.active;
    if (wasActive && !replayState.active && pendingRemoteEventRef.current && autoSyncEnabledRef.current) {
      const ev = pendingRemoteEventRef.current;
      pendingRemoteEventRef.current = null;
      setDeferredSyncPending(false);
      void handleSilentRemotePull(ev, { forceIgnoreRevision: true });
    }
  }, [handleSilentRemotePull, replayState.active]);

  const handleUndoLastCloudSync = useCallback(async () => {
    const user = authUserRef.current;
    const backup = loadPreApplyBackup();
    if (!user || !backup) {
      setSyncToast(null);
      return;
    }
    const meta = getLocalSyncMeta();
    applyCloudSnapshot(user, backup, meta.lastSyncedRevision, Date.now(), null, {
      mode: 'undo',
      showToast: false,
    });
    const pushed = await pushLocalToCloud({
      force: true,
      allowDuringApply: true,
      overrideUser: user,
      overrideState: backup,
    });
    showSyncToast({
      message: pushed
        ? '已撤销为同步前本地版本，并重新保存到云端'
        : '已恢复同步前本地版本（保存到云端失败，请稍后重试）',
      canUndo: false,
    });
  }, [applyCloudSnapshot, pushLocalToCloud, showSyncToast]);

  const handleSwitchToCloudView = useCallback(() => {
    const user = authUserRef.current;
    const target = syncToast?.switchCloudState;
    if (!user || !target) return;
    applyCloudSnapshot(user, target.state, target.revision, target.updatedAt, target.hash, {
      mode: 'manual',
      showToast: true,
      toastMessage: '已切换到云端最新视角',
    });
  }, [applyCloudSnapshot, syncToast]);

  const handleToggleAutoSync = useCallback(
    (enabled: boolean) => {
      setAutoSyncEnabled(enabled);
      setAutoSyncEnabledState(enabled);
      autoSyncEnabledRef.current = enabled;
      if (enabled && authUserRef.current) {
        if (remoteNewerInfo || syncConflict || pendingRemoteEventRef.current) {
          void handleSilentRemotePull(pendingRemoteEventRef.current, { forceIgnoreRevision: true });
        }
      }
    },
    [handleSilentRemotePull, remoteNewerInfo, syncConflict]
  );

  const handleAuthSuccess = useCallback(
    (user: AuthUser) => {
      setAuthModalOpen(false);
      setAuthUser(user);
      authUserRef.current = user;
      void runInitialCloudSync(user);
    },
    [runInitialCloudSync]
  );

  const handleLogout = useCallback(async () => {
    if (syncPendingTimerRef.current !== null) {
      window.clearTimeout(syncPendingTimerRef.current);
      syncPendingTimerRef.current = null;
    }
    if (syncMaxWaitTimerRef.current !== null) {
      window.clearTimeout(syncMaxWaitTimerRef.current);
      syncMaxWaitTimerRef.current = null;
    }
    if (syncApplyingTimerRef.current !== null) {
      window.clearTimeout(syncApplyingTimerRef.current);
      syncApplyingTimerRef.current = null;
    }
    syncDirtyRef.current = false;
    syncReadyForAutoRef.current = false;
    pendingRemoteEventRef.current = null;
    setDeferredSyncPending(false);
    setSyncToast(null);
    try {
      await logoutAccount();
    } catch {
      // clear client session state even if network fails
    }
    setAuthUser(null);
    authUserRef.current = null;
    setSyncStatus('idle');
    setRemoteNewerInfo(null);
    setSyncConflict(null);
    setSyncError(null);
    setLastSyncedAt(0);
  }, []);

  const refreshScriptIndicators = useCallback(() => {
    const chart = wsRef.current?.active?.chart;
    if (!chart) {
      setScriptIndicators([]);
      return;
    }
    const summaryById = new Map(chart.inspect().indicators.map((x) => [x.id, x.title]));
    const list = chart
      .indicators()
      .filter((h) => typeof h.source === 'string' && h.nativeType === undefined)
      .map((h) => {
        const meta = getPineHandleMeta(chart, h.id);
        return {
          id: h.id,
          title: summaryById.get(h.id) || meta?.title || h.title || 'Script',
          source: meta?.rawSource ?? h.source!,
          personalId: meta?.personalId ?? null,
        };
      });
    setScriptIndicators(list);
  }, []);

  useEffect(() => {
    const onPineChanged = () => refreshScriptIndicators();
    window.addEventListener(PINE_INSTANCES_CHANGED_EVENT, onPineChanged);
    return () => window.removeEventListener(PINE_INSTANCES_CHANGED_EVENT, onPineChanged);
  }, [refreshScriptIndicators]);

  const handleMarketChange = useCallback(
    (info: ActiveMarketInfo) => {
      setMarketInfo(info);
      const last = lastLocalMarketRef.current;
      if (
        !last ||
        last.tabId !== activeTabId ||
        last.symbol !== info.symbol ||
        last.timeframe !== info.timeframe
      ) {
        lastLocalMarketRef.current = {
          tabId: activeTabId,
          symbol: info.symbol,
          timeframe: info.timeframe,
        };
        setTabs((prev) => {
          const cur = prev.find((t) => t.id === activeTabId);
          if (!cur || (cur.symbol === info.symbol && cur.timeframe === info.timeframe)) {
            return prev;
          }
          return prev.map((t) =>
            t.id === activeTabId ? { ...t, symbol: info.symbol, timeframe: info.timeframe } : t
          );
        });
      }
      refreshScriptIndicators();
    },
    [activeTabId, refreshScriptIndicators]
  );

  const openSymbolSearchModal = useCallback((opts?: OpenSymbolSearchOpts & { pickOverride?: (sym: string) => void }) => {
    symbolSearchOpenRef.current = true;
    setSymbolSearch({
      open: true,
      query: opts?.query ?? '',
      source: opts?.source ?? 'all',
      category: opts?.category ?? 'all',
      watchlistOnlyHint: Boolean(opts?.fromWatchlist),
      targetGroupId: opts?.targetGroupId ?? null,
      targetGroupName: opts?.targetGroupName,
      pickOverride: opts?.pickOverride ?? null,
    });
  }, []);

  const handleVelaOpenSymbolSearch = useCallback(
    (initialQuery: string, onPickOverride?: (symbol: string) => void) => {
      openSymbolSearchModal({
        query: initialQuery,
        source: 'all',
        category: 'all',
        fromWatchlist: false,
        targetGroupId: null,
        targetGroupName: undefined,
        pickOverride: onPickOverride,
      });
    },
    [openSymbolSearchModal]
  );

  const handleVelaTypeSymbolSearch = useCallback((text: string) => {
    symbolSearchOpenRef.current = true;
    setSymbolSearch((prev) =>
      prev.open
        ? { ...prev, query: prev.query + text }
        : {
            open: true,
            query: text,
            source: 'all',
            category: 'all',
            watchlistOnlyHint: false,
            targetGroupId: null,
            targetGroupName: undefined,
            pickOverride: null,
          }
    );
  }, []);

  const handleCloseSymbolSearch = useCallback(() => {
    symbolSearchOpenRef.current = false;
    setSymbolSearch((prev) => ({
      ...prev,
      open: false,
      pickOverride: null,
    }));
  }, []);

  const isSymbolSearchOpen = useCallback(() => symbolSearchOpenRef.current, []);

  const handleSelectSymbol = (symbol: string) => {
    const cell = wsRef.current?.active;
    if (!cell) return;
    cell.chart.setMarket({ symbol, timeframe: cell.timeframe || '5' });
  };

  const handleApplyPreset = (preset: 'footprint' | 'vp' | 'candles' | 'layout4' | 'replay') => {
    const ws = wsRef.current;
    if (!ws) return;
    if (preset === 'footprint') {
      ws.active?.chart.renderer.set('priceStyle', 'footprint');
    } else if (preset === 'vp') {
      ws.active?.chart.renderer.set('priceStyle', 'volume-profile');
    } else if (preset === 'candles') {
      ws.active?.chart.renderer.set('priceStyle', 'candles');
    } else if (preset === 'layout4') {
      ws.setLayout('4');
    } else if (preset === 'replay') {
      openReplayMode();
    }
  };

  const startReplayAtTimestamp = useCallback(
    async (time: number, opts?: { trustLoadedBounds?: boolean }) => {
      const ws = wsRef.current;
      if (!ws) return;
      setPickingReplayCut(false);
      setReplayNotice(null);
      replayExtenderRef.current?.reset();
      historicalJumpRef.current?.clearAllState();

      const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
      setReplayHistoryAnchor(time);

      const needsWindowedReload = cells.some((cell) => {
        const stepMs = estimateTimeframeMs(cell.timeframe || '5');
        const bounds = cell.chart.replay.bounds;
        const farBack = !opts?.trustLoadedBounds && Date.now() - time > 500 * stepMs;
        const outOfLoaded = !bounds || time < bounds.first || time > bounds.last;
        return farBack || outOfLoaded;
      });

      if (needsWindowedReload) {
        setReplayLoading(true);
        try {
          clearReplayBarCache();
          const wasReplayActive = ws.replay.state.active;
          const reloadTargets = wasReplayActive
            ? cells
            : cells.filter((cell) => {
                const bounds = cell.chart.replay.bounds;
                return !bounds || time < bounds.first || time > bounds.last;
              });
          // Kick off forced reloads before ws.replay.stop() so Vela ends replay with resume:false
          // and does not start an uncancellable healGap backfill from old anchor bars to Date.now().
          const reloads = reloadTargets.map((cell) =>
            cell.chart
              .setMarket({ bars: 1500, force: true })
              .then(() => cell.chart.ready())
              .catch(() => {})
          );
          if (wasReplayActive) {
            ws.replay.stop();
          }
          await Promise.all(reloads);
        } finally {
          setReplayLoading(false);
        }
      }

      await ws.replay.start({ from: time });
      const latest = getLatestChartBar();
      if (latest) {
        setCurrentReplayBar(latest);
        replayBroker.updateMark(marketSymbolRef.current, latest.close, latest.time);
      }
    },
    []
  );

  const handleReplayCutPicked = useCallback(
    (time: number) => startReplayAtTimestamp(time),
    [startReplayAtTimestamp]
  );

  const handleJumpToDate = useCallback(
    (dateTimeStr: string) => {
      const m = dateTimeStr
        .trim()
        .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2}))?$/);
      if (!m) return;
      const year = Number(m[1]);
      const month = Number(m[2]);
      const day = Number(m[3]);
      const hour = m[4] !== undefined ? Number(m[4]) : 0;
      const minute = m[5] !== undefined ? Number(m[5]) : 0;
      const zone = getChartDisplayTimeZone(wsRef.current);
      const targetMs = wallTimeToEpochMs(year, month, day, hour, minute, zone);
      if (!Number.isFinite(targetMs) || targetMs >= Date.now()) return;
      void startReplayAtTimestamp(targetMs);
    },
    [startReplayAtTimestamp]
  );

  const handleQuickStartReplay = useCallback(async (barsBack: number | 'half') => {
    const ws = wsRef.current;
    if (!ws) return;
    const bars = getActiveChartBars();
    if (bars.length < 4) return;
    const targetIdx =
      barsBack === 'half'
        ? Math.max(1, Math.floor(bars.length / 2))
        : Math.max(1, bars.length - 1 - barsBack);
    setPickingReplayCut(false);
    historicalJumpRef.current?.clearAllState();
    setReplayHistoryAnchor(bars[targetIdx].time);
    await ws.replay.start({ from: bars[targetIdx].time });
    const latest = getLatestChartBar();
    if (latest) {
      setCurrentReplayBar(latest);
      replayBroker.updateMark(marketSymbolRef.current, latest.close, latest.time);
    }
  }, []);

  const handleToggleReplayPlay = useCallback(() => {
    const ws = wsRef.current;
    if (!ws) return;
    if (ws.replay.state.playing) {
      ws.replay.pause();
    } else if (ws.replay.state.active && ws.replay.state.remaining === 0) {
      void replayExtenderRef.current?.requestExtendAndContinue({ play: true });
    } else {
      ws.replay.play(replaySpeedMs);
    }
  }, [replaySpeedMs]);

  const handleStepReplay = useCallback(() => {
    const ws = wsRef.current;
    if (!ws) return;
    if (ws.replay.state.active && ws.replay.state.remaining === 0) {
      void replayExtenderRef.current?.requestExtendAndContinue({ step: true });
      return;
    }
    ws.replay.step();
  }, []);

  const handleChangeReplaySpeed = useCallback((ms: number) => {
    setReplaySpeedMs(ms);
    const ws = wsRef.current;
    if (ws?.replay?.state?.playing) {
      ws.replay.play(ms);
    }
  }, []);

  const handleReplayBarRevealed = useCallback((sym: string, bar: BrokerReplayBar) => {
    setCurrentReplayBar(bar);
    replayBroker.onReplayBar(sym, bar);
  }, []);

  const openReplayMode = useCallback(() => {
    setReplayOpen(true);
    setReplayPanelExpanded(true);
    const active = wsRef.current?.replay?.state?.active ?? false;
    if (!active) setPickingReplayCut(true);
  }, []);

  const captureAutoCheckpoint = useCallback(
    (opts?: { force?: boolean; notifyCloud?: boolean }) => {
      if (resumingReplayRef.current) return;
      const st = replayStateRef.current;
      if (!st.active || !st.cursorTime || !Number.isFinite(st.cursorTime)) return;
      const now = Date.now();
      if (!opts?.force && st.playing && now - lastAutoCheckpointAtRef.current < 1500) {
        return;
      }
      lastAutoCheckpointAtRef.current = now;
      saveAutoReplayCheckpoint(
        {
          symbol: marketSymbolRef.current,
          timeframe: marketTimeframeRef.current,
          cursorTime: st.cursorTime,
          intervalMs: replaySpeedMsRef.current,
          brokerSnapshot: replayBroker.getSnapshot(),
        },
        { notifyCloud: opts?.notifyCloud ?? !st.playing }
      );
    },
    []
  );

  const handleSaveManualReplay = useCallback((customName?: string) => {
    const st = replayStateRef.current;
    if (!st.active || !st.cursorTime || !Number.isFinite(st.cursorTime)) return;
    saveManualReplayRecord({
      name: customName,
      symbol: marketSymbolRef.current,
      timeframe: marketTimeframeRef.current,
      cursorTime: st.cursorTime,
      intervalMs: replaySpeedMsRef.current,
      brokerSnapshot: replayBroker.getSnapshot(),
    });
  }, []);

  const handleResumeReplayRecord = useCallback(
    async (record: ReplaySaveRecord) => {
      const ws = wsRef.current;
      if (!ws) return;
      resumingReplayRef.current = true;
      setReplayOpen(true);
      setReplayPanelExpanded(true);
      setPickingReplayCut(false);
      setReplayNotice(null);
      const nextSpeed = record.intervalMs > 0 ? record.intervalMs : 1000;
      setReplaySpeedMs(nextSpeed);

      try {
        const targetSym = toFullSymbol(record.symbol);
        const targetTf = record.timeframe || '5';
        const activeCell = ws.active;
        const curSym = toFullSymbol(activeCell?.symbol || marketSymbolRef.current);
        const curTf = String(activeCell?.timeframe || marketTimeframeRef.current || '5');
        let switchedMarket = false;

        if (activeCell && (curSym !== targetSym || curTf !== targetTf)) {
          switchedMarket = true;
          setReplayLoading(true);
          try {
            clearReplayBarCache();
            if (ws.replay.state.active) {
              ws.replay.stop();
            }
            setReplayHistoryAnchor(record.cursorTime);
            await activeCell.chart.setMarket({
              symbol: targetSym,
              timeframe: targetTf,
              bars: 1500,
              force: true,
            });
            await activeCell.chart.ready();
            marketSymbolRef.current = targetSym;
            marketTimeframeRef.current = targetTf;
          } finally {
            setReplayLoading(false);
          }
        }

        await startReplayAtTimestamp(record.cursorTime, { trustLoadedBounds: switchedMarket });
        replayBroker.restoreSnapshot(record.brokerSnapshot, {
          symbol: targetSym,
          cursorTime: record.cursorTime,
        });
        const latest = getLatestChartBar();
        if (latest) {
          setCurrentReplayBar(latest);
        }
        saveAutoReplayCheckpoint(
          {
            symbol: targetSym,
            timeframe: targetTf,
            cursorTime: record.cursorTime,
            intervalMs: nextSpeed,
            brokerSnapshot: replayBroker.getSnapshot(),
          },
          { notifyCloud: true }
        );
      } finally {
        resumingReplayRef.current = false;
      }
    },
    [startReplayAtTimestamp]
  );

  const exitReplayMode = useCallback(async () => {
    captureAutoCheckpoint({ force: true, notifyCloud: true });
    setPickingReplayCut(false);
    setReplayNotice(null);
    replayExtenderRef.current?.reset();
    const ws = wsRef.current;
    const hadAnchor = getReplayHistoryAnchor() !== null;
    if (hadAnchor && ws) {
      setReplayHistoryAnchor(null);
      clearReplayBarCache();
      const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
      // Run forced market reloads synchronously before ws.replay.stop() so Vela executes
      // endReplay("market", { restore: false, resume: false }) without triggering healGap().
      const reloads = cells.map((cell) =>
        cell.chart
          .setMarket({ bars: 1500, force: true })
          .then(() => cell.chart.ready())
          .catch(() => {})
      );
      try {
        ws.replay?.stop();
      } catch {
        // ignore if workspace unavailable
      }
      setReplayOpen(false);
      await Promise.all(reloads);
      return;
    }
    try {
      ws?.replay?.stop();
    } catch {
      // ignore if workspace unavailable
    }
    setReplayOpen(false);
  }, []);

  useEffect(() => {
    if (replayState.active && replayState.cursorTime && getReplayHistoryAnchor() !== null) {
      setReplayHistoryAnchor(replayState.cursorTime);
    }
  }, [replayState.active, replayState.cursorTime]);

  useEffect(() => {
    if (!replayState.active || !replayState.cursorTime) return;
    captureAutoCheckpoint({
      force: !replayState.playing,
      notifyCloud: !replayState.playing,
    });
  }, [
    replayState.active,
    replayState.cursorTime,
    replayState.playing,
    replaySpeedMs,
    captureAutoCheckpoint,
  ]);

  useEffect(() => {
    return replayBroker.subscribe(() => {
      if (
        resumingReplayRef.current ||
        !replayStateRef.current.active ||
        !replayStateRef.current.cursorTime
      ) {
        return;
      }
      captureAutoCheckpoint({ force: true, notifyCloud: true });
    });
  }, [captureAutoCheckpoint]);

  useEffect(() => {
    const onSaveBeforeExit = () => {
      captureAutoCheckpoint({ force: true, notifyCloud: false });
    };
    window.addEventListener('beforeunload', onSaveBeforeExit);
    window.addEventListener('pagehide', onSaveBeforeExit);
    return () => {
      window.removeEventListener('beforeunload', onSaveBeforeExit);
      window.removeEventListener('pagehide', onSaveBeforeExit);
    };
  }, [captureAutoCheckpoint]);

  const toggleReplayMode = useCallback(() => {
    if (replayOpen) exitReplayMode();
    else openReplayMode();
  }, [replayOpen, openReplayMode, exitReplayMode]);

  const togglePaperMode = useCallback(() => {
    if (replayOpen) {
      void exitReplayMode();
      setPaperOpen(true);
      setPaperPanelExpanded(true);
      return;
    }
    setPaperOpen((prev) => {
      const next = !prev;
      if (next) setPaperPanelExpanded(true);
      return next;
    });
  }, [replayOpen, exitReplayMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem('gzchart-paper-panel-open', paperOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [paperOpen]);

  useEffect(() => {
    setTradeOverlayMode(replayOpen ? 'replay' : 'paper');
    setOrderflowReplayActive(replayOpen);
    paperMarketSync.setPanelOpen(paperOpen && !replayOpen);
  }, [replayOpen, paperOpen]);

  useEffect(() => {
    paperMarketSync.start();
    const unsubExec = paperBroker.onExecution((ev) => {
      const tone =
        ev.kind === 'sl' || ev.kind === 'margin_reject'
          ? 'err'
          : ev.kind === 'catchup_summary'
            ? 'warn'
            : ev.netPnl !== undefined && ev.netPnl < 0
              ? 'err'
              : 'ok';
      const titleMap: Record<typeof ev.kind, string> = {
        market_open: '模拟市价开仓',
        pending_fill: '模拟挂单成交',
        tp: '模拟止盈平仓',
        sl: '模拟止损平仓',
        manual_close: '模拟手动平仓',
        partial_close: '模拟部分减仓',
        reverse: '模拟反手开仓',
        close_all: '模拟全部平仓',
        catchup_summary: '模拟账户离线追平',
        margin_reject: '模拟账户保证金不足',
      };
      pushAlertToast({
        title: titleMap[ev.kind],
        body: ev.message,
        tone,
      });
      if (
        ev.kind === 'pending_fill' ||
        ev.kind === 'tp' ||
        ev.kind === 'sl' ||
        ev.kind === 'catchup_summary' ||
        ev.kind === 'margin_reject'
      ) {
        void playAlertChime();
      }
    });
    return () => {
      unsubExec();
      paperMarketSync.stop();
    };
  }, []);

  useEffect(() => {
    paperMarketSync.setActiveChartSymbol(marketInfo.symbol);
  }, [marketInfo.symbol]);

  useEffect(() => {
    if (!replayOpen && marketInfo.lastPrice && Number.isFinite(marketInfo.lastPrice) && marketInfo.lastPrice > 0) {
      paperBroker.updateMark(marketInfo.symbol, marketInfo.lastPrice);
    }
  }, [replayOpen, marketInfo.symbol, marketInfo.lastPrice]);

  useEffect(() => {
    const onQuickOrder = (evt: Event) => {
      const ce = evt as CustomEvent<{ symbol?: string; price?: number; side?: 'long' | 'short' }>;
      const d = ce.detail;
      if (!d || typeof d.price !== 'number' || !Number.isFinite(d.price) || replayOpenRef.current) {
        return;
      }
      paperQuickOrderSeqRef.current += 1;
      setPaperOpen(true);
      setPaperPanelExpanded(true);
      setPaperQuickOrderDraft({
        symbol: d.symbol || marketSymbolRef.current,
        price: d.price,
        side: d.side === 'short' ? 'short' : 'long',
        seq: paperQuickOrderSeqRef.current,
      });
    };
    window.addEventListener('gz:paper-quick-order', onQuickOrder);
    return () => window.removeEventListener('gz:paper-quick-order', onQuickOrder);
  }, []);

  useEffect(() => {
    const onToggleEvt = () => toggleReplayMode();
    window.addEventListener('gz:toggle-replay', onToggleEvt);
    return () => window.removeEventListener('gz:toggle-replay', onToggleEvt);
  }, [toggleReplayMode]);

  useEffect(() => {
    return onActiveBarsUpdated((bars) => {
      if (bars.length === 0) return;
      const last = bars[bars.length - 1];
      setCurrentReplayBar(last);
      replayBroker.updateMark(marketSymbolRef.current, last.close, last.time);
      if (!replayOpenRef.current) {
        paperBroker.updateMark(marketSymbolRef.current, last.close, last.time);
      }
    });
  }, []);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => wsRef.current?.resize());
    const t = window.setTimeout(() => wsRef.current?.resize(), 60);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [replayOpen, replayPanelExpanded, paperOpen, paperPanelExpanded, activePanel, isFullscreen]);

  useEffect(() => {
    if (!replayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (e.key === 'Escape' && pickingReplayCut) {
        e.preventDefault();
        setPickingReplayCut(false);
        return;
      }
      if (!replayState.active) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (wsRef.current?.replay?.state?.playing) wsRef.current.replay.pause();
        else if (wsRef.current?.replay?.state?.remaining === 0) {
          void replayExtenderRef.current?.requestExtendAndContinue({ play: true });
        } else wsRef.current?.replay?.play(replaySpeedMs);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (wsRef.current?.replay?.state?.remaining === 0) {
          void replayExtenderRef.current?.requestExtendAndContinue({ step: true });
        } else wsRef.current?.replay?.step();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replayOpen, pickingReplayCut, replayState.active, replaySpeedMs]);

  useEffect(() => {
    return onMarketRateLimit((ev) => {
      replayExtenderRef.current?.notifyRateLimit(ev.blockedUntil);
      if (wsRef.current?.replay?.state?.playing) {
        wsRef.current.replay.pause();
      }
      const sec = Math.max(1, Math.ceil((ev.blockedUntil - Date.now()) / 1000));
      setReplayNotice({
        kind: 'rate_limited',
        retryUntilMs: ev.blockedUntil,
        text: `Binance 限频冷却中，约 ${sec}s 后恢复（已自动暂停）`,
      });
    });
  }, []);

  useEffect(() => {
    if (replayNotice?.kind !== 'rate_limited' || !replayNotice.retryUntilMs) return;
    const until = replayNotice.retryUntilMs;
    const timer = window.setInterval(() => {
      const sec = Math.ceil((until - Date.now()) / 1000);
      if (sec <= 0) {
        setReplayNotice(null);
      } else {
        setReplayNotice({
          kind: 'rate_limited',
          retryUntilMs: until,
          text: trf(
            '行情接口限频冷却中，约 {sec}s 后恢复（已自动暂停）',
            'Rate limited — resuming in ~{sec}s (auto-paused)',
            { sec }
          ),
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [replayNotice?.kind, replayNotice?.retryUntilMs]);

  const exitFullscreen = useCallback(() => {
    wsRef.current?.setFullscreen(false);
    setIsFullscreen(false);
  }, []);

  const handleRunPineScript = async (
    rawSource: string,
    targetHandleId?: string,
    opts?: { personalId?: string; title?: string }
  ): Promise<PineRunOutcome> => {
    const ws = wsRef.current;
    const chart = ws?.active?.chart;
    if (!ws || !chart) {
      return { ok: false, error: tr('图表尚未初始化完成，请稍后重试。', 'Chart is still initializing, please try again.') };
    }

    const compat = preparePineSource(rawSource);

    if (targetHandleId) {
      const existing = chart.indicators().find((h) => h.id === targetHandleId);
      if (existing) {
        const res = await existing.updateCode(compat.code);
        if (!res.ok) {
          refreshScriptIndicators();
          return {
            ok: false,
            error: res.error?.message || tr('更新脚本失败', 'Failed to update script'),
            notes: compat.notes,
          };
        }
        const resolvedTitle = opts?.title || existing.title;
        attachPineInstanceToWorkspace(
          ws,
          chart,
          existing,
          rawSource,
          compat.code,
          resolvedTitle,
          opts?.personalId
        );
        refreshScriptIndicators();
        return {
          ok: true,
          title: resolvedTitle,
          handleId: existing.id,
          notes: compat.notes,
          stats: tr('已热更新', 'Hot-updated'),
        };
      }
    }

    const res = await chart.runIndicator(compat.code, { language: 'pine' });
    if (!res.ok || !res.handle) {
      refreshScriptIndicators();
      return {
        ok: false,
        error: res.error?.message || tr('Pine 脚本编译/运行失败', 'Pine script compile/run failed'),
        notes: compat.notes,
      };
    }

    const scene = chart.inspect();
    const indSummary = scene.indicators.find((x) => x.id === res.handle?.id);
    const resolvedTitle = opts?.title || indSummary?.title || res.handle.title;
    attachPineInstanceToWorkspace(
      ws,
      chart,
      res.handle,
      rawSource,
      compat.code,
      resolvedTitle,
      opts?.personalId
    );
    refreshScriptIndicators();

    const parts: string[] = [];
    if (indSummary) {
      const seriesCount = Object.values(indSummary.series ?? {}).reduce((sum, n) => sum + n, 0);
      if (seriesCount) parts.push(`${seriesCount} 序列`);
      if (indSummary.boxes) parts.push(`${indSummary.boxes} 箱体`);
      if (indSummary.lines) parts.push(`${indSummary.lines} 线段`);
      if (indSummary.tables) parts.push(`${indSummary.tables} 表格`);
      if (indSummary.labels) parts.push(`${indSummary.labels} 标签`);
      if (indSummary.barColors) parts.push(`${indSummary.barColors} K线着色`);
    } else if (scene.totals.series) {
      parts.push(`${scene.totals.series} 序列`);
    }

    return {
      ok: true,
      title: resolvedTitle,
      handleId: res.handle.id,
      notes: compat.notes,
      stats: parts.join(', '),
    };
  };

  const handleRemoveIndicator = (id: string) => {
    const ws = wsRef.current;
    const chart = ws?.active?.chart;
    if (!chart) return;
    const target = chart.indicators().find((h) => h.id === id);
    target?.remove();
    markWorkspaceStateDirty(ws);
    refreshScriptIndicators();
  };

  const handleHotUpdatePersonalIndicator = useCallback(async (item: PersonalIndicatorItem) => {
    const ws = wsRef.current;
    if (!ws) return { updated: 0, errors: [] };
    const result = await hotUpdatePersonalLinkedInstances(ws, item);
    refreshScriptIndicators();
    return result;
  }, [refreshScriptIndicators]);

  const triggerVelaPanel = (kind: 'objectTree' | 'dataWindow') => {
    const ws = wsRef.current as unknown as {
      openPanel?: (id: string) => void;
      togglePanel?: (id: string) => void;
    } | null;
    if (!ws) return;
    if (ws.togglePanel) ws.togglePanel(kind);
    else if (ws.openPanel) ws.openPanel(kind);
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeSyncGroup: SyncGroupId = normalizeSyncGroupId(activeTab?.syncGroup);
  const activeSyncOptions: SyncGroupOptions =
    activeSyncGroup !== 'none'
      ? syncGroupsConfig[activeSyncGroup]
      : DEFAULT_SYNC_GROUP_OPTIONS;

  useEffect(() => {
    multiWindowSyncBus.setCurrentGroup(activeSyncGroup);
  }, [activeSyncGroup]);

  useEffect(() => {
    const unsubCounts = multiWindowSyncBus.subscribePeerCounts(setSyncPeerCounts);
    const unsubMsgs = multiWindowSyncBus.subscribeMessages((msg) => {
      if (msg.type === 'options') {
        setSyncGroupsConfig(msg.config);
      }
    });
    const onOptionsStorage = (e: StorageEvent) => {
      if (e.key === SYNC_GROUPS_STORAGE_KEY) {
        setSyncGroupsConfig(loadSyncGroupsConfig());
      }
    };
    window.addEventListener('storage', onOptionsStorage);
    return () => {
      unsubCounts();
      unsubMsgs();
      window.removeEventListener('storage', onOptionsStorage);
    };
  }, []);

  const handleSetTabSyncGroup = useCallback((tabId: string, group: SyncGroupId) => {
    const normalized = normalizeSyncGroupId(group);
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        if (normalized === 'none') {
          if (!t.syncGroup) return t;
          const { syncGroup: _removed, ...rest } = t;
          return rest;
        }
        if (t.syncGroup === normalized) return t;
        return { ...t, syncGroup: normalized };
      })
    );
  }, []);

  const handleSetSyncOption = useCallback(
    (group: SyncColorGroup, key: keyof SyncGroupOptions, value: boolean) => {
      setSyncGroupsConfig((prev) => {
        if (prev[group][key] === value) return prev;
        const next: SyncGroupsConfig = {
          ...prev,
          [group]: {
            ...prev[group],
            [key]: value,
          },
        };
        saveSyncGroupsConfig(next);
        return next;
      });
    },
    []
  );

  const copyWorkspaceLocalStorage = useCallback((srcId: string, dstId: string): boolean => {
    if (typeof window === 'undefined' || !srcId || !dstId) return false;
    const srcKeys = getWorkspaceStorageKeys(srcId);
    const dstKeys = getWorkspaceStorageKeys(dstId);
    const writtenKeys: string[] = [];
    try {
      for (let i = 0; i < srcKeys.length; i += 1) {
        const val = window.localStorage.getItem(srcKeys[i]);
        if (val !== null) {
          window.localStorage.setItem(dstKeys[i], val);
          writtenKeys.push(dstKeys[i]);
        }
      }
      return true;
    } catch {
      for (const k of writtenKeys) {
        try {
          window.localStorage.removeItem(k);
        } catch {
          // ignore rollback errors
        }
      }
      return false;
    }
  }, []);

  const makeNewTabId = () => `ws-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const openWindowForTab = useCallback((tabId: string) => {
    const query = `?tab=${encodeURIComponent(tabId)}`;
    const desktopBridge = getDesktopBridge();
    if (desktopBridge && typeof desktopBridge.openNewWindow === 'function') {
      desktopBridge.openNewWindow(query);
      return;
    }
    const targetUrl = `${window.location.origin}${window.location.pathname}${query}`;
    window.open(targetUrl, '_blank', 'noopener');
  }, []);

  const handleAddWorkspaceTab = useCallback(() => {
    const id = makeNewTabId();
    const inheritSymbol = marketInfo.symbol || activeTab?.symbol || 'BINANCE:BTCUSDT.P';
    const inheritTimeframe = marketInfo.timeframe || activeTab?.timeframe || '5';
    setTabs((prev) => [
      ...prev,
      { id, name: '', symbol: inheritSymbol, timeframe: inheritTimeframe },
    ]);
    setActiveTabId(id);
  }, [marketInfo.symbol, marketInfo.timeframe, activeTab]);

  const handleRenameWorkspaceTab = useCallback((id: string, rawName: string) => {
    const nextName = rawName.trim().slice(0, 32);
    setTabs((prev) =>
      prev.map((t) => (t.id === id && t.name !== nextName ? { ...t, name: nextName } : t))
    );
  }, []);

  const handleDuplicateWorkspaceTab = useCallback(
    (id: string) => {
      const currentTabs = tabsRef.current;
      const idx = currentTabs.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const src = currentTabs[idx];
      if (id === activeTabIdRef.current) {
        flushVelaPersist();
      }
      const newId = makeNewTabId();
      if (!copyWorkspaceLocalStorage(src.id, newId)) {
        showSyncToast({ message: '复制标签页失败：本地存储空间不足', canUndo: false });
        return;
      }
      const dupName = src.name.trim() ? `${src.name.trim()} 副本`.slice(0, 32) : '';
      const newTab: WorkspaceTab = {
        id: newId,
        name: dupName,
        symbol: src.symbol,
        timeframe: src.timeframe,
        ...(src.syncGroup ? { syncGroup: src.syncGroup } : {}),
      };
      const nextTabs = [...currentTabs.slice(0, idx + 1), newTab, ...currentTabs.slice(idx + 1)];
      saveWorkspaceTabs(nextTabs, newId);
      setTabs(nextTabs);
      setActiveTabId(newId);
    },
    [flushVelaPersist, copyWorkspaceLocalStorage, showSyncToast]
  );

  const handleOpenTabInNewWindow = useCallback(
    (tabId: string) => {
      const currentTabs = tabsRef.current;
      const idx = currentTabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const src = currentTabs[idx];
      if (tabId === activeTabIdRef.current) {
        flushVelaPersist();
      }
      const rawGroup = normalizeSyncGroupId(src.syncGroup);
      const group: SyncColorGroup = rawGroup === 'none' ? 'blue' : rawGroup;
      const newId = makeNewTabId();
      if (!copyWorkspaceLocalStorage(src.id, newId)) {
        showSyncToast({ message: '打开独立窗口失败：无法复制工作区快照', canUndo: false });
        return;
      }
      const clonedTab: WorkspaceTab = {
        id: newId,
        name: src.name.trim() ? `${src.name.trim()} · 副屏`.slice(0, 32) : '',
        symbol: src.symbol,
        timeframe: src.timeframe,
        syncGroup: group,
      };
      const updatedSrc = src.syncGroup === group ? src : { ...src, syncGroup: group };
      const nextTabs = [
        ...currentTabs.slice(0, idx),
        updatedSrc,
        clonedTab,
        ...currentTabs.slice(idx + 1),
      ];
      saveWorkspaceTabs(nextTabs, activeTabIdRef.current);
      setTabs(nextTabs);
      openWindowForTab(newId);
    },
    [flushVelaPersist, copyWorkspaceLocalStorage, openWindowForTab, showSyncToast]
  );

  const handleOpenNewWindow = useCallback(() => {
    const newId = makeNewTabId();
    const inheritSymbol = marketInfo.symbol || activeTab?.symbol || 'BINANCE:BTCUSDT.P';
    const inheritTimeframe = marketInfo.timeframe || activeTab?.timeframe || '5';
    const inheritGroup = normalizeSyncGroupId(activeTab?.syncGroup);
    const newTab: WorkspaceTab = {
      id: newId,
      name: '',
      symbol: inheritSymbol,
      timeframe: inheritTimeframe,
      ...(inheritGroup !== 'none' ? { syncGroup: inheritGroup } : {}),
    };
    const nextTabs = [...tabsRef.current, newTab];
    saveWorkspaceTabs(nextTabs, activeTabIdRef.current);
    setTabs(nextTabs);
    openWindowForTab(newId);
  }, [marketInfo.symbol, marketInfo.timeframe, activeTab, openWindowForTab]);

  const handleCloseWorkspaceTab = useCallback(
    (id: string) => {
      if (tabs.length <= 1) return;
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const closingTab = tabs[idx];
      if (activeTabId === id) {
        flushVelaPersist();
        suppressSyncedVelaStorageWrites(800);
      }
      const storageEntries: Record<string, string> = {};
      for (const key of getWorkspaceStorageKeys(id)) {
        try {
          const val = window.localStorage.getItem(key);
          if (val !== null) {
            storageEntries[key] = val;
          }
        } catch {
          // ignore snapshot errors
        }
      }

      cancelPendingTabCleanup(id);
      const timer = window.setTimeout(() => {
        finalizeClosedTabCleanup(id);
      }, 8000);
      pendingTabCleanupTimersRef.current.set(id, timer);

      setClosedTabUndoStack((prev) => {
        const filtered = prev.filter((e) => e.tab.id !== id);
        const nextStack = [...filtered, { tab: closingTab, index: idx, storageEntries }];
        while (nextStack.length > 5) {
          const evicted = nextStack.shift();
          if (evicted) {
            window.setTimeout(() => finalizeClosedTabCleanup(evicted.tab.id), 0);
          }
        }
        return nextStack;
      });

      const next = tabs.filter((t) => t.id !== id);
      if (activeTabId === id && next.length > 0) {
        const fallback = next[Math.min(idx, next.length - 1)] ?? next[0];
        setActiveTabId(fallback.id);
      }
      setTabs(next);
    },
    [tabs, activeTabId, flushVelaPersist, cancelPendingTabCleanup, finalizeClosedTabCleanup]
  );

  const handleUndoCloseTab = useCallback(() => {
    const stack = closedTabUndoStackRef.current;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    cancelPendingTabCleanup(entry.tab.id);
    setClosedTabUndoStack((prev) => prev.filter((e) => e.tab.id !== entry.tab.id));

    // P1-04 guard: never overwrite newer data if this tab was restored externally/from cloud.
    const existsInMem = tabsRef.current.some((t) => t.id === entry.tab.id);
    const existsInDisk = loadSavedWorkspaceTabs(INITIAL_TABS).tabs.some((t) => t.id === entry.tab.id);
    if (existsInMem || existsInDisk) {
      setActiveTabId(entry.tab.id);
      return;
    }

    for (const [key, value] of Object.entries(entry.storageEntries)) {
      try {
        if (window.localStorage.getItem(key) === null) {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // ignore restore errors
      }
    }
    setTabs((prev) => {
      if (prev.some((t) => t.id === entry.tab.id)) return prev;
      const insertAt = Math.min(Math.max(0, entry.index), prev.length);
      return [...prev.slice(0, insertAt), entry.tab, ...prev.slice(insertAt)];
    });
    setActiveTabId(entry.tab.id);
  }, [cancelPendingTabCleanup]);

  return (
    <div className={`of-app-root${isFullscreen ? ' of-app-root--fullscreen' : ''}`}>
      <BrowserTabBar
        tabs={tabs}
        activeTabId={activeTabId}
        hidden={isFullscreen}
        syncGroupsConfig={syncGroupsConfig}
        syncPeerCounts={syncPeerCounts}
        onSelectTab={setActiveTabId}
        onAddTab={handleAddWorkspaceTab}
        onRenameTab={handleRenameWorkspaceTab}
        onCloseTab={handleCloseWorkspaceTab}
        onDuplicateTab={handleDuplicateWorkspaceTab}
        onOpenTabInNewWindow={handleOpenTabInNewWindow}
        onOpenNewWindow={handleOpenNewWindow}
        onSetTabSyncGroup={handleSetTabSyncGroup}
        onSetSyncOption={handleSetSyncOption}
      />

      <WorkspaceTabStrip
        hidden={isFullscreen}
        velaTopbarSlotRef={velaTopbarSlotRef}
        topbarPortals={topbarPortals}
        authSlot={
          <AuthMenu
            user={authUser}
            authLoading={authLoading}
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            syncError={syncError}
            remoteNewerAt={remoteNewerInfo?.updatedAt ?? null}
            autoSyncEnabled={autoSyncEnabled}
            deferredSyncPending={deferredSyncPending}
            onToggleAutoSync={handleToggleAutoSync}
            onOpenAuthModal={() => setAuthModalOpen(true)}
            onOpenAgentToken={() => setAgentTokenOpen(true)}
            onSyncPushNow={() => {
              void pushLocalToCloud({ force: true });
            }}
            onSyncPullNow={() => {
              void pullFromCloudNow({ forceApply: true });
            }}
            onLogout={() => {
              void handleLogout();
            }}
          />
        }
        mobileSlot={
          <MobileHeaderBar
            symbol={marketInfo.symbol}
            lastPrice={marketInfo.lastPrice}
            tabs={tabs}
            activeTabId={activeTabId}
            activePanel={activePanel}
            theme={theme}
            onOpenSymbolSearch={() => openSymbolSearchModal()}
            onSelectTab={setActiveTabId}
            onToggleWatchlist={() =>
              setActivePanel((cur) => (cur === 'watchlist' ? null : 'watchlist'))
            }
            onToggleAlerts={() =>
              setActivePanel((cur) => (cur === 'alerts' ? null : 'alerts'))
            }
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          />
        }
        theme={theme}
        replayOpen={replayOpen}
        paperOpen={paperOpen}
        paperPositionCount={paperSnap.positions.length}
        paperUnrealizedPnl={paperUnrealizedPnl}
        historicalActive={Boolean(historicalStatus)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onToggleReplay={toggleReplayMode}
        onTogglePaper={togglePaperMode}
        onOpenGoToTime={() => setGoToOpen(true)}
      />

      {!isFullscreen && !autoSyncEnabled && remoteNewerInfo && authUser && !syncConflict && (
        <div className="of-sync-banner" data-testid="sync-remote-banner">
          <div className="of-sync-banner-left">
            <CloudDownload size={14} />
            <span>
              {t('检测到另一台设备更新了工作区布局（', 'Workspace updated on another device (')}
              {new Date(remoteNewerInfo.updatedAt).toLocaleTimeString(getIntlLocale(), { hour12: false })}
              {t('）', ')')}
            </span>
          </div>
          <div className="of-sync-banner-actions">
            <button
              type="button"
              className="of-sync-banner-btn primary"
              data-testid="sync-banner-pull"
              onClick={() => {
                void pullFromCloudNow({ forceApply: true });
              }}
            >
              {t('一键拉取最新', 'Pull Latest')}
            </button>
            <button
              type="button"
              className="of-sync-banner-btn"
              onClick={() => {
                setRemoteNewerInfo(null);
                setSyncStatus('synced');
              }}
              aria-label={t('忽略提示', 'Dismiss')}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="of-main-body">
        <div className="of-chart-column">
          {!isFullscreen && replayOpen && (
            <ReplayBar
              symbol={marketInfo.symbol}
              replayActive={replayState.active}
              playing={replayState.playing}
              pickingCut={pickingReplayCut}
              replayLoading={replayLoading}
              replayNotice={replayNotice}
              cursorTime={replayState.cursorTime}
              remaining={replayState.remaining}
              intervalMs={replayState.playing ? replayState.intervalMs : replaySpeedMs}
              currentPrice={currentReplayBar?.close ?? marketInfo.lastPrice}
              panelExpanded={replayPanelExpanded}
              autoCheckpoint={replaySaves.autoCheckpoint}
              manualSaves={replaySaves.manualSaves}
              onTogglePickCut={() => setPickingReplayCut((p) => !p)}
              onQuickStart={handleQuickStartReplay}
              onJumpToDate={handleJumpToDate}
              onOpenGoToTime={() => setGoToOpen(true)}
              onTogglePlay={handleToggleReplayPlay}
              onStep={handleStepReplay}
              onChangeSpeed={handleChangeReplaySpeed}
              onTogglePanel={() => setReplayPanelExpanded((e) => !e)}
              onResumeRecord={(rec) => {
                void handleResumeReplayRecord(rec);
              }}
              onSaveManualRecord={handleSaveManualReplay}
              onRenameManualRecord={renameManualReplayRecord}
              onDeleteManualRecord={deleteManualReplayRecord}
              onClearAutoCheckpoint={clearAutoReplayCheckpoint}
              onExitReplay={() => {
                void exitReplayMode();
              }}
            />
          )}

          {!replayOpen && (
            <HistoricalStatusBar
              status={historicalStatus}
              isFullscreen={isFullscreen}
              onExitHistorical={(cellId) => {
                void historicalJumpRef.current?.exitHistoricalView(cellId);
              }}
              onClearHighlight={(cellId) => {
                historicalJumpRef.current?.clearHighlight(cellId);
              }}
              onReopenGoTo={() => setGoToOpen(true)}
              onStartReplayHere={(timestampMs) => {
                setReplayOpen(true);
                setReplayPanelExpanded(true);
                void startReplayAtTimestamp(timestampMs);
              }}
            />
          )}

          <VelaHost
            key={`${activeTab.id}:${syncHydrationSeq}`}
            theme={theme}
            persistKey={`gzchart-mkt-${activeTab.id}`}
            initialSymbol={activeTab.symbol}
            initialTimeframe={activeTab.timeframe}
            pickingReplayCut={pickingReplayCut}
            replaySpeedMs={replaySpeedMs}
            syncGroup={activeSyncGroup}
            syncOptions={activeSyncOptions}
            replayExtenderRef={replayExtenderRef}
            historicalJumpRef={historicalJumpRef}
            topbarSlotRef={velaTopbarSlotRef}
            onTopbarPortalsChange={setTopbarPortals}
            onWorkspaceReady={(ws) => {
              clearSyncedVelaStorageWriteSuppression();
              wsRef.current = ws;
              refreshScriptIndicators();
            }}
            onMarketChange={handleMarketChange}
            onThemeChangeFromChart={setTheme}
            onFullscreenChange={setIsFullscreen}
            onReplayCutPicked={handleReplayCutPicked}
            onReplayStateChange={setReplayState}
            onReplayBarRevealed={handleReplayBarRevealed}
            onReplayNoticeChange={setReplayNotice}
            onHistoricalStatusChange={setHistoricalStatus}
            onOpenSymbolSearch={handleVelaOpenSymbolSearch}
            onTypeSymbolSearch={handleVelaTypeSymbolSearch}
            onCloseSymbolSearch={handleCloseSymbolSearch}
            isSymbolSearchOpen={isSymbolSearchOpen}
            onOpenAlerts={() => setActivePanel((cur) => (cur === 'alerts' ? null : 'alerts'))}
            onCrosshairPriceChange={(price) => {
              crosshairPriceRef.current = price;
            }}
            onEditPersonalIndicator={(item) => {
              setPineDraft({
                seq: Date.now(),
                mode: 'edit',
                personalId: item.id,
                name: item.name,
                source: item.source,
              });
              refreshScriptIndicators();
              setActivePanel('pine');
            }}
            onNewPersonalIndicator={() => {
              setPineDraft({
                seq: Date.now(),
                mode: 'new',
                personalId: null,
                name: '',
                source: `//@version=5\nindicator("我的自定义指标", overlay=true)\nplot(close, "Close", color=#2962ff)`,
              });
              refreshScriptIndicators();
              setActivePanel('pine');
            }}
          />

          {!isFullscreen && replayOpen && (
            <ReplayPanel
              symbol={marketInfo.symbol}
              currentBar={currentReplayBar}
              replayActive={replayState.active}
              expanded={replayPanelExpanded}
              onToggleExpanded={() => setReplayPanelExpanded((e) => !e)}
              onStepOne={handleStepReplay}
            />
          )}

          {!isFullscreen && !replayOpen && paperOpen && (
            <PaperTradingPanel
              symbol={marketInfo.symbol}
              lastPrice={marketInfo.lastPrice ?? null}
              expanded={paperPanelExpanded}
              onToggleExpanded={() => setPaperPanelExpanded((e) => !e)}
              onClose={() => setPaperOpen(false)}
              onSelectSymbol={handleSelectSymbol}
              quickOrderDraft={paperQuickOrderDraft}
              onClearQuickOrderDraft={() => setPaperQuickOrderDraft(null)}
            />
          )}

          {!isFullscreen && (
            <DomWidget
              open={showDom}
              symbol={marketInfo.symbol}
              lastPrice={marketInfo.lastPrice}
              onClose={() => setShowDom(false)}
            />
          )}

          {!isFullscreen && !replayOpen && !paperOpen && <SessionsClock />}
          <AlertToastStack />
        </div>

        {!isFullscreen && (
          <>
            <SidePanels
              activePanel={activePanel}
              activeSymbol={marketInfo.symbol}
              activePrice={marketInfo.lastPrice}
              externalAlertDraft={alertDraft}
              scriptIndicators={scriptIndicators}
              pineDraft={pineDraft}
              onClose={() => setActivePanel(null)}
              onSelectSymbol={(sym) => {
                handleSelectSymbol(sym);
                if (typeof window !== 'undefined' && window.innerWidth <= 640) {
                  setActivePanel(null);
                }
              }}
              onOpenSymbolSearch={openSymbolSearchModal}
              onApplyPreset={handleApplyPreset}
              onRunPineScript={handleRunPineScript}
              onRemoveIndicator={handleRemoveIndicator}
              onHotUpdatePersonalIndicator={handleHotUpdatePersonalIndicator}
            />

            <RightRail
              activePanel={activePanel}
              showDom={showDom}
              onTogglePanel={(id) => {
                if (id === 'pine') refreshScriptIndicators();
                setActivePanel((cur) => (cur === id ? null : id));
              }}
              onToggleDom={() => setShowDom((d) => !d)}
              onTriggerVelaPanel={triggerVelaPanel}
            />
          </>
        )}
      </div>

      {isFullscreen && (
        <button
          type="button"
          className="of-fs-exit-btn"
          onClick={exitFullscreen}
          title={t('退出全屏 (Shift+F)', 'Exit Fullscreen (Shift+F)')}
        >
          <Minimize2 size={14} />
          <span>{t('退出全屏', 'Exit Fullscreen')}</span>
          <span className="of-kbd">Shift+F</span>
        </button>
      )}

      <GoToTimeModal
        open={goToOpen}
        symbol={marketInfo.symbol}
        timeframe={marketInfo.timeframe}
        chartTimeZone={getChartDisplayTimeZone(wsRef.current)}
        replayOpen={replayOpen}
        initialTimestampMs={
          replayState.cursorTime ?? historicalStatus?.targetTime ?? null
        }
        onClose={() => setGoToOpen(false)}
        onJumpBrowse={async (targetMs, resolvedTimeZone) => {
          const mgr = historicalJumpRef.current;
          if (!mgr) {
            return { ok: false, error: t('图表尚未初始化完成，请稍后重试', 'Chart is still initializing, please try again') };
          }
          if (replayOpen) {
            await exitReplayMode();
          }
          return mgr.jumpToTimestamp(targetMs, { timeZone: resolvedTimeZone });
        }}
        onJumpReplay={async (targetMs) => {
          await startReplayAtTimestamp(targetMs);
        }}
      />
      <ExportCsvModal
        open={exportCsvOpen}
        ws={wsRef.current}
        onClose={() => setExportCsvOpen(false)}
      />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
      <AgentTokenModal
        open={agentTokenOpen}
        onClose={() => setAgentTokenOpen(false)}
      />
      <SyncConflictModal
        open={Boolean(syncConflict)}
        localState={syncConflict?.localState ?? null}
        cloudState={syncConflict?.cloudState ?? null}
        cloudUpdatedAt={syncConflict?.cloudUpdatedAt ?? 0}
        busy={syncConflictBusy}
        onUseCloud={() => {
          if (!syncConflict || !authUser) return;
          applyCloudSnapshot(
            authUser,
            syncConflict.cloudState,
            syncConflict.cloudRevision,
            syncConflict.cloudUpdatedAt,
            syncConflict.cloudHash
          );
        }}
        onUseLocal={async () => {
          if (!authUser) return;
          setSyncConflictBusy(true);
          try {
            const ok = await pushLocalToCloud({ force: true, overrideUser: authUser });
            if (ok) setSyncConflict(null);
          } finally {
            setSyncConflictBusy(false);
          }
        }}
        onCancel={() => {
          setSyncConflict(null);
        }}
      />
      <SymbolSearchModal
        open={symbolSearch.open}
        activeSymbol={marketInfo.symbol}
        initialQuery={symbolSearch.query}
        initialSource={symbolSearch.source}
        initialCategory={symbolSearch.category}
        watchlistOnlyHint={symbolSearch.watchlistOnlyHint}
        targetGroupId={symbolSearch.targetGroupId}
        targetGroupName={symbolSearch.targetGroupName}
        pickOverride={symbolSearch.pickOverride}
        onClose={handleCloseSymbolSearch}
        onSelectSymbol={handleSelectSymbol}
      />
      {syncToast && (
        <div
          className="of-sync-toast"
          data-testid="sync-toast"
          onMouseEnter={() => setSyncToastHover(true)}
          onMouseLeave={() => setSyncToastHover(false)}
        >
          <CloudDownload size={14} className="of-sync-toast-icon" />
          <span className="of-sync-toast-msg">{syncToast.message}</span>
          <div className="of-sync-toast-actions">
            {syncToast.switchCloudState && (
              <button
                type="button"
                className="of-sync-toast-btn of-sync-toast-btn--primary"
                data-testid="sync-toast-switch"
                onClick={handleSwitchToCloudView}
              >
                {t('切过去查看', 'Switch & View')}
              </button>
            )}
            {syncToast.canUndo && (
              <button
                type="button"
                className="of-sync-toast-btn"
                data-testid="sync-toast-undo"
                onClick={() => {
                  void handleUndoLastCloudSync();
                }}
              >
                <RotateCcw size={12} />
                <span>{t('撤销', 'Undo')}</span>
              </button>
            )}
            <button
              type="button"
              className="of-sync-toast-close"
              onClick={() => setSyncToast(null)}
              aria-label={t('关闭同步提示', 'Close sync toast')}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {closedTabUndoStack.length > 0 && (() => {
        const topUndo = closedTabUndoStack[closedTabUndoStack.length - 1];
        return (
          <div className="of-tab-undo-toast" role="status" data-testid="tab-undo-toast">
            <span>
              {tf('已关闭标签页「{name}」', 'Closed tab "{name}"', {
                name: topUndo.tab.name.trim() || topUndo.tab.symbol.split(':').pop() || 'Chart',
              })}
              {closedTabUndoStack.length > 1 ? tf('（待撤销 {n} 个）', ' ({n} more)', { n: closedTabUndoStack.length }) : ''}
            </span>
            <button
              type="button"
              className="of-tab-undo-btn"
              data-testid="tab-undo-btn"
              onClick={handleUndoCloseTab}
            >
              {t('撤销', 'Undo')}
            </button>
            <button
              type="button"
              className="of-tab-undo-close"
              aria-label={t('关闭提示', 'Close toast')}
              onClick={() => finalizeClosedTabCleanup(topUndo.tab.id)}
            >
              <X size={12} />
            </button>
          </div>
        );
      })()}
    </div>
  );
}
