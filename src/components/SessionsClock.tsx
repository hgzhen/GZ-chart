import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock } from 'lucide-react';
import { useLocale } from '../i18n';

interface SessionDef {
  name: string;
  zh: string;
  en: string;
  startHour: number;
  endHour: number;
  color: string;
  flag: string;
}

const SESSIONS: SessionDef[] = [
  { name: 'Asia', zh: '亚洲盘 (东京)', en: 'Asia (Tokyo)', startHour: 0, endHour: 9, color: 'var(--of-asia)', flag: '🇯🇵' },
  { name: 'London', zh: '伦敦盘', en: 'London', startHour: 8, endHour: 17, color: 'var(--of-london)', flag: '🇬🇧' },
  { name: 'New York', zh: '纽约盘', en: 'New York', startHour: 13, endHour: 22, color: 'var(--of-ny)', flag: '🇺🇸' },
];

export function SessionsClock() {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const chartCol = document.querySelector('.of-chart-column');
    const observeRoot = chartCol ?? document.body;
    let activeSlot: HTMLElement | null = null;

    const ensureSlot = () => {
      const bottombar = (chartCol ?? document).querySelector('.vela-widget-bottombar');
      const tzBtn = bottombar?.querySelector('.vela-bb-tz');
      if (!bottombar || !tzBtn) {
        if (activeSlot && !activeSlot.isConnected) {
          activeSlot = null;
          setSlotEl(null);
        }
        return;
      }

      let slot = bottombar.querySelector<HTMLElement>('[data-of-sessions-slot="1"]');
      if (!slot) {
        slot = document.createElement('span');
        slot.className = 'of-sessions-slot';
        slot.setAttribute('data-of-sessions-slot', '1');
        bottombar.insertBefore(slot, tzBtn);
      } else if (slot.nextElementSibling !== tzBtn) {
        bottombar.insertBefore(slot, tzBtn);
      }

      if (activeSlot !== slot) {
        activeSlot = slot;
        setSlotEl(slot);
      }
    };

    ensureSlot();
    const observer = new MutationObserver(() => ensureSlot());
    observer.observe(observeRoot, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (activeSlot?.isConnected) {
        activeSlot.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Node && anchorRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown, true);
    return () => window.removeEventListener('mousedown', onPointerDown, true);
  }, [open]);

  if (!slotEl) return null;

  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  const active =
    SESSIONS.find((s) => utcHour >= s.startHour && utcHour < s.endHour) ?? SESSIONS[0];
  const remainingHrs = Math.max(0, active.endHour - utcHour);
  const remH = Math.floor(remainingHrs);
  const remM = Math.floor((remainingHrs - remH) * 60);

  return createPortal(
    <div ref={anchorRef} className="of-sessions-anchor">
      <button
        type="button"
        className="of-sessions-pill"
        onClick={() => setOpen((o) => !o)}
        title={t('全球交易时段 (UTC)', 'Market Sessions (UTC)')}
      >
        <span className="of-conn-dot" title={t('实时行情连接正常', 'Live feed connected')} />
        <span>{active.flag}</span>
        <span>{active.name}</span>
        <span className="of-mono" style={{ color: 'var(--of-text-muted)' }}>
          {remH}h {String(remM).padStart(2, '0')}m
        </span>
      </button>

      {open && (
        <div className="of-sessions-popover">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Clock size={13} /> {t('交易时段', 'Sessions')} (UTC {now.toISOString().slice(11, 19)})
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {SESSIONS.map((s) => {
              const isOpen = utcHour >= s.startHour && utcHour < s.endHour;
              const pct = isOpen
                ? Math.min(100, Math.max(0, ((utcHour - s.startHour) / (s.endHour - s.startHour)) * 100))
                : 0;
              return (
                <div key={s.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
                    <span>
                      {s.flag} {t(s.zh, s.en)}
                    </span>
                    <span className="of-mono" style={{ color: isOpen ? s.color : 'var(--of-text-muted)' }}>
                      {String(s.startHour).padStart(2, '0')}:00–{String(s.endHour).padStart(2, '0')}:00{' '}
                      {isOpen ? t('● 进行中', '● Open') : ''}
                    </span>
                  </div>
                  <div style={{ height: 4, borderRadius: 2, background: 'var(--of-surface)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: s.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>,
    slotEl
  );
}
