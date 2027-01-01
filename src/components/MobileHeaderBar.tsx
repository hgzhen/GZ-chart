import { useEffect, useRef, useState } from 'react';
import { Bell, Check, ChevronDown, List, Moon, Sun } from 'lucide-react';
import type { SidePanelId } from './RightRail';
import type { WorkspaceTab } from './WorkspaceTabStrip';
import { useLocale } from '../i18n';

export interface MobileHeaderBarProps {
  symbol: string;
  lastPrice?: number;
  tabs: WorkspaceTab[];
  activeTabId: string;
  activePanel: SidePanelId;
  theme: 'dark' | 'light';
  onOpenSymbolSearch: () => void;
  onSelectTab: (id: string) => void;
  onToggleWatchlist: () => void;
  onToggleAlerts: () => void;
  onToggleTheme: () => void;
}

function getShortSymbol(symbol: string): string {
  const idx = symbol.indexOf(':');
  return idx >= 0 ? symbol.slice(idx + 1) : symbol;
}

function formatMobilePrice(price?: number): string {
  if (price === undefined || !Number.isFinite(price)) return '';
  const abs = Math.abs(price);
  if (abs >= 1000) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 10) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 3,
    });
  }
  return price.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  });
}

function getTabLabel(tab: WorkspaceTab): string {
  const custom = tab.name.trim();
  if (custom.length > 0) return custom;
  return getShortSymbol(tab.symbol) || 'Chart';
}

export function MobileHeaderBar({
  symbol,
  lastPrice,
  tabs,
  activeTabId,
  activePanel,
  theme,
  onOpenSymbolSearch,
  onSelectTab,
  onToggleWatchlist,
  onToggleAlerts,
  onToggleTheme,
}: MobileHeaderBarProps) {
  const { t } = useLocale();
  const [wsOpen, setWsOpen] = useState(false);
  const wsWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!wsOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && wsWrapRef.current && !wsWrapRef.current.contains(target)) {
        setWsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWsOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [wsOpen]);

  const shortSymbol = getShortSymbol(symbol) || 'Chart';
  const priceText = formatMobilePrice(lastPrice);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <div className="of-mob-bar" data-testid="mobile-header-bar">
      <div className="of-mob-left">
        <button
          type="button"
          className="of-mob-symbol-btn"
          data-testid="mobile-symbol-btn"
          onClick={onOpenSymbolSearch}
          aria-label={t('切换品种', 'Switch symbol')}
        >
          <span className="of-mob-ticker">{shortSymbol}</span>
          {priceText && <span className="of-mob-price of-mono">{priceText}</span>}
        </button>

        {tabs.length > 1 && (
          <div className="of-mob-ws-wrap" ref={wsWrapRef}>
            <button
              type="button"
              className={`of-mob-ws-btn${wsOpen ? ' open' : ''}`}
              data-testid="mobile-ws-btn"
              aria-haspopup="menu"
              aria-expanded={wsOpen}
              onClick={() => setWsOpen((v) => !v)}
            >
              <span className="of-mob-ws-name">{activeTab ? getTabLabel(activeTab) : t('工作区', 'Workspace')}</span>
              <ChevronDown size={12} />
            </button>

            {wsOpen && (
              <div className="of-mob-ws-menu" role="menu" data-testid="mobile-ws-menu">
                {tabs.map((tab) => {
                  const isActive = tab.id === activeTabId;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="menuitem"
                      className={`of-mob-ws-item${isActive ? ' active' : ''}`}
                      onClick={() => {
                        onSelectTab(tab.id);
                        setWsOpen(false);
                      }}
                    >
                      <span className="of-mob-ws-item-label">{getTabLabel(tab)}</span>
                      {isActive && <Check size={14} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="of-mob-actions">
        <button
          type="button"
          className={`of-mob-icon-btn${activePanel === 'watchlist' ? ' active' : ''}`}
          data-testid="mobile-watchlist-btn"
          aria-label={t('自选列表', 'Watchlist')}
          onClick={onToggleWatchlist}
        >
          <List size={17} />
        </button>
        <button
          type="button"
          className={`of-mob-icon-btn${activePanel === 'alerts' ? ' active' : ''}`}
          data-testid="mobile-alerts-btn"
          aria-label={t('价格警报', 'Alerts')}
          onClick={onToggleAlerts}
        >
          <Bell size={17} />
        </button>
        <button
          type="button"
          className="of-mob-icon-btn"
          data-testid="mobile-theme-btn"
          aria-label={theme === 'dark' ? t('切换亮色主题', 'Switch to light theme') : t('切换暗色主题', 'Switch to dark theme')}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </div>
  );
}
