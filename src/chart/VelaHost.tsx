import { useEffect, useRef, type MutableRefObject } from 'react';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { registerLocale, registerRendererDefaults } from '@luxalgo/vela/plugin';
import { SURFACE_OPEN_EVENT } from '@luxalgo/vela/ui';
import { PineWorkerEngine } from '@luxalgo/vela-pinets';
import zhHans from '@luxalgo/vela/locales/zh-Hans';
import en from '@luxalgo/vela/locales/en';
import { getLocale, subscribeLocale, t, tf, type AppLocale } from '../i18n';
import {
  createMarketProviders,
  estimateTimeframeMs,
  extractExchangePrefix,
  getMergedDefaultCatalogs,
  MarketDataProvider,
  sameSymbol,
  setReplayHistoryAnchor,
  subscribeProvidersMeta,
  toFullSymbol,
  marketPriceBus,
} from './marketProvider';
import {
  DEFAULT_SYNC_GROUP_OPTIONS,
  getWindowSyncId,
  multiWindowSyncBus,
  type SyncColorGroup,
  type SyncGroupId,
  type SyncGroupOptions,
} from './multiWindowSync';
import {
  ensurePineStatePersistenceRegistered,
  installPinePersistenceLifecycle,
} from './pinePersistence';
import { installIndicatorPickerPersonalFolder } from './indicatorPickerFolder';
import type { PersonalIndicatorItem } from './personalIndicatorsStore';
import { registerOrderflowPlugins } from './orderflowPlugins';
import {
  setPositionLabelSymbol,
  wireSplitPositionTools,
  type SplitPositionController,
} from './positionTools';
import {
  createReplayExtender,
  type ReplayExtenderHandle,
  type ReplayNotice,
} from './replayExtender';
import { createReplayMultiTfSync } from './replayMultiTfSync';
import type { ReplayBar } from './replayBroker';
import { setReplayOverlaySymbol } from './replayOverlay';
import {
  loadSavedStyle,
  mountSettingsTemplatesControl,
  persistActiveStyle,
} from './chartTemplates';
import { mountPaperTradingSettingsTab } from './paperSettingsTab';
import { mountLanguageSettingsTab } from './languageSettingsTab';
import {
  installCustomPriceLineRenderer,
  mountPriceLineSettingsControl,
} from './priceLineSettings';
import { installCrispCandleGeometry } from './candleGeometryPatch';
import {
  createHistoricalJumpManager,
  type ActiveHistoricalStatus,
  type HistoricalJumpManager,
} from './historicalJump';
import {
  attachShiftKeyTracker,
  copyWorkspaceScreenshot,
  createDrawingClipboardManager,
  isShiftHeld,
} from './drawingClipboard';
import { wireCustomTimeframeMenu } from './customTimeframes';
import {
  CLOUD_SYNC_APPLIED_EVENT,
  createSyncedVelaStorage,
  notifySyncedStorageChange,
} from './cloudSync';
import { installDrawingShiftSnap } from './drawingShiftSnap';
import { installDrawingLineLabel } from './drawingLineLabel';
import { installDrawingTvStyle } from './drawingTvStyle';
import { installDrawingTvInteraction } from './drawingTvInteraction';
import { installDrawingFavoritesAndToolbar } from './drawingFavoritesBar';
import { installDrawingTvSettingsDialog } from './drawingTvSettingsDialog';
import { installSymbolDrawingsVault } from './symbolDrawingsVault';

export interface ActiveMarketInfo {
  symbol: string;
  timeframe: string;
  priceStyle: string;
  lastPrice?: number;
}

export interface HostReplayState {
  active: boolean;
  playing: boolean;
  cursorTime: number | null;
  remaining: number;
  intervalMs: number;
}

export interface TopbarPortalTargets {
  leftActionsEl: HTMLElement | null;
  themeEl: HTMLElement | null;
}

interface VelaHostProps {
  theme: 'dark' | 'light';
  persistKey: string;
  initialSymbol?: string;
  initialTimeframe?: string;
  pickingReplayCut?: boolean;
  replaySpeedMs?: number;
  syncGroup?: SyncGroupId;
  syncOptions?: SyncGroupOptions;
  replayExtenderRef?: MutableRefObject<ReplayExtenderHandle | null>;
  historicalJumpRef?: MutableRefObject<HistoricalJumpManager | null>;
  topbarSlotRef?: MutableRefObject<HTMLDivElement | null>;
  onTopbarPortalsChange?: (targets: TopbarPortalTargets) => void;
  onWorkspaceReady: (ws: VelaWorkspace) => void;
  onMarketChange: (info: ActiveMarketInfo) => void;
  onThemeChangeFromChart: (theme: 'dark' | 'light') => void;
  onFullscreenChange: (on: boolean) => void;
  onReplayCutPicked?: (time: number) => void;
  onReplayStateChange?: (state: HostReplayState) => void;
  onReplayBarRevealed?: (symbol: string, bar: ReplayBar) => void;
  onReplayNoticeChange?: (notice: ReplayNotice | null) => void;
  onHistoricalStatusChange?: (status: ActiveHistoricalStatus | null) => void;
  onOpenSymbolSearch?: (initialQuery: string, onPickOverride?: (symbol: string) => void) => void;
  onTypeSymbolSearch?: (text: string) => void;
  onCloseSymbolSearch?: () => void;
  isSymbolSearchOpen?: () => boolean;
  onOpenAlerts?: () => void;
  onCrosshairPriceChange?: (price: number | null) => void;
  onEditPersonalIndicator?: (item: PersonalIndicatorItem) => void;
  onNewPersonalIndicator?: () => void;
}

function inferThemeMode(payload: unknown): 'dark' | 'light' | null {
  if (payload === 'dark' || payload === 'light') return payload;
  if (payload && typeof payload === 'object') {
    const bg = (payload as { background?: unknown }).background;
    if (typeof bg === 'string') {
      const m = bg.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (m) {
        const hex =
          m[1].length === 3
            ? m[1]
                .split('')
                .map((c) => c + c)
                .join('')
            : m[1];
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return luma > 0.5 ? 'light' : 'dark';
      }
    }
  }
  return null;
}

const registeredVelaLocales = new Set<AppLocale>();
const velaLocaleInflight = new Map<AppLocale, Promise<void>>();

const GZ_VELA_OVERRIDES: Partial<Record<AppLocale, Record<string, string>>> = {
  'zh-Hans': {
    'widget.topbar.fullscreen': '全屏 (Shift+F)',
    'workspace.fullscreen.hint': '按 Shift+F 退出全屏',
    'drawing.bar.duplicate': '克隆 (原位复制)',
    'widget.objectTree.duplicate': '克隆 (原位复制)',
    'widget.objectTree.duplicateSelected': '克隆所选画图',
    'widget.topbar.screenshot': '复制截图到剪贴板 (Shift+点击下载)',
    'widget.moreDrawer.screenshot': '复制截图',
    'workspace.keys.screenshot': '复制布局截图到剪贴板',
  },
  'zh-Hant': {
    'widget.topbar.fullscreen': '全螢幕 (Shift+F)',
    'workspace.fullscreen.hint': '按 Shift+F 退出全螢幕',
    'drawing.bar.duplicate': '克隆 (原位複製)',
    'widget.objectTree.duplicate': '克隆 (原位複製)',
    'widget.objectTree.duplicateSelected': '克隆所選繪圖',
    'widget.topbar.screenshot': '複製截圖至剪貼簿 (Shift+點擊下載)',
    'widget.moreDrawer.screenshot': '複製截圖',
    'workspace.keys.screenshot': '複製版面截圖至剪貼簿',
  },
  en: {
    'widget.topbar.fullscreen': 'Fullscreen (Shift+F)',
    'workspace.fullscreen.hint': 'Press Shift+F to exit fullscreen',
    'drawing.bar.duplicate': 'Clone (in place)',
    'widget.objectTree.duplicate': 'Clone (in place)',
    'widget.objectTree.duplicateSelected': 'Clone selected drawings',
    'widget.topbar.screenshot': 'Copy screenshot to clipboard (Shift+Click to download)',
    'widget.moreDrawer.screenshot': 'Copy screenshot',
    'workspace.keys.screenshot': 'Copy layout screenshot to clipboard',
  },
  ja: {
    'widget.topbar.fullscreen': '全画面 (Shift+F)',
    'workspace.fullscreen.hint': 'Shift+F で全画面を終了',
    'drawing.bar.duplicate': '複製 (同位置)',
    'widget.objectTree.duplicate': '複製 (同位置)',
    'widget.objectTree.duplicateSelected': '選択した描画を複製',
    'widget.topbar.screenshot': 'スクリーンショットをコピー (Shift+クリックで保存)',
    'widget.moreDrawer.screenshot': 'スクリーンショットをコピー',
    'workspace.keys.screenshot': 'レイアウト画像をコピー',
  },
  ko: {
    'widget.topbar.fullscreen': '전체 화면 (Shift+F)',
    'workspace.fullscreen.hint': 'Shift+F 를 눌러 전체 화면 종료',
    'drawing.bar.duplicate': '복제 (제자리)',
    'widget.objectTree.duplicate': '복제 (제자리)',
    'widget.objectTree.duplicateSelected': '선택한 드로잉 복제',
    'widget.topbar.screenshot': '스크린샷 복사 (Shift+클릭 저장)',
    'widget.moreDrawer.screenshot': '스크린샷 복사',
    'workspace.keys.screenshot': '레이아웃 스크린샷 복사',
  },
  es: {
    'widget.topbar.fullscreen': 'Pantalla completa (Shift+F)',
    'workspace.fullscreen.hint': 'Pulsa Shift+F para salir de pantalla completa',
    'drawing.bar.duplicate': 'Clonar (en su lugar)',
    'widget.objectTree.duplicate': 'Clonar (en su lugar)',
    'widget.objectTree.duplicateSelected': 'Clonar dibujos seleccionados',
    'widget.topbar.screenshot': 'Copiar captura al portapapeles (Shift+Clic descargar)',
    'widget.moreDrawer.screenshot': 'Copiar captura',
    'workspace.keys.screenshot': 'Copiar captura del diseño al portapapeles',
  },
  'pt-BR': {
    'widget.topbar.fullscreen': 'Tela cheia (Shift+F)',
    'workspace.fullscreen.hint': 'Pressione Shift+F para sair da tela cheia',
    'drawing.bar.duplicate': 'Clonar (no local)',
    'widget.objectTree.duplicate': 'Clonar (no local)',
    'widget.objectTree.duplicateSelected': 'Clonar desenhos selecionados',
    'widget.topbar.screenshot': 'Copiar captura (Shift+Clique para baixar)',
    'widget.moreDrawer.screenshot': 'Copiar captura',
    'workspace.keys.screenshot': 'Copiar captura do layout',
  },
  fr: {
    'widget.topbar.fullscreen': 'Plein écran (Shift+F)',
    'workspace.fullscreen.hint': 'Appuyez sur Shift+F pour quitter le plein écran',
    'drawing.bar.duplicate': 'Cloner (sur place)',
    'widget.objectTree.duplicate': 'Cloner (sur place)',
    'widget.objectTree.duplicateSelected': 'Cloner les dessins sélectionnés',
    'widget.topbar.screenshot': 'Copier la capture (Shift+Clic télécharger)',
    'widget.moreDrawer.screenshot': 'Copier la capture',
    'workspace.keys.screenshot': 'Copier la capture de la mise en page',
  },
};

function registerBaseVelaLocales(): void {
  if (!registeredVelaLocales.has('zh-Hans')) {
    registerLocale({
      ...zhHans,
      messages: {
        ...zhHans.messages,
        ...GZ_VELA_OVERRIDES['zh-Hans'],
      },
    });
    registeredVelaLocales.add('zh-Hans');
  }
  if (!registeredVelaLocales.has('en')) {
    registerLocale({
      ...en,
      messages: {
        ...en.messages,
        ...GZ_VELA_OVERRIDES.en,
      },
    });
    registeredVelaLocales.add('en');
  }
}

async function importVelaLocalePack(locale: AppLocale) {
  switch (locale) {
    case 'zh-Hant':
      return (await import('@luxalgo/vela/locales/zh-Hant')).default;
    case 'ja':
      return (await import('@luxalgo/vela/locales/ja')).default;
    case 'ko':
      return (await import('@luxalgo/vela/locales/ko')).default;
    case 'es':
      return (await import('@luxalgo/vela/locales/es')).default;
    case 'pt-BR':
      return (await import('@luxalgo/vela/locales/pt-BR')).default;
    case 'fr':
      return (await import('@luxalgo/vela/locales/fr')).default;
    case 'en':
      return en;
    default:
      return zhHans;
  }
}

function ensureVelaLocaleRegistered(locale: AppLocale): Promise<void> {
  if (registeredVelaLocales.has(locale)) return Promise.resolve();
  const existing = velaLocaleInflight.get(locale);
  if (existing) return existing;

  const task = importVelaLocalePack(locale)
    .then((pack) => {
      registerLocale({
        ...pack,
        messages: {
          ...pack.messages,
          ...(GZ_VELA_OVERRIDES[locale] ?? {}),
        },
      });
      registeredVelaLocales.add(locale);
    })
    .catch(() => {
      // Keep fallback locale active if dynamic import fails
    })
    .finally(() => {
      velaLocaleInflight.delete(locale);
    });
  velaLocaleInflight.set(locale, task);
  return task;
}

export function VelaHost({
  theme,
  persistKey,
  initialSymbol = 'BINANCE:BTCUSDT.P',
  initialTimeframe = '5',
  pickingReplayCut = false,
  replaySpeedMs = 1000,
  syncGroup = 'none',
  syncOptions = DEFAULT_SYNC_GROUP_OPTIONS,
  replayExtenderRef,
  historicalJumpRef,
  topbarSlotRef,
  onTopbarPortalsChange,
  onWorkspaceReady,
  onMarketChange,
  onThemeChangeFromChart,
  onFullscreenChange,
  onReplayCutPicked,
  onReplayStateChange,
  onReplayBarRevealed,
  onReplayNoticeChange,
  onHistoricalStatusChange,
  onOpenSymbolSearch,
  onTypeSymbolSearch,
  onCloseSymbolSearch,
  isSymbolSearchOpen,
  onOpenAlerts,
  onCrosshairPriceChange,
  onEditPersonalIndicator,
  onNewPersonalIndicator,
}: VelaHostProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<VelaWorkspace | null>(null);

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const appliedThemeRef = useRef<'dark' | 'light'>(theme);
  const suppressConfigSaveUntilRef = useRef(0);
  const pickingReplayCutRef = useRef(pickingReplayCut);
  pickingReplayCutRef.current = pickingReplayCut;
  const replaySpeedMsRef = useRef(replaySpeedMs);
  replaySpeedMsRef.current = replaySpeedMs;
  const syncGroupRef = useRef<SyncGroupId>(syncGroup);
  syncGroupRef.current = syncGroup;
  const syncOptionsRef = useRef<SyncGroupOptions>(syncOptions);
  syncOptionsRef.current = syncOptions;
  const cancelPendingSyncRafsRef = useRef<(() => void) | null>(null);
  const posCtlRef = useRef<SplitPositionController | null>(null);

  const onWorkspaceReadyRef = useRef(onWorkspaceReady);
  onWorkspaceReadyRef.current = onWorkspaceReady;
  const onMarketChangeRef = useRef(onMarketChange);
  onMarketChangeRef.current = onMarketChange;
  const onThemeChangeRef = useRef(onThemeChangeFromChart);
  onThemeChangeRef.current = onThemeChangeFromChart;
  const onFullscreenChangeRef = useRef(onFullscreenChange);
  onFullscreenChangeRef.current = onFullscreenChange;
  const onReplayCutPickedRef = useRef(onReplayCutPicked);
  onReplayCutPickedRef.current = onReplayCutPicked;
  const onReplayStateChangeRef = useRef(onReplayStateChange);
  onReplayStateChangeRef.current = onReplayStateChange;
  const onReplayBarRevealedRef = useRef(onReplayBarRevealed);
  onReplayBarRevealedRef.current = onReplayBarRevealed;
  const onReplayNoticeChangeRef = useRef(onReplayNoticeChange);
  onReplayNoticeChangeRef.current = onReplayNoticeChange;
  const onHistoricalStatusChangeRef = useRef(onHistoricalStatusChange);
  onHistoricalStatusChangeRef.current = onHistoricalStatusChange;
  const onOpenSymbolSearchRef = useRef(onOpenSymbolSearch);
  onOpenSymbolSearchRef.current = onOpenSymbolSearch;
  const onTypeSymbolSearchRef = useRef(onTypeSymbolSearch);
  onTypeSymbolSearchRef.current = onTypeSymbolSearch;
  const onCloseSymbolSearchRef = useRef(onCloseSymbolSearch);
  onCloseSymbolSearchRef.current = onCloseSymbolSearch;
  const isSymbolSearchOpenRef = useRef(isSymbolSearchOpen);
  isSymbolSearchOpenRef.current = isSymbolSearchOpen;
  const onOpenAlertsRef = useRef(onOpenAlerts);
  onOpenAlertsRef.current = onOpenAlerts;
  const onCrosshairPriceChangeRef = useRef(onCrosshairPriceChange);
  onCrosshairPriceChangeRef.current = onCrosshairPriceChange;
  const onEditPersonalIndicatorRef = useRef(onEditPersonalIndicator);
  onEditPersonalIndicatorRef.current = onEditPersonalIndicator;
  const onNewPersonalIndicatorRef = useRef(onNewPersonalIndicator);
  onNewPersonalIndicatorRef.current = onNewPersonalIndicator;
  const onTopbarPortalsChangeRef = useRef(onTopbarPortalsChange);
  onTopbarPortalsChangeRef.current = onTopbarPortalsChange;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const bootTheme = themeRef.current;
    appliedThemeRef.current = bootTheme;
    let disposed = false;

    registerBaseVelaLocales();
    const bootLocale = getLocale();
    const initialVelaLocale: AppLocale =
      bootLocale === 'zh-Hans' || bootLocale === 'en' ? bootLocale : 'en';
    registerOrderflowPlugins();
    ensurePineStatePersistenceRegistered();
    registerRendererDefaults({
      attribution:
        '<img class="gz-chart-brand-logo gz-chart-brand-logo--dark" src="/gz-logo-dark.png" alt="GZchart" draggable="false" />' +
        '<img class="gz-chart-brand-logo gz-chart-brand-logo--light" src="/gz-logo-light.png" alt="GZchart" draggable="false" />',
    });

    const initialProviders = createMarketProviders([
      extractExchangePrefix(initialSymbol),
      extractExchangePrefix(toFullSymbol(initialSymbol)),
    ]);
    const registeredExchanges = new Set(Object.keys(initialProviders).map((k) => k.toLowerCase()));

    const ws = new VelaWorkspace(el, {
      layout: '1',
      symbol: initialSymbol,
      timeframe: initialTimeframe,
      bars: 1500,
      theme: bootTheme,
      live: true,
      persist: persistKey,
      storage: createSyncedVelaStorage(),
      locale: initialVelaLocale,
      sync: { viewport: true },
      topbar: {
        left: ['symbol', 'compare', 'timeframes', 'style', 'indicators'],
        right: ['undo-redo', 'layout', 'actions', 'screenshot', 'fullscreen'],
      },
      upColor: bootTheme === 'dark' ? '#089981' : '#067765',
      downColor: bootTheme === 'dark' ? '#f23645' : '#c22b37',
      engines: {
        pine: () => new PineWorkerEngine(),
      },
      providers: initialProviders,
    });

    const getVisibleSettingsDialog = (): HTMLElement | null => {
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('.vela-dialog--settings'));
      for (const dlg of dialogs) {
        if (!dlg.isConnected || dlg.hidden) continue;
        const pos = dlg.closest<HTMLElement>('.vela-dialog-positioner');
        if (pos && pos.style.display === 'none') continue;
        return dlg;
      }
      return null;
    };

    const applyLocaleToWorkspace = (nextLocale: AppLocale) => {
      void ensureVelaLocaleRegistered(nextLocale).then(() => {
        if (disposed || getLocale() !== nextLocale) return;
        const openDlg = getVisibleSettingsDialog();
        let activeTestId: string | null = null;
        let activeTabIdx = -1;
        if (openDlg) {
          const activeTab = openDlg.querySelector<HTMLElement>('.vela-sd-tab.on');
          activeTestId = activeTab?.dataset.testid || null;
          if (activeTab) {
            activeTabIdx = Array.from(openDlg.querySelectorAll<HTMLElement>('.vela-sd-tab')).indexOf(activeTab);
          }
        }
        try {
          ws.setLocale(nextLocale);
        } catch {
          // ignore if workspace is mid-destroy
        }
        const clearBtn = wsAny.drawToolbar?.root?.querySelector?.('[data-testid="dtb-clear-drawings"]');
        if (clearBtn instanceof HTMLElement) {
          const nextLabel = t('一键清除当前标的绘图', 'Clear all drawings for active symbol', nextLocale);
          clearBtn.title = nextLabel;
          clearBtn.setAttribute('aria-label', nextLabel);
        }
        if (openDlg) {
          const renderer = ws.active?.chart.renderer as
            | { closeDialogs?: () => void; openSettings?: () => void }
            | undefined;
          if (typeof renderer?.closeDialogs === 'function' && typeof renderer?.openSettings === 'function') {
            try {
              renderer.closeDialogs();
              renderer.openSettings();
              window.requestAnimationFrame(() => {
                if (disposed) return;
                const reopened = getVisibleSettingsDialog();
                if (!reopened) return;
                if (activeTestId) {
                  reopened.querySelector<HTMLButtonElement>(`[data-testid="${activeTestId}"]`)?.click();
                } else if (activeTabIdx > 0) {
                  const tabs = Array.from(reopened.querySelectorAll<HTMLButtonElement>('.vela-sd-tab'));
                  tabs[activeTabIdx]?.click();
                }
              });
            } catch {
              // ignore if dialog cannot reopen
            }
          }
        }
      });
    };

    if (bootLocale !== initialVelaLocale) {
      applyLocaleToWorkspace(bootLocale);
    }

    const unsubLocale = subscribeLocale((nextLocale) => {
      applyLocaleToWorkspace(nextLocale);
    });

    const unsubProvidersMeta = subscribeProvidersMeta((meta) => {
      const feed = (ws as unknown as {
        feed?: { registerProvider?: (name: string, provider: unknown) => void };
      }).feed;
      if (typeof feed?.registerProvider !== 'function') return;
      const catalogs = getMergedDefaultCatalogs();
      for (const rawEx of meta.exchanges || []) {
        const ex = rawEx.trim().toLowerCase();
        if (!ex || registeredExchanges.has(ex)) continue;
        registeredExchanges.add(ex);
        try {
          feed.registerProvider(ex, new MarketDataProvider(ex.toUpperCase(), catalogs[ex] ?? []));
        } catch {
          // ignore if workspace is mid-destroy
        }
      }
    });

    wsRef.current = ws;

    const removeLegacyVelaLinks = () => {
      el.querySelectorAll(
        'a.vela-attribution, a[href*="velacharts.dev"], a[href*="luxalgo.com"]'
      ).forEach((node) => node.remove());
    };
    removeLegacyVelaLinks();
    window.requestAnimationFrame(removeLegacyVelaLinks);

    const disposeCustomTimeframes = wireCustomTimeframeMenu(ws);
    const disposePinePersistence = installPinePersistenceLifecycle(ws);
    const disposePriceLineRenderer = installCustomPriceLineRenderer(ws);
    const disposeCandleGeometry = installCrispCandleGeometry(ws);

    const wsAny = ws as unknown as {
      symbolPicker?: {
        open?: (initialQuery?: string, pickerOpts?: { onSelect?: (ticker: string) => void }) => void;
        type?: (text: string) => void;
        close?: () => void;
        isOpen?: boolean;
      };
      openAlertsMenu?: (anchor?: unknown) => void;
      keymap?: { rebind?: (id: string, keys: string | string[] | null) => void };
      onFullscreenEscape?: (ev: KeyboardEvent) => void;
      toastHost?: { show?: (msg: string, tone?: string) => void };
      drawToolbar?: {
        width?: number;
        root?: HTMLElement;
        collapseBtn?: HTMLElement | null;
        styleRoot?: () => void;
        rebuild?: () => void;
        makeButton?: (svg: string, title: string, onClick: () => void) => HTMLButtonElement;
      };
      syncRows?: () => Array<{ id: string; label: string; checked: boolean }>;
      root?: HTMLElement;
      topbar?: { el?: HTMLElement; setLayout?: (id: string) => void };
    };

    // Hoist Vela's native topbar into the unified full-width top strip and expose React portal slots
    const slotEl = topbarSlotRef?.current ?? null;
    const hostedTopbarEl = wsAny.topbar?.el ?? null;
    let portalSepEl: HTMLSpanElement | null = null;
    let leftActionsPortalEl: HTMLDivElement | null = null;
    let themePortalEl: HTMLDivElement | null = null;

    const mirrorVelaThemeAttr = () => {
      if (!slotEl) return;
      const themedRoot =
        (wsAny.root?.hasAttribute?.('data-vela-theme') ? wsAny.root : null) ??
        el.querySelector('[data-vela-theme]');
      const attrVal = themedRoot?.getAttribute('data-vela-theme');
      if (attrVal) {
        slotEl.setAttribute('data-vela-theme', attrVal);
      } else {
        slotEl.removeAttribute('data-vela-theme');
      }
    };

    if (slotEl && hostedTopbarEl) {
      slotEl.replaceChildren(hostedTopbarEl);
      mirrorVelaThemeAttr();

      const rightGroup = hostedTopbarEl.querySelector('.vela-topbar-right');
      portalSepEl = document.createElement('span');
      portalSepEl.className = 'vela-sep of-tb-action-sep';
      portalSepEl.setAttribute('aria-hidden', 'true');

      leftActionsPortalEl = document.createElement('div');
      leftActionsPortalEl.className = 'of-tb-left-actions';

      if (rightGroup) {
        hostedTopbarEl.insertBefore(portalSepEl, rightGroup);
        hostedTopbarEl.insertBefore(leftActionsPortalEl, rightGroup);
      } else {
        hostedTopbarEl.appendChild(portalSepEl);
        hostedTopbarEl.appendChild(leftActionsPortalEl);
      }

      themePortalEl = document.createElement('div');
      themePortalEl.className = 'of-tb-theme-slot';
      const fsBtn = rightGroup?.querySelector('.vela-widget-fullscreen');
      if (rightGroup && fsBtn) {
        rightGroup.insertBefore(themePortalEl, fsBtn);
      } else if (rightGroup) {
        rightGroup.appendChild(themePortalEl);
      }

      onTopbarPortalsChangeRef.current?.({
        leftActionsEl: leftActionsPortalEl,
        themeEl: themePortalEl,
      });
    }

    // Expose "Sync Time (Pan & Zoom)" in Vela's built-in Layout Sync menu and default it ON once
    const vpInitFlag = `gzchart-vp-sync-init:${persistKey}`;
    try {
      if (window.localStorage.getItem(vpInitFlag) !== '1') {
        window.localStorage.setItem(vpInitFlag, '1');
        notifySyncedStorageChange(vpInitFlag);
        if (!ws.sync.get('viewport')) {
          ws.sync.set('viewport', true);
        }
      }
    } catch {
      // ignore storage failure
    }
    const origSyncRows = wsAny.syncRows?.bind(ws);
    if (typeof origSyncRows === 'function') {
      wsAny.syncRows = () => [
        ...origSyncRows(),
        {
          id: 'viewport',
          label: '时间（平移与缩放）',
          checked: Boolean(ws.sync.get('viewport')),
        },
      ];
      wsAny.topbar?.setLayout?.(ws.layout.id);
    }

    // Fullscreen hotkey: Shift+F exclusively (unbind Alt+Enter and disable Vela's Esc exit)
    wsAny.keymap?.rebind?.('chart.fullscreen', 'shift+f');
    wsAny.onFullscreenEscape = () => {};

    const disposeIndicatorFolder = installIndicatorPickerPersonalFolder(ws, {
      onEditPersonal: (item) => onEditPersonalIndicatorRef.current?.(item),
      onNewPersonal: () => onNewPersonalIndicatorRef.current?.(),
      onNotify: (msg, kind) => wsAny.toastHost?.show?.(msg, kind || 'info'),
    });

    const clearActiveSymbolDrawings = () => {
      const activeCell = ws.active;
      if (!activeCell) return;
      const activeSym = activeCell.symbol || initialSymbol;
      const displaySym = activeSym.includes(':') ? activeSym.split(':', 2)[1] : activeSym;
      const allCells = typeof ws.cells === 'function' ? ws.cells() : [activeCell];
      const matchingCells = allCells.filter((c) => sameSymbol(c.symbol || '', activeSym));
      const targets = matchingCells.length > 0 ? matchingCells : [activeCell];

      let total = 0;
      for (const c of targets) {
        const drawingsApi = c.chart.drawings as unknown as {
          toJSON?: () => { drawings?: unknown[] };
          clear?: () => void;
        };
        const count = drawingsApi.toJSON?.()?.drawings?.length ?? 0;
        total += count;
        drawingsApi.clear?.();
      }
      wsAny.toastHost?.show?.(
        total > 0
          ? tf(
              '已清除 {sym} 的 {n} 个绘图 (Ctrl+Z 可撤销)',
              'Cleared {n} drawings on {sym} (Ctrl+Z to undo)',
              { sym: displaySym, n: total }
            )
          : tf('{sym} 当前无绘图', 'No drawings on {sym}', { sym: displaySym }),
        'info'
      );
    };

    const CLEAR_DRAWINGS_TRASH_SVG =
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.2h11"/><path d="M6 4.2V2.8a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8v1.4"/><path d="M4.2 4.2l.6 8.5a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9l.6-8.5"/><path d="M6.6 6.8v4.2M9.4 6.8v4.2"/></svg>';

    const injectClearDrawingsBtn = () => {
      const dtb = wsAny.drawToolbar;
      const root = dtb?.root;
      if (!root) return;
      if (root.querySelector('[data-testid="dtb-clear-drawings"]')) return;

      const label = t('一键清除当前标的绘图', 'Clear all drawings for active symbol');
      let btn: HTMLButtonElement;
      if (typeof dtb.makeButton === 'function') {
        btn = dtb.makeButton(CLEAR_DRAWINGS_TRASH_SVG, label, clearActiveSymbolDrawings);
      } else {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'vela-dtb-btn';
        btn.innerHTML = `<span class="vela-dtb-hit">${CLEAR_DRAWINGS_TRASH_SVG}</span>`;
        btn.addEventListener('click', clearActiveSymbolDrawings);
      }
      btn.dataset.testid = 'dtb-clear-drawings';
      btn.title = label;
      btn.setAttribute('aria-label', label);

      if (dtb.collapseBtn && dtb.collapseBtn.parentElement === root) {
        root.insertBefore(btn, dtb.collapseBtn);
      } else {
        root.appendChild(btn);
      }
    };

    if (wsAny.drawToolbar) {
      wsAny.drawToolbar.width = 52;
      wsAny.drawToolbar.styleRoot?.();
      const origRebuild = wsAny.drawToolbar.rebuild;
      if (typeof origRebuild === 'function') {
        wsAny.drawToolbar.rebuild = () => {
          origRebuild.call(wsAny.drawToolbar);
          injectClearDrawingsBtn();
        };
      }
      injectClearDrawingsBtn();
    }

    window.addEventListener('gz:clear-active-drawings', clearActiveSymbolDrawings);

    const posCtl = wireSplitPositionTools(
      ws,
      el,
      () => pickingReplayCutRef.current,
      () => initialTimeframe
    );
    posCtlRef.current = posCtl;

    if (onOpenAlertsRef.current) {
      wsAny.openAlertsMenu = () => {
        onOpenAlertsRef.current?.();
      };
    }
    if (wsAny.symbolPicker && onOpenSymbolSearchRef.current) {
      const picker = wsAny.symbolPicker;
      picker.open = (initialQuery = '', pickerOpts) => {
        if (!pickerOpts?.onSelect) {
          const cells = typeof ws.cells === 'function' ? ws.cells() : [];
          for (const cell of cells) {
            cell.chart.renderer.closeDialogs();
          }
        }
        onOpenSymbolSearchRef.current?.(initialQuery, pickerOpts?.onSelect);
      };
      picker.type = (text: string) => {
        onTypeSymbolSearchRef.current?.(text);
      };
      picker.close = () => {
        onCloseSymbolSearchRef.current?.();
      };
      try {
        Object.defineProperty(picker, 'isOpen', {
          configurable: true,
          get: () => Boolean(isSymbolSearchOpenRef.current?.()),
        });
      } catch {
        // ignore if non-configurable
      }
    }

    const savedStyle = loadSavedStyle();
    if (savedStyle?.config) {
      suppressConfigSaveUntilRef.current = Date.now() + 400;
      const cells = typeof ws.cells === 'function' ? ws.cells() : [];
      if (cells.length > 0) {
        for (const cell of cells) {
          cell.chart.renderer.applyConfig(savedStyle.config);
        }
      } else {
        ws.active?.chart.renderer.applyConfig(savedStyle.config);
      }
    }

    onWorkspaceReadyRef.current(ws);

    const markProgrammaticChange = () => {
      suppressConfigSaveUntilRef.current = Date.now() + 300;
    };

    const syncThemeFromInternal = (mode: 'dark' | 'light') => {
      appliedThemeRef.current = mode;
      themeRef.current = mode;
      onThemeChangeRef.current(mode);
    };

    let lastBroadcastSymbol = ws.active?.symbol || initialSymbol;
    let lastBroadcastTimeframe = ws.active?.timeframe || initialTimeframe;
    let remoteSymbolGuard: { value: string; until: number } | null = null;
    let remoteTimeframeGuard: { value: string; until: number } | null = null;
    let remoteViewportGuard: { from: number; to: number; eps: number; until: number } | null = null;
    let lastCrosshairSenderId: string | null = null;

    const clearAllGhostCrosshairs = () => {
      const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
      for (const c of cells) {
        try {
          c.chart.renderer.setExternalCrosshair?.(null, null);
        } catch {
          // ignore if cell is mid-destroy
        }
      }
    };

    const maybeBroadcastActiveMarket = (sym: string, tf: string) => {
      const group = syncGroupRef.current;
      const opts = syncOptionsRef.current;
      const now = Date.now();
      if (sym !== lastBroadcastSymbol) {
        lastBroadcastSymbol = sym;
        const guardMatches =
          remoteSymbolGuard !== null &&
          now < remoteSymbolGuard.until &&
          sameSymbol(sym, remoteSymbolGuard.value);
        remoteSymbolGuard = null;
        if (!guardMatches && group !== 'none' && opts.symbol) {
          multiWindowSyncBus.broadcastSymbol(group, sym);
        }
      }
      if (tf !== lastBroadcastTimeframe) {
        lastBroadcastTimeframe = tf;
        const guardMatches =
          remoteTimeframeGuard !== null &&
          now < remoteTimeframeGuard.until &&
          tf === remoteTimeframeGuard.value;
        remoteTimeframeGuard = null;
        if (!guardMatches && group !== 'none' && opts.timeframe) {
          multiWindowSyncBus.broadcastTimeframe(group, tf);
        }
      }
    };

    const syncActiveInfo = () => {
      const cell = ws.active;
      if (!cell) return;
      const chart = cell.chart;
      const sym = cell.symbol || initialSymbol;
      const tf = cell.timeframe || initialTimeframe;
      setReplayOverlaySymbol(sym);
      setPositionLabelSymbol(sym);
      const livePrice = marketPriceBus.getLatestPrice(sym);

      maybeBroadcastActiveMarket(sym, tf);

      onMarketChangeRef.current({
        symbol: sym,
        timeframe: tf,
        priceStyle: (chart.renderer?.get?.('priceStyle') as string) || 'candles',
        lastPrice: livePrice,
      });
    };

    const unsubPrice = marketPriceBus.onPrice((ticker, price) => {
      const cell = ws.active;
      if (!cell) return;
      const activeSym = cell.symbol || initialSymbol;
      if (sameSymbol(ticker, activeSym)) {
        onMarketChangeRef.current({
          symbol: activeSym,
          timeframe: cell.timeframe || initialTimeframe,
          priceStyle: (cell.chart.renderer?.get?.('priceStyle') as string) || 'candles',
          lastPrice: price,
        });
      }
    });

    let activeCellUnsub: (() => void) | null = null;
    let boundActiveCellId: string | null = null;
    let boundActiveChart: unknown = null;
    let configSaveTimer: number | null = null;

    const bindActiveCell = () => {
      const cell = ws.active;
      if (!cell) {
        activeCellUnsub?.();
        activeCellUnsub = null;
        boundActiveCellId = null;
        boundActiveChart = null;
        return;
      }
      if (cell.id === boundActiveCellId && cell.chart === boundActiveChart) {
        return;
      }
      activeCellUnsub?.();
      activeCellUnsub = null;
      boundActiveCellId = cell.id;
      boundActiveChart = cell.chart;

      const u1 = cell.chart.renderer.onConfigChanged(() => {
        if (Date.now() < suppressConfigSaveUntilRef.current) return;
        if (configSaveTimer !== null) window.clearTimeout(configSaveTimer);
        configSaveTimer = window.setTimeout(() => {
          const cfg = cell.chart.renderer.getConfig() as unknown as Record<string, unknown> | null;
          if (cfg) {
            persistActiveStyle({ mode: themeRef.current, config: cfg });
          }
        }, 200);
      });

      const u2 = cell.chart.on('theme:changed', (nextTheme) => {
        const mode = inferThemeMode(nextTheme);
        if (!mode) return;
        syncThemeFromInternal(mode);
        if (Date.now() < suppressConfigSaveUntilRef.current) return;
        const cfg = cell.chart.renderer.getConfig() as unknown as Record<string, unknown> | null;
        persistActiveStyle({ mode, config: cfg ?? undefined });
      });

      posCtl.installLockOnExisting(cell);

      const u4 = cell.chart.renderer.onClick((ev) => {
        if (pickingReplayCutRef.current && ev.time !== null && typeof ev.time === 'number') {
          onReplayCutPickedRef.current?.(ev.time);
          return;
        }
        posCtl.handleChartClick(cell, ev);
      });

      const u5 = cell.chart.renderer.onCrosshairMove((ev) => {
        onCrosshairPriceChangeRef.current?.(
          ev.paneKind === 'study' ? null : (ev.price ?? null)
        );
      });

      const u6 = cell.chart.on('drawing:tool', ({ type }) => {
        if (type) posCtl.cancelArm(false);
      });

      const u7 = cell.chart.on('market:changed', () => {
        syncActiveInfo();
      });

      activeCellUnsub = () => {
        u1?.();
        u2?.();
        u4?.();
        u5?.();
        u6?.();
        u7?.();
      };
    };

    bindActiveCell();

    let pendingCrosshair: { group: SyncColorGroup; time: number; price: number | null; symbol: string } | null = null;
    let crosshairRaf: number | null = null;
    let pendingViewport: { group: SyncColorGroup; range: { from: number; to: number } } | null = null;
    let viewportRaf: number | null = null;
    const syncCellUnsubs = new Map<string, { chart: unknown; unsub: () => void }>();

    const cancelPendingSyncRafs = () => {
      if (crosshairRaf !== null) {
        window.cancelAnimationFrame(crosshairRaf);
        crosshairRaf = null;
      }
      pendingCrosshair = null;
      if (viewportRaf !== null) {
        window.cancelAnimationFrame(viewportRaf);
        viewportRaf = null;
      }
      pendingViewport = null;
      remoteViewportGuard = null;
      lastCrosshairSenderId = null;
    };
    cancelPendingSyncRafsRef.current = cancelPendingSyncRafs;

    const flushCrosshair = () => {
      crosshairRaf = null;
      const payload = pendingCrosshair;
      pendingCrosshair = null;
      if (!payload) return;
      const group = syncGroupRef.current;
      if (group === 'none' || group !== payload.group || !syncOptionsRef.current.crosshair) return;
      multiWindowSyncBus.broadcastCrosshair(payload.group, payload.time, payload.price, payload.symbol);
    };

    const flushViewport = () => {
      viewportRaf = null;
      const payload = pendingViewport;
      pendingViewport = null;
      if (!payload) return;
      const group = syncGroupRef.current;
      if (group === 'none' || group !== payload.group || !syncOptionsRef.current.viewport) return;
      multiWindowSyncBus.broadcastViewport(payload.group, payload.range);
    };

    const bindSyncCells = () => {
      const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
      const liveIds = new Set(cells.map((c) => c.id));
      for (const [id, entry] of syncCellUnsubs) {
        if (!liveIds.has(id)) {
          entry.unsub();
          syncCellUnsubs.delete(id);
        }
      }
      for (const cell of cells) {
        const existing = syncCellUnsubs.get(cell.id);
        if (existing && existing.chart === cell.chart) continue;
        existing?.unsub();
        const offCross = cell.chart.renderer.onCrosshairMove((ev) => {
          const group = syncGroupRef.current;
          if (group === 'none' || !syncOptionsRef.current.crosshair) return;
          if (ev.time === null || typeof ev.time !== 'number') {
            if (crosshairRaf !== null) {
              window.cancelAnimationFrame(crosshairRaf);
              crosshairRaf = null;
            }
            pendingCrosshair = null;
            multiWindowSyncBus.broadcastCrosshair(group, null, null, cell.symbol || '');
            return;
          }
          pendingCrosshair = {
            group,
            time: ev.time,
            price: ev.paneKind === 'price' ? (ev.price ?? null) : null,
            symbol: cell.symbol || '',
          };
          if (crosshairRaf === null) {
            crosshairRaf = window.requestAnimationFrame(flushCrosshair);
          }
        });
        const offViewport = cell.chart.on('viewport:changed', (range) => {
          if (cell.id !== ws.active?.id) return;
          const group = syncGroupRef.current;
          if (group === 'none' || !syncOptionsRef.current.viewport) return;
          if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) return;
          if (remoteViewportGuard !== null) {
            const g = remoteViewportGuard;
            const within =
              Date.now() < g.until &&
              Math.abs(range.from - g.from) <= g.eps &&
              Math.abs(range.to - g.to) <= g.eps;
            remoteViewportGuard = null;
            if (within) return;
          }
          pendingViewport = { group, range: { from: range.from, to: range.to } };
          if (viewportRaf === null) {
            viewportRaf = window.requestAnimationFrame(flushViewport);
          }
        });
        syncCellUnsubs.set(cell.id, {
          chart: cell.chart,
          unsub: () => {
            offCross?.();
            offViewport?.();
          },
        });
      }
    };

    bindSyncCells();

    const unsubSyncMessages = multiWindowSyncBus.subscribeMessages((msg) => {
      if (msg.senderId === getWindowSyncId()) return;
      if (msg.type === 'bye') {
        const sameGroup = Boolean(msg.group && msg.group === syncGroupRef.current);
        if (msg.senderId === lastCrosshairSenderId || sameGroup) {
          lastCrosshairSenderId = null;
          clearAllGhostCrosshairs();
        }
        return;
      }
      const myGroup = syncGroupRef.current;
      if (myGroup === 'none' || !('group' in msg) || msg.group !== myGroup) return;
      const opts = syncOptionsRef.current;
      if (msg.type === 'crosshair') {
        if (!opts.crosshair) return;
        lastCrosshairSenderId = msg.time === null ? null : msg.senderId;
        const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
        for (const c of cells) {
          try {
            if (msg.time === null) {
              c.chart.renderer.setExternalCrosshair?.(null, null);
            } else {
              const comparable = Boolean(msg.symbol && c.symbol && sameSymbol(c.symbol, msg.symbol));
              c.chart.renderer.setExternalCrosshair?.(msg.time, comparable ? (msg.price ?? null) : null);
            }
          } catch {
            // ignore if cell is mid-destroy
          }
        }
        return;
      }
      if (msg.type === 'symbol') {
        if (!opts.symbol || !ws.active) return;
        const curSym = ws.active.symbol || '';
        if (sameSymbol(curSym, msg.symbol)) return;
        remoteSymbolGuard = { value: msg.symbol, until: Date.now() + 2000 };
        lastBroadcastSymbol = msg.symbol;
        ws.active.setSymbol(msg.symbol);
        return;
      }
      if (msg.type === 'timeframe') {
        if (!opts.timeframe || !ws.active) return;
        const curTf = ws.active.timeframe || '';
        if (curTf === msg.timeframe) return;
        remoteTimeframeGuard = { value: msg.timeframe, until: Date.now() + 2000 };
        lastBroadcastTimeframe = msg.timeframe;
        ws.active.setTimeframe(msg.timeframe);
        return;
      }
      if (msg.type === 'viewport') {
        if (!opts.viewport || !ws.active) return;
        if (viewportRaf !== null) {
          window.cancelAnimationFrame(viewportRaf);
          viewportRaf = null;
        }
        pendingViewport = null;
        const cur = ws.active.chart.getVisibleRange();
        const tfMs = estimateTimeframeMs(ws.active.timeframe || '5');
        const eps = Number.isFinite(tfMs) && tfMs > 0 ? tfMs / 2 : 0;
        if (
          !cur ||
          Math.abs(cur.from - msg.range.from) > eps ||
          Math.abs(cur.to - msg.range.to) > eps
        ) {
          remoteViewportGuard = {
            from: msg.range.from,
            to: msg.range.to,
            eps,
            until: Date.now() + 250,
          };
          try {
            ws.active.chart.setVisibleRange(msg.range);
          } catch {
            // ignore if range invalid for symbol
          }
        }
      }
    });

    const tryMountSettingsTemplates = (node: Element | null) => {
      if (!(node instanceof HTMLElement)) return;
      if (!node.classList.contains('vela-dialog--settings')) return;
      mountSettingsTemplatesControl(
        node,
        ws,
        () => themeRef.current,
        syncThemeFromInternal,
        markProgrammaticChange
      );
      mountPaperTradingSettingsTab(node);
      mountLanguageSettingsTab(node);
      mountPriceLineSettingsControl(node, () => themeRef.current);
    };

    const onSurfaceOpen = (ev: Event) => {
      const target = ev.target;
      if (target instanceof HTMLElement && target.classList.contains('vela-dialog--settings')) {
        tryMountSettingsTemplates(target);
      }
    };

    el.addEventListener(SURFACE_OPEN_EVENT, onSurfaceOpen);
    document.addEventListener(SURFACE_OPEN_EVENT, onSurfaceOpen);

    const dialogObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of m.addedNodes) {
          if (!(added instanceof HTMLElement)) continue;
          if (added.matches('a.vela-attribution, a[href*="velacharts.dev"], a[href*="luxalgo.com"]')) {
            added.remove();
            continue;
          }
          added
            .querySelectorAll('a.vela-attribution, a[href*="velacharts.dev"], a[href*="luxalgo.com"]')
            .forEach((node) => node.remove());
          if (added.classList.contains('vela-dialog--settings')) {
            tryMountSettingsTemplates(added);
          } else {
            const nested = added.querySelector('.vela-dialog--settings');
            if (nested) tryMountSettingsTemplates(nested);
          }
        }
      }
    });
    dialogObserver.observe(el, { childList: true, subtree: true });

    const unsubs: Array<() => void> = [];
    const wsTyped = ws as unknown as {
      on: (e: string, cb: (payload?: { on?: boolean }) => void) => () => void;
    };

    const bind = (evt: string, cb: (payload?: { on?: boolean }) => void) => {
      const u = wsTyped.on(evt, cb);
      if (typeof u === 'function') unsubs.push(u);
    };

    bind('cell:active', () => {
      bindActiveCell();
      syncActiveInfo();
    });
    bind('cell:destroyed', (payload) => {
      const p = payload as unknown as { id?: string; cell?: { id?: string } } | undefined;
      const destroyedId = p?.id || p?.cell?.id;
      if (destroyedId && destroyedId === boundActiveCellId) {
        activeCellUnsub?.();
        activeCellUnsub = null;
        boundActiveCellId = null;
        boundActiveChart = null;
      }
      bindActiveCell();
      bindSyncCells();
    });
    bind('cell:priceStyle', syncActiveInfo);
    const syncBackgroundRenderSuspend = () => {
      const docHidden = typeof document !== 'undefined' && document.hidden;
      const maxId = ws.maximizedCell;
      const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
      for (const cell of cells) {
        const hiddenByMaximize = maxId !== null && cell.id !== maxId;
        try {
          cell.chart.renderer.setSuspended?.(docHidden || hiddenByMaximize);
        } catch {
          // ignore if cell is mid-destroy
        }
      }
    };
    const scheduleSuspendSync = () => {
      queueMicrotask(syncBackgroundRenderSuspend);
    };
    bind('state:changed', () => {
      syncActiveInfo();
      scheduleSuspendSync();
    });
    bind('layout:changed', () => {
      bindActiveCell();
      bindSyncCells();
      scheduleSuspendSync();
    });
    document.addEventListener('visibilitychange', syncBackgroundRenderSuspend);
    window.addEventListener(CLOUD_SYNC_APPLIED_EVENT, scheduleSuspendSync);
    bind('cell:created', () => {
      bindActiveCell();
      bindSyncCells();
      syncBackgroundRenderSuspend();
    });
    syncBackgroundRenderSuspend();
    bind('fullscreen:changed', (payload) => {
      onFullscreenChangeRef.current(Boolean(payload?.on));
    });
    bind('theme:changed', () => {
      mirrorVelaThemeAttr();
      const t = (ws as unknown as { theme?: string }).theme;
      if (t === 'dark' || t === 'light') {
        syncThemeFromInternal(t);
      }
    });

    const emitReplayState = () => {
      const s = ws.replay.state;
      onReplayStateChangeRef.current?.({
        active: s.active,
        playing: s.playing,
        cursorTime: s.cursorTime,
        remaining: s.remaining,
        intervalMs: s.intervalMs,
      });
    };

    const replayUnsubs = [
      ws.replay.on('replay:start', emitReplayState),
      ws.replay.on('replay:step', emitReplayState),
      ws.replay.on('replay:tick', emitReplayState),
      ws.replay.on('replay:play', emitReplayState),
      ws.replay.on('replay:pause', emitReplayState),
      ws.replay.on('replay:end', emitReplayState),
    ];

    const replayExtender = createReplayExtender(ws, {
      getSpeedMs: () => replaySpeedMsRef.current,
      onStateSync: emitReplayState,
      onNoticeChange: (n) => onReplayNoticeChangeRef.current?.(n),
    });
    if (replayExtenderRef) replayExtenderRef.current = replayExtender;

    const replayMultiTfSync = createReplayMultiTfSync(ws, {
      onEffectiveReplayBar: (sym, bar) => onReplayBarRevealedRef.current?.(sym, bar),
    });

    const historicalJump = createHistoricalJumpManager(ws, {
      onStatusChange: (status) => onHistoricalStatusChangeRef.current?.(status),
    });
    if (historicalJumpRef) historicalJumpRef.current = historicalJump;

    const unsubShiftTracker = attachShiftKeyTracker();
    const disposeDrawingShiftSnap = installDrawingShiftSnap(ws);
    const disposeDrawingLineLabel = installDrawingLineLabel(ws);
    const disposeDrawingTvStyle = installDrawingTvStyle(ws);
    const disposeDrawingTvSettingsDialog = installDrawingTvSettingsDialog(ws);
    const disposeDrawingTvInteraction = installDrawingTvInteraction(ws, el);
    const disposeDrawingFavBar = installDrawingFavoritesAndToolbar(ws, el);
    const disposeSymbolVault = installSymbolDrawingsVault(ws, persistKey);
    const drawingClipboard = createDrawingClipboardManager(ws, {
      onPasted: (cell) => posCtl.installLockOnExisting(cell),
    });

    const onCopyScreenshot = (ev: Event) => {
      const detail = (ev as CustomEvent<{ forceDownload?: boolean }>).detail;
      const forceDownload = Boolean(detail?.forceDownload ?? isShiftHeld());
      void copyWorkspaceScreenshot(ws, { forceDownload });
    };
    window.addEventListener('gz:copy-screenshot', onCopyScreenshot);

    const timer = window.setInterval(syncActiveInfo, 1500);
    syncActiveInfo();
    emitReplayState();

    return () => {
      window.clearInterval(timer);
      if (configSaveTimer !== null) window.clearTimeout(configSaveTimer);
      window.removeEventListener('gz:copy-screenshot', onCopyScreenshot);
      window.removeEventListener('gz:clear-active-drawings', clearActiveSymbolDrawings);
      document.removeEventListener('visibilitychange', syncBackgroundRenderSuspend);
      window.removeEventListener(CLOUD_SYNC_APPLIED_EVENT, scheduleSuspendSync);
      disposeIndicatorFolder();
      disposeCandleGeometry();
      disposePriceLineRenderer();
      disposePinePersistence();
      disposeCustomTimeframes();
      drawingClipboard.dispose();
      disposeDrawingFavBar();
      disposeSymbolVault();
      disposeDrawingTvInteraction();
      disposeDrawingTvSettingsDialog();
      disposeDrawingTvStyle();
      disposeDrawingLineLabel();
      disposeDrawingShiftSnap();
      unsubShiftTracker();
      historicalJump.dispose();
      if (historicalJumpRef) historicalJumpRef.current = null;
      replayMultiTfSync.dispose();
      replayExtender.dispose();
      if (replayExtenderRef) replayExtenderRef.current = null;
      posCtl.dispose();
      posCtlRef.current = null;
      el.removeEventListener(SURFACE_OPEN_EVENT, onSurfaceOpen);
      document.removeEventListener(SURFACE_OPEN_EVENT, onSurfaceOpen);
      dialogObserver.disconnect();
      replayUnsubs.forEach((u) => u());
      activeCellUnsub?.();
      cancelPendingSyncRafsRef.current = null;
      cancelPendingSyncRafs();
      for (const entry of syncCellUnsubs.values()) entry.unsub();
      syncCellUnsubs.clear();
      unsubSyncMessages();
      clearAllGhostCrosshairs();
      if (syncGroupRef.current !== 'none') {
        multiWindowSyncBus.broadcastCrosshair(syncGroupRef.current, null, null, '');
      }
      unsubPrice();
      disposed = true;
      unsubLocale();
      unsubProvidersMeta();
      unsubs.forEach((u) => u());
      onFullscreenChangeRef.current(false);
      setReplayHistoryAnchor(null);
      if (slotEl) {
        onTopbarPortalsChangeRef.current?.({ leftActionsEl: null, themeEl: null });
        portalSepEl?.remove();
        leftActionsPortalEl?.remove();
        themePortalEl?.remove();
        if (hostedTopbarEl && hostedTopbarEl.parentNode === slotEl) {
          hostedTopbarEl.remove();
        }
      }
      ws.destroy();
      wsRef.current = null;
    };
  }, [persistKey]);

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      cell.chart.renderer.set(
        'drawingsInteractive',
        !pickingReplayCut && !(posCtlRef.current?.isArmed() ?? false)
      );
      cell.chart.renderer.set(
        'crosshairOverride',
        pickingReplayCut
          ? {
              horizontal: false,
              color: '#2962ff',
              width: 2,
              style: 'solid',
              opacity: 0.95,
              shadeRight: { color: 'rgba(41, 98, 255, 0.12)' },
            }
          : null
      );
    }
  }, [pickingReplayCut]);

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    if (appliedThemeRef.current === theme) return;
    try {
      appliedThemeRef.current = theme;
      suppressConfigSaveUntilRef.current = Date.now() + 250;
      ws.setTheme(theme);
      const slotEl = topbarSlotRef?.current ?? null;
      const wsRoot = (ws as unknown as { root?: HTMLElement }).root;
      if (slotEl) {
        const themedRoot =
          (wsRoot?.hasAttribute?.('data-vela-theme') ? wsRoot : null) ??
          containerRef.current?.querySelector('[data-vela-theme]');
        const attrVal = themedRoot?.getAttribute('data-vela-theme');
        if (attrVal) {
          slotEl.setAttribute('data-vela-theme', attrVal);
        }
      }
      const cfg = ws.active?.chart.renderer.getConfig() as unknown as Record<string, unknown> | undefined;
      persistActiveStyle({ mode: theme, config: cfg });
    } catch {
      // ignore if workspace is mid-destroy
    }
  }, [theme]);

  useEffect(() => {
    cancelPendingSyncRafsRef.current?.();
    const ws = wsRef.current;
    if (!ws) return;
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const c of cells) {
      try {
        c.chart.renderer.setExternalCrosshair?.(null, null);
      } catch {
        // ignore if cell is mid-destroy
      }
    }
  }, [syncGroup, syncOptions?.crosshair]);

  return <div ref={containerRef} className="of-vela-host" />;
}
