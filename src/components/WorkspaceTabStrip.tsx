import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CalendarClock,
  CandlestickChart,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  FolderKanban,
  Layers,
  Moon,
  Pencil,
  Plus,
  Rewind,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';

export interface WorkspaceTab {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
}

interface WorkspaceTabStripProps {
  authSlot?: ReactNode;
  tabs: WorkspaceTab[];
  activeTabId: string;
  collapsed: boolean;
  theme: 'dark' | 'light';
  isFootprint: boolean;
  showDom: boolean;
  replayOpen: boolean;
  paperOpen: boolean;
  paperPositionCount?: number;
  paperUnrealizedPnl?: number;
  historicalActive?: boolean;
  onSelectTab: (id: string) => void;
  onAddTab: (customName?: string) => void;
  onRenameTab: (id: string, name: string) => void;
  onCloseTab: (id: string) => void;
  onToggleCollapse: () => void;
  onToggleTheme: () => void;
  onToggleFootprint: () => void;
  onToggleDom: () => void;
  onToggleReplay: () => void;
  onTogglePaper: () => void;
  onOpenGoToTime: () => void;
  onOpenSettings: () => void;
  onOpenAskAi: () => void;
}

function formatTfLabel(tf: string): string {
  if (/^\d+$/.test(tf)) {
    const n = Number(tf);
    if (n >= 60 && n % 60 === 0) return `${n / 60}h`;
    return `${n}m`;
  }
  return tf;
}

function formatSymbolShort(symbol: string): string {
  const s = String(symbol || '').trim();
  const idx = s.indexOf(':');
  return idx !== -1 ? s.slice(idx + 1) : s;
}

export function WorkspaceTabStrip({
  authSlot,
  tabs,
  activeTabId,
  collapsed,
  theme,
  isFootprint,
  showDom,
  replayOpen,
  paperOpen,
  paperPositionCount = 0,
  paperUnrealizedPnl = 0,
  historicalActive = false,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onCloseTab,
  onToggleCollapse,
  onToggleTheme,
  onToggleFootprint,
  onToggleDom,
  onToggleReplay,
  onTogglePaper,
  onOpenGoToTime,
  onOpenSettings,
  onOpenAskAi,
}: WorkspaceTabStripProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const menuRootRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const clickCloseTimerRef = useRef<number | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  const clearPendingCloseTimer = () => {
    if (clickCloseTimerRef.current !== null) {
      window.clearTimeout(clickCloseTimerRef.current);
      clickCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (clickCloseTimerRef.current !== null) {
        window.clearTimeout(clickCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      clearPendingCloseTimer();
      setEditingId(null);
      setEditingName('');
      setConfirmDeleteId(null);
      setCreating(false);
      setNewName('');
    }
  }, [menuOpen]);

  useEffect(() => {
    if (editingId) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [editingId]);

  useEffect(() => {
    if (creating) {
      window.setTimeout(() => {
        createInputRef.current?.focus();
      }, 0);
    }
  }, [creating]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && menuRootRef.current && !menuRootRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editingId) {
        e.stopPropagation();
        setEditingId(null);
        setEditingName('');
        return;
      }
      if (creating) {
        e.stopPropagation();
        setCreating(false);
        setNewName('');
        return;
      }
      if (confirmDeleteId) {
        e.stopPropagation();
        setConfirmDeleteId(null);
        return;
      }
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, editingId, creating, confirmDeleteId]);

  const startRename = (tab: WorkspaceTab) => {
    clearPendingCloseTimer();
    setConfirmDeleteId(null);
    setCreating(false);
    setEditingId(tab.id);
    setEditingName(tab.name);
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = editingName.trim().slice(0, 32);
    if (trimmed) {
      onRenameTab(editingId, trimmed);
    }
    setEditingId(null);
    setEditingName('');
  };

  const commitCreate = () => {
    onAddTab(newName);
    setCreating(false);
    setNewName('');
    setMenuOpen(false);
  };

  if (collapsed) {
    return (
      <div className="of-ws-strip-collapsed-bar">
        {authSlot}
        <button
          type="button"
          className="of-ws-trigger"
          style={{ background: 'var(--of-surface)', borderColor: 'var(--of-border)' }}
          onClick={onToggleCollapse}
          title="展开顶部工具栏"
        >
          <ChevronDown size={14} />
          <span className="of-ws-trigger-name">{activeTab?.name || '工作区'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="of-ws-strip" aria-label="顶部工作区栏">
      <div className="of-ws-strip-left">
        {authSlot}

        <div className="of-ws-menu" ref={menuRootRef}>
          <button
            type="button"
            className={`of-ws-trigger ${menuOpen ? 'open' : ''}`}
            data-testid="ws-menu-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={
              activeTab
                ? `${activeTab.name} · ${activeTab.symbol} ${formatTfLabel(activeTab.timeframe)}（共 ${tabs.length} 个工作区，点击切换或管理）`
                : '全部工作区'
            }
            onClick={() => setMenuOpen((v) => !v)}
          >
            <FolderKanban size={14} style={{ flexShrink: 0 }} />
            <span className="of-ws-trigger-name">{activeTab?.name || '工作区'}</span>
            {activeTab && (
              <>
                <span className="of-ws-trigger-sep">·</span>
                <span className="of-ws-trigger-meta">
                  {formatSymbolShort(activeTab.symbol)} {formatTfLabel(activeTab.timeframe)}
                </span>
              </>
            )}
            <span className="of-ws-trigger-count">({tabs.length})</span>
            <ChevronDown
              size={12}
              className={`of-ws-trigger-caret ${menuOpen ? 'open' : ''}`}
            />
          </button>

          {menuOpen && (
            <div
              className="of-ws-dropdown"
              role="menu"
              aria-label="全部工作区"
              data-testid="ws-menu-dropdown"
            >
              <div className="of-ws-dd-header">
                <span className="of-ws-dd-title">全部工作区</span>
                <span className="of-ws-dd-count">{tabs.length} 个</span>
              </div>

              <div className="of-ws-dd-list" data-testid="ws-menu-list">
                {tabs.map((tab) => {
                  const isActive = tab.id === activeTabId;
                  const isEditing = editingId === tab.id;
                  const isConfirmDelete = confirmDeleteId === tab.id;

                  if (isEditing) {
                    return (
                      <form
                        key={tab.id}
                        className="of-ws-dd-inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRename();
                        }}
                      >
                        <input
                          ref={renameInputRef}
                          type="text"
                          className="of-ws-dd-input"
                          data-testid="ws-rename-input"
                          maxLength={32}
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          placeholder="输入工作区名称"
                        />
                        <button
                          type="submit"
                          className="of-ws-dd-action-btn confirm"
                          data-testid="ws-rename-save"
                          title="保存名称"
                        >
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className="of-ws-dd-action-btn"
                          data-testid="ws-rename-cancel"
                          title="取消"
                          onClick={() => {
                            setEditingId(null);
                            setEditingName('');
                          }}
                        >
                          <X size={13} />
                        </button>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={tab.id}
                      role="menuitem"
                      className={`of-ws-dd-item ${isActive ? 'active' : ''}`}
                      data-testid={`ws-item-${tab.id}`}
                    >
                      <button
                        type="button"
                        className="of-ws-dd-item-main"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onSelectTab(tab.id);
                          clearPendingCloseTimer();
                          clickCloseTimerRef.current = window.setTimeout(() => {
                            clickCloseTimerRef.current = null;
                            setMenuOpen(false);
                          }, 220);
                        }}
                        onDoubleClick={(e) => {
                          e.preventDefault();
                          startRename(tab);
                        }}
                        title={`${tab.name} (${tab.symbol} ${formatTfLabel(tab.timeframe)}) · 双击重命名`}
                      >
                        <span className="of-ws-dd-check">
                          {isActive ? <Check size={13} /> : null}
                        </span>
                        <span className="of-ws-dd-item-text">
                          <span className="of-ws-dd-name">{tab.name}</span>
                          <span className="of-ws-dd-sub">
                            {formatSymbolShort(tab.symbol)} · {formatTfLabel(tab.timeframe)}
                          </span>
                        </span>
                      </button>

                      <div
                        className="of-ws-dd-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isConfirmDelete ? (
                          <div className="of-ws-dd-confirm">
                            <button
                              type="button"
                              className="of-ws-dd-confirm-btn danger"
                              data-testid={`ws-delete-confirm-${tab.id}`}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onCloseTab(tab.id);
                              }}
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              className="of-ws-dd-confirm-btn"
                              data-testid={`ws-delete-cancel-${tab.id}`}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="of-ws-dd-action-btn"
                              data-testid={`ws-rename-btn-${tab.id}`}
                              title="重命名工作区"
                              onClick={() => startRename(tab)}
                            >
                              <Pencil size={12} />
                            </button>
                            {tabs.length > 1 && (
                              <button
                                type="button"
                                className="of-ws-dd-action-btn danger"
                                data-testid={`ws-delete-btn-${tab.id}`}
                                title="删除工作区"
                                onClick={() => {
                                  setEditingId(null);
                                  setCreating(false);
                                  setConfirmDeleteId(tab.id);
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="of-ws-dd-footer">
                {!creating ? (
                  <button
                    type="button"
                    className="of-ws-dd-add-btn"
                    data-testid="ws-menu-add-btn"
                    onClick={() => {
                      setEditingId(null);
                      setConfirmDeleteId(null);
                      setCreating(true);
                    }}
                  >
                    <Plus size={13} />
                    <span>新建工作区</span>
                  </button>
                ) : (
                  <form
                    className="of-ws-dd-create-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitCreate();
                    }}
                  >
                    <div className="of-ws-dd-create-row">
                      <input
                        ref={createInputRef}
                        type="text"
                        className="of-ws-dd-input"
                        data-testid="ws-create-input"
                        maxLength={32}
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="输入名称（留空回车默认新建）"
                      />
                      <button
                        type="submit"
                        className="of-ws-dd-confirm-btn primary"
                        data-testid="ws-create-submit"
                      >
                        创建
                      </button>
                      <button
                        type="button"
                        className="of-ws-dd-confirm-btn"
                        data-testid="ws-create-cancel"
                        onClick={() => {
                          setCreating(false);
                          setNewName('');
                        }}
                      >
                        取消
                      </button>
                    </div>
                    {activeTab && (
                      <div className="of-ws-dd-create-hint">
                        将沿用当前品种与周期：{formatSymbolShort(activeTab.symbol)}{' '}
                        {formatTfLabel(activeTab.timeframe)}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="of-ws-strip-right">
        <button
          className={`of-chip ${isFootprint ? 'active' : ''}`}
          onClick={onToggleFootprint}
          title="一键切换足迹图 (Footprint) / K线"
        >
          <Layers size={12} />
          <span>{isFootprint ? '足迹图 ✓' : '足迹图'}</span>
        </button>

        <button
          className={`of-chip ${showDom ? 'active' : ''}`}
          onClick={onToggleDom}
          title="盘口梯子 (DOM Price Ladder)"
        >
          <Columns2 size={12} />
          <span>DOM 盘口</span>
        </button>

        <button
          className={`of-chip ${replayOpen ? 'active' : ''}`}
          onClick={onToggleReplay}
          title="K线回放与模拟交易验证系统"
        >
          <Rewind size={12} />
          <span>{replayOpen ? '回放 ✓' : '回放'}</span>
        </button>

        <button
          type="button"
          data-testid="ws-paper-trade-btn"
          className={`of-chip of-pt-top-chip ${paperOpen && !replayOpen ? 'active' : ''} ${
            paperPositionCount > 0 ? (paperUnrealizedPnl >= 0 ? 'has-pos-up' : 'has-pos-down') : ''
          }`}
          onClick={onTogglePaper}
          title="虚拟账户实时模拟交易面板（支持多品种后台撮合、杠杆与滑点设置）"
        >
          <CandlestickChart size={12} />
          <span>模拟交易{paperPositionCount > 0 ? ` (${paperPositionCount})` : ''}</span>
        </button>

        <button
          className={`of-chip ${historicalActive ? 'active' : ''}`}
          onClick={onOpenGoToTime}
          title="跳转至指定历史时间 K 线，精确到分钟 (Alt+G)"
        >
          <CalendarClock size={12} />
          <span>跳转时间</span>
        </button>

        <button
          className="of-chip"
          onClick={onOpenSettings}
          title="图表设置与模板 (K线颜色 / 画布 / 模板方案)"
        >
          <Settings size={12} />
          <span>设置</span>
        </button>

        <button className="of-ask-pill" onClick={onOpenAskAi} title="AI 图表助手 (Ctrl+K)">
          <Sparkles size={13} color="#38bdf8" />
          <span>提问</span>
          <span className="of-kbd">Ctrl K</span>
        </button>

        <button
          className="of-ws-icon-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换亮色主题' : '切换暗色主题'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        <button className="of-ws-icon-btn" onClick={onToggleCollapse} title="隐藏顶部工具栏">
          <ChevronUp size={14} />
        </button>
      </div>
    </div>
  );
}
