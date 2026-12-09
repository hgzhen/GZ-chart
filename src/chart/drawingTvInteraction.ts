import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export interface TvShortcutEventLike {
  code?: string;
  key: string;
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export const TV_TOOL_SHORTCUT_LABELS: Record<string, string> = {
  trendline: 'Alt+T',
  hline: 'Alt+H',
  hray: 'Alt+J',
  vline: 'Alt+V',
  crossline: 'Alt+C',
  fibretracement: 'Alt+F',
  box: 'Alt+R',
  parallelchannel: 'Alt+Shift+P',
};

interface UserDrawingsControlLike {
  activeTool?: string | null;
  interaction?: {
    isPlacing?: () => boolean;
    cancel?: () => boolean;
  };
}

/**
 * Resolves classic TradingView drawing shortcuts while avoiding GZchart's
 * reserved combinations (Alt+A alerts, Alt+G go-to-time, Alt+Q desktop toggle, Shift+F fullscreen, Ctrl+K AI).
 */
export function resolveTvDrawingShortcut(e: TvShortcutEventLike): string | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  const code = e.code || '';
  const upperKey = (e.key || '').toUpperCase();

  if (e.shiftKey) {
    if (code === 'KeyP' || upperKey === 'P') return 'parallelchannel';
    return null;
  }

  switch (code) {
    case 'KeyT':
      return 'trendline';
    case 'KeyH':
      return 'hline';
    case 'KeyJ':
      return 'hray';
    case 'KeyV':
      return 'vline';
    case 'KeyC':
      return 'crossline';
    case 'KeyF':
      return 'fibretracement';
    case 'KeyR':
      return 'box';
    default:
      break;
  }

  switch (upperKey) {
    case 'T':
      return 'trendline';
    case 'H':
      return 'hline';
    case 'J':
      return 'hray';
    case 'V':
      return 'vline';
    case 'C':
      return 'crossline';
    case 'F':
      return 'fibretracement';
    case 'R':
      return 'box';
    default:
      return null;
  }
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.closest?.('input, textarea, select, [contenteditable="true"]'));
}

function isVisibleElement(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return true;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return el.getClientRects().length > 0;
}

function isModalDialogOpen(): boolean {
  const dialogs = document.querySelectorAll('.of-modal-backdrop, .vela-dialog');
  for (const el of dialogs) {
    if (isVisibleElement(el)) return true;
  }
  return false;
}

function findCellUserDrawings(
  cell: ReturnType<VelaWorkspace['cells']>[number]
): UserDrawingsControlLike | null {
  const chartAny = cell.chart as unknown as {
    drawings?: {
      ctrl?: {
        port?: UserDrawingsControlLike;
        userDrawings?: UserDrawingsControlLike;
      };
    };
    renderer?: {
      renderer?: {
        userDrawings?: UserDrawingsControlLike;
        userDrawingsPort?: UserDrawingsControlLike;
      };
      userDrawings?: UserDrawingsControlLike;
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

const shortcutRegisteredCharts = new WeakSet<object>();

export function installDrawingTvInteraction(
  ws: VelaWorkspace,
  hostEl: HTMLElement
): () => void {
  const applyShortcutHints = () => {
    const wsAnyToolbar = (
      ws as unknown as {
        drawToolbar?: { setShortcuts?: (map: Record<string, string>) => void };
      }
    ).drawToolbar;
    wsAnyToolbar?.setShortcuts?.(TV_TOOL_SHORTCUT_LABELS);

    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      if (shortcutRegisteredCharts.has(cell.chart)) continue;
      const drawings = cell.chart.drawings as unknown as {
        supported?: boolean;
        setToolShortcuts?: (map: Record<string, string>) => void;
      };
      if (!drawings?.supported || typeof drawings.setToolShortcuts !== 'function') continue;
      shortcutRegisteredCharts.add(cell.chart);
      drawings.setToolShortcuts(TV_TOOL_SHORTCUT_LABELS);
    }
  };

  applyShortcutHints();
  const rafId = window.requestAnimationFrame(applyShortcutHints);

  let cancelledPlacementAtDown = false;
  let cancelResetTimer: number | null = null;

  const markCancelledPlacement = () => {
    cancelledPlacementAtDown = true;
    if (cancelResetTimer !== null) window.clearTimeout(cancelResetTimer);
    cancelResetTimer = window.setTimeout(() => {
      cancelledPlacementAtDown = false;
      cancelResetTimer = null;
    }, 300);
  };

  const resolveTargetCell = (evTarget: EventTarget | null) => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    const node = evTarget instanceof Node ? evTarget : null;
    if (node) {
      for (const cell of cells) {
        const host = (cell.chart as unknown as { host?: HTMLElement }).host;
        if (host && host.contains(node)) return cell;
      }
    }
    return ws.active ?? cells[0] ?? null;
  };

  const onPointerDownCapture = (e: PointerEvent) => {
    if (e.button !== 2) return;
    const targetCell = resolveTargetCell(e.target);
    if (!targetCell) return;
    const ud = findCellUserDrawings(targetCell);
    if (ud?.interaction?.isPlacing?.()) {
      markCancelledPlacement();
    }
  };

  const onContextMenuCapture = (e: MouseEvent) => {
    if (cancelledPlacementAtDown) {
      cancelledPlacementAtDown = false;
      if (cancelResetTimer !== null) {
        window.clearTimeout(cancelResetTimer);
        cancelResetTimer = null;
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const targetCell = resolveTargetCell(e.target);
    if (!targetCell) return;

    const ud = findCellUserDrawings(targetCell);
    const placing = Boolean(ud?.interaction?.isPlacing?.());
    const activeTool =
      (targetCell.chart.drawings as unknown as { activeTool?: () => string | null })
        ?.activeTool?.() ?? ud?.activeTool ?? null;

    if (placing) {
      ud?.interaction?.cancel?.();
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (activeTool) {
      targetCell.chart.drawings.setTool(null);
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || isEditableEventTarget(e.target) || isModalDialogOpen()) return;
    const tool = resolveTvDrawingShortcut(e);
    if (!tool) return;

    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    const activeCell = ws.active ?? cells[0];
    if (!activeCell) return;

    const drawings = activeCell.chart.drawings as unknown as {
      supported?: boolean;
      getTool?: () => string | null;
      activeTool?: () => string | null;
      setTool?: (t: string | null) => void;
    };
    if (!drawings?.supported || typeof drawings.setTool !== 'function') return;

    const current = drawings.getTool?.() ?? drawings.activeTool?.() ?? null;
    drawings.setTool(current === tool ? null : tool);
    e.preventDefault();
    e.stopImmediatePropagation();
    e.stopPropagation();
  };

  hostEl.addEventListener('pointerdown', onPointerDownCapture, true);
  hostEl.addEventListener('contextmenu', onContextMenuCapture, true);
  window.addEventListener('keydown', onKeyDown, true);

  const wsAny = ws as unknown as {
    on?: (evt: string, cb: () => void) => () => void;
  };
  const unsubActive = wsAny.on?.('cell:active', applyShortcutHints);
  const unsubLayout = wsAny.on?.('layout:changed', applyShortcutHints);

  return () => {
    window.cancelAnimationFrame(rafId);
    if (cancelResetTimer !== null) window.clearTimeout(cancelResetTimer);
    hostEl.removeEventListener('pointerdown', onPointerDownCapture, true);
    hostEl.removeEventListener('contextmenu', onContextMenuCapture, true);
    window.removeEventListener('keydown', onKeyDown, true);
    unsubActive?.();
    unsubLayout?.();
  };
}
