import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { notifySyncedStorageChange } from './cloudSync';
import { subscribeLocale, t, tf } from '../i18n';

export interface ChartTemplate {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  builtin?: boolean;
  desc?: string;
  preview: {
    bg: string;
    up: string;
    down: string;
  };
  config: Record<string, unknown>;
}

export interface SavedChartStyle {
  mode: 'dark' | 'light';
  config?: Record<string, unknown>;
  templateId?: string;
}

const USER_TEMPLATES_KEY = 'gzchart-chart-templates-v1';
const ACTIVE_STYLE_KEY = 'gzchart-active-style-v1';

function buildStyleConfig(bg: string, up: string, down: string): Record<string, unknown> {
  return {
    layout: { background: bg },
    candles: {
      bodyVisible: true,
      borderVisible: true,
      wickVisible: true,
      upColor: up,
      downColor: down,
      borderUpColor: up,
      borderDownColor: down,
      wickUpColor: up,
      wickDownColor: down,
    },
    bars: {
      upColor: up,
      downColor: down,
    },
  };
}

export const BUILTIN_TEMPLATES: ChartTemplate[] = [
  {
    id: 'gz-dark',
    name: 'GZchart Dark',
    mode: 'dark',
    builtin: true,
    desc: '默认暗黑订单流主题',
    preview: { bg: '#151619', up: '#089981', down: '#f23645' },
    config: buildStyleConfig('#151619', '#089981', '#f23645'),
  },
  {
    id: 'gz-light',
    name: 'GZchart Light',
    mode: 'light',
    builtin: true,
    desc: '高对比度亮色主题',
    preview: { bg: '#ffffff', up: '#067765', down: '#c22b37' },
    config: buildStyleConfig('#ffffff', '#067765', '#c22b37'),
  },
  {
    id: 'cn-red-up',
    name: '红涨绿跌 (暗色)',
    mode: 'dark',
    builtin: true,
    desc: '红涨绿跌习惯配色',
    preview: { bg: '#151619', up: '#f23645', down: '#089981' },
    config: buildStyleConfig('#151619', '#f23645', '#089981'),
  },
  {
    id: 'flowsurface',
    name: 'Flowsurface',
    mode: 'dark',
    builtin: true,
    desc: '高对比订单流经典配色',
    preview: { bg: '#111318', up: '#22c55e', down: '#ef4444' },
    config: buildStyleConfig('#111318', '#22c55e', '#ef4444'),
  },
  {
    id: 'nord',
    name: 'Nord',
    mode: 'dark',
    builtin: true,
    desc: '北欧冷色调柔和主题',
    preview: { bg: '#2e3440', up: '#a3be8c', down: '#bf616a' },
    config: buildStyleConfig('#2e3440', '#a3be8c', '#bf616a'),
  },
  {
    id: 'dracula',
    name: 'Dracula',
    mode: 'dark',
    builtin: true,
    desc: '经典高饱和暗色主题',
    preview: { bg: '#282a36', up: '#50fa7b', down: '#ff5555' },
    config: buildStyleConfig('#282a36', '#50fa7b', '#ff5555'),
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    mode: 'dark',
    builtin: true,
    desc: '东京霓虹夜色主题',
    preview: { bg: '#1a1b26', up: '#9ece6a', down: '#f7768e' },
    config: buildStyleConfig('#1a1b26', '#9ece6a', '#f7768e'),
  },
];

function cloneJson<T>(val: T): T {
  try {
    return JSON.parse(JSON.stringify(val)) as T;
  } catch {
    return val;
  }
}

function derivePreview(mode: 'dark' | 'light', config: Record<string, unknown>) {
  const layout = (config.layout ?? {}) as Record<string, unknown>;
  const candles = (config.candles ?? {}) as Record<string, unknown>;
  const fallbackBg = mode === 'dark' ? '#151619' : '#ffffff';
  const fallbackUp = mode === 'dark' ? '#089981' : '#067765';
  const fallbackDown = mode === 'dark' ? '#f23645' : '#c22b37';
  return {
    bg: typeof layout.background === 'string' ? layout.background : fallbackBg,
    up: typeof candles.upColor === 'string' ? candles.upColor : fallbackUp,
    down: typeof candles.downColor === 'string' ? candles.downColor : fallbackDown,
  };
}

export function loadUserTemplates(): ChartTemplate[] {
  try {
    const raw = localStorage.getItem(USER_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChartTemplate =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        (item.mode === 'dark' || item.mode === 'light') &&
        Boolean(item.config) &&
        typeof item.config === 'object'
    );
  } catch {
    return [];
  }
}

function writeUserTemplates(list: ChartTemplate[]): void {
  try {
    localStorage.setItem(USER_TEMPLATES_KEY, JSON.stringify(list));
    notifySyncedStorageChange(USER_TEMPLATES_KEY);
  } catch {
    // ignore storage quota failures
  }
}

export function saveUserTemplate(
  name: string,
  mode: 'dark' | 'light',
  config: Record<string, unknown>
): ChartTemplate {
  const trimmed = name.trim() || `自定义方案 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
  const snapshot = cloneJson(config);
  const preview = derivePreview(mode, snapshot);
  const existing = loadUserTemplates();
  const matchIdx = existing.findIndex((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase());

  if (matchIdx >= 0) {
    const updated: ChartTemplate = {
      ...existing[matchIdx],
      name: trimmed,
      mode,
      preview,
      config: snapshot,
    };
    const next = [...existing];
    next[matchIdx] = updated;
    writeUserTemplates(next);
    return updated;
  }

  const created: ChartTemplate = {
    id: `tpl-${Date.now()}`,
    name: trimmed,
    mode,
    preview,
    config: snapshot,
  };
  writeUserTemplates([created, ...existing]);
  return created;
}

export function deleteUserTemplate(id: string): ChartTemplate[] {
  const next = loadUserTemplates().filter((t) => t.id !== id);
  writeUserTemplates(next);
  const active = loadSavedStyle();
  if (active?.templateId === id) {
    persistActiveStyle({ mode: active.mode, config: active.config });
  }
  return next;
}

export function loadSavedStyle(): SavedChartStyle | null {
  try {
    const raw = localStorage.getItem(ACTIVE_STYLE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedChartStyle> | null;
    if (!parsed || (parsed.mode !== 'dark' && parsed.mode !== 'light')) return null;
    return {
      mode: parsed.mode,
      config: parsed.config && typeof parsed.config === 'object' ? parsed.config : undefined,
      templateId: typeof parsed.templateId === 'string' ? parsed.templateId : undefined,
    };
  } catch {
    return null;
  }
}

export function persistActiveStyle(style: SavedChartStyle): void {
  try {
    localStorage.setItem(ACTIVE_STYLE_KEY, JSON.stringify(style));
    notifySyncedStorageChange(ACTIVE_STYLE_KEY);
  } catch {
    // ignore storage quota failures
  }
}

export function clearActiveTemplateId(): void {
  const current = loadSavedStyle();
  if (current?.templateId) {
    persistActiveStyle({ mode: current.mode, config: current.config });
  }
}

function getVisibleSettingsDialog(): HTMLElement | null {
  const list = Array.from(document.querySelectorAll<HTMLElement>('.vela-dialog--settings'));
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i];
    const pos = el.closest<HTMLElement>('.vela-dialog-positioner');
    if (!el.hidden && (!pos || pos.style.display !== 'none')) {
      return el;
    }
  }
  return null;
}

export function applyTemplateToWorkspace(
  ws: VelaWorkspace,
  tpl: ChartTemplate,
  onSyncTheme: (mode: 'dark' | 'light') => void,
  onBeforeProgrammaticChange?: () => void
): void {
  onBeforeProgrammaticChange?.();

  const openDialog = getVisibleSettingsDialog();
  let activeTabIdx = -1;
  if (openDialog) {
    const tabs = Array.from(openDialog.querySelectorAll<HTMLElement>('.vela-sd-tab'));
    activeTabIdx = tabs.findIndex((t) => t.classList.contains('on'));
  }

  onSyncTheme(tpl.mode);
  ws.setTheme(tpl.mode);

  const cells = typeof ws.cells === 'function' ? ws.cells() : [];
  if (cells.length > 0) {
    for (const cell of cells) {
      cell.chart.renderer.applyConfig(tpl.config);
    }
  } else {
    ws.active?.chart.renderer.applyConfig(tpl.config);
  }

  const resolvedConfig =
    (ws.active?.chart.renderer.getConfig() as unknown as Record<string, unknown> | null) ??
    cloneJson(tpl.config);
  persistActiveStyle({
    mode: tpl.mode,
    config: cloneJson(resolvedConfig),
    templateId: tpl.id,
  });

  if (openDialog) {
    ws.active?.chart.renderer.closeDialogs();
    ws.active?.chart.renderer.openSettings();
    if (activeTabIdx > 0) {
      window.requestAnimationFrame(() => {
        const reopened = getVisibleSettingsDialog();
        if (!reopened) return;
        const tabs = Array.from(reopened.querySelectorAll<HTMLButtonElement>('.vela-sd-tab'));
        tabs[activeTabIdx]?.click();
      });
    }
  }
}

function createTemplateRow(
  tpl: ChartTemplate,
  activeId: string | undefined,
  onApply: () => void,
  onDelete?: () => void
): HTMLDivElement {
  const row = document.createElement('div');
  row.className = `of-sd-tpl-item${tpl.id === activeId ? ' active' : ''}`;

  const swatch = document.createElement('div');
  swatch.className = 'of-sd-tpl-swatch';
  swatch.style.background = tpl.preview.bg;

  const upBar = document.createElement('span');
  upBar.className = 'of-sd-tpl-bar';
  upBar.style.background = tpl.preview.up;

  const downBar = document.createElement('span');
  downBar.className = 'of-sd-tpl-bar of-sd-tpl-bar--down';
  downBar.style.background = tpl.preview.down;

  swatch.append(upBar, downBar);

  const meta = document.createElement('div');
  meta.className = 'of-sd-tpl-meta';

  const title = document.createElement('div');
  title.className = 'of-sd-tpl-name';
  title.textContent = tpl.name;
  meta.appendChild(title);

  if (tpl.desc) {
    const desc = document.createElement('div');
    desc.className = 'of-sd-tpl-desc';
    desc.textContent = tpl.desc;
    meta.appendChild(desc);
  }

  row.append(swatch, meta);

  if (tpl.id === activeId) {
    const check = document.createElement('span');
    check.className = 'of-sd-tpl-check';
    check.textContent = '✓';
    row.appendChild(check);
  }

  if (onDelete) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'of-sd-tpl-del';
    delBtn.title = tf('删除模板 "{name}"', 'Delete template "{name}"', { name: tpl.name });
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onDelete();
    });
    row.appendChild(delBtn);
  }

  row.addEventListener('click', onApply);
  return row;
}

export function mountSettingsTemplatesControl(
  dialogEl: HTMLElement,
  ws: VelaWorkspace,
  getCurrentMode: () => 'dark' | 'light',
  onSyncTheme: (mode: 'dark' | 'light') => void,
  onBeforeProgrammaticChange?: () => void
): void {
  const footer = dialogEl.querySelector<HTMLElement>('[data-slot="dialog-footer"], .vela-dialog-footer');
  if (!footer || footer.dataset.ofTemplatesMounted === '1') return;
  footer.dataset.ofTemplatesMounted = '1';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'vela-sd-btn of-sd-tpl-btn';
  const syncBtnLabel = () => {
    btn.title = t('保存或应用图表配色模板', 'Save or apply chart color templates');
    btn.textContent = `${t('模板', 'Templates')} ▾`;
  };
  syncBtnLabel();
  footer.appendChild(btn);

  let unsubLocale: (() => void) | null = null;
  unsubLocale = subscribeLocale(() => {
    if (!btn.isConnected) {
      unsubLocale?.();
      unsubLocale = null;
      return;
    }
    syncBtnLabel();
    if (menuEl) {
      menuEl.setAttribute('aria-label', t('图表模板方案', 'Chart templates'));
      renderMenuContent(menuEl);
    }
  });

  let menuEl: HTMLDivElement | null = null;
  let statusResetTimer: number | null = null;
  let observer: MutationObserver | null = null;

  const closeMenu = () => {
    if (statusResetTimer !== null) {
      window.clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
    window.removeEventListener('pointerdown', onOutsidePointerDown, true);
    window.removeEventListener('keydown', onEscapeKey, true);
    observer?.disconnect();
    observer = null;
    menuEl?.remove();
    menuEl = null;
    btn.classList.remove('active');
  };

  const onOutsidePointerDown = (e: PointerEvent) => {
    const target = e.target as Node | null;
    if (!target) return;
    if (menuEl?.contains(target) || btn.contains(target)) return;
    closeMenu();
  };

  const onEscapeKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
    btn.focus();
  };

  const positionMenu = (menu: HTMLElement) => {
    const rect = btn.getBoundingClientRect();
    const menuWidth = 288;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(rect.left, vw - menuWidth - 8));
    menu.style.left = `${left}px`;
    menu.style.width = `${menuWidth}px`;
    const spaceAbove = rect.top - 12;
    const spaceBelow = vh - rect.bottom - 12;
    if (spaceAbove >= 220 || spaceAbove >= spaceBelow) {
      menu.style.bottom = `${Math.max(8, vh - rect.top + 6)}px`;
      menu.style.top = 'auto';
      menu.style.maxHeight = `${Math.min(420, Math.max(160, spaceAbove))}px`;
    } else {
      menu.style.top = `${Math.min(vh - 160, rect.bottom + 6)}px`;
      menu.style.bottom = 'auto';
      menu.style.maxHeight = `${Math.min(420, Math.max(160, spaceBelow))}px`;
    }
  };

  const renderMenuContent = (menu: HTMLElement, statusNote?: string) => {
    menu.replaceChildren();

    const header = document.createElement('div');
    header.className = 'of-sd-tpl-header';
    header.textContent = t('图表配色模板', 'Chart Color Templates');
    menu.appendChild(header);

    const saveRow = document.createElement('div');
    saveRow.className = 'of-sd-tpl-save-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'of-sd-tpl-input';
    input.placeholder = t('输入模板名称保存当前配色…', 'Template name to save current style…');
    input.maxLength = 40;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'of-sd-tpl-save-btn';
    saveBtn.textContent = t('保存方案', 'Save');

    const handleSave = () => {
      const cfg = ws.active?.chart.renderer.getConfig() as unknown as Record<string, unknown> | null;
      if (!cfg) return;
      const mode = getCurrentMode();
      const savedTpl = saveUserTemplate(input.value, mode, cfg);
      persistActiveStyle({
        mode,
        config: cloneJson(cfg),
        templateId: savedTpl.id,
      });
      renderMenuContent(menu, tf('已保存「{name}」', 'Saved "{name}"', { name: savedTpl.name }));
    };

    saveBtn.addEventListener('click', handleSave);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      }
    });

    saveRow.append(input, saveBtn);
    menu.appendChild(saveRow);

    if (statusNote) {
      const statusEl = document.createElement('div');
      statusEl.className = 'of-sd-tpl-status';
      statusEl.textContent = statusNote;
      menu.appendChild(statusEl);
      statusResetTimer = window.setTimeout(() => {
        statusEl.remove();
      }, 2200);
    }

    const listWrap = document.createElement('div');
    listWrap.className = 'of-sd-tpl-list';

    const activeId = loadSavedStyle()?.templateId;
    const userList = loadUserTemplates();

    if (userList.length > 0) {
      const userSection = document.createElement('div');
      userSection.className = 'of-sd-tpl-section';
      userSection.textContent = t('我的模板', 'My Templates');
      listWrap.appendChild(userSection);

      for (const tpl of userList) {
        listWrap.appendChild(
          createTemplateRow(
            tpl,
            activeId,
            () => {
              closeMenu();
              applyTemplateToWorkspace(ws, tpl, onSyncTheme, onBeforeProgrammaticChange);
            },
            () => {
              deleteUserTemplate(tpl.id);
              renderMenuContent(menu);
            }
          )
        );
      }
    }

    const builtinSection = document.createElement('div');
    builtinSection.className = 'of-sd-tpl-section';
    builtinSection.textContent = t('预设主题模板', 'Preset Templates');
    listWrap.appendChild(builtinSection);

    for (const tpl of BUILTIN_TEMPLATES) {
      listWrap.appendChild(
        createTemplateRow(tpl, activeId, () => {
          closeMenu();
          applyTemplateToWorkspace(ws, tpl, onSyncTheme, onBeforeProgrammaticChange);
        })
      );
    }

    menu.appendChild(listWrap);
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menuEl) {
      closeMenu();
      return;
    }

    const menu = document.createElement('div');
    menu.className = 'of-sd-tpl-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', t('图表模板方案', 'Chart templates'));
    renderMenuContent(menu);
    document.body.appendChild(menu);
    positionMenu(menu);

    menuEl = menu;
    btn.classList.add('active');

    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    window.addEventListener('keydown', onEscapeKey, true);

    observer = new MutationObserver(() => {
      const pos = dialogEl.closest<HTMLElement>('.vela-dialog-positioner');
      if (!dialogEl.isConnected || dialogEl.hidden || (pos && pos.style.display === 'none')) {
        closeMenu();
      }
    });
    const observeTarget = dialogEl.parentElement ?? document.body;
    observer.observe(observeTarget, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'hidden'],
    });
  });
}
