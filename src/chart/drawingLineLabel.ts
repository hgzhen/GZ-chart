import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export const LINE_LABEL_TOOL_TYPES = new Set([
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
  'hline',
  'hray',
] as const);

export type LineLabelPlace = 'start' | 'middle' | 'end';
export type LineLabelSide = 'above' | 'middle' | 'below';
export type LineExtension = 'none' | 'left' | 'right' | 'both';

export const LABEL_GAP_PAD = 6;
const HLINE_EDGE_INSET = 12;
const HRAY_START_INSET = 10;

interface DrawingTextStyleLike {
  value?: string;
  color?: string;
  size?: string;
  bold?: boolean;
  italic?: boolean;
  place?: string;
  side?: string;
}

interface DrawingStyleLike {
  lineColor?: string;
  lineWidth?: number;
  lineStyle?: string;
  extendLeft?: boolean;
  extendRight?: boolean;
  arrowLeft?: boolean;
  arrowRight?: boolean;
}

interface DrawingLike {
  id: string;
  type: string;
  text?: DrawingTextStyleLike;
  style?: DrawingStyleLike;
  handlePoints: (proj: PainterProjectorLike) => Array<[number, number]>;
  extension?: () => LineExtension;
}

interface PainterProjectorLike {
  width: number;
  height: number;
}

interface PainterThemeLike {
  fontFamily: string;
  textColor: string;
  background: string;
}

interface PainterLike {
  targets?: { mutedLabel?: string | null };
  paint: (
    ctx: CanvasRenderingContext2D,
    d: DrawingLike,
    proj: PainterProjectorLike,
    theme: PainterThemeLike
  ) => void;
  paintLabel: (
    ctx: CanvasRenderingContext2D,
    d: DrawingLike,
    proj: PainterProjectorLike,
    theme: PainterThemeLike
  ) => void;
  stroke: (ctx: CanvasRenderingContext2D, style: DrawingStyleLike | undefined, path: () => void) => void;
}

interface MsgDescriptor {
  id: string;
  defaultMessage: string;
}

interface SegOption {
  value: string;
  html: string;
}

interface PanelBindingLike {
  live: () => { type: string; text?: DrawingTextStyleLike };
  edit: (patch: Record<string, unknown>) => void;
  watch: (cb: () => void) => void;
}

interface SettingsPanelLike {
  t: (m: MsgDescriptor, values?: Record<string, unknown>) => string;
  fold: (
    b: PanelBindingLike,
    id: string,
    title: string,
    summary: () => string,
    buildRows: () => HTMLElement[]
  ) => HTMLElement;
  textArea: (b: PanelBindingLike, placeholder: string, rows: number) => HTMLElement;
  textStyling: (b: PanelBindingLike, has: (path: string) => boolean) => HTMLElement[];
  seg: (
    b: PanelBindingLike,
    ariaLabel: string,
    items: SegOption[],
    getValue: () => string | undefined,
    setValue: (v: string) => void,
    equalWidth?: boolean
  ) => HTMLElement;
  textFold: (b: PanelBindingLike, has: (path: string) => boolean) => HTMLElement;
}

interface UserDrawingsLike {
  painter?: PainterLike;
  popup?: { panel?: SettingsPanelLike };
  render?: () => void;
}

const FONT_SIZES: Record<string, number> = {
  tiny: 10,
  small: 12,
  normal: 14,
  large: 18,
  huge: 28,
};

const MSG = {
  label: { id: 'drawing.settings.label', defaultMessage: 'Label' },
  text: { id: 'drawing.settings.text', defaultMessage: 'Text' },
  none: { id: 'drawing.settings.none', defaultMessage: 'None' },
  addALabel: { id: 'drawing.settings.addALabel', defaultMessage: 'Add a label' },
  style: { id: 'drawing.settings.style', defaultMessage: 'Style' },
  place: { id: 'drawing.settings.place', defaultMessage: 'Position' },
  positionAlongTheLine: {
    id: 'drawing.settings.positionAlongTheLine',
    defaultMessage: 'Position along the line',
  },
  start: { id: 'drawing.settings.start', defaultMessage: 'Start' },
  middle: { id: 'drawing.settings.middle', defaultMessage: 'Middle' },
  end: { id: 'drawing.settings.end', defaultMessage: 'End' },
  side: { id: 'drawing.settings.side', defaultMessage: 'Side' },
  sideOfTheLine: { id: 'drawing.settings.sideOfTheLine', defaultMessage: 'Side of the line' },
  above: { id: 'drawing.settings.above', defaultMessage: 'Above' },
  below: { id: 'drawing.settings.below', defaultMessage: 'Below' },
} as const;

const SIZE_LABELS: Record<string, MsgDescriptor> = {
  tiny: { id: 'drawing.settings.size.tiny', defaultMessage: 'Tiny' },
  small: { id: 'drawing.settings.size.small', defaultMessage: 'Small' },
  normal: { id: 'drawing.settings.normal', defaultMessage: 'Normal' },
  large: { id: 'drawing.settings.size.large', defaultMessage: 'Large' },
  huge: { id: 'drawing.settings.size.huge', defaultMessage: 'Huge' },
};

const patchedPainterProtos = new WeakSet<object>();
const patchedPanelProtos = new WeakSet<object>();

export function resolveLineLabelPlace(text?: { place?: string } | null): LineLabelPlace {
  if (text?.place === 'start' || text?.place === 'end') return text.place;
  return 'middle';
}

export function resolveLineLabelSide(text?: { side?: string } | null): LineLabelSide {
  if (text?.side === 'above' || text?.side === 'below' || text?.side === 'middle') {
    return text.side;
  }
  return 'middle';
}

export function namedFontSize(size?: string): number {
  return (size && FONT_SIZES[size]) || 14;
}

export function labelLineHeight(fs: number): number {
  return Math.round(fs * 1.4);
}

export function uprightLineAngle(x1: number, y1: number, x2: number, y2: number): number {
  let a = Math.atan2(y2 - y1, x2 - x1);
  if (a > Math.PI / 2) a -= Math.PI;
  if (a < -Math.PI / 2) a += Math.PI;
  return a;
}

export function extendLineEndpoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extend: LineExtension,
  width: number,
  height: number
): [number, number, number, number] {
  if (extend === 'none') return [x1, y1, x2, y2];
  const dx = x2 - x1;
  const left = extend === 'left' || extend === 'both';
  const right = extend === 'right' || extend === 'both';
  if (Math.abs(dx) < 1e-6) {
    if (left && right) return [x1, 0, x2, height];
    const downward = y2 >= y1;
    if (right) return downward ? [x1, y1, x2, height] : [x1, y1, x2, 0];
    return downward ? [x1, 0, x2, y2] : [x1, height, x2, y2];
  }
  const slope = (y2 - y1) / dx;
  const yAt = (x: number) => y1 + slope * (x - x1);
  const lx = left ? -2 : Math.min(x1, x2);
  const rx = right ? width + 2 : Math.max(x1, x2);
  return [lx, yAt(lx), rx, yAt(rx)];
}

/**
 * Splits a finite line segment `[x1,y1] -> [x2,y2]` around `(gapCx, gapCy)` by `halfGap`
 * along the segment direction so `middle`-aligned labels sit inside a crisp line break.
 */
export function splitSegmentWithGap(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  gapCx: number,
  gapCy: number,
  halfGap: number
): Array<[number, number, number, number]> {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 0.5) return [];
  if (halfGap <= 0) return [[x1, y1, x2, y2]];

  const ux = dx / len;
  const uy = dy / len;
  const sMid = (gapCx - x1) * ux + (gapCy - y1) * uy;
  const s0 = sMid - halfGap;
  const s1 = sMid + halfGap;

  const out: Array<[number, number, number, number]> = [];
  if (s0 > 0.5) {
    const endLeft = Math.min(len, s0);
    if (endLeft > 0.5) {
      out.push([x1, y1, x1 + ux * endLeft, y1 + uy * endLeft]);
    }
  }
  if (s1 < len - 0.5) {
    const startRight = Math.max(0, s1);
    if (len - startRight > 0.5) {
      out.push([x1 + ux * startRight, y1 + uy * startRight, x2, y2]);
    }
  }
  return out;
}

export interface ComputedLineLabelLayout {
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  lineHeight: number;
  lineCount: number;
  side: LineLabelSide;
  place: LineLabelPlace;
  rotate?: { angle: number; cx: number; cy: number };
  gapCenter: (maxTextWidth: number) => [number, number];
}

export function computeLineLabelLayout(params: {
  type: string;
  pts: ReadonlyArray<readonly [number, number]>;
  width: number;
  height: number;
  text: { value: string; size?: string; place?: string; side?: string };
}): ComputedLineLabelLayout | null {
  const { type, pts, width, text } = params;
  if (!LINE_LABEL_TOOL_TYPES.has(type as never) || !text.value) return null;

  const lineCount = text.value.split('\n').length;
  const lh = labelLineHeight(namedFontSize(text.size));
  const place = resolveLineLabelPlace(text);
  const side = resolveLineLabelSide(text);

  const verticalFor = (baseY: number): { y: number; baseline: CanvasTextBaseline } => {
    if (side === 'above') return { y: baseY - 6 - lh * lineCount, baseline: 'top' };
    if (side === 'below') return { y: baseY + 6, baseline: 'top' };
    return { y: baseY, baseline: 'middle' };
  };

  if (type === 'hline') {
    if (pts.length === 0) return null;
    const lineY = pts[0][1];
    const { y, baseline } = verticalFor(lineY);
    if (place === 'start') {
      const x = HLINE_EDGE_INSET;
      return {
        x,
        y,
        align: 'left',
        baseline,
        lineHeight: lh,
        lineCount,
        side,
        place,
        gapCenter: (w) => [x + w / 2, lineY],
      };
    }
    if (place === 'end') {
      const x = Math.max(HLINE_EDGE_INSET, width - HLINE_EDGE_INSET);
      return {
        x,
        y,
        align: 'right',
        baseline,
        lineHeight: lh,
        lineCount,
        side,
        place,
        gapCenter: (w) => [x - w / 2, lineY],
      };
    }
    const x = width / 2;
    return {
      x,
      y,
      align: 'center',
      baseline,
      lineHeight: lh,
      lineCount,
      side,
      place,
      gapCenter: () => [x, lineY],
    };
  }

  if (type === 'hray') {
    if (pts.length === 0) return null;
    const [x0, lineY] = pts[0];
    const { y, baseline } = verticalFor(lineY);
    if (place === 'start') {
      const x = x0 + HRAY_START_INSET;
      return {
        x,
        y,
        align: 'left',
        baseline,
        lineHeight: lh,
        lineCount,
        side,
        place,
        gapCenter: (w) => [x + w / 2, lineY],
      };
    }
    if (place === 'end') {
      const x = Math.max(x0 + HRAY_START_INSET, width - HLINE_EDGE_INSET);
      return {
        x,
        y,
        align: 'right',
        baseline,
        lineHeight: lh,
        lineCount,
        side,
        place,
        gapCenter: (w) => [x - w / 2, lineY],
      };
    }
    const visibleStart = Math.max(0, x0);
    const visibleEnd = Math.max(visibleStart, width);
    const x = (visibleStart + visibleEnd) / 2;
    return {
      x,
      y,
      align: 'center',
      baseline,
      lineHeight: lh,
      lineCount,
      side,
      place,
      gapCenter: () => [x, lineY],
    };
  }

  if (pts.length < 2) return null;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[1];
  const t = place === 'start' ? 0.12 : place === 'end' ? 0.88 : 0.5;
  const cx = x1 + (x2 - x1) * t;
  const cy = y1 + (y2 - y1) * t;
  const { y, baseline } = verticalFor(0);
  return {
    x: 0,
    y,
    align: 'center',
    baseline,
    lineHeight: lh,
    lineCount,
    side,
    place,
    rotate: { angle: uprightLineAngle(x1, y1, x2, y2), cx, cy },
    gapCenter: () => [cx, cy],
  };
}

function resolveLineStrokeSegment(
  d: DrawingLike,
  pts: ReadonlyArray<readonly [number, number]>,
  proj: PainterProjectorLike
): [number, number, number, number] | null {
  switch (d.type) {
    case 'hline':
      return pts.length >= 1 ? [0, pts[0][1], proj.width, pts[0][1]] : null;
    case 'hray':
      return pts.length >= 1 ? [pts[0][0], pts[0][1], proj.width, pts[0][1]] : null;
    case 'trendline': {
      if (pts.length < 2) return null;
      const ext: LineExtension =
        typeof d.extension === 'function'
          ? d.extension()
          : d.style?.extendLeft && d.style?.extendRight
            ? 'both'
            : d.style?.extendLeft
              ? 'left'
              : d.style?.extendRight
                ? 'right'
                : 'none';
      return extendLineEndpoints(
        pts[0][0],
        pts[0][1],
        pts[1][0],
        pts[1][1],
        ext,
        proj.width,
        proj.height
      );
    }
    case 'ray':
      return pts.length >= 2
        ? extendLineEndpoints(
            pts[0][0],
            pts[0][1],
            pts[1][0],
            pts[1][1],
            'right',
            proj.width,
            proj.height
          )
        : null;
    case 'extendedline':
      return pts.length >= 2
        ? extendLineEndpoints(
            pts[0][0],
            pts[0][1],
            pts[1][0],
            pts[1][1],
            'both',
            proj.width,
            proj.height
          )
        : null;
    case 'arrow':
    case 'infoline':
    case 'trendangle':
      return pts.length >= 2 ? [pts[0][0], pts[0][1], pts[1][0], pts[1][1]] : null;
    default:
      return null;
  }
}

function buildLabelFont(text: DrawingTextStyleLike, theme: PainterThemeLike): string {
  const fs = namedFontSize(text.size);
  return `${text.bold ? 'bold ' : ''}${text.italic ? 'italic ' : ''}${fs}px ${theme.fontFamily}`;
}

function measureLabelWidth(
  ctx: CanvasRenderingContext2D,
  text: DrawingTextStyleLike,
  theme: PainterThemeLike
): number {
  const value = text.value ?? '';
  if (!value) return 0;
  ctx.save();
  ctx.font = buildLabelFont(text, theme);
  const lines = value.split('\n');
  let maxW = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxW) maxW = w;
  }
  ctx.restore();
  return maxW;
}

function patchPainterPrototype(painter: PainterLike): boolean {
  const proto = Object.getPrototypeOf(painter) as PainterLike | null;
  if (!proto || patchedPainterProtos.has(proto)) return false;
  patchedPainterProtos.add(proto);

  const origPaint = proto.paint;
  const origPaintLabel = proto.paintLabel;
  const origStroke = proto.stroke;

  proto.paint = function patchedPaint(
    this: PainterLike,
    ctx: CanvasRenderingContext2D,
    d: DrawingLike,
    proj: PainterProjectorLike,
    theme: PainterThemeLike
  ) {
    const rawValue = d.text?.value ?? '';
    const hasVisibleText = rawValue.trim().length > 0;
    const isMuted = d.id === this.targets?.mutedLabel;

    if (
      !LINE_LABEL_TOOL_TYPES.has(d.type as never) ||
      !hasVisibleText ||
      isMuted ||
      resolveLineLabelSide(d.text) !== 'middle'
    ) {
      origPaint.call(this, ctx, d, proj, theme);
      return;
    }

    const pts = d.handlePoints(proj);
    const fullSeg = resolveLineStrokeSegment(d, pts, proj);
    const layout = computeLineLabelLayout({
      type: d.type,
      pts,
      width: proj.width,
      height: proj.height,
      text: {
        value: rawValue,
        size: d.text?.size,
        place: d.text?.place,
        side: d.text?.side,
      },
    });

    if (!fullSeg || !layout) {
      origPaint.call(this, ctx, d, proj, theme);
      return;
    }

    const maxW = measureLabelWidth(ctx, d.text ?? {}, theme);
    const [gapCx, gapCy] = layout.gapCenter(maxW);
    const segments = splitSegmentWithGap(
      fullSeg[0],
      fullSeg[1],
      fullSeg[2],
      fullSeg[3],
      gapCx,
      gapCy,
      maxW / 2 + LABEL_GAP_PAD
    );

    const prevStroke = this.stroke;
    let intercepted = false;
    this.stroke = (sCtx, style, pathFn) => {
      if (!intercepted) {
        intercepted = true;
        if (segments.length === 0) return;
        origStroke.call(this, sCtx, style, () => {
          for (const [sx1, sy1, sx2, sy2] of segments) {
            sCtx.moveTo(sx1, sy1);
            sCtx.lineTo(sx2, sy2);
          }
        });
        return;
      }
      origStroke.call(this, sCtx, style, pathFn);
    };

    try {
      origPaint.call(this, ctx, d, proj, theme);
    } finally {
      if (prevStroke === origStroke) {
        delete (this as Partial<PainterLike>).stroke;
      } else {
        this.stroke = prevStroke;
      }
    }
  };

  proto.paintLabel = function patchedPaintLabel(
    this: PainterLike,
    ctx: CanvasRenderingContext2D,
    d: DrawingLike,
    proj: PainterProjectorLike,
    theme: PainterThemeLike
  ) {
    if (!LINE_LABEL_TOOL_TYPES.has(d.type as never)) {
      origPaintLabel.call(this, ctx, d, proj, theme);
      return;
    }

    const text = d.text;
    if (!text || !text.value || d.id === this.targets?.mutedLabel) return;

    const layout = computeLineLabelLayout({
      type: d.type,
      pts: d.handlePoints(proj),
      width: proj.width,
      height: proj.height,
      text: {
        value: text.value,
        size: text.size,
        place: text.place,
        side: text.side,
      },
    });
    if (!layout) return;

    const lines = text.value.split('\n');
    ctx.save();
    if (layout.rotate) {
      ctx.translate(layout.rotate.cx, layout.rotate.cy);
      ctx.rotate(layout.rotate.angle);
    }
    ctx.font = buildLabelFont(text, theme);
    ctx.textBaseline = layout.baseline;
    ctx.textAlign = layout.align;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.background;
    ctx.fillStyle = text.color ?? theme.textColor;

    const lineYAt = (index: number): number =>
      layout.side === 'middle'
        ? layout.y + (index - (lines.length - 1) / 2) * layout.lineHeight
        : layout.y + index * layout.lineHeight;

    lines.forEach((line, i) => ctx.strokeText(line, layout.x, lineYAt(i)));
    lines.forEach((line, i) => ctx.fillText(line, layout.x, lineYAt(i)));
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

function patchSettingsPanelPrototype(panel: SettingsPanelLike): boolean {
  const proto = Object.getPrototypeOf(panel) as SettingsPanelLike | null;
  if (!proto || patchedPanelProtos.has(proto)) return false;
  patchedPanelProtos.add(proto);

  const origTextFold = proto.textFold;

  proto.textFold = function patchedTextFold(
    this: SettingsPanelLike,
    b: PanelBindingLike,
    has: (path: string) => boolean
  ) {
    const type = b.live().type;
    if (!LINE_LABEL_TOOL_TYPES.has(type as never) || !has('text.value')) {
      return origTextFold.call(this, b, has);
    }

    const words = () => b.live().text?.value?.trim() ?? '';
    const summary = () => {
      if (!has('text.value')) {
        const sizeKey = b.live().text?.size ?? 'normal';
        return this.t(SIZE_LABELS[sizeKey] ?? SIZE_LABELS.normal);
      }
      const w = words();
      return w ? `“${w.split('\n')[0]}”` : this.t(MSG.none);
    };

    return this.fold(b, 'text', this.t(MSG.label), summary, () => {
      const rows: HTMLElement[] = [];
      if (has('text.value')) {
        rows.push(this.textArea(b, this.t(MSG.addALabel), 1));
      }
      rows.push(makePanelRow(this.t(MSG.style), ...this.textStyling(b, has)));

      const placeRow = makePanelRow(
        this.t(MSG.place),
        this.seg(
          b,
          this.t(MSG.positionAlongTheLine),
          [
            { value: 'start', html: this.t(MSG.start) },
            { value: 'middle', html: this.t(MSG.middle) },
            { value: 'end', html: this.t(MSG.end) },
          ],
          () => resolveLineLabelPlace(b.live().text),
          (v) => b.edit({ 'text.place': v }),
          true
        )
      );

      const sideRow = makePanelRow(
        this.t(MSG.side),
        this.seg(
          b,
          this.t(MSG.sideOfTheLine),
          [
            { value: 'above', html: this.t(MSG.above) },
            { value: 'middle', html: this.t(MSG.middle) },
            { value: 'below', html: this.t(MSG.below) },
          ],
          () => resolveLineLabelSide(b.live().text),
          (v) => b.edit({ 'text.side': v }),
          true
        )
      );

      b.watch(() => {
        const empty = words() === '';
        placeRow.hidden = empty;
        sideRow.hidden = empty;
      });

      rows.push(placeRow, sideRow);
      return rows;
    });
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
 * Installs TradingView-style 3x3 label alignment and line-break rendering
 * across all 8 line drawing tools without modifying `@luxalgo/vela`.
 */
export function installDrawingLineLabel(ws: VelaWorkspace): () => void {
  const patchAllCells = () => {
    const cells = typeof ws.cells === 'function' ? ws.cells() : ws.active ? [ws.active] : [];
    for (const cell of cells) {
      const userDrawings = findCellUserDrawings(cell);
      if (!userDrawings) continue;
      const painterPatched = userDrawings.painter
        ? patchPainterPrototype(userDrawings.painter)
        : false;
      const panelPatched = userDrawings.popup?.panel
        ? patchSettingsPanelPrototype(userDrawings.popup.panel)
        : false;
      if (painterPatched || panelPatched) {
        userDrawings.render?.();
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
