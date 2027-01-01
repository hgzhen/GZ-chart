import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import {
  deletePersonalIndicator,
  loadPersonalIndicators,
  renamePersonalIndicator,
  subscribePersonalIndicators,
  type PersonalIndicatorItem,
} from './personalIndicatorsStore';
import { addPersonalIndicatorToActiveChart } from './pinePersistence';
import { t, tf } from '../i18n';

export type IndicatorPickerTab = 'all' | 'personal' | 'builtin';

export interface IndicatorPickerFolderCallbacks {
  onEditPersonal: (item: PersonalIndicatorItem) => void;
  onNewPersonal: () => void;
  onNotify?: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

interface VelaIndicatorPickerRuntime {
  dialog?: { el?: HTMLElement };
  list?: HTMLElement;
  search?: HTMLInputElement;
  isOpen?: boolean;
  open?: () => void;
  sync?: () => void;
  close?: () => void;
  refresh?: () => void;
}

const MOUNTED_FLAG = '__gzPersonalFolderMounted';

/**
 * Enhances Vela's built-in topbar IndicatorPicker dialog with:
 * 1) Filter tabs (`全部` / `个人指标夹 (N)` / `内置`)
 * 2) A pinned «个人指标夹» section allowing 1-click add-to-chart,
 *    inline rename, 2-step delete confirmation, edit-in-Pine-Editor, and `+ 新建脚本`.
 */
export function installIndicatorPickerPersonalFolder(
  ws: VelaWorkspace,
  callbacks: IndicatorPickerFolderCallbacks
): () => void {
  const picker = (
    ws as unknown as { indicatorPicker?: VelaIndicatorPickerRuntime | null }
  ).indicatorPicker;
  if (!picker || !picker.list || !picker.search || !picker.refresh) {
    return () => {};
  }
  if ((picker as Record<string, unknown>)[MOUNTED_FLAG]) {
    return () => {};
  }
  (picker as Record<string, unknown>)[MOUNTED_FLAG] = true;

  const listEl = picker.list;
  const searchEl = picker.search;
  const searchRowEl = searchEl.closest('.vela-ip-searchrow') as HTMLElement | null;
  const bodyEl = searchRowEl?.parentElement ?? listEl.parentElement;
  const doc = listEl.ownerDocument;

  let activeTab: IndicatorPickerTab = 'all';
  let renamingId: string | null = null;
  let confirmDeleteId: string | null = null;
  let confirmTimer: number | null = null;
  let busyAddId: string | null = null;
  let inlineError: string | null = null;

  const clearConfirmDelete = () => {
    confirmDeleteId = null;
    if (confirmTimer !== null) {
      window.clearTimeout(confirmTimer);
      confirmTimer = null;
    }
  };

  // Mount filter tab bar cleanly between search row and list
  const tabsBar = doc.createElement('div');
  tabsBar.className = 'gz-ip-tabs';
  tabsBar.setAttribute('role', 'tablist');

  const tabDefs: Array<{ id: IndicatorPickerTab; labelZh: string; labelEn: string }> = [
    { id: 'all', labelZh: '全部', labelEn: 'All' },
    { id: 'personal', labelZh: '个人指标夹', labelEn: 'My Scripts' },
    { id: 'builtin', labelZh: '内置', labelEn: 'Built-in' },
  ];

  const tabButtons = new Map<IndicatorPickerTab, HTMLButtonElement>();
  for (const def of tabDefs) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'gz-ip-tab';
    btn.dataset.tab = def.id;
    btn.textContent = t(def.labelZh, def.labelEn);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      activeTab = def.id;
      renamingId = null;
      clearConfirmDelete();
      inlineError = null;
      picker.refresh?.();
    });
    tabButtons.set(def.id, btn);
    tabsBar.appendChild(btn);
  }

  if (searchRowEl) {
    searchRowEl.insertAdjacentElement('afterend', tabsBar);
  } else if (bodyEl) {
    bodyEl.insertBefore(tabsBar, listEl);
  }

  const updateTabsUi = (personalCount: number) => {
    for (const [id, btn] of tabButtons) {
      btn.classList.toggle('is-active', activeTab === id);
      if (id === 'all') btn.textContent = t('全部', 'All');
      else if (id === 'builtin') btn.textContent = t('内置', 'Built-in');
      else if (id === 'personal') btn.textContent = `${t('个人指标夹', 'My Scripts')} (${personalCount})`;
    }
  };

  const buildPersonalSection = (
    allItems: PersonalIndicatorItem[],
    matchedItems: PersonalIndicatorItem[],
    queryText: string
  ): HTMLElement => {
    const section = doc.createElement('div');
    section.className = 'gz-ip-personal-section';

    const header = doc.createElement('div');
    header.className = 'gz-ip-section-head';

    const title = doc.createElement('span');
    title.className = 'gz-ip-section-title';
    title.textContent = `${t('个人指标夹', 'My Scripts')} (${matchedItems.length})`;

    const newBtn = doc.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'gz-ip-new-btn';
    newBtn.textContent = t('+ 新建脚本', '+ New Script');
    newBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      renamingId = null;
      clearConfirmDelete();
      picker.close?.();
      callbacks.onNewPersonal();
    });

    header.append(title, newBtn);
    section.appendChild(header);

    if (inlineError) {
      const errEl = doc.createElement('div');
      errEl.className = 'gz-ip-inline-err';
      errEl.textContent = inlineError;
      section.appendChild(errEl);
    }

    if (matchedItems.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'gz-ip-personal-empty';
      empty.textContent = allItems.length
        ? tf('个人指标夹中无匹配「{q}」的脚本', 'No saved scripts match "{q}"', { q: queryText })
        : t(
            '暂无个人脚本 — 点击右上角「+ 新建脚本」或在 Pine 编辑器点击「保存到个人指标夹」',
            'No saved scripts yet — click "+ New Script" or save from the Pine Editor'
          );
      section.appendChild(empty);
      return section;
    }

    for (const item of matchedItems) {
      const row = doc.createElement('div');
      row.className = 'gz-ip-row';
      row.dataset.personalId = item.id;
      if (busyAddId === item.id) {
        row.classList.add('is-busy');
      }

      if (renamingId === item.id) {
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'gz-ip-rename-input';
        input.value = item.name;
        input.setAttribute('aria-label', t('重命名个人指标', 'Rename saved script'));

        const commitRename = () => {
          const val = input.value.trim();
          renamingId = null;
          if (val && val !== item.name) {
            renamePersonalIndicator(item.id, val);
          }
          picker.refresh?.();
        };

        input.addEventListener('click', (e) => e.stopPropagation());
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commitRename();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            renamingId = null;
            picker.refresh?.();
          }
        });
        input.addEventListener('blur', () => {
          if (renamingId === item.id) {
            commitRename();
          }
        });

        row.appendChild(input);
        queueMicrotask(() => {
          input.focus();
          input.select();
        });
      } else {
        const nameWrap = doc.createElement('div');
        nameWrap.className = 'gz-ip-name-wrap';

        const nameEl = doc.createElement('span');
        nameEl.className = 'gz-ip-name';
        nameEl.textContent = item.name;
        nameEl.title = `${t('点击添加到图表：', 'Click to add to chart: ')}${item.name}`;

        const badge = doc.createElement('span');
        badge.className = 'vela-ip-badge gz-ip-pine-badge';
        badge.textContent = busyAddId === item.id ? t('添加中...', 'Adding...') : 'Pine';

        nameWrap.append(nameEl, badge);

        const actions = doc.createElement('div');
        actions.className = 'gz-ip-actions';

        const editBtn = doc.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'gz-ip-act-btn';
        editBtn.title = t('在 Pine 编辑器中编辑', 'Edit in Pine Editor');
        editBtn.textContent = t('编辑', 'Edit');
        editBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          renamingId = null;
          clearConfirmDelete();
          picker.close?.();
          callbacks.onEditPersonal(item);
        });

        const renameBtn = doc.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'gz-ip-act-btn';
        renameBtn.title = t('重命名', 'Rename');
        renameBtn.textContent = t('重命名', 'Rename');
        renameBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          clearConfirmDelete();
          renamingId = item.id;
          picker.refresh?.();
        });

        const delBtn = doc.createElement('button');
        delBtn.type = 'button';
        const isConfirming = confirmDeleteId === item.id;
        delBtn.className = `gz-ip-act-btn gz-ip-del-btn${isConfirming ? ' is-confirming' : ''}`;
        delBtn.title = isConfirming ? t('再次点击确认删除', 'Click again to confirm delete') : t('删除', 'Delete');
        delBtn.textContent = isConfirming ? t('确认删除', 'Confirm') : t('删除', 'Delete');
        delBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (confirmDeleteId === item.id) {
            clearConfirmDelete();
            deletePersonalIndicator(item.id);
            callbacks.onNotify?.(tf('已删除个人指标「{name}」', 'Deleted saved script "{name}"', { name: item.name }), 'info');
            picker.refresh?.();
          } else {
            clearConfirmDelete();
            confirmDeleteId = item.id;
            confirmTimer = window.setTimeout(() => {
              confirmDeleteId = null;
              confirmTimer = null;
              if (picker.isOpen) picker.refresh?.();
            }, 3500);
            picker.refresh?.();
          }
        });

        actions.append(editBtn, renameBtn, delBtn);
        row.append(nameWrap, actions);

        row.addEventListener('click', (e) => {
          if ((e.target as HTMLElement | null)?.closest('.gz-ip-actions')) return;
          e.stopPropagation();
          if (busyAddId) return;
          inlineError = null;
          busyAddId = item.id;
          picker.refresh?.();
          void addPersonalIndicatorToActiveChart(ws, item).then((res) => {
            busyAddId = null;
            if (!res.ok) {
              inlineError = tf('「{name}」加载失败：{err}', 'Failed to load "{name}": {err}', {
                name: item.name,
                err: res.error || t('编译错误', 'compile error'),
              });
              callbacks.onNotify?.(inlineError, 'error');
            } else {
              callbacks.onNotify?.(tf('已将「{name}」添加到图表', 'Added "{name}" to chart', { name: item.name }), 'success');
            }
            if (picker.isOpen) picker.refresh?.();
          });
        });
      }

      section.appendChild(row);
    }

    return section;
  };

  const origRefresh = picker.refresh.bind(picker);
  picker.refresh = () => {
    const prevScroll = listEl.scrollTop;
    origRefresh();

    const rawQuery = searchEl.value.trim();
    const qLower = rawQuery.toLowerCase();
    const allItems = loadPersonalIndicators();
    const matchedItems = qLower
      ? allItems.filter(
          (it) =>
            it.name.toLowerCase().includes(qLower) ||
            it.source.toLowerCase().includes(qLower)
        )
      : allItems;

    updateTabsUi(allItems.length);

    if (activeTab === 'builtin') {
      listEl.scrollTop = prevScroll;
      return;
    }

    const section = buildPersonalSection(allItems, matchedItems, rawQuery);

    if (activeTab === 'personal') {
      listEl.replaceChildren(section);
      listEl.scrollTop = 0;
      return;
    }

    // activeTab === 'all': place Personal Folder right after `.vela-ip-oncard` (or at top)
    const emptyEl = listEl.querySelector(':scope > .vela-ip-empty');
    if (emptyEl && (matchedItems.length > 0 || !rawQuery)) {
      emptyEl.remove();
    }
    const onCard = listEl.querySelector(':scope > .vela-ip-oncard');
    if (onCard) {
      onCard.insertAdjacentElement('afterend', section);
    } else {
      listEl.insertBefore(section, listEl.firstChild);
    }
    listEl.scrollTop = prevScroll;
  };

  // Reset transient rename/confirm/error state whenever dialog opens
  const origOpen = picker.open?.bind(picker) as (() => void) | undefined;
  if (origOpen) {
    (picker as unknown as { open: () => void }).open = () => {
      renamingId = null;
      clearConfirmDelete();
      inlineError = null;
      origOpen();
    };
  }

  const unsubStore = subscribePersonalIndicators(() => {
    if (picker.isOpen) picker.refresh?.();
  });

  return () => {
    unsubStore();
    clearConfirmDelete();
    tabsBar.remove();
  };
}
