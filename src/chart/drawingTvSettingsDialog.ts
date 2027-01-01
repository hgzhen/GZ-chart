import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { t } from '../i18n';

export type TvSettingsTabId = 'style' | 'text' | 'coords' | 'visibility';

export interface TvSettingsTabMeta {
  id: TvSettingsTabId;
  label: string;
}

export const TV_SETTINGS_TAB_ORDER: readonly TvSettingsTabMeta[] = [
  { id: 'style', label: '样式' },
  { id: 'text', label: '文本' },
  { id: 'coords', label: '坐标' },
  { id: 'visibility', label: '可见性' },
];

function localizedTabLabel(tab: TvSettingsTabMeta): string {
  if (tab.id === 'style') return t('样式', 'Style');
  if (tab.id === 'text') return t('文本', 'Text');
  if (tab.id === 'coords') return t('坐标', 'Coords');
  if (tab.id === 'visibility') return t('可见性', 'Visibility');
  return tab.label;
}

export function classifySettingsSection(meta: {
  foldKey?: string | null;
  explicitTab?: string | null;
}): TvSettingsTabId {
  if (meta.explicitTab === 'text' || meta.foldKey === 'text') return 'text';
  if (meta.foldKey === 'points') return 'coords';
  if (meta.foldKey === 'show') return 'visibility';
  return 'style';
}

export function resolveAvailableTabs(
  buckets: Record<TvSettingsTabId, unknown[]>
): TvSettingsTabMeta[] {
  return TV_SETTINGS_TAB_ORDER.filter((tab) => (buckets[tab.id]?.length ?? 0) > 0).map((tab) => ({
    ...tab,
    label: localizedTabLabel(tab),
  }));
}

export function resolveDefaultSettingsTab(
  available: readonly TvSettingsTabMeta[],
  textIsContent: boolean,
  remembered?: TvSettingsTabId | null
): TvSettingsTabId {
  if (remembered && available.some((t) => t.id === remembered)) {
    return remembered;
  }
  if (textIsContent && available.some((t) => t.id === 'text')) {
    return 'text';
  }
  if (available.some((t) => t.id === 'style')) {
    return 'style';
  }
  return available[0]?.id ?? 'style';
}

interface PanelBindingLike {
  live: () => {
    type: string;
    schema?: () => { textIsContent?: boolean };
  };
}

interface SettingsPanelLike {
  ui?: {
    panel: HTMLElement;
    body?: HTMLElement;
    titleEl?: HTMLElement;
  } | null;
  fold: (
    b: PanelBindingLike,
    key: string,
    title: string,
    summary: () => string,
    body: () => HTMLElement[]
  ) => HTMLElement;
  textContentBlock: (b: PanelBindingLike, has: (path: string) => boolean) => HTMLElement;
  sections: (b: PanelBindingLike) => HTMLElement[];
  build: (drawing: unknown, actions: unknown, anchor: unknown, toolbar?: unknown) => void;
}

interface UserDrawingsLike {
  popup?: { panel?: SettingsPanelLike };
}

const patchedTvDialogProtos = new WeakSet<object>();

function ensureFoldExpanded(el: HTMLElement): void {
  if (!el.classList.contains('vela-dsp-fold')) return;
  el.classList.add('gz-tv-dsp-flat-fold');
  if (!el.hasAttribute('data-open')) {
    const headBtn = el.querySelector('.vela-dsp-fold-h') as HTMLButtonElement | null;
    headBtn?.click();
  }
}

function patchSettingsPanelForTvTabs(panel: SettingsPanelLike): boolean {
  const proto = Object.getPrototypeOf(panel) as SettingsPanelLike | null;
  if (!proto || patchedTvDialogProtos.has(proto)) return false;
  patchedTvDialogProtos.add(proto);

  const activeTabByType = new Map<string, TvSettingsTabId>();
  const origFold = proto.fold;
  const origTextContentBlock = proto.textContentBlock;
  const origSections = proto.sections;
  const origBuild = proto.build;

  proto.fold = function patchedFold(
    this: SettingsPanelLike,
    b: PanelBindingLike,
    key: string,
    title: string,
    summary: () => string,
    body: () => HTMLElement[]
  ) {
    const wrap = origFold.call(this, b, key, title, summary, body);
    wrap.dataset.gzFoldKey = String(key);
    return wrap;
  };

  proto.textContentBlock = function patchedTextContentBlock(
    this: SettingsPanelLike,
    b: PanelBindingLike,
    has: (path: string) => boolean
  ) {
    const block = origTextContentBlock.call(this, b, has);
    block.dataset.gzTab = 'text';
    return block;
  };

  proto.sections = function patchedSections(this: SettingsPanelLike, b: PanelBindingLike) {
    const raw = origSections.call(this, b);
    const buckets: Record<TvSettingsTabId, HTMLElement[]> = {
      style: [],
      text: [],
      coords: [],
      visibility: [],
    };

    for (const el of raw) {
      const tab = classifySettingsSection({
        foldKey: el.dataset.gzFoldKey,
        explicitTab: el.dataset.gzTab,
      });
      buckets[tab].push(el);
    }

    const available = resolveAvailableTabs(buckets);
    if (available.length <= 1) return raw;

    const liveDrawing = b.live();
    const type = liveDrawing.type;
    const textIsContent = Boolean(liveDrawing.schema?.()?.textIsContent);
    const activeTab = resolveDefaultSettingsTab(
      available,
      textIsContent,
      activeTabByType.get(type)
    );
    activeTabByType.set(type, activeTab);

    const tabBar = document.createElement('div');
    tabBar.className = 'gz-tv-dsp-tabs';
    tabBar.setAttribute('role', 'tablist');
    tabBar.dataset.testid = 'tv-dsp-tabs';

    const panes = new Map<TvSettingsTabId, HTMLDivElement>();
    const tabButtons = new Map<TvSettingsTabId, HTMLButtonElement>();

    const activate = (tabId: TvSettingsTabId) => {
      activeTabByType.set(type, tabId);
      for (const [id, btn] of tabButtons) {
        const selected = id === tabId;
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.dataset.active = selected ? '1' : '0';
      }
      for (const [id, pane] of panes) {
        pane.hidden = id !== tabId;
      }
      const scrollHost = tabBar.parentElement;
      if (scrollHost) scrollHost.scrollTop = 0;
    };

    for (const tab of available) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gz-tv-dsp-tab';
      btn.setAttribute('role', 'tab');
      btn.dataset.tabId = tab.id;
      btn.dataset.testid = `tv-dsp-tab-${tab.id}`;
      btn.textContent = tab.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        activate(tab.id);
      });
      tabBar.appendChild(btn);
      tabButtons.set(tab.id, btn);

      const pane = document.createElement('div');
      pane.className = 'gz-tv-dsp-pane';
      pane.setAttribute('role', 'tabpanel');
      pane.dataset.tabPane = tab.id;

      for (const item of buckets[tab.id]) {
        if (tab.id !== 'style') {
          ensureFoldExpanded(item);
        }
        pane.appendChild(item);
      }
      panes.set(tab.id, pane);
    }

    activate(activeTab);
    return [tabBar, ...available.map((t) => panes.get(t.id)!)];
  };

  proto.build = function patchedBuild(
    this: SettingsPanelLike,
    drawing: unknown,
    actions: unknown,
    anchor: unknown,
    toolbar?: unknown
  ) {
    origBuild.call(this, drawing, actions, anchor, toolbar);
    const panelEl = this.ui?.panel;
    if (!panelEl) return;
    panelEl.classList.add('gz-tv-dsp');

    const footerEl = panelEl.querySelector('.vela-dialog-footer') as HTMLElement | null;
    const styleBtn = panelEl.querySelector('.vela-dsp-style') as HTMLElement | null;
    if (footerEl) {
      if (styleBtn) {
        styleBtn.classList.add('gz-tv-dsp-template-btn');
        footerEl.insertBefore(styleBtn, footerEl.firstChild);
        const nextBtn = styleBtn.nextElementSibling as HTMLElement | null;
        if (nextBtn && !nextBtn.dataset.drawingAction && !nextBtn.style.marginInlineStart) {
          nextBtn.style.marginInlineStart = 'auto';
        }
      }
      const footerBtns = Array.from(footerEl.querySelectorAll('button'));
      const okBtn = footerBtns[footerBtns.length - 1];
      if (okBtn && okBtn !== styleBtn) {
        okBtn.dataset.gzPrimary = '1';
      }
    }
  };

  return true;
}

function findCellUserDrawings(
  cell: ReturnType<VelaWorkspace['cells']>[number]
): UserDrawingsLike | null {
  const chartAny = cell.chart as unknown as {
    drawings?: {
      ctrl?: {
        port?: UserDrawingsLike;
        userDrawings?: UserDrawingsLike;
      };
    };
    renderer?: {
      renderer?: {
        userDrawings?: UserDrawingsLike;
        userDrawingsPort?: UserDrawingsLike;
      };
      userDrawings?: UserDrawingsLike;
    };
  };
  return (
    chartAny.drawings?.ctrl?.port ??
    chartAny.renderer?.renderer?.userDrawings ??
    chartAny.renderer?.renderer?.userDrawingsPort ??
    chartAny.drawings?.ctrl?.userDrawings ??
    chartAny.renderer?.userDrawings ??
    null
  );
}

/**
 * Transforms Vela's accordion DrawingSettingsPanel into a TradingView-style
 * top-tabbed dialog (样式 / 文本 / 坐标 / 可见性) with a footer template menu.
 */
export function installDrawingTvSettingsDialog(ws: VelaWorkspace): () => void {
  const patchAllCells = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      const panel = findCellUserDrawings(cell)?.popup?.panel;
      if (panel) patchSettingsPanelForTvTabs(panel);
    }
  };

  patchAllCells();
  const rafId = window.requestAnimationFrame(patchAllCells);

  const wsAny = ws as unknown as {
    on?: (evt: string, cb: () => void) => () => void;
  };
  const unsubActive = wsAny.on?.('cell:active', patchAllCells);
  const unsubLayout = wsAny.on?.('layout:changed', patchAllCells);

  return () => {
    window.cancelAnimationFrame(rafId);
    unsubActive?.();
    unsubLayout?.();
  };
}
