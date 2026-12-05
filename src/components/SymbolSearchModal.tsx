import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Plus, Search, Star, X } from 'lucide-react';
import { toVelaTvSymbol } from '../chart/tradingViewProvider';
import {
  CATEGORY_TABS_BY_SOURCE,
  SOURCE_TABS,
  searchHitToWatchlistItem,
  useWatchlist,
  type CategoryCountsMap,
  type MarketCategoryFilter,
  type MarketSourceFilter,
  type SearchSymbolHit,
} from '../chart/watchlistStore';

export interface SymbolSearchModalProps {
  open: boolean;
  initialQuery: string;
  initialSource?: MarketSourceFilter;
  initialCategory?: MarketCategoryFilter;
  watchlistOnlyHint?: boolean;
  targetGroupId?: string | null;
  targetGroupName?: string;
  pickOverride?: ((symbol: string) => void) | null;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
}

function getSourceBadgeText(hit: SearchSymbolHit): { text: string; tone: string } {
  if (hit.market === 'ctrader' || hit.exchange === 'ICMARKETS') {
    return { text: 'IC Markets', tone: 'ctrader' };
  }
  if (hit.market === 'um') {
    return { text: 'Binance 合约', tone: 'futures' };
  }
  if (hit.market === 'cm') {
    return { text: '币本位合约', tone: 'futures' };
  }
  return { text: 'Binance 现货', tone: 'spot' };
}

export function SymbolSearchModal({
  open,
  initialQuery,
  initialSource = 'all',
  initialCategory = 'all',
  watchlistOnlyHint = false,
  targetGroupId = null,
  targetGroupName,
  pickOverride = null,
  onClose,
  onSelectSymbol,
}: SymbolSearchModalProps) {
  const { hasSymbol, getItem, toggleItem } = useWatchlist();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<MarketSourceFilter>(initialSource);
  const [category, setCategory] = useState<MarketCategoryFilter>(initialCategory);
  const [hits, setHits] = useState<SearchSymbolHit[]>([]);
  const [counts, setCounts] = useState<CategoryCountsMap>({});
  const [loading, setLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);
  const prevSourceRef = useRef(source);
  const prevCategoryRef = useRef(category);

  // Sync open state & initial filters when opened (and support keyboard-seeded appends)
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const nextSource = initialSource || 'all';
      const allowedCats = CATEGORY_TABS_BY_SOURCE[nextSource].map((c) => c.id);
      const nextCat =
        initialCategory && allowedCats.includes(initialCategory) ? initialCategory : 'all';
      setSource(nextSource);
      setCategory(nextCat);
      setQuery((initialQuery || '').toUpperCase());
      setHighlighted(0);
      prevSourceRef.current = nextSource;
      prevCategoryRef.current = nextCat;
      window.setTimeout(() => {
        inputRef.current?.focus();
        const len = inputRef.current?.value.length ?? 0;
        inputRef.current?.setSelectionRange(len, len);
      }, 0);
    } else if (open && initialQuery && initialQuery.toUpperCase() !== query) {
      setQuery(initialQuery.toUpperCase());
    }
    prevOpenRef.current = open;
  }, [open, initialQuery, initialSource, initialCategory]);

  // Fetch categorized results from unified /api/market/search (works with empty query too)
  useEffect(() => {
    if (!open) return;

    const tabChanged =
      prevSourceRef.current !== source || prevCategoryRef.current !== category;
    prevSourceRef.current = source;
    prevCategoryRef.current = category;

    const controller = new AbortController();
    const delayMs = tabChanged || !query.trim() ? 0 : 160;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: query.trim(),
          market: source,
          category,
          limit: '100',
        });
        const res = await fetch(`/api/market/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;
        const json = (await res.json()) as {
          items?: SearchSymbolHit[];
          categoryCounts?: CategoryCountsMap;
        };
        if (controller.signal.aborted) return;
        const nextItems = Array.isArray(json.items) ? json.items : [];
        setHits(nextItems);
        if (json.categoryCounts) {
          setCounts(json.categoryCounts);
        }
        setHighlighted(0);
        if (listRef.current) {
          listRef.current.scrollTop = 0;
        }
      } catch {
        if (!controller.signal.aborted) {
          setHits([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, delayMs);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query, source, category]);

  // Global Escape handler while modal is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const categoryTabs = CATEGORY_TABS_BY_SOURCE[source] || CATEGORY_TABS_BY_SOURCE.all;

  const handleSourceChange = (nextSource: MarketSourceFilter) => {
    setSource(nextSource);
    const allowed = CATEGORY_TABS_BY_SOURCE[nextSource].map((c) => c.id);
    if (!allowed.includes(category)) {
      setCategory('all');
    }
  };

  const handleSelectHit = (hit: SearchSymbolHit) => {
    const velaSym = toVelaTvSymbol(hit.prefix || hit.exchange, hit.symbol);
    onClose();
    if (pickOverride) {
      pickOverride(velaSym);
    } else {
      onSelectSymbol(velaSym);
    }
  };

  const moveHighlight = (delta: number) => {
    if (hits.length === 0) return;
    const nextIdx = Math.min(hits.length - 1, Math.max(0, highlighted + delta));
    setHighlighted(nextIdx);
    const rowEl = listRef.current?.querySelector(`[data-hit-idx="${nextIdx}"]`);
    if (rowEl instanceof HTMLElement) {
      rowEl.scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <div
      className="of-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="of-modal of-symsearch-modal"
        role="dialog"
        aria-modal="true"
        aria-label="品种搜索"
        data-testid="symbol-search-modal"
      >
        <div className="of-symsearch-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--of-text-strong)' }}>
              {pickOverride ? '选择指标参考标的' : watchlistOnlyHint ? '添加自选标的' : '品种搜索'}
            </span>
            {targetGroupName && !pickOverride && (
              <span className="of-symsearch-group-tag" data-testid="symsearch-target-group">
                加入分类: {targetGroupName}
              </span>
            )}
            <span className="of-symsearch-stat of-mono">
              {loading ? '加载中...' : `${hits.length}${counts[category] ? ` / ${counts[category]}` : ''} 个标的`}
            </span>
          </div>
          <button
            type="button"
            className="of-ws-icon-btn"
            onClick={onClose}
            title="关闭 (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="of-symsearch-controls">
          <div className="of-symsearch-input-wrap">
            <Search size={15} style={{ color: 'var(--of-text-muted)', flexShrink: 0 }} />
            <input
              ref={inputRef}
              className="of-symsearch-input"
              data-testid="symbol-search-input"
              placeholder="输入代码、名称或中文关键词 (如 BTC, TSLA, NVDA, USTEC, 黄金, 原油)..."
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  moveHighlight(1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  moveHighlight(-1);
                } else if (e.key === 'Enter') {
                  const pick = hits[highlighted];
                  if (pick) {
                    e.preventDefault();
                    handleSelectHit(pick);
                  }
                }
              }}
            />
            {loading && <Loader2 size={14} className="of-spin" style={{ color: 'var(--of-accent)' }} />}
            {query && (
              <button
                type="button"
                className="of-ws-icon-btn"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                title="清空搜索"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="of-symsearch-sources" role="tablist" aria-label="API 数据源筛选">
            {SOURCE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={source === tab.id}
                data-testid={`symsearch-source-${tab.id}`}
                className={`of-chip ${source === tab.id ? 'active' : ''}`}
                onClick={() => handleSourceChange(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="of-symsearch-cats" role="tablist" aria-label="标的子分类筛选">
            {categoryTabs.map((cat) => {
              const cnt = counts[cat.id];
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={category === cat.id}
                  data-testid={`symsearch-cat-${cat.id}`}
                  className={`of-chip of-chip-sm ${category === cat.id ? 'active' : ''}`}
                  onClick={() => setCategory(cat.id)}
                >
                  <span>{cat.label}</span>
                  {typeof cnt === 'number' && cnt > 0 && (
                    <span className="of-chip-count of-mono">{cnt}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div ref={listRef} className="of-symsearch-list">
          {!loading && hits.length === 0 ? (
            <div className="of-symsearch-empty">
              {source === 'ctrader' && category === 'stock' && (counts.stock || 0) === 0 ? (
                <>
                  <div>当前 IC Markets cTrader 账户未启用股票 CFD 合约（已启用外汇 / 股指 / 贵金属 / 原油 / 加密）。</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="of-btn of-btn-primary"
                      onClick={() => {
                        setSource('futures');
                        setCategory('stock');
                      }}
                    >
                      查看 Binance 美股永续合约
                    </button>
                    <button
                      type="button"
                      className="of-btn"
                      onClick={() => {
                        setSource('spot');
                        setCategory('stock');
                      }}
                    >
                      查看 Binance 现货股票代币
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>没有找到匹配的标的{query ? `「${query}」` : ''}。</div>
                  <button
                    type="button"
                    className="of-btn"
                    style={{ marginTop: 10 }}
                    onClick={() => {
                      setQuery('');
                      setSource('all');
                      setCategory('all');
                    }}
                  >
                    重置筛选条件
                  </button>
                </>
              )}
            </div>
          ) : (
            hits.map((hit, idx) => {
              const velaSym = toVelaTvSymbol(hit.prefix || hit.exchange, hit.symbol);
              const existingItem = getItem(velaSym);
              const inWatch = hasSymbol(velaSym);
              const inTargetGroup = targetGroupId
                ? (existingItem?.groupId ?? null) === targetGroupId
                : inWatch;
              const srcBadge = getSourceBadgeText(hit);
              const tickerDisplay = hit.ticker || hit.symbol;

              return (
                <div
                  key={`${velaSym}-${idx}`}
                  data-hit-idx={idx}
                  data-testid={`symsearch-row-${tickerDisplay}`}
                  className={`of-symsearch-row ${idx === highlighted ? 'highlighted' : ''}`}
                  onMouseEnter={() => setHighlighted(idx)}
                  onClick={() => handleSelectHit(hit)}
                >
                  <div className="of-symsearch-row-main">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="of-symsearch-ticker of-mono">{tickerDisplay}</span>
                      {inWatch && (
                        <Star
                          size={11}
                          style={{ color: '#facc15', fill: '#facc15', flexShrink: 0 }}
                        />
                      )}
                    </div>
                    <div className="of-symsearch-desc">{hit.description}</div>
                  </div>

                  <div className="of-symsearch-badges">
                    {hit.categoryLabel && (
                      <span className="of-symsearch-badge cat">{hit.categoryLabel}</span>
                    )}
                    <span className={`of-symsearch-badge src-${srcBadge.tone}`}>
                      {srcBadge.text}
                    </span>
                    {!pickOverride && (
                      <button
                        type="button"
                        data-testid={`symsearch-watch-${tickerDisplay}`}
                        className={`of-watch-toggle-btn ${inTargetGroup ? 'added' : ''}`}
                        title={
                          targetGroupId
                            ? inTargetGroup
                              ? `从分类「${targetGroupName}」移出`
                              : inWatch
                                ? `移动到分类「${targetGroupName}」`
                                : `加入自选并归入「${targetGroupName}」`
                            : inWatch
                              ? '从自选移出'
                              : '加入自选列表'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleItem(searchHitToWatchlistItem(hit), targetGroupId || undefined);
                        }}
                      >
                        {inTargetGroup ? <Check size={13} /> : <Plus size={13} />}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
