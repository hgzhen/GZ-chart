import { Fragment, useEffect, useState, useSyncExternalStore } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  RotateCcw,
  SkipForward,
  Trash2,
} from 'lucide-react';
import {
  normalizeBrokerSymbol,
  replayBroker,
  type OrderSide,
  type ReplayBar,
  type ReplayPosition,
} from '../chart/replayBroker';
import { formatOverlayPrice } from '../chart/replayOverlay';
import { useLocale } from '../i18n';

interface ReplayPanelProps {
  symbol: string;
  currentBar: ReplayBar | null;
  replayActive: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onStepOne: () => void;
}

type PanelTab = 'trade' | 'analytics' | 'history' | 'settings';

function formatMoney(val: number, showSign = false): string {
  if (!Number.isFinite(val)) return '--';
  const sign = val > 0 && showSign ? '+' : val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPct(val: number, showSign = false): string {
  if (!Number.isFinite(val)) return '--';
  const sign = val > 0 && showSign ? '+' : val < 0 ? '-' : '';
  return `${sign}${Math.abs(val).toFixed(2)}%`;
}

function formatRatio(val: number | null, suffix = ''): string {
  if (val === null) return '--';
  if (val === Infinity) return '∞';
  return `${val.toFixed(2)}${suffix}`;
}

function formatShortTime(ts: number): string {
  if (!Number.isFinite(ts)) return '--';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function priceDecimals(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 100) return 2;
  if (abs >= 1) return 4;
  return 5;
}

export function ReplayPanel({
  symbol,
  currentBar,
  replayActive,
  expanded,
  onToggleExpanded,
  onStepOne,
}: ReplayPanelProps) {
  const { t } = useLocale();
  const snap = useSyncExternalStore(
    (cb) => replayBroker.subscribe(cb),
    () => replayBroker.getSnapshot()
  );

  const [tab, setTab] = useState<PanelTab>('trade');
  const [orderMode, setOrderMode] = useState<'market' | 'pending'>('market');
  const [limitPrice, setLimitPrice] = useState('');
  const [sizingMode, setSizingMode] = useState<'qty' | 'riskPct'>(snap.config.sizingMode);
  const [qtyInput, setQtyInput] = useState(String(snap.config.defaultQty));
  const [riskPctInput, setRiskPctInput] = useState(String(snap.config.defaultRiskPct));
  const [presetSide, setPresetSide] = useState<OrderSide>('long');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [editingPosId, setEditingPosId] = useState<string | null>(null);
  const [editSl, setEditSl] = useState('');
  const [editTp, setEditTp] = useState('');

  const [partialPosId, setPartialPosId] = useState<string | null>(null);
  const [partialQtyInput, setPartialQtyInput] = useState('');
  const [partialRatio, setPartialRatio] = useState<number | null>(null);
  const [partialMoveBe, setPartialMoveBe] = useState(false);

  const [historyOnlySymbol, setHistoryOnlySymbol] = useState(false);

  const [cfgInitial, setCfgInitial] = useState(String(snap.config.initialBalance));
  const [cfgFee, setCfgFee] = useState(String(snap.config.feeRatePct));
  const [cfgQty, setCfgQty] = useState(String(snap.config.defaultQty));
  const [cfgRisk, setCfgRisk] = useState(String(snap.config.defaultRiskPct));
  const [confirmReset, setConfirmReset] = useState(false);

  const normSym = normalizeBrokerSymbol(symbol);
  const markPrice = currentBar?.close ?? snap.lastMarkPriceBySymbol[normSym] ?? 0;
  const barTime = currentBar?.time ?? snap.lastBarTimeBySymbol[normSym] ?? Date.now();

  useEffect(() => {
    setLimitPrice('');
    setSlInput('');
    setTpInput('');
    setEditingPosId(null);
    setPartialPosId(null);
  }, [normSym]);

  useEffect(() => {
    setCfgInitial(String(snap.config.initialBalance));
    setCfgFee(String(snap.config.feeRatePct));
    setCfgQty(String(snap.config.defaultQty));
    setCfgRisk(String(snap.config.defaultRiskPct));
  }, [snap.config]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const analytics = replayBroker.computeAnalytics(null);
  const filteredAnalytics = historyOnlySymbol ? replayBroker.computeAnalytics(normSym) : analytics;

  const refEntryPrice =
    orderMode === 'pending' && Number(limitPrice) > 0 ? Number(limitPrice) : markPrice;

  const parseOptionalNumber = (s: string): number | undefined => {
    const trimmed = s.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
  };

  const applySlPreset = (slPct: number, sideOverride?: OrderSide) => {
    if (!refEntryPrice || refEntryPrice <= 0) return;
    const s = sideOverride ?? presetSide;
    const dec = priceDecimals(refEntryPrice);
    const slPrice =
      s === 'long' ? refEntryPrice * (1 - slPct / 100) : refEntryPrice * (1 + slPct / 100);
    setSlInput(slPrice.toFixed(dec));
  };

  const applyRrPreset = (rr: number, sideOverride?: OrderSide) => {
    if (!refEntryPrice || refEntryPrice <= 0) return;
    const s = sideOverride ?? presetSide;
    const slVal = parseOptionalNumber(slInput);
    const dec = priceDecimals(refEntryPrice);
    if (slVal !== undefined && Math.abs(refEntryPrice - slVal) > 0) {
      const dist = Math.abs(refEntryPrice - slVal);
      const tpPrice = s === 'long' ? refEntryPrice + dist * rr : refEntryPrice - dist * rr;
      if (tpPrice > 0) setTpInput(tpPrice.toFixed(dec));
    } else {
      const fallbackDist = refEntryPrice * 0.005;
      const slPrice = s === 'long' ? refEntryPrice - fallbackDist : refEntryPrice + fallbackDist;
      const tpPrice =
        s === 'long' ? refEntryPrice + fallbackDist * rr : refEntryPrice - fallbackDist * rr;
      setSlInput(slPrice.toFixed(dec));
      if (tpPrice > 0) setTpInput(tpPrice.toFixed(dec));
    }
  };

  const computedPreviewQty = (() => {
    if (sizingMode === 'qty') return parseOptionalNumber(qtyInput) ?? snap.config.defaultQty;
    const riskPct = parseOptionalNumber(riskPctInput) ?? snap.config.defaultRiskPct;
    const slVal = parseOptionalNumber(slInput);
    if (!refEntryPrice || !slVal || Math.abs(refEntryPrice - slVal) <= 0) return null;
    return Math.round(((analytics.equity * (riskPct / 100)) / Math.abs(refEntryPrice - slVal)) * 10000) / 10000;
  })();

  const handleSubmitOrder = (side: OrderSide) => {
    const sl = parseOptionalNumber(slInput);
    const tp = parseOptionalNumber(tpInput);
    const qty = sizingMode === 'qty' ? parseOptionalNumber(qtyInput) : undefined;
    const riskPct = sizingMode === 'riskPct' ? parseOptionalNumber(riskPctInput) : undefined;

    if (orderMode === 'market') {
      const res = replayBroker.placeMarketOrder({
        symbol: normSym,
        side,
        qty,
        riskPct,
        sl,
        tp,
        price: markPrice,
        time: barTime,
      });
      if (!res.ok) {
        setNotice({ kind: 'err', text: res.error || '下单失败' });
        return;
      }
      setNotice({
        kind: 'ok',
        text: `${side === 'long' ? '买入做多' : '卖出做空'} ${res.position?.qty} @ ${formatOverlayPrice(markPrice)}`,
      });
    } else {
      const triggerPrice = parseOptionalNumber(limitPrice);
      if (!triggerPrice) {
        setNotice({ kind: 'err', text: '请输入有效的挂单价格。' });
        return;
      }
      const res = replayBroker.placePendingOrder({
        symbol: normSym,
        side,
        price: triggerPrice,
        currentPrice: markPrice,
        qty,
        riskPct,
        sl,
        tp,
        time: barTime,
      });
      if (!res.ok || !res.order) {
        setNotice({ kind: 'err', text: res.error || '挂单失败' });
        return;
      }
      setNotice({
        kind: 'ok',
        text: `已挂${res.order.orderType === 'limit' ? '限价' : '突破'}${side === 'long' ? '多' : '空'}单 @ ${formatOverlayPrice(triggerPrice)}`,
      });
    }
  };

  const handleStartEditPos = (pos: ReplayPosition) => {
    setPartialPosId(null);
    setEditingPosId(pos.id);
    setEditSl(pos.sl !== undefined ? String(pos.sl) : '');
    setEditTp(pos.tp !== undefined ? String(pos.tp) : '');
  };

  const handleSaveEditPos = (id: string, currentPrice: number) => {
    const res = replayBroker.updatePositionSlTp(
      id,
      parseOptionalNumber(editSl),
      parseOptionalNumber(editTp),
      currentPrice
    );
    if (!res.ok) {
      setNotice({ kind: 'err', text: res.error || '修改止盈止损失败' });
      return;
    }
    setEditingPosId(null);
    setNotice({ kind: 'ok', text: '已更新止盈止损' });
  };

  const handleMoveSlToBreakeven = (id: string, currentPrice: number) => {
    const res = replayBroker.moveSlToBreakeven(id, currentPrice);
    if (!res.ok) {
      setNotice({ kind: 'err', text: res.error || '无法移动止损至保本' });
      return;
    }
    setNotice({ kind: 'ok', text: '已将止损移至开仓均价（保本）' });
  };

  const handleStartPartialClose = (pos: ReplayPosition) => {
    if (partialPosId === pos.id) {
      setPartialPosId(null);
      return;
    }
    setEditingPosId(null);
    const half = Math.round(pos.qty * 0.5 * 10000) / 10000;
    setPartialPosId(pos.id);
    setPartialRatio(0.5);
    setPartialQtyInput(String(half > 0 ? half : pos.qty));
    setPartialMoveBe(false);
  };

  const handleSelectPartialRatio = (pos: ReplayPosition, ratio: number) => {
    const q = Math.round(pos.qty * ratio * 10000) / 10000;
    setPartialRatio(ratio);
    setPartialQtyInput(String(q > 0 ? q : pos.qty));
  };

  const handleConfirmPartialClose = (pos: ReplayPosition, exitPrice: number) => {
    const qtyVal = parseOptionalNumber(partialQtyInput);
    if (!qtyVal || qtyVal <= 0) {
      setNotice({ kind: 'err', text: '请输入有效的减仓数量。' });
      return;
    }
    const res = replayBroker.partialClosePosition(pos.id, qtyVal, exitPrice, barTime, {
      moveSlToBreakeven: partialMoveBe,
    });
    if (!res.ok || !res.trade) {
      setNotice({ kind: 'err', text: res.error || '减仓失败' });
      return;
    }
    setPartialPosId(null);
    const beSuffix =
      !res.closedFully && partialMoveBe
        ? res.movedSlToBreakeven
          ? '（止损已移至保本）'
          : '（当前未浮盈，未移动止损）'
        : '';
    const pnlStr = formatMoney(res.trade.netPnl, true);
    setNotice({
      kind: 'ok',
      text: res.closedFully
        ? `已全部平仓 ${res.trade.qty} ${pos.symbol}，净盈亏 ${pnlStr}`
        : `已减仓 ${res.trade.qty} ${pos.symbol}，落袋 ${pnlStr}，剩余 ${res.remainingQty}${beSuffix}`,
    });
  };

  const handleExportCsv = () => {
    const csv = replayBroker.exportTradesCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `replay-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const visibleHistoryTrades = (
    historyOnlySymbol
      ? snap.closedTrades.filter((t) => normalizeBrokerSymbol(t.symbol) === normSym)
      : snap.closedTrades
  )
    .slice()
    .reverse();

  return (
    <section
      className={`of-replay-panel ${expanded ? 'expanded' : 'collapsed'}`}
      aria-label={t('回放模拟交易与绩效分析', 'Replay Trading Panel')}
    >
      {/* Always-visible Summary Bar */}
      <div className="of-rp-topbar">
        <div className="of-rp-tabs" role="tablist">
          {(
            [
              ['trade', `${t('模拟交易', 'Trades')} (${snap.positions.length})`],
              ['analytics', t('绩效分析', 'Analytics')],
              ['history', `${t('交易记录', 'History')} (${snap.closedTrades.length})`],
              ['settings', t('账户设置', 'Account')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`of-rp-tab ${tab === id ? 'active' : ''}`}
              onClick={() => {
                setTab(id);
                if (!expanded) onToggleExpanded();
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="of-rp-kpis of-mono">
          <div className="of-rp-kpi">
            <span>{t('权益', 'Equity')}</span>
            <strong>{formatMoney(analytics.equity)}</strong>
          </div>
          <div className="of-rp-kpi">
            <span>{t('已实现', 'Realized')}</span>
            <strong className={analytics.netPnl >= 0 ? 'of-up' : 'of-down'}>
              {formatMoney(analytics.netPnl, true)} ({formatPct(analytics.netPnlPct, true)})
            </strong>
          </div>
          <div className="of-rp-kpi">
            <span>{t('浮盈', 'uPnL')}</span>
            <strong className={analytics.unrealizedPnl >= 0 ? 'of-up' : 'of-down'}>
              {formatMoney(analytics.unrealizedPnl, true)}
            </strong>
          </div>
          <div className="of-rp-kpi">
            <span>{t('胜率', 'Win%')}</span>
            <strong>
              {analytics.wins + analytics.losses > 0 ? `${analytics.winRatePct.toFixed(1)}%` : '--'}
            </strong>
          </div>
          <div className="of-rp-kpi">
            <span>{t('盈亏比', 'Payoff')}</span>
            <strong>{formatRatio(analytics.payoffRatio)}</strong>
          </div>
          <div className="of-rp-kpi">
            <span>PF</span>
            <strong>{formatRatio(analytics.profitFactor)}</strong>
          </div>
          <div className="of-rp-kpi">
            <span>{t('最大回撤', 'Max DD')}</span>
            <strong className={analytics.maxDrawdownPct > 0 ? 'of-down' : ''}>
              {analytics.maxDrawdownPct > 0 ? `-${analytics.maxDrawdownPct.toFixed(2)}%` : '0.00%'}
            </strong>
          </div>
        </div>

        <button
          type="button"
          className="of-ws-icon-btn"
          onClick={onToggleExpanded}
          title={expanded ? t('收起模拟交易面板', 'Collapse panel') : t('展开模拟交易面板', 'Expand panel')}
        >
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>

      {/* Expandable Body */}
      {expanded && (
        <div className="of-rp-body">
          {tab === 'trade' && (
            <div className="of-rp-trade-layout">
              {/* Left Order Ticket */}
              <div className="of-rp-ticket">
                <div className="of-rp-ticket-head">
                  <span className="of-rp-symbol">{normSym || '--'}</span>
                  <span className="of-mono of-rp-mark">
                    {t('当前价', 'Mark')} {markPrice > 0 ? formatOverlayPrice(markPrice) : '--'}
                  </span>
                </div>

                <div className="of-rp-seg-row">
                  <div className="of-rp-seg">
                    <button
                      type="button"
                      className={orderMode === 'market' ? 'active' : ''}
                      onClick={() => setOrderMode('market')}
                    >
                      市价单
                    </button>
                    <button
                      type="button"
                      className={orderMode === 'pending' ? 'active' : ''}
                      onClick={() => {
                        setOrderMode('pending');
                        if (!limitPrice && markPrice > 0) {
                          setLimitPrice(markPrice.toFixed(priceDecimals(markPrice)));
                        }
                      }}
                    >
                      限价/突破挂单
                    </button>
                  </div>

                  <div className="of-rp-seg">
                    <button
                      type="button"
                      className={sizingMode === 'qty' ? 'active' : ''}
                      onClick={() => setSizingMode('qty')}
                    >
                      数量
                    </button>
                    <button
                      type="button"
                      className={sizingMode === 'riskPct' ? 'active' : ''}
                      onClick={() => setSizingMode('riskPct')}
                    >
                      风险%
                    </button>
                  </div>
                </div>

                <div className="of-rp-form-grid">
                  {orderMode === 'pending' && (
                    <label className="of-rp-field of-rp-field--full">
                      <span className="of-rp-label-row">
                        <span>挂单价格</span>
                        {markPrice > 0 && (
                          <button
                            type="button"
                            className="of-rp-link"
                            onClick={() => setLimitPrice(markPrice.toFixed(priceDecimals(markPrice)))}
                          >
                            填入现价
                          </button>
                        )}
                      </span>
                      <input
                        className="of-input of-mono"
                        type="number"
                        step="any"
                        value={limitPrice}
                        onChange={(e) => setLimitPrice(e.target.value)}
                        placeholder="输入触发价格"
                      />
                    </label>
                  )}

                  {sizingMode === 'qty' ? (
                    <label className="of-rp-field of-rp-field--full">
                      <span>下单数量 (Qty)</span>
                      <input
                        className="of-input of-mono"
                        type="number"
                        step="any"
                        value={qtyInput}
                        onChange={(e) => setQtyInput(e.target.value)}
                      />
                    </label>
                  ) : (
                    <label className="of-rp-field of-rp-field--full">
                      <span className="of-rp-label-row">
                        <span>单笔风险比例 (%)</span>
                        <span className="of-mono" style={{ color: 'var(--of-text-muted)' }}>
                          {computedPreviewQty !== null ? `≈ 数量 ${computedPreviewQty}` : '需设 SL'}
                        </span>
                      </span>
                      <input
                        className="of-input of-mono"
                        type="number"
                        step="0.1"
                        value={riskPctInput}
                        onChange={(e) => setRiskPctInput(e.target.value)}
                      />
                    </label>
                  )}

                  <label className="of-rp-field">
                    <span>止损价 (SL)</span>
                    <input
                      className="of-input of-mono"
                      type="number"
                      step="any"
                      value={slInput}
                      onChange={(e) => setSlInput(e.target.value)}
                      placeholder="可选"
                    />
                  </label>

                  <label className="of-rp-field">
                    <span>止盈价 (TP)</span>
                    <input
                      className="of-input of-mono"
                      type="number"
                      step="any"
                      value={tpInput}
                      onChange={(e) => setTpInput(e.target.value)}
                      placeholder="可选"
                    />
                  </label>
                </div>

                {/* Quick SL/TP Presets */}
                <div className="of-rp-presets">
                  <div className="of-rp-presets-row">
                    <span className="of-rp-preset-label">快速计算:</span>
                    <button
                      type="button"
                      className={`of-rp-mini-tag ${presetSide === 'long' ? 'long' : ''}`}
                      onClick={() => setPresetSide('long')}
                    >
                      多
                    </button>
                    <button
                      type="button"
                      className={`of-rp-mini-tag ${presetSide === 'short' ? 'short' : ''}`}
                      onClick={() => setPresetSide('short')}
                    >
                      空
                    </button>
                    {[0.3, 0.5, 1, 2].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className="of-rp-mini-btn"
                        onClick={() => applySlPreset(pct)}
                      >
                        SL {pct}%
                      </button>
                    ))}
                  </div>
                  <div className="of-rp-presets-row">
                    <span className="of-rp-preset-label">盈亏比:</span>
                    {[1.5, 2, 3].map((rr) => (
                      <button
                        key={rr}
                        type="button"
                        className="of-rp-mini-btn"
                        onClick={() => applyRrPreset(rr)}
                      >
                        1:{rr}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="of-rp-mini-btn"
                      onClick={() => {
                        setSlInput('');
                        setTpInput('');
                      }}
                    >
                      清空
                    </button>
                  </div>
                </div>

                <div className="of-rp-order-actions">
                  <button
                    type="button"
                    className="of-rp-buy-btn"
                    onClick={() => handleSubmitOrder('long')}
                  >
                    {orderMode === 'market' ? '市价买入做多' : '挂单做多'}
                  </button>
                  <button
                    type="button"
                    className="of-rp-sell-btn"
                    onClick={() => handleSubmitOrder('short')}
                  >
                    {orderMode === 'market' ? '市价卖出做空' : '挂单做空'}
                  </button>
                </div>

                {notice && (
                  <div className={`of-rp-notice ${notice.kind}`}>{notice.text}</div>
                )}
              </div>

              {/* Right Open Positions + Pending Orders */}
              <div className="of-rp-desk">
                <div className="of-rp-desk-head">
                  <span>当前持仓 ({snap.positions.length}) &amp; 挂单 ({snap.pendingOrders.length})</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {replayActive && (
                      <button type="button" className="of-btn" onClick={onStepOne} style={{ height: 24, fontSize: 11 }}>
                        <SkipForward size={12} />
                        <span>步进1根</span>
                      </button>
                    )}
                    {snap.positions.length > 0 && (
                      <button
                        type="button"
                        className="of-btn"
                        style={{ height: 24, fontSize: 11, color: 'var(--of-down)' }}
                        onClick={() => {
                          const closed = replayBroker.closeAllPositions(
                            null,
                            (sym) =>
                              sym === normSym ? markPrice : snap.lastMarkPriceBySymbol[sym],
                            barTime
                          );
                          if (closed > 0) {
                            setNotice({ kind: 'ok', text: `已一键全平 ${closed} 笔持仓` });
                          }
                        }}
                      >
                        一键全平
                      </button>
                    )}
                  </div>
                </div>

                <div className="of-rp-desk-scroll">
                  {snap.positions.length === 0 && snap.pendingOrders.length === 0 ? (
                    <div className="of-rp-empty">
                      暂无模拟持仓或挂单。选择回放起点后，可在左侧下市价单或挂单测试策略胜率与盈亏比。
                    </div>
                  ) : (
                    <>
                      {snap.positions.length > 0 && (
                        <table className="of-table">
                          <thead>
                            <tr>
                              <th>方向</th>
                              <th>品种</th>
                              <th>数量</th>
                              <th>入场价</th>
                              <th>当前价</th>
                              <th>止损 / 止盈</th>
                              <th>浮动盈亏 (R)</th>
                              <th>操作</th>
                            </tr>
                          </thead>
                          <tbody>
                            {snap.positions.map((pos) => {
                              const posNorm = normalizeBrokerSymbol(pos.symbol);
                              const mPrice =
                                posNorm === normSym && markPrice > 0
                                  ? markPrice
                                  : snap.lastMarkPriceBySymbol[posNorm] ?? pos.entryPrice;
                              const pnlInfo = replayBroker.calcPositionPnl(pos, mPrice);
                              const isEditing = editingPosId === pos.id;
                              const isPartialOpen = partialPosId === pos.id;
                              const parsedPartialQty = parseOptionalNumber(partialQtyInput) ?? 0;
                              const effectivePartialQty = Math.min(pos.qty, Math.max(0, parsedPartialQty));
                              const estRatio = pos.qty > 0 ? effectivePartialQty / pos.qty : 0;
                              const estPartialNetPnl = pnlInfo.netEstPnl * estRatio;
                              const estRemainQty = Math.max(0, Math.round((pos.qty - effectivePartialQty) * 10000) / 10000);
                              return (
                                <Fragment key={pos.id}>
                                  <tr>
                                    <td>
                                      <span className={`of-rp-side-badge ${pos.side}`}>
                                        {pos.side === 'long' ? '多' : '空'}
                                      </span>
                                    </td>
                                    <td className="of-mono">{pos.symbol}</td>
                                    <td className="of-mono">
                                      {pos.qty}
                                      {pos.originalQty !== undefined && pos.originalQty > pos.qty + 1e-8 && (
                                        <span className="of-rp-orig-qty"> / {pos.originalQty}</span>
                                      )}
                                    </td>
                                    <td className="of-mono">{formatOverlayPrice(pos.entryPrice)}</td>
                                    <td className="of-mono">{formatOverlayPrice(mPrice)}</td>
                                    <td className="of-mono">
                                      {isEditing ? (
                                        <div className="of-rp-inline-edit">
                                          <input
                                            data-testid="rp-edit-sl"
                                            className="of-input of-mono"
                                            style={{ width: 78, height: 22, padding: '0 4px', fontSize: 11 }}
                                            placeholder="SL"
                                            value={editSl}
                                            onChange={(e) => setEditSl(e.target.value)}
                                          />
                                          <input
                                            data-testid="rp-edit-tp"
                                            className="of-input of-mono"
                                            style={{ width: 78, height: 22, padding: '0 4px', fontSize: 11 }}
                                            placeholder="TP"
                                            value={editTp}
                                            onChange={(e) => setEditTp(e.target.value)}
                                          />
                                          <button
                                            type="button"
                                            data-testid="rp-edit-save"
                                            className="of-rp-mini-btn"
                                            onClick={() => handleSaveEditPos(pos.id, mPrice)}
                                          >
                                            保存
                                          </button>
                                          <button
                                            type="button"
                                            className="of-rp-mini-btn"
                                            onClick={() => setEditingPosId(null)}
                                          >
                                            ×
                                          </button>
                                        </div>
                                      ) : (
                                        <span>
                                          {pos.sl !== undefined ? formatOverlayPrice(pos.sl) : '--'} /{' '}
                                          {pos.tp !== undefined ? formatOverlayPrice(pos.tp) : '--'}
                                        </span>
                                      )}
                                    </td>
                                    <td className={`of-mono ${pnlInfo.netEstPnl >= 0 ? 'of-up' : 'of-down'}`}>
                                      {formatMoney(pnlInfo.netEstPnl, true)} ({formatPct(pnlInfo.returnPct, true)})
                                      {pnlInfo.rNow !== null ? ` · ${pnlInfo.rNow.toFixed(2)}R` : ''}
                                    </td>
                                    <td>
                                      <div className="of-rp-row-actions">
                                        <button
                                          type="button"
                                          data-testid="rp-edit-btn"
                                          className="of-rp-mini-btn"
                                          onClick={() => handleStartEditPos(pos)}
                                        >
                                          改SL/TP
                                        </button>
                                        <button
                                          type="button"
                                          data-testid="rp-be-btn"
                                          className="of-rp-mini-btn"
                                          title="将止损移动到开仓均价"
                                          onClick={() => handleMoveSlToBreakeven(pos.id, mPrice)}
                                        >
                                          保本
                                        </button>
                                        <button
                                          type="button"
                                          className="of-rp-mini-btn"
                                          title="平掉当前方向并立即反向开仓"
                                          onClick={() => replayBroker.reversePosition(pos.id, mPrice, barTime)}
                                        >
                                          反手
                                        </button>
                                        <button
                                          type="button"
                                          data-testid="rp-partial-btn"
                                          className={`of-rp-mini-btn ${isPartialOpen ? 'active' : ''}`}
                                          title="按比例或自定义数量部分平仓"
                                          onClick={() => handleStartPartialClose(pos)}
                                        >
                                          减仓
                                        </button>
                                        <button
                                          type="button"
                                          className="of-rp-mini-btn danger"
                                          onClick={() => replayBroker.closePosition(pos.id, mPrice, barTime, 'Manual')}
                                        >
                                          平仓
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                  {isPartialOpen && (
                                    <tr className="of-rp-partial-row">
                                      <td colSpan={8}>
                                        <div className="of-rp-partial-bar">
                                          <span className="of-rp-partial-title">部分平仓</span>
                                          <div className="of-rp-partial-ratios">
                                            {[0.25, 0.5, 0.75].map((ratio) => (
                                              <button
                                                key={ratio}
                                                type="button"
                                                data-testid={`rp-partial-ratio-${Math.round(ratio * 100)}`}
                                                className={`of-rp-ratio-btn ${partialRatio === ratio ? 'active' : ''}`}
                                                onClick={() => handleSelectPartialRatio(pos, ratio)}
                                              >
                                                {Math.round(ratio * 100)}%
                                              </button>
                                            ))}
                                          </div>
                                          <label className="of-rp-partial-qty-wrap">
                                            <span>数量</span>
                                            <input
                                              type="number"
                                              step="any"
                                              min="0"
                                              max={pos.qty}
                                              data-testid="rp-partial-qty"
                                              className="of-input of-mono"
                                              style={{ width: 88, height: 22, padding: '0 6px', fontSize: 11 }}
                                              value={partialQtyInput}
                                              onChange={(e) => {
                                                setPartialRatio(null);
                                                setPartialQtyInput(e.target.value);
                                              }}
                                            />
                                          </label>
                                          <span className="of-rp-partial-preview of-mono">
                                            剩余 {estRemainQty} · 预计落袋{' '}
                                            <strong className={estPartialNetPnl >= 0 ? 'of-up' : 'of-down'}>
                                              {formatMoney(estPartialNetPnl, true)}
                                            </strong>
                                          </span>
                                          <label className="of-rp-check">
                                            <input
                                              type="checkbox"
                                              data-testid="rp-partial-be"
                                              checked={partialMoveBe}
                                              onChange={(e) => setPartialMoveBe(e.target.checked)}
                                            />
                                            <span>减仓后止损移至保本</span>
                                          </label>
                                          <div className="of-rp-partial-btns">
                                            <button
                                              type="button"
                                              data-testid="rp-partial-confirm"
                                              className="of-rp-mini-btn confirm"
                                              onClick={() => handleConfirmPartialClose(pos, mPrice)}
                                            >
                                              确认减仓
                                            </button>
                                            <button
                                              type="button"
                                              className="of-rp-mini-btn"
                                              onClick={() => setPartialPosId(null)}
                                            >
                                              取消
                                            </button>
                                          </div>
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      )}

                      {snap.pendingOrders.length > 0 && (
                        <div style={{ marginTop: 10 }}>
                          <div className="of-rp-subhead">活跃挂单 ({snap.pendingOrders.length})</div>
                          <table className="of-table">
                            <thead>
                              <tr>
                                <th>类型</th>
                                <th>品种</th>
                                <th>数量</th>
                                <th>触发价</th>
                                <th>止损 / 止盈</th>
                                <th>操作</th>
                              </tr>
                            </thead>
                            <tbody>
                              {snap.pendingOrders.map((ord) => (
                                <tr key={ord.id}>
                                  <td>
                                    <span className={`of-rp-side-badge ${ord.side}`}>
                                      {ord.orderType === 'limit' ? '限价' : '突破'}
                                      {ord.side === 'long' ? '多' : '空'}
                                    </span>
                                  </td>
                                  <td className="of-mono">{ord.symbol}</td>
                                  <td className="of-mono">{ord.qty}</td>
                                  <td className="of-mono">{formatOverlayPrice(ord.price)}</td>
                                  <td className="of-mono">
                                    {ord.sl !== undefined ? formatOverlayPrice(ord.sl) : '--'} /{' '}
                                    {ord.tp !== undefined ? formatOverlayPrice(ord.tp) : '--'}
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="of-rp-mini-btn danger"
                                      onClick={() => replayBroker.cancelPendingOrder(ord.id)}
                                    >
                                      撤单
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'analytics' && (
            <div className="of-rp-analytics-layout">
              <div className="of-rp-analytics-left">
                <div className="of-rp-desk-head" style={{ marginBottom: 8 }}>
                  <span>
                    回放统计报告 ({historyOnlySymbol ? normSym : '全部品种'} · {filteredAnalytics.totalTrades} 笔整单
                    {filteredAnalytics.totalFills > filteredAnalytics.totalTrades
                      ? ` · ${filteredAnalytics.totalFills} 次平仓成交`
                      : ''}
                    )
                  </span>
                  <label className="of-rp-check">
                    <input
                      type="checkbox"
                      checked={historyOnlySymbol}
                      onChange={(e) => setHistoryOnlySymbol(e.target.checked)}
                    />
                    <span>仅统计当前品种</span>
                  </label>
                </div>

                <div className="of-rp-analytics-grid of-mono">
                  <div className="of-rp-card">
                    <span>总净盈亏 / 收益率</span>
                    <strong className={filteredAnalytics.netPnl >= 0 ? 'of-up' : 'of-down'}>
                      {formatMoney(filteredAnalytics.netPnl, true)} ({formatPct(filteredAnalytics.netPnlPct, true)})
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>胜率 (胜 / 负 / 平)</span>
                    <strong>
                      {filteredAnalytics.wins + filteredAnalytics.losses > 0
                        ? `${filteredAnalytics.winRatePct.toFixed(1)}%`
                        : '--'}{' '}
                      <small style={{ color: 'var(--of-text-muted)' }}>
                        ({filteredAnalytics.wins}/{filteredAnalytics.losses}/{filteredAnalytics.breakevens})
                      </small>
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>平均盈亏比 (Payoff)</span>
                    <strong>{formatRatio(filteredAnalytics.payoffRatio, ':1')}</strong>
                  </div>
                  <div className="of-rp-card">
                    <span>盈利因子 (Profit Factor)</span>
                    <strong>{formatRatio(filteredAnalytics.profitFactor)}</strong>
                  </div>
                  <div className="of-rp-card">
                    <span>平均 R 倍数 ({filteredAnalytics.rSampleCount}笔)</span>
                    <strong className={(filteredAnalytics.avgR ?? 0) >= 0 ? 'of-up' : 'of-down'}>
                      {filteredAnalytics.avgR !== null ? `${filteredAnalytics.avgR.toFixed(2)}R` : '--'}
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>单笔数学期望</span>
                    <strong className={filteredAnalytics.expectancy >= 0 ? 'of-up' : 'of-down'}>
                      {formatMoney(filteredAnalytics.expectancy, true)}
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>最大回撤</span>
                    <strong className={filteredAnalytics.maxDrawdown > 0 ? 'of-down' : ''}>
                      -{formatMoney(filteredAnalytics.maxDrawdown)} ({filteredAnalytics.maxDrawdownPct.toFixed(2)}%)
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>平均盈利 / 平均亏损</span>
                    <strong>
                      <span className="of-up">{formatMoney(filteredAnalytics.avgWin)}</span> /{' '}
                      <span className="of-down">{formatMoney(filteredAnalytics.avgLoss)}</span>
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>最大连胜 / 最大连亏</span>
                    <strong>
                      <span className="of-up">{filteredAnalytics.maxConsecutiveWins}</span> /{' '}
                      <span className="of-down">{filteredAnalytics.maxConsecutiveLosses}</span>
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>多头统计 ({filteredAnalytics.longStats.count}笔)</span>
                    <strong className={filteredAnalytics.longStats.netPnl >= 0 ? 'of-up' : 'of-down'}>
                      {filteredAnalytics.longStats.winRatePct.toFixed(0)}% ·{' '}
                      {formatMoney(filteredAnalytics.longStats.netPnl, true)}
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>空头统计 ({filteredAnalytics.shortStats.count}笔)</span>
                    <strong className={filteredAnalytics.shortStats.netPnl >= 0 ? 'of-up' : 'of-down'}>
                      {filteredAnalytics.shortStats.winRatePct.toFixed(0)}% ·{' '}
                      {formatMoney(filteredAnalytics.shortStats.netPnl, true)}
                    </strong>
                  </div>
                  <div className="of-rp-card">
                    <span>夏普 / 均持仓 / 手续费</span>
                    <strong>
                      {formatRatio(filteredAnalytics.sharpeRatio)} /{' '}
                      {filteredAnalytics.avgBarsHeld.toFixed(1)}根 / {formatMoney(filteredAnalytics.totalFees)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="of-rp-chart-box">
                <div className="of-rp-desk-head" style={{ marginBottom: 6 }}>
                  <span>资金净值曲线 (Equity Curve)</span>
                  <span className="of-mono" style={{ fontSize: 11, color: 'var(--of-text-muted)' }}>
                    峰值 {formatMoney(filteredAnalytics.peakEquity)}
                  </span>
                </div>
                <EquityCurveSvg analytics={filteredAnalytics} />
              </div>
            </div>
          )}

          {tab === 'history' && (
            <div className="of-rp-history-layout">
              <div className="of-rp-desk-head" style={{ marginBottom: 6 }}>
                <span>已平仓交易明细 ({visibleHistoryTrades.length})</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <label className="of-rp-check">
                    <input
                      type="checkbox"
                      checked={historyOnlySymbol}
                      onChange={(e) => setHistoryOnlySymbol(e.target.checked)}
                    />
                    <span>仅看当前品种</span>
                  </label>
                  <button
                    type="button"
                    className="of-btn"
                    style={{ height: 24, fontSize: 11 }}
                    disabled={snap.closedTrades.length === 0}
                    onClick={handleExportCsv}
                  >
                    <Download size={12} />
                    <span>导出 CSV</span>
                  </button>
                </div>
              </div>

              <div className="of-rp-desk-scroll">
                {visibleHistoryTrades.length === 0 ? (
                  <div className="of-rp-empty">暂无已平仓交易记录。</div>
                ) : (
                  <table className="of-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>品种</th>
                        <th>方向</th>
                        <th>数量</th>
                        <th>开仓价</th>
                        <th>平仓价</th>
                        <th>SL / TP</th>
                        <th>原因</th>
                        <th>净盈亏</th>
                        <th>R 倍数</th>
                        <th>持仓K线</th>
                        <th>平仓时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleHistoryTrades.map((t, idx) => (
                        <tr key={t.id}>
                          <td className="of-mono">{visibleHistoryTrades.length - idx}</td>
                          <td className="of-mono">{t.symbol}</td>
                          <td>
                            <span className={`of-rp-side-badge ${t.side}`}>
                              {t.side === 'long' ? '多' : '空'}
                            </span>
                          </td>
                          <td className="of-mono">{t.qty}</td>
                          <td className="of-mono">{formatOverlayPrice(t.entryPrice)}</td>
                          <td className="of-mono">{formatOverlayPrice(t.exitPrice)}</td>
                          <td className="of-mono">
                            {t.sl !== undefined ? formatOverlayPrice(t.sl) : '--'} /{' '}
                            {t.tp !== undefined ? formatOverlayPrice(t.tp) : '--'}
                          </td>
                          <td>
                            <span className={`of-rp-reason ${t.exitReason.toLowerCase()}`}>
                              {t.exitReason === 'Partial' ? '减仓' : t.exitReason}
                            </span>
                          </td>
                          <td className={`of-mono ${t.netPnl >= 0 ? 'of-up' : 'of-down'}`}>
                            {formatMoney(t.netPnl, true)} ({formatPct(t.returnPct, true)})
                          </td>
                          <td className="of-mono">
                            {t.rMultiple !== null ? `${t.rMultiple.toFixed(2)}R` : '--'}
                          </td>
                          <td className="of-mono">{t.barsHeld}</td>
                          <td className="of-mono">{formatShortTime(t.exitTime)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="of-rp-settings-layout">
              <div className="of-rp-settings-grid">
                <label className="of-rp-field">
                  <span>初始模拟资金 ($)</span>
                  <input
                    className="of-input of-mono"
                    type="number"
                    step="100"
                    value={cfgInitial}
                    onChange={(e) => setCfgInitial(e.target.value)}
                  />
                </label>

                <label className="of-rp-field">
                  <span>单边手续费率 (%)</span>
                  <input
                    className="of-input of-mono"
                    type="number"
                    step="0.01"
                    value={cfgFee}
                    onChange={(e) => setCfgFee(e.target.value)}
                  />
                </label>

                <label className="of-rp-field">
                  <span>默认下单数量</span>
                  <input
                    className="of-input of-mono"
                    type="number"
                    step="any"
                    value={cfgQty}
                    onChange={(e) => setCfgQty(e.target.value)}
                  />
                </label>

                <label className="of-rp-field">
                  <span>默认单笔风险 (%)</span>
                  <input
                    className="of-input of-mono"
                    type="number"
                    step="0.1"
                    value={cfgRisk}
                    onChange={(e) => setCfgRisk(e.target.value)}
                  />
                </label>
              </div>

              <div className="of-rp-settings-actions">
                <button
                  type="button"
                  className="of-btn of-btn-primary"
                  onClick={() => {
                    replayBroker.updateConfig({
                      initialBalance: Number(cfgInitial) || snap.config.initialBalance,
                      feeRatePct: Math.max(0, Number(cfgFee) || 0),
                      defaultQty: Number(cfgQty) || snap.config.defaultQty,
                      defaultRiskPct: Number(cfgRisk) || snap.config.defaultRiskPct,
                    });
                    setNotice({ kind: 'ok', text: '账户配置已保存' });
                  }}
                >
                  保存配置
                </button>

                {!confirmReset ? (
                  <button
                    type="button"
                    className="of-btn"
                    style={{ color: 'var(--of-down)' }}
                    onClick={() => setConfirmReset(true)}
                  >
                    <Trash2 size={13} />
                    <span>重置模拟账户</span>
                  </button>
                ) : (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="of-btn"
                      style={{ background: 'var(--of-down)', borderColor: 'var(--of-down)', color: '#fff' }}
                      onClick={() => {
                        replayBroker.resetSession(Number(cfgInitial) || snap.config.initialBalance);
                        setConfirmReset(false);
                        setNotice({ kind: 'ok', text: '已重置模拟账户与所有交易记录' });
                      }}
                    >
                      <RotateCcw size={13} />
                      <span>确认清空重置</span>
                    </button>
                    <button type="button" className="of-btn" onClick={() => setConfirmReset(false)}>
                      取消
                    </button>
                  </div>
                )}

                {notice && <span className={`of-rp-notice ${notice.kind}`}>{notice.text}</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function EquityCurveSvg({ analytics }: { analytics: ReturnType<typeof replayBroker.computeAnalytics> }) {
  const pts = analytics.equityCurve;
  if (pts.length <= 1) {
    return (
      <div className="of-rp-empty" style={{ height: 170 }}>
        完成至少 1 笔平仓交易后将在此绘制资金净值曲线。
      </div>
    );
  }

  const w = 460;
  const h = 170;
  const padX = 12;
  const padY = 14;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const balances = pts.map((p) => p.balance);
  const minVal = Math.min(...balances, analytics.initialBalance);
  const maxVal = Math.max(...balances, analytics.initialBalance);
  const span = Math.max(1, maxVal - minVal);

  const xOf = (i: number) => padX + (i / (pts.length - 1)) * innerW;
  const yOf = (val: number) => padY + ((maxVal - val) / span) * innerH;

  const linePoints = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.balance).toFixed(1)}`).join(' ');
  const baseLineY = yOf(analytics.initialBalance);
  const areaPath = `M ${xOf(0).toFixed(1)},${baseLineY.toFixed(1)} L ${pts
    .map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.balance).toFixed(1)}`)
    .join(' L ')} L ${xOf(pts.length - 1).toFixed(1)},${baseLineY.toFixed(1)} Z`;

  const isPositive = analytics.netPnl >= 0;
  const stroke = isPositive ? 'var(--of-up)' : 'var(--of-down)';
  const fill = isPositive ? 'rgba(8, 153, 129, 0.16)' : 'rgba(242, 54, 69, 0.16)';

  const lastPt = pts[pts.length - 1];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="of-rp-svg" role="img" aria-label="资金净值曲线">
      <line
        x1={padX}
        y1={baseLineY}
        x2={w - padX}
        y2={baseLineY}
        stroke="var(--of-border)"
        strokeDasharray="4 4"
        strokeWidth="1"
      />
      <path d={areaPath} fill={fill} />
      <polyline fill="none" stroke={stroke} strokeWidth="2" points={linePoints} />
      <circle cx={xOf(pts.length - 1)} cy={yOf(lastPt.balance)} r="3.5" fill={stroke} />
      <text x={padX} y={padY - 2} fill="var(--of-text-muted)" fontSize="10">
        {formatMoney(maxVal)}
      </text>
      <text x={padX} y={h - 2} fill="var(--of-text-muted)" fontSize="10">
        {formatMoney(minVal)}
      </text>
      <text
        x={w - padX}
        y={Math.max(12, Math.min(h - 6, yOf(lastPt.balance) - 6))}
        fill={stroke}
        fontSize="10"
        textAnchor="end"
        fontWeight="600"
      >
        {formatMoney(lastPt.balance)}
      </text>
    </svg>
  );
}
