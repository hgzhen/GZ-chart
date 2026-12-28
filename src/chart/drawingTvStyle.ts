import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { createDrawing, distToSegment } from '@luxalgo/vela/plugin';

export const TV_PRIMARY_BLUE = '#2962FF';
export const TV_PRIMARY_FILL = 'rgba(41, 98, 255, 0.2)';
const VELA_LEGACY_DEFAULT_COLOR = '#38c0fd';

const AXIS_CHIP_H = 16;
const MAX_AXIS_TAGS_PER_AXIS = 6;

const TV_LINE_TYPES = new Set([
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
  'hline',
  'hray',
  'vline',
  'crossline',
  'polyline',
  'path',
  'arc',
  'curve',
  'pitchfork',
  'schiffpitchfork',
  'modifiedschiffpitchfork',
  'insidepitchfork',
  'freehand',
  'callout',
  'pricelabel',
  'pricenote',
  'note',
  'comment',
  'signpost',
  'datepricerange',
]);

const TV_FILLED_TYPES = new Set([
  'parallelchannel',
  'flattopbottom',
  'disjointchannel',
  'box',
  'rotatedrect',
  'ellipse',
  'circle',
  'triangle',
]);

const SKIP_AXIS_TAG_TYPES = new Set([
  'freehand',
  'highlighter',
  'text',
  'flagmark',
  'iconstamp',
]);

export interface TvToolDefaultSpec {
  style: {
    lineColor: string;
    lineWidth: number;
    lineStyle: 'solid' | 'dashed' | 'dotted';
    fillColor?: string;
    showMidline?: boolean;
  };
}

export interface TvAnchorLike {
  time: number;
  price: number;
}

interface PainterThemeLike {
  fontFamily: string;
  textColor: string;
  background: string;
}

interface PainterProjectorLike {
  width: number;
  height: number;
  xOf: (time: number) => number;
  yOf: (price: number, paneId: string) => number | null | undefined;
  paneRect?: (paneId: string) => { top: number; height: number } | null | undefined;
  priceDecimals?: (paneId: string) => number | undefined;
}

interface DrawingStyleLike {
  lineColor?: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted' | string;
  fillColor?: string;
  showMidline?: boolean;
}

interface DrawingLike {
  id: string;
  type: string;
  paneId: string;
  visible?: boolean;
  anchors: TvAnchorLike[];
  style?: DrawingStyleLike;
  geometry?: (proj: PainterProjectorLike) => {
    segments?: Array<[number, number, number, number]>;
    fill?: Array<[number, number]>;
  } | null;
}

interface PaintTargetsLike {
  selected?: Set<string>;
  hovered?: string | null;
  dragged?: string | null;
}

interface PainterLike {
  _gzLastTheme?: PainterThemeLike;
  i18n?: {
    format?: {
      price?: (p: number, opts?: Record<string, unknown>) => string;
    };
  };
  priceTag?: (p: number) => string;
  paintAll: (
    ctx: CanvasRenderingContext2D,
    drawings: DrawingLike[],
    proj: PainterProjectorLike,
    theme: PainterThemeLike,
    targets?: PaintTargetsLike,
    handles?: boolean
  ) => void;
  paintGhost: (
    ctx: CanvasRenderingContext2D,
    ghost: DrawingLike,
    proj: PainterProjectorLike,
    theme: PainterThemeLike
  ) => void;
  paintSegments: (
    ctx: CanvasRenderingContext2D,
    d: DrawingLike,
    proj: PainterProjectorLike
  ) => void;
  paintHandles: (
    ctx: CanvasRenderingContext2D,
    points: ReadonlyArray<readonly [number, number]>
  ) => void;
  paintAxisTags: (
    ctx: CanvasRenderingContext2D,
    drawings: DrawingLike[],
    proj: PainterProjectorLike,
    theme: PainterThemeLike,
    timeText: (time: number) => string,
    targets?: PaintTargetsLike
  ) => void;
}

interface PanelBindingLike {
  live: () => { type: string; style?: DrawingStyleLike };
  edit: (patch: Record<string, unknown>) => void;
}

interface SettingsPanelLike {
  styleBlock: (
    b: PanelBindingLike,
    fields: unknown[],
    has: (path: string) => boolean
  ) => HTMLElement | null;
  switch: (
    b: PanelBindingLike,
    getValue: () => boolean,
    setValue: (v: boolean) => void
  ) => HTMLElement;
}

interface UserDrawingsLike {
  painter?: PainterLike;
  popup?: { panel?: SettingsPanelLike };
  render?: () => void;
}

const patchedPainterProtos = new WeakSet<object>();
const patchedPanelProtos = new WeakSet<object>();
const patchedCtrlProtos = new WeakSet<object>();
const seededCharts = new WeakSet<object>();

export function buildTvDefaultStyle(type: string): TvToolDefaultSpec | null {
  if (TV_FILLED_TYPES.has(type)) {
    return {
      style: {
        lineColor: TV_PRIMARY_BLUE,
        lineWidth: 2,
        lineStyle: 'solid',
        fillColor: TV_PRIMARY_FILL,
        ...(type === 'parallelchannel' ? { showMidline: true } : {}),
      },
    };
  }
  if (TV_LINE_TYPES.has(type)) {
    return {
      style: {
        lineColor: TV_PRIMARY_BLUE,
        lineWidth: 2,
        lineStyle: 'solid',
      },
    };
  }
  return null;
}

export function buildAllTvToolDefaults(): Record<string, TvToolDefaultSpec> {
  const out: Record<string, TvToolDefaultSpec> = {};
  for (const type of TV_LINE_TYPES) {
    const spec = buildTvDefaultStyle(type);
    if (spec) out[type] = spec;
  }
  for (const type of TV_FILLED_TYPES) {
    const spec = buildTvDefaultStyle(type);
    if (spec) out[type] = spec;
  }
  return out;
}

export function computeChannelMidline(
  segments: ReadonlyArray<readonly [number, number, number, number]> | undefined | null
): [number, number, number, number] | null {
  if (!segments || segments.length < 2) return null;
  const s0 = segments[0];
  const s1 = segments[1];
  return [
    (s0[0] + s1[0]) / 2,
    (s0[1] + s1[1]) / 2,
    (s0[2] + s1[2]) / 2,
    (s0[3] + s1[3]) / 2,
  ];
}

export function extractAxisHighlightAnchors(
  type: string,
  anchors: ReadonlyArray<TvAnchorLike> | undefined | null
): { prices: number[]; times: number[] } {
  if (!anchors || anchors.length === 0 || SKIP_AXIS_TAG_TYPES.has(type)) {
    return { prices: [], times: [] };
  }

  const rawPrices: number[] = [];
  const rawTimes: number[] = [];

  if (type === 'hline') {
    if (Number.isFinite(anchors[0]?.price)) rawPrices.push(anchors[0].price);
  } else if (type === 'vline') {
    if (Number.isFinite(anchors[0]?.time)) rawTimes.push(anchors[0].time);
  } else if (type === 'parallelchannel') {
    for (let i = 0; i < Math.min(anchors.length, 3); i += 1) {
      const a = anchors[i];
      if (Number.isFinite(a?.price)) rawPrices.push(a.price);
      // Anchor 2 sits at baseline midpoint time only as an offset holder.
      if (i < 2 && Number.isFinite(a?.time)) rawTimes.push(a.time);
    }
  } else {
    for (const a of anchors) {
      if (Number.isFinite(a?.price)) rawPrices.push(a.price);
      if (Number.isFinite(a?.time)) rawTimes.push(a.time);
    }
  }

  const prices: number[] = [];
  for (const p of rawPrices) {
    if (!prices.some((kept) => Math.abs(kept - p) <= 1e-9)) {
      prices.push(p);
      if (prices.length >= MAX_AXIS_TAGS_PER_AXIS) break;
    }
  }

  const times: number[] = [];
  for (const t of rawTimes) {
    if (!times.some((kept) => Math.abs(kept - t) <= 1)) {
      times.push(t);
      if (times.length >= MAX_AXIS_TAGS_PER_AXIS) break;
    }
  }

  return { prices, times };
}

function isLightColor(color?: string): boolean {
  if (!color) return false;
  const s = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(s);
  if (hex) {
    const h = hex[1].length === 3
      ? hex[1].split('').map((c) => c + c).join('')
      : hex[1];
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
  if (rgb) {
    const r = Number(rgb[1]);
    const g = Number(rgb[2]);
    const b = Number(rgb[3]);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
  }
  return false;
}

function inferPriceDecimals(price: number): number {
  const abs = Math.abs(price);
  if (abs === 0) return 2;
  if (abs >= 1000) return 2;
  if (abs >= 1) return 2;
  if (abs >= 0.01) return 4;
  return 6;
}

function drawTvAxisChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  align: 'left' | 'center'
): void {
  const w = Math.ceil(ctx.measureText(text).width) + 10;
  const rx = align === 'left' ? x : Math.round(x - w / 2);
  ctx.fillStyle = TV_PRIMARY_BLUE;
  ctx.fillRect(rx, y, w, AXIS_CHIP_H);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(text, rx + w / 2, y + AXIS_CHIP_H / 2 + 0.5);
}

function patchPainterForTvStyle(painter: PainterLike): boolean {
  const proto = Object.getPrototypeOf(painter) as PainterLike | null;
  if (!proto || patchedPainterProtos.has(proto)) return false;
  patchedPainterProtos.add(proto);

  const origPaintAll = proto.paintAll;
  const origPaintGhost = proto.paintGhost;
  const origPaintSegments = proto.paintSegments;
  const origPaintHandles = proto.paintHandles;
  const origPaintAxisTags = proto.paintAxisTags;

  proto.paintAll = function patchedPaintAll(
    this: PainterLike,
    ctx,
    drawings,
    proj,
    theme,
    targets,
    handles
  ) {
    this._gzLastTheme = theme;
    origPaintAll.call(this, ctx, drawings, proj, theme, targets, handles);
  };

  proto.paintGhost = function patchedPaintGhost(this: PainterLike, ctx, ghost, proj, theme) {
    this._gzLastTheme = theme;
    origPaintGhost.call(this, ctx, ghost, proj, theme);
  };

  proto.paintSegments = function patchedPaintSegments(this: PainterLike, ctx, d, proj) {
    origPaintSegments.call(this, ctx, d, proj);
    if (d.type !== 'parallelchannel' || d.style?.showMidline === false) return;
    const g = typeof d.geometry === 'function' ? d.geometry(proj) : null;
    const mid = computeChannelMidline(g?.segments);
    if (!mid) return;

    ctx.save();
    ctx.strokeStyle = d.style?.lineColor || TV_PRIMARY_BLUE;
    ctx.lineWidth = Math.max(1, (d.style?.lineWidth ?? 2) * 0.75);
    ctx.globalAlpha *= 0.78;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(mid[0], mid[1]);
    ctx.lineTo(mid[2], mid[3]);
    ctx.stroke();
    ctx.restore();
  };

  proto.paintHandles = function patchedPaintHandles(this: PainterLike, ctx, points) {
    if (!points || points.length === 0) return;
    const light = isLightColor(this._gzLastTheme?.background);
    const centerFill = light ? '#FFFFFF' : '#131722';

    ctx.save();
    ctx.setLineDash([]);
    for (const [x, y] of points) {
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(41, 98, 255, 0.2)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = centerFill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = TV_PRIMARY_BLUE;
      ctx.stroke();
    }
    ctx.restore();
  };

  proto.paintAxisTags = function patchedPaintAxisTags(
    this: PainterLike,
    ctx,
    drawings,
    proj,
    theme,
    timeText,
    targets = {}
  ) {
    this._gzLastTheme = theme;
    origPaintAxisTags.call(this, ctx, drawings, proj, theme, timeText, targets);

    const highlighted = new Set<string>();
    if (targets.selected) {
      for (const id of targets.selected) highlighted.add(id);
    }
    if (targets.dragged) highlighted.add(targets.dragged);
    if (highlighted.size === 0) return;

    ctx.save();
    ctx.font = `600 11px ${theme.fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.setLineDash([]);

    const paintedPriceYs: number[] = [];
    const paintedTimeXs: number[] = [];

    for (const d of drawings) {
      if (!d.visible || !highlighted.has(d.id)) continue;
      const rect = proj.paneRect ? proj.paneRect(d.paneId) : undefined;
      if (rect === null || (rect && rect.height <= 0)) continue;

      const { prices, times } = extractAxisHighlightAnchors(d.type, d.anchors);

      for (const price of prices) {
        const y = proj.yOf(price, d.paneId);
        if (y == null) continue;
        if (rect && (y < rect.top || y > rect.top + rect.height)) continue;
        if (!rect && (y < 0 || y > proj.height)) continue;
        if (paintedPriceYs.some((py) => Math.abs(py - y) < AXIS_CHIP_H - 1)) continue;
        paintedPriceYs.push(y);

        const decimals = proj.priceDecimals?.(d.paneId) ?? inferPriceDecimals(price);
        const text =
          this.i18n?.format?.price?.(price, {
            decimals,
            grouping: true,
            surface: 'drawing',
          }) ?? price.toFixed(decimals);
        const chipY = Math.max(
          rect ? rect.top : 0,
          Math.min(y - AXIS_CHIP_H / 2, (rect ? rect.top + rect.height : proj.height) - AXIS_CHIP_H)
        );
        drawTvAxisChip(ctx, proj.width + 1, chipY, text, 'left');
      }

      for (const time of times) {
        const x = proj.xOf(time);
        if (!Number.isFinite(x) || x < 0 || x > proj.width) continue;
        if (paintedTimeXs.some((px) => Math.abs(px - x) < 42)) continue;
        paintedTimeXs.push(x);
        const text = timeText(time);
        drawTvAxisChip(ctx, x, proj.height + 1, text, 'center');
      }
    }

    ctx.restore();
  };

  return true;
}

function makePanelRow(label: string, ...controls: HTMLElement[]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'vela-dsp-row';
  const lab = document.createElement('span');
  lab.className = 'vela-dsp-lab';
  lab.textContent = label;
  lab.title = label;
  el.append(lab, ...controls);
  return el;
}

function patchSettingsPanelForParallelChannel(panel: SettingsPanelLike): boolean {
  const proto = Object.getPrototypeOf(panel) as SettingsPanelLike | null;
  if (!proto || patchedPanelProtos.has(proto)) return false;
  patchedPanelProtos.add(proto);

  const origStyleBlock = proto.styleBlock;
  proto.styleBlock = function patchedStyleBlock(
    this: SettingsPanelLike,
    b: PanelBindingLike,
    fields: unknown[],
    has: (path: string) => boolean
  ) {
    const el = origStyleBlock.call(this, b, fields, has);
    if (el && b.live().type === 'parallelchannel') {
      const midlineRow = makePanelRow(
        '中线',
        this.switch(
          b,
          () => b.live().style?.showMidline !== false,
          (v) => b.edit({ 'style.showMidline': v })
        )
      );
      el.appendChild(midlineRow);
    }
    return el;
  };

  return true;
}

export function normalizeTvToolDefaultEntry(
  type: string,
  existing: unknown
): Record<string, unknown> | undefined {
  const tvSpec = buildTvDefaultStyle(type);
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
    return tvSpec ? { ...tvSpec, style: { ...tvSpec.style } } : undefined;
  }
  const entry = existing as {
    style?: Record<string, unknown>;
    text?: Record<string, unknown>;
    props?: Record<string, unknown>;
  };
  if (!tvSpec) return entry as Record<string, unknown>;

  const style = entry.style && typeof entry.style === 'object' ? { ...entry.style } : {};
  const rawColor =
    typeof style.lineColor === 'string' ? style.lineColor.trim().toLowerCase() : '';
  if (!rawColor || rawColor === VELA_LEGACY_DEFAULT_COLOR) {
    style.lineColor = TV_PRIMARY_BLUE;
    if (style.lineStyle === 'dashed' && type === 'hline') {
      style.lineStyle = 'solid';
    }
    if (TV_FILLED_TYPES.has(type)) {
      const rawFill =
        typeof style.fillColor === 'string' ? style.fillColor.trim().toLowerCase() : '';
      if (!rawFill || rawFill.startsWith('#38c0fd')) {
        style.fillColor = TV_PRIMARY_FILL;
      }
    }
  }
  if (type === 'parallelchannel' && style.showMidline === undefined) {
    style.showMidline = true;
  }

  const out: Record<string, unknown> = { style };
  if (entry.text) out.text = entry.text;
  if (entry.props) out.props = entry.props;
  return out;
}

interface DrawingCtrlInternalLike {
  defaults?: Map<string, unknown>;
  activeTool?: string | null;
  setTool?: (t: string | null) => void;
  events?: { emit?: (evt: string, payload: unknown) => void };
  resetToolDefaults?: (type?: string) => void;
}

function patchDrawingControllerReset(ctrl: DrawingCtrlInternalLike | undefined): void {
  if (!ctrl || typeof ctrl.resetToolDefaults !== 'function') return;
  const proto = Object.getPrototypeOf(ctrl) as DrawingCtrlInternalLike | null;
  if (!proto || patchedCtrlProtos.has(proto)) return;
  patchedCtrlProtos.add(proto);

  const origReset = proto.resetToolDefaults!;
  proto.resetToolDefaults = function patchedResetToolDefaults(
    this: DrawingCtrlInternalLike,
    type?: string
  ) {
    origReset.call(this, type);
    const tvDefaults = buildAllTvToolDefaults();
    const types = type ? (tvDefaults[type] ? [type] : []) : Object.keys(tvDefaults);
    if (!this.defaults || types.length === 0) return;
    for (const t of types) {
      const spec = tvDefaults[t];
      if (!spec) continue;
      this.defaults.set(t, { style: { ...spec.style } });
      this.events?.emit?.('drawing:defaults', { type: t });
    }
    if (this.activeTool && types.includes(this.activeTool)) {
      this.setTool?.(this.activeTool);
    }
  };
}

function seedTvToolDefaults(cell: ReturnType<VelaWorkspace['cells']>[number]): void {
  const drawings = cell.chart.drawings as unknown as {
    supported?: boolean;
    ctrl?: DrawingCtrlInternalLike;
    toolDefaults?: () => Record<string, unknown>;
    setToolDefaults?: (map: Record<string, unknown>) => void;
  };
  if (!drawings?.supported || seededCharts.has(cell.chart)) return;
  patchDrawingControllerReset(drawings.ctrl);
  if (typeof drawings.toolDefaults !== 'function' || typeof drawings.setToolDefaults !== 'function') {
    return;
  }
  seededCharts.add(cell.chart);

  const existing = drawings.toolDefaults() ?? {};
  const tvDefaults = buildAllTvToolDefaults();
  const merged: Record<string, unknown> = { ...tvDefaults };
  for (const [type, val] of Object.entries(existing)) {
    const normalized = normalizeTvToolDefaultEntry(type, val);
    if (normalized) merged[type] = normalized;
  }
  drawings.setToolDefaults(merged);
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

const patchedParallelChannelProtos = new WeakSet<object>();

/**
 * TradingView-style parallel channel hit-testing:
 * - Never hit-tests the shaded interior (`fill`) so dragging inside pans the chart.
 * - When the midline is shown (default), only the dashed midline selects/moves the channel.
 * - When `showMidline` is explicitly disabled, falls back to the outer border segments only.
 */
export function hitTestParallelChannel(
  drawing: DrawingLike,
  px: number,
  py: number,
  proj: PainterProjectorLike,
  tol: number
): boolean {
  const g = typeof drawing.geometry === 'function' ? drawing.geometry(proj) : null;
  if (!g || !Array.isArray(g.segments) || g.segments.length === 0) return false;

  if (drawing.style?.showMidline !== false) {
    const mid = computeChannelMidline(g.segments);
    if (mid) {
      return distToSegment(px, py, mid[0], mid[1], mid[2], mid[3]) <= tol + 2;
    }
  }

  return g.segments.some(
    (s) => distToSegment(px, py, s[0], s[1], s[2], s[3]) <= tol
  );
}

function patchParallelChannelHitTest(): void {
  const probe = createDrawing('parallelchannel', { paneId: 'price', anchors: [] });
  if (!probe) return;
  const proto = Object.getPrototypeOf(probe) as {
    hitTest?: (
      this: DrawingLike,
      px: number,
      py: number,
      proj: PainterProjectorLike,
      tol: number
    ) => boolean;
  } | null;
  if (!proto || typeof proto.hitTest !== 'function' || patchedParallelChannelProtos.has(proto)) {
    return;
  }
  patchedParallelChannelProtos.add(proto);
  const origHitTest = proto.hitTest;
  proto.hitTest = function patchedParallelChannelHitTest(px, py, proj, tol) {
    if (this.type !== 'parallelchannel') {
      return origHitTest.call(this, px, py, proj, tol);
    }
    return hitTestParallelChannel(this, px, py, proj, tol);
  };
}

export function installDrawingTvStyle(ws: VelaWorkspace): () => void {
  patchParallelChannelHitTest();
  const applyAllCells = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      seedTvToolDefaults(cell);
      const userDrawings = findCellUserDrawings(cell);
      if (!userDrawings) continue;
      const painterPatched = userDrawings.painter
        ? patchPainterForTvStyle(userDrawings.painter)
        : false;
      const panelPatched = userDrawings.popup?.panel
        ? patchSettingsPanelForParallelChannel(userDrawings.popup.panel)
        : false;
      if (painterPatched || panelPatched) {
        userDrawings.render?.();
      }
    }
  };

  applyAllCells();
  const rafId = window.requestAnimationFrame(applyAllCells);

  const wsAny = ws as unknown as {
    on?: (evt: string, cb: () => void) => () => void;
  };
  const unsubActive = wsAny.on?.('cell:active', applyAllCells);
  const unsubLayout = wsAny.on?.('layout:changed', applyAllCells);

  return () => {
    window.cancelAnimationFrame(rafId);
    unsubActive?.();
    unsubLayout?.();
  };
}
