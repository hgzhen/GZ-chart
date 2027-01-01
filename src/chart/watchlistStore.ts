import { useCallback, useEffect, useState } from 'react';
import {
  getLoadedProvidersMeta,
  toFullSymbol,
  toVelaSymbol,
  type ProvidersMetaPayload,
  type PublicProviderMeta,
  type PublicSourceTabMeta,
} from './marketProvider';
import { notifySyncedStorageChange } from './cloudSync';

export type MarketSourceFilter = string;
export type MarketCategory =
  | 'crypto'
  | 'stock'
  | 'tradfi'
  | 'index'
  | 'forex'
  | 'metal'
  | 'commodity';
export type MarketCategoryFilter = 'all' | MarketCategory;

export type CategoryCountsMap = Partial<Record<MarketCategoryFilter, number>>;

export interface WatchlistGroup {
  id: string;
  name: string;
  parentId?: string | null;
  collapsed?: boolean;
}

export interface WatchlistItem {
  symbol: string;
  display: string;
  venue: string;
  marketKind: string;
  category: MarketCategory;
  categoryLabel: string;
  groupId?: string | null;
  flagged?: boolean;
}

interface WatchlistState {
  items: WatchlistItem[];
  groups: WatchlistGroup[];
  seededDefaults?: boolean;
}

export interface SearchSymbolHit {
  symbol: string;
  ticker?: string;
  exchange: string;
  prefix?: string;
  source?: string;
  market?: string;
  category?: MarketCategory;
  categoryLabel?: string;
  brokerAssetClass?: string | null;
  type: string;
  description: string;
}

const ALL_CATEGORY_ORDER: MarketCategory[] = [
  'crypto',
  'stock',
  'tradfi',
  'index',
  'forex',
  'metal',
  'commodity',
];

const DEFAULT_BINANCE_PREFIXES = new Set(['BINANCE', 'BINANCE_SPOT', 'BINANCE_FUTURES']);

export function getDynamicSourceTabs(
  meta: ProvidersMetaPayload = getLoadedProvidersMeta()
): Array<{ id: MarketSourceFilter; label: string }> {
  const out: Array<{ id: MarketSourceFilter; label: string }> = [{ id: 'all', label: '全部' }];
  const seen = new Set<string>(['all']);
  for (const tab of meta.sourceTabs || []) {
    if (tab.configured === false) continue;
    if (!tab.id || seen.has(tab.id)) continue;
    seen.add(tab.id);
    out.push({ id: tab.id, label: tab.label || tab.id });
  }
  return out;
}

export function getDynamicCategoriesForSource(
  source: MarketSourceFilter,
  meta: ProvidersMetaPayload = getLoadedProvidersMeta()
): Array<{ id: MarketCategoryFilter; label: string }> {
  const configuredTabs = (meta.sourceTabs || []).filter((t) => t.configured !== false);
  if (source !== 'all') {
    const matched = configuredTabs.find((t) => t.id === source || t.marketParam === source);
    if (matched && Array.isArray(matched.categories) && matched.categories.length > 0) {
      return matched.categories.map((c) => ({
        id: c.id as MarketCategoryFilter,
        label: c.label,
      }));
    }
  }

  const labelMap = new Map<string, string>();
  for (const tab of configuredTabs) {
    for (const c of tab.categories || []) {
      if (c.id && c.id !== 'all' && !labelMap.has(c.id)) {
        labelMap.set(c.id, c.label || CATEGORY_LABELS[c.id as MarketCategory] || c.id);
      }
    }
  }

  const merged: Array<{ id: MarketCategoryFilter; label: string }> = [
    { id: 'all', label: '全部分类' },
  ];
  for (const cat of ALL_CATEGORY_ORDER) {
    if (labelMap.has(cat)) {
      merged.push({ id: cat, label: labelMap.get(cat)! });
      labelMap.delete(cat);
    }
  }
  for (const [cat, label] of labelMap.entries()) {
    merged.push({ id: cat as MarketCategoryFilter, label });
  }
  if (merged.length === 1) {
    for (const cat of ALL_CATEGORY_ORDER) {
      merged.push({ id: cat, label: CATEGORY_LABELS[cat] });
    }
  }
  return merged;
}

export const DEFAULT_WATCHLIST: WatchlistItem[] = [];

export const DEFAULT_WATCHLIST_GROUPS: WatchlistGroup[] = [
  { id: 'cat-crypto', name: 'CRYPTO', parentId: null, collapsed: true },
  { id: 'cat-forex', name: 'FOREX', parentId: null, collapsed: false },
  { id: 'cat-goods', name: 'GOODS', parentId: null, collapsed: false },
  { id: 'cat-index', name: 'INDEX', parentId: null, collapsed: true },
  { id: 'cat-cme', name: 'CME', parentId: null, collapsed: true },
];

const LEGACY_STORAGE_KEY = 'gzchart-watchlist-v1';
const STORAGE_KEY = 'gzchart-watchlist-v2';

const CATEGORY_LABELS: Record<MarketCategory, string> = {
  crypto: '加密货币',
  stock: '股票',
  tradfi: 'ETF/传统金融',
  index: '股指',
  forex: '外汇',
  metal: '贵金属',
  commodity: '原油/大宗',
};

function findProviderForPrefix(
  prefix: string,
  meta: ProvidersMetaPayload,
  tickerHint = ''
): { provider: PublicProviderMeta; tab: PublicSourceTabMeta | null } | null {
  const lower = prefix.toLowerCase();
  if (!lower) return null;
  const upperTicker = tickerHint.toUpperCase();
  const isPerp = upperTicker.endsWith('.P') || upperTicker.endsWith('.PERP') || upperTicker.includes('_PERP');
  for (const provider of meta.providers || []) {
    if ((provider.exchanges || []).some((e) => e.toLowerCase() === lower)) {
      const tabs = provider.sourceTabs || [];
      let picked: PublicSourceTabMeta | null = tabs[0] ?? null;
      if (tabs.length > 1) {
        const wantTone = isPerp ? 'futures' : 'spot';
        picked = tabs.find((t) => t.tone === wantTone) ?? picked;
      }
      return { provider, tab: picked };
    }
  }
  return null;
}

function findProviderForHit(
  hit: SearchSymbolHit,
  canonical: string,
  meta: ProvidersMetaPayload
): { provider: PublicProviderMeta; tab: PublicSourceTabMeta | null } | null {
  const ex = (hit.exchange || hit.prefix || (canonical.includes(':') ? canonical.split(':', 2)[0] : '')).toLowerCase();
  const market = (hit.market || '').toLowerCase();
  const source = (hit.source || '').toLowerCase();

  for (const provider of meta.providers || []) {
    if (source && provider.id.toLowerCase() === source) {
      const tab =
        provider.sourceTabs?.find(
          (t) =>
            (market && (t.id.toLowerCase() === market || t.marketParam?.toLowerCase() === market))
        ) ??
        provider.sourceTabs?.[0] ??
        null;
      return { provider, tab };
    }
  }
  for (const provider of meta.providers || []) {
    if (market) {
      const tab = provider.sourceTabs?.find(
        (t) => t.id.toLowerCase() === market || t.marketParam?.toLowerCase() === market
      );
      if (tab) return { provider, tab };
    }
  }
  if (ex) {
    const byEx = findProviderForPrefix(ex, meta);
    if (byEx) return byEx;
  }
  for (const provider of meta.providers || []) {
    if (provider.wrapperPrefix && canonical.toUpperCase().startsWith(provider.wrapperPrefix.toUpperCase())) {
      return { provider, tab: provider.sourceTabs?.[0] ?? null };
    }
  }
  return null;
}

function inferCategoryFromMeta(
  ticker: string,
  marketKind: string,
  type?: string
): { category: MarketCategory; categoryLabel: string } {
  const s = ticker.toUpperCase();
  const t = (type || '').toLowerCase();
  const isBinanceKind = marketKind === 'futures' || marketKind === 'spot';

  if (isBinanceKind) {
    if (t === 'stock') {
      return {
        category: 'stock',
        categoryLabel: marketKind === 'spot' ? '股票代币' : '美股/股票合约',
      };
    }
    if (t === 'etf' || t === 'forex') {
      return {
        category: 'tradfi',
        categoryLabel: marketKind === 'spot' ? 'ETF/法币' : 'ETF/传统金融',
      };
    }
    if (/^(XAU|XAG|XPT|XPD|PAXG|XAUT)/.test(s)) {
      return {
        category: 'metal',
        categoryLabel: marketKind === 'spot' ? '贵金属/RWA' : '贵金属',
      };
    }
    if (t === 'commodity' || /^(CL|BZ|NATGAS|COPPER)(USDT|USDC)?(\.P)?$/.test(s)) {
      return { category: 'commodity', categoryLabel: '原油/大宗' };
    }
    return { category: 'crypto', categoryLabel: '加密货币' };
  }

  if (
    t === 'index' ||
    t === 'economic' ||
    /USTEC|NAS100|US100|US30|US500|SPX|NDX|IXIC|DJI|RUT|VIX|DXY|GER40|DE40|TECDE|MIDDE|UK100|UKX|JP225|NI225|DAX|PX1|HSI|HSTECH|KOSPI|CHINAH|NETH25|SWI20|CA60|ES1!|NQ1!|YM1!|000001|399001|000300/.test(s)
  ) {
    return { category: 'index', categoryLabel: '股指' };
  }
  if (/XAU|XAG|XPT|XPD|GOLD|SILVER/.test(s)) {
    return { category: 'metal', categoryLabel: '贵金属' };
  }
  if (t === 'commodity' || /XTI|XBR|XNG|USOIL|UKOIL|OIL|NGAS|WTI|BRENT|COPPER/.test(s)) {
    return { category: 'commodity', categoryLabel: '原油/大宗' };
  }
  if (t === 'bond' || t === 'fund' || t === 'etf' || /US10Y|US02Y|US30Y|SPY|QQQ/.test(s)) {
    return { category: 'tradfi', categoryLabel: 'ETF/传统金融' };
  }
  if (t === 'stock' || t === 'dr') {
    return { category: 'stock', categoryLabel: '股票' };
  }
  if (t === 'forex' || /^[A-Z]{6}$/.test(s)) {
    return { category: 'forex', categoryLabel: '外汇' };
  }
  if (t === 'crypto' || t === 'futures' || /(USDT|USDC|USD\.P|\.P)$/.test(s) || /BTC|ETH|SOL|XRP|BNB|ADA|DOGE|LTC|BCH|AAVE|TOTAL/.test(s)) {
    return { category: 'crypto', categoryLabel: '加密货币' };
  }
  return { category: 'index', categoryLabel: '股指' };
}

export function symbolStringToWatchlistItem(rawSymbol: string): WatchlistItem {
  const fullSym = toFullSymbol(rawSymbol);
  const colonIdx = fullSym.indexOf(':');
  const prefix = colonIdx !== -1 ? fullSym.slice(0, colonIdx) : 'BINANCE';
  const ticker = colonIdx !== -1 ? fullSym.slice(colonIdx + 1) : fullSym;

  const isBinance = DEFAULT_BINANCE_PREFIXES.has(prefix);
  if (isBinance) {
    const isCm = ticker.includes('_PERP') || /USD_\d{6}$/.test(ticker);
    const isUm = !isCm && (ticker.endsWith('.P') || ticker.endsWith('.PERP') || prefix === 'BINANCE_FUTURES');
    const marketKind = isUm || isCm ? 'futures' : 'spot';
    const venue = isCm ? '合约 · 币本位' : isUm ? '合约 · USD-M' : '现货 · Spot';
    const canonical = toVelaSymbol(prefix, ticker);
    const existing = DEFAULT_WATCHLIST.find((d) => d.symbol === canonical);
    if (existing) return { ...existing };
    const cls = inferCategoryFromMeta(ticker, marketKind);
    return {
      symbol: canonical,
      display: ticker,
      venue,
      marketKind,
      category: cls.category,
      categoryLabel: cls.categoryLabel,
    };
  }

  const meta = getLoadedProvidersMeta();
  const matched = findProviderForPrefix(prefix, meta, ticker);
  const providerName = matched?.provider.name || prefix;
  const marketKind = matched?.tab?.id || matched?.provider.id || prefix.toLowerCase();
  const isSingleExchange = matched && matched.provider.exchanges.length <= 2;
  const venue = matched
    ? isSingleExchange
      ? matched.tab?.label || providerName
      : `${prefix} · ${providerName}`
    : prefix || 'EXTERNAL';

  const existing = DEFAULT_WATCHLIST.find((d) => d.symbol === fullSym);
  if (existing) return { ...existing };

  const cls = inferCategoryFromMeta(ticker, marketKind);
  return {
    symbol: fullSym,
    display: ticker,
    venue,
    marketKind,
    category: cls.category,
    categoryLabel: cls.categoryLabel,
  };
}

export function searchHitToWatchlistItem(hit: SearchSymbolHit): WatchlistItem {
  const canonical = toFullSymbol(toVelaSymbol(hit.prefix || hit.exchange, hit.symbol));
  const colonIdx = canonical.indexOf(':');
  const prefix = colonIdx !== -1 ? canonical.slice(0, colonIdx) : '';
  const display = hit.ticker || (colonIdx !== -1 ? canonical.slice(colonIdx + 1) : canonical);

  const isBinance =
    DEFAULT_BINANCE_PREFIXES.has(prefix) &&
    (!hit.market || hit.market === 'um' || hit.market === 'cm' || hit.market === 'spot' || hit.market === 'futures');

  let marketKind: string;
  let venue: string;

  if (isBinance) {
    marketKind =
      hit.market === 'um' || hit.market === 'cm' || hit.market === 'futures' || display.endsWith('.P') || display.includes('_PERP')
        ? 'futures'
        : 'spot';
    venue =
      hit.market === 'cm' || display.includes('_PERP')
        ? '合约 · 币本位'
        : marketKind === 'futures'
          ? '合约 · USD-M'
          : '现货 · Spot';
  } else {
    const meta = getLoadedProvidersMeta();
    const matched = findProviderForHit(hit, canonical, meta);
    const providerName = matched?.provider.name || hit.exchange || prefix || 'EXTERNAL';
    marketKind = matched?.tab?.id || hit.market || matched?.provider.id || hit.source || 'external';
    const isSingleExchange = matched && matched.provider.exchanges.length <= 2;
    venue = matched
      ? isSingleExchange
        ? matched.tab?.label || providerName
        : `${hit.exchange || prefix || providerName} · ${providerName}`
      : hit.exchange || prefix || 'EXTERNAL';
  }

  const inferred = inferCategoryFromMeta(display, marketKind, hit.type);
  const category = hit.category || inferred.category;
  const categoryLabel = hit.categoryLabel || CATEGORY_LABELS[category] || inferred.categoryLabel;

  return {
    symbol: canonical,
    display,
    venue,
    marketKind,
    category,
    categoryLabel,
  };
}

function normalizeStoredItem(raw: unknown, validGroupIds?: Set<string>): WatchlistItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const sym = typeof obj.symbol === 'string' ? toFullSymbol(obj.symbol) : '';
  if (!sym) return null;

  const base = symbolStringToWatchlistItem(sym);
  const category =
    typeof obj.category === 'string' && obj.category in CATEGORY_LABELS
      ? (obj.category as MarketCategory)
      : base.category;
  const rawGroupId = typeof obj.groupId === 'string' && obj.groupId ? obj.groupId : null;
  const groupId = rawGroupId && (!validGroupIds || validGroupIds.has(rawGroupId)) ? rawGroupId : null;
  return {
    symbol: base.symbol,
    display: typeof obj.display === 'string' && obj.display ? obj.display : base.display,
    venue: typeof obj.venue === 'string' && obj.venue ? obj.venue : base.venue,
    marketKind:
      typeof obj.marketKind === 'string' && obj.marketKind.trim()
        ? obj.marketKind.trim()
        : base.marketKind,
    category,
    categoryLabel:
      typeof obj.categoryLabel === 'string' && obj.categoryLabel
        ? obj.categoryLabel
        : CATEGORY_LABELS[category] || base.categoryLabel,
    groupId,
    flagged: Boolean(obj.flagged),
  };
}

function defaultWatchlistState(): WatchlistState {
  return {
    items: [],
    groups: DEFAULT_WATCHLIST_GROUPS.map((g) => ({ ...g })),
    seededDefaults: true,
  };
}

function readWatchlistFromStorage(): WatchlistState {
  try {
    if (window.localStorage.getItem(LEGACY_STORAGE_KEY) !== null) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return defaultWatchlistState();
    }
    const parsed: unknown = JSON.parse(raw);

    let rawItems: unknown[] = [];
    let rawGroups: unknown[] = [];
    let seededDefaults = false;
    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as { items?: unknown; groups?: unknown; seededDefaults?: unknown };
      rawItems = Array.isArray(obj.items) ? obj.items : [];
      rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
      seededDefaults = obj.seededDefaults === true;
    } else {
      return defaultWatchlistState();
    }

    const parsedGroups: WatchlistGroup[] = [];
    const seenGroupIds = new Set<string>();
    for (const g of rawGroups) {
      if (!g || typeof g !== 'object') continue;
      const gObj = g as { id?: unknown; name?: unknown; parentId?: unknown; collapsed?: unknown };
      const id = typeof gObj.id === 'string' ? gObj.id.trim() : '';
      const name = typeof gObj.name === 'string' ? gObj.name.trim() : '';
      if (!id || !name || seenGroupIds.has(id)) continue;
      seenGroupIds.add(id);
      const rawParent =
        typeof gObj.parentId === 'string' && gObj.parentId.trim() ? gObj.parentId.trim() : null;
      parsedGroups.push({
        id,
        name,
        parentId: rawParent && rawParent !== id ? rawParent : null,
        collapsed: Boolean(gObj.collapsed),
      });
    }

    let groups: WatchlistGroup[];
    if (!seededDefaults && parsedGroups.length === 0) {
      groups = DEFAULT_WATCHLIST_GROUPS.map((g) => ({ ...g }));
      for (const g of groups) seenGroupIds.add(g.id);
      seededDefaults = true;
    } else {
      const topLevelIds = new Set(parsedGroups.filter((g) => !g.parentId).map((g) => g.id));
      groups = parsedGroups.map((g) => ({
        ...g,
        parentId: g.parentId && topLevelIds.has(g.parentId) ? g.parentId : null,
      }));
    }

    const validGroupIds = new Set(groups.map((g) => g.id));
    const items: WatchlistItem[] = [];
    const seenSymbols = new Set<string>();
    for (const entry of rawItems) {
      const normalized = normalizeStoredItem(entry, validGroupIds);
      if (!normalized || seenSymbols.has(normalized.symbol)) continue;
      seenSymbols.add(normalized.symbol);
      items.push(normalized);
    }
    return { items, groups, seededDefaults };
  } catch {
    return defaultWatchlistState();
  }
}

let memoryState: WatchlistState | null = null;
const listeners = new Set<() => void>();

function getSnapshot(): WatchlistState {
  if (memoryState === null) {
    memoryState = readWatchlistFromStorage();
  }
  return memoryState;
}

function commitWatchlist(next: WatchlistState): void {
  const withFlag: WatchlistState = { ...next, seededDefaults: true };
  memoryState = withFlag;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withFlag));
    notifySyncedStorageChange(STORAGE_KEY);
  } catch {
    // ignore storage quota errors
  }
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore subscriber failure
    }
  }
}

if (typeof window !== 'undefined') {
  const reloadWatchlist = () => {
    memoryState = readWatchlistFromStorage();
    for (const cb of listeners) {
      try {
        cb();
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) reloadWatchlist();
  });
  window.addEventListener('gz:cloud-sync-applied', reloadWatchlist);
}

export function addWatchlistGroup(name: string, parentId?: string | null): WatchlistGroup | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const cur = getSnapshot();
  const validParentId =
    parentId && cur.groups.some((g) => g.id === parentId && !g.parentId) ? parentId : null;

  const existing = cur.groups.find(
    (g) => (g.parentId ?? null) === validParentId && g.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (existing) {
    if (validParentId) {
      const nextGroups = cur.groups.map((g) =>
        g.id === validParentId && g.collapsed ? { ...g, collapsed: false } : g
      );
      commitWatchlist({ items: cur.items, groups: nextGroups });
    }
    return existing;
  }

  const group: WatchlistGroup = {
    id: `${validParentId ? 'sub' : 'grp'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    parentId: validParentId,
    collapsed: false,
  };
  const baseGroups = validParentId
    ? cur.groups.map((g) => (g.id === validParentId ? { ...g, collapsed: false } : g))
    : cur.groups;
  commitWatchlist({
    items: cur.items,
    groups: [...baseGroups, group],
  });
  return group;
}

export function renameWatchlistGroup(groupId: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  const cur = getSnapshot();
  const target = cur.groups.find((g) => g.id === groupId);
  if (!target) return;
  const parentKey = target.parentId ?? null;
  const duplicate = cur.groups.some(
    (g) =>
      g.id !== groupId &&
      (g.parentId ?? null) === parentKey &&
      g.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) return;
  if (target.name === trimmed) return;
  const nextGroups = cur.groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
  commitWatchlist({ items: cur.items, groups: nextGroups });
}

export function removeWatchlistGroup(groupId: string): void {
  const cur = getSnapshot();
  const target = cur.groups.find((g) => g.id === groupId);
  if (!target) return;

  if (target.parentId) {
    const nextGroups = cur.groups.filter((g) => g.id !== groupId);
    const nextItems = cur.items.map((item) =>
      item.groupId === groupId ? { ...item, groupId: target.parentId } : item
    );
    commitWatchlist({ items: nextItems, groups: nextGroups });
    return;
  }

  const removedIds = new Set<string>([groupId]);
  for (const g of cur.groups) {
    if (g.parentId === groupId) removedIds.add(g.id);
  }
  const nextGroups = cur.groups.filter((g) => !removedIds.has(g.id));
  const nextItems = cur.items.map((item) =>
    item.groupId && removedIds.has(item.groupId) ? { ...item, groupId: null } : item
  );
  commitWatchlist({ items: nextItems, groups: nextGroups });
}

export function toggleWatchlistGroupCollapsed(groupId: string): void {
  const cur = getSnapshot();
  let changed = false;
  const nextGroups = cur.groups.map((g) => {
    if (g.id !== groupId) return g;
    changed = true;
    return { ...g, collapsed: !g.collapsed };
  });
  if (!changed) return;
  commitWatchlist({ items: cur.items, groups: nextGroups });
}

export function setAllWatchlistGroupsCollapsed(collapsed: boolean): void {
  const cur = getSnapshot();
  let changed = false;
  const nextGroups = cur.groups.map((g) => {
    if (Boolean(g.collapsed) === collapsed) return g;
    changed = true;
    return { ...g, collapsed };
  });
  if (!changed) return;
  commitWatchlist({ items: cur.items, groups: nextGroups });
}

export function toggleWatchlistItemFlag(symbol: string): void {
  const key = toFullSymbol(symbol);
  const cur = getSnapshot();
  let changed = false;
  const nextItems = cur.items.map((item) => {
    if (toFullSymbol(item.symbol) !== key) return item;
    changed = true;
    return { ...item, flagged: !item.flagged };
  });
  if (!changed) return;
  commitWatchlist({ items: nextItems, groups: cur.groups });
}

export function getWatchlistGroupPathLabel(
  groups: WatchlistGroup[],
  groupId?: string | null
): string | undefined {
  if (!groupId) return undefined;
  const g = groups.find((x) => x.id === groupId);
  if (!g) return undefined;
  if (g.parentId) {
    const parent = groups.find((x) => x.id === g.parentId);
    if (parent) return `${parent.name} / ${g.name}`;
  }
  return g.name;
}

export function moveWatchlistItem(
  sourceSymbol: string,
  target:
    | { kind: 'item'; targetSymbol: string; position: 'before' | 'after' }
    | { kind: 'group'; groupId: string | null },
  visibleOrder?: string[]
): void {
  const srcKey = toFullSymbol(sourceSymbol);
  const cur = getSnapshot();

  let workingItems = cur.items;
  if (visibleOrder && visibleOrder.length > 0) {
    const rank = new Map<string, number>();
    visibleOrder.forEach((s, idx) => rank.set(toFullSymbol(s), idx));
    workingItems = [...cur.items].sort((a, b) => {
      const ra = rank.get(toFullSymbol(a.symbol));
      const rb = rank.get(toFullSymbol(b.symbol));
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }

  const srcIdx = workingItems.findIndex((x) => toFullSymbol(x.symbol) === srcKey);
  if (srcIdx === -1) return;
  const srcItem = workingItems[srcIdx];
  const rest = workingItems.filter((_, i) => i !== srcIdx);

  if (target.kind === 'item') {
    const tgtKey = toFullSymbol(target.targetSymbol);
    if (tgtKey === srcKey) return;
    const tgtIdx = rest.findIndex((x) => toFullSymbol(x.symbol) === tgtKey);
    if (tgtIdx === -1) return;
    const nextGroupId = rest[tgtIdx].groupId ?? null;
    const insertIdx = target.position === 'before' ? tgtIdx : tgtIdx + 1;
    const nextItems = [...rest];
    nextItems.splice(insertIdx, 0, { ...srcItem, groupId: nextGroupId });
    commitWatchlist({ items: nextItems, groups: cur.groups });
    return;
  }

  const validGroupObj = target.groupId
    ? cur.groups.find((g) => g.id === target.groupId) ?? null
    : null;
  const validGroup = validGroupObj ? validGroupObj.id : null;
  const expandIds = new Set<string>();
  if (validGroupObj) {
    expandIds.add(validGroupObj.id);
    if (validGroupObj.parentId) expandIds.add(validGroupObj.parentId);
  }
  const nextGroups =
    expandIds.size > 0
      ? cur.groups.map((g) => (expandIds.has(g.id) && g.collapsed ? { ...g, collapsed: false } : g))
      : cur.groups;

  commitWatchlist({
    items: [...rest, { ...srcItem, groupId: validGroup }],
    groups: nextGroups,
  });
}

export function moveWatchlistGroup(
  sourceGroupId: string,
  target:
    | { kind: 'group'; targetGroupId: string; position: 'before' | 'after' }
    | { kind: 'into-parent'; parentGroupId: string }
): void {
  const cur = getSnapshot();
  const src = cur.groups.find((g) => g.id === sourceGroupId);
  if (!src) return;

  if (!src.parentId) {
    if (target.kind !== 'group') return;
    const tgt = cur.groups.find((g) => g.id === target.targetGroupId);
    if (!tgt || tgt.parentId || tgt.id === src.id) return;
    const rest = cur.groups.filter((g) => g.id !== src.id);
    const tgtIdx = rest.findIndex((g) => g.id === tgt.id);
    if (tgtIdx === -1) return;
    const insertIdx = target.position === 'before' ? tgtIdx : tgtIdx + 1;
    const nextGroups = [...rest];
    nextGroups.splice(insertIdx, 0, src);
    commitWatchlist({ items: cur.items, groups: nextGroups });
    return;
  }

  const resolveIntoParent = (parentId: string) => {
    const parent = cur.groups.find((g) => g.id === parentId && !g.parentId);
    if (!parent) return;
    const rest = cur.groups.filter((g) => g.id !== src.id);
    const expandedRest = rest.map((g) =>
      g.id === parent.id && g.collapsed ? { ...g, collapsed: false } : g
    );
    commitWatchlist({
      items: cur.items,
      groups: [...expandedRest, { ...src, parentId: parent.id }],
    });
  };

  if (target.kind === 'into-parent') {
    resolveIntoParent(target.parentGroupId);
    return;
  }

  const tgt = cur.groups.find((g) => g.id === target.targetGroupId);
  if (!tgt || tgt.id === src.id) return;
  if (!tgt.parentId) {
    resolveIntoParent(tgt.id);
    return;
  }

  const rest = cur.groups.filter((g) => g.id !== src.id);
  const tgtIdx = rest.findIndex((g) => g.id === tgt.id);
  if (tgtIdx === -1) return;
  const nextParentId = tgt.parentId;
  const insertIdx = target.position === 'before' ? tgtIdx : tgtIdx + 1;
  const nextGroups = [...rest];
  nextGroups.splice(insertIdx, 0, { ...src, parentId: nextParentId });
  const expanded = nextGroups.map((g) =>
    g.id === nextParentId && g.collapsed ? { ...g, collapsed: false } : g
  );
  commitWatchlist({ items: cur.items, groups: expanded });
}

export function setWatchlistItemGroup(symbol: string, groupId: string | null): void {
  const key = toFullSymbol(symbol);
  const cur = getSnapshot();
  const validGroup =
    groupId && cur.groups.some((g) => g.id === groupId) ? groupId : null;
  let changed = false;
  const nextItems = cur.items.map((item) => {
    if (toFullSymbol(item.symbol) !== key) return item;
    if ((item.groupId ?? null) === validGroup) return item;
    changed = true;
    return { ...item, groupId: validGroup };
  });
  if (!changed) return;
  commitWatchlist({ items: nextItems, groups: cur.groups });
}

export function addWatchlistItem(item: WatchlistItem, groupId?: string | null): void {
  const key = toFullSymbol(item.symbol);
  const cur = getSnapshot();
  const validGroup =
    groupId && cur.groups.some((g) => g.id === groupId) ? groupId : null;
  const existing = cur.items.find((x) => toFullSymbol(x.symbol) === key);
  if (existing) {
    if (groupId !== undefined && (existing.groupId ?? null) !== validGroup) {
      setWatchlistItemGroup(key, validGroup);
    }
    return;
  }
  commitWatchlist({
    items: [...cur.items, { ...item, symbol: key, groupId: validGroup }],
    groups: cur.groups,
  });
}

export function removeWatchlistItem(symbol: string): void {
  const key = toFullSymbol(symbol);
  const cur = getSnapshot();
  const nextItems = cur.items.filter((x) => toFullSymbol(x.symbol) !== key);
  if (nextItems.length === cur.items.length) return;
  commitWatchlist({ items: nextItems, groups: cur.groups });
}

export function toggleWatchlistItem(item: WatchlistItem, groupId?: string | null): boolean {
  const key = toFullSymbol(item.symbol);
  const cur = getSnapshot();
  const validGroup =
    groupId && cur.groups.some((g) => g.id === groupId) ? groupId : null;
  const existing = cur.items.find((x) => toFullSymbol(x.symbol) === key);

  if (validGroup) {
    if (!existing) {
      commitWatchlist({
        items: [...cur.items, { ...item, symbol: key, groupId: validGroup }],
        groups: cur.groups,
      });
      return true;
    }
    if ((existing.groupId ?? null) !== validGroup) {
      setWatchlistItemGroup(key, validGroup);
      return true;
    }
    setWatchlistItemGroup(key, null);
    return false;
  }

  if (existing) {
    commitWatchlist({
      items: cur.items.filter((x) => toFullSymbol(x.symbol) !== key),
      groups: cur.groups,
    });
    return false;
  }
  commitWatchlist({
    items: [...cur.items, { ...item, symbol: key, groupId: null }],
    groups: cur.groups,
  });
  return true;
}

export function clearWatchlist(): void {
  const cur = getSnapshot();
  commitWatchlist({ items: [], groups: cur.groups });
}

export function useWatchlist() {
  const [state, setState] = useState<WatchlistState>(() => getSnapshot());

  useEffect(() => {
    const sync = () => setState(getSnapshot());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const hasSymbol = useCallback(
    (symbol: string) => {
      const key = toFullSymbol(symbol);
      return state.items.some((x) => toFullSymbol(x.symbol) === key);
    },
    [state.items]
  );

  const getItem = useCallback(
    (symbol: string) => {
      const key = toFullSymbol(symbol);
      return state.items.find((x) => toFullSymbol(x.symbol) === key);
    },
    [state.items]
  );

  return {
    items: state.items,
    groups: state.groups,
    hasSymbol,
    getItem,
    addItem: addWatchlistItem,
    removeItem: removeWatchlistItem,
    toggleItem: toggleWatchlistItem,
    setItemGroup: setWatchlistItemGroup,
    moveItem: moveWatchlistItem,
    toggleFlag: toggleWatchlistItemFlag,
    addGroup: addWatchlistGroup,
    renameGroup: renameWatchlistGroup,
    removeGroup: removeWatchlistGroup,
    moveGroup: moveWatchlistGroup,
    toggleGroupCollapsed: toggleWatchlistGroupCollapsed,
    setAllCollapsed: setAllWatchlistGroupsCollapsed,
    clearAll: clearWatchlist,
  };
}
