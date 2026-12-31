import {
  Bell,
  Calendar,
  Code2,
  Compass,
  Filter,
  Layers,
  List,
  SlidersHorizontal,
  TableProperties,
} from 'lucide-react';

export type SidePanelId =
  | 'watchlist'
  | 'screener'
  | 'options'
  | 'calendar'
  | 'pine'
  | 'explore'
  | 'alerts'
  | null;

interface RightRailProps {
  activePanel: SidePanelId;
  showDom: boolean;
  onTogglePanel: (id: Exclude<SidePanelId, null>) => void;
  onToggleDom: () => void;
  onTriggerVelaPanel: (kind: 'objectTree' | 'dataWindow') => void;
}

export function RightRail({
  activePanel,
  showDom,
  onTogglePanel,
  onToggleDom,
  onTriggerVelaPanel,
}: RightRailProps) {
  const items: Array<{ id: Exclude<SidePanelId, null>; label: string; icon: React.ReactNode }> = [
    { id: 'watchlist', label: '自选列表 (Watchlist)', icon: <List size={20} /> },
    { id: 'screener', label: '筛选器 (Screener)', icon: <Filter size={20} /> },
    { id: 'options', label: '期权筛选器 (Options)', icon: <SlidersHorizontal size={20} /> },
    { id: 'calendar', label: '经济日历 (Economic Calendar)', icon: <Calendar size={20} /> },
    { id: 'pine', label: 'Pine 编辑器 (Monkey v6)', icon: <Code2 size={20} /> },
    { id: 'explore', label: '探索 (Explore Orderflow)', icon: <Compass size={20} /> },
  ];

  return (
    <aside className="of-rail" role="toolbar" aria-label="右侧工具栏">
      {items.map((item) => (
        <button
          key={item.id}
          className={`of-rail-btn ${activePanel === item.id ? 'active' : ''}`}
          title={item.label}
          onClick={() => onTogglePanel(item.id)}
        >
          {item.icon}
        </button>
      ))}

      <div className="of-rail-sep" />

      <button
        className={`of-rail-btn ${showDom ? 'active' : ''}`}
        title="盘口梯子 (DOM Price Ladder)"
        onClick={onToggleDom}
      >
        <TableProperties size={20} />
      </button>

      <button
        className={`of-rail-btn ${activePanel === 'alerts' ? 'active' : ''}`}
        data-testid="rail-alerts-btn"
        title="警报中心 (Alerts)"
        onClick={() => onTogglePanel('alerts')}
      >
        <Bell size={20} />
      </button>

      <button
        className="of-rail-btn"
        title="对象树 (Object Tree)"
        onClick={() => onTriggerVelaPanel('objectTree')}
      >
        <Layers size={20} />
      </button>
    </aside>
  );
}
