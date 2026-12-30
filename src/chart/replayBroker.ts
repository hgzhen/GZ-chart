import { toFullTvSymbol } from './tradingViewProvider';
import { notifySyncedStorageChange } from './cloudSync';

export interface ReplayBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type OrderSide = 'long' | 'short';
export type SizingMode = 'qty' | 'riskPct';
export type ExitReason = 'TP' | 'SL' | 'Manual' | 'Partial' | 'Reverse' | 'CloseAll';

export interface ReplayAccountConfig {
  initialBalance: number;
  feeRatePct: number;
  sizingMode: SizingMode;
  defaultQty: number;
  defaultRiskPct: number;
}

export interface ReplayPosition {
  id: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  originalQty?: number;
  entryPrice: number;
  entryTime: number;
  sl?: number;
  tp?: number;
  initialRisk?: number;
  originalInitialRisk?: number;
  entryFee: number;
  barsHeld: number;
  note?: string;
}

export interface ReplayPendingOrder {
  id: string;
  symbol: string;
  side: OrderSide;
  orderType: 'limit' | 'stop';
  price: number;
  qty: number;
  sl?: number;
  tp?: number;
  createdAt: number;
  note?: string;
}

export interface ReplayClosedTrade {
  id: string;
  positionId?: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  entryPrice: number;
  exitPrice: number;
  entryTime: number;
  exitTime: number;
  sl?: number;
  tp?: number;
  initialRisk?: number;
  grossPnl: number;
  fee: number;
  netPnl: number;
  returnPct: number;
  rMultiple: number | null;
  barsHeld: number;
  exitReason: ExitReason;
  balanceAfter: number;
}

export interface ReplayEquityPoint {
  index: number;
  time: number;
  balance: number;
  drawdownPct: number;
}

export interface SideBreakdownStats {
  count: number;
  wins: number;
  winRatePct: number;
  netPnl: number;
}

export interface ReplayAnalytics {
  initialBalance: number;
  balance: number;
  unrealizedPnl: number;
  equity: number;
  netPnl: number;
  netPnlPct: number;
  totalTrades: number;
  totalFills: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  grossProfit: number;
  grossLoss: number;
  totalFees: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  payoffRatio: number | null;
  expectancy: number;
  avgR: number | null;
  rSampleCount: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  peakEquity: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  largestWin: number;
  largestLoss: number;
  avgBarsHeld: number;
  sharpeRatio: number | null;
  longStats: SideBreakdownStats;
  shortStats: SideBreakdownStats;
  equityCurve: ReplayEquityPoint[];
}

export interface ReplayBrokerSnapshot {
  config: ReplayAccountConfig;
  balance: number;
  positions: readonly ReplayPosition[];
  pendingOrders: readonly ReplayPendingOrder[];
  closedTrades: readonly ReplayClosedTrade[];
  lastMarkPriceBySymbol: Readonly<Record<string, number>>;
  lastBarTimeBySymbol: Readonly<Record<string, number>>;
}

const STORAGE_KEY = 'gzchart-replay-broker-v1';

const DEFAULT_CONFIG: ReplayAccountConfig = {
  initialBalance: 10000,
  feeRatePct: 0.04,
  sizingMode: 'qty',
  defaultQty: 1,
  defaultRiskPct: 1,
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeBrokerSymbol(symbol: string): string {
  return toFullTvSymbol(symbol || '');
}

function validateSlTp(
  side: OrderSide,
  refPrice: number,
  sl: number | undefined,
  tp: number | undefined,
  refLabel = '入场价格'
): string | null {
  if (sl !== undefined) {
    if (!Number.isFinite(sl) || sl <= 0) return '止损价格必须大于 0。';
    if (side === 'long' && sl >= refPrice) return `做多止损 (SL) 必须低于${refLabel}。`;
    if (side === 'short' && sl <= refPrice) return `做空止损 (SL) 必须高于${refLabel}。`;
  }
  if (tp !== undefined) {
    if (!Number.isFinite(tp) || tp <= 0) return '止盈价格必须大于 0。';
    if (side === 'long' && tp <= refPrice) return `做多止盈 (TP) 必须高于${refLabel}。`;
    if (side === 'short' && tp >= refPrice) return `做空止盈 (TP) 必须低于${refLabel}。`;
  }
  return null;
}

export function sanitizeBrokerSnapshot(raw: unknown): ReplayBrokerSnapshot {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<ReplayBrokerSnapshot>) : {};
  let config: ReplayAccountConfig = { ...DEFAULT_CONFIG };
  if (obj.config && typeof obj.config === 'object') {
    const c = obj.config;
    config = {
      initialBalance:
        typeof c.initialBalance === 'number' && Number.isFinite(c.initialBalance) && c.initialBalance > 0
          ? c.initialBalance
          : DEFAULT_CONFIG.initialBalance,
      feeRatePct:
        typeof c.feeRatePct === 'number' && Number.isFinite(c.feeRatePct) && c.feeRatePct >= 0
          ? c.feeRatePct
          : DEFAULT_CONFIG.feeRatePct,
      sizingMode: c.sizingMode === 'riskPct' ? 'riskPct' : 'qty',
      defaultQty:
        typeof c.defaultQty === 'number' && Number.isFinite(c.defaultQty) && c.defaultQty > 0
          ? c.defaultQty
          : DEFAULT_CONFIG.defaultQty,
      defaultRiskPct:
        typeof c.defaultRiskPct === 'number' && Number.isFinite(c.defaultRiskPct) && c.defaultRiskPct > 0
          ? c.defaultRiskPct
          : DEFAULT_CONFIG.defaultRiskPct,
    };
  }

  const balance =
    typeof obj.balance === 'number' && Number.isFinite(obj.balance)
      ? obj.balance
      : config.initialBalance;

  const positions = Array.isArray(obj.positions)
    ? obj.positions
        .filter(
          (p): p is ReplayPosition =>
            Boolean(
              p &&
                typeof p === 'object' &&
                typeof p.id === 'string' &&
                typeof p.qty === 'number' &&
                Number.isFinite(p.qty) &&
                p.qty > 0
            )
        )
        .map((p) => ({ ...p }))
    : [];

  const pendingOrders = Array.isArray(obj.pendingOrders)
    ? obj.pendingOrders
        .filter(
          (o): o is ReplayPendingOrder =>
            Boolean(
              o &&
                typeof o === 'object' &&
                typeof o.id === 'string' &&
                typeof o.qty === 'number' &&
                Number.isFinite(o.qty) &&
                o.qty > 0
            )
        )
        .map((o) => ({ ...o }))
    : [];

  const validReasons = new Set<ExitReason>(['TP', 'SL', 'Manual', 'Partial', 'Reverse', 'CloseAll']);
  const closedTrades = Array.isArray(obj.closedTrades)
    ? obj.closedTrades
        .filter(
          (t): t is ReplayClosedTrade =>
            Boolean(t && typeof t === 'object' && typeof t.id === 'string' && validReasons.has(t.exitReason))
        )
        .map((t) => ({ ...t }))
    : [];

  const lastMarkPriceBySymbol: Record<string, number> = {};
  if (obj.lastMarkPriceBySymbol && typeof obj.lastMarkPriceBySymbol === 'object') {
    for (const [k, v] of Object.entries(obj.lastMarkPriceBySymbol)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        lastMarkPriceBySymbol[k] = v;
      }
    }
  }

  const lastBarTimeBySymbol: Record<string, number> = {};
  if (obj.lastBarTimeBySymbol && typeof obj.lastBarTimeBySymbol === 'object') {
    for (const [k, v] of Object.entries(obj.lastBarTimeBySymbol)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        lastBarTimeBySymbol[k] = v;
      }
    }
  }

  return {
    config,
    balance,
    positions,
    pendingOrders,
    closedTrades,
    lastMarkPriceBySymbol,
    lastBarTimeBySymbol,
  };
}

class ReplayBrokerStore {
  private config: ReplayAccountConfig = { ...DEFAULT_CONFIG };
  private balance = DEFAULT_CONFIG.initialBalance;
  private positions: ReplayPosition[] = [];
  private pendingOrders: ReplayPendingOrder[] = [];
  private closedTrades: ReplayClosedTrade[] = [];
  private lastMarkPriceBySymbol: Record<string, number> = {};
  private lastBarTimeBySymbol: Record<string, number> = {};
  private lastProcessedBarKey: string | null = null;
  private listeners = new Set<() => void>();
  private snapshot: ReplayBrokerSnapshot;

  constructor() {
    this.load();
    this.snapshot = this.buildSnapshot();
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const clean = sanitizeBrokerSnapshot(JSON.parse(raw));
      this.config = clean.config;
      this.balance = clean.balance;
      this.positions = [...clean.positions];
      this.pendingOrders = [...clean.pendingOrders];
      this.closedTrades = [...clean.closedTrades];
      this.lastMarkPriceBySymbol = { ...clean.lastMarkPriceBySymbol };
      this.lastBarTimeBySymbol = { ...clean.lastBarTimeBySymbol };
    } catch {
      // ignore corrupted storage
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.snapshot));
      notifySyncedStorageChange(STORAGE_KEY);
    } catch {
      // ignore quota failures
    }
  }

  private buildSnapshot(): ReplayBrokerSnapshot {
    return {
      config: { ...this.config },
      balance: this.balance,
      positions: [...this.positions],
      pendingOrders: [...this.pendingOrders],
      closedTrades: [...this.closedTrades],
      lastMarkPriceBySymbol: { ...this.lastMarkPriceBySymbol },
      lastBarTimeBySymbol: { ...this.lastBarTimeBySymbol },
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    this.persist();
    for (const cb of this.listeners) cb();
  }

  private emitMemoryOnly(): void {
    this.snapshot = this.buildSnapshot();
    for (const cb of this.listeners) cb();
  }

  reloadFromStorage(): void {
    this.config = { ...DEFAULT_CONFIG };
    this.balance = DEFAULT_CONFIG.initialBalance;
    this.positions = [];
    this.pendingOrders = [];
    this.closedTrades = [];
    this.lastMarkPriceBySymbol = {};
    this.lastBarTimeBySymbol = {};
    this.lastProcessedBarKey = null;
    this.load();
    this.snapshot = this.buildSnapshot();
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // ignore subscriber errors
      }
    }
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  getSnapshot(): ReplayBrokerSnapshot {
    return this.snapshot;
  }

  calcPositionPnl(
    pos: ReplayPosition,
    markPrice: number
  ): { grossPnl: number; netEstPnl: number; returnPct: number; rNow: number | null } {
    const diff = pos.side === 'long' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice;
    const grossPnl = diff * pos.qty;
    const estExitFee = markPrice * pos.qty * (this.config.feeRatePct / 100);
    const netEstPnl = grossPnl - pos.entryFee - estExitFee;
    const notional = pos.entryPrice * pos.qty;
    const returnPct = notional > 0 ? (netEstPnl / notional) * 100 : 0;
    const rNow = pos.initialRisk && pos.initialRisk > 0 ? netEstPnl / pos.initialRisk : null;
    return { grossPnl, netEstPnl, returnPct, rNow };
  }

  getUnrealizedPnl(symbolFilter?: string | null): number {
    const normFilter = symbolFilter ? normalizeBrokerSymbol(symbolFilter) : null;
    let total = 0;
    for (const pos of this.positions) {
      if (normFilter && normalizeBrokerSymbol(pos.symbol) !== normFilter) continue;
      const mark = this.lastMarkPriceBySymbol[normalizeBrokerSymbol(pos.symbol)] ?? pos.entryPrice;
      total += this.calcPositionPnl(pos, mark).grossPnl - pos.entryFee;
    }
    return total;
  }

  updateMark(symbol: string, price: number, time?: number): void {
    const norm = normalizeBrokerSymbol(symbol);
    if (!norm || !Number.isFinite(price) || price <= 0) return;
    const prevPrice = this.lastMarkPriceBySymbol[norm];
    const prevTime = this.lastBarTimeBySymbol[norm];
    if (prevPrice === price && (time === undefined || prevTime === time)) return;
    this.lastMarkPriceBySymbol[norm] = price;
    if (typeof time === 'number' && Number.isFinite(time)) {
      this.lastBarTimeBySymbol[norm] = time;
    }
    this.emitMemoryOnly();
  }

  private resolveOrderQty(
    entryPrice: number,
    sl: number | undefined,
    explicitQty: number | undefined,
    riskPct: number | undefined
  ): { ok: true; qty: number } | { ok: false; error: string } {
    if (riskPct !== undefined && riskPct > 0) {
      if (sl === undefined || !Number.isFinite(sl)) {
        return { ok: false, error: '按风险比例下单需要先设置有效的止损价格 (SL)。' };
      }
      const riskPerUnit = Math.abs(entryPrice - sl);
      if (riskPerUnit <= 0) {
        return { ok: false, error: '止损价格不能等于入场价格。' };
      }
      const equity = Math.max(1, this.balance + this.getUnrealizedPnl());
      const riskAmount = equity * (riskPct / 100);
      const calc = round4(riskAmount / riskPerUnit);
      if (!Number.isFinite(calc) || calc <= 0) {
        return { ok: false, error: '计算出的下单数量无效。' };
      }
      return { ok: true, qty: calc };
    }
    const qty = round4(explicitQty ?? this.config.defaultQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, error: '下单数量必须大于 0。' };
    }
    return { ok: true, qty };
  }

  placeMarketOrder(params: {
    symbol: string;
    side: OrderSide;
    qty?: number;
    riskPct?: number;
    sl?: number;
    tp?: number;
    price: number;
    time: number;
    note?: string;
  }): { ok: boolean; error?: string; position?: ReplayPosition } {
    const symbol = normalizeBrokerSymbol(params.symbol);
    if (!symbol) return { ok: false, error: '未选择交易品种。' };
    if (!Number.isFinite(params.price) || params.price <= 0) {
      return { ok: false, error: '当前 K 线价格尚未就绪，请先选择回放起点。' };
    }

    const slTpErr = validateSlTp(params.side, params.price, params.sl, params.tp);
    if (slTpErr) return { ok: false, error: slTpErr };

    const qtyRes = this.resolveOrderQty(params.price, params.sl, params.qty, params.riskPct);
    if (!qtyRes.ok) return { ok: false, error: qtyRes.error };

    const pos = this.openPositionInternal({
      symbol,
      side: params.side,
      qty: qtyRes.qty,
      entryPrice: params.price,
      entryTime: params.time,
      sl: params.sl,
      tp: params.tp,
      note: params.note,
    });

    this.lastMarkPriceBySymbol[symbol] = params.price;
    this.lastBarTimeBySymbol[symbol] = params.time;
    this.emit();
    return { ok: true, position: pos };
  }

  private openPositionInternal(params: {
    symbol: string;
    side: OrderSide;
    qty: number;
    entryPrice: number;
    entryTime: number;
    sl?: number;
    tp?: number;
    note?: string;
  }): ReplayPosition {
    const entryFee = params.entryPrice * params.qty * (this.config.feeRatePct / 100);
    this.balance -= entryFee;
    const initialRisk =
      params.sl !== undefined ? Math.abs(params.entryPrice - params.sl) * params.qty : undefined;
    const pos: ReplayPosition = {
      id: makeId('pos'),
      symbol: params.symbol,
      side: params.side,
      qty: params.qty,
      originalQty: params.qty,
      entryPrice: params.entryPrice,
      entryTime: params.entryTime,
      sl: params.sl,
      tp: params.tp,
      initialRisk,
      originalInitialRisk: initialRisk,
      entryFee,
      barsHeld: 0,
      note: params.note,
    };
    this.positions = [...this.positions, pos];
    return pos;
  }

  placePendingOrder(params: {
    symbol: string;
    side: OrderSide;
    price: number;
    currentPrice: number;
    qty?: number;
    riskPct?: number;
    sl?: number;
    tp?: number;
    time: number;
    note?: string;
  }): { ok: boolean; error?: string; order?: ReplayPendingOrder } {
    const symbol = normalizeBrokerSymbol(params.symbol);
    if (!symbol) return { ok: false, error: '未选择交易品种。' };
    if (!Number.isFinite(params.price) || params.price <= 0) {
      return { ok: false, error: '挂单触发价格必须大于 0。' };
    }
    const slTpErr = validateSlTp(params.side, params.price, params.sl, params.tp);
    if (slTpErr) return { ok: false, error: slTpErr };

    const qtyRes = this.resolveOrderQty(params.price, params.sl, params.qty, params.riskPct);
    if (!qtyRes.ok) return { ok: false, error: qtyRes.error };

    const orderType: 'limit' | 'stop' =
      params.side === 'long'
        ? params.price <= params.currentPrice
          ? 'limit'
          : 'stop'
        : params.price >= params.currentPrice
          ? 'limit'
          : 'stop';

    const order: ReplayPendingOrder = {
      id: makeId('ord'),
      symbol,
      side: params.side,
      orderType,
      price: params.price,
      qty: qtyRes.qty,
      sl: params.sl,
      tp: params.tp,
      createdAt: params.time,
      note: params.note,
    };

    this.pendingOrders = [...this.pendingOrders, order];
    this.emit();
    return { ok: true, order };
  }

  onReplayBar(symbol: string, bar: ReplayBar): { triggeredEvents: string[] } {
    const norm = normalizeBrokerSymbol(symbol);
    if (!norm || !Number.isFinite(bar.close)) return { triggeredEvents: [] };
    const key = `${norm}:${bar.time}`;
    if (this.lastProcessedBarKey === key) return { triggeredEvents: [] };
    this.lastProcessedBarKey = key;

    this.lastMarkPriceBySymbol[norm] = bar.close;
    this.lastBarTimeBySymbol[norm] = bar.time;

    const triggeredEvents: string[] = [];
    const preexistingIds = new Set(this.positions.map((p) => p.id));

    // Phase 1: check pending orders on this symbol
    const remainingPending: ReplayPendingOrder[] = [];
    for (const order of this.pendingOrders) {
      if (normalizeBrokerSymbol(order.symbol) !== norm) {
        remainingPending.push(order);
        continue;
      }

      let fillPrice: number | null = null;
      if (order.side === 'long' && order.orderType === 'limit' && bar.low <= order.price) {
        fillPrice = Math.min(bar.open, order.price);
      } else if (order.side === 'long' && order.orderType === 'stop' && bar.high >= order.price) {
        fillPrice = Math.max(bar.open, order.price);
      } else if (order.side === 'short' && order.orderType === 'limit' && bar.high >= order.price) {
        fillPrice = Math.max(bar.open, order.price);
      } else if (order.side === 'short' && order.orderType === 'stop' && bar.low <= order.price) {
        fillPrice = Math.min(bar.open, order.price);
      }

      if (fillPrice !== null) {
        this.openPositionInternal({
          symbol: norm,
          side: order.side,
          qty: order.qty,
          entryPrice: fillPrice,
          entryTime: bar.time,
          sl: order.sl,
          tp: order.tp,
          note: order.note,
        });
        triggeredEvents.push(
          `${order.side === 'long' ? '买入' : '卖出'}挂单成交 @ ${fillPrice}`
        );
      } else {
        remainingPending.push(order);
      }
    }
    this.pendingOrders = remainingPending;

    // Phase 2: check SL/TP on open positions
    const stillOpen: ReplayPosition[] = [];
    for (const pos of this.positions) {
      if (normalizeBrokerSymbol(pos.symbol) !== norm) {
        stillOpen.push(pos);
        continue;
      }

      const updatedPos: ReplayPosition = {
        ...pos,
        barsHeld: preexistingIds.has(pos.id) ? pos.barsHeld + 1 : pos.barsHeld,
      };

      const sl = updatedPos.sl;
      const tp = updatedPos.tp;
      const slHit =
        sl !== undefined &&
        (updatedPos.side === 'long' ? bar.low <= sl : bar.high >= sl);
      const tpHit =
        tp !== undefined &&
        (updatedPos.side === 'long' ? bar.high >= tp : bar.low <= tp);

      // Conservative fill order: if both SL and TP hit in the same bar, assume SL hit first
      if (slHit && sl !== undefined) {
        const exitPrice =
          updatedPos.side === 'long' ? Math.min(bar.open, sl) : Math.max(bar.open, sl);
        const closed = this.recordClosedTrade(updatedPos, exitPrice, bar.time, 'SL');
        triggeredEvents.push(`止损平仓 (${closed.netPnl >= 0 ? '+' : ''}${closed.netPnl.toFixed(2)})`);
      } else if (tpHit && tp !== undefined) {
        const exitPrice =
          updatedPos.side === 'long' ? Math.max(bar.open, tp) : Math.min(bar.open, tp);
        const closed = this.recordClosedTrade(updatedPos, exitPrice, bar.time, 'TP');
        triggeredEvents.push(`止盈平仓 (${closed.netPnl >= 0 ? '+' : ''}${closed.netPnl.toFixed(2)})`);
      } else {
        stillOpen.push(updatedPos);
      }
    }
    this.positions = stillOpen;

    this.emit();
    return { triggeredEvents };
  }

  private recordClosedTrade(
    pos: ReplayPosition,
    exitPrice: number,
    exitTime: number,
    exitReason: ExitReason
  ): ReplayClosedTrade {
    const diff = pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
    const grossPnl = diff * pos.qty;
    const exitFee = exitPrice * pos.qty * (this.config.feeRatePct / 100);
    const totalFee = pos.entryFee + exitFee;
    const netPnl = grossPnl - totalFee;

    // entryFee was already subtracted when position opened
    this.balance += grossPnl - exitFee;
    const notional = pos.entryPrice * pos.qty;
    const returnPct = notional > 0 ? (netPnl / notional) * 100 : 0;
    const rMultiple = pos.initialRisk && pos.initialRisk > 0 ? netPnl / pos.initialRisk : null;

    const trade: ReplayClosedTrade = {
      id: makeId('trd'),
      positionId: pos.id,
      symbol: pos.symbol,
      side: pos.side,
      qty: pos.qty,
      entryPrice: pos.entryPrice,
      exitPrice,
      entryTime: pos.entryTime,
      exitTime,
      sl: pos.sl,
      tp: pos.tp,
      initialRisk: pos.initialRisk,
      grossPnl,
      fee: totalFee,
      netPnl,
      returnPct,
      rMultiple,
      barsHeld: pos.barsHeld,
      exitReason,
      balanceAfter: this.balance,
    };

    this.closedTrades = [...this.closedTrades, trade];
    return trade;
  }

  updatePositionSlTp(
    id: string,
    sl: number | undefined,
    tp: number | undefined,
    currentPrice?: number
  ): { ok: boolean; error?: string } {
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    const norm = normalizeBrokerSymbol(pos.symbol);
    const refPrice =
      currentPrice !== undefined && Number.isFinite(currentPrice) && currentPrice > 0
        ? currentPrice
        : this.lastMarkPriceBySymbol[norm] ?? pos.entryPrice;
    const err = validateSlTp(pos.side, refPrice, sl, tp, '当前市价');
    if (err) return { ok: false, error: err };

    this.positions = this.positions.map((p) => {
      if (p.id !== id) return p;
      const isLossSideSl =
        sl !== undefined &&
        (p.side === 'long' ? sl < p.entryPrice : sl > p.entryPrice);
      const nextInitialRisk =
        p.initialRisk !== undefined
          ? p.initialRisk
          : isLossSideSl && sl !== undefined
            ? Math.abs(p.entryPrice - sl) * p.qty
            : undefined;
      return {
        ...p,
        sl,
        tp,
        initialRisk: nextInitialRisk,
        originalInitialRisk: p.originalInitialRisk ?? nextInitialRisk,
      };
    });
    this.emit();
    return { ok: true };
  }

  moveSlToBreakeven(
    id: string,
    currentPrice?: number
  ): { ok: boolean; error?: string } {
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    const norm = normalizeBrokerSymbol(pos.symbol);
    const refPrice =
      currentPrice !== undefined && Number.isFinite(currentPrice) && currentPrice > 0
        ? currentPrice
        : this.lastMarkPriceBySymbol[norm] ?? pos.entryPrice;
    const inProfit = pos.side === 'long' ? refPrice > pos.entryPrice : refPrice < pos.entryPrice;
    if (!inProfit) {
      return { ok: false, error: '当前持仓未处于浮盈状态，无法将止损移至保本。' };
    }
    this.positions = this.positions.map((p) => (p.id === id ? { ...p, sl: p.entryPrice } : p));
    this.emit();
    return { ok: true };
  }

  closePosition(
    id: string,
    exitPrice: number,
    exitTime: number,
    reason: ExitReason = 'Manual'
  ): ReplayClosedTrade | null {
    const idx = this.positions.findIndex((p) => p.id === id);
    if (idx < 0 || !Number.isFinite(exitPrice) || exitPrice <= 0) return null;
    const pos = this.positions[idx];
    this.positions = this.positions.filter((p) => p.id !== id);
    const closed = this.recordClosedTrade(pos, exitPrice, exitTime, reason);
    this.emit();
    return closed;
  }

  partialClosePosition(
    id: string,
    closeQty: number,
    exitPrice: number,
    exitTime: number,
    opts?: { moveSlToBreakeven?: boolean }
  ): {
    ok: boolean;
    error?: string;
    trade?: ReplayClosedTrade;
    closedFully?: boolean;
    remainingQty?: number;
    movedSlToBreakeven?: boolean;
  } {
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
      return { ok: false, error: '价格无效。' };
    }
    const actualCloseQty = round4(closeQty);
    if (!Number.isFinite(actualCloseQty) || actualCloseQty <= 0) {
      return { ok: false, error: '减仓数量必须大于 0。' };
    }

    const remainQty = round4(pos.qty - actualCloseQty);
    if (actualCloseQty >= pos.qty - 1e-8 || remainQty <= 0) {
      this.positions = this.positions.filter((p) => p.id !== id);
      const trade = this.recordClosedTrade(pos, exitPrice, exitTime, 'Manual');
      this.emit();
      return { ok: true, trade, closedFully: true, remainingQty: 0 };
    }

    const ratio = actualCloseQty / pos.qty;
    const closedEntryFee = pos.entryFee * ratio;
    const remainEntryFee = Math.max(0, pos.entryFee - closedEntryFee);
    const closedInitialRisk =
      pos.initialRisk !== undefined ? pos.initialRisk * ratio : undefined;
    const remainInitialRisk =
      pos.initialRisk !== undefined
        ? Math.max(0, pos.initialRisk - (closedInitialRisk ?? 0))
        : undefined;

    const diff =
      pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
    const grossPnl = diff * actualCloseQty;
    const exitFee = exitPrice * actualCloseQty * (this.config.feeRatePct / 100);
    const totalFee = closedEntryFee + exitFee;
    const netPnl = grossPnl - totalFee;

    // closedEntryFee was already deducted when the position opened
    this.balance += grossPnl - exitFee;

    const notional = pos.entryPrice * actualCloseQty;
    const returnPct = notional > 0 ? (netPnl / notional) * 100 : 0;
    const rMultiple =
      closedInitialRisk !== undefined && closedInitialRisk > 0
        ? netPnl / closedInitialRisk
        : null;

    const trade: ReplayClosedTrade = {
      id: makeId('trd'),
      positionId: pos.id,
      symbol: pos.symbol,
      side: pos.side,
      qty: actualCloseQty,
      entryPrice: pos.entryPrice,
      exitPrice,
      entryTime: pos.entryTime,
      exitTime,
      sl: pos.sl,
      tp: pos.tp,
      initialRisk: closedInitialRisk,
      grossPnl,
      fee: totalFee,
      netPnl,
      returnPct,
      rMultiple,
      barsHeld: pos.barsHeld,
      exitReason: 'Partial',
      balanceAfter: this.balance,
    };

    const canMoveBe =
      Boolean(opts?.moveSlToBreakeven) &&
      (pos.side === 'long' ? exitPrice > pos.entryPrice : exitPrice < pos.entryPrice);

    this.closedTrades = [...this.closedTrades, trade];
    this.positions = this.positions.map((p) =>
      p.id === id
        ? {
            ...p,
            qty: remainQty,
            originalQty: p.originalQty ?? p.qty,
            entryFee: remainEntryFee,
            initialRisk: remainInitialRisk,
            originalInitialRisk: p.originalInitialRisk ?? p.initialRisk,
            sl: canMoveBe ? p.entryPrice : p.sl,
          }
        : p
    );
    this.emit();
    return {
      ok: true,
      trade,
      closedFully: false,
      remainingQty: remainQty,
      movedSlToBreakeven: canMoveBe,
    };
  }

  closeAllPositions(
    symbol: string | null,
    getExitPrice: (posSymbol: string) => number | undefined,
    exitTime: number
  ): number {
    const normFilter = symbol ? normalizeBrokerSymbol(symbol) : null;
    let count = 0;
    const remaining: ReplayPosition[] = [];
    for (const pos of this.positions) {
      const posNorm = normalizeBrokerSymbol(pos.symbol);
      if (normFilter && posNorm !== normFilter) {
        remaining.push(pos);
        continue;
      }
      const price = getExitPrice(posNorm) ?? this.lastMarkPriceBySymbol[posNorm] ?? pos.entryPrice;
      this.recordClosedTrade(pos, price, exitTime, 'CloseAll');
      count += 1;
    }
    if (count > 0) {
      this.positions = remaining;
      this.emit();
    }
    return count;
  }

  reversePosition(id: string, price: number, time: number): { ok: boolean; error?: string } {
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    if (!Number.isFinite(price) || price <= 0) return { ok: false, error: '价格无效。' };

    this.positions = this.positions.filter((p) => p.id !== id);
    this.recordClosedTrade(pos, price, time, 'Reverse');

    const nextSide: OrderSide = pos.side === 'long' ? 'short' : 'long';
    this.openPositionInternal({
      symbol: pos.symbol,
      side: nextSide,
      qty: pos.qty,
      entryPrice: price,
      entryTime: time,
      note: '反手开仓',
    });
    this.emit();
    return { ok: true };
  }

  cancelPendingOrder(id: string): void {
    const next = this.pendingOrders.filter((o) => o.id !== id);
    if (next.length !== this.pendingOrders.length) {
      this.pendingOrders = next;
      this.emit();
    }
  }

  updateConfig(patch: Partial<ReplayAccountConfig>): void {
    const prevInitial = this.config.initialBalance;
    const next: ReplayAccountConfig = {
      initialBalance:
        patch.initialBalance !== undefined && Number.isFinite(patch.initialBalance) && patch.initialBalance > 0
          ? patch.initialBalance
          : prevInitial,
      feeRatePct:
        patch.feeRatePct !== undefined && Number.isFinite(patch.feeRatePct) && patch.feeRatePct >= 0
          ? patch.feeRatePct
          : this.config.feeRatePct,
      sizingMode: patch.sizingMode ?? this.config.sizingMode,
      defaultQty:
        patch.defaultQty !== undefined && Number.isFinite(patch.defaultQty) && patch.defaultQty > 0
          ? patch.defaultQty
          : this.config.defaultQty,
      defaultRiskPct:
        patch.defaultRiskPct !== undefined && Number.isFinite(patch.defaultRiskPct) && patch.defaultRiskPct > 0
          ? patch.defaultRiskPct
          : this.config.defaultRiskPct,
    };

    if (
      this.positions.length === 0 &&
      this.closedTrades.length === 0 &&
      next.initialBalance !== prevInitial
    ) {
      this.balance = next.initialBalance;
    }

    this.config = next;
    this.emit();
  }

  resetSession(newInitialBalance?: number): void {
    const initial =
      newInitialBalance !== undefined && Number.isFinite(newInitialBalance) && newInitialBalance > 0
        ? newInitialBalance
        : this.config.initialBalance;
    this.config = { ...this.config, initialBalance: initial };
    this.balance = initial;
    this.positions = [];
    this.pendingOrders = [];
    this.closedTrades = [];
    this.lastProcessedBarKey = null;
    this.emit();
  }

  restoreSnapshot(
    snapshot: ReplayBrokerSnapshot,
    opts?: { symbol?: string; cursorTime?: number }
  ): void {
    const clean = sanitizeBrokerSnapshot(snapshot);
    this.config = clean.config;
    this.balance = clean.balance;
    this.positions = [...clean.positions];
    this.pendingOrders = [...clean.pendingOrders];
    this.closedTrades = [...clean.closedTrades];
    this.lastMarkPriceBySymbol = { ...clean.lastMarkPriceBySymbol };
    this.lastBarTimeBySymbol = { ...clean.lastBarTimeBySymbol };

    const normSym = opts?.symbol ? normalizeBrokerSymbol(opts.symbol) : '';
    const curTime = opts?.cursorTime;
    this.lastProcessedBarKey =
      normSym && typeof curTime === 'number' && Number.isFinite(curTime) && curTime > 0
        ? `${normSym}:${curTime}`
        : null;

    this.emit();
  }

  computeAnalytics(symbolFilter?: string | null): ReplayAnalytics {
    const normFilter = symbolFilter ? normalizeBrokerSymbol(symbolFilter) : null;
    const trades = normFilter
      ? this.closedTrades.filter((t) => normalizeBrokerSymbol(t.symbol) === normFilter)
      : this.closedTrades;

    const initialBalance = this.config.initialBalance;
    const unrealizedPnl = this.getUnrealizedPnl(normFilter);
    const balance = normFilter
      ? initialBalance + trades.reduce((sum, t) => sum + t.netPnl, 0) -
        this.positions
          .filter((p) => normalizeBrokerSymbol(p.symbol) === normFilter)
          .reduce((sum, p) => sum + p.entryFee, 0)
      : this.balance;
    const equity = balance + unrealizedPnl;

    let totalFees = 0;
    let runningBalance = initialBalance;
    let peakEquity = initialBalance;
    let maxDrawdown = 0;
    let maxDrawdownPct = 0;

    const equityCurve: ReplayEquityPoint[] = [
      {
        index: 0,
        time: trades[0]?.entryTime ?? Date.now(),
        balance: initialBalance,
        drawdownPct: 0,
      },
    ];

    interface GroupedOrder {
      key: string;
      side: OrderSide;
      netPnl: number;
      barsHeld: number;
      riskSum: number;
      hasRisk: boolean;
      lastIndex: number;
    }

    const groupMap = new Map<string, GroupedOrder>();

    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      totalFees += t.fee;

      runningBalance = normFilter ? runningBalance + t.netPnl : t.balanceAfter;
      if (runningBalance > peakEquity) peakEquity = runningBalance;
      const dd = peakEquity - runningBalance;
      const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

      equityCurve.push({
        index: i + 1,
        time: t.exitTime,
        balance: runningBalance,
        drawdownPct: ddPct,
      });

      const groupKey = t.positionId ?? t.id;
      const derivedRisk =
        t.initialRisk !== undefined && t.initialRisk > 0
          ? t.initialRisk
          : t.rMultiple !== null && Number.isFinite(t.rMultiple) && Math.abs(t.rMultiple) > 1e-9
            ? Math.abs(t.netPnl / t.rMultiple)
            : 0;
      const hasRisk =
        (t.initialRisk !== undefined && t.initialRisk > 0) ||
        (t.rMultiple !== null && Number.isFinite(t.rMultiple) && derivedRisk > 0);

      const existing = groupMap.get(groupKey);
      if (existing) {
        existing.netPnl += t.netPnl;
        existing.barsHeld = Math.max(existing.barsHeld, t.barsHeld);
        if (hasRisk) {
          existing.riskSum += derivedRisk;
          existing.hasRisk = true;
        }
        existing.lastIndex = i;
      } else {
        groupMap.set(groupKey, {
          key: groupKey,
          side: t.side,
          netPnl: t.netPnl,
          barsHeld: t.barsHeld,
          riskSum: hasRisk ? derivedRisk : 0,
          hasRisk,
          lastIndex: i,
        });
      }
    }

    const groupedOrders = [...groupMap.values()].sort((a, b) => a.lastIndex - b.lastIndex);

    let wins = 0;
    let losses = 0;
    let breakevens = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let totalBars = 0;
    let rSum = 0;
    let rCount = 0;
    let largestWin = 0;
    let largestLoss = 0;
    let curWinStreak = 0;
    let curLossStreak = 0;
    let maxConsecutiveWins = 0;
    let maxConsecutiveLosses = 0;

    const longStats: SideBreakdownStats = { count: 0, wins: 0, winRatePct: 0, netPnl: 0 };
    const shortStats: SideBreakdownStats = { count: 0, wins: 0, winRatePct: 0, netPnl: 0 };

    const returns: number[] = [];
    let grpBalance = initialBalance;

    for (const g of groupedOrders) {
      totalBars += g.barsHeld;

      const sideBucket = g.side === 'long' ? longStats : shortStats;
      sideBucket.count += 1;
      sideBucket.netPnl += g.netPnl;

      if (g.hasRisk && g.riskSum > 1e-9) {
        rSum += g.netPnl / g.riskSum;
        rCount += 1;
      }

      if (grpBalance > 0) {
        returns.push(g.netPnl / grpBalance);
      }
      grpBalance += g.netPnl;

      if (g.netPnl > 1e-8) {
        wins += 1;
        sideBucket.wins += 1;
        grossProfit += g.netPnl;
        if (g.netPnl > largestWin) largestWin = g.netPnl;
        curWinStreak += 1;
        curLossStreak = 0;
        if (curWinStreak > maxConsecutiveWins) maxConsecutiveWins = curWinStreak;
      } else if (g.netPnl < -1e-8) {
        losses += 1;
        grossLoss += Math.abs(g.netPnl);
        if (g.netPnl < largestLoss) largestLoss = g.netPnl;
        curLossStreak += 1;
        curWinStreak = 0;
        if (curLossStreak > maxConsecutiveLosses) maxConsecutiveLosses = curLossStreak;
      } else {
        breakevens += 1;
        curWinStreak = 0;
        curLossStreak = 0;
      }
    }

    const totalFills = trades.length;
    const totalTrades = groupedOrders.length;
    const netPnl = runningBalance - initialBalance;
    const netPnlPct = initialBalance > 0 ? (netPnl / initialBalance) * 100 : 0;
    const decided = wins + losses;
    const winRatePct = decided > 0 ? (wins / decided) * 100 : 0;
    const avgWin = wins > 0 ? grossProfit / wins : 0;
    const avgLoss = losses > 0 ? -(grossLoss / losses) : 0;
    const payoffRatio = wins > 0 && losses > 0 ? avgWin / Math.abs(avgLoss) : null;
    const profitFactor =
      grossLoss === 0 ? (grossProfit > 0 ? Infinity : null) : grossProfit / grossLoss;
    const expectancy = totalTrades > 0 ? netPnl / totalTrades : 0;
    const avgR = rCount > 0 ? rSum / rCount : null;
    const avgBarsHeld = totalTrades > 0 ? totalBars / totalTrades : 0;

    longStats.winRatePct = longStats.count > 0 ? (longStats.wins / longStats.count) * 100 : 0;
    shortStats.winRatePct = shortStats.count > 0 ? (shortStats.wins / shortStats.count) * 100 : 0;

    let sharpeRatio: number | null = null;
    if (returns.length >= 2) {
      const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
      const variance =
        returns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (returns.length - 1);
      const std = Math.sqrt(variance);
      if (std > 1e-10) {
        sharpeRatio = (mean / std) * Math.sqrt(returns.length);
      }
    }

    return {
      initialBalance,
      balance,
      unrealizedPnl,
      equity,
      netPnl,
      netPnlPct,
      totalTrades,
      totalFills,
      wins,
      losses,
      breakevens,
      winRatePct,
      grossProfit,
      grossLoss,
      totalFees,
      profitFactor,
      avgWin,
      avgLoss,
      payoffRatio,
      expectancy,
      avgR,
      rSampleCount: rCount,
      maxDrawdown,
      maxDrawdownPct,
      peakEquity,
      maxConsecutiveWins,
      maxConsecutiveLosses,
      largestWin,
      largestLoss,
      avgBarsHeld,
      sharpeRatio,
      longStats,
      shortStats,
      equityCurve,
    };
  }

  exportTradesCsv(): string {
    const headers = [
      'ID',
      '品种',
      '方向',
      '数量',
      '入场价',
      '出场价',
      '入场时间',
      '出场时间',
      '止损(SL)',
      '止盈(TP)',
      '毛盈亏',
      '手续费',
      '净盈亏',
      '收益率%',
      'R倍数',
      '持仓K线数',
      '平仓原因',
      '平仓后余额',
    ];
    const rows = this.closedTrades.map((t) => [
      t.id,
      t.symbol,
      t.side === 'long' ? '多' : '空',
      t.qty,
      t.entryPrice,
      t.exitPrice,
      new Date(t.entryTime).toISOString(),
      new Date(t.exitTime).toISOString(),
      t.sl ?? '',
      t.tp ?? '',
      t.grossPnl.toFixed(4),
      t.fee.toFixed(4),
      t.netPnl.toFixed(4),
      t.returnPct.toFixed(2),
      t.rMultiple !== null ? t.rMultiple.toFixed(2) : '',
      t.barsHeld,
      t.exitReason,
      t.balanceAfter.toFixed(2),
    ]);
    return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  }
}

export const replayBroker = new ReplayBrokerStore();

if (typeof window !== 'undefined') {
  window.addEventListener('gz:cloud-sync-applied', () => {
    replayBroker.reloadFromStorage();
  });
}
