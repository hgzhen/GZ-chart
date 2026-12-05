import { useEffect, useState } from 'react';

export type NotificationPermissionStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export interface NotificationEnvStatus {
  supported: boolean;
  secureContext: boolean;
  permission: NotificationPermissionStatus;
  origin: string;
}

export interface SendNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  sound?: boolean;
  onShow?: () => void;
  onClick?: () => void;
  onError?: (reason: string) => void;
}

export interface SendNotificationResult {
  ok: boolean;
  permission: NotificationPermissionStatus;
  reason?: string;
}

export interface AlertToastItem {
  id: string;
  title: string;
  body: string;
  tone: 'ok' | 'warn' | 'err';
  createdAt: number;
}

let sharedAudioCtx: AudioContext | null = null;
let memoryToasts: AlertToastItem[] = [];
const toastListeners = new Set<() => void>();

export function getNotificationEnvStatus(): NotificationEnvStatus {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      secureContext: false,
      permission: 'unsupported',
      origin: '',
    };
  }
  const supported = typeof Notification !== 'undefined';
  const secureContext = Boolean(window.isSecureContext);
  const permission: NotificationPermissionStatus = supported
    ? (Notification.permission as NotificationPermissionStatus)
    : 'unsupported';
  return {
    supported,
    secureContext,
    permission,
    origin: window.location.origin,
  };
}

export async function requestBrowserNotificationPermission(): Promise<{
  permission: NotificationPermissionStatus;
  error?: string;
}> {
  const env = getNotificationEnvStatus();
  if (!env.supported) {
    return {
      permission: 'unsupported',
      error: '当前浏览器环境不支持桌面通知 (Notification API)',
    };
  }
  if (!env.secureContext) {
    return {
      permission: env.permission,
      error: `当前源 (${env.origin}) 不是 HTTPS 或 localhost 安全上下文，浏览器会禁止通知授权`,
    };
  }
  try {
    const res = await Notification.requestPermission();
    return { permission: res as NotificationPermissionStatus };
  } catch (err) {
    return {
      permission: getNotificationEnvStatus().permission,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function playAlertChime(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext || win.webkitAudioContext;
  if (!AudioCtx) return false;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      await sharedAudioCtx.resume();
    }

    const now = sharedAudioCtx.currentTime;
    const tones = [
      { freq: 880, start: now, dur: 0.14 },
      { freq: 1318.5, start: now + 0.11, dur: 0.24 },
    ];

    for (const tone of tones) {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, tone.start);

      gain.gain.setValueAtTime(0.0001, tone.start);
      gain.gain.linearRampToValueAtTime(0.14, tone.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, tone.start + tone.dur);

      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(tone.start);
      osc.stop(tone.start + tone.dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export async function sendBrowserNotification(
  opts: SendNotificationOptions
): Promise<SendNotificationResult> {
  if (opts.sound !== false) {
    await playAlertChime();
  }

  const env = getNotificationEnvStatus();
  if (!env.supported) {
    return {
      ok: false,
      permission: 'unsupported',
      reason: '当前浏览器不支持 Notification API，仅展示页面内提示',
    };
  }
  if (!env.secureContext) {
    return {
      ok: false,
      permission: env.permission,
      reason: '当前非安全上下文 (需 localhost 或 HTTPS)，无法弹出系统级通知',
    };
  }
  if (env.permission !== 'granted') {
    return {
      ok: false,
      permission: env.permission,
      reason:
        env.permission === 'denied'
          ? '通知权限已被拒绝，请在浏览器地址栏左侧站点设置中开启“通知”权限'
          : '尚未授予通知权限，请先点击“请求浏览器通知权限”并允许',
    };
  }

  try {
    const n = new Notification(opts.title, {
      body: opts.body,
      tag: opts.tag,
      silent: false,
    });
    n.onshow = () => {
      opts.onShow?.();
    };
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        // ignore focus/close restrictions
      }
      opts.onClick?.();
    };
    n.onerror = () => {
      opts.onError?.('Notification.onerror 触发：可能被系统勿扰模式或浏览器策略拦截');
    };
    return { ok: true, permission: 'granted' };
  } catch (err) {
    return {
      ok: false,
      permission: env.permission,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

function notifyToastListeners() {
  for (const cb of toastListeners) {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  }
}

export function pushAlertToast(
  toast: Omit<AlertToastItem, 'id' | 'createdAt'>,
  ttlMs = 5000
): string {
  const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const item: AlertToastItem = {
    ...toast,
    id,
    createdAt: Date.now(),
  };
  memoryToasts = [item, ...memoryToasts].slice(0, 4);
  notifyToastListeners();

  if (typeof window !== 'undefined' && ttlMs > 0) {
    window.setTimeout(() => {
      dismissAlertToast(id);
    }, ttlMs);
  }
  return id;
}

export function dismissAlertToast(id: string): void {
  const next = memoryToasts.filter((t) => t.id !== id);
  if (next.length === memoryToasts.length) return;
  memoryToasts = next;
  notifyToastListeners();
}

export function useAlertToasts() {
  const [toasts, setToasts] = useState<AlertToastItem[]>(() => memoryToasts);

  useEffect(() => {
    const sync = () => setToasts(memoryToasts);
    toastListeners.add(sync);
    sync();
    return () => {
      toastListeners.delete(sync);
    };
  }, []);

  return {
    toasts,
    dismiss: dismissAlertToast,
  };
}
