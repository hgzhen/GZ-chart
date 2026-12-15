import type {
  CellStateContext,
  IndicatorHandle,
  InputValue,
  Vela,
} from '@luxalgo/vela';
import { inputDeltas, registerStatePersistence } from '@luxalgo/vela/plugin';
import type { ChartCell, VelaWorkspace } from '@luxalgo/vela/workspace';
import { preparePineSource } from './pineCompat';
import {
  extractPineIndicatorTitle,
  type PersonalIndicatorItem,
} from './personalIndicatorsStore';

export const PINE_PERSISTENCE_KEY = 'gz-pine-scripts';
export const PINE_INSTANCES_CHANGED_EVENT = 'gzchart-pine-instances-changed';

export interface PersistedPineEntry {
  id: string;
  name: string;
  source: string;
  language: 'pine';
  personalId?: string;
  inputs?: Record<string, InputValue>;
  props?: Record<string, InputValue>;
  hidden?: boolean;
}

interface PersistedPineBag {
  version: 1;
  items: PersistedPineEntry[];
}

export interface PineInstanceMeta {
  rawSource: string;
  title: string;
  personalId?: string;
  initialInputs?: Record<string, InputValue>;
  initialProps?: Record<string, InputValue>;
}

interface VelaWorkspaceRuntime {
  indicatorPicker?: {
    isOpen?: boolean;
    sync?: () => void;
    close?: () => void;
  } | null;
  markStateDirty?: () => void;
}

const metaByChart = new WeakMap<object, Map<string, PineInstanceMeta>>();
let persistenceRegistered = false;

function getChartMetaMap(chart: object): Map<string, PineInstanceMeta> {
  let map = metaByChart.get(chart);
  if (!map) {
    map = new Map<string, PineInstanceMeta>();
    metaByChart.set(chart, map);
  }
  return map;
}

export function setPineHandleMeta(
  chart: object,
  handleId: string,
  meta: PineInstanceMeta
): void {
  if (!chart || !handleId) return;
  getChartMetaMap(chart).set(handleId, meta);
}

export function getPineHandleMeta(
  chart: object,
  handleId: string
): PineInstanceMeta | undefined {
  if (!chart || !handleId) return undefined;
  return metaByChart.get(chart)?.get(handleId);
}

export function deletePineHandleMeta(chart: object, handleId: string): void {
  if (!chart || !handleId) return;
  metaByChart.get(chart)?.delete(handleId);
}

export function notifyPineInstancesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PINE_INSTANCES_CHANGED_EVENT));
  }
}

function isScriptHandle(h: IndicatorHandle): boolean {
  return typeof h.source === 'string' && h.nativeType === undefined;
}

function toRecordOfInputs(raw: unknown): Record<string, InputValue> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, InputValue> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parsePersistedEntries(payload: unknown): PersistedPineEntry[] {
  const rawItems = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as { items?: unknown }).items)
      ? (payload as { items: unknown[] }).items
      : [];
  const out: PersistedPineEntry[] = [];
  const seenIds = new Set<string>();
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const source = typeof r.source === 'string' ? r.source : '';
    if (!source.trim()) continue;
    const id =
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim()
        : `pine-${out.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const name =
      (typeof r.name === 'string' && r.name.trim()) ||
      extractPineIndicatorTitle(source) ||
      'Script';
    const personalId =
      typeof r.personalId === 'string' && r.personalId.trim()
        ? r.personalId.trim()
        : undefined;
    const inputs = toRecordOfInputs(r.inputs);
    const props = toRecordOfInputs(r.props);
    const hidden = r.hidden === true ? true : undefined;
    out.push({
      id,
      name,
      source,
      language: 'pine',
      ...(personalId ? { personalId } : {}),
      ...(inputs ? { inputs } : {}),
      ...(props ? { props } : {}),
      ...(hidden ? { hidden } : {}),
    });
  }
  return out;
}

/**
 * Registers Vela's cell-scoped state persistence handler (`gz-pine-scripts`)
 * idempotently BEFORE workspace construction so boot & `applyState` both restore
 * dynamically executed Pine indicators cleanly.
 */
export function ensurePineStatePersistenceRegistered(): void {
  if (persistenceRegistered) return;
  persistenceRegistered = true;

  registerStatePersistence({
    key: PINE_PERSISTENCE_KEY,
    scope: 'cell',
    serialize(ctx: CellStateContext): PersistedPineBag | undefined {
      const scriptHandles = ctx.chart.indicators().filter(isScriptHandle);
      if (scriptHandles.length === 0) return undefined;

      const items: PersistedPineEntry[] = [];
      for (const h of scriptHandles) {
        const meta = getPineHandleMeta(ctx.chart, h.id);
        const source = meta?.rawSource ?? h.source ?? '';
        if (!source.trim()) continue;
        const name =
          meta?.title ||
          (typeof h.title === 'string' && h.title.trim()) ||
          extractPineIndicatorTitle(source) ||
          'Script';

        const inputs =
          h.inputs.length > 0
            ? inputDeltas(h.inputs, h.inputValues())
            : meta?.initialInputs;
        const props =
          h.props.length > 0
            ? inputDeltas(h.props, h.propValues())
            : meta?.initialProps;

        items.push({
          id: h.id,
          name,
          source,
          language: 'pine',
          ...(meta?.personalId ? { personalId: meta.personalId } : {}),
          ...(inputs && Object.keys(inputs).length > 0 ? { inputs } : {}),
          ...(props && Object.keys(props).length > 0 ? { props } : {}),
          ...(h.visible === false ? { hidden: true } : {}),
        });
      }

      if (items.length === 0) return undefined;
      return { version: 1, items };
    },
    restore(payload: unknown, ctx: CellStateContext): void {
      const entries = parsePersistedEntries(payload);
      // Clear pre-existing script handles before re-applying (e.g. cloudSync applyState)
      for (const existing of ctx.chart.indicators()) {
        if (isScriptHandle(existing)) {
          deletePineHandleMeta(ctx.chart, existing.id);
          try {
            existing.remove();
          } catch {
            // ignore
          }
        }
      }

      for (const entry of entries) {
        const compat = preparePineSource(entry.source);
        ctx.addIndicator({
          id: entry.id,
          name: entry.name,
          script: compat.code,
          language: 'pine',
          presetDefault: false,
          ...(entry.inputs ? { inputs: entry.inputs } : {}),
          ...(entry.props ? { props: entry.props } : {}),
          ...(entry.hidden ? { hidden: true } : {}),
        });
        const handle = ctx.chart
          .indicators()
          .find((h) => h.id === entry.id || (isScriptHandle(h) && !getPineHandleMeta(ctx.chart, h.id)));
        const resolvedId = handle?.id ?? entry.id;
        setPineHandleMeta(ctx.chart, resolvedId, {
          rawSource: entry.source,
          title: entry.name,
          personalId: entry.personalId,
          initialInputs: entry.inputs,
          initialProps: entry.props,
        });
      }

      queueMicrotask(() => notifyPineInstancesChanged());
    },
  });
}

function findCellByChart(ws: VelaWorkspace, chart: Vela): ChartCell | null {
  for (const cell of ws.cells()) {
    if (cell.chart === chart) return cell;
  }
  return ws.active ?? null;
}

export function markWorkspaceStateDirty(ws: VelaWorkspace | null | undefined): void {
  if (!ws) return;
  try {
    (ws as unknown as VelaWorkspaceRuntime).markStateDirty?.();
  } catch {
    // ignore
  }
  try {
    (ws as unknown as VelaWorkspaceRuntime).indicatorPicker?.sync?.();
  } catch {
    // ignore
  }
}

/**
 * Registers metadata for a freshly compiled or updated script handle and binds
 * it into the owning ChartCell's `instances` list so Vela's IndicatorPicker and
 * state serializer both stay completely in sync.
 */
export function attachPineInstanceToWorkspace(
  ws: VelaWorkspace,
  chart: Vela,
  handle: IndicatorHandle,
  rawSource: string,
  compiledCode: string,
  title: string,
  personalId?: string
): void {
  const prevMeta = getPineHandleMeta(chart, handle.id);
  const resolvedPersonalId =
    personalId !== undefined ? personalId || undefined : prevMeta?.personalId;
  const resolvedTitle =
    title || extractPineIndicatorTitle(rawSource) || handle.title || 'Script';

  setPineHandleMeta(chart, handle.id, {
    rawSource,
    title: resolvedTitle,
    personalId: resolvedPersonalId,
  });

  const cell = findCellByChart(ws, chart);
  if (cell) {
    const existingIdx = cell.instances.findIndex(
      (it) => it.handle?.id === handle.id || it.id === handle.id
    );
    const entry = {
      name: resolvedTitle,
      script: compiledCode,
      language: 'pine',
      enabled: true,
    };
    if (existingIdx >= 0) {
      cell.instances[existingIdx].entry = entry;
      cell.instances[existingIdx].handle = handle;
      cell.instances[existingIdx].id = handle.id;
      cell.instances[existingIdx].external = true;
    } else {
      cell.instances.push({
        entry,
        handle,
        id: handle.id,
        external: true,
      });
    }
  }

  markWorkspaceStateDirty(ws);
  notifyPineInstancesChanged();
}

/**
 * Installs cell-level chart listeners across a workspace so every Pine script
 * mutation (adding, editing, input/prop changes, visibility toggle, or removal
 * from legend/Object Tree/IndicatorPicker) triggers persistence and UI sync.
 */
export function installPinePersistenceLifecycle(ws: VelaWorkspace): () => void {
  const cellCleanups = new Map<string, () => void>();

  const wireCell = (cell: ChartCell) => {
    if (cellCleanups.has(cell.id)) return;
    let chart: Vela;
    try {
      chart = cell.chart;
    } catch {
      return;
    }

    const mark = () => {
      markWorkspaceStateDirty(ws);
      notifyPineInstancesChanged();
    };

    const offs = [
      chart.on('indicator:added', ({ id }) => {
        const h = chart.indicators().find((x) => x.id === id);
        if (h && isScriptHandle(h)) {
          mark();
        }
      }),
      chart.on('indicator:removed', ({ id }) => {
        deletePineHandleMeta(chart, id);
        mark();
      }),
      chart.on('indicator:inputs', () => markWorkspaceStateDirty(ws)),
      chart.on('indicator:props', () => markWorkspaceStateDirty(ws)),
      chart.on('indicator:visibility', () => markWorkspaceStateDirty(ws)),
      chart.on('indicator:ready', (payload: unknown) => {
        const id = (payload as { id?: string } | undefined)?.id;
        if (id) {
          const meta = getPineHandleMeta(chart, id);
          if (meta && (meta.initialInputs || meta.initialProps)) {
            const h = chart.indicators().find((x) => x.id === id);
            if (h && h.inputs.length > 0) {
              setPineHandleMeta(chart, id, {
                rawSource: meta.rawSource,
                title: meta.title || h.title || 'Script',
                personalId: meta.personalId,
              });
            }
          }
        }
        markWorkspaceStateDirty(ws);
        notifyPineInstancesChanged();
      }),
    ];

    cellCleanups.set(cell.id, () => {
      for (const off of offs) {
        try {
          off();
        } catch {
          // ignore
        }
      }
    });
  };

  for (const cell of ws.cells()) {
    wireCell(cell);
  }

  const wsOffs = [
    ws.on('cell:created', ({ id }) => {
      const created = ws.cells().find((c) => c.id === id);
      if (created) wireCell(created);
      notifyPineInstancesChanged();
    }),
    ws.on('cell:destroyed', ({ id }) => {
      cellCleanups.get(id)?.();
      cellCleanups.delete(id);
    }),
    ws.on('cell:active', () => notifyPineInstancesChanged()),
  ];

  return () => {
    for (const off of wsOffs) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    for (const fn of cellCleanups.values()) {
      fn();
    }
    cellCleanups.clear();
  };
}

export interface AddPersonalToChartResult {
  ok: boolean;
  handleId?: string;
  error?: string;
}

export async function addPersonalIndicatorToActiveChart(
  ws: VelaWorkspace,
  item: PersonalIndicatorItem
): Promise<AddPersonalToChartResult> {
  let chart: Vela;
  try {
    chart = ws.active.chart;
  } catch {
    return { ok: false, error: '当前图表尚未就绪' };
  }

  const compat = preparePineSource(item.source);
  const res = await chart.runIndicator(compat.code, { language: 'pine' });
  if (!res.ok || !res.handle) {
    return { ok: false, error: res.error?.message || '编译运行失败' };
  }

  attachPineInstanceToWorkspace(
    ws,
    chart,
    res.handle,
    item.source,
    compat.code,
    item.name || res.handle.title,
    item.id
  );
  return { ok: true, handleId: res.handle.id };
}

/**
 * Hot-updates any active chart indicator instances linked to `item.id` across
 * workspace cells when a saved Personal Folder script is edited and saved.
 */
export async function hotUpdatePersonalLinkedInstances(
  ws: VelaWorkspace,
  item: PersonalIndicatorItem
): Promise<{ updated: number; errors: string[] }> {
  const compat = preparePineSource(item.source);
  let updated = 0;
  const errors: string[] = [];

  for (const cell of ws.cells()) {
    let chart: Vela;
    try {
      chart = cell.chart;
    } catch {
      continue;
    }
    for (const handle of chart.indicators()) {
      if (!isScriptHandle(handle)) continue;
      const meta = getPineHandleMeta(chart, handle.id);
      if (meta?.personalId !== item.id) continue;
      const res = await handle.updateCode(compat.code);
      if (!res.ok) {
        errors.push(res.error?.message || `${item.name} 更新失败`);
        continue;
      }
      attachPineInstanceToWorkspace(
        ws,
        chart,
        handle,
        item.source,
        compat.code,
        item.name,
        item.id
      );
      updated += 1;
    }
  }

  return { updated, errors };
}
