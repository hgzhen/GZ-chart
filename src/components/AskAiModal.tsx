import { useState } from 'react';
import { Send, Sparkles, X } from 'lucide-react';

interface AskAiModalProps {
  open: boolean;
  onClose: () => void;
  onCommand: (cmd: string) => string;
}

const SUGGESTIONS = [
  '切换到足迹图 (Footprint)',
  '切换到成交量分布 (Volume Profile)',
  '切换到 15m 周期',
  '切换到四宫格布局 (4)',
  '切换亮色/暗色主题',
  '打开自选列表 (Watchlist)',
];

export function AskAiModal({ open, onClose, onCommand }: AskAiModalProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([
    {
      role: 'ai',
      text: '你好！我是本地 GZchart 图表助手。你可以直接输入指令控制图表（例如：「足迹图」、「15m」、「ETHUSDT.P」、「四宫格」、「亮色主题」）。',
    },
  ]);

  if (!open) return null;

  const submit = (text: string) => {
    const q = text.trim();
    if (!q) return;
    const reply = onCommand(q);
    setMessages((m) => [...m, { role: 'user', text: q }, { role: 'ai', text: reply }]);
    setInput('');
  };

  return (
    <div className="of-modal-backdrop" onClick={onClose}>
      <div className="of-modal of-ask-panel" onClick={(e) => e.stopPropagation()}>
        <div className="of-dock-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={15} color="#38bdf8" />
            <span>提问图表助手 (Ask Chart AI)</span>
          </span>
          <button className="of-ws-icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.map((m, i) => (
            <div
              key={i}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                padding: '8px 11px',
                borderRadius: 8,
                fontSize: 12,
                lineHeight: 1.5,
                background: m.role === 'user' ? 'var(--of-accent)' : 'var(--of-surface)',
                color: m.role === 'user' ? '#ffffff' : 'var(--of-text)',
              }}
            >
              {m.text}
            </div>
          ))}
        </div>

        <div style={{ padding: '6px 12px', display: 'flex', flexWrap: 'wrap', gap: 6, borderTop: '1px solid var(--of-border)' }}>
          {SUGGESTIONS.map((s) => (
            <button key={s} className="of-chip" onClick={() => submit(s)}>
              {s}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
          style={{ padding: 10, display: 'flex', gap: 6, borderTop: '1px solid var(--of-border)' }}
        >
          <input
            className="of-input"
            autoFocus
            placeholder="输入指令，例如：切换足迹图、打开 15m..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="of-btn of-btn-primary">
            <Send size={13} />
          </button>
        </form>
      </div>
    </div>
  );
}
