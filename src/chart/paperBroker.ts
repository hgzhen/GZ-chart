import { toFullTvSymbol } from './tradingViewProvider';
import { notifySyncedStorageChange } from './cloudSync';

export interface PaperBar {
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

export interface PaperAccountConfig {
  initialBalance: number;
  feeRatePct: number;
  sizingMode: SizingMode;
  defaultQty: number;
  defaultRiskPct: number;
  leverage: number;
  slippageBps: number;
}

export interface PaperPosition {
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

export interface PaperPendingOrder {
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

export interface PaperClosedTrade {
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

export interface PaperEquityPoint {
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

export interface PaperMarginMetrics {
  leverage: number;
  balance: number;
  unrealizedPnl: number;
  equity: number;
  usedMargin: number;
  freeMargin: number;
  marginLevelPct: number | null;
}

export interface PaperAnalytics {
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
  equityCurve: PaperEquityPoint[];
}

export interface PaperBrokerSnapshot {
  config: PaperAccountConfig;
  balance: number;
  positions: readonly PaperPosition[];
  pendingOrders: readonly PaperPendingOrder[];
  closedTrades: readonly PaperClosedTrade[];
  lastMarkPriceBySymbol: Readonly<Record<string, number>>;
  lastBarTimeBySymbol: Readonly<Record<string, number>>;
  lastCatchupSummary?: string;
}

export interface PaperExecutionEvent {
  kind:
    | 'market_open'
    | 'pending_fill'
    | 'tp'
    | 'sl'
    | 'manual_close'
    | 'partial_close'
    | 'reverse'
    | 'close_all'
    | 'catchup_summary'
    | 'margin_reject';
  symbol: string;
  side?: OrderSide;
  qty?: number;
  price?: number;
  netPnl?: number;
  message: string;
  isCatchup?: boolean;
  count?: number;
}

export const PAPER_STORAGE_KEY = 'gzchart-paper-broker-v1';

const DEFAULT_CONFIG: PaperAccountConfig = {
  initialBalance: 10000,
  feeRatePct: 0.04,
  sizingMode: 'qty',
  defaultQty: 1,
  defaultRiskPct: 1,
  leverage: 100,
  slippageBps: 0,
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizePaperSymbol(symbol: string): string {
  return toFullTvSymbol(symbol || '');
}

/**
 * Apply adverse slippage in basis points (1 bps = 0.01%).
 * Used for Market orders, Stop orders, and Stop-Loss exits.
 * Limit orders and Take-Profit exits execute at their exact price.
 */
export function applyPaperSlippage(
  price: number,
  side: 'buy' | 'sell',
  slippageBps: number
): number {
  if (!Number.isFinite(price) || price <= 0) return price;
  const bps = Number.isFinite(slippageBps) ? clamp(slippageBps, 0, 500) : 0;
  if (bps <= 0) return price;
  const factor = bps / 10000;
  return side === 'buy' ? price * (1 + factor) : price * (1 - factor);
}

export function computePaperMargin(params: {
  balance: number;
  unrealizedPnl: number;
  positions: readonly PaperPosition[];
  lastMarkPriceBySymbol: Readonly<Record<string, number>>;
  leverage: number;
}): PaperMarginMetrics {
  const leverage = clamp(
    Number.isFinite(params.leverage) && params.leverage >= 1 ? params.leverage : 1,
    1,
    1000
  );
  let usedMargin = 0;
  for (const pos of params.positions) {
    const norm = normalizePaperSymbol(pos.symbol);
    const mark = params.lastMarkPriceBySymbol[norm] ?? pos.entryPrice;
    usedMargin += (pos.qty * mark) / leverage;
  }
  const equity = params.balance + params.unrealizedPnl;
  const freeMargin = equity - usedMargin;
  const marginLevelPct = usedMargin > 1e-8 ? (equity / usedMargin) * 100 : null;
  return {
    leverage,
    balance: params.balance,
    unrealizedPnl: params.unrealizedPnl,
    equity,
    usedMargin,
    freeMargin,
    marginLevelPct,
  };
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

export function sanitizePaperSnapshot(raw: unknown): PaperBrokerSnapshot {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<PaperBrokerSnapshot>) : {};
  let config: PaperAccountConfig = { ...DEFAULT_CONFIG };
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
      leverage:
        typeof c.leverage === 'number' && Number.isFinite(c.leverage) && c.leverage >= 1
          ? clamp(Math.round(c.leverage), 1, 1000)
          : DEFAULT_CONFIG.leverage,
      slippageBps:
        typeof c.slippageBps === 'number' && Number.isFinite(c.slippageBps) && c.slippageBps >= 0
          ? clamp(c.slippageBps, 0, 500)
          : DEFAULT_CONFIG.slippageBps,
    };
  }

  const balance =
    typeof obj.balance === 'number' && Number.isFinite(obj.balance)
      ? obj.balance
      : config.initialBalance;

  const positions = Array.isArray(obj.positions)
    ? obj.positions
        .filter(
          (p): p is PaperPosition =>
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
          (o): o is PaperPendingOrder =>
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
          (t): t is PaperClosedTrade =>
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

export class PaperBrokerStore {
  private config: PaperAccountConfig = { ...DEFAULT_CONFIG };
  private balance = DEFAULT_CONFIG.initialBalance;
  private positions: PaperPosition[] = [];
  private pendingOrders: PaperPendingOrder[] = [];
  private closedTrades: PaperClosedTrade[] = [];
  private lastMarkPriceBySymbol: Record<string, number> = {};
  private lastBarTimeBySymbol: Record<string, number> = {};
  private lastCatchupSummary: string | undefined;
  private listeners = new Set<() => void>();
  private executionListeners = new Set<(ev: PaperExecutionEvent) => void>();
  private snapshot: PaperBrokerSnapshot;
  private lastPersistedRaw: string | null = null;

  constructor(autoLoad = true) {
    if (autoLoad) {
      this.load();
    }
    this.snapshot = this.buildSnapshot();
  }

  private load(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(PAPER_STORAGE_KEY);
      if (!raw) {
        this.lastPersistedRaw = null;
        return;
      }
      const clean = sanitizePaperSnapshot(JSON.parse(raw));
      this.config = clean.config;
      this.balance = clean.balance;
      this.positions = [...clean.positions];
      this.pendingOrders = [...clean.pendingOrders];
      this.closedTrades = [...clean.closedTrades];
      this.lastMarkPriceBySymbol = { ...clean.lastMarkPriceBySymbol };
      this.lastBarTimeBySymbol = { ...clean.lastBarTimeBySymbol };
      this.lastPersistedRaw = raw;
    } catch {
      // ignore corrupted storage
    }
  }

  private syncLatestFromStorageBeforeMutate(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(PAPER_STORAGE_KEY);
      if (raw && raw !== this.lastPersistedRaw) {
        this.load();
        this.snapshot = this.buildSnapshot();
      }
    } catch {
      // ignore storage errors
    }
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const toStore: PaperBrokerSnapshot = {
        config: this.snapshot.config,
        balance: this.snapshot.balance,
        positions: this.snapshot.positions,
        pendingOrders: this.snapshot.pendingOrders,
        closedTrades: this.snapshot.closedTrades,
        lastMarkPriceBySymbol: this.snapshot.lastMarkPriceBySymbol,
        lastBarTimeBySymbol: this.snapshot.lastBarTimeBySymbol,
      };
      const serialized = JSON.stringify(toStore);
      localStorage.setItem(PAPER_STORAGE_KEY, serialized);
      this.lastPersistedRaw = serialized;
      notifySyncedStorageChange(PAPER_STORAGE_KEY);
    } catch {
      // ignore quota failures
    }
  }

  private buildSnapshot(): PaperBrokerSnapshot {
    return {
      config: { ...this.config },
      balance: this.balance,
      positions: [...this.positions],
      pendingOrders: [...this.pendingOrders],
      closedTrades: [...this.closedTrades],
      lastMarkPriceBySymbol: { ...this.lastMarkPriceBySymbol },
      lastBarTimeBySymbol: { ...this.lastBarTimeBySymbol },
      lastCatchupSummary: this.lastCatchupSummary,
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

  private notifyExecution(ev: PaperExecutionEvent): void {
    for (const cb of this.executionListeners) {
      try {
        cb(ev);
      } catch {
        // ignore listener errors
      }
    }
  }

  reloadFromStorage(): void {
    this.config = { ...DEFAULT_CONFIG };
    this.balance = DEFAULT_CONFIG.initialBalance;
    this.positions = [];
    this.pendingOrders = [];
    this.closedTrades = [];
    this.lastMarkPriceBySymbol = {};
    this.lastBarTimeBySymbol = {};
    this.lastCatchupSummary = undefined;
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

  onExecution(cb: (ev: PaperExecutionEvent) => void): () => void {
    this.executionListeners.add(cb);
    return () => this.executionListeners.delete(cb);
  }

  getSnapshot(): PaperBrokerSnapshot {
    return this.snapshot;
  }

  getWatchedSymbols(): string[] {
    const set = new Set<string>();
    for (const pos of this.positions) {
      const n = normalizePaperSymbol(pos.symbol);
      if (n) set.add(n);
    }
    for (const ord of this.pendingOrders) {
      const n = normalizePaperSymbol(ord.symbol);
      if (n) set.add(n);
    }
    return [...set].sort();
  }

  calcPositionPnl(
    pos: PaperPosition,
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
    const normFilter = symbolFilter ? normalizePaperSymbol(symbolFilter) : null;
    let total = 0;
    for (const pos of this.positions) {
      if (normFilter && normalizePaperSymbol(pos.symbol) !== normFilter) continue;
      const mark = this.lastMarkPriceBySymbol[normalizePaperSymbol(pos.symbol)] ?? pos.entryPrice;
      total += this.calcPositionPnl(pos, mark).grossPnl - pos.entryFee;
    }
    return total;
  }

  computeMarginMetrics(): PaperMarginMetrics {
    return computePaperMargin({
      balance: this.balance,
      unrealizedPnl: this.getUnrealizedPnl(null),
      positions: this.positions,
      lastMarkPriceBySymbol: this.lastMarkPriceBySymbol,
      leverage: this.config.leverage,
    });
  }

  checkMarginForOrder(qty: number, execPrice: number): string | null {
    const metrics = this.computeMarginMetrics();
    const requiredMargin = (qty * execPrice) / metrics.leverage;
    if (requiredMargin > metrics.freeMargin + 1e-6) {
      return `保证金不足：需要 $${requiredMargin.toFixed(2)}，当前可用 $${Math.max(0, metrics.freeMargin).toFixed(2)}（杠杆 ${metrics.leverage}x）。`;
    }
    return null;
  }

  updateMark(symbol: string, price: number, time?: number): void {
    const norm = normalizePaperSymbol(symbol);
    if (!norm || !Number.isFinite(price) || price <= 0) return;
    const prevPrice = this.lastMarkPriceBySymbol[norm];
    const prevTime = this.lastBarTimeBySymbol[norm] ?? 0;
    const nextTime = typeof time === 'number' && Number.isFinite(time) ? Math.max(prevTime, time) : prevTime;
    if (prevPrice === price && nextTime === prevTime) return;
    this.lastMarkPriceBySymbol[norm] = price;
    if (nextTime > 0) {
      this.lastBarTimeBySymbol[norm] = nextTime;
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

  openMarketPosition(params: {
    symbol: string;
    side: OrderSide;
    qty?: number;
    riskPct?: number;
    sl?: number;
    tp?: number;
    price: number;
    time?: number;
    note?: string;
  }): { ok: boolean; error?: string; position?: PaperPosition } {
    this.syncLatestFromStorageBeforeMutate();
    const symbol = normalizePaperSymbol(params.symbol);
    if (!symbol) return { ok: false, error: '未选择交易品种。' };
    if (!Number.isFinite(params.price) || params.price <= 0) {
      return { ok: false, error: '当前市场价格尚未就绪。' };
    }

    const execPrice = applyPaperSlippage(
      params.price,
      params.side === 'long' ? 'buy' : 'sell',
      this.config.slippageBps
    );

    const slTpErr = validateSlTp(params.side, execPrice, params.sl, params.tp);
    if (slTpErr) return { ok: false, error: slTpErr };

    const qtyRes = this.resolveOrderQty(execPrice, params.sl, params.qty, params.riskPct);
    if (!qtyRes.ok) return { ok: false, error: qtyRes.error };

    const marginErr = this.checkMarginForOrder(qtyRes.qty, execPrice);
    if (marginErr) return { ok: false, error: marginErr };

    const nowTime = params.time ?? Date.now();
    const pos = this.openPositionInternal({
      symbol,
      side: params.side,
      qty: qtyRes.qty,
      entryPrice: execPrice,
      entryTime: nowTime,
      sl: params.sl,
      tp: params.tp,
      note: params.note,
    });

    this.lastMarkPriceBySymbol[symbol] = params.price;
    this.lastBarTimeBySymbol[symbol] = Math.max(this.lastBarTimeBySymbol[symbol] ?? 0, nowTime);
    this.emit();

    this.notifyExecution({
      kind: 'market_open',
      symbol,
      side: params.side,
      qty: pos.qty,
      price: execPrice,
      message: `${symbol} ${params.side === 'long' ? '买入做多' : '卖出做空'} ${pos.qty} @ ${execPrice}`,
    });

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
  }): PaperPosition {
    const entryFee = params.entryPrice * params.qty * (this.config.feeRatePct / 100);
    this.balance -= entryFee;
    const initialRisk =
      params.sl !== undefined ? Math.abs(params.entryPrice - params.sl) * params.qty : undefined;
    const pos: PaperPosition = {
      id: makeId('ppos'),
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
    time?: number;
    note?: string;
  }): { ok: boolean; error?: string; order?: PaperPendingOrder } {
    this.syncLatestFromStorageBeforeMutate();
    const symbol = normalizePaperSymbol(params.symbol);
    if (!symbol) return { ok: false, error: '未选择交易品种。' };
    if (!Number.isFinite(params.price) || params.price <= 0) {
      return { ok: false, error: '挂单触发价格必须大于 0。' };
    }
    const slTpErr = validateSlTp(params.side, params.price, params.sl, params.tp);
    if (slTpErr) return { ok: false, error: slTpErr };

    const qtyRes = this.resolveOrderQty(params.price, params.sl, params.qty, params.riskPct);
    if (!qtyRes.ok) return { ok: false, error: qtyRes.error };

    const marginErr = this.checkMarginForOrder(qtyRes.qty, params.price);
    if (marginErr) return { ok: false, error: marginErr };

    const refCurr =
      Number.isFinite(params.currentPrice) && params.currentPrice > 0
        ? params.currentPrice
        : this.lastMarkPriceBySymbol[symbol] ?? params.price;

    const orderType: 'limit' | 'stop' =
      params.side === 'long'
        ? params.price <= refCurr
          ? 'limit'
          : 'stop'
        : params.price >= refCurr
          ? 'limit'
          : 'stop';

    const nowTime = params.time ?? Date.now();
    const order: PaperPendingOrder = {
      id: makeId('pord'),
      symbol,
      side: params.side,
      orderType,
      price: params.price,
      qty: qtyRes.qty,
      sl: params.sl,
      tp: params.tp,
      createdAt: nowTime,
      note: params.note,
    };

    this.pendingOrders = [...this.pendingOrders, order];
    this.lastBarTimeBySymbol[symbol] = Math.max(this.lastBarTimeBySymbol[symbol] ?? 0, nowTime);
    this.emit();
    return { ok: true, order };
  }

  private evaluateBarInternal(
    norm: string,
    bar: PaperBar,
    opts: { isCatchup: boolean }
  ): { filled: number; closed: number; changed: boolean; events: PaperExecutionEvent[] } {
    const prevTime = this.lastBarTimeBySymbol[norm] ?? 0;
    const isNewBar = bar.time > prevTime;

    this.lastMarkPriceBySymbol[norm] = bar.close;
    if (bar.time > prevTime) {
      this.lastBarTimeBySymbol[norm] = bar.time;
    }

    const events: PaperExecutionEvent[] = [];
    let filled = 0;
    let closed = 0;
    let changed = false;
    const preexistingIds = new Set(this.positions.map((p) => p.id));

    // Phase 1: Evaluate pending limit / stop orders
    const remainingPending: PaperPendingOrder[] = [];
    for (const order of this.pendingOrders) {
      if (normalizePaperSymbol(order.symbol) !== norm) {
        remainingPending.push(order);
        continue;
      }

      // Skip bars that ended at or before order creation time (for catch-up safety)
      if (bar.time + 60_000 <= order.createdAt) {
        remainingPending.push(order);
        continue;
      }

      const isMidBarCreation = bar.time < order.createdAt;
      if (isMidBarCreation && opts.isCatchup) {
        remainingPending.push(order);
        continue;
      }
      const effOpen = isMidBarCreation ? bar.close : bar.open;
      const effHigh = isMidBarCreation ? bar.close : bar.high;
      const effLow = isMidBarCreation ? bar.close : bar.low;

      let rawFillPrice: number | null = null;
      if (order.side === 'long' && order.orderType === 'limit' && effLow <= order.price) {
        // Limit executes at exact limit price (or better open)
        rawFillPrice = effOpen <= order.price ? effOpen : order.price;
      } else if (order.side === 'long' && order.orderType === 'stop' && effHigh >= order.price) {
        rawFillPrice = applyPaperSlippage(
          Math.max(effOpen, order.price),
          'buy',
          this.config.slippageBps
        );
      } else if (order.side === 'short' && order.orderType === 'limit' && effHigh >= order.price) {
        rawFillPrice = effOpen >= order.price ? effOpen : order.price;
      } else if (order.side === 'short' && order.orderType === 'stop' && effLow <= order.price) {
        rawFillPrice = applyPaperSlippage(
          Math.min(effOpen, order.price),
          'sell',
          this.config.slippageBps
        );
      }

      if (rawFillPrice !== null) {
        const marginErr = this.checkMarginForOrder(order.qty, rawFillPrice);
        if (marginErr) {
          changed = true;
          events.push({
            kind: 'margin_reject',
            symbol: norm,
            side: order.side,
            qty: order.qty,
            price: rawFillPrice,
            isCatchup: opts.isCatchup,
            message: `${norm} 挂单触发但${marginErr} 已自动撤销该挂单。`,
          });
          continue;
        }

        const pos = this.openPositionInternal({
          symbol: norm,
          side: order.side,
          qty: order.qty,
          entryPrice: rawFillPrice,
          entryTime: isMidBarCreation ? Math.max(order.createdAt, bar.time + 1) : bar.time,
          sl: order.sl,
          tp: order.tp,
          note: order.note,
        });
        filled += 1;
        changed = true;
        events.push({
          kind: 'pending_fill',
          symbol: norm,
          side: order.side,
          qty: pos.qty,
          price: rawFillPrice,
          isCatchup: opts.isCatchup,
          message: `${norm} ${order.orderType === 'limit' ? '限价' : '突破'}${order.side === 'long' ? '买单' : '卖单'}成交 ${pos.qty} @ ${rawFillPrice}`,
        });
      } else {
        remainingPending.push(order);
      }
    }
    this.pendingOrders = remainingPending;

    // Phase 2: Evaluate SL / TP on open positions
    const stillOpen: PaperPosition[] = [];
    for (const pos of this.positions) {
      if (normalizePaperSymbol(pos.symbol) !== norm) {
        stillOpen.push(pos);
        continue;
      }

      // Skip bars that ended at or before position entry time
      if (bar.time + 60_000 <= pos.entryTime) {
        stillOpen.push(pos);
        continue;
      }

      const isMidBarEntry = bar.time < pos.entryTime;
      if (isMidBarEntry && opts.isCatchup) {
        stillOpen.push(pos);
        continue;
      }

      const updatedPos: PaperPosition = {
        ...pos,
        barsHeld: isNewBar && preexistingIds.has(pos.id) ? pos.barsHeld + 1 : pos.barsHeld,
      };

      const effOpen = isMidBarEntry
        ? bar.close
        : !preexistingIds.has(pos.id)
          ? pos.entryPrice
          : bar.open;
      const effHigh = isMidBarEntry ? bar.close : bar.high;
      const effLow = isMidBarEntry ? bar.close : bar.low;

      const sl = updatedPos.sl;
      const tp = updatedPos.tp;
      const slHit =
        sl !== undefined &&
        (updatedPos.side === 'long' ? effLow <= sl : effHigh >= sl);
      const tpHit =
        tp !== undefined &&
        (updatedPos.side === 'long' ? effHigh >= tp : effLow <= tp);

      // Conservative fill order: if both SL and TP are touched in the same bar, assume SL triggers first
      if (slHit && sl !== undefined) {
        const baseExit =
          updatedPos.side === 'long' ? Math.min(effOpen, sl) : Math.max(effOpen, sl);
        const exitPrice = applyPaperSlippage(
          baseExit,
          updatedPos.side === 'long' ? 'sell' : 'buy',
          this.config.slippageBps
        );
        const closedTrade = this.recordClosedTrade(updatedPos, exitPrice, bar.time, 'SL');
        closed += 1;
        changed = true;
        events.push({
          kind: 'sl',
          symbol: norm,
          side: updatedPos.side,
          qty: updatedPos.qty,
          price: exitPrice,
          netPnl: closedTrade.netPnl,
          isCatchup: opts.isCatchup,
          message: `${norm} 触发止损平仓 (${closedTrade.netPnl >= 0 ? '+' : '-'}$${Math.abs(closedTrade.netPnl).toFixed(2)})`,
        });
      } else if (tpHit && tp !== undefined) {
        // TP limit executes at exact TP (or better open)
        const exitPrice =
          updatedPos.side === 'long' ? Math.max(effOpen, tp) : Math.min(effOpen, tp);
        const closedTrade = this.recordClosedTrade(updatedPos, exitPrice, bar.time, 'TP');
        closed += 1;
        changed = true;
        events.push({
          kind: 'tp',
          symbol: norm,
          side: updatedPos.side,
          qty: updatedPos.qty,
          price: exitPrice,
          netPnl: closedTrade.netPnl,
          isCatchup: opts.isCatchup,
          message: `${norm} 触发止盈平仓 (${closedTrade.netPnl >= 0 ? '+' : '-'}$${Math.abs(closedTrade.netPnl).toFixed(2)})`,
        });
      } else {
        stillOpen.push(updatedPos);
      }
    }
    this.positions = stillOpen;

    return { filled, closed, changed, events };
  }

  /**
   * Evaluate live 1m bar updates from /ws/market or active chart ticks.
   * Only persists to localStorage/cloud-sync when an order fills or position closes.
   */
  onLiveBar(symbol: string, bar: PaperBar): { triggeredEvents: PaperExecutionEvent[] } {
    this.syncLatestFromStorageBeforeMutate();
    const norm = normalizePaperSymbol(symbol);
    if (!norm || !Number.isFinite(bar.close) || bar.close <= 0) {
      return { triggeredEvents: [] };
    }

    const res = this.evaluateBarInternal(norm, bar, { isCatchup: false });
    if (res.changed) {
      this.emit();
      for (const ev of res.events) {
        this.notifyExecution(ev);
      }
    } else {
      this.emitMemoryOnly();
    }
    return { triggeredEvents: res.events };
  }

  getCatchupBaseline(symbol: string): number {
    const norm = normalizePaperSymbol(symbol);
    if (!norm) return 0;
    const lastBarTime = this.lastBarTimeBySymbol[norm] ?? 0;
    if (lastBarTime > 0) return lastBarTime;
    const minTradeTime = Math.min(
      ...this.positions
        .filter((p) => normalizePaperSymbol(p.symbol) === norm)
        .map((p) => p.entryTime),
      ...this.pendingOrders
        .filter((o) => normalizePaperSymbol(o.symbol) === norm)
        .map((o) => o.createdAt),
      Infinity
    );
    return Number.isFinite(minTradeTime) ? minTradeTime : 0;
  }

  /**
   * Replay missed historical bars after app reload / tab resume so pending orders & SL/TP trigger in order.
   */
  onCatchupBars(
    symbol: string,
    bars: readonly PaperBar[],
    explicitBaseline?: number
  ): { filled: number; closed: number } {
    this.syncLatestFromStorageBeforeMutate();
    const norm = normalizePaperSymbol(symbol);
    if (!norm || !Array.isArray(bars) || bars.length === 0) {
      return { filled: 0, closed: 0 };
    }

    const baseline =
      explicitBaseline !== undefined && Number.isFinite(explicitBaseline)
        ? explicitBaseline
        : this.getCatchupBaseline(norm);

    const sorted = bars
      .filter((b) => b && Number.isFinite(b.time) && Number.isFinite(b.close) && b.time > baseline)
      .slice()
      .sort((a, b) => a.time - b.time);

    if (sorted.length === 0) {
      return { filled: 0, closed: 0 };
    }

    let filled = 0;
    let closed = 0;
    let changed = false;

    for (const bar of sorted) {
      const hasWork =
        this.positions.some((p) => normalizePaperSymbol(p.symbol) === norm) ||
        this.pendingOrders.some((o) => normalizePaperSymbol(o.symbol) === norm);
      if (!hasWork) {
        this.lastMarkPriceBySymbol[norm] = bar.close;
        this.lastBarTimeBySymbol[norm] = Math.max(this.lastBarTimeBySymbol[norm] ?? 0, bar.time);
        continue;
      }
      const step = this.evaluateBarInternal(norm, bar, { isCatchup: true });
      filled += step.filled;
      closed += step.closed;
      if (step.changed) changed = true;
    }

    if (filled + closed > 0) {
      this.lastCatchupSummary = `${norm} 离线追平：${filled} 笔挂单成交，${closed} 笔触发平仓`;
    }

    if (changed || sorted.length > 0) {
      this.emit();
    }

    if (filled + closed > 0) {
      this.notifyExecution({
        kind: 'catchup_summary',
        symbol: norm,
        count: filled + closed,
        isCatchup: true,
        message: `${norm} 离线追平完成：${filled} 笔成交 / ${closed} 笔平仓`,
      });
    }

    return { filled, closed };
  }

  private recordClosedTrade(
    pos: PaperPosition,
    exitPrice: number,
    exitTime: number,
    exitReason: ExitReason
  ): PaperClosedTrade {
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

    const trade: PaperClosedTrade = {
      id: makeId('ptrd'),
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
    this.syncLatestFromStorageBeforeMutate();
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    const norm = normalizePaperSymbol(pos.symbol);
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
    this.syncLatestFromStorageBeforeMutate();
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    const norm = normalizePaperSymbol(pos.symbol);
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
    exitTime = Date.now(),
    reason: ExitReason = 'Manual'
  ): PaperClosedTrade | null {
    this.syncLatestFromStorageBeforeMutate();
    const idx = this.positions.findIndex((p) => p.id === id);
    if (idx < 0 || !Number.isFinite(exitPrice) || exitPrice <= 0) return null;
    const pos = this.positions[idx];
    const execPrice = applyPaperSlippage(
      exitPrice,
      pos.side === 'long' ? 'sell' : 'buy',
      this.config.slippageBps
    );
    this.positions = this.positions.filter((p) => p.id !== id);
    const closed = this.recordClosedTrade(pos, execPrice, exitTime, reason);
    this.emit();
    this.notifyExecution({
      kind: 'manual_close',
      symbol: pos.symbol,
      side: pos.side,
      qty: pos.qty,
      price: execPrice,
      netPnl: closed.netPnl,
      message: `${pos.symbol} 已平仓 ${pos.qty} (${closed.netPnl >= 0 ? '+' : '-'}$${Math.abs(closed.netPnl).toFixed(2)})`,
    });
    return closed;
  }

  partialClosePosition(
    id: string,
    closeQty: number,
    exitPrice: number,
    exitTime = Date.now(),
    opts?: { moveSlToBreakeven?: boolean }
  ): {
    ok: boolean;
    error?: string;
    trade?: PaperClosedTrade;
    closedFully?: boolean;
    remainingQty?: number;
    movedSlToBreakeven?: boolean;
  } {
    this.syncLatestFromStorageBeforeMutate();
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
      return { ok: false, error: '价格无效。' };
    }
    const actualCloseQty = round4(closeQty);
    if (!Number.isFinite(actualCloseQty) || actualCloseQty <= 0) {
      return { ok: false, error: '减仓数量必须大于 0。' };
    }

    const execPrice = applyPaperSlippage(
      exitPrice,
      pos.side === 'long' ? 'sell' : 'buy',
      this.config.slippageBps
    );

    const remainQty = round4(pos.qty - actualCloseQty);
    if (actualCloseQty >= pos.qty - 1e-8 || remainQty <= 0) {
      this.positions = this.positions.filter((p) => p.id !== id);
      const trade = this.recordClosedTrade(pos, execPrice, exitTime, 'Manual');
      this.emit();
      this.notifyExecution({
        kind: 'manual_close',
        symbol: pos.symbol,
        side: pos.side,
        qty: pos.qty,
        price: execPrice,
        netPnl: trade.netPnl,
        message: `${pos.symbol} 已全部平仓 (${trade.netPnl >= 0 ? '+' : '-'}$${Math.abs(trade.netPnl).toFixed(2)})`,
      });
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
      pos.side === 'long' ? execPrice - pos.entryPrice : pos.entryPrice - execPrice;
    const grossPnl = diff * actualCloseQty;
    const exitFee = execPrice * actualCloseQty * (this.config.feeRatePct / 100);
    const totalFee = closedEntryFee + exitFee;
    const netPnl = grossPnl - totalFee;

    this.balance += grossPnl - exitFee;

    const notional = pos.entryPrice * actualCloseQty;
    const returnPct = notional > 0 ? (netPnl / notional) * 100 : 0;
    const rMultiple =
      closedInitialRisk !== undefined && closedInitialRisk > 0
        ? netPnl / closedInitialRisk
        : null;

    const trade: PaperClosedTrade = {
      id: makeId('ptrd'),
      positionId: pos.id,
      symbol: pos.symbol,
      side: pos.side,
      qty: actualCloseQty,
      entryPrice: pos.entryPrice,
      exitPrice: execPrice,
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
      (pos.side === 'long' ? execPrice > pos.entryPrice : execPrice < pos.entryPrice);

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
    this.notifyExecution({
      kind: 'partial_close',
      symbol: pos.symbol,
      side: pos.side,
      qty: actualCloseQty,
      price: execPrice,
      netPnl: trade.netPnl,
      message: `${pos.symbol} 减仓 ${actualCloseQty}，剩余 ${remainQty} (${trade.netPnl >= 0 ? '+' : '-'}$${Math.abs(trade.netPnl).toFixed(2)})`,
    });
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
    exitTime = Date.now()
  ): number {
    this.syncLatestFromStorageBeforeMutate();
    const normFilter = symbol ? normalizePaperSymbol(symbol) : null;
    let count = 0;
    const remaining: PaperPosition[] = [];
    for (const pos of this.positions) {
      const posNorm = normalizePaperSymbol(pos.symbol);
      if (normFilter && posNorm !== normFilter) {
        remaining.push(pos);
        continue;
      }
      const rawPrice = getExitPrice(posNorm) ?? this.lastMarkPriceBySymbol[posNorm] ?? pos.entryPrice;
      const execPrice = applyPaperSlippage(
        rawPrice,
        pos.side === 'long' ? 'sell' : 'buy',
        this.config.slippageBps
      );
      this.recordClosedTrade(pos, execPrice, exitTime, 'CloseAll');
      count += 1;
    }
    if (count > 0) {
      this.positions = remaining;
      this.emit();
      this.notifyExecution({
        kind: 'close_all',
        symbol: normFilter || 'ALL',
        count,
        message: `已一键全平 ${count} 笔模拟持仓`,
      });
    }
    return count;
  }

  reversePosition(id: string, price: number, time = Date.now()): { ok: boolean; error?: string } {
    this.syncLatestFromStorageBeforeMutate();
    const pos = this.positions.find((p) => p.id === id);
    if (!pos) return { ok: false, error: '仓位不存在。' };
    if (!Number.isFinite(price) || price <= 0) return { ok: false, error: '价格无效。' };

    const closePrice = applyPaperSlippage(
      price,
      pos.side === 'long' ? 'sell' : 'buy',
      this.config.slippageBps
    );
    const nextSide: OrderSide = pos.side === 'long' ? 'short' : 'long';
    const openPrice = applyPaperSlippage(
      price,
      nextSide === 'long' ? 'buy' : 'sell',
      this.config.slippageBps
    );

    this.positions = this.positions.filter((p) => p.id !== id);
    this.recordClosedTrade(pos, closePrice, time, 'Reverse');

    this.openPositionInternal({
      symbol: pos.symbol,
      side: nextSide,
      qty: pos.qty,
      entryPrice: openPrice,
      entryTime: time,
      note: '反手开仓',
    });
    this.emit();
    this.notifyExecution({
      kind: 'reverse',
      symbol: pos.symbol,
      side: nextSide,
      qty: pos.qty,
      price: openPrice,
      message: `${pos.symbol} 已反手为${nextSide === 'long' ? '做多' : '做空'} ${pos.qty} @ ${openPrice}`,
    });
    return { ok: true };
  }

  cancelPendingOrder(id: string): void {
    this.syncLatestFromStorageBeforeMutate();
    const next = this.pendingOrders.filter((o) => o.id !== id);
    if (next.length !== this.pendingOrders.length) {
      this.pendingOrders = next;
      this.emit();
    }
  }

  updateConfig(patch: Partial<PaperAccountConfig>): void {
    this.syncLatestFromStorageBeforeMutate();
    const prevInitial = this.config.initialBalance;
    const next: PaperAccountConfig = {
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
      leverage:
        patch.leverage !== undefined && Number.isFinite(patch.leverage) && patch.leverage >= 1
          ? clamp(Math.round(patch.leverage), 1, 1000)
          : this.config.leverage,
      slippageBps:
        patch.slippageBps !== undefined && Number.isFinite(patch.slippageBps) && patch.slippageBps >= 0
          ? clamp(patch.slippageBps, 0, 500)
          : this.config.slippageBps,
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

  resetAccount(newInitialBalance?: number): void {
    this.syncLatestFromStorageBeforeMutate();
    const initial =
      newInitialBalance !== undefined && Number.isFinite(newInitialBalance) && newInitialBalance > 0
        ? newInitialBalance
        : this.config.initialBalance;
    this.config = { ...this.config, initialBalance: initial };
    this.balance = initial;
    this.positions = [];
    this.pendingOrders = [];
    this.closedTrades = [];
    this.lastBarTimeBySymbol = {};
    this.lastCatchupSummary = undefined;
    this.emit();
  }

  computeAnalytics(symbolFilter?: string | null): PaperAnalytics {
    const normFilter = symbolFilter ? normalizePaperSymbol(symbolFilter) : null;
    const trades = normFilter
      ? this.closedTrades.filter((t) => normalizePaperSymbol(t.symbol) === normFilter)
      : this.closedTrades;

    const initialBalance = this.config.initialBalance;
    const unrealizedPnl = this.getUnrealizedPnl(normFilter);
    const balance = normFilter
      ? initialBalance +
        trades.reduce((sum, t) => sum + t.netPnl, 0) -
        this.positions
          .filter((p) => normalizePaperSymbol(p.symbol) === normFilter)
          .reduce((sum, p) => sum + p.entryFee, 0)
      : this.balance;
    const equity = balance + unrealizedPnl;

    let totalFees = 0;
    let runningBalance = initialBalance;
    let peakEquity = initialBalance;
    let maxDrawdown = 0;
    let maxDrawdownPct = 0;

    const equityCurve: PaperEquityPoint[] = [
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

  exportTradesCsv(symbolFilter?: string | null): string {
    const normFilter = symbolFilter ? normalizePaperSymbol(symbolFilter) : null;
    const trades = normFilter
      ? this.closedTrades.filter((t) => normalizePaperSymbol(t.symbol) === normFilter)
      : this.closedTrades;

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
    const rows = trades.map((t) => [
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

export const paperBroker = new PaperBrokerStore(true);

if (typeof window !== 'undefined') {
  window.addEventListener('gz:cloud-sync-applied', () => {
    paperBroker.reloadFromStorage();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === PAPER_STORAGE_KEY) {
      paperBroker.reloadFromStorage();
    }
  });
}
