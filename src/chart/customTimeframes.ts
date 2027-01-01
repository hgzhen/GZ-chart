import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { notifySyncedStorageChange } from './cloudSync';
import { t } from '../i18n';

export const BUILTIN_TIMEFRAMES = ['1', '5', '15', '30', '60', '240', 'D', 'W', 'M'] as const;

export type CustomTfUnit = 'min' | 'h' | 'D' | 'W' | 'M';

const STORAGE_KEY = 'gzchart-custom-timeframes-v1';

const UNIT_MINUTES: Record<CustomTfUnit, number> = {
  min: 1,
  h: 60,
  D: 1440,
  W: 10080,
  M: 43200,
};

const UNIT_MAX_COUNT: Record<CustomTfUnit, number> = {
  min: 1440,
  h: 24,
  D: 30,
  W: 12,
  M: 12,
};

const BUILTIN_SET = new Set<string>(BUILTIN_TIMEFRAMES);

export function toCanonicalTimeframe(count: number, unit: CustomTfUnit): string | null {
  if (!Number.isInteger(count) || count < 1 || count > UNIT_MAX_COUNT[unit]) {
    return null;
  }
  if (unit === 'M') {
    return count === 1 ? 'M' : String(count * UNIT_MINUTES.M);
  }
  const totalMinutes = count * UNIT_MINUTES[unit];
  if (totalMinutes === 1440) return 'D';
  if (totalMinutes === 10080) return 'W';
  if (totalMinutes === 43200) return 'M';
  return String(totalMinutes);
}

/**
 * Normalize a user-provided timeframe string (e.g. "3m", "2h", "8h", "12h", "480", "2D", "2M")
 * into Vela's canonical timeframe identifier ("3", "120", "480", "720", "2880", "D", "W", "M", etc.).
 * Note: lowercase "m" means minutes while uppercase "M" / "mo" means months.
 */
export function normalizeCustomTimeframe(raw: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;

  if (s === 'D' || s === '1D' || s === '1d' || s === 'd') return 'D';
  if (s === 'W' || s === '1W' || s === '1w' || s === 'w') return 'W';
  if (s === 'M' || s === '1M' || s === '1mo' || s === 'mo') return 'M';

  const moMatch = /^(\d+)\s*mo$/i.exec(s);
  if (moMatch) {
    return toCanonicalTimeframe(parseInt(moMatch[1], 10), 'M');
  }

  const m = /^(\d+)\s*([a-zA-Z]*)$/.exec(s);
  if (!m) return null;

  const count = parseInt(m[1], 10);
  if (!Number.isFinite(count) || count < 1) return null;

  const suffix = m[2];
  if (!suffix || suffix === 'm' || suffix.toLowerCase() === 'min') {
    if (suffix === '' && count > UNIT_MAX_COUNT.M * UNIT_MINUTES.M) return null;
    if (suffix !== '' && count > UNIT_MAX_COUNT.min) return null;
    if (count === 1440) return 'D';
    if (count === 10080) return 'W';
    if (count === 43200) return 'M';
    return String(count);
  }
  if (suffix === 'M') {
    return toCanonicalTimeframe(count, 'M');
  }
  const low = suffix.toLowerCase();
  if (low === 'h') return toCanonicalTimeframe(count, 'h');
  if (low === 'd') return toCanonicalTimeframe(count, 'D');
  if (low === 'w') return toCanonicalTimeframe(count, 'W');

  // Reject ticks ('t'/'T') or seconds ('s'/'S') or unknown suffixes
  return null;
}

export function parseTimeframeToMs(tf: string): number {
  const s = String(tf ?? '').trim();
  if (!s) return 5 * 60_000;
  if (s === 'D' || s === '1D' || s === '1d') return 86_400_000;
  if (s === 'W' || s === '1W' || s === '1w') return 7 * 86_400_000;
  if (s === 'M' || s === '1M' || s === '1mo') return 30 * 86_400_000;

  const moMatch = /^(\d+)\s*mo$/i.exec(s);
  if (moMatch) {
    const n = parseInt(moMatch[1], 10);
    return Number.isFinite(n) && n > 0 ? n * 30 * 86_400_000 : 30 * 86_400_000;
  }

  const m = /^(\d+)\s*([a-zA-Z]*)$/.exec(s);
  if (!m) return 5 * 60_000;
  const count = parseInt(m[1], 10);
  if (!Number.isFinite(count) || count < 1) return 5 * 60_000;

  const suffix = m[2];
  if (suffix === 'M') return count * 30 * 86_400_000;
  const low = suffix.toLowerCase();
  if (!low || low === 'm' || low === 'min') return count * 60_000;
  if (low === 'h') return count * 3_600_000;
  if (low === 'd') return count * 86_400_000;
  if (low === 'w') return count * 7 * 86_400_000;
  return 5 * 60_000;
}

export function getMonthSpanForTimeframe(tf: string): number {
  const s = String(tf ?? '').trim();
  if (s === 'M' || s === '1M' || s === '1mo') return 1;
  const upperM = /^(\d+)\s*M$/.exec(s);
  if (upperM) return Math.max(1, parseInt(upperM[1], 10));
  const mo = /^(\d+)\s*mo$/i.exec(s);
  if (mo) return Math.max(1, parseInt(mo[1], 10));
  if (/^\d+$/.test(s)) {
    const mins = parseInt(s, 10);
    if (mins >= 43200 && mins % 43200 === 0) {
      return mins / 43200;
    }
  }
  return 0;
}

export function formatTimeframeShort(tf: string): string {
  const canon = normalizeCustomTimeframe(tf) ?? String(tf || '').trim();
  if (canon === 'D') return '1D';
  if (canon === 'W') return '1W';
  if (canon === 'M') return '1M';
  if (/^\d+$/.test(canon)) {
    const mins = parseInt(canon, 10);
    if (mins >= 43200 && mins % 43200 === 0) return `${mins / 43200}M`;
    if (mins >= 10080 && mins % 10080 === 0) return `${mins / 10080}W`;
    if (mins >= 1440 && mins % 1440 === 0) return `${mins / 1440}D`;
    if (mins >= 60 && mins % 60 === 0) return `${mins / 60}h`;
    return `${mins}m`;
  }
  return canon || '5m';
}

export function loadCustomTimeframes(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      const canon = normalizeCustomTimeframe(String(item ?? ''));
      if (!canon || BUILTIN_SET.has(canon) || seen.has(canon)) continue;
      seen.add(canon);
      out.push(canon);
    }
    return out.sort((a, b) => parseTimeframeToMs(a) - parseTimeframeToMs(b));
  } catch {
    return [];
  }
}

export function saveCustomTimeframes(list: readonly string[]): void {
  try {
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const item of list) {
      const canon = normalizeCustomTimeframe(item);
      if (!canon || BUILTIN_SET.has(canon) || seen.has(canon)) continue;
      seen.add(canon);
      clean.push(canon);
    }
    clean.sort((a, b) => parseTimeframeToMs(a) - parseTimeframeToMs(b));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    notifySyncedStorageChange(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface MenuSurfaceLike {
  list?: HTMLElement;
}

interface DropdownMenuLike {
  setItems: (items: unknown[]) => void;
  close?: () => void;
  root?: MenuSurfaceLike;
}

interface TopbarLike {
  opts?: { timeframes?: string[] };
  tfMenu?: DropdownMenuLike;
  tfItems?: () => unknown[];
}

interface WorkspaceInternalLike {
  opts?: { timeframes?: string[] };
  topbar?: TopbarLike;
  tfFavs?: string[];
  setActiveTimeframe?: (tf: string) => void;
  setTimeframeFavorite?: (tf: string, on: boolean) => void;
}

const UNIT_OPTIONS: Array<{ id: CustomTfUnit; labelZh: string; labelEn: string }> = [
  { id: 'min', labelZh: '分', labelEn: 'm' },
  { id: 'h', labelZh: '时', labelEn: 'h' },
  { id: 'D', labelZh: '天', labelEn: 'D' },
  { id: 'W', labelZh: '周', labelEn: 'W' },
  { id: 'M', labelZh: '月', labelEn: 'M' },
];

export function wireCustomTimeframeMenu(ws: VelaWorkspace): () => void {
  const wsAny = ws as unknown as WorkspaceInternalLike;
  const topbar = wsAny.topbar;
  const tfMenu = topbar?.tfMenu;
  if (!tfMenu || typeof tfMenu.setItems !== 'function') {
    return () => {};
  }

  let customList = loadCustomTimeframes();
  let draftInput = '';
  let draftUnit: CustomTfUnit = 'h';
  let errorText = '';
  let disposed = false;

  const origSetItems = tfMenu.setItems.bind(tfMenu);

  const stopMenuEvent = (e: Event) => {
    e.stopPropagation();
  };

  const applyTimeframesToWorkspace = () => {
    if (disposed) return;
    const merged = [...BUILTIN_TIMEFRAMES, ...customList];
    if (wsAny.opts) wsAny.opts.timeframes = merged;
    if (topbar?.opts) topbar.opts.timeframes = merged;
    if (typeof topbar?.tfItems === 'function') {
      tfMenu.setItems(topbar.tfItems());
    }
  };

  const removeCustomTf = (tf: string) => {
    customList = customList.filter((item) => item !== tf);
    saveCustomTimeframes(customList);
    if (Array.isArray(wsAny.tfFavs) && wsAny.tfFavs.includes(tf)) {
      wsAny.setTimeframeFavorite?.(tf, false);
    }
    applyTimeframesToWorkspace();
  };

  const submitCustomTf = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      errorText = t('请输入周期数值', 'Enter a timeframe value');
      enhanceMenuDom();
      return;
    }

    let canon: string | null = null;
    if (/^\d+$/.test(trimmed)) {
      canon = toCanonicalTimeframe(parseInt(trimmed, 10), draftUnit);
    } else {
      canon = normalizeCustomTimeframe(trimmed);
    }

    if (!canon) {
      errorText = t('格式或范围无效（如 3 / 2h / 8h）', 'Invalid format or range (e.g. 3 / 2h / 8h)');
      enhanceMenuDom();
      return;
    }

    errorText = '';
    draftInput = '';

    if (BUILTIN_SET.has(canon) || customList.includes(canon)) {
      wsAny.setActiveTimeframe?.(canon);
      tfMenu.close?.();
      return;
    }

    customList = [...customList, canon].sort(
      (a, b) => parseTimeframeToMs(a) - parseTimeframeToMs(b)
    );
    saveCustomTimeframes(customList);
    applyTimeframesToWorkspace();
    wsAny.setActiveTimeframe?.(canon);
    tfMenu.close?.();
  };

  const enhanceMenuDom = () => {
    if (disposed) return;
    const list = tfMenu.root?.list;
    if (!list) return;

    list.style.minWidth = '226px';

    // Remove previously injected non-item nodes in case enhanceMenuDom is re-called inline
    list
      .querySelectorAll('.gz-custom-tf-heading, .gz-custom-tf-footer')
      .forEach((n) => n.remove());

    const customSet = new Set(customList);
    const items = Array.from(list.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.dataset.veiId)
    );

    let insertedHeading = false;
    for (const li of items) {
      const id = li.dataset.veiId || '';
      if (!customSet.has(id)) continue;

      if (!insertedHeading) {
        insertedHeading = true;
        const heading = list.ownerDocument.createElement('li');
        heading.className = 'gz-custom-tf-heading';
        heading.setAttribute('role', 'presentation');
        heading.textContent = t('自定义周期', 'Custom Timeframes');
        list.insertBefore(heading, li);
      }

      li.classList.add('gz-custom-tf-row');
      if (!li.querySelector('.gz-custom-tf-del')) {
        const del = list.ownerDocument.createElement('button');
        del.type = 'button';
        del.className = 'gz-custom-tf-del';
        del.title = t('删除自定义周期', 'Remove custom timeframe');
        del.setAttribute('aria-label', `${t('删除自定义周期', 'Remove custom timeframe')} ${formatTimeframeShort(id)}`);
        del.textContent = '×';
        const onDeleteClick = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
          removeCustomTf(id);
        };
        del.addEventListener('pointerdown', stopMenuEvent);
        del.addEventListener('mousedown', stopMenuEvent);
        del.addEventListener('click', onDeleteClick);
        li.appendChild(del);
      }
    }

    // Build bottom "+ 自定义周期" creator footer
    const doc = list.ownerDocument;
    const footer = doc.createElement('li');
    footer.className = 'gz-custom-tf-footer';
    footer.setAttribute('role', 'presentation');

    for (const evtName of [
      'pointerdown',
      'mousedown',
      'mouseup',
      'click',
      'keydown',
      'keyup',
      'keypress',
      'focusin',
    ] as const) {
      footer.addEventListener(evtName, stopMenuEvent);
    }

    const title = doc.createElement('div');
    title.className = 'gz-custom-tf-title';
    title.textContent = t('+ 自定义周期', '+ Custom Timeframe');
    footer.appendChild(title);

    const formRow = doc.createElement('div');
    formRow.className = 'gz-custom-tf-row-form';

    const input = doc.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'gz-custom-tf-input';
    input.placeholder = t('如 3 或 8h', 'e.g. 3 or 8h');
    input.value = draftInput;
    input.setAttribute('aria-label', t('自定义周期数值', 'Custom timeframe value'));
    input.addEventListener('input', () => {
      draftInput = input.value;
      if (errorText) {
        errorText = '';
        const errEl = footer.querySelector('.gz-custom-tf-err');
        if (errEl) errEl.textContent = '';
      }
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCustomTf(input.value);
      }
    });

    const addBtn = doc.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'gz-custom-tf-add';
    addBtn.textContent = t('添加', 'Add');
    addBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      submitCustomTf(input.value);
    });

    formRow.appendChild(input);
    formRow.appendChild(addBtn);
    footer.appendChild(formRow);

    const unitsRow = doc.createElement('div');
    unitsRow.className = 'gz-custom-tf-units';
    unitsRow.setAttribute('role', 'group');
    unitsRow.setAttribute('aria-label', t('自定义周期单位', 'Custom timeframe unit'));

    for (const u of UNIT_OPTIONS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `gz-custom-tf-unit-btn${draftUnit === u.id ? ' active' : ''}`;
      btn.textContent = t(u.labelZh, u.labelEn);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        draftUnit = u.id;
        unitsRow.querySelectorAll('.gz-custom-tf-unit-btn').forEach((el) => {
          el.classList.remove('active');
        });
        btn.classList.add('active');
        input.focus();
      });
      unitsRow.appendChild(btn);
    }
    footer.appendChild(unitsRow);

    if (errorText) {
      const err = doc.createElement('div');
      err.className = 'gz-custom-tf-err';
      err.textContent = errorText;
      footer.appendChild(err);
    }

    list.appendChild(footer);
  };

  tfMenu.setItems = (items: unknown[]) => {
    origSetItems(items);
    enhanceMenuDom();
  };

  applyTimeframesToWorkspace();

  return () => {
    disposed = true;
    tfMenu.setItems = origSetItems;
  };
}
