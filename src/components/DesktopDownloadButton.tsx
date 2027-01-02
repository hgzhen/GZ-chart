import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, ExternalLink } from 'lucide-react';
import { useLocale } from '../i18n';

interface DesktopDownloadInfo {
  enabled: boolean;
  version?: string;
  platform?: string;
  fileName?: string;
  fileSizeBytes?: number | null;
  downloadUrl?: string;
  source?: 'self-hosted' | 'github' | 'custom';
  githubUrl?: string;
}

const FALLBACK_INFO: DesktopDownloadInfo = {
  enabled: true,
  version: 'V1.04',
  platform: 'Windows 10/11 (x64)',
  fileName: 'GZchart_1.0.4_x64-setup.exe',
  fileSizeBytes: null,
  downloadUrl:
    'https://github.com/hgzhen/GZ-chart/raw/main/desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe',
  source: 'github',
  githubUrl: 'https://github.com/hgzhen/GZ-chart/tree/main/desktop-client/releases',
};

function isRunningInDesktopClient(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    __gzchartDesktop?: { isDesktop?: boolean };
    __TAURI_INTERNALS__?: unknown;
  };
  return Boolean(win.__gzchartDesktop?.isDesktop || win.__TAURI_INTERNALS__);
}

function formatFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function DesktopDownloadButton() {
  const { t, tf } = useLocale();
  const [inDesktop] = useState<boolean>(() => isRunningInDesktopClient());
  const [info, setInfo] = useState<DesktopDownloadInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 42, right: 8 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (inDesktop) return;
    let cancelled = false;
    fetch('/api/app/download-info')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: DesktopDownloadInfo) => {
        if (cancelled) return;
        if (!data || data.enabled === false) {
          setInfo({ enabled: false });
          return;
        }
        setInfo({
          ...FALLBACK_INFO,
          ...data,
          enabled: true,
        });
      })
      .catch(() => {
        if (!cancelled) setInfo(FALLBACK_INFO);
      });
    return () => {
      cancelled = true;
    };
  }, [inDesktop]);

  useEffect(() => {
    if (!open) return;

    const updatePos = () => {
      const rect = btnRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({
        top: Math.round(rect.bottom + 6),
        right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      });
    };
    updatePos();

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (btnRef.current?.contains(target) || cardRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onResize = () => setOpen(false);

    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  if (inDesktop || !info || !info.enabled || !info.downloadUrl) {
    return null;
  }

  const version = info.version || 'V1.04';
  const sizeText = formatFileSize(info.fileSizeBytes);
  const isSelfHosted = info.source === 'self-hosted';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`of-dl-app-btn${open ? ' open' : ''}`}
        data-testid="desktop-download-btn"
        data-gz-no-drag="1"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('下载桌面端', 'Desktop App')}
        onClick={() => setOpen((v) => !v)}
      >
        <Download size={13} strokeWidth={2} />
        <span>{t('下载桌面端', 'Desktop App')}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={cardRef}
            className="of-dl-app-card"
            data-testid="desktop-download-card"
            data-gz-no-drag="1"
            role="dialog"
            aria-label={t('下载桌面端', 'Desktop App')}
            style={{ top: pos.top, right: pos.right }}
          >
            <div className="of-dl-app-header">
              <img className="of-dl-app-logo" src="/gz-favicon.png" alt="GZchart" />
              <div className="of-dl-app-meta">
                <div className="of-dl-app-title-row">
                  <span className="of-dl-app-title">GZchart Windows</span>
                  <span className="of-dl-app-badge">{version}</span>
                </div>
                <div className="of-dl-app-sub">
                  <span>{info.platform || 'Windows 10/11 (x64)'}</span>
                  {sizeText && <span> · {sizeText}</span>}
                </div>
              </div>
            </div>

            <ul className="of-dl-app-features">
              <li>
                <Check size={13} strokeWidth={2.4} />
                <span>{t('原生多窗口与 <1ms 多屏联动', 'Native multi-window & <1ms sync')}</span>
              </li>
              <li>
                <Check size={13} strokeWidth={2.4} />
                <span>{t('最小化按窗口 GPU 休眠，省电不掉线', 'Per-window GPU sleep when minimized')}</span>
              </li>
              <li>
                <Check size={13} strokeWidth={2.4} />
                <span>{t('快捷键 Alt+Q 全局呼出 / 隐藏', 'Global Alt+Q show / hide shortcut')}</span>
              </li>
            </ul>

            <a
              className="of-dl-app-primary"
              data-testid="desktop-download-cta"
              href={info.downloadUrl}
              download={isSelfHosted ? info.fileName : undefined}
              target={isSelfHosted ? undefined : '_blank'}
              rel={isSelfHosted ? undefined : 'noopener noreferrer'}
              onClick={() => setOpen(false)}
            >
              <Download size={14} strokeWidth={2.1} />
              <span>{tf('立即下载 ({version})', 'Download ({version})', { version })}</span>
            </a>

            <div className="of-dl-app-footer">
              <span className="of-dl-app-source">
                {isSelfHosted
                  ? t('本站高速直链', 'Direct download')
                  : t('GitHub 官方源', 'GitHub source')}
              </span>
              {info.githubUrl && (
                <a
                  className="of-dl-app-gh-link"
                  data-testid="desktop-download-github"
                  href={info.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{t('GitHub 历史版本', 'GitHub Releases')}</span>
                  <ExternalLink size={12} strokeWidth={1.9} />
                </a>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
