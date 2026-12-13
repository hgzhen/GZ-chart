import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';

interface AgentTokenModalProps {
  open: boolean;
  onClose: () => void;
}

interface TokenStatusState {
  loading: boolean;
  configured: boolean;
  prefix: string | null;
  createdAt: number | null;
  plaintextToken: string | null;
  busy: boolean;
  error: string | null;
}

export function AgentTokenModal({ open, onClose }: AgentTokenModalProps) {
  const [state, setState] = useState<TokenStatusState>({
    loading: false,
    configured: false,
    prefix: null,
    createdAt: null,
    plaintextToken: null,
    busy: false,
    error: null,
  });
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCopiedToken(false);
    setCopiedConfig(false);
    setState((s) => ({ ...s, loading: true, error: null, plaintextToken: null }));

    void fetch('/api/auth/api-token', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          configured?: boolean;
          prefix?: string | null;
          createdAt?: number | null;
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setState((s) => ({
            ...s,
            loading: false,
            error: data.error || `获取 Token 状态失败 (${res.status})`,
          }));
          return;
        }
        setState((s) => ({
          ...s,
          loading: false,
          configured: Boolean(data.configured),
          prefix: data.prefix ?? null,
          createdAt: data.createdAt ?? null,
        }));
      })
      .catch(() => {
        if (active) {
          setState((s) => ({ ...s, loading: false, error: '无法连接服务端' }));
        }
      });

    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://chart.154034.xyz';
  const tokenForSnippet =
    state.plaintextToken || '<请粘贴刚才生成的 gzpat_... Token>';

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        gzchart: {
          command: 'node',
          args: ['e:/Work/agy/mcp-server/index.mjs'],
          env: {
            GZCHART_URL: origin,
            GZCHART_TOKEN: tokenForSnippet,
          },
        },
      },
    },
    null,
    2
  );

  const handleGenerate = async () => {
    setState((s) => ({ ...s, busy: true, error: null }));
    try {
      const res = await fetch('/api/auth/api-token', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-GZ-Requested-With': '1' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        prefix?: string;
        createdAt?: number;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setState((s) => ({
          ...s,
          busy: false,
          error: data.error || '生成 Token 失败',
        }));
        return;
      }
      setState((s) => ({
        ...s,
        busy: false,
        configured: true,
        prefix: data.prefix ?? null,
        createdAt: data.createdAt ?? Date.now(),
        plaintextToken: data.token ?? null,
      }));
    } catch {
      setState((s) => ({ ...s, busy: false, error: '生成请求失败' }));
    }
  };

  const handleRevoke = async () => {
    setState((s) => ({ ...s, busy: true, error: null }));
    try {
      const res = await fetch('/api/auth/api-token', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-GZ-Requested-With': '1' },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setState((s) => ({
          ...s,
          busy: false,
          error: data.error || '吊销 Token 失败',
        }));
        return;
      }
      setState((s) => ({
        ...s,
        busy: false,
        configured: false,
        prefix: null,
        createdAt: null,
        plaintextToken: null,
      }));
    } catch {
      setState((s) => ({ ...s, busy: false, error: '吊销请求失败' }));
    }
  };

  const copyText = async (text: string, which: 'token' | 'config') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'token') {
        setCopiedToken(true);
        window.setTimeout(() => setCopiedToken(false), 1800);
      } else {
        setCopiedConfig(true);
        window.setTimeout(() => setCopiedConfig(false), 1800);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="of-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !state.busy) onClose();
      }}
    >
      <div
        className="of-modal of-token-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Agent API Token 管理"
        data-testid="agent-token-modal"
      >
        <div className="of-modal-header">
          <div className="of-modal-title-wrap">
            <KeyRound size={16} className="of-modal-icon" />
            <h3 className="of-modal-title">Agent API Token (MCP)</h3>
          </div>
          <button
            type="button"
            className="of-modal-close"
            data-testid="agent-token-close-btn"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="of-token-body">
          <p className="of-auth-desc">
            用于本机 Antigravity 的 <strong>gzchart-mcp</strong> 免密码直连当前账号，自动读取 K 线、绘制技术图形、管理价格警报与虚拟模拟盘，并实时推屏刷新。
          </p>

          <div className="of-token-status-card" data-testid="agent-token-status">
            {state.loading ? (
              <span>正在检查 Token 状态...</span>
            ) : state.configured ? (
              <>
                <span className="of-token-badge is-active">已启用</span>
                <code className="of-mono">{state.prefix}</code>
                {state.createdAt && (
                  <small>
                    创建于 {new Date(state.createdAt).toLocaleString('zh-CN', { hour12: false })}
                  </small>
                )}
              </>
            ) : (
              <>
                <span className="of-token-badge">未配置</span>
                <span>尚未生成 API Token</span>
              </>
            )}
          </div>

          {state.plaintextToken && (
            <div className="of-token-secret-box" data-testid="agent-token-plaintext-box">
              <div className="of-token-secret-warn">
                <ShieldAlert size={13} />
                <span>明文 Token 仅展示这一次，请立即复制并填入本机 mcp_config.json：</span>
              </div>
              <div className="of-token-secret-row">
                <code className="of-mono" data-testid="agent-token-value">
                  {state.plaintextToken}
                </code>
                <button
                  type="button"
                  className="of-btn"
                  data-testid="agent-token-copy-btn"
                  onClick={() => void copyText(state.plaintextToken!, 'token')}
                >
                  {copiedToken ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedToken ? '已复制' : '复制'}</span>
                </button>
              </div>
            </div>
          )}

          {state.error && <div className="of-auth-error">{state.error}</div>}

          <div className="of-token-actions">
            <button
              type="button"
              className="of-btn of-btn-primary"
              data-testid="agent-token-generate-btn"
              disabled={state.busy || state.loading}
              onClick={() => void handleGenerate()}
            >
              <RefreshCw size={13} className={state.busy ? 'of-spin' : ''} />
              <span>{state.configured ? '重置并生成新 Token' : '生成 API Token'}</span>
            </button>

            {state.configured && (
              <button
                type="button"
                className="of-btn"
                style={{ color: 'var(--of-down)' }}
                data-testid="agent-token-revoke-btn"
                disabled={state.busy || state.loading}
                onClick={() => void handleRevoke()}
              >
                <Trash2 size={13} />
                <span>吊销 Token</span>
              </button>
            )}
          </div>

          <div className="of-token-snippet-wrap">
            <div className="of-token-snippet-head">
              <span>Antigravity mcp_config.json 配置片段</span>
              <button
                type="button"
                className="of-rp-link"
                onClick={() => void copyText(mcpSnippet, 'config')}
              >
                {copiedConfig ? '✓ 已复制配置' : '复制 JSON'}
              </button>
            </div>
            <pre className="of-token-pre of-mono">{mcpSnippet}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
