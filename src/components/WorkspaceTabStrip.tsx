import { useEffect, useState, type ReactNode } from 'react';
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Columns2,
  FolderKanban,
  Layers,
  Moon,
  Plus,
  Rewind,
  Settings,
  Sparkles,
  Sun,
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
  historicalActive?: boolean;
  onSelectTab: (id: string) => void;
  onAddTab: () => void;
  onCloseTab: (id: string) => void;
  onToggleCollapse: () => void;
  onToggleTheme: () => void;
  onToggleFootprint: () => void;
  onToggleDom: () => void;
  onToggleReplay: () => void;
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

export function WorkspaceTabStrip({
  authSlot,
  tabs,
  activeTabId,
  collapsed,
  theme,
  isFootprint,
  showDom,
  replayOpen,
  historicalActive = false,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onToggleCollapse,
  onToggleTheme,
  onToggleFootprint,
  onToggleDom,
  onToggleReplay,
  onOpenGoToTime,
  onOpenSettings,
  onOpenAskAi,
}: WorkspaceTabStripProps) {
  if (collapsed) {
    return (
      <div className="of-ws-strip-collapsed-bar">
        {authSlot}
        <button
          className="of-ws-all-btn"
          style={{ background: 'var(--of-surface)', borderColor: 'var(--of-border)' }}
          onClick={onToggleCollapse}
          title="显示工作区标签"
        >
          <ChevronDown size={14} />
          <span>工作区</span>
        </button>
      </div>
    );
  }

  return (
    <div className="of-ws-strip" role="tablist" aria-label="工作区标签">
      <div className="of-ws-strip-left">
        {authSlot}
        <button className="of-ws-all-btn" title="全部工作区" onClick={() => onSelectTab(tabs[0]?.id)}>
          <FolderKanban size={14} />
          <span>全部工作区</span>
          <ChevronDown size={12} />
        </button>

        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`of-ws-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(tab.id)}
            >
              <span>{tab.name}</span>
              <span className="of-ws-tab-sub">
                {tab.symbol} {formatTfLabel(tab.timeframe)}
              </span>
              {tabs.length > 1 && (
                <span
                  className="of-ws-tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                >
                  <X size={11} />
                </span>
              )}
            </button>
          );
        })}

        <button className="of-ws-icon-btn" title="新建工作区" onClick={onAddTab}>
          <Plus size={14} />
        </button>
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

        <button className="of-ws-icon-btn" onClick={onToggleCollapse} title="隐藏工作区标签">
          <ChevronUp size={14} />
        </button>
      </div>
    </div>
  );
}
