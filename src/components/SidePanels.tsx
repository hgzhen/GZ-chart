import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Folder, Play, Plus, RefreshCw, Save, Search, Trash2, Upload, X } from 'lucide-react';
import { AlertsPanel, type AlertCreateDraft } from './AlertsPanel';
import { WatchlistPanel } from './WatchlistPanel';
import { toFullSymbol } from '../chart/marketProvider';
import {
  deletePersonalIndicator,
  extractPineIndicatorTitle,
  savePersonalIndicator,
  usePersonalIndicators,
  type PersonalIndicatorItem,
} from '../chart/personalIndicatorsStore';
import {
  getWatchlistGroupPathLabel,
  useWatchlist,
  type MarketCategoryFilter,
  type MarketSourceFilter,
} from '../chart/watchlistStore';
import type { SidePanelId } from './RightRail';
import { t as tr, useLocale } from '../i18n';

export interface ScriptIndicatorSummary {
  id: string;
  title: string;
  source: string;
  personalId?: string | null;
}

export interface PineEditorDraft {
  seq: number;
  mode: 'new' | 'edit';
  personalId?: string | null;
  name?: string;
  source: string;
}

export interface PineRunOutcome {
  ok: boolean;
  title?: string;
  error?: string;
  notes?: string[];
  stats?: string;
  handleId?: string;
}

export interface OpenSymbolSearchOpts {
  query?: string;
  source?: MarketSourceFilter;
  category?: MarketCategoryFilter;
  fromWatchlist?: boolean;
  targetGroupId?: string | null;
  targetGroupName?: string;
  pickOverride?: (sym: string) => void;
}

interface SidePanelsProps {
  activePanel: SidePanelId;
  activeSymbol: string;
  activePrice?: number;
  externalAlertDraft?: AlertCreateDraft | null;
  scriptIndicators: ScriptIndicatorSummary[];
  pineDraft?: PineEditorDraft | null;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenSymbolSearch: (opts?: OpenSymbolSearchOpts) => void;
  onApplyPreset: (preset: 'footprint' | 'vp' | 'candles' | 'layout4' | 'replay') => void;
  onRunPineScript: (
    rawSource: string,
    targetHandleId?: string,
    opts?: { personalId?: string; title?: string }
  ) => Promise<PineRunOutcome>;
  onRemoveIndicator: (id: string) => void;
  onHotUpdatePersonalIndicator?: (
    item: PersonalIndicatorItem
  ) => Promise<{ updated: number; errors: string[] }>;
}

interface QuoteSnapshot {
  lp?: number | null;
  ch?: number | null;
  chp?: number | null;
  bid?: number | null;
  ask?: number | null;
  volume?: number | null;
}

const PANEL_WIDTHS: Record<Exclude<SidePanelId, null>, number> = {
  watchlist: 378,
  screener: 520,
  options: 480,
  calendar: 380,
  pine: 480,
  explore: 360,
  alerts: 380,
};

const PANEL_TITLES_EN: Record<Exclude<SidePanelId, null>, string> = {
  watchlist: 'Watchlist',
  screener: 'Multi-Asset Screener',
  options: 'Options Screener',
  calendar: 'Economic Calendar',
  pine: 'Pine Editor (PineTS)',
  explore: 'Explore Orderflow',
  alerts: 'Alerts',
};

const PANEL_TITLES: Record<Exclude<SidePanelId, null>, string> = {
  watchlist: '自选列表',
  screener: '多资产筛选器',
  options: '期权筛选器 (Options Screener)',
  calendar: '经济日历 (Economic Calendar)',
  pine: 'Pine 编辑器 (PineTS 引擎)',
  explore: '探索 (Explore Orderflow)',
  alerts: '警报',
};

const SAMPLE_PINE = `//@version=5
indicator("EMA 21/55", overlay=true)
fast = ta.ema(close, 21)
slow = ta.ema(close, 55)
plot(fast, "EMA 21", color=#38bdf8, linewidth=2)
plot(slow, "EMA 55", color=#facc15, linewidth=2)`;

function formatCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

interface ConsoleEntry {
  kind: 'info' | 'ok' | 'err';
  text: string;
}

export function SidePanels({
  activePanel,
  activeSymbol,
  activePrice,
  externalAlertDraft,
  scriptIndicators,
  pineDraft,
  onClose,
  onSelectSymbol,
  onOpenSymbolSearch,
  onApplyPreset,
  onRunPineScript,
  onRemoveIndicator,
  onHotUpdatePersonalIndicator,
}: SidePanelsProps) {
  const {
    items,
    groups,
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
  } = useWatchlist();

  const { t, tf } = useLocale();
  const [quotesBySymbol, setQuotesBySymbol] = useState<Record<string, QuoteSnapshot>>({});
  const [filterText, setFilterText] = useState('');
  const [activeGroupId, setActiveGroupId] = useState<'all' | 'ungrouped' | string>('all');
  const [alertCreateSeq, setAlertCreateSeq] = useState(0);
  const [pineCode, setPineCode] = useState(SAMPLE_PINE);
  const [pineName, setPineName] = useState('');
  const [activePersonalId, setActivePersonalId] = useState<string | null>(null);
  const [confirmPersonalDelId, setConfirmPersonalDelId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [runningPine, setRunningPine] = useState(false);
  const [pineLog, setPineLog] = useState<ConsoleEntry[]>([
    { kind: 'info', text: tr('PineTS 实盘引擎就绪（支持 Pine v2/v3/v4 自动升级与 v5 原生运行）。', 'PineTS engine ready (Pine v2/v3/v4 auto-upgrade & v5 native).') },
  ]);
  const [optType, setOptType] = useState<'ALL' | 'C' | 'P'>('ALL');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const personalIndicators = usePersonalIndicators();

  useEffect(() => {
    if (!pineDraft) return;
    setPineCode(pineDraft.source);
    setPineName(pineDraft.name ?? '');
    setActivePersonalId(pineDraft.personalId ?? null);
    if (pineDraft.mode === 'edit' && pineDraft.personalId) {
      const liveMatch = scriptIndicators.find((s) => s.personalId === pineDraft.personalId);
      setEditingId(liveMatch?.id ?? null);
      appendLog({
        kind: 'info',
        text: `已打开个人指标「${pineDraft.name || extractPineIndicatorTitle(pineDraft.source) || '未命名'}」进行编辑。`,
      });
    } else {
      setEditingId(null);
      appendLog({ kind: 'info', text: '已切换到新建脚本模式，编写后可点击「保存到个人指标夹」。' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pineDraft?.seq]);

  const symbolsCsv = useMemo(() => items.map((w) => w.symbol).join(','), [items]);

  const groupCounts = useMemo(() => {
    const map = new Map<string, number>();
    let ungrouped = 0;
    for (const item of items) {
      if (item.groupId && groups.some((g) => g.id === item.groupId)) {
        map.set(item.groupId, (map.get(item.groupId) || 0) + 1);
      } else {
        ungrouped += 1;
      }
    }
    return { map, ungrouped };
  }, [items, groups]);

  useEffect(() => {
    if (
      activeGroupId !== 'all' &&
      activeGroupId !== 'ungrouped' &&
      !groups.some((g) => g.id === activeGroupId)
    ) {
      setActiveGroupId('all');
    } else if (
      activeGroupId === 'ungrouped' &&
      (groups.length === 0 || groupCounts.ungrouped === 0)
    ) {
      setActiveGroupId('all');
    }
  }, [groups, activeGroupId, groupCounts.ungrouped]);

  // Poll live quotes for the user's current Watchlist symbols
  useEffect(() => {
    if (!symbolsCsv) return;
    let alive = true;

    const fetchQuotes = async () => {
      try {
        const res = await fetch(`/api/market/quotes?symbols=${encodeURIComponent(symbolsCsv)}`);
        if (!res.ok || !alive) return;
        const json = (await res.json()) as {
          quotes?: Record<string, QuoteSnapshot>;
        };
        const qMap = json.quotes;
        if (!qMap || !alive) return;
        setQuotesBySymbol((prev) => ({ ...prev, ...qMap }));
      } catch {
        // Keep last valid quote on transient network failure
      }
    };

    void fetchQuotes();
    const id = window.setInterval(fetchQuotes, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [symbolsCsv]);

  // Watchlist search hits moved into WatchlistPanel

  if (!activePanel) return null;

  const normalizedActive = toFullSymbol(activeSymbol);
  const qLower = filterText.trim().toLowerCase();
  const activeCustomGroup =
    activeGroupId !== 'all' && activeGroupId !== 'ungrouped'
      ? groups.find((g) => g.id === activeGroupId) ?? null
      : null;

  const openSearchWithContext = (queryOverride?: string) => {
    onOpenSymbolSearch({
      query: queryOverride ?? filterText.trim(),
      fromWatchlist: true,
      targetGroupId: activeCustomGroup?.id ?? null,
      targetGroupName: getWatchlistGroupPathLabel(groups, activeCustomGroup?.id),
    });
  };

  const rows = items.map((item) => {
    const q = quotesBySymbol[item.symbol];
    return {
      ...item,
      price: typeof q?.lp === 'number' && Number.isFinite(q.lp) ? q.lp : null,
      changePct: typeof q?.chp === 'number' && Number.isFinite(q.chp) ? q.chp : null,
      bid: typeof q?.bid === 'number' && Number.isFinite(q.bid) ? q.bid : null,
      ask: typeof q?.ask === 'number' && Number.isFinite(q.ask) ? q.ask : null,
      volume: typeof q?.volume === 'number' ? formatCompact(q.volume) : '--',
    };
  });

  const matchingGroupIds = new Set<string>();
  if (activeGroupId !== 'all' && activeGroupId !== 'ungrouped') {
    matchingGroupIds.add(activeGroupId);
    for (const g of groups) {
      if (g.parentId === activeGroupId) matchingGroupIds.add(g.id);
    }
  }

  const filteredRows = rows.filter((r) => {
    if (activeGroupId === 'ungrouped') {
      if (r.groupId) return false;
    } else if (activeGroupId !== 'all') {
      if (!r.groupId || !matchingGroupIds.has(r.groupId)) return false;
    }
    if (!qLower) return true;
    return (
      r.symbol.toLowerCase().includes(qLower) ||
      r.display.toLowerCase().includes(qLower) ||
      r.venue.toLowerCase().includes(qLower) ||
      r.categoryLabel.toLowerCase().includes(qLower)
    );
  });

  const appendLog = (entry: ConsoleEntry) => {
    setPineLog((prev) => [...prev.slice(-30), entry]);
  };

  const executePine = async (
    mode: 'add' | 'update',
    overrideSource?: string,
    overrideOpts?: { personalId?: string; title?: string }
  ) => {
    if (runningPine) return;
    setRunningPine(true);
    const ts = new Date().toLocaleTimeString();
    try {
      const src = overrideSource ?? pineCode;
      const targetId = mode === 'update' && editingId ? editingId : undefined;
      const runOpts = overrideOpts ?? {
        personalId: activePersonalId ?? undefined,
        title: pineName.trim() || extractPineIndicatorTitle(src) || undefined,
      };
      const res = await onRunPineScript(src, targetId, runOpts);
      for (const note of res.notes ?? []) {
        appendLog({ kind: 'info', text: `[${ts}] ${note}` });
      }
      if (res.ok) {
        if (res.handleId) setEditingId(res.handleId);
        appendLog({
          kind: 'ok',
          text: `[${ts}] 运行成功「${res.title || 'Indicator'}」${res.stats ? ` (${res.stats})` : ''}`,
        });
      } else {
        appendLog({
          kind: 'err',
          text: `[${ts}] 编译/执行错误: ${res.error || '未知错误'}`,
        });
      }
    } catch (err) {
      appendLog({
        kind: 'err',
        text: `[${ts}] 运行异常: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setRunningPine(false);
    }
  };

  const handleSaveToPersonalFolder = async () => {
    const ts = new Date().toLocaleTimeString();
    try {
      const saved = savePersonalIndicator({
        id: activePersonalId,
        name: pineName.trim() || extractPineIndicatorTitle(pineCode) || undefined,
        source: pineCode,
      });
      setActivePersonalId(saved.id);
      setPineName(saved.name);

      let hotMsg = '';
      if (onHotUpdatePersonalIndicator) {
        const res = await onHotUpdatePersonalIndicator(saved);
        if (res.updated > 0) {
          hotMsg = `（已同步更新图表上 ${res.updated} 个实例）`;
        }
        for (const err of res.errors) {
          appendLog({ kind: 'err', text: `[${ts}] ${err}` });
        }
      }
      appendLog({
        kind: 'ok',
        text: `[${ts}] 已${activePersonalId ? '保存修改' : '保存到个人指标夹'}「${saved.name}」${hotMsg}`,
      });
    } catch (err) {
      appendLog({
        kind: 'err',
        text: `[${ts}] 保存失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleNewPersonalDraft = () => {
    setActivePersonalId(null);
    setEditingId(null);
    setPineName('');
    setPineCode(`//@version=5\nindicator("我的自定义指标", overlay=true)\nplot(close, "Close", color=#2962ff)`);
    appendLog({ kind: 'info', text: '已重置为新建脚本。' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setPineCode(text);
    setActivePersonalId(null);
    setPineName(extractPineIndicatorTitle(text) || file.name.replace(/\.(pine|txt)$/i, ''));
    setEditingId(null);
    appendLog({ kind: 'info', text: `已导入脚本文件: ${file.name} (${text.split('\n').length} 行)` });
  };

  const renderSearchBar = (placeholder: string) => (
    <div style={{ display: 'flex', gap: 6 }}>
      <div style={{ position: 'relative', flex: 1 }}>
        <Search
          size={13}
          style={{ position: 'absolute', left: 9, top: 8, color: 'var(--of-text-muted)' }}
        />
        <input
          className="of-input"
          data-testid="watchlist-search-input"
          style={{ paddingLeft: 28, paddingRight: filterText ? 26 : 10 }}
          placeholder={placeholder}
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
        {filterText && (
          <button
            type="button"
            className="of-ws-icon-btn"
            style={{ position: 'absolute', right: 3, top: 3 }}
            onClick={() => setFilterText('')}
            title={t('清空搜索', 'Clear')}
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  );

  const renderCustomCategoryBar = () => (
    <div className="of-watch-groups-bar" data-testid="watchlist-custom-groups">
      <button
        type="button"
        data-testid="watchlist-group-all"
        className={`of-chip of-chip-sm ${activeGroupId === 'all' ? 'active' : ''}`}
        onClick={() => setActiveGroupId('all')}
      >
        <span>{t('全部', 'All')}</span>
        <span className="of-chip-count of-mono">{items.length}</span>
      </button>

      {groups.map((g) => {
        const cnt = groupCounts.map.get(g.id) || 0;
        const label = getWatchlistGroupPathLabel(groups, g.id) || g.name;
        return (
          <button
            key={g.id}
            type="button"
            data-testid={`watchlist-group-${g.id}`}
            className={`of-chip of-chip-sm of-watch-group-chip ${activeGroupId === g.id ? 'active' : ''}`}
            onClick={() => setActiveGroupId(g.id)}
          >
            <span>{label}</span>
            <span className="of-chip-count of-mono">{cnt}</span>
          </button>
        );
      })}

      {groups.length > 0 && groupCounts.ungrouped > 0 && (
        <button
          type="button"
          data-testid="watchlist-group-ungrouped"
          className={`of-chip of-chip-sm ${activeGroupId === 'ungrouped' ? 'active' : ''}`}
          onClick={() => setActiveGroupId('ungrouped')}
        >
          <span>{t('未分类', 'Ungrouped')}</span>
          <span className="of-chip-count of-mono">{groupCounts.ungrouped}</span>
        </button>
      )}
    </div>
  );

  if (activePanel === 'watchlist') {
    return (
      <aside
        className="of-dock-panel of-dock-panel--watchlist"
        style={{ width: PANEL_WIDTHS.watchlist }}
      >
        <WatchlistPanel
          items={items}
          groups={groups}
          activeSymbol={activeSymbol}
          quotesBySymbol={quotesBySymbol}
          onClose={onClose}
          onSelectSymbol={onSelectSymbol}
          onOpenSymbolSearch={onOpenSymbolSearch}
          hasSymbol={hasSymbol}
          getItem={getItem}
          addItem={addItem}
          removeItem={removeItem}
          toggleItem={toggleItem}
          setItemGroup={setItemGroup}
          moveItem={moveItem}
          toggleFlag={toggleFlag}
          addGroup={addGroup}
          renameGroup={renameGroup}
          removeGroup={removeGroup}
          moveGroup={moveGroup}
          toggleGroupCollapsed={toggleGroupCollapsed}
          setAllCollapsed={setAllCollapsed}
          clearAll={clearAll}
        />
      </aside>
    );
  }

  return (
    <aside className="of-dock-panel" style={{ width: PANEL_WIDTHS[activePanel] }}>
      <div className="of-dock-header">
        <span>
          {activePanel === 'screener'
            ? `${t(PANEL_TITLES[activePanel], PANEL_TITLES_EN[activePanel])} (${items.length})`
            : t(PANEL_TITLES[activePanel], PANEL_TITLES_EN[activePanel])}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {activePanel === 'alerts' && (
            <button
              type="button"
              className="of-btn of-btn-xs"
              data-testid="alerts-create-btn"
              onClick={() => setAlertCreateSeq((n) => n + 1)}
              title={t('创建价格警报', 'Create price alert')}
            >
              <Plus size={12} />
              <span>{t('创建', 'New')}</span>
            </button>
          )}
          <button className="of-ws-icon-btn" onClick={onClose} title={t('关闭面板', 'Close panel')}>
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="of-dock-body">
        {activePanel === 'screener' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {renderSearchBar(t('筛选多资产列表 (如 BTC, USTEC, TSLA)...', 'Filter symbols (e.g. BTC, ETH)...'))}
            {groups.length > 0 && renderCustomCategoryBar()}
            {items.length === 0 ? (
              <div className="of-watch-empty">
                <div>{t('暂无自选标的，点击下方按钮挑选你想监控的品种。', 'No watchlist symbols yet.')}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10, justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="of-btn of-btn-primary of-btn-xs"
                    onClick={() => openSearchWithContext('')}
                  >
                    <Plus size={12} /> {t('添加标的', 'Add Symbol')}
                  </button>
                </div>
              </div>
            ) : (
              <table className="of-table">
                <thead>
                  <tr>
                    <th>{t('品种', 'Symbol')}</th>
                    <th style={{ textAlign: 'right' }}>{t('最新价', 'Last')}</th>
                    <th style={{ textAlign: 'right' }}>{t('涨跌幅', 'Chg%')}</th>
                    <th style={{ textAlign: 'right' }}>{t('买一 / 卖一', 'Bid / Ask')}</th>
                    <th style={{ textAlign: 'right' }}>{t('成交量', 'Volume')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((r) => (
                    <tr
                      key={r.symbol}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onSelectSymbol(r.symbol)}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.display}</div>
                        <div style={{ fontSize: 10, color: 'var(--of-text-muted)' }}>
                          {r.venue}
                          {getWatchlistGroupPathLabel(groups, r.groupId)
                            ? ` · ${getWatchlistGroupPathLabel(groups, r.groupId)}`
                            : ''}
                        </div>
                      </td>
                      <td className="of-mono" style={{ textAlign: 'right' }}>
                        {r.price != null
                          ? r.price.toLocaleString('en-US', { maximumFractionDigits: 5 })
                          : '--'}
                      </td>
                      <td
                        className={`of-mono ${r.changePct != null && r.changePct >= 0 ? 'of-up' : 'of-down'}`}
                        style={{ textAlign: 'right' }}
                      >
                        {r.changePct != null
                          ? `${r.changePct >= 0 ? '+' : ''}${r.changePct.toFixed(2)}%`
                          : '--'}
                      </td>
                      <td className="of-mono" style={{ textAlign: 'right', fontSize: 11 }}>
                        {r.bid != null && r.ask != null
                          ? `${r.bid.toLocaleString('en-US', { maximumFractionDigits: 4 })} / ${r.ask.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
                          : '--'}
                      </td>
                      <td className="of-mono" style={{ textAlign: 'right', color: 'var(--of-text-muted)' }}>
                        {r.volume}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activePanel === 'options' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['ALL', 'C', 'P'] as const).map((ot) => (
                <button
                  key={ot}
                  className={`of-chip ${optType === ot ? 'active' : ''}`}
                  onClick={() => setOptType(ot)}
                >
                  {ot === 'ALL' ? t('全部 (Calls & Puts)', 'All (Calls & Puts)') : ot === 'C' ? t('看涨 (Calls)', 'Calls') : t('看跌 (Puts)', 'Puts')}
                </button>
              ))}
            </div>
            <table className="of-table">
              <thead>
                <tr>
                  <th>{t('合约 (Deribit 参考)', 'Contract (Deribit Ref)')}</th>
                  <th style={{ textAlign: 'right' }}>IV%</th>
                  <th style={{ textAlign: 'right' }}>Delta</th>
                  <th style={{ textAlign: 'right' }}>{t('买/卖价', 'Bid/Ask')}</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { name: 'BTC-27DEC26-60000-C', type: 'C', iv: '54.2%', delta: '0.58', mark: '3,420 / 3,450' },
                  { name: 'BTC-27DEC26-65000-C', type: 'C', iv: '56.8%', delta: '0.39', mark: '1,680 / 1,710' },
                  { name: 'BTC-27DEC26-70000-C', type: 'C', iv: '60.1%', delta: '0.24', mark: '790 / 815' },
                  { name: 'BTC-27DEC26-60000-P', type: 'P', iv: '55.0%', delta: '-0.42', mark: '2,890 / 2,920' },
                  { name: 'BTC-27DEC26-55000-P', type: 'P', iv: '58.4%', delta: '-0.23', mark: '1,210 / 1,240' },
                  { name: 'ETH-27DEC26-3200-C', type: 'C', iv: '64.3%', delta: '0.47', mark: '185 / 190' },
                  { name: 'ETH-27DEC26-3000-P', type: 'P', iv: '66.1%', delta: '-0.38', mark: '142 / 147' },
                ]
                  .filter((o) => optType === 'ALL' || o.type === optType)
                  .map((o) => (
                    <tr key={o.name}>
                      <td className="of-mono" style={{ fontSize: 11 }}>{o.name}</td>
                      <td className="of-mono" style={{ textAlign: 'right' }}>{o.iv}</td>
                      <td className={`of-mono ${o.type === 'C' ? 'of-up' : 'of-down'}`} style={{ textAlign: 'right' }}>
                        {o.delta}
                      </td>
                      <td className="of-mono" style={{ textAlign: 'right' }}>{o.mark}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {activePanel === 'calendar' && (
          <table className="of-table">
            <thead>
              <tr>
                <th>{t('时间 (UTC)', 'Time (UTC)')}</th>
                <th>{t('事件', 'Event')}</th>
                <th style={{ textAlign: 'right' }}>{t('公布 / 预期 / 前值', 'Actual / Est / Prev')}</th>
              </tr>
            </thead>
            <tbody>
              {[
                { time: '13:30', region: 'USD', title: t('初请失业金人数', 'Initial Jobless Claims'), actual: '215K', forecast: '220K', prev: '218K', high: true },
                { time: '13:30', region: 'USD', title: t('GDP 年化季率修正值', 'GDP QoQ (Revised)'), actual: '2.8%', forecast: '2.8%', prev: '3.0%', high: true },
                { time: '15:00', region: 'USD', title: t('成屋签约销售指数月率', 'Pending Home Sales MoM'), actual: '-', forecast: '1.2%', prev: '7.4%', high: false },
                { time: '23:30', region: 'JPY', title: t('东京核心 CPI 年率', 'Tokyo Core CPI YoY'), actual: '-', forecast: '2.1%', prev: '1.8%', high: true },
                { time: '10:00', region: 'EUR', title: t('欧元区 CPI 年率初值', 'Eurozone CPI Flash YoY'), actual: '-', forecast: '2.3%', prev: '2.0%', high: true },
              ].map((ev, i) => (
                <tr key={i}>
                  <td className="of-mono" style={{ whiteSpace: 'nowrap' }}>
                    {ev.time}{' '}
                    <span
                      style={{
                        fontSize: 10,
                        padding: '1px 4px',
                        borderRadius: 3,
                        background: ev.high ? 'rgba(242,54,69,0.2)' : 'var(--of-surface)',
                        color: ev.high ? 'var(--of-down)' : 'var(--of-text-muted)',
                      }}
                    >
                      {ev.region}
                    </span>
                  </td>
                  <td>{ev.title}</td>
                  <td className="of-mono" style={{ textAlign: 'right', fontSize: 11 }}>
                    <strong>{ev.actual}</strong> / {ev.forecast} / {ev.prev}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activePanel === 'pine' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  className="of-btn of-btn-primary"
                  data-testid="pine-add-to-chart-btn"
                  disabled={runningPine}
                  onClick={() => void executePine('add')}
                >
                  <Play size={12} />
                  <span>{runningPine ? t('编译中...', 'Compiling...') : t('添加到图表', 'Add to Chart')}</span>
                </button>
                {editingId && (
                  <button
                    className="of-btn"
                    data-testid="pine-update-chart-btn"
                    disabled={runningPine}
                    onClick={() => void executePine('update')}
                    title={t('热更新当前选中的图表指标', 'Hot-update selected chart indicator')}
                  >
                    <RefreshCw size={12} />
                    <span>{t('更新指标', 'Update')}</span>
                  </button>
                )}
                <button
                  className="of-btn"
                  data-testid="pine-save-personal-btn"
                  disabled={runningPine || !pineCode.trim()}
                  onClick={() => void handleSaveToPersonalFolder()}
                  title={activePersonalId ? t('保存修改到个人指标夹并同步图表实例', 'Save changes & sync instances') : t('将当前脚本保存到个人指标夹', 'Save to My Scripts')}
                >
                  <Save size={12} />
                  <span>{activePersonalId ? t('保存修改', 'Save Changes') : t('保存到个人指标夹', 'Save Script')}</span>
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="of-btn"
                  data-testid="pine-new-script-btn"
                  onClick={handleNewPersonalDraft}
                  title={t('新建空白指标脚本', 'New blank script')}
                >
                  <Plus size={12} />
                  <span>{t('新建', 'New')}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pine,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleImportFile(e)}
                />
                <button className="of-btn" onClick={() => fileInputRef.current?.click()} title={t('从本地导入脚本文件', 'Import script file')}>
                  <Upload size={12} />
                  <span>{t('导入', 'Import')}</span>
                </button>
              </div>
            </div>

            <div className="of-pine-name-row">
              <input
                type="text"
                className="of-input of-pine-name-input"
                data-testid="pine-name-input"
                value={pineName}
                onChange={(e) => setPineName(e.target.value)}
                placeholder={tf('指标名称（留空自动取自源码：{n}）', 'Script name (auto: {n})', { n: extractPineIndicatorTitle(pineCode) || t('未命名指标', 'Untitled') })}
              />
              {activePersonalId && (
                <span className="of-pine-bound-badge" title={t('当前正在编辑个人指标夹中的脚本', 'Editing saved script')}>
                  <span>{t('个人指标', 'Saved')}</span>
                  <button
                    type="button"
                    className="of-pine-bound-clear"
                    title={t('解除关联（另存为新指标）', 'Unlink (Save As new)')}
                    onClick={() => setActivePersonalId(null)}
                  >
                    <X size={10} />
                  </button>
                </span>
              )}
            </div>

            {scriptIndicators.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                <span style={{ fontSize: 10, color: 'var(--of-text-muted)' }}>{t('图表运行中:', 'On chart:')}</span>
                {scriptIndicators.map((ind) => (
                  <div
                    key={ind.id}
                    className={`of-chip ${editingId === ind.id ? 'active' : ''}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    onClick={() => {
                      setEditingId(ind.id);
                      setPineCode(ind.source);
                      setPineName(ind.title);
                      setActivePersonalId(ind.personalId ?? null);
                    }}
                    title="点击载入脚本源码到编辑器"
                  >
                    <span>{ind.title}</span>
                    <Trash2
                      size={11}
                      style={{ opacity: 0.7 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveIndicator(ind.id);
                        if (editingId === ind.id) setEditingId(null);
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="of-pine-folder-box" data-testid="pine-personal-folder-box">
              <div className="of-pine-folder-head">
                <span className="of-pine-folder-title">
                  <Folder size={12} />
                  <span>{t('个人指标夹', 'My Scripts')} ({personalIndicators.length})</span>
                </span>
                <span style={{ fontSize: 10, color: 'var(--of-text-muted)' }}>
                  {t('顶部「指标」弹窗也可随时管理与添加', 'Also available in Indicators modal')}
                </span>
              </div>
              {personalIndicators.length === 0 ? (
                <div className="of-pine-folder-empty">
                  {t('暂无保存的脚本，点击上方「保存到个人指标夹」即可跨设备同步保留。', 'No saved scripts yet. Click "Save Script" to keep and sync them.')}
                </div>
              ) : (
                <div className="of-pine-folder-list">
                  {personalIndicators.map((item) => {
                    const isDelConfirm = confirmPersonalDelId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`of-pine-folder-row${activePersonalId === item.id ? ' is-active' : ''}`}
                        data-testid={`pine-folder-item-${item.id}`}
                      >
                        <button
                          type="button"
                          className="of-pine-folder-name"
                          title="点击载入编辑"
                          onClick={() => {
                            setActivePersonalId(item.id);
                            setPineName(item.name);
                            setPineCode(item.source);
                            const liveMatch = scriptIndicators.find((s) => s.personalId === item.id);
                            setEditingId(liveMatch?.id ?? null);
                          }}
                        >
                          {item.name}
                        </button>
                        <div className="of-pine-folder-actions">
                          <button
                            type="button"
                            className="of-btn of-btn-xs"
                            disabled={runningPine}
                            onClick={() => {
                              setActivePersonalId(item.id);
                              setPineName(item.name);
                              setPineCode(item.source);
                              void executePine('add', item.source, {
                                personalId: item.id,
                                title: item.name,
                              });
                            }}
                            title={t('直接添加到当前图表', 'Add to chart')}
                          >
                            {t('添加', 'Add')}
                          </button>
                          <button
                            type="button"
                            className={`of-btn of-btn-xs${isDelConfirm ? ' of-btn-danger' : ''}`}
                            onClick={() => {
                              if (isDelConfirm) {
                                deletePersonalIndicator(item.id);
                                setConfirmPersonalDelId(null);
                                if (activePersonalId === item.id) setActivePersonalId(null);
                              } else {
                                setConfirmPersonalDelId(item.id);
                              }
                            }}
                            onBlur={() => {
                              if (isDelConfirm) setConfirmPersonalDelId(null);
                            }}
                            title={isDelConfirm ? t('再次点击确认删除', 'Click again to confirm') : t('删除此个人指标', 'Delete saved script')}
                          >
                            {isDelConfirm ? t('确认', 'OK') : t('删', 'Del')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <textarea
              value={pineCode}
              onChange={(e) => setPineCode(e.target.value)}
              spellCheck={false}
              placeholder={t('在此粘贴 Pine Script (支持 v2/v3/v4/v5)...', 'Paste Pine Script here (v2/v3/v4/v5)...')}
              style={{
                flex: 1,
                minHeight: 220,
                resize: 'none',
                borderRadius: 6,
                border: '1px solid var(--of-border)',
                background: 'var(--of-dom-bg)',
                color: 'var(--of-text-strong)',
                padding: 10,
                fontFamily: 'IBM Plex Mono, monospace',
                fontSize: 12,
                lineHeight: 1.5,
                outline: 'none',
              }}
            />

            <div
              data-testid="pine-console"
              style={{
                height: 125,
                overflowY: 'auto',
                borderRadius: 6,
                border: '1px solid var(--of-border)',
                background: 'var(--of-surface)',
                padding: 8,
                fontFamily: 'IBM Plex Mono, monospace',
                fontSize: 11,
                lineHeight: 1.45,
              }}
            >
              {pineLog.map((entry, i) => (
                <div
                  key={i}
                  style={{
                    color:
                      entry.kind === 'err'
                        ? 'var(--of-down)'
                        : entry.kind === 'ok'
                          ? 'var(--of-up)'
                          : 'var(--of-text-soft)',
                    wordBreak: 'break-word',
                    marginBottom: 3,
                  }}
                >
                  {entry.text}
                </div>
              ))}
            </div>
          </div>
        )}

        {activePanel === 'explore' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--of-text-muted)' }}>
              {t('一键启动订单流与看盘预设：', 'One-click chart & orderflow presets:')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button className="of-btn" onClick={() => onApplyPreset('footprint')}>
                <Plus size={13} /> {t('足迹图 (Footprint)', 'Footprint')}
              </button>
              <button className="of-btn" onClick={() => onApplyPreset('vp')}>
                <Plus size={13} /> {t('成交量分布 (VP)', 'Volume Profile')}
              </button>
              <button className="of-btn" onClick={() => onApplyPreset('candles')}>
                {t('标准蜡烛图', 'Candlesticks')}
              </button>
              <button className="of-btn" onClick={() => onApplyPreset('layout4')}>
                {t('四宫格多图联动', '4-Chart Grid')}
              </button>
              <button className="of-btn" onClick={() => onApplyPreset('replay')}>
                {t('K线回放 (Replay)', 'Bar Replay')}
              </button>
            </div>
          </div>
        )}

        {activePanel === 'alerts' && (
          <AlertsPanel
            activeSymbol={activeSymbol}
            lastPrice={activePrice}
            createTriggerSeq={alertCreateSeq}
            externalDraft={externalAlertDraft}
            onSelectSymbol={onSelectSymbol}
            onPickSymbol={(onPicked) =>
              onOpenSymbolSearch({ fromWatchlist: false, pickOverride: onPicked })
            }
          />
        )}
      </div>
    </aside>
  );
}
