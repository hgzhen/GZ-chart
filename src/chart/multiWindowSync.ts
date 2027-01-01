export type SyncColorGroup = 'blue' | 'green' | 'orange' | 'purple';
export type SyncGroupId = 'none' | SyncColorGroup;

export interface SyncGroupOptions {
  crosshair: boolean;
  symbol: boolean;
  timeframe: boolean;
  viewport: boolean;
}

export type SyncGroupsConfig = Record<SyncColorGroup, SyncGroupOptions>;

export const SYNC_COLOR_GROUPS: ReadonlyArray<{
  id: SyncColorGroup;
  label: string;
  labelEn: string;
  color: string;
  tint: string;
}> = [
  { id: 'blue', label: '蓝组', labelEn: 'Blue', color: '#0A84FF', tint: 'rgba(10, 132, 255, 0.16)' },
  { id: 'green', label: '绿组', labelEn: 'Green', color: '#30D158', tint: 'rgba(48, 209, 88, 0.16)' },
  { id: 'orange', label: '橙组', labelEn: 'Orange', color: '#FF9F0A', tint: 'rgba(255, 159, 10, 0.16)' },
  { id: 'purple', label: '紫组', labelEn: 'Purple', color: '#BF5AF2', tint: 'rgba(191, 90, 242, 0.16)' },
];

export const DEFAULT_SYNC_GROUP_OPTIONS: SyncGroupOptions = {
  crosshair: true,
  symbol: true,
  timeframe: false,
  viewport: false,
};

export const SYNC_GROUPS_STORAGE_KEY = 'gzchart-window-sync-groups-v1';
const CHANNEL_NAME = 'gzchart-window-sync-v1';
const HEARTBEAT_INTERVAL_MS = 30_000;
const PEER_STALE_MS = 75_000;

export type WindowSyncMessage =
  | {
      type: 'crosshair';
      senderId: string;
      group: SyncColorGroup;
      time: number | null;
      price: number | null;
      symbol: string;
    }
  | {
      type: 'symbol';
      senderId: string;
      group: SyncColorGroup;
      symbol: string;
    }
  | {
      type: 'timeframe';
      senderId: string;
      group: SyncColorGroup;
      timeframe: string;
    }
  | {
      type: 'viewport';
      senderId: string;
      group: SyncColorGroup;
      range: { from: number; to: number };
    }
  | {
      type: 'options';
      senderId: string;
      config: SyncGroupsConfig;
    }
  | {
      type: 'hello';
      senderId: string;
      group: SyncGroupId;
    }
  | {
      type: 'ack';
      senderId: string;
      group: SyncGroupId;
    }
  | {
      type: 'bye';
      senderId: string;
      group?: SyncGroupId;
    };

export function normalizeSyncGroupId(raw: unknown): SyncGroupId {
  if (raw === 'blue' || raw === 'green' || raw === 'orange' || raw === 'purple') {
    return raw;
  }
  return 'none';
}

export function getSyncColorGroupMeta(id: SyncColorGroup) {
  return SYNC_COLOR_GROUPS.find((g) => g.id === id) ?? SYNC_COLOR_GROUPS[0];
}

function normalizeOptions(raw: unknown): SyncGroupOptions {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SYNC_GROUP_OPTIONS };
  }
  const obj = raw as Partial<SyncGroupOptions>;
  return {
    crosshair: typeof obj.crosshair === 'boolean' ? obj.crosshair : DEFAULT_SYNC_GROUP_OPTIONS.crosshair,
    symbol: typeof obj.symbol === 'boolean' ? obj.symbol : DEFAULT_SYNC_GROUP_OPTIONS.symbol,
    timeframe: typeof obj.timeframe === 'boolean' ? obj.timeframe : DEFAULT_SYNC_GROUP_OPTIONS.timeframe,
    viewport: typeof obj.viewport === 'boolean' ? obj.viewport : DEFAULT_SYNC_GROUP_OPTIONS.viewport,
  };
}

export function createDefaultSyncGroupsConfig(): SyncGroupsConfig {
  return {
    blue: { ...DEFAULT_SYNC_GROUP_OPTIONS },
    green: { ...DEFAULT_SYNC_GROUP_OPTIONS },
    orange: { ...DEFAULT_SYNC_GROUP_OPTIONS },
    purple: { ...DEFAULT_SYNC_GROUP_OPTIONS },
  };
}

export function loadSyncGroupsConfig(): SyncGroupsConfig {
  const defaults = createDefaultSyncGroupsConfig();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(SYNC_GROUPS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<SyncColorGroup, unknown>> | null;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      blue: normalizeOptions(parsed.blue),
      green: normalizeOptions(parsed.green),
      orange: normalizeOptions(parsed.orange),
      purple: normalizeOptions(parsed.purple),
    };
  } catch {
    return defaults;
  }
}

let cachedWindowSyncId: string | null = null;

export function getWindowSyncId(): string {
  if (!cachedWindowSyncId) {
    cachedWindowSyncId = `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
  return cachedWindowSyncId;
}

class MultiWindowSyncBus {
  private channel: BroadcastChannel | null = null;
  private initialized = false;
  private currentGroup: SyncGroupId = 'none';
  private peers = new Map<string, { group: SyncGroupId; lastSeen: number }>();
  private messageSubs = new Set<(msg: WindowSyncMessage) => void>();
  private countSubs = new Set<(counts: Record<SyncColorGroup, number>) => void>();
  private unloadBound = false;
  private heartbeatTimer: number | null = null;

  private ensureInit() {
    if (this.initialized) return;
    if (typeof window === 'undefined') return;
    this.initialized = true;

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent) => {
          const msg = ev?.data as WindowSyncMessage | null | undefined;
          if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
          if (msg.senderId === getWindowSyncId()) return;
          this.handleIncoming(msg);
        };
      }
    } catch {
      this.channel = null;
    }

    if (!this.unloadBound) {
      this.unloadBound = true;
      const onExit = () => {
        if (this.currentGroup !== 'none') {
          this.post({
            type: 'crosshair',
            senderId: getWindowSyncId(),
            group: this.currentGroup,
            time: null,
            price: null,
            symbol: '',
          });
        }
        this.post({
          type: 'bye',
          senderId: getWindowSyncId(),
          group: this.currentGroup,
        });
      };
      window.addEventListener('pagehide', onExit);
      window.addEventListener('beforeunload', onExit);
      window.addEventListener('pageshow', (e) => {
        if (e.persisted && this.currentGroup !== 'none') {
          this.post({
            type: 'hello',
            senderId: getWindowSyncId(),
            group: this.currentGroup,
          });
        }
      });
    }

    if (this.heartbeatTimer === null) {
      this.heartbeatTimer = window.setInterval(() => {
        if (this.currentGroup !== 'none') {
          this.post({
            type: 'hello',
            senderId: getWindowSyncId(),
            group: this.currentGroup,
          });
        }
        const now = Date.now();
        let removed = false;
        for (const [id, peer] of this.peers) {
          if (now - peer.lastSeen > PEER_STALE_MS) {
            this.peers.delete(id);
            removed = true;
          }
        }
        if (removed) {
          this.emitCounts();
        }
      }, HEARTBEAT_INTERVAL_MS);
    }
  }

  private post(msg: WindowSyncMessage) {
    this.ensureInit();
    try {
      this.channel?.postMessage(msg);
    } catch {
      // ignore closed or unavailable BroadcastChannel
    }
  }

  private handleIncoming(msg: WindowSyncMessage) {
    const now = Date.now();
    if (msg.type === 'hello') {
      this.peers.set(msg.senderId, { group: normalizeSyncGroupId(msg.group), lastSeen: now });
      this.post({
        type: 'ack',
        senderId: getWindowSyncId(),
        group: this.currentGroup,
      });
      this.emitCounts();
      return;
    }
    if (msg.type === 'ack') {
      this.peers.set(msg.senderId, { group: normalizeSyncGroupId(msg.group), lastSeen: now });
      this.emitCounts();
      return;
    }
    if (msg.type === 'bye') {
      this.peers.delete(msg.senderId);
      this.emitCounts();
      for (const cb of this.messageSubs) {
        try {
          cb(msg);
        } catch {
          // isolate subscriber failures
        }
      }
      return;
    }
    if ('group' in msg) {
      const existing = this.peers.get(msg.senderId);
      if (!existing || existing.group !== msg.group) {
        this.peers.set(msg.senderId, { group: msg.group, lastSeen: now });
        this.emitCounts();
      } else {
        existing.lastSeen = now;
      }
    }
    for (const cb of this.messageSubs) {
      try {
        cb(msg);
      } catch {
        // isolate subscriber failures
      }
    }
  }

  private emitCounts() {
    const counts = this.getGroupPeerCounts();
    for (const cb of this.countSubs) {
      try {
        cb(counts);
      } catch {
        // isolate subscriber failures
      }
    }
  }

  setCurrentGroup(group: SyncGroupId) {
    this.ensureInit();
    const next = normalizeSyncGroupId(group);
    if (this.currentGroup !== 'none' && this.currentGroup !== next) {
      this.post({
        type: 'crosshair',
        senderId: getWindowSyncId(),
        group: this.currentGroup,
        time: null,
        price: null,
        symbol: '',
      });
    }
    this.currentGroup = next;
    this.post({
      type: 'hello',
      senderId: getWindowSyncId(),
      group: next,
    });
    this.emitCounts();
  }

  getGroupPeerCounts(): Record<SyncColorGroup, number> {
    this.ensureInit();
    const counts: Record<SyncColorGroup, number> = {
      blue: 0,
      green: 0,
      orange: 0,
      purple: 0,
    };
    if (this.currentGroup !== 'none') {
      counts[this.currentGroup] += 1;
    }
    for (const peer of this.peers.values()) {
      if (peer.group !== 'none') {
        counts[peer.group] += 1;
      }
    }
    return counts;
  }

  subscribePeerCounts(cb: (counts: Record<SyncColorGroup, number>) => void): () => void {
    this.ensureInit();
    this.countSubs.add(cb);
    cb(this.getGroupPeerCounts());
    return () => {
      this.countSubs.delete(cb);
    };
  }

  subscribeMessages(cb: (msg: WindowSyncMessage) => void): () => void {
    this.ensureInit();
    this.messageSubs.add(cb);
    return () => {
      this.messageSubs.delete(cb);
    };
  }

  broadcastCrosshair(group: SyncColorGroup, time: number | null, price: number | null, symbol: string) {
    this.post({
      type: 'crosshair',
      senderId: getWindowSyncId(),
      group,
      time,
      price,
      symbol,
    });
  }

  broadcastSymbol(group: SyncColorGroup, symbol: string) {
    this.post({
      type: 'symbol',
      senderId: getWindowSyncId(),
      group,
      symbol,
    });
  }

  broadcastTimeframe(group: SyncColorGroup, timeframe: string) {
    this.post({
      type: 'timeframe',
      senderId: getWindowSyncId(),
      group,
      timeframe,
    });
  }

  broadcastViewport(group: SyncColorGroup, range: { from: number; to: number }) {
    this.post({
      type: 'viewport',
      senderId: getWindowSyncId(),
      group,
      range: { from: range.from, to: range.to },
    });
  }

  broadcastOptions(config: SyncGroupsConfig) {
    this.post({
      type: 'options',
      senderId: getWindowSyncId(),
      config,
    });
  }
}

export const multiWindowSyncBus = new MultiWindowSyncBus();

export function saveSyncGroupsConfig(cfg: SyncGroupsConfig): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SYNC_GROUPS_STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore storage errors
    }
  }
  multiWindowSyncBus.broadcastOptions(cfg);
}
