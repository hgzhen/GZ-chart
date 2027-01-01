import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, Search, Star, X } from 'lucide-react';
import {
  fetchMarketProviders,
  getLoadedProvidersMeta,
  sameSymbol,
  subscribeProvidersMeta,
  toFullSymbol,
  toVelaSymbol,
  type ProvidersMetaPayload,
} from '../chart/marketProvider';
import {
  getDynamicCategoriesForSource,
  getDynamicSourceTabs,
  searchHitToWatchlistItem,
  useWatchlist,
  type CategoryCountsMap,
  type MarketCategory,
  type MarketCategoryFilter,
  type MarketSourceFilter,
  type SearchSymbolHit,
  type WatchlistItem,
} from '../chart/watchlistStore';
import { translateMarketLabel, useLocale } from '../i18n';

export interface SymbolSearchModalProps {
  open: boolean;
  activeSymbol?: string;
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

type ModalCategoryTab = 'favorites' | MarketCategoryFilter;

interface RenderedSection {
  key: string;
  title: string;
  items: SearchSymbolHit[];
}

const RECENT_SYMBOLS_KEY = 'gzchart-recent-symbols-v1';
const MAX_RECENT_SYMBOLS = 5;

function loadRecentSymbols(): SearchSymbolHit[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SYMBOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is SearchSymbolHit => Boolean(x && typeof x.symbol === 'string' && typeof x.exchange === 'string'))
      .slice(0, MAX_RECENT_SYMBOLS);
  } catch {
    return [];
  }
}

function recordRecentSymbol(hit: SearchSymbolHit): SearchSymbolHit[] {
  const canonical = toFullSymbol(toVelaSymbol(hit.prefix || hit.exchange, hit.symbol));
  const cur = loadRecentSymbols();
  const next = [
    hit,
    ...cur.filter((item) => toFullSymbol(toVelaSymbol(item.prefix || item.exchange, item.symbol)) !== canonical),
  ].slice(0, MAX_RECENT_SYMBOLS);
  try {
    window.localStorage.setItem(RECENT_SYMBOLS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function getSourceMeta(
  hit: SearchSymbolHit,
  meta: ProvidersMetaPayload
): { label: string; short: string; tone: string; badgeColor?: string } {
  const ex = (hit.exchange || hit.prefix || '').toUpperCase();
  const market = (hit.market || '').toLowerCase();
  const source = (hit.source || '').toLowerCase();

  if (market === 'um') {
    const tab = meta.sourceTabs?.find((t) => t.id === 'futures');
    return {
      label: translateMarketLabel(tab?.label || 'Binance 合约'),
      short: tab?.shortLabel || 'BN',
      tone: tab?.tone || 'futures',
      badgeColor: tab?.badgeColor,
    };
  }
  if (market === 'cm') {
    const tab = meta.sourceTabs?.find((t) => t.id === 'futures');
    return {
      label: translateMarketLabel('Binance 币本位'),
      short: tab?.shortLabel || 'BN',
      tone: tab?.tone || 'futures',
      badgeColor: tab?.badgeColor,
    };
  }
  if (market === 'spot') {
    const tab = meta.sourceTabs?.find((t) => t.id === 'spot');
    return {
      label: translateMarketLabel(tab?.label || 'Binance 现货'),
      short: tab?.shortLabel || 'BN',
      tone: tab?.tone || 'spot',
      badgeColor: tab?.badgeColor,
    };
  }

  for (const p of meta.providers || []) {
    if (source && p.id.toLowerCase() === source) {
      const tab = p.sourceTabs?.find(
        (t) => market && (t.id.toLowerCase() === market || t.marketParam?.toLowerCase() === market)
      ) ?? p.sourceTabs?.[0];
      if (tab) {
        const label = p.exchanges.length > 2 && ex ? `${ex} · ${tab.shortLabel || p.name}` : translateMarketLabel(tab.label || p.name);
        return { label, short: tab.shortLabel || p.id.slice(0, 2).toUpperCase(), tone: tab.tone || 'feed', badgeColor: tab.badgeColor };
      }
    }
  }
  for (const tab of meta.sourceTabs || []) {
    if (market && (tab.id.toLowerCase() === market || tab.marketParam?.toLowerCase() === market)) {
      const p = meta.providers?.find((x) => x.id === tab.providerId);
      const label = p && p.exchanges.length > 2 && ex ? `${ex} · ${tab.shortLabel || p.name}` : translateMarketLabel(tab.label);
      return { label, short: tab.shortLabel || tab.id.slice(0, 2).toUpperCase(), tone: tab.tone || 'feed', badgeColor: tab.badgeColor };
    }
  }
  if (ex) {
    const exLower = ex.toLowerCase();
    for (const p of meta.providers || []) {
      if ((p.exchanges || []).some((e) => e.toLowerCase() === exLower)) {
        const tab = p.sourceTabs?.[0];
        if (tab) {
          const label = p.exchanges.length > 2 ? `${ex} · ${tab.shortLabel || p.name}` : translateMarketLabel(tab.label || p.name);
          return { label, short: tab.shortLabel || p.id.slice(0, 2).toUpperCase(), tone: tab.tone || 'feed', badgeColor: tab.badgeColor };
        }
      }
    }
  }
  const wrapperProvider = meta.providers?.find((p) => Boolean(p.wrapperPrefix));
  if (wrapperProvider?.sourceTabs?.[0] && ex && !ex.startsWith('BINANCE')) {
    const tab = wrapperProvider.sourceTabs[0];
    return {
      label: `${ex} · ${tab.shortLabel || wrapperProvider.name}`,
      short: tab.shortLabel || wrapperProvider.id.slice(0, 2).toUpperCase(),
      tone: tab.tone || 'feed',
      badgeColor: tab.badgeColor,
    };
  }
  return {
    label: ex || translateMarketLabel('行情'),
    short: (ex || 'MK').slice(0, 2).toUpperCase(),
    tone: 'spot',
  };
}

function getSourceLabelForDropdown(
  id: MarketSourceFilter,
  sourceTabs: Array<{ id: MarketSourceFilter; label: string }>
): string {
  if (id === 'all') return translateMarketLabel('全部来源');
  return translateMarketLabel(sourceTabs.find((t) => t.id === id)?.label ?? '全部来源');
}

function getSymbolAvatarStyle(hit: SearchSymbolHit): { bg: string; label: string } {
  const ticker = (hit.ticker || hit.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let short = ticker.slice(0, 2) || '??';
  if (ticker.startsWith('XAU')) short = 'AU';
  else if (ticker.startsWith('XAG')) short = 'AG';
  else if (ticker.startsWith('BTC')) short = '₿';
  else if (ticker.startsWith('ETH')) short = 'Ξ';
  else if (ticker.startsWith('USTEC') || ticker.startsWith('NAS')) short = 'ND';
  else if (ticker.startsWith('US500') || ticker.startsWith('SPX')) short = 'SP';
  else if (ticker.startsWith('US30') || ticker === 'DJI') short = '30';
  else if (ticker === 'DXY') short = 'DX';
  else if (ticker === 'VIX') short = 'VX';
  else if (ticker === 'NDX' || ticker === 'IXIC') short = 'NQ';
  else if (ticker === 'HSI' || ticker === 'HSTECH') short = 'HK';
  else if (ticker === 'NI225') short = 'JP';
  else if (ticker === 'DAX') short = 'DE';
  else if (hit.category === 'forex' && ticker.length >= 6) short = ticker.slice(0, 3);

  const palette: Record<MarketCategory, string> = {
    crypto: '#D97706',
    stock: '#2563EB',
    tradfi: '#4F46E5',
    index: '#0284C7',
    forex: '#0D9488',
    metal: '#B45309',
    commodity: '#475569',
  };
  const bg = (hit.category && palette[hit.category]) || '#3B82F6';
  return { bg, label: short };
}

function watchlistItemToSearchHit(item: WatchlistItem): SearchSymbolHit {
  const full = toFullSymbol(item.symbol);
  const idx = full.indexOf(':');
  const exchange = idx !== -1 ? full.slice(0, idx) : 'BINANCE';
  const ticker = idx !== -1 ? full.slice(idx + 1) : full;
  const market: SearchSymbolHit['market'] =
    item.marketKind === 'spot'
      ? 'spot'
      : item.marketKind === 'futures'
        ? ticker.includes('_PERP')
          ? 'cm'
          : 'um'
        : item.marketKind;

  return {
    symbol: full,
    ticker: item.display || ticker,
    exchange,
    prefix: exchange,
    market,
    category: item.category,
    categoryLabel: item.categoryLabel,
    type: item.category,
    description: `${item.display || ticker} · ${item.venue}`,
  };
}

function hitMatchesSource(
  hit: SearchSymbolHit,
  source: MarketSourceFilter,
  meta: ProvidersMetaPayload
): boolean {
  if (source === 'all') return true;
  const src = source.toLowerCase();
  const market = (hit.market || '').toLowerCase();
  const hitSource = (hit.source || '').toLowerCase();
  const ex = (hit.exchange || hit.prefix || '').toLowerCase();

  if (src === 'futures') {
    return market === 'um' || market === 'cm' || market === 'futures';
  }
  if (src === 'spot') {
    return market === 'spot';
  }

  const matchedTab = (meta.sourceTabs || []).find(
    (t) => t.id.toLowerCase() === src || t.marketParam?.toLowerCase() === src
  );
  if (matchedTab) {
    if (
      market === matchedTab.id.toLowerCase() ||
      (matchedTab.marketParam && market === matchedTab.marketParam.toLowerCase()) ||
      hitSource === matchedTab.providerId.toLowerCase()
    ) {
      return true;
    }
    const provider = (meta.providers || []).find((p) => p.id === matchedTab.providerId);
    if (provider) {
      if (ex && (provider.exchanges || []).some((e) => e.toLowerCase() === ex)) {
        return true;
      }
      if (provider.wrapperPrefix && ex && !ex.startsWith('binance')) {
        const claimedByOther = (meta.providers || []).some(
          (other) =>
            other.id !== provider.id &&
            (other.exchanges || []).some((e) => e.toLowerCase() === ex)
        );
        if (!claimedByOther) return true;
      }
    }
    return false;
  }

  return market === src || hitSource === src;
}

function fuzzyMatchHit(hit: SearchSymbolHit, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = `${hit.ticker || ''} ${hit.symbol} ${hit.description} ${hit.categoryLabel || ''} ${hit.exchange}`.toLowerCase();
  return tokens.every((tok) => haystack.includes(tok));
}

export function SymbolSearchModal({
  open,
  activeSymbol = '',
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
  const { locale, t, tf } = useLocale();
  const { items: watchlistItems, hasSymbol, getItem, toggleItem } = useWatchlist();
  const [providersMeta, setProvidersMeta] = useState<ProvidersMetaPayload>(() =>
    getLoadedProvidersMeta()
  );
  const sourceTabs = useMemo(() => getDynamicSourceTabs(providersMeta), [providersMeta]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<MarketSourceFilter>(initialSource);
  const [category, setCategory] = useState<ModalCategoryTab>(initialCategory);

  useEffect(() => {
    return subscribeProvidersMeta((next) => setProvidersMeta(next));
  }, []);

  useEffect(() => {
    if (source !== 'all' && !sourceTabs.some((t) => t.id === source)) {
      setSource('all');
    }
  }, [source, sourceTabs]);
  const [hits, setHits] = useState<SearchSymbolHit[]>([]);
  const [counts, setCounts] = useState<CategoryCountsMap>({});
  const [loading, setLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [recentHits, setRecentHits] = useState<SearchSymbolHit[]>(() =>
    typeof window !== 'undefined' ? loadRecentSymbols() : []
  );
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const sourceMenuRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);
  const prevSourceRef = useRef(source);
  const prevCategoryRef = useRef(category);

  // Sync open state & initial filters when opened (including type-to-search seeding)
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      void fetchMarketProviders();
      const nextSource =
        initialSource && (initialSource === 'all' || sourceTabs.some((t) => t.id === initialSource))
          ? initialSource
          : 'all';
      const allowedCats = getDynamicCategoriesForSource(nextSource, providersMeta).map((c) => c.id);
      const nextCat: ModalCategoryTab =
        initialCategory && allowedCats.includes(initialCategory) ? initialCategory : 'all';
      setSource(nextSource);
      setCategory(nextCat);
      setQuery(initialQuery || '');
      setHighlighted(0);
      setSourceMenuOpen(false);
      setRecentHits(loadRecentSymbols());
      prevSourceRef.current = nextSource;
      prevCategoryRef.current = nextCat;
      window.setTimeout(() => {
        inputRef.current?.focus();
        const len = inputRef.current?.value.length ?? 0;
        inputRef.current?.setSelectionRange(len, len);
      }, 0);
    } else if (open && initialQuery && initialQuery !== query) {
      setQuery(initialQuery);
    }
    prevOpenRef.current = open;
  }, [open, initialQuery, initialSource, initialCategory]);

  // Close source dropdown on outside click
  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(e.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    return () => window.removeEventListener('mousedown', onMouseDown);
  }, [sourceMenuOpen]);

  // Fetch categorized results from unified /api/market/search (skip HTTP when viewing ★ 收藏 tab)
  useEffect(() => {
    if (!open) return;
    if (category === 'favorites') {
      setLoading(false);
      setHighlighted(0);
      return;
    }

    const tabChanged =
      prevSourceRef.current !== source || prevCategoryRef.current !== category;
    prevSourceRef.current = source;
    prevCategoryRef.current = category;

    const controller = new AbortController();
    const delayMs = tabChanged || !query.trim() ? 0 : 140;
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
        if (sourceMenuOpen) {
          setSourceMenuOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose, sourceMenuOpen]);

  // Build visible sections + flat selectable index map for seamless ↑ / ↓ / Enter navigation
  const { sections, flatEntries } = useMemo(() => {
    const outSections: RenderedSection[] = [];

    if (category === 'favorites') {
      const favHits = watchlistItems
        .map(watchlistItemToSearchHit)
        .filter((hit) => hitMatchesSource(hit, source, providersMeta) && fuzzyMatchHit(hit, query));
      if (favHits.length > 0) {
        outSections.push({ key: 'favorites', title: t('收藏的代码', 'Favorites'), items: favHits });
      }
    } else {
      const showRecent = !query.trim() && category === 'all';
      const filteredRecent = showRecent
        ? recentHits.filter((hit) => hitMatchesSource(hit, source, providersMeta))
        : [];
      const recentSet = new Set(
        filteredRecent.map((h) => toFullSymbol(toVelaSymbol(h.prefix || h.exchange, h.symbol)))
      );

      if (filteredRecent.length > 0) {
        outSections.push({ key: 'recent', title: t('最近的代码', 'Recent'), items: filteredRecent });
      }

      const mainItems =
        recentSet.size > 0
          ? hits.filter(
              (h) => !recentSet.has(toFullSymbol(toVelaSymbol(h.prefix || h.exchange, h.symbol)))
            )
          : hits;

      if (mainItems.length > 0) {
        const catLabel =
          category === 'all'
            ? t('全部', 'All')
            : translateMarketLabel(
                getDynamicCategoriesForSource(source, providersMeta).find((c) => c.id === category)?.label ?? '全部',
                locale
              );
        outSections.push({ key: 'main', title: catLabel, items: mainItems });
      }
    }

    const flat = outSections.flatMap((s) => s.items);
    return { sections: outSections, flatEntries: flat };
  }, [category, watchlistItems, source, query, recentHits, hits, providersMeta, locale, t]);

  useEffect(() => {
    if (highlighted >= flatEntries.length && flatEntries.length > 0) {
      setHighlighted(flatEntries.length - 1);
    }
  }, [highlighted, flatEntries.length]);

  if (!open) return null;

  const rawCategories = getDynamicCategoriesForSource(source, providersMeta);
  // Filter to real categories with non-zero counts (once counts exist) so zero-count tabs never appear
  const visibleCategories = rawCategories.filter((cat) => {
    if (cat.id === 'all') return false;
    const cnt = counts[cat.id];
    return cnt === undefined || cnt > 0;
  });

  const handleSourceChange = (nextSource: MarketSourceFilter) => {
    setSource(nextSource);
    setSourceMenuOpen(false);
    if (category !== 'favorites' && category !== 'all') {
      const allowed = getDynamicCategoriesForSource(nextSource, providersMeta).map((c) => c.id);
      if (!allowed.includes(category)) {
        setCategory('all');
      }
    }
  };

  const handleSelectHit = (hit: SearchSymbolHit) => {
    const velaSym = toVelaSymbol(hit.prefix || hit.exchange, hit.symbol);
    if (!pickOverride) {
      setRecentHits(recordRecentSymbol(hit));
    }
    onClose();
    if (pickOverride) {
      pickOverride(velaSym);
    } else {
      onSelectSymbol(velaSym);
    }
  };

  const moveHighlight = (delta: number) => {
    if (flatEntries.length === 0) return;
    const nextIdx = Math.min(flatEntries.length - 1, Math.max(0, highlighted + delta));
    setHighlighted(nextIdx);
    const rowEl = listRef.current?.querySelector(`[data-hit-idx="${nextIdx}"]`);
    if (rowEl instanceof HTMLElement) {
      rowEl.scrollIntoView({ block: 'nearest' });
    }
  };

  let runningIdx = 0;

  return (
    <div
      className="of-modal-backdrop tvs-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="tvs-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('代码搜索', 'Symbol Search')}
        data-testid="symbol-search-modal"
      >
        {/* 1. Header (NO bottom border) */}
        <div className="tvs-header">
          <div className="tvs-header-left">
            <h2 className="tvs-title">
              {pickOverride ? t('选择指标代码', 'Select Symbol') : watchlistOnlyHint ? t('添加自选代码', 'Add to Watchlist') : t('代码搜索', 'Symbol Search')}
            </h2>
            {targetGroupName && !pickOverride && (
              <span className="tvs-group-tag" data-testid="symsearch-target-group">
                {tf('加入分类: {name}', 'Group: {name}', { name: targetGroupName })}
              </span>
            )}
          </div>
          <button
            type="button"
            className="tvs-close-btn"
            data-testid="symbol-search-close"
            onClick={onClose}
            aria-label={t('关闭搜索弹窗', 'Close search dialog')}
            title={t('关闭 (Esc)', 'Close (Esc)')}
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        {/* 2. Search Bar (no fake formula buttons; clear button + ESC hint) */}
        <div className="tvs-search-wrap">
          <Search size={18} strokeWidth={1.8} className="tvs-search-icon" />
          <input
            ref={inputRef}
            className="tvs-search-input"
            data-testid="symbol-search-input"
            placeholder={t('搜索代码...', 'Search symbol...')}
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                moveHighlight(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                moveHighlight(-1);
              } else if (e.key === 'Enter') {
                const pick = flatEntries[highlighted];
                if (pick) {
                  e.preventDefault();
                  handleSelectHit(pick);
                }
              }
            }}
          />
          {loading && <Loader2 size={15} className="of-spin tvs-loader" />}
          {query && (
            <button
              type="button"
              className="tvs-clear-btn"
              data-testid="symbol-search-clear"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              title={t('清空搜索', 'Clear search')}
              aria-label={t('清空搜索', 'Clear search')}
            >
              <X size={14} />
            </button>
          )}
          <kbd className="tvs-esc-kbd">ESC</kbd>
        </div>

        {/* 3. Filter Pills + Right Source Dropdown */}
        <div className="tvs-filters">
          <div className="tvs-pills" role="tablist" aria-label={t('代码分类筛选', 'Category filters')}>
            <button
              type="button"
              role="tab"
              aria-selected={category === 'favorites'}
              data-testid="symsearch-cat-favorites"
              className={`tvs-pill ${category === 'favorites' ? 'active' : ''}`}
              onClick={() => {
                setCategory('favorites');
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
            >
              <Star size={12} className="tvs-pill-star" />
              <span>{t('收藏', 'Favorites')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={category === 'all'}
              data-testid="symsearch-cat-all"
              className={`tvs-pill ${category === 'all' ? 'active' : ''}`}
              onClick={() => setCategory('all')}
            >
              {t('全部', 'All')}
            </button>

            {visibleCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={category === cat.id}
                data-testid={`symsearch-cat-${cat.id}`}
                className={`tvs-pill ${category === cat.id ? 'active' : ''}`}
                onClick={() => setCategory(cat.id)}
              >
                {translateMarketLabel(cat.label, locale)}
              </button>
            ))}
          </div>

          <div className="tvs-source-wrap" ref={sourceMenuRef}>
            <button
              type="button"
              data-testid="symsearch-source-dropdown"
              className={`tvs-pill tvs-source-btn ${source !== 'all' ? 'has-filter' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={sourceMenuOpen}
              onClick={() => setSourceMenuOpen((v) => !v)}
            >
              <span>{getSourceLabelForDropdown(source, sourceTabs)}</span>
              <ChevronDown size={14} strokeWidth={1.8} />
            </button>

            {sourceMenuOpen && (
              <div className="tvs-source-menu" role="listbox" aria-label={t('选择数据源', 'Select data source')}>
                {sourceTabs.map((tab) => {
                  const label = tab.id === 'all' ? t('全部来源', 'All Sources') : translateMarketLabel(tab.label, locale);
                  const active = source === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-testid={`symsearch-source-${tab.id}`}
                      className={`tvs-source-opt ${active ? 'active' : ''}`}
                      onClick={() => handleSourceChange(tab.id)}
                    >
                      <span>{label}</span>
                      {active && <span className="tvs-source-dot" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 4. Scrollable Grouped List */}
        <div ref={listRef} className="tvs-list">
          {!loading && flatEntries.length === 0 ? (
            <div className="tvs-empty">
              {category === 'favorites' ? (
                <>
                  <div>
                    {query.trim()
                      ? tf('收藏夹中没有匹配「{q}」的代码。', 'No favorites match "{q}".', { q: query.trim() })
                      : t('暂无收藏代码，点击任意代码行右侧的 ☆ 即可添加到收藏。', 'No favorites yet. Click ☆ on any row to add it.')}
                  </div>
                  <button
                    type="button"
                    className="tvs-reset-btn"
                    onClick={() => {
                      setQuery('');
                      setCategory('all');
                    }}
                  >
                    {t('浏览全部代码', 'Browse All Symbols')}
                  </button>
                </>
              ) : (
                <>
                  <div>
                    {query.trim()
                      ? tf('没有找到匹配的代码「{q}」。', 'No symbols match "{q}".', { q: query.trim() })
                      : t('没有找到匹配的代码。', 'No matching symbols found.')}
                  </div>
                  <button
                    type="button"
                    className="tvs-reset-btn"
                    onClick={() => {
                      setQuery('');
                      setSource('all');
                      setCategory('all');
                    }}
                  >
                    {t('重置筛选条件', 'Reset Filters')}
                  </button>
                </>
              )}
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.key} className="tvs-section" data-testid={`symsearch-section-${section.key}`}>
                <div className="tvs-section-title">{section.title}</div>
                {section.items.map((hit) => {
                  const idx = runningIdx++;
                  const velaSym = toVelaSymbol(hit.prefix || hit.exchange, hit.symbol);
                  const existingItem = getItem(velaSym);
                  const inWatch = hasSymbol(velaSym);
                  const inTargetGroup = targetGroupId
                    ? (existingItem?.groupId ?? null) === targetGroupId
                    : inWatch;
                  const srcMeta = getSourceMeta(hit, providersMeta);
                  const avatar = getSymbolAvatarStyle(hit);
                  const tickerDisplay = (hit.ticker || hit.symbol).toUpperCase();
                  const isActiveChart = activeSymbol ? sameSymbol(velaSym, activeSymbol) : false;
                  const isHighlighted = idx === highlighted;

                  return (
                    <div
                      key={`${section.key}-${velaSym}-${idx}`}
                      data-hit-idx={idx}
                      data-testid={`symsearch-row-${tickerDisplay}`}
                      className={`tvs-row ${isHighlighted ? 'highlighted' : ''} ${
                        isActiveChart ? 'active-symbol' : ''
                      }`}
                      onMouseEnter={() => setHighlighted(idx)}
                      onClick={() => handleSelectHit(hit)}
                    >
                      {isActiveChart && (
                        <span
                          className="tvs-active-bar"
                          data-testid="symsearch-active-bar"
                          aria-hidden="true"
                        />
                      )}

                      {/* Column 1 (220px fixed): 32x32 circular badge + uppercase ticker */}
                      <div className="tvs-col-symbol">
                        <span
                          className="tvs-sym-avatar"
                          style={{ background: avatar.bg }}
                          aria-hidden="true"
                        >
                          {avatar.label}
                        </span>
                        <span className="tvs-ticker">{tickerDisplay}</span>
                      </div>

                      {/* Column 2 (1fr): description strictly aligned vertically */}
                      <div className="tvs-col-desc" title={translateMarketLabel(hit.description, locale)}>
                        {translateMarketLabel(hit.description, locale)}
                      </div>

                      {/* Column 3 (auto): category + source name + 20px circle + star */}
                      <div className="tvs-col-meta">
                        {hit.categoryLabel && (
                          <span className="tvs-meta-cat">{translateMarketLabel(hit.categoryLabel, locale)}</span>
                        )}
                        <span className="tvs-meta-src">{srcMeta.label}</span>
                        <span
                          className={`tvs-src-logo ${srcMeta.tone}`}
                          style={srcMeta.badgeColor ? { backgroundColor: srcMeta.badgeColor } : undefined}
                          aria-hidden="true"
                        >
                          {srcMeta.short}
                        </span>
                        {!pickOverride && (
                          <button
                            type="button"
                            data-testid={`symsearch-watch-${tickerDisplay}`}
                            className={`tvs-star-btn ${inTargetGroup ? 'starred' : ''}`}
                            aria-label={inTargetGroup ? t('取消收藏', 'Remove from favorites') : t('加入收藏', 'Add to favorites')}
                            title={
                              targetGroupId
                                ? inTargetGroup
                                  ? tf('从分类「{name}」移出', 'Remove from "{name}"', { name: targetGroupName ?? '' })
                                  : inWatch
                                    ? tf('移动到分类「{name}」', 'Move to "{name}"', { name: targetGroupName ?? '' })
                                    : tf('加入自选并归入「{name}」', 'Add to "{name}"', { name: targetGroupName ?? '' })
                                : inWatch
                                  ? t('取消收藏', 'Remove from favorites')
                                  : t('加入收藏', 'Add to favorites')
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleItem(searchHitToWatchlistItem(hit), targetGroupId || undefined);
                            }}
                          >
                            <Star
                              size={15}
                              className="tvs-star-icon"
                              fill={inTargetGroup ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
