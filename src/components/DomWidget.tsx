import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  getProviderMetaForSymbol,
  supportsDepthForSymbol,
  toFullSymbol,
} from '../chart/marketProvider';
import { useLocale } from '../i18n';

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
  const { t } = useLocale();
  const [tab, setTab] = useState<'dom' | 'tape'>('dom');
  const [quote, setQuote] = useState<TvQuote | null>(null);
  const [tape, setTape] = useState<TapeItem[]>([]);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'live' | 'error'>('connecting');

  useEffect(() => {
    if (!open) return;
    let closed = false;
    const tvSymbol = toFullSymbol(symbol);
    const hasDepth = supportsDepthForSymbol(tvSymbol);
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
          hasDepth
            ? fetch(`/api/market/depth?symbol=${encodeURIComponent(tvSymbol)}&limit=10`)
            : Promise.resolve(null),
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

  const tvSymUpper = toFullSymbol(symbol);
  const providerName = getProviderMetaForSymbol(tvSymUpper)?.name;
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
            {t('实时盘口', 'Order Book')}
          </button>
          <button
            className={`of-chip ${tab === 'tape' ? 'active' : ''}`}
            onClick={() => setTab('tape')}
          >
            {t('逐笔跳动', 'Tape')}
          </button>
        </div>
        <button className="of-ws-icon-btn" onClick={onClose} title={t('关闭', 'Close')}>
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
            ? providerName
              ? `● ${providerName} ${t('实时', 'Live')}`
              : t('● 实时行情', '● Live')
            : wsStatus === 'error'
              ? t('● 异常', '● Error')
              : t('● 连接中', '● Connecting')}
        </span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
        {tab === 'dom' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <table className="of-table" style={{ fontSize: 11 }}>
              <thead>
                <tr>
                  <th>{t('档位', 'Level')}</th>
                  <th style={{ textAlign: 'right' }}>{t('价格', 'Price')}</th>
                  <th style={{ textAlign: 'right' }}>{t('挂单量', 'Size')}</th>
                </tr>
              </thead>
              <tbody>
                {(quote?.asks?.length ? [...quote.asks].slice(0, 5).reverse() : ask != null ? [[ask, quote?.ask_size ?? 0] as [number, number]] : [[Number.NaN, 0] as [number, number]]).map(([p, qty], idx, arr) => {
                  const level = arr.length - idx;
                  return (
                    <tr key={`ask-${level}`}>
                      <td className="of-down" style={{ fontWeight: 600 }}>{t('卖', 'A')}{level}</td>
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
                  <td style={{ fontWeight: 700, color: 'var(--of-text-strong)' }}>{t('最新 / 点差', 'Last / Spread')}</td>
                  <td className="of-mono" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--of-text-strong)' }}>
                    {displayLast != null ? displayLast.toLocaleString('en-US', { maximumFractionDigits: 5 }) : '--'}
                  </td>
                  <td className="of-mono" style={{ textAlign: 'right', color: 'var(--of-text-muted)' }}>
                    {spread != null ? spread.toFixed(spreadDigits) : '--'}
                  </td>
                </tr>

                {(quote?.bids?.length ? quote.bids.slice(0, 5) : bid != null ? [[bid, quote?.bid_size ?? 0] as [number, number]] : [[Number.NaN, 0] as [number, number]]).map(([p, qty], idx) => (
                  <tr key={`bid-${idx + 1}`}>
                    <td className="of-up" style={{ fontWeight: 600 }}>{t('买', 'B')}{idx + 1}</td>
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
                  <td style={{ color: 'var(--of-text-muted)' }}>{t('今日涨跌', 'Daily Change')}</td>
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
                  <td style={{ color: 'var(--of-text-muted)' }}>{t('日内最高', 'Day High')}</td>
                  <td className="of-mono" style={{ textAlign: 'right' }}>
                    {quote?.high_price != null
                      ? quote.high_price.toLocaleString('en-US', { maximumFractionDigits: 5 })
                      : '--'}
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>{t('日内最低', 'Day Low')}</td>
                  <td className="of-mono" style={{ textAlign: 'right' }}>
                    {quote?.low_price != null
                      ? quote.low_price.toLocaleString('en-US', { maximumFractionDigits: 5 })
                      : '--'}
                  </td>
                </tr>
                <tr>
                  <td style={{ color: 'var(--of-text-muted)' }}>{t('当日成交量', 'Day Volume')}</td>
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
                <th>{t('时间 (UTC)', 'Time (UTC)')}</th>
                <th style={{ textAlign: 'right' }}>{t('最新价', 'Price')}</th>
                <th style={{ textAlign: 'right' }}>{t('变动', 'Delta')}</th>
              </tr>
            </thead>
            <tbody>
              {tape.map((item) => (
                <tr key={item.id}>
                  <td className="of-mono" style={{ color: 'var(--of-text-muted)' }}>{item.time}</td>
                  <td className={`of-mono ${item.side === 'buy' ? 'of-up' : 'of-down'}`} style={{ textAlign: 'right' }}>
                    {item.price.toLocaleString('en-US', { maximumFractionDigits: 5 })}
                  </td>
                  <td className={`of-mono ${item.side === 'buy' ? 'of-up' : 'of-down'}`} style={{ textAlign: 'right' }}>
                    {item.delta === 0 ? '-' : `${item.delta > 0 ? '+' : ''}${item.delta.toFixed(spreadDigits)}`}
                  </td>
                </tr>
              ))}
              {tape.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: 'center', color: 'var(--of-text-muted)', padding: 16 }}>
                    {providerName
                      ? t(`正在等待 ${providerName} 实时跳动...`, `Waiting for ${providerName} live ticks...`)
                      : t('正在等待实时报价跳动...', 'Waiting for live ticks...')}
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
