import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type WheelEvent } from 'react';
import { AppWindow, Ban, Copy, ExternalLink, Pencil, Plus, X } from 'lucide-react';
import type { WorkspaceTab } from './WorkspaceTabStrip';
import {
  DEFAULT_SYNC_GROUP_OPTIONS,
  getSyncColorGroupMeta,
  normalizeSyncGroupId,
  SYNC_COLOR_GROUPS,
  type SyncColorGroup,
  type SyncGroupId,
  type SyncGroupOptions,
  type SyncGroupsConfig,
} from '../chart/multiWindowSync';
import { t, tf, useLocale } from '../i18n';
import { DesktopDownloadButton } from './DesktopDownloadButton';

export interface BrowserTabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  hidden?: boolean;
  syncGroupsConfig: SyncGroupsConfig;
  syncPeerCounts: Record<SyncColorGroup, number>;
  onSelectTab: (id: string) => void;
  onAddTab: () => void;
  onRenameTab: (id: string, name: string) => void;
  onCloseTab: (id: string) => void;
  onDuplicateTab: (id: string) => void;
  onOpenTabInNewWindow: (id: string) => void;
  onOpenNewWindow: () => void;
  onSetTabSyncGroup: (tabId: string, group: SyncGroupId) => void;
  onSetSyncOption: (group: SyncColorGroup, key: keyof SyncGroupOptions, value: boolean) => void;
}

const SYNC_TOGGLE_ITEMS: ReadonlyArray<{ key: keyof SyncGroupOptions; labelZh: string; labelEn: string }> = [
  { key: 'crosshair', labelZh: '十字线同步', labelEn: 'Crosshair' },
  { key: 'symbol', labelZh: '品种同步', labelEn: 'Symbol' },
  { key: 'timeframe', labelZh: '周期同步', labelEn: 'Timeframe' },
  { key: 'viewport', labelZh: '时间平移缩放', labelEn: 'Time Range' },
];

interface ContextMenuState {
  tabId: string;
  x: number;
  y: number;
}

function formatTimeframeLabel(tf: string): string {
  const cleaned = tf.trim();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    const mins = Number(cleaned);
    if (mins >= 1440 && mins % 1440 === 0) return `${mins / 1440}D`;
    if (mins >= 60 && mins % 60 === 0) return `${mins / 60}h`;
    return `${mins}m`;
  }
  const upper = cleaned.toUpperCase();
  if (upper === 'D' || upper === '1D') return '1D';
  if (upper === 'W' || upper === '1W') return '1W';
  if (upper === 'M' || upper === '1M') return '1M';
  return upper;
}

function formatTabDisplay(tab: WorkspaceTab): { label: string; autoLabel: string; tooltip: string; isCustom: boolean } {
  const colonIdx = tab.symbol.indexOf(':');
  const shortSymbol = colonIdx >= 0 ? tab.symbol.slice(colonIdx + 1) : tab.symbol;
  const tfLabel = formatTimeframeLabel(tab.timeframe);
  const autoLabel = tfLabel ? `${shortSymbol || 'Chart'} · ${tfLabel}` : shortSymbol || 'Chart';
  const custom = tab.name.trim();
  if (custom.length > 0) {
    return {
      label: custom,
      autoLabel,
      tooltip: `${custom} (${autoLabel}) · ${t('双击重命名', 'Double-click to rename')}`,
      isCustom: true,
    };
  }
  return {
    label: autoLabel,
    autoLabel,
    tooltip: `${autoLabel} · ${t('双击重命名', 'Double-click to rename')}`,
    isCustom: false,
  };
}

export function BrowserTabBar({
  tabs,
  activeTabId,
  hidden = false,
  syncGroupsConfig,
  syncPeerCounts,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onCloseTab,
  onDuplicateTab,
  onOpenTabInNewWindow,
  onOpenNewWindow,
  onSetTabSyncGroup,
  onSetSyncOption,
}: BrowserTabBarProps) {
  useLocale();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    const el = tabElsRef.current.get(activeTabId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activeTabId, tabs.length]);

  useEffect(() => {
    if (!editingId) return;
    const timer = window.setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingId]);

  useEffect(() => {
    if (!ctxMenu) return;
    const closeMenu = () => setCtxMenu(null);
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && ctxMenuRef.current && ctxMenuRef.current.contains(target)) return;
      closeMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu();
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('scroll', closeMenu, true);
    };
  }, [ctxMenu]);

  const startRename = (tab: WorkspaceTab) => {
    skipBlurCommitRef.current = false;
    setCtxMenu(null);
    setEditingId(tab.id);
    setEditingName(tab.name);
  };

  const commitRename = (tabId: string) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const trimmed = editingName.trim().slice(0, 32);
    onRenameTab(tabId, trimmed);
    setEditingId(null);
    setEditingName('');
  };

  const cancelRename = () => {
    skipBlurCommitRef.current = true;
    setEditingId(null);
    setEditingName('');
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };

  const handleTabContextMenu = (e: ReactMouseEvent<HTMLDivElement>, tabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 236;
    const menuHeight = 376;
    const maxX = Math.max(8, window.innerWidth - menuWidth - 8);
    const maxY = Math.max(8, window.innerHeight - menuHeight - 8);
    setCtxMenu({
      tabId,
      x: Math.min(Math.max(8, e.clientX), maxX),
      y: Math.min(Math.max(8, e.clientY), maxY),
    });
  };

  const ctxTab = ctxMenu ? tabs.find((t) => t.id === ctxMenu.tabId) ?? null : null;
  const ctxGroup: SyncGroupId = ctxTab ? normalizeSyncGroupId(ctxTab.syncGroup) : 'none';
  const ctxGroupMeta = ctxGroup !== 'none' ? getSyncColorGroupMeta(ctxGroup) : null;
  const ctxOptions = ctxGroup !== 'none' ? syncGroupsConfig[ctxGroup] : DEFAULT_SYNC_GROUP_OPTIONS;
  const ctxPeerCount = ctxGroup !== 'none' ? (syncPeerCounts[ctxGroup] ?? 0) : 0;

  return (
    <>
      <div
        className={`of-browser-tabbar of-ws-strip${hidden ? ' is-hidden' : ''}`}
        role="tablist"
        aria-label={t('标签页栏', 'Workspace tabs')}
        data-testid="browser-tabbar"
      >
        <div
          ref={scrollRef}
          className="of-browser-tabbar-scroll"
          onWheel={handleWheel}
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const isEditing = editingId === tab.id;
            const tabGroup = normalizeSyncGroupId(tab.syncGroup);
            const groupSuffix =
              tabGroup !== 'none' ? ` · ${getSyncColorGroupMeta(tabGroup).label}联动` : '';
            const { label, tooltip } = formatTabDisplay(tab);
            const canClose = tabs.length > 1;

            return (
              <div
                key={tab.id}
                ref={(node) => {
                  if (node) tabElsRef.current.set(tab.id, node);
                  else tabElsRef.current.delete(tab.id);
                }}
                role="tab"
                tabIndex={isActive ? 0 : -1}
                aria-selected={isActive}
                className={`of-browser-tab${isActive ? ' active' : ''}${isEditing ? ' editing' : ''}`}
                data-testid={`browser-tab-${tab.id}`}
                data-sync-group={tabGroup}
                data-gz-no-drag="1"
                title={isEditing ? undefined : `${tooltip}${groupSuffix}`}
                onClick={() => {
                  if (!isEditing) onSelectTab(tab.id);
                }}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  startRename(tab);
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (isEditing) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTab(tab.id);
                  } else if (e.key === 'F2') {
                    e.preventDefault();
                    startRename(tab);
                  }
                }}
                onMouseDown={(e) => {
                  if (e.button === 1 && canClose) {
                    e.preventDefault();
                  }
                }}
                onAuxClick={(e) => {
                  if (e.button === 1 && canClose) {
                    e.preventDefault();
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }
                }}
                onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
              >
                <span
                  className="of-browser-tab-dot"
                  data-sync-group={tabGroup}
                  aria-hidden="true"
                />

                {isEditing ? (
                  <input
                    ref={renameInputRef}
                    type="text"
                    className="of-browser-tab-input"
                    data-testid="browser-tab-rename-input"
                    maxLength={32}
                    value={editingName}
                    placeholder={t('留空显示品种·周期', 'Blank = Symbol · TF')}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onChange={(e) => setEditingName(e.target.value)}
                    onBlur={() => commitRename(tab.id)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(tab.id);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                  />
                ) : (
                  <span className="of-browser-tab-label">{label}</span>
                )}

                {!isEditing && (
                  <span className="of-browser-tab-actions">
                    <button
                      type="button"
                      className="of-browser-tab-icon-btn of-browser-tab-popout"
                      data-testid={`browser-tab-popout-${tab.id}`}
                      data-gz-no-drag="1"
                      title={t('在独立窗口打开（适配多屏）', 'Open in new window (multi-monitor)')}
                      aria-label={t('在独立窗口打开', 'Open in new window')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenTabInNewWindow(tab.id);
                      }}
                    >
                      <ExternalLink size={11} />
                    </button>
                    {canClose && (
                      <button
                        type="button"
                        className="of-browser-tab-icon-btn of-browser-tab-close"
                        data-testid={`browser-tab-close-${tab.id}`}
                        data-gz-no-drag="1"
                        title={t('关闭标签页', 'Close tab')}
                        aria-label={t('关闭标签页', 'Close tab')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseTab(tab.id);
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="of-browser-tabbar-actions" data-gz-no-drag="1">
          <button
            type="button"
            className="of-browser-tabbar-btn"
            data-testid="tabbar-add-btn"
            data-gz-no-drag="1"
            title={t('新建标签页', 'New tab')}
            aria-label={t('新建标签页', 'New tab')}
            onClick={onAddTab}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="of-browser-tabbar-btn"
            data-testid="tabbar-new-window-btn"
            data-gz-no-drag="1"
            title={t('新建独立窗口（适配多屏幕）', 'New window (multi-monitor)')}
            aria-label={t('新建独立窗口', 'New window')}
            onClick={onOpenNewWindow}
          >
            <AppWindow size={14} />
          </button>
        </div>

        <div className="of-browser-tabbar-drag-spacer" />

        <div className="of-browser-tabbar-right of-ws-strip-right">
          <DesktopDownloadButton />
        </div>
      </div>

      {ctxMenu && ctxTab && (
        <div
          ref={ctxMenuRef}
          className="of-tab-ctx-menu"
          role="menu"
          data-testid="browser-tab-context-menu"
          data-gz-no-drag="1"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            role="menuitem"
            className="of-tab-ctx-item"
            data-testid="tab-ctx-open-window"
            onClick={() => {
              const id = ctxTab.id;
              setCtxMenu(null);
              onOpenTabInNewWindow(id);
            }}
          >
            <ExternalLink size={13} />
            <span>{t('在新窗口中打开', 'Open in New Window')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="of-tab-ctx-item"
            data-testid="tab-ctx-duplicate"
            onClick={() => {
              const id = ctxTab.id;
              setCtxMenu(null);
              onDuplicateTab(id);
            }}
          >
            <Copy size={13} />
            <span>{t('复制标签页', 'Duplicate Tab')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="of-tab-ctx-item"
            data-testid="tab-ctx-rename"
            onClick={() => startRename(ctxTab)}
          >
            <Pencil size={13} />
            <span>{t('重命名', 'Rename')}</span>
          </button>
          <div className="of-tab-ctx-divider" />
          <button
            type="button"
            role="menuitem"
            className="of-tab-ctx-item danger"
            data-testid="tab-ctx-close"
            disabled={tabs.length <= 1}
            onClick={() => {
              if (tabs.length <= 1) return;
              const id = ctxTab.id;
              setCtxMenu(null);
              onCloseTab(id);
            }}
          >
            <X size={13} />
            <span>{t('关闭标签页', 'Close Tab')}</span>
          </button>

          <div className="of-tab-ctx-divider" />

          <div
            className="of-tab-ctx-sync"
            data-testid="tab-ctx-sync-section"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="of-tab-ctx-sync-header">
              <span>{t('多屏联动', 'Window Sync')}</span>
              {ctxGroupMeta ? (
                <span
                  className="of-tab-ctx-sync-badge"
                  data-testid="tab-ctx-sync-status"
                  style={{
                    background: ctxGroupMeta.tint,
                    color: ctxGroupMeta.color,
                  }}
                >
                  {t(ctxGroupMeta.label, ctxGroupMeta.labelEn)} · {tf('{n}窗', '{n} win', { n: Math.max(1, ctxPeerCount) })}
                </span>
              ) : (
                <span className="of-tab-ctx-sync-badge muted" data-testid="tab-ctx-sync-status">
                  {t('未启用', 'Off')}
                </span>
              )}
            </div>

            <div className="of-tab-ctx-sync-colors" role="group" aria-label={t('联动颜色分组', 'Sync color group')}>
              <button
                type="button"
                className={`of-tab-ctx-color-btn none${ctxGroup === 'none' ? ' active' : ''}`}
                data-testid="tab-ctx-sync-group-none"
                title={t('关闭联动', 'Disable sync')}
                aria-label={t('关闭联动', 'Disable sync')}
                onClick={(e) => {
                  e.stopPropagation();
                  onSetTabSyncGroup(ctxTab.id, 'none');
                }}
              >
                <Ban size={13} />
              </button>
              {SYNC_COLOR_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`of-tab-ctx-color-btn${ctxGroup === g.id ? ' active' : ''}`}
                  data-testid={`tab-ctx-sync-group-${g.id}`}
                  title={t(g.label, g.labelEn)}
                  aria-label={t(g.label, g.labelEn)}
                  style={{ ['--sync-color' as string]: g.color }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetTabSyncGroup(ctxTab.id, g.id);
                  }}
                >
                  <span className="of-tab-ctx-color-dot" style={{ background: g.color }} />
                </button>
              ))}
            </div>

            <div className={`of-tab-ctx-sync-toggles${ctxGroup === 'none' ? ' muted' : ''}`}>
              {SYNC_TOGGLE_ITEMS.map(({ key, labelZh, labelEn }) => {
                const checked = Boolean(ctxOptions[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    className="of-tab-ctx-toggle-row"
                    data-testid={`tab-ctx-toggle-${key}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextVal = !checked;
                      if (ctxGroup === 'none') {
                        onSetTabSyncGroup(ctxTab.id, 'blue');
                        onSetSyncOption('blue', key, nextVal);
                      } else {
                        onSetSyncOption(ctxGroup, key, nextVal);
                      }
                    }}
                  >
                    <span className="of-tab-ctx-toggle-label">{t(labelZh, labelEn)}</span>
                    <span
                      className={`of-tab-ctx-switch${checked ? ' on' : ''}`}
                      aria-hidden="true"
                    >
                      <span className="of-tab-ctx-switch-thumb" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
