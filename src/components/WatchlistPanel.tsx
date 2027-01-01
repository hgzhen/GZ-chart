import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  FolderInput,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Scan,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toFullSymbol, toVelaSymbol } from '../chart/marketProvider';
import {
  getWatchlistGroupPathLabel,
  searchHitToWatchlistItem,
  symbolStringToWatchlistItem,
  type SearchSymbolHit,
  type WatchlistGroup,
  type WatchlistItem,
} from '../chart/watchlistStore';
import type { OpenSymbolSearchOpts } from './SidePanels';
import { translateMarketLabel, useLocale } from '../i18n';

export interface WatchlistQuoteRow extends WatchlistItem {
  price: number | null;
  change: number | null;
  changePct: number | null;
  volume: string;
}

export type WatchlistSortKey = 'symbol' | 'price' | 'change' | 'changePct';

type DragPayload =
  | { type: 'item'; symbol: string }
  | { type: 'top-group'; groupId: string }
  | { type: 'sub-group'; groupId: string; parentId: string };

type DropIndicator =
  | { kind: 'item'; symbol: string; position: 'before' | 'after' }
  | { kind: 'top-group'; groupId: string; position: 'before' | 'after' | 'into' }
  | { kind: 'sub-group'; groupId: string; position: 'before' | 'after' | 'into' }
  | { kind: 'ungrouped'; position: 'into' };

interface WatchlistPanelProps {
  items: WatchlistItem[];
  groups: WatchlistGroup[];
  activeSymbol: string;
  quotesBySymbol: Record<
    string,
    {
      lp?: number | null;
      ch?: number | null;
      chp?: number | null;
      bid?: number | null;
      ask?: number | null;
      volume?: number | null;
    }
  >;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenSymbolSearch: (opts?: OpenSymbolSearchOpts) => void;
  hasSymbol: (symbol: string) => boolean;
  getItem: (symbol: string) => WatchlistItem | undefined;
  addItem: (item: WatchlistItem, groupId?: string | null) => void;
  removeItem: (symbol: string) => void;
  toggleItem: (item: WatchlistItem, groupId?: string | null) => boolean;
  setItemGroup: (symbol: string, groupId: string | null) => void;
  moveItem: (
    sourceSymbol: string,
    target:
      | { kind: 'item'; targetSymbol: string; position: 'before' | 'after' }
      | { kind: 'group'; groupId: string | null },
    visibleOrder?: string[]
  ) => void;
  toggleFlag: (symbol: string) => void;
  addGroup: (name: string, parentId?: string | null) => WatchlistGroup | null;
  renameGroup: (groupId: string, name: string) => void;
  removeGroup: (groupId: string) => void;
  moveGroup: (
    sourceGroupId: string,
    target:
      | { kind: 'group'; targetGroupId: string; position: 'before' | 'after' }
      | { kind: 'into-parent'; parentGroupId: string }
  ) => void;
  toggleGroupCollapsed: (groupId: string) => void;
  setAllCollapsed: (collapsed: boolean) => void;
  clearAll: () => void;
}

const CCY_PALETTE: Record<string, { bg: string; fg: string; label: string }> = {
  AUD: { bg: '#012169', fg: '#ffffff', label: 'AU' },
  USD: { bg: '#b22234', fg: '#ffffff', label: 'US' },
  EUR: { bg: '#003399', fg: '#ffd700', label: 'EU' },
  GBP: { bg: '#1d4ed8', fg: '#ffffff', label: 'GB' },
  JPY: { bg: '#ffffff', fg: '#bc002d', label: 'JP' },
  CHF: { bg: '#dc2626', fg: '#ffffff', label: 'CH' },
  CAD: { bg: '#ef4444', fg: '#ffffff', label: 'CA' },
  NZD: { bg: '#0f172a', fg: '#38bdf8', label: 'NZ' },
};

function WatchlistSymbolIcon({ item }: { item: WatchlistItem }) {
  const d = item.display.toUpperCase();
  const s = item.symbol.toUpperCase();

  if (d.includes('USTEC') || d.includes('NAS100') || d.includes('US100')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--idx" title={d}>
        100
      </span>
    );
  }
  if (d.includes('US30')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--idx" title={d}>
        30
      </span>
    );
  }
  if (d.includes('US500') || d.includes('SPX')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--idx" title={d}>
        500
      </span>
    );
  }
  if (d.startsWith('XAU') || d.startsWith('PAXG') || d.startsWith('XAUT')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--gold" title={d}>
        Au
      </span>
    );
  }
  if (d.startsWith('XAG')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--silver" title={d}>
        Ag
      </span>
    );
  }
  if (d.startsWith('XTI') || d.startsWith('XBR') || d.startsWith('USOIL') || d.startsWith('UKOIL')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--oil" title={d}>
        ●
      </span>
    );
  }
  if (d.startsWith('BTC')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--btc" title={d}>
        ₿
      </span>
    );
  }
  if (d.startsWith('ETH')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--eth" title={d}>
        Ξ
      </span>
    );
  }
  if (d.startsWith('SOL')) {
    return (
      <span className="of-wl-symicon of-wl-symicon--sol" title={d}>
        S
      </span>
    );
  }

  if (/^[A-Z]{6}$/.test(d) && item.category === 'forex') {
    const base = d.slice(0, 3);
    const quote = d.slice(3, 6);
    const bStyle = CCY_PALETTE[base] || { bg: '#2563eb', fg: '#ffffff', label: base.slice(0, 2) };
    const qStyle = CCY_PALETTE[quote] || { bg: '#dc2626', fg: '#ffffff', label: quote.slice(0, 2) };
    return (
      <span className="of-wl-fxpair" title={d}>
        <span
          className="of-wl-fxdot of-wl-fxdot--quote"
          style={{ background: qStyle.bg, color: qStyle.fg }}
        >
          {qStyle.label}
        </span>
        <span
          className="of-wl-fxdot of-wl-fxdot--base"
          style={{ background: bStyle.bg, color: bStyle.fg }}
        >
          {bStyle.label}
        </span>
      </span>
    );
  }

  return (
    <span className="of-wl-symicon of-wl-symicon--generic" title={d}>
      {d.slice(0, 2)}
    </span>
  );
}

function isJpyPair(display: string): boolean {
  const d = display.toUpperCase();
  return /^[A-Z]{3}JPY$/.test(d) || d.includes('JPY');
}

function isStandardFx(item: WatchlistItem): boolean {
  const d = item.display.toUpperCase();
  return (
    item.category === 'forex' &&
    /^[A-Z]{6}$/.test(d) &&
    !d.startsWith('XAU') &&
    !d.startsWith('XAG') &&
    !d.startsWith('XTI') &&
    !d.startsWith('XBR')
  );
}

function formatPriceNodes(price: number | null, item: WatchlistItem) {
  if (price === null || !Number.isFinite(price)) return '--';
  if (isStandardFx(item)) {
    const digits = isJpyPair(item.display) ? 3 : 5;
    const fixed = price.toFixed(digits);
    return (
      <>
        <span>{fixed.slice(0, -1)}</span>
        <sup className="of-wl-pip">{fixed.slice(-1)}</sup>
      </>
    );
  }
  const abs = Math.abs(price);
  if (abs >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (abs >= 10) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  }
  if (abs >= 1) {
    return price.toFixed(4);
  }
  return price.toFixed(5);
}

function formatChangeValue(change: number | null, item: WatchlistItem): string {
  if (change === null || !Number.isFinite(change)) return '--';
  const abs = Math.abs(change);
  let formatted: string;
  if (isStandardFx(item)) {
    formatted = change.toFixed(isJpyPair(item.display) ? 3 : 5);
  } else if (abs >= 100) {
    formatted = change.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } else if (abs >= 1) {
    formatted = change.toFixed(2);
  } else {
    formatted = change.toFixed(4);
  }
  return change > 0 ? `+${formatted}` : formatted;
}

function formatCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

export function WatchlistPanel({
  items,
  groups,
  activeSymbol,
  quotesBySymbol,
  onClose,
  onSelectSymbol,
  onOpenSymbolSearch,
  hasSymbol,
  getItem,
  addItem,
  removeItem,
  toggleItem,
  setItemGroup,
  moveItem,
  toggleFlag,
  addGroup,
  renameGroup,
  removeGroup,
  moveGroup,
  toggleGroupCollapsed,
  setAllCollapsed,
  clearAll,
}: WatchlistPanelProps) {
  const { locale, t, tf } = useLocale();
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [topFilterId, setTopFilterId] = useState<'all' | string>('all');
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(true);
  const [filterText, setFilterText] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [sortBy, setSortBy] = useState<{ key: WatchlistSortKey; dir: 'asc' | 'desc' } | null>(null);

  const [creatingTopGroup, setCreatingTopGroup] = useState(false);
  const [newTopName, setNewTopName] = useState('');

  const [creatingSubParentId, setCreatingSubParentId] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');

  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [moveMenuSymbol, setMoveMenuSymbol] = useState<string | null>(null);
  const [ungroupedCollapsed, setUngroupedCollapsed] = useState(false);

  const [dragState, setDragState] = useState<DragPayload | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const dragPayloadRef = useRef<DragPayload | null>(null);

  const [searchHits, setSearchHits] = useState<SearchSymbolHit[]>([]);
  const [searching, setSearching] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest('.of-wl-popover-anchor')) {
        setListMenuOpen(false);
        setMoreMenuOpen(false);
        setMoveMenuSymbol(null);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => {
    if (selectedGroupId && !groups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(null);
    }
    if (topFilterId !== 'all' && !groups.some((g) => g.id === topFilterId && !g.parentId)) {
      setTopFilterId('all');
    }
  }, [groups, selectedGroupId, topFilterId]);

  useEffect(() => {
    const q = filterText.trim();
    if (q.length < 1) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q,
          market: 'all',
          category: 'all',
          limit: '36',
        });
        const res = await fetch(`/api/market/search?${params.toString()}`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { items?: SearchSymbolHit[] };
        if (!cancelled) {
          setSearchHits(Array.isArray(json.items) ? json.items : []);
        }
      } catch {
        if (!cancelled) setSearchHits([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filterText]);

  const normalizedActive = toFullSymbol(activeSymbol);
  const qLower = filterText.trim().toLowerCase();

  const topGroups = useMemo(() => groups.filter((g) => !g.parentId), [groups]);

  const subGroupsByParent = useMemo(() => {
    const map = new Map<string, WatchlistGroup[]>();
    for (const g of groups) {
      if (!g.parentId) continue;
      const list = map.get(g.parentId) ?? [];
      list.push(g);
      map.set(g.parentId, list);
    }
    return map;
  }, [groups]);

  const allCollapsed = useMemo(
    () => groups.length > 0 && groups.every((g) => Boolean(g.collapsed)),
    [groups]
  );

  const selectedGroup = selectedGroupId
    ? groups.find((g) => g.id === selectedGroupId) ?? null
    : null;
  const selectedGroupPath = getWatchlistGroupPathLabel(groups, selectedGroup?.id);

  const rows: WatchlistQuoteRow[] = useMemo(() => {
    return items.map((item) => {
      const q = quotesBySymbol[item.symbol];
      const lp = typeof q?.lp === 'number' && Number.isFinite(q.lp) ? q.lp : null;
      const chp = typeof q?.chp === 'number' && Number.isFinite(q.chp) ? q.chp : null;
      let ch: number | null = typeof q?.ch === 'number' && Number.isFinite(q.ch) ? q.ch : null;
      if (ch === null && lp !== null && chp !== null && chp !== -100) {
        ch = lp - lp / (1 + chp / 100);
      }
      return {
        ...item,
        price: lp,
        change: ch,
        changePct: chp,
        volume: typeof q?.volume === 'number' ? formatCompact(q.volume) : '--',
      };
    });
  }, [items, quotesBySymbol]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (onlyFlagged && !r.flagged) return false;
      if (!qLower) return true;
      return (
        r.symbol.toLowerCase().includes(qLower) ||
        r.display.toLowerCase().includes(qLower) ||
        r.venue.toLowerCase().includes(qLower) ||
        r.categoryLabel.toLowerCase().includes(qLower)
      );
    });
  }, [rows, onlyFlagged, qLower]);

  const groupIdSet = useMemo(() => new Set(groups.map((g) => g.id)), [groups]);

  const rowsByGroupId = useMemo(() => {
    const map = new Map<string, WatchlistQuoteRow[]>();
    const ungrouped: WatchlistQuoteRow[] = [];
    for (const r of filteredRows) {
      if (r.groupId && groupIdSet.has(r.groupId)) {
        const arr = map.get(r.groupId) ?? [];
        arr.push(r);
        map.set(r.groupId, arr);
      } else {
        ungrouped.push(r);
      }
    }
    return { map, ungrouped };
  }, [filteredRows, groupIdSet]);

  const openSearchForGroup = (groupId?: string | null, queryOverride?: string) => {
    const targetId = groupId !== undefined ? groupId : selectedGroup?.id ?? null;
    const targetLabel = getWatchlistGroupPathLabel(groups, targetId);
    onOpenSymbolSearch({
      query: queryOverride ?? filterText.trim(),
      fromWatchlist: true,
      targetGroupId: targetId ?? null,
      targetGroupName: targetLabel,
    });
  };

  const handleCreateTopSubmit = () => {
    const created = addGroup(newTopName, null);
    if (created) {
      setSelectedGroupId(created.id);
    }
    setNewTopName('');
    setCreatingTopGroup(false);
  };

  const handleCreateSubSubmit = (parentId: string) => {
    const created = addGroup(newSubName, parentId);
    if (created) {
      setSelectedGroupId(created.id);
    }
    setNewSubName('');
    setCreatingSubParentId(null);
  };

  const handleRenameSubmit = (groupId: string) => {
    if (renameText.trim()) {
      renameGroup(groupId, renameText);
    }
    setRenamingGroupId(null);
    setRenameText('');
  };

  const visibleTopGroups = useMemo(() => {
    if (topFilterId === 'all') return topGroups;
    return topGroups.filter((g) => g.id === topFilterId);
  }, [topGroups, topFilterId]);

  const activeTopFilterGroup =
    topFilterId === 'all' ? null : topGroups.find((g) => g.id === topFilterId) ?? null;

  const isFiltering = Boolean(qLower) || onlyFlagged;

  const toggleSort = (key: WatchlistSortKey) => {
    setSortBy((cur) => {
      const defaultDir: 'asc' | 'desc' = key === 'symbol' ? 'asc' : 'desc';
      if (!cur || cur.key !== key) return { key, dir: defaultDir };
      if (cur.dir === defaultDir) {
        return { key, dir: defaultDir === 'asc' ? 'desc' : 'asc' };
      }
      return null;
    });
  };

  const sortRows = (list: WatchlistQuoteRow[]): WatchlistQuoteRow[] => {
    if (!sortBy || list.length <= 1) return list;
    const { key, dir } = sortBy;
    const factor = dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (key === 'symbol') {
        return factor * a.display.localeCompare(b.display, 'en-US');
      }
      const va = key === 'price' ? a.price : key === 'change' ? a.change : a.changePct;
      const vb = key === 'price' ? b.price : key === 'change' ? b.change : b.changePct;
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return factor * (va - vb);
    });
  };

  const getVisibleOrderIfSorted = (): string[] | undefined => {
    if (!sortBy) return undefined;
    const order: string[] = [];
    for (const g of visibleTopGroups) {
      for (const r of sortRows(rowsByGroupId.map.get(g.id) ?? [])) {
        order.push(r.symbol);
      }
      for (const sub of subGroupsByParent.get(g.id) ?? []) {
        for (const r of sortRows(rowsByGroupId.map.get(sub.id) ?? [])) {
          order.push(r.symbol);
        }
      }
    }
    for (const r of sortRows(rowsByGroupId.ungrouped)) {
      order.push(r.symbol);
    }
    return order;
  };

  const beginDrag = (e: React.DragEvent, payload: DragPayload, label: string) => {
    dragPayloadRef.current = payload;
    setDragState(payload);
    setMoveMenuSymbol(null);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', label);
      } catch {
        // ignore if synthetic drag event lacks mutable DataTransfer
      }
    }
  };

  const clearDrag = () => {
    dragPayloadRef.current = null;
    setDragState(null);
    setDropIndicator(null);
  };

  const getMidpointPos = (e: React.DragEvent<HTMLElement>): 'before' | 'after' => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  };

  const renderMoveMenu = (row: WatchlistQuoteRow) => (
    <div
      className="of-wl-popover of-wl-move-popover"
      data-testid={`watchlist-move-menu-${row.display}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="of-wl-popover-title">{t('移动到分类', 'Move to Group')}</div>
      <button
        type="button"
        className={`of-wl-popover-item ${!row.groupId ? 'active' : ''}`}
        onClick={() => {
          setItemGroup(row.symbol, null);
          setMoveMenuSymbol(null);
        }}
      >
        <span>{t('未分类', 'Ungrouped')}</span>
        {!row.groupId && <Check size={12} />}
      </button>
      {topGroups.map((tg) => {
        const subs = subGroupsByParent.get(tg.id) ?? [];
        return (
          <div key={tg.id}>
            <button
              type="button"
              className={`of-wl-popover-item ${row.groupId === tg.id ? 'active' : ''}`}
              onClick={() => {
                setItemGroup(row.symbol, tg.id);
                setMoveMenuSymbol(null);
              }}
            >
              <span>{tg.name}</span>
              {row.groupId === tg.id && <Check size={12} />}
            </button>
            {subs.map((sg) => (
              <button
                key={sg.id}
                type="button"
                className={`of-wl-popover-item is-sub ${row.groupId === sg.id ? 'active' : ''}`}
                onClick={() => {
                  setItemGroup(row.symbol, sg.id);
                  setMoveMenuSymbol(null);
                }}
              >
                <span>└ {sg.name}</span>
                {row.groupId === sg.id && <Check size={12} />}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );

  const renderSymbolRow = (r: WatchlistQuoteRow, indentSub = false) => {
    const isActive = r.symbol === normalizedActive;
    const chPositive = (r.changePct ?? r.change ?? 0) >= 0;
    const hasQuote = r.price !== null;
    const moveOpen = moveMenuSymbol === r.symbol;
    const isDragging = dragState?.type === 'item' && dragState.symbol === r.symbol;
    const itemDropPos =
      dropIndicator?.kind === 'item' && dropIndicator.symbol === r.symbol
        ? dropIndicator.position
        : null;

    return (
      <div
        key={r.symbol}
        data-testid={`watchlist-row-${r.display}`}
        draggable={!isFiltering}
        className={`of-wl-row ${isActive ? 'is-active' : ''} ${indentSub ? 'is-sub-item' : ''} ${
          isDragging ? 'is-dragging' : ''
        } ${itemDropPos === 'before' ? 'is-drop-before' : ''} ${
          itemDropPos === 'after' ? 'is-drop-after' : ''
        }`}
        onClick={() => onSelectSymbol(r.symbol)}
        onDragStart={(e) => beginDrag(e, { type: 'item', symbol: r.symbol }, r.display)}
        onDragOver={(e) => {
          const payload = dragPayloadRef.current;
          if (!payload || payload.type !== 'item' || payload.symbol === r.symbol) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          const position = getMidpointPos(e);
          setDropIndicator((cur) =>
            cur?.kind === 'item' && cur.symbol === r.symbol && cur.position === position
              ? cur
              : { kind: 'item', symbol: r.symbol, position }
          );
        }}
        onDrop={(e) => {
          const payload = dragPayloadRef.current;
          if (!payload || payload.type !== 'item' || payload.symbol === r.symbol) return;
          e.preventDefault();
          e.stopPropagation();
          const position = getMidpointPos(e);
          const visibleOrder = getVisibleOrderIfSorted();
          moveItem(
            payload.symbol,
            { kind: 'item', targetSymbol: r.symbol, position },
            visibleOrder
          );
          if (sortBy) setSortBy(null);
          clearDrag();
        }}
        onDragEnd={clearDrag}
      >
        <button
          type="button"
          className={`of-wl-flag-btn ${r.flagged ? 'is-flagged' : ''}`}
          data-testid={`watchlist-flag-${r.display}`}
          title={r.flagged ? t('取消标记', 'Remove flag') : t('添加红色标记', 'Flag symbol')}
          onClick={(e) => {
            e.stopPropagation();
            toggleFlag(r.symbol);
          }}
        >
          <span className="of-wl-flag-ribbon" />
        </button>

        <div className="of-wl-col-sym">
          <WatchlistSymbolIcon item={r} />
          <span className="of-wl-sym-name" title={`${r.symbol} · ${r.venue}`}>
            {r.display}
          </span>
          <span
            className={`of-wl-live-dot ${hasQuote ? 'is-live' : ''}`}
            title={hasQuote ? t('实时行情已连接', 'Live feed connected') : t('等待报价', 'Waiting for quote')}
          />
        </div>

        <div className="of-wl-col-num of-mono">{formatPriceNodes(r.price, r)}</div>

        <div
          className={`of-wl-col-num of-mono ${
            r.change !== null ? (chPositive ? 'of-up' : 'of-down') : 'of-wl-muted'
          }`}
        >
          {formatChangeValue(r.change, r)}
        </div>

        <div
          className={`of-wl-col-num of-wl-col-pct of-mono ${
            r.changePct !== null ? (chPositive ? 'of-up' : 'of-down') : 'of-wl-muted'
          }`}
        >
          {r.changePct !== null ? `${r.changePct.toFixed(2)}%` : '--'}
        </div>

        <div className="of-wl-row-actions of-wl-popover-anchor">
          <button
            type="button"
            className="of-wl-row-act-btn"
            data-testid={`watchlist-move-${r.display}`}
            title={t('移动分类 / 子分类', 'Move to group')}
            onClick={(e) => {
              e.stopPropagation();
              setMoveMenuSymbol((cur) => (cur === r.symbol ? null : r.symbol));
            }}
          >
            <FolderInput size={12} />
          </button>
          <button
            type="button"
            className="of-wl-row-act-btn danger"
            data-testid={`watchlist-remove-${r.display}`}
            title={tf('从自选删除 {sym}', 'Remove {sym}', { sym: r.display })}
            onClick={(e) => {
              e.stopPropagation();
              removeItem(r.symbol);
            }}
          >
            <X size={12} />
          </button>
          {moveOpen && renderMoveMenu(r)}
        </div>
      </div>
    );
  };

  return (
    <div ref={rootRef} className="of-wl-root" data-testid="watchlist-panel">
      {/* Figure 1 Header: Watchlist dropdown + '+' / expand-all / '...' / close */}
      <div className="of-wl-header">
        <div className="of-wl-popover-anchor" style={{ position: 'relative' }}>
          <button
            type="button"
            className="of-wl-list-btn"
            data-testid="watchlist-selector-btn"
            onClick={() => {
              setMoreMenuOpen(false);
              setListMenuOpen((o) => !o);
            }}
            title={t('选择自选表视图 / 分类', 'Select watchlist / group')}
          >
            <span>{activeTopFilterGroup ? activeTopFilterGroup.name : t('自选列表', 'Watchlist')}</span>
            <ChevronDown size={13} />
          </button>

          {listMenuOpen && (
            <div className="of-wl-popover of-wl-list-popover" data-testid="watchlist-selector-menu">
              <button
                type="button"
                className={`of-wl-popover-item ${topFilterId === 'all' ? 'active' : ''}`}
                onClick={() => {
                  setTopFilterId('all');
                  setListMenuOpen(false);
                }}
              >
                <span>{t('Watchlist（全部分类）', 'Watchlist (All Groups)')}</span>
                <span className="of-mono of-wl-muted">{items.length}</span>
              </button>
              <div className="of-wl-popover-divider" />
              {topGroups.map((tg) => (
                <button
                  key={tg.id}
                  type="button"
                  className={`of-wl-popover-item ${topFilterId === tg.id ? 'active' : ''}`}
                  onClick={() => {
                    setTopFilterId(tg.id);
                    setSelectedGroupId(tg.id);
                    setListMenuOpen(false);
                  }}
                >
                  <span>{tg.name}</span>
                  {topFilterId === tg.id && <Check size={12} />}
                </button>
              ))}
              <div className="of-wl-popover-divider" />
              <button
                type="button"
                className="of-wl-popover-item"
                onClick={() => {
                  setListMenuOpen(false);
                  setCreatingTopGroup(true);
                  setNewTopName('');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Plus size={12} /> {t('新建主分类', 'New Group')}
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="of-wl-head-actions of-wl-popover-anchor">
          <button
            type="button"
            className="of-wl-icon-btn"
            data-testid="watchlist-add-btn"
            onClick={() => openSearchForGroup()}
            title={
              selectedGroupPath
                ? tf('添加商品到「{g}」', 'Add symbol to "{g}"', { g: selectedGroupPath })
                : t('添加商品到自选列表', 'Add symbol to watchlist')
            }
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="of-wl-icon-btn"
            data-testid="watchlist-expand-toggle-btn"
            onClick={() => setAllCollapsed(!allCollapsed)}
            title={allCollapsed ? t('展开全部分类', 'Expand all') : t('折叠全部分类', 'Collapse all')}
          >
            <Scan size={15} />
          </button>
          <button
            type="button"
            className="of-wl-icon-btn"
            data-testid="watchlist-more-btn"
            onClick={() => {
              setListMenuOpen(false);
              setMoreMenuOpen((o) => !o);
            }}
            title={t('更多操作', 'More actions')}
          >
            <MoreHorizontal size={16} />
          </button>
          <button
            type="button"
            className="of-wl-icon-btn"
            onClick={onClose}
            title={t('关闭自选列表', 'Close watchlist')}
          >
            <X size={15} />
          </button>

          {moreMenuOpen && (
            <div className="of-wl-popover of-wl-more-popover" data-testid="watchlist-more-menu">
              <button
                type="button"
                className="of-wl-popover-item"
                data-testid="watchlist-menu-new-group"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setCreatingTopGroup(true);
                  setNewTopName('');
                }}
              >
                <span>{t('+ 新建主分类', '+ New Group')}</span>
              </button>
              <button
                type="button"
                className="of-wl-popover-item"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setAllCollapsed(false);
                }}
              >
                <span>{t('展开全部分类', 'Expand All')}</span>
              </button>
              <button
                type="button"
                className="of-wl-popover-item"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setAllCollapsed(true);
                }}
              >
                <span>{t('折叠全部分类', 'Collapse All')}</span>
              </button>
              <button
                type="button"
                className="of-wl-popover-item"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setShowSearchBar((s) => !s);
                }}
              >
                <span>{showSearchBar ? t('隐藏搜索框', 'Hide Search') : t('显示搜索框', 'Show Search')}</span>
              </button>
              {items.length > 0 && (
                <>
                  <div className="of-wl-popover-divider" />
                  <button
                    type="button"
                    className="of-wl-popover-item danger"
                    data-testid="watchlist-clear-btn"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      clearAll();
                    }}
                  >
                    <span>{t('清空全部商品', 'Clear All Symbols')}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact search + quick-add bar */}
      {showSearchBar && (
        <div className="of-wl-search-wrap">
          <div className="of-wl-search-box">
            <Search size={13} className="of-wl-search-icon" />
            <input
              className="of-wl-search-input"
              data-testid="watchlist-search-input"
              placeholder={t('筛选自选或全市场搜索 (如 BTC, EURUSD, USTEC)...', 'Filter or search symbols (e.g. BTC, ETH)...')}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
            {filterText && (
              <button
                type="button"
                className="of-wl-search-clear"
                onClick={() => setFilterText('')}
                title={t('清空搜索', 'Clear')}
              >
                <X size={12} />
              </button>
            )}
          </div>
          {normalizedActive && !hasSymbol(normalizedActive) && (
            <div className="of-wl-quickadd">
              <span className="of-mono of-wl-quickadd-sym" title={normalizedActive}>
                {t('当前:', 'Active:')} {normalizedActive}
              </span>
              <button
                type="button"
                className="of-wl-quickadd-btn"
                data-testid="watchlist-add-active-btn"
                onClick={() =>
                  addItem(
                    symbolStringToWatchlistItem(normalizedActive),
                    selectedGroup?.id ?? undefined
                  )
                }
              >
                <Plus size={11} />
                <span>{selectedGroup ? tf('加入「{g}」', 'Add to "{g}"', { g: selectedGroup.name }) : t('加入自选', 'Add')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Column Headers matching Figure 1: [Flag] 商品 | 最新价 | 涨跌 | 涨跌% */}
      <div className="of-wl-colhead">
        <button
          type="button"
          className={`of-wl-flag-filter-btn ${onlyFlagged ? 'active' : ''}`}
          data-testid="watchlist-flag-filter-btn"
          title={onlyFlagged ? t('显示全部商品', 'Show all') : t('仅看已标记商品', 'Show flagged only')}
          onClick={() => setOnlyFlagged((f) => !f)}
        >
          <Bookmark size={12} fill={onlyFlagged ? 'currentColor' : 'none'} />
        </button>
        {(
          [
            { key: 'symbol', label: t('商品', 'Symbol'), alignRight: false },
            { key: 'price', label: t('最新价', 'Last'), alignRight: true },
            { key: 'change', label: t('涨跌', 'Chg'), alignRight: true },
            { key: 'changePct', label: t('涨跌%', 'Chg%'), alignRight: true },
          ] as const
        ).map((col) => {
          const activeSort = sortBy?.key === col.key ? sortBy.dir : null;
          return (
            <button
              key={col.key}
              type="button"
              data-testid={`watchlist-sort-${col.key}`}
              className={`of-wl-colhead-btn ${col.alignRight ? 'right' : ''} ${
                activeSort ? 'is-sorted' : ''
              }`}
              title={t('点击切换排序（自定义 → 降/升序）', 'Click to toggle sort')}
              onClick={() => toggleSort(col.key)}
            >
              <span>{col.label}</span>
              {activeSort === 'asc' && <ArrowUp size={11} className="of-wl-sort-icon" />}
              {activeSort === 'desc' && <ArrowDown size={11} className="of-wl-sort-icon" />}
            </button>
          );
        })}
      </div>

      {/* Scrollable Accordion List */}
      <div className="of-wl-list" data-testid="watchlist-list">
        {creatingTopGroup && (
          <form
            className="of-wl-inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateTopSubmit();
            }}
          >
            <input
              className="of-wl-inline-input"
              data-testid="watchlist-new-group-input"
              placeholder={t('输入主分类名...', 'Group name...')}
              autoFocus
              maxLength={28}
              value={newTopName}
              onChange={(e) => setNewTopName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setCreatingTopGroup(false);
                  setNewTopName('');
                }
              }}
            />
            <button
              type="submit"
              className="of-wl-sec-btn"
              data-testid="watchlist-new-group-save"
              title="确认"
            >
              <Check size={12} />
            </button>
            <button
              type="button"
              className="of-wl-sec-btn danger"
              onClick={() => {
                setCreatingTopGroup(false);
                setNewTopName('');
              }}
              title="取消"
            >
              <X size={12} />
            </button>
          </form>
        )}

        {visibleTopGroups.map((g) => {
          const directItems = sortRows(rowsByGroupId.map.get(g.id) ?? []);
          const subGroups = subGroupsByParent.get(g.id) ?? [];
          const subMatchesTotal = subGroups.reduce(
            (sum, sub) => sum + (rowsByGroupId.map.get(sub.id)?.length ?? 0),
            0
          );
          const totalMatches = directItems.length + subMatchesTotal;

          if (isFiltering && totalMatches === 0) {
            return null;
          }

          const isExpanded = isFiltering ? true : !g.collapsed;
          const isSelected = selectedGroupId === g.id;
          const isRenamingTop = renamingGroupId === g.id;
          const isDraggingTop = dragState?.type === 'top-group' && dragState.groupId === g.id;
          const topDropPos =
            dropIndicator?.kind === 'top-group' && dropIndicator.groupId === g.id
              ? dropIndicator.position
              : null;

          return (
            <div key={g.id} className="of-wl-group-block">
              <div
                draggable={!isRenamingTop && !creatingTopGroup && topFilterId === 'all' && !isFiltering}
                className={`of-wl-section ${isSelected ? 'is-selected' : ''} ${
                  isDraggingTop ? 'is-dragging' : ''
                } ${topDropPos === 'before' ? 'is-drop-before' : ''} ${
                  topDropPos === 'after' ? 'is-drop-after' : ''
                } ${topDropPos === 'into' ? 'is-drop-into' : ''}`}
                data-testid={`watchlist-section-${g.id}`}
                onClick={() => {
                  if (isRenamingTop) return;
                  setSelectedGroupId(g.id);
                  toggleGroupCollapsed(g.id);
                }}
                onDragStart={(e) => beginDrag(e, { type: 'top-group', groupId: g.id }, g.name)}
                onDragOver={(e) => {
                  const payload = dragPayloadRef.current;
                  if (!payload) return;
                  if (payload.type === 'item' || payload.type === 'sub-group') {
                    e.preventDefault();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    setDropIndicator((cur) =>
                      cur?.kind === 'top-group' && cur.groupId === g.id && cur.position === 'into'
                        ? cur
                        : { kind: 'top-group', groupId: g.id, position: 'into' }
                    );
                  } else if (payload.type === 'top-group' && payload.groupId !== g.id) {
                    e.preventDefault();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    const position = getMidpointPos(e);
                    setDropIndicator((cur) =>
                      cur?.kind === 'top-group' &&
                      cur.groupId === g.id &&
                      cur.position === position
                        ? cur
                        : { kind: 'top-group', groupId: g.id, position }
                    );
                  }
                }}
                onDrop={(e) => {
                  const payload = dragPayloadRef.current;
                  if (!payload) return;
                  if (payload.type === 'item') {
                    e.preventDefault();
                    e.stopPropagation();
                    const visibleOrder = getVisibleOrderIfSorted();
                    moveItem(payload.symbol, { kind: 'group', groupId: g.id }, visibleOrder);
                    if (sortBy) setSortBy(null);
                    clearDrag();
                  } else if (payload.type === 'sub-group') {
                    e.preventDefault();
                    e.stopPropagation();
                    moveGroup(payload.groupId, { kind: 'into-parent', parentGroupId: g.id });
                    clearDrag();
                  } else if (payload.type === 'top-group' && payload.groupId !== g.id) {
                    e.preventDefault();
                    e.stopPropagation();
                    const position = getMidpointPos(e);
                    moveGroup(payload.groupId, {
                      kind: 'group',
                      targetGroupId: g.id,
                      position,
                    });
                    clearDrag();
                  }
                }}
                onDragEnd={clearDrag}
              >
                <span className="of-wl-chevron">
                  {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>

                {isRenamingTop ? (
                  <form
                    className="of-wl-inline-rename"
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRenameSubmit(g.id);
                    }}
                  >
                    <input
                      className="of-wl-inline-input"
                      data-testid="watchlist-rename-input"
                      autoFocus
                      maxLength={28}
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={() => handleRenameSubmit(g.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setRenamingGroupId(null);
                          setRenameText('');
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className="of-wl-sec-btn"
                      onMouseDown={(e) => e.preventDefault()}
                      title="保存"
                    >
                      <Check size={12} />
                    </button>
                  </form>
                ) : (
                  <>
                    <span
                      className="of-wl-sec-title"
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenamingGroupId(g.id);
                        setRenameText(g.name);
                      }}
                    >
                      {g.name}
                    </span>

                    <div className="of-wl-sec-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="of-wl-sec-btn"
                        data-testid={`watchlist-add-sub-${g.id}`}
                        title={tf('在「{g}」下添加子分类', 'Add subgroup in "{g}"', { g: g.name })}
                        onClick={() => {
                          setSelectedGroupId(g.id);
                          if (g.collapsed) toggleGroupCollapsed(g.id);
                          setRenamingGroupId(null);
                          setCreatingSubParentId(g.id);
                          setNewSubName('');
                        }}
                      >
                        <FolderPlus size={12} />
                      </button>
                      <button
                        type="button"
                        className="of-wl-sec-btn"
                        data-testid={`watchlist-add-sym-${g.id}`}
                        title={tf('添加商品到「{g}」', 'Add symbol to "{g}"', { g: g.name })}
                        onClick={() => {
                          setSelectedGroupId(g.id);
                          openSearchForGroup(g.id);
                        }}
                      >
                        <Plus size={12} />
                      </button>
                      <button
                        type="button"
                        className="of-wl-sec-btn"
                        data-testid={`watchlist-rename-group-${g.id}`}
                        title={tf('重命名「{g}」', 'Rename "{g}"', { g: g.name })}
                        onClick={() => {
                          setCreatingSubParentId(null);
                          setRenamingGroupId(g.id);
                          setRenameText(g.name);
                        }}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        className="of-wl-sec-btn danger"
                        data-testid={`watchlist-delete-group-${g.id}`}
                        title={tf('删除「{g}」', 'Delete "{g}"', { g: g.name })}
                        onClick={() => removeGroup(g.id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {isExpanded && (
                <div className="of-wl-group-body">
                  {creatingSubParentId === g.id && (
                    <form
                      className="of-wl-inline-form is-sub"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleCreateSubSubmit(g.id);
                      }}
                    >
                      <input
                        className="of-wl-inline-input"
                        data-testid="watchlist-new-sub-input"
                        placeholder={tf('在 {g} 下新建子分类...', 'New subgroup in {g}...', { g: g.name })}
                        autoFocus
                        maxLength={28}
                        value={newSubName}
                        onChange={(e) => setNewSubName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setCreatingSubParentId(null);
                            setNewSubName('');
                          }
                        }}
                      />
                      <button
                        type="submit"
                        className="of-wl-sec-btn"
                        data-testid="watchlist-new-sub-save"
                        onMouseDown={(e) => e.preventDefault()}
                        title="确认创建子分类"
                      >
                        <Check size={12} />
                      </button>
                      <button
                        type="button"
                        className="of-wl-sec-btn danger"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCreatingSubParentId(null);
                          setNewSubName('');
                        }}
                        title="取消"
                      >
                        <X size={12} />
                      </button>
                    </form>
                  )}

                  {directItems.map((r) => renderSymbolRow(r, false))}

                  {subGroups.map((sub) => {
                    const subItems = sortRows(rowsByGroupId.map.get(sub.id) ?? []);
                    if (isFiltering && subItems.length === 0) return null;

                    const subExpanded = isFiltering ? true : !sub.collapsed;
                    const subSelected = selectedGroupId === sub.id;
                    const isRenamingSub = renamingGroupId === sub.id;
                    const isDraggingSub = dragState?.type === 'sub-group' && dragState.groupId === sub.id;
                    const subDropPos =
                      dropIndicator?.kind === 'sub-group' && dropIndicator.groupId === sub.id
                        ? dropIndicator.position
                        : null;

                    return (
                      <div key={sub.id} className="of-wl-sub-block">
                        <div
                          draggable={!isRenamingSub && !isFiltering}
                          className={`of-wl-subsection ${subSelected ? 'is-selected' : ''} ${
                            isDraggingSub ? 'is-dragging' : ''
                          } ${subDropPos === 'before' ? 'is-drop-before' : ''} ${
                            subDropPos === 'after' ? 'is-drop-after' : ''
                          } ${subDropPos === 'into' ? 'is-drop-into' : ''}`}
                          data-testid={`watchlist-section-${sub.id}`}
                          onClick={() => {
                            if (isRenamingSub) return;
                            setSelectedGroupId(sub.id);
                            toggleGroupCollapsed(sub.id);
                          }}
                          onDragStart={(e) =>
                            beginDrag(
                              e,
                              { type: 'sub-group', groupId: sub.id, parentId: g.id },
                              sub.name
                            )
                          }
                          onDragOver={(e) => {
                            const payload = dragPayloadRef.current;
                            if (!payload) return;
                            if (payload.type === 'item') {
                              e.preventDefault();
                              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                              setDropIndicator((cur) =>
                                cur?.kind === 'sub-group' &&
                                cur.groupId === sub.id &&
                                cur.position === 'into'
                                  ? cur
                                  : { kind: 'sub-group', groupId: sub.id, position: 'into' }
                              );
                            } else if (payload.type === 'sub-group' && payload.groupId !== sub.id) {
                              e.preventDefault();
                              if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                              const position = getMidpointPos(e);
                              setDropIndicator((cur) =>
                                cur?.kind === 'sub-group' &&
                                cur.groupId === sub.id &&
                                cur.position === position
                                  ? cur
                                  : { kind: 'sub-group', groupId: sub.id, position }
                              );
                            }
                          }}
                          onDrop={(e) => {
                            const payload = dragPayloadRef.current;
                            if (!payload) return;
                            if (payload.type === 'item') {
                              e.preventDefault();
                              e.stopPropagation();
                              const visibleOrder = getVisibleOrderIfSorted();
                              moveItem(
                                payload.symbol,
                                { kind: 'group', groupId: sub.id },
                                visibleOrder
                              );
                              if (sortBy) setSortBy(null);
                              clearDrag();
                            } else if (payload.type === 'sub-group' && payload.groupId !== sub.id) {
                              e.preventDefault();
                              e.stopPropagation();
                              const position = getMidpointPos(e);
                              moveGroup(payload.groupId, {
                                kind: 'group',
                                targetGroupId: sub.id,
                                position,
                              });
                              clearDrag();
                            }
                          }}
                          onDragEnd={clearDrag}
                        >
                          <span className="of-wl-sub-branch" aria-hidden="true" />
                          <span className="of-wl-chevron">
                            {subExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          </span>

                          {isRenamingSub ? (
                            <form
                              className="of-wl-inline-rename"
                              onClick={(e) => e.stopPropagation()}
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleRenameSubmit(sub.id);
                              }}
                            >
                              <input
                                className="of-wl-inline-input"
                                data-testid="watchlist-rename-input"
                                autoFocus
                                maxLength={28}
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                onBlur={() => handleRenameSubmit(sub.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setRenamingGroupId(null);
                                    setRenameText('');
                                  }
                                }}
                              />
                              <button
                                type="submit"
                                className="of-wl-sec-btn"
                                data-testid="watchlist-rename-save"
                                onMouseDown={(e) => e.preventDefault()}
                                title="保存名称"
                              >
                                <Check size={12} />
                              </button>
                            </form>
                          ) : (
                            <>
                              <span
                                className="of-wl-sub-title"
                                data-testid={`watchlist-sub-title-${sub.id}`}
                                title="双击重命名子分类"
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingGroupId(sub.id);
                                  setRenameText(sub.name);
                                }}
                              >
                                {sub.name}
                              </span>
                              <span className="of-wl-sub-count of-mono">{subItems.length}</span>
                              <div className="of-wl-sec-actions" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  className="of-wl-sec-btn"
                                  data-testid={`watchlist-add-sym-${sub.id}`}
                                  title={`添加商品到「${g.name} / ${sub.name}」`}
                                  onClick={() => {
                                    setSelectedGroupId(sub.id);
                                    openSearchForGroup(sub.id);
                                  }}
                                >
                                  <Plus size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="of-wl-sec-btn"
                                  data-testid={`watchlist-rename-group-${sub.id}`}
                                  title={`重命名子分类「${sub.name}」`}
                                  onClick={() => {
                                    setCreatingSubParentId(null);
                                    setRenamingGroupId(sub.id);
                                    setRenameText(sub.name);
                                  }}
                                >
                                  <Pencil size={11} />
                                </button>
                                <button
                                  type="button"
                                  className="of-wl-sec-btn danger"
                                  data-testid={`watchlist-delete-group-${sub.id}`}
                                  title={`删除子分类「${sub.name}」`}
                                  onClick={() => removeGroup(sub.id)}
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {subExpanded && (
                          <div className="of-wl-sub-body">
                            {subItems.length > 0
                              ? subItems.map((r) => renderSymbolRow(r, true))
                              : !isFiltering && (
                                  <button
                                    type="button"
                                    className="of-wl-empty-hint is-sub"
                                    onClick={() => openSearchForGroup(sub.id)}
                                  >
                                    + {tf('添加商品到「{s}」', 'Add to "{s}"', { s: sub.name })}
                                  </button>
                                )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {directItems.length === 0 &&
                    subGroups.length === 0 &&
                    creatingSubParentId !== g.id &&
                    !isFiltering && (
                      <div className="of-wl-empty-cat-row">
                        <span>{t('暂无商品', 'No symbols')}</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="of-wl-empty-action"
                            onClick={() => openSearchForGroup(g.id)}
                          >
                            + {t('商品', 'Symbol')}
                          </button>
                          <button
                            type="button"
                            className="of-wl-empty-action"
                            onClick={() => {
                              setCreatingSubParentId(g.id);
                              setNewSubName('');
                            }}
                          >
                            + {t('子分类', 'Subgroup')}
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>
          );
        })}

        {/* Ungrouped items */}
        {topFilterId === 'all' &&
          (rowsByGroupId.ungrouped.length > 0 || dragState?.type === 'item') && (
            <div className="of-wl-group-block">
              <div
                className={`of-wl-section ${
                  dropIndicator?.kind === 'ungrouped' ? 'is-drop-into' : ''
                }`}
                data-testid="watchlist-section-ungrouped"
                onClick={() => setUngroupedCollapsed((c) => !c)}
                onDragOver={(e) => {
                  const payload = dragPayloadRef.current;
                  if (!payload || payload.type !== 'item') return;
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  setDropIndicator((cur) =>
                    cur?.kind === 'ungrouped' ? cur : { kind: 'ungrouped', position: 'into' }
                  );
                }}
                onDrop={(e) => {
                  const payload = dragPayloadRef.current;
                  if (!payload || payload.type !== 'item') return;
                  e.preventDefault();
                  e.stopPropagation();
                  const visibleOrder = getVisibleOrderIfSorted();
                  moveItem(payload.symbol, { kind: 'group', groupId: null }, visibleOrder);
                  setUngroupedCollapsed(false);
                  if (sortBy) setSortBy(null);
                  clearDrag();
                }}
              >
                <span className="of-wl-chevron">
                  {!ungroupedCollapsed || isFiltering ? (
                    <ChevronDown size={13} />
                  ) : (
                    <ChevronRight size={13} />
                  )}
                </span>
                <span className="of-wl-sec-title">{t('未分类', 'Ungrouped')}</span>
                <span className="of-wl-sub-count of-mono">{rowsByGroupId.ungrouped.length}</span>
              </div>
              {(!ungroupedCollapsed || isFiltering) &&
                sortRows(rowsByGroupId.ungrouped).map((r) => renderSymbolRow(r, false))}
            </div>
          )}

        {/* Full-market live search hits when user types a query */}
        {qLower.length >= 1 && (
          <div className="of-wl-search-hits">
            <div className="of-wl-search-hits-head">
              <span>{searching ? t('全市场搜索中...', 'Searching...') : tf('全市场添加 ({n})', 'Search Results ({n})', { n: searchHits.length })}</span>
              <button
                type="button"
                className="of-rp-link"
                onClick={() => openSearchForGroup(selectedGroup?.id ?? null, filterText.trim())}
              >
                {t('分类弹窗', 'Full Search')}
              </button>
            </div>
            {searchHits.map((h, i) => {
              const velaSym = toFullSymbol(toVelaSymbol(h.prefix || h.exchange, h.symbol));
              const existingItem = getItem(velaSym);
              const inWatch = hasSymbol(velaSym);
              const inTarget = selectedGroup
                ? (existingItem?.groupId ?? null) === selectedGroup.id
                : inWatch;
              const tickerDisplay = h.ticker || h.symbol;
              return (
                <div
                  key={`${velaSym}-${i}`}
                  className="of-wl-hit-row"
                  onClick={() => onSelectSymbol(velaSym)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="of-wl-hit-sym">{tickerDisplay}</div>
                    <div className="of-wl-hit-desc">{h.description}</div>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                    {h.categoryLabel && (
                      <span className="of-symsearch-badge cat">{translateMarketLabel(h.categoryLabel, locale)}</span>
                    )}
                    <button
                      type="button"
                      data-testid={`watchlist-hit-toggle-${tickerDisplay}`}
                      className={`of-watch-toggle-btn ${inTarget ? 'added' : ''}`}
                      title={
                        selectedGroup
                          ? inTarget
                            ? tf('从「{g}」移出', 'Remove from "{g}"', { g: selectedGroup.name })
                            : tf('加入「{g}」', 'Add to "{g}"', { g: selectedGroup.name })
                          : inWatch
                            ? t('从自选移出', 'Remove from watchlist')
                            : t('加入自选', 'Add to watchlist')
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleItem(
                          searchHitToWatchlistItem(h),
                          selectedGroup?.id ?? undefined
                        );
                      }}
                    >
                      {inTarget ? <Check size={12} /> : <Plus size={12} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
