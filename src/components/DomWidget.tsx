import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toFullTvSymbol } from '../chart/tradingViewProvider';

interface DomWidgetProps {
  open: boolean;
  symbol: string;
  lastPrice?: number;
  onClose: () => void;
}

interface TvQuote {
  lp?: number | null;
  bid?: number | null;
  ask?: number | null;
  bid_size?: number | null;
  ask_size?: number | null;
  bids?: [number, number][];
  asks?: [number, number][];
  high_price?: number | null;
  low_price?: number | null;
  volume?: number | null;
  ch?: number | null;
  chp?: number | null;
}

interface TapeItem {
  id: string;
  time: string;
  price: number;
  delta: number;
  side: 'buy' | 'sell';
}

export function DomWidget({ open, symbol, lastPrice, onClose }: DomWidgetProps) {
  const [tab, setTab] = useState<'dom' | 'tape'>('dom');
  const [quote, setQuote] = useState<TvQuote | null>(null);
  const [tape, setTape] = useState<TapeItem[]>([]);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'live' | 'error'>('connecting');

  useEffect(() => {
    if (!open) return;
    let closed = false;
    const tvSymbol = toFullTvSymbol(symbol);
    const isCtrader = tvSymbol.startsWith('ICMARKETS:') || tvSymbol.startsWith('CTRADER:');
    let prevPrice = lastPrice ?? 0;

    setQuote(null);
    setTape([]);
    setWsStatus('connecting');

    const pushTapeIfMoved = (nextQuote: TvQuote) => {
      const price = nextQuote.lp;
      if (typeof price !== 'number' || !Number.isFinite(price)) return;
      if (price === prevPrice && prevPrice !== 0) return;
      const diff = prevPrice > 0 ? price - prevPrice : 0;
      const side: 'buy' | 'sell' = diff >= 0 ? 'buy' : 'sell';
      prevPrice = price;
      const entry: TapeItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time: new Date().toISOString().slice(11, 19),
        price,
        delta: diff,
        side,
      };
      setTape((prev) => [entry, ...prev].slice(0, 35));
    };

    const loadInitial = async () => {
      try {
        const [qRes, dRes] = await Promise.all([
          fetch(`/api/market/quotes?symbols=${encodeURIComponent(tvSymbol)}`),
          isCtrader
            ? Promise.resolve(null)
            : fetch(`/api/market/depth?symbol=${encodeURIComponent(tvSymbol)}&limit=10`),
        ]);
        if (closed) return;
        const next: TvQuote = {};
        if (qRes.ok) {
          const json = (await qRes.json()) as { quotes?: Record<string, TvQuote> };
          const q = json.quotes?.[tvSymbol];
          if (q) Object.assign(next, q);
        }
        if (dRes && dRes.ok) {
          const dJson = (await dRes.json()) as { bids?: [number, number][]; asks?: [number, number][] };
          if (Array.isArray(dJson.bids) && dJson.bids.length > 0) next.bids = dJson.bids;
          if (Array.isArray(dJson.asks) && dJson.asks.length > 0) next.asks = dJson.asks;
        }
        if (!closed && Object.keys(next).length > 0) {
          setQuote((prev) => ({ ...(prev ?? {}), ...next }));
          pushTapeIfMoved(next);
        }
      } catch {
        // WS stream will populate or flag error
      }
    };

    void loadInitial();

    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const connectWs = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/market`);

      ws.onopen = () => {
        if (closed || !ws) return;
        setWsStatus('live');
        ws.send(JSON.stringify({ type: 'sub_quote', symbols: [tvSymbol] }));
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            symbol?: string;
            quote?: TvQuote;
          };
          if (msg.type === 'quote' && msg.quote) {
            setQuote((prev) => {
              const merged = { ...(prev ?? {}), ...msg.quote };
              pushTapeIfMoved(merged);
              return merged;
            });
          } else if (msg.type === 'error') {
            setWsStatus('error');
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (pingTimer != null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closed) {
          setWsStatus('connecting');
          reconnectTimer = window.setTimeout(connectWs, 2000);
        }
      };

      ws.onerror = () => {
        if (!closed) setWsStatus('error');
        try {
          ws?.close();
        } catch {
          // ignore
        }
      };
    };

    connectWs();

    return () => {
      closed = true;
      if (pingTimer != null) window.clearInterval(pingTimer);
      if (reconnectTimer != null) window.clearTimeout(reconnectTimer);
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'unsub_quote' }));
        }
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [open, symbol]);

  if (!open) return null;

  const tvSymUpper = toFullTvSymbol(symbol);
  const isCtraderSymbol = tvSymUpper.startsWith('ICMARKETS:') || tvSymUpper.startsWith('CTRADER:');
  const displayLast = quote?.lp ?? lastPrice;
  const bid = quote?.bid ?? quote?.bids?.[0]?.[0];
  const ask = quote?.ask ?? quote?.asks?.[0]?.[0];
  const spread =
    typeof ask === 'number' && typeof bid === 'number' ? Math.max(0, ask - bid) : undefined;
  const spreadDigits = displayLast != null && displayLast < 10 ? 5 : 2;

  return (
    <div className="of-floating-widget">
      <div className="of-dock-header" style={{ height: 34, minHeight: 34 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            className={`of-chip ${tab === 'dom' ? 'active' : ''}`}
            onClick={() => setTab('dom')}
          >
            实时盘口
          </button>
          <button
            className={`of-chip ${tab === 'tape' ? 'active' : ''}`}
            onClick={() => setTab('tape')}
          >
            逐笔跳动
          </button>
        </div>
        <button className="of-ws-icon-btn" onClick={onClose} title="关闭">
          <X size={14} />
        </button>
      </div>

      <div
        style={{
          padding: '4px 10px',
          fontSize: 11,
          color: 'var(--of-text-muted)',
          borderBottom: '1px solid var(--of-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span>{tvSymUpper}</span>
        <span style={{ color: wsStatus === 'live' ? 'var(--of-up)' : 'var(--of-text-muted)' }}>
          {wsStatus === 'live'
            ? isCtraderSymbol
              ? '● cTrader 实时'
              : '● Binance 实时'
            : wsStatus === 'error'
              ? '● 异常'
              : '● 连接中'}
        </span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
        {tab === 'dom' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <table className="of-table" style={{ fontSize: 11 }}>
              <thead>
                <tr>
                  <th>档位</th>
                  <th style={{ textAlign: 'right' }}>价格</th>
                  <th style={{ textAlign: 'right' }}>挂单量</th>
                </tr>
              </thead>
              <tbody>
                {(quote?.asks?.length ? [...quote.asks].slice(0, 5).reverse() : ask != null ? [[ask, quote?.ask_size ?? 0] as [number, number]] : [[Number.NaN, 0] as [number, number]]).map(([p, qty], idx, arr) => {
                  const level = arr.length - idx;
                  return (
                    <tr key={`ask-${level}`}>
                      <td className="of-down" style={{ fontWeight: 600 }}>卖{level}</td>
                      <td className="of-mono of-down" style={{ textAlign: 'right' }}>
                        {Number.isFinite(p) ? p.toLocaleString('en-US', { maximumFractionDigits: 5 }) : '--'}
                      </td>
                      <td className="of-mono" style={{ textAlign: 'right', color: 'var(--of-text-muted)' }}>
                        {Number.isFinite(p) ? qty.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '--'}
                      </td>
                    </tr>
                  );
                })}

                <tr style={{ background: 'var(--of-accent-soft)' }}>
                  <td style={{ fontWeight: 700, color: 'var(--of-text-strong)' }}>最新 / 点差</td>
                  <td className="of-mono" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--of-text-strong)' }}>
                    {displayLast != null ? displayLast.toLocaleString('en-US', { maximumFractionDigits: 5 }) : '--'}
                  </td>
                  <td className="of-mono" style={{ textAlign: 'right', color: 'var(--of-text-muted)' }}>
                    {spread != null ? spread.toFixed(spreadDigits) : '--'}
                  </td>
                </tr>

                {(quote?.bids?.length ? quote.bids.slice(0, 5) : bid != null ? [[bid, quote?.bid_size ?? 0] as [number, number]] : [[Number.NaN, 0] as [number, number]]).map(([p, qty], idx) => (
                  <tr key={`bid-${idx + 1}`}>
                    <td className="of-up" style={{ fontWeight: 600 }}>买{idx + 1}</td>
                    <td className="of-mono of-up" style={{ textAlign: 'right' }}>
                      {Number.isFinite(p) ? p.toLocaleString('en-US', { maximumFractionDigits: 5 }) : '--'}
                    </td>
                    <td className="of-mono" style={{ textAlign: 'right', color: 'var(--of-text-muted)' }}>
                      {Number.isFinite(p) ? qty.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '--'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table className="of-table" style={{ fontSize: 11 }}>
              <tbody>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>今日涨跌</td>
                  <td
                    className={`of-mono ${
                      quote?.chp == null ? '' : quote.chp >= 0 ? 'of-up' : 'of-down'
                    }`}
                    style={{ textAlign: 'right' }}
                  >
                    {quote?.ch != null && quote?.chp != null
                      ? `${quote.ch >= 0 ? '+' : ''}${quote.ch.toFixed(2)} (${quote.chp >= 0 ? '+' : ''}${quote.chp.toFixed(2)}%)`
                      : '--'}
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>日内最高</td>
                  <td className="of-mono" style={{ textAlign: 'right' }}>
                    {quote?.high_price != null
                      ? quote.high_price.toLocaleString('en-US', { maximumFractionDigits: 5 })
                      : '--'}
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>日内最低</td>
                  <td className="of-mono" style={{ textAlign: 'right' }}>
                    {quote?.low_price != null
                      ? quote.low_price.toLocaleString('en-US', { maximumFractionDigits: 5 })
                      : '--'}
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>当日成交量</td>
                  <td className="of-mono" style={{ textAlign: 'right' }}>
                    {quote?.volume != null ? quote.volume.toLocaleString('en-US') : '--'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <table className="of-table" style={{ fontSize: 11 }}>
            <thead>
              <tr>
                <th>时间 (UTC)</th>
                <th style={{ textAlign: 'right' }}>最新价</th>
                <th style={{ textAlign: 'right' }}>变动</th>
              </tr>
            </thead>
            <tbody>
              {tape.map((t) => (
                <tr key={t.id}>
                  <td className="of-mono" style={{ color: 'var(--of-text-muted)' }}>{t.time}</td>
                  <td className={`of-mono ${t.side === 'buy' ? 'of-up' : 'of-down'}`} style={{ textAlign: 'right' }}>
                    {t.price.toLocaleString('en-US', { maximumFractionDigits: 5 })}
                  </td>
                  <td className={`of-mono ${t.side === 'buy' ? 'of-up' : 'of-down'}`} style={{ textAlign: 'right' }}>
                    {t.delta === 0 ? '-' : `${t.delta > 0 ? '+' : ''}${t.delta.toFixed(spreadDigits)}`}
                  </td>
                </tr>
              ))}
              {tape.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: 'center', color: 'var(--of-text-muted)', padding: 16 }}>
                    {isCtraderSymbol ? '正在等待 cTrader 实时报价跳动...' : '正在等待 Binance 实时成交跳动...'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
