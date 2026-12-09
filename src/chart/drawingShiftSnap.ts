import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export interface SnapAnchor {
  time: number;
  price: number;
}

export type SnapMode = 'angle' | 'square';

export interface SnapConfig {
  mode: SnapMode;
  pivot: SnapAnchor;
}

export interface ProjectorLike {
  xOf: (time: number) => number;
  yOf: (price: number, paneId: string) => number | null | undefined;
  pxToPoint: (x: number, y: number, paneId: string) => SnapAnchor;
}

interface DrawingLike {
  id: string;
  type: string;
  paneId: string;
  anchors: SnapAnchor[];
  locked?: boolean;
  hitHandle: (px: number, py: number, proj: ProjectorLike, tol: number) => number;
  dragHandle: (index: number, pt: SnapAnchor) => void;
  constrainHandleDrag: (index: number) => void;
}

type InteractionState =
  | { kind: 'idle' }
  | { kind: 'placing'; draft: { type: string; paneId: string; anchors: SnapAnchor[] } }
  | {
      kind: 'pressed';
      id: string;
      handle: number;
      px: number;
      py: number;
      moved: boolean;
    }
  | { kind: string };

interface InteractionLike {
  state: InteractionState;
  snapAt: unknown;
  deps: {
    activeTool: () => string | null;
    projector: () => ProjectorLike;
    selectedIds: () => Set<string>;
    changed: () => void;
  };
  byId: (id: string) => DrawingLike | null | undefined;
  hitAt: (x: number, y: number) => DrawingLike | null | undefined;
  placingPivot: (draft: { type: string; anchors: SnapAnchor[] }) => SnapAnchor | null;
  resolveAngleSnapped: (pivot: SnapAnchor, paneId: string, x: number, y: number) => SnapAnchor;
  down: (x: number, y: number, mode?: string, shift?: boolean, mod?: boolean) => void;
  move: (x: number, y: number, mode?: string, shift?: boolean) => void;
}

const ANGLE_SNAP_STEP = Math.PI / 4;
const HIT_TOLERANCE = 6;
const DRAG_SLOP = 3;

const TWO_POINT_LINE_TYPES = new Set([
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
]);

const BASELINE_THREE_POINT_TYPES = new Set([
  'parallelchannel',
  'flattopbottom',
  'fibchannel',
  'rotatedrect',
]);

const POLYLINE_TYPES = new Set(['polyline', 'path']);
const SQUARE_TYPES = new Set(['box', 'ellipse']);

const patchedInteractionProtos = new WeakSet<object>();

export function getPlacingSnapConfig(
  type: string,
  anchors: readonly SnapAnchor[]
): SnapConfig | null {
  if (TWO_POINT_LINE_TYPES.has(type)) {
    return anchors.length === 1 ? { mode: 'angle', pivot: anchors[0] } : null;
  }
  if (BASELINE_THREE_POINT_TYPES.has(type)) {
    // Only snap point 2 (baseline against point 1); point 3 stays free for channel/rect width.
    return anchors.length === 1 ? { mode: 'angle', pivot: anchors[0] } : null;
  }
  if (type === 'disjointchannel') {
    if (anchors.length === 1) return { mode: 'angle', pivot: anchors[0] };
    if (anchors.length === 3) return { mode: 'angle', pivot: anchors[2] };
    return null;
  }
  if (POLYLINE_TYPES.has(type)) {
    return anchors.length >= 1
      ? { mode: 'angle', pivot: anchors[anchors.length - 1] }
      : null;
  }
  if (SQUARE_TYPES.has(type)) {
    return anchors.length === 1 ? { mode: 'square', pivot: anchors[0] } : null;
  }
  return null;
}

export function getHandleSnapConfig(
  type: string,
  anchors: readonly SnapAnchor[],
  handle: number
): SnapConfig | null {
  if (handle < 0) return null;

  if (TWO_POINT_LINE_TYPES.has(type)) {
    return anchors.length === 2 && (handle === 0 || handle === 1)
      ? { mode: 'angle', pivot: anchors[1 - handle] }
      : null;
  }

  if (BASELINE_THREE_POINT_TYPES.has(type)) {
    return anchors.length >= 2 && (handle === 0 || handle === 1)
      ? { mode: 'angle', pivot: anchors[1 - handle] }
      : null;
  }

  if (type === 'disjointchannel') {
    if (handle === 0 && anchors[1]) return { mode: 'angle', pivot: anchors[1] };
    if (handle === 1 && anchors[0]) return { mode: 'angle', pivot: anchors[0] };
    if (handle === 2 && anchors[3]) return { mode: 'angle', pivot: anchors[3] };
    if (handle === 3 && anchors[2]) return { mode: 'angle', pivot: anchors[2] };
    return null;
  }

  if (POLYLINE_TYPES.has(type)) {
    if (anchors.length < 2 || handle >= anchors.length) return null;
    const pivot = handle > 0 ? anchors[handle - 1] : anchors[1];
    return { mode: 'angle', pivot };
  }

  if (type === 'box' && anchors.length === 2) {
    const a = anchors[0];
    const b = anchors[1];
    if (handle === 0) return { mode: 'square', pivot: { time: b.time, price: b.price } };
    if (handle === 1) return { mode: 'square', pivot: { time: a.time, price: a.price } };
    if (handle === 2) return { mode: 'square', pivot: { time: a.time, price: b.price } };
    if (handle === 3) return { mode: 'square', pivot: { time: b.time, price: a.price } };
    return null;
  }

  if (type === 'ellipse' && anchors.length === 2) {
    return handle === 0 || handle === 1
      ? { mode: 'square', pivot: anchors[1 - handle] }
      : null;
  }

  return null;
}

export function resolveSnappedPoint(
  mode: SnapMode,
  pivot: SnapAnchor,
  paneId: string,
  x: number,
  y: number,
  proj: ProjectorLike
): SnapAnchor {
  const px = proj.xOf(pivot.time);
  const py = proj.yOf(pivot.price, paneId);
  if (py == null || !Number.isFinite(px) || !Number.isFinite(py)) {
    return proj.pxToPoint(x, y, paneId);
  }

  if (mode === 'square') {
    const dx = x - px;
    const dy = y - py;
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    if (side < 1) {
      return proj.pxToPoint(x, y, paneId);
    }
    const sx = dx >= 0 ? 1 : -1;
    const sy = dy >= 0 ? 1 : -1;
    return proj.pxToPoint(px + sx * side, py + sy * side, paneId);
  }

  const r = Math.hypot(x - px, y - py);
  if (r < 1) {
    return proj.pxToPoint(x, y, paneId);
  }

  const step = Math.round(Math.atan2(y - py, x - px) / ANGLE_SNAP_STEP);
  const angle = step * ANGLE_SNAP_STEP;
  const pt = proj.pxToPoint(px + r * Math.cos(angle), py + r * Math.sin(angle), paneId);

  // Enforce exact horizontal/vertical data equality so Y/X axis zooms never introduce drift.
  const mod4 = ((step % 4) + 4) % 4;
  if (mod4 === 0) {
    return { time: pt.time, price: pivot.price };
  }
  if (mod4 === 2) {
    return { time: pivot.time, price: pt.price };
  }
  return pt;
}

function activeDrawingType(interaction: InteractionLike): string | null {
  const st = interaction.state;
  if (st.kind === 'placing' && 'draft' in st && st.draft) {
    return st.draft.type;
  }
  if (st.kind === 'pressed' && 'id' in st) {
    return interaction.byId(st.id)?.type ?? null;
  }
  return null;
}

function patchInteractionPrototype(interaction: InteractionLike): void {
  const proto = Object.getPrototypeOf(interaction) as Partial<InteractionLike> | null;
  if (!proto || patchedInteractionProtos.has(proto)) return;
  if (
    typeof proto.placingPivot !== 'function' ||
    typeof proto.resolveAngleSnapped !== 'function' ||
    typeof proto.down !== 'function' ||
    typeof proto.move !== 'function'
  ) {
    return;
  }
  patchedInteractionProtos.add(proto);

  const origPlacingPivot = proto.placingPivot;
  const origDown = proto.down;
  const origMove = proto.move;

  proto.placingPivot = function patchedPlacingPivot(
    this: InteractionLike,
    draft: { type: string; anchors: SnapAnchor[] }
  ) {
    if (draft && typeof draft.type === 'string' && Array.isArray(draft.anchors)) {
      return getPlacingSnapConfig(draft.type, draft.anchors)?.pivot ?? null;
    }
    return origPlacingPivot.call(this, draft);
  };

  proto.resolveAngleSnapped = function patchedResolveAngleSnapped(
    this: InteractionLike,
    pivot: SnapAnchor,
    paneId: string,
    x: number,
    y: number
  ) {
    this.snapAt = null;
    const type = activeDrawingType(this);
    const mode: SnapMode = type && SQUARE_TYPES.has(type) ? 'square' : 'angle';
    return resolveSnappedPoint(mode, pivot, paneId, x, y, this.deps.projector());
  };

  proto.down = function patchedDown(
    this: InteractionLike,
    x: number,
    y: number,
    mode = 'off',
    shift = false,
    mod = false
  ) {
    // Allow holding Shift BEFORE grabbing a handle of an already-selected drawing.
    if (this.state.kind === 'idle' && !this.deps.activeTool() && shift) {
      const hit = this.hitAt(x, y);
      if (
        hit &&
        !hit.locked &&
        this.deps.selectedIds().has(hit.id) &&
        hit.hitHandle(x, y, this.deps.projector(), HIT_TOLERANCE) >= 0
      ) {
        origDown.call(this, x, y, mode, false, mod);
        return;
      }
    }
    origDown.call(this, x, y, mode, shift, mod);
  };

  proto.move = function patchedMove(
    this: InteractionLike,
    x: number,
    y: number,
    mode = 'off',
    shift = false
  ) {
    if (this.state.kind === 'pressed' && shift && 'handle' in this.state && this.state.handle >= 0) {
      const st = this.state;
      const d = this.byId(st.id);
      if (d && !d.locked) {
        if (!st.moved && Math.abs(x - st.px) <= DRAG_SLOP && Math.abs(y - st.py) <= DRAG_SLOP) {
          return;
        }
        const cfg = getHandleSnapConfig(d.type, d.anchors, st.handle);
        if (cfg) {
          st.moved = true;
          this.snapAt = null;
          const pt = resolveSnappedPoint(
            cfg.mode,
            cfg.pivot,
            d.paneId,
            x,
            y,
            this.deps.projector()
          );
          d.dragHandle(st.handle, pt);
          d.constrainHandleDrag(st.handle);
          this.deps.changed();
          return;
        }
      }
    }
    origMove.call(this, x, y, mode, shift);
  };
}

function findCellInteraction(
  cell: ReturnType<VelaWorkspace['cells']>[number]
): InteractionLike | null {
  const chartAny = cell.chart as unknown as {
    drawings?: {
      ctrl?: {
        port?: { interaction?: InteractionLike };
        userDrawings?: { interaction?: InteractionLike };
      };
    };
    renderer?: {
      renderer?: {
        userDrawings?: { interaction?: InteractionLike };
        userDrawingsPort?: { interaction?: InteractionLike };
      };
      userDrawings?: { interaction?: InteractionLike };
    };
  };
  return (
    chartAny.drawings?.ctrl?.port?.interaction ??
    chartAny.renderer?.renderer?.userDrawings?.interaction ??
    chartAny.renderer?.renderer?.userDrawingsPort?.interaction ??
    chartAny.drawings?.ctrl?.userDrawings?.interaction ??
    chartAny.renderer?.userDrawings?.interaction ??
    null
  );
}

export function installDrawingShiftSnap(ws: VelaWorkspace): () => void {
  const patchAllCells = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      const interaction = findCellInteraction(cell);
      if (interaction) {
        patchInteractionPrototype(interaction);
      }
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
