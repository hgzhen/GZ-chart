import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { TV_TOOL_SHORTCUT_LABELS } from './drawingTvInteraction';
import { t, tf } from '../i18n';

export const FAV_BAR_STORAGE_KEY = 'gzchart-fav-bar-pos-v1';

export interface FavBarPersistedState {
  x: number;
  y: number;
  collapsed: boolean;
}

export interface GlobalLockPatch {
  id: string;
  patch: { locked: boolean };
}

export interface GlobalHidePatch {
  id: string;
  patch: { visible: boolean };
}

interface DrawingToolEntry {
  type: string;
  label?: unknown;
  icon?: string;
}

interface DrawingToolGroup {
  id: string;
  tools?: DrawingToolEntry[];
  sections?: Array<{ tools?: DrawingToolEntry[] }>;
}

interface DrawToolbarLike {
  root?: HTMLElement;
  collapseBtn?: HTMLButtonElement;
  def?: { groups?: DrawingToolGroup[] };
  active?: string | null;
  favorites?: Set<string>;
  tipText?: WeakMap<Element, string>;
  t?: (msg: unknown) => string;
  makeButton?: (svg: string, label: string, onClick: () => void) => HTMLButtonElement;
  onArm?: (type: string | null) => void;
  setFavorites?: (types: readonly string[]) => void;
  setActiveTool?: (type: string | null) => void;
  setDefinition?: (def: unknown) => void;
  rebuild?: () => void;
}

interface SerializedDrawingDocLike {
  id: string;
  locked?: boolean;
  visible?: boolean;
}

interface ChartDrawingsLike {
  supported?: boolean;
  all?: () => SerializedDrawingDocLike[];
  getTool?: () => string | null;
  setTool?: (type: string | null) => void;
  favorites?: () => string[];
  updateMany?: (patches: Array<{ id: string; patch: Record<string, unknown> }>) => void;
}

interface ResolvedToolMeta {
  type: string;
  label: string;
  iconSvg: string;
}

const GRIP_SVG =
  '<svg viewBox="0 0 12 16" width="10" height="14" fill="currentColor"><circle cx="4" cy="4" r="1.15"/><circle cx="8" cy="4" r="1.15"/><circle cx="4" cy="8" r="1.15"/><circle cx="8" cy="8" r="1.15"/><circle cx="4" cy="12" r="1.15"/><circle cx="8" cy="12" r="1.15"/></svg>';

const STAR_FILLED_SVG =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M8 1.5l1.95 4.02 4.43.63-3.21 3.12.76 4.41L8 11.6l-3.93 2.08.76-4.41-3.21-3.12 4.43-.63L8 1.5z"/></svg>';

const CHEVRON_LEFT_SVG =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5L5.5 8 10 12.5"/></svg>';

const LOCK_OPEN_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1"/><circle cx="8" cy="10.2" r="0.8" fill="currentColor"/></svg>';

const LOCK_CLOSED_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/><circle cx="8" cy="10.2" r="0.8" fill="currentColor"/></svg>';

const EYE_OPEN_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 8s2.4-4.2 6.2-4.2S14.2 8 14.2 8s-2.4 4.2-6.2 4.2S1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.8"/></svg>';

const EYE_HIDDEN_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 2.2l11.6 11.6"/><path d="M6.4 4.2A6.5 6.5 0 0 1 8 3.8c3.8 0 6.2 4.2 6.2 4.2a11.3 11.3 0 0 1-2.1 2.7"/><path d="M9.7 11.9A6.4 6.4 0 0 1 8 12.2C4.2 12.2 1.8 8 1.8 8a11.3 11.3 0 0 1 2.4-2.9"/></svg>';

const FALLBACK_TOOL_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 19L19 5"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/></svg>';

export function clampFavBarPosition(
  x: number,
  y: number,
  barW: number,
  barH: number,
  hostW: number,
  hostH: number
): { x: number; y: number } {
  const minX = 56;
  const minY = 44;
  const maxX = Math.max(minX, Math.round(hostW - barW - 8));
  const maxY = Math.max(minY, Math.round(hostH - barH - 36));
  const cx = Number.isFinite(x) ? x : minX + 12;
  const cy = Number.isFinite(y) ? y : minY + 8;
  return {
    x: Math.round(Math.max(minX, Math.min(cx, maxX))),
    y: Math.round(Math.max(minY, Math.min(cy, maxY))),
  };
}

export function computeGlobalLockAction(
  drawings: ReadonlyArray<{ id: string; locked?: boolean }>
): { allLocked: boolean; nextLocked: boolean; patches: GlobalLockPatch[] } {
  const allLocked = drawings.length > 0 && drawings.every((d) => Boolean(d.locked));
  const nextLocked = !allLocked;
  const patches: GlobalLockPatch[] = drawings
    .filter((d) => Boolean(d.locked) !== nextLocked)
    .map((d) => ({ id: d.id, patch: { locked: nextLocked } }));
  return { allLocked, nextLocked, patches };
}

export function computeGlobalHideAction(
  drawings: ReadonlyArray<{ id: string; visible?: boolean }>,
  prevHiddenIds?: ReadonlySet<string>
): {
  allHidden: boolean;
  nextHidden: boolean;
  rememberIndividuallyHidden: string[];
  patches: GlobalHidePatch[];
} {
  const allHidden = drawings.length > 0 && drawings.every((d) => d.visible === false);
  if (!allHidden) {
    const rememberIndividuallyHidden = drawings
      .filter((d) => d.visible === false)
      .map((d) => d.id);
    const patches: GlobalHidePatch[] = drawings
      .filter((d) => d.visible !== false)
      .map((d) => ({ id: d.id, patch: { visible: false } }));
    return {
      allHidden: false,
      nextHidden: true,
      rememberIndividuallyHidden,
      patches,
    };
  }

  let toRestore = drawings.filter((d) => !prevHiddenIds?.has(d.id));
  if (toRestore.length === 0) {
    toRestore = [...drawings];
  }
  const patches: GlobalHidePatch[] = toRestore
    .filter((d) => d.visible === false)
    .map((d) => ({ id: d.id, patch: { visible: true } }));

  return {
    allHidden: true,
    nextHidden: false,
    rememberIndividuallyHidden: [],
    patches,
  };
}

function readPersistedState(hostEl: HTMLElement): FavBarPersistedState {
  const rect = hostEl.getBoundingClientRect();
  const hostW = rect.width || 1200;
  const defaultX = Math.max(68, Math.round(hostW * 0.28));
  const defaultY = 52;
  try {
    const raw = window.localStorage.getItem(FAV_BAR_STORAGE_KEY);
    if (!raw) return { x: defaultX, y: defaultY, collapsed: false };
    const parsed = JSON.parse(raw) as Partial<FavBarPersistedState>;
    return {
      x: typeof parsed.x === 'number' && Number.isFinite(parsed.x) ? parsed.x : defaultX,
      y: typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? parsed.y : defaultY,
      collapsed: Boolean(parsed.collapsed),
    };
  } catch {
    return { x: defaultX, y: defaultY, collapsed: false };
  }
}

function writePersistedState(state: FavBarPersistedState): void {
  try {
    window.localStorage.setItem(FAV_BAR_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota/private-mode storage failures
  }
}

function resolveToolLabel(dtb: DrawToolbarLike | undefined, label: unknown, fallback: string): string {
  if (typeof label === 'string') return label;
  if (label && typeof label === 'object' && dtb?.t) {
    const translated = dtb.t(label);
    if (translated) return translated;
  }
  if (
    label &&
    typeof label === 'object' &&
    'defaultMessage' in label &&
    typeof (label as { defaultMessage?: unknown }).defaultMessage === 'string'
  ) {
    return (label as { defaultMessage: string }).defaultMessage;
  }
  return fallback;
}

function collectToolMeta(dtb: DrawToolbarLike | undefined): Map<string, ResolvedToolMeta> {
  const map = new Map<string, ResolvedToolMeta>();
  const groups = dtb?.def?.groups ?? [];
  for (const g of groups) {
    const lists: DrawingToolEntry[][] = [];
    if (Array.isArray(g.tools)) lists.push(g.tools);
    if (Array.isArray(g.sections)) {
      for (const s of g.sections) {
        if (Array.isArray(s.tools)) lists.push(s.tools);
      }
    }
    for (const list of lists) {
      for (const tool of list) {
        if (!tool?.type || map.has(tool.type)) continue;
        map.set(tool.type, {
          type: tool.type,
          label: resolveToolLabel(dtb, tool.label, tool.type),
          iconSvg: typeof tool.icon === 'string' && tool.icon ? tool.icon : FALLBACK_TOOL_SVG,
        });
      }
    }
  }
  return map;
}

function setToolbarButtonVisual(
  dtb: DrawToolbarLike | undefined,
  btn: HTMLButtonElement | null,
  svg: string,
  label: string,
  active: boolean
): void {
  if (!btn) return;
  btn.dataset.active = active ? '1' : '0';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  dtb?.tipText?.set?.(btn, label);
  const iconSpan = btn.querySelector('.vela-dtb-hit > span');
  if (iconSpan) {
    if (iconSpan.innerHTML !== svg) iconSpan.innerHTML = svg;
  } else {
    btn.innerHTML = `<span class="vela-dtb-hit"><span>${svg}</span></span>`;
  }
}

export function installDrawingFavoritesAndToolbar(
  ws: VelaWorkspace,
  hostEl: HTMLElement
): () => void {
  const wsAny = ws as unknown as {
    active?: { id?: string; chart: { drawings?: ChartDrawingsLike; on?: (e: string, cb: () => void) => () => void } };
    cells?: () => Array<{ id?: string; chart: { drawings?: ChartDrawingsLike; on?: (e: string, cb: () => void) => () => void } }>;
    drawToolbar?: DrawToolbarLike;
    toastHost?: { show?: (msg: string, kind?: string, durationMs?: number) => void };
    on?: (evt: string, cb: () => void) => () => void;
  };

  const dtb = wsAny.drawToolbar;
  let toolMeta = collectToolMeta(dtb);
  let state = readPersistedState(hostEl);
  let favoritesList: string[] = [];
  let activeTool: string | null = null;

  const initialDrawings = wsAny.active?.chart?.drawings;
  if (initialDrawings?.supported) {
    favoritesList = initialDrawings.favorites?.() ?? [];
    activeTool = initialDrawings.getTool?.() ?? dtb?.active ?? null;
  } else if (dtb?.favorites) {
    favoritesList = Array.from(dtb.favorites);
    activeTool = dtb.active ?? null;
  }

  // ── Build Floating Favorites Bar ──
  const favBar = document.createElement('div');
  favBar.className = 'gz-fav-bar';
  favBar.dataset.testid = 'gz-fav-drawings-bar';

  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'gz-fav-bar-grip';
  grip.title = t('拖动收藏绘图栏', 'Drag favorites bar');
  grip.setAttribute('aria-label', t('拖动收藏绘图栏', 'Drag favorites bar'));
  grip.innerHTML = GRIP_SVG;

  const toolsContainer = document.createElement('div');
  toolsContainer.className = 'gz-fav-bar-tools';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'gz-fav-bar-toggle';
  toggleBtn.dataset.testid = 'gz-fav-bar-toggle';

  favBar.append(grip, toolsContainer, toggleBtn);
  hostEl.appendChild(favBar);

  const applyBarPosition = () => {
    const hostRect = hostEl.getBoundingClientRect();
    const barW = favBar.offsetWidth || 160;
    const barH = favBar.offsetHeight || 36;
    const clamped = clampFavBarPosition(
      state.x,
      state.y,
      barW,
      barH,
      hostRect.width || 1200,
      hostRect.height || 720
    );
    state.x = clamped.x;
    state.y = clamped.y;
    favBar.style.left = `${clamped.x}px`;
    favBar.style.top = `${clamped.y}px`;
  };

  const getActiveChartDrawings = (): ChartDrawingsLike | undefined => {
    const activeCell = wsAny.active ?? wsAny.cells?.()[0];
    return activeCell?.chart?.drawings;
  };

  const renderFavoritesBar = () => {
    if (favoritesList.length === 0) {
      favBar.hidden = true;
      return;
    }
    favBar.hidden = false;
    favBar.classList.toggle('is-collapsed', state.collapsed);

    if (state.collapsed) {
      toggleBtn.innerHTML = `${STAR_FILLED_SVG}<span>${favoritesList.length}</span>`;
      toggleBtn.title = tf('展开收藏绘图 ({n})', 'Show favorites ({n})', { n: favoritesList.length });
      toggleBtn.setAttribute('aria-label', tf('展开收藏绘图 ({n})', 'Show favorites ({n})', { n: favoritesList.length }));
      toggleBtn.setAttribute('aria-expanded', 'false');
    } else {
      toggleBtn.innerHTML = CHEVRON_LEFT_SVG;
      toggleBtn.title = t('收起收藏绘图', 'Collapse favorites');
      toggleBtn.setAttribute('aria-label', t('收起收藏绘图', 'Collapse favorites'));
      toggleBtn.setAttribute('aria-expanded', 'true');
    }

    toolsContainer.replaceChildren();
    if (!state.collapsed) {
      for (const type of favoritesList) {
        const meta = toolMeta.get(type);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gz-fav-bar-btn';
        btn.dataset.favTool = type;
        const isActive = activeTool === type;
        btn.dataset.active = isActive ? '1' : '0';
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

        const baseLabel = meta?.label ?? type;
        const shortcut = TV_TOOL_SHORTCUT_LABELS[type];
        const tip = shortcut ? `${baseLabel} (${shortcut})` : baseLabel;
        btn.title = tip;
        btn.setAttribute('aria-label', tip);
        btn.innerHTML = meta?.iconSvg ?? FALLBACK_TOOL_SVG;

        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const nextTool = activeTool === type ? null : type;
          if (typeof dtb?.onArm === 'function') {
            dtb.onArm(nextTool);
          } else {
            getActiveChartDrawings()?.setTool?.(nextTool);
          }
        });
        toolsContainer.appendChild(btn);
      }
    }

    window.requestAnimationFrame(applyBarPosition);
  };

  const onToggleCollapse = (e: MouseEvent) => {
    e.stopPropagation();
    state.collapsed = !state.collapsed;
    writePersistedState(state);
    renderFavoritesBar();
  };
  toggleBtn.addEventListener('click', onToggleCollapse);

  // Drag handler on grip
  const onGripPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = state.x;
    const origY = state.y;
    grip.style.cursor = 'grabbing';
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }

    const onMove = (ev: PointerEvent) => {
      const hostRect = hostEl.getBoundingClientRect();
      const clamped = clampFavBarPosition(
        origX + (ev.clientX - startX),
        origY + (ev.clientY - startY),
        favBar.offsetWidth || 160,
        favBar.offsetHeight || 36,
        hostRect.width || 1200,
        hostRect.height || 720
      );
      state.x = clamped.x;
      state.y = clamped.y;
      favBar.style.left = `${clamped.x}px`;
      favBar.style.top = `${clamped.y}px`;
    };

    const onUp = () => {
      grip.style.cursor = 'grab';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      writePersistedState(state);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  grip.addEventListener('pointerdown', onGripPointerDown);

  // ── Left Toolbar Global Lock All & Hide All Controls ──
  const individuallyHiddenByCell = new Map<string, Set<string>>();
  let lockAllBtn: HTMLButtonElement | null = null;
  let hideAllBtn: HTMLButtonElement | null = null;

  const getCellKey = () => wsAny.active?.id ?? 'default';

  const syncGlobalToolbarButtons = () => {
    const drawingsApi = getActiveChartDrawings();
    const docs = drawingsApi?.supported ? drawingsApi.all?.() ?? [] : [];
    const { allLocked } = computeGlobalLockAction(docs);
    const { allHidden } = computeGlobalHideAction(docs);

    setToolbarButtonVisual(
      dtb,
      lockAllBtn,
      allLocked ? LOCK_CLOSED_SVG : LOCK_OPEN_SVG,
      allLocked ? t('解锁所有绘图', 'Unlock all drawings') : t('锁定所有绘图', 'Lock all drawings'),
      allLocked
    );
    setToolbarButtonVisual(
      dtb,
      hideAllBtn,
      allHidden ? EYE_HIDDEN_SVG : EYE_OPEN_SVG,
      allHidden ? t('显示所有绘图', 'Show all drawings') : t('隐藏所有绘图', 'Hide all drawings'),
      allHidden
    );
  };

  const handleLockAll = () => {
    const drawingsApi = getActiveChartDrawings();
    if (!drawingsApi?.supported || !drawingsApi.all || !drawingsApi.updateMany) return;
    const docs = drawingsApi.all();
    if (docs.length === 0) {
      wsAny.toastHost?.show?.(t('当前图表暂无绘图', 'No drawings on this chart'), 'info');
      return;
    }
    const action = computeGlobalLockAction(docs);
    if (action.patches.length > 0) {
      drawingsApi.updateMany(action.patches as unknown as Array<{ id: string; patch: Record<string, unknown> }>);
    }
    syncGlobalToolbarButtons();
    wsAny.toastHost?.show?.(
      action.nextLocked
        ? tf('已锁定全部 {n} 个绘图', 'Locked all {n} drawings', { n: docs.length })
        : tf('已解锁全部 {n} 个绘图', 'Unlocked all {n} drawings', { n: docs.length }),
      'info'
    );
  };

  const handleHideAll = () => {
    const drawingsApi = getActiveChartDrawings();
    if (!drawingsApi?.supported || !drawingsApi.all || !drawingsApi.updateMany) return;
    const docs = drawingsApi.all();
    if (docs.length === 0) {
      wsAny.toastHost?.show?.(t('当前图表暂无绘图', 'No drawings on this chart'), 'info');
      return;
    }
    const cellKey = getCellKey();
    const action = computeGlobalHideAction(docs, individuallyHiddenByCell.get(cellKey));
    if (action.nextHidden) {
      individuallyHiddenByCell.set(cellKey, new Set(action.rememberIndividuallyHidden));
    } else {
      individuallyHiddenByCell.delete(cellKey);
    }
    if (action.patches.length > 0) {
      drawingsApi.updateMany(action.patches as unknown as Array<{ id: string; patch: Record<string, unknown> }>);
    }
    syncGlobalToolbarButtons();
    wsAny.toastHost?.show?.(
      action.nextHidden
        ? tf('已隐藏全部 {n} 个绘图', 'Hid all {n} drawings', { n: docs.length })
        : t('已显示绘图', 'Drawings visible'),
      'info'
    );
  };

  const makeToolbarButton = (
    testId: string,
    svg: string,
    label: string,
    onClick: () => void
  ): HTMLButtonElement => {
    let btn: HTMLButtonElement;
    if (typeof dtb?.makeButton === 'function') {
      btn = dtb.makeButton(svg, label, onClick);
    } else {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vela-dtb-btn';
      btn.innerHTML = `<span class="vela-dtb-hit"><span>${svg}</span></span>`;
      btn.addEventListener('click', onClick);
    }
    btn.dataset.testid = testId;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    return btn;
  };

  const injectGlobalControls = () => {
    const root = dtb?.root;
    if (!root) return;

    const anchor =
      (root.querySelector('[data-testid="dtb-clear-drawings"]') as HTMLElement | null) ??
      (dtb?.collapseBtn && dtb.collapseBtn.parentElement === root ? dtb.collapseBtn : null);

    let existingLock = root.querySelector('[data-testid="dtb-lock-all-drawings"]') as HTMLButtonElement | null;
    if (!existingLock) {
      existingLock = makeToolbarButton(
        'dtb-lock-all-drawings',
        LOCK_OPEN_SVG,
        t('锁定所有绘图', 'Lock all drawings'),
        handleLockAll
      );
      if (anchor) root.insertBefore(existingLock, anchor);
      else root.appendChild(existingLock);
    }
    lockAllBtn = existingLock;

    let existingHide = root.querySelector('[data-testid="dtb-hide-all-drawings"]') as HTMLButtonElement | null;
    if (!existingHide) {
      existingHide = makeToolbarButton(
        'dtb-hide-all-drawings',
        EYE_OPEN_SVG,
        t('隐藏所有绘图', 'Hide all drawings'),
        handleHideAll
      );
      if (anchor) root.insertBefore(existingHide, anchor);
      else root.appendChild(existingHide);
    }
    hideAllBtn = existingHide;

    syncGlobalToolbarButtons();
  };

  // ── Hook DrawToolbar methods cleanly (restored on dispose) ──
  const origSetFavorites = dtb?.setFavorites;
  const origSetActiveTool = dtb?.setActiveTool;
  const origSetDefinition = dtb?.setDefinition;
  const origRebuild = dtb?.rebuild;

  if (dtb) {
    if (typeof origSetFavorites === 'function') {
      dtb.setFavorites = (types: readonly string[]) => {
        origSetFavorites.call(dtb, types);
        favoritesList = [...types];
        renderFavoritesBar();
      };
    }
    if (typeof origSetActiveTool === 'function') {
      dtb.setActiveTool = (type: string | null) => {
        origSetActiveTool.call(dtb, type);
        activeTool = type;
        renderFavoritesBar();
      };
    }
    if (typeof origSetDefinition === 'function') {
      dtb.setDefinition = (def: unknown) => {
        origSetDefinition.call(dtb, def);
        toolMeta = collectToolMeta(dtb);
        renderFavoritesBar();
      };
    }
    if (typeof origRebuild === 'function') {
      dtb.rebuild = () => {
        origRebuild.call(dtb);
        injectGlobalControls();
      };
    }
  }

  // Subscribe to cell drawing changes so Lock-All / Hide-All indicators stay accurate
  const cellUnsubs: Array<() => void> = [];
  const hookedCells = new WeakSet<object>();

  const hookCells = () => {
    const cells = typeof wsAny.cells === 'function' ? wsAny.cells() : wsAny.active ? [wsAny.active] : [];
    for (const cell of cells) {
      if (hookedCells.has(cell.chart)) continue;
      hookedCells.add(cell.chart);
      const onChange = () => syncGlobalToolbarButtons();
      for (const evt of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:replaced']) {
        const u = cell.chart.on?.(evt, onChange);
        if (u) cellUnsubs.push(u);
      }
      const uFav = cell.chart.on?.('drawing:favorites', () => {
        const nextFavs = cell.chart.drawings?.favorites?.();
        if (nextFavs) {
          favoritesList = nextFavs;
          renderFavoritesBar();
        }
      });
      if (uFav) cellUnsubs.push(uFav);
      const uTool = cell.chart.on?.('drawing:tool', () => {
        activeTool = cell.chart.drawings?.getTool?.() ?? dtb?.active ?? null;
        renderFavoritesBar();
      });
      if (uTool) cellUnsubs.push(uTool);
    }
  };

  const onWorkspaceCellChange = () => {
    hookCells();
    const drawings = getActiveChartDrawings();
    if (drawings?.supported) {
      favoritesList = drawings.favorites?.() ?? favoritesList;
      activeTool = drawings.getTool?.() ?? dtb?.active ?? null;
    }
    renderFavoritesBar();
    syncGlobalToolbarButtons();
  };

  const unsubActive = wsAny.on?.('cell:active', onWorkspaceCellChange);
  const unsubLayout = wsAny.on?.('layout:changed', onWorkspaceCellChange);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (!favBar.hidden) applyBarPosition();
    });
    resizeObserver.observe(hostEl);
  }

  injectGlobalControls();
  hookCells();
  renderFavoritesBar();

  return () => {
    toggleBtn.removeEventListener('click', onToggleCollapse);
    grip.removeEventListener('pointerdown', onGripPointerDown);
    resizeObserver?.disconnect();
    unsubActive?.();
    unsubLayout?.();
    cellUnsubs.forEach((u) => u());
    if (dtb) {
      if (origSetFavorites) dtb.setFavorites = origSetFavorites;
      if (origSetActiveTool) dtb.setActiveTool = origSetActiveTool;
      if (origSetDefinition) dtb.setDefinition = origSetDefinition;
      if (origRebuild) dtb.rebuild = origRebuild;
    }
    lockAllBtn?.remove();
    hideAllBtn?.remove();
    favBar.remove();
  };
}
