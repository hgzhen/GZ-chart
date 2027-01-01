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
import { useLocale } from '../i18n';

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
  const { t } = useLocale();
  const items: Array<{ id: Exclude<SidePanelId, null>; label: string; icon: React.ReactNode }> = [
    { id: 'watchlist', label: t('自选列表 (Watchlist)', 'Watchlist'), icon: <List size={20} /> },
    { id: 'screener', label: t('筛选器 (Screener)', 'Screener'), icon: <Filter size={20} /> },
    { id: 'options', label: t('期权筛选器 (Options)', 'Options Screener'), icon: <SlidersHorizontal size={20} /> },
    { id: 'calendar', label: t('经济日历 (Economic Calendar)', 'Economic Calendar'), icon: <Calendar size={20} /> },
    { id: 'pine', label: t('Pine 编辑器 (Monkey v6)', 'Pine Editor'), icon: <Code2 size={20} /> },
    { id: 'explore', label: t('探索 (Explore Orderflow)', 'Explore Orderflow'), icon: <Compass size={20} /> },
  ];

  return (
    <aside className="of-rail" role="toolbar" aria-label={t('右侧工具栏', 'Right toolbar')}>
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
        title={t('盘口梯子 (DOM Price Ladder)', 'DOM Price Ladder')}
        onClick={onToggleDom}
      >
        <TableProperties size={20} />
      </button>

      <button
        className={`of-rail-btn ${activePanel === 'alerts' ? 'active' : ''}`}
        data-testid="rail-alerts-btn"
        title={t('警报中心 (Alerts)', 'Alerts')}
        onClick={() => onTogglePanel('alerts')}
      >
        <Bell size={20} />
      </button>

      <button
        className="of-rail-btn"
        title={t('对象树 (Object Tree)', 'Object Tree')}
        onClick={() => onTriggerVelaPanel('objectTree')}
      >
        <Layers size={20} />
      </button>
    </aside>
  );
}
