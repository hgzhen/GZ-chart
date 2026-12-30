import crypto from 'node:crypto';
import { computeUid, getSessionUser, hasCsrfHeader } from './auth.mjs';
import { commitUserSyncState, readUserSyncRecord } from './syncStore.mjs';
import {
  buildChartJumpUrl,
  buildPriceAlertTemplateData,
  formatBeijingTime,
  getWechatConfig,
  sendWechatTemplateMessage,
} from './wechatNotify.mjs';

const TV_PRIMARY_BLUE = '#2962FF';
const TV_PRIMARY_FILL = 'rgba(41, 98, 255, 0.2)';

const SHOW_ON_BANDS = ['s', '1', '5', '15', '60', '240', 'D', 'W', 'M'];
const SHOW_ON_ALIASES = {
  s: 's',
  S: 's',
  sec: 's',
  SEC: 's',
  '1s': 's',
  '1S': 's',
  '15s': 's',
  '30s': 's',
  '1': '1',
  '1m': '1',
  '5': '5',
  '5m': '5',
  '5M': '5',
  '15': '15',
  '15m': '15',
  '15M': '15',
  '60': '60',
  '60m': '60',
  '60M': '60',
  '1h': '60',
  '1H': '60',
  '240': '240',
  '240m': '240',
  '240M': '240',
  '4h': '240',
  '4H': '240',
  D: 'D',
  d: 'D',
  '1D': 'D',
  '1d': 'D',
  W: 'W',
  w: 'W',
  '1W': 'W',
  '1w': 'W',
  M: 'M',
  '1M': 'M',
};

function normalizeShowOn(raw) {
  if (raw === undefined || raw === null) return { value: undefined };
  if (!Array.isArray(raw)) {
    return {
      error: 'showOn 必须是周期数组，例如 ["60", "240"]，或传 [] / null 恢复全周期显示',
    };
  }
  if (raw.length === 0) return { value: undefined };

  const selected = new Set();
  for (const item of raw) {
    const keyStr = typeof item === 'string' || typeof item === 'number' ? String(item).trim() : '';
    const mapped = keyStr ? SHOW_ON_ALIASES[keyStr] : undefined;
    if (!mapped) {
      return {
        error: `showOn 包含不支持的周期值 "${String(item)}"，允许值: ${SHOW_ON_BANDS.join(', ')}（兼容 5m/15m/1h/4h/1d/1w/1M）`,
      };
    }
    selected.add(mapped);
  }
  const ordered = SHOW_ON_BANDS.filter((band) => selected.has(band));
  return { value: ordered.length > 0 ? ordered : undefined };
}

const TOOL_TYPE_ALIASES = {
  trendline: 'trendline',
  trend_line: 'trendline',
  ray: 'ray',
  extendedline: 'extendedline',
  extended_line: 'extendedline',
  hline: 'hline',
  horizontal: 'hline',
  horizontal_line: 'hline',
  hray: 'hray',
  horizontal_ray: 'hray',
  vline: 'vline',
  vertical: 'vline',
  vertical_line: 'vline',
  box: 'box',
  rectangle: 'box',
  rect: 'box',
  zone: 'box',
  parallelchannel: 'parallelchannel',
  parallel_channel: 'parallelchannel',
  channel: 'parallelchannel',
  fibretracement: 'fibretracement',
  fib: 'fibretracement',
  fibonacci: 'fibretracement',
  text: 'text',
  pricelabel: 'pricelabel',
  price_label: 'pricelabel',
  polyline: 'polyline',
  path: 'polyline',
  position_long: 'position_long',
  long_position: 'position_long',
  position_short: 'position_short',
  short_position: 'position_short',
};

const REQUIRED_ANCHORS = {
  trendline: 2,
  ray: 2,
  extendedline: 2,
  hline: 1,
  hray: 1,
  vline: 1,
  box: 2,
  parallelchannel: 3,
  fibretracement: 2,
  text: 1,
  pricelabel: 1,
  polyline: 2,
  position: 3,
};

function sendAgentJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function normalizeSymbol(sym) {
  const s = String(sym || '').trim().toUpperCase();
  if (!s) return '';
  return s.startsWith('TV:') ? s.slice(3) : s;
}

function normalizeEpochMs(val, fallbackMs = Date.now()) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val > 0 && val < 1e11) return Math.round(val * 1000);
    return Math.round(val);
  }
  if (typeof val === 'string' && val.trim()) {
    const asNum = Number(val.trim());
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum < 1e11 ? Math.round(asNum * 1000) : Math.round(asNum);
    }
    const parsed = Date.parse(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackMs;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

const AGENT_WECHAT_DEDUP_MS = 10_000;
const AGENT_WECHAT_RATE_WINDOW_MS = 60_000;
const AGENT_WECHAT_RATE_LIMIT = 10;
const agentWechatDedupMap = new Map();
const agentWechatRateMap = new Map();

function clipText(str, maxLen) {
  const s = String(str ?? '').trim();
  if (!s) return '';
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function isUserAllowedWechatPush(user) {
  const rawUsers = String(process.env.WECHAT_ALERT_USER || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawUsers.length === 0) return true;
  const allowedUids = new Set(rawUsers.map((u) => computeUid(u)));
  return allowedUids.has(user.id);
}

async function sendAgentWechatCard(
  {
    user,
    symbol,
    timeframe,
    title,
    priceText,
    message,
    label,
    enforceRateLimit = true,
  },
  helpers = {}
) {
  if (!isUserAllowedWechatPush(user)) {
    return {
      ok: false,
      status: 403,
      wechatNotified: false,
      error: '当前账号不在 WECHAT_ALERT_USER 允许推送名单内',
    };
  }

  const sendFn =
    typeof helpers?.sendWechat === 'function' ? helpers.sendWechat : sendWechatTemplateMessage;
  if (typeof helpers?.sendWechat !== 'function') {
    const cfg = getWechatConfig();
    if (!cfg.pushReady) {
      return {
        ok: false,
        status: 400,
        wechatNotified: false,
        error:
          '微信推送未就绪：请先在服务端环境变量中配置 WECHAT_APP_ID / WECHAT_APP_SECRET / WECHAT_OPEN_ID / WECHAT_TEMPLATE_ID',
      };
    }
  }

  const cleanSym = normalizeSymbol(symbol) || '';
  const cleanTitle = clipText(title, 80);
  const cleanMsg = clipText(message, 300);
  const cleanPrice = clipText(priceText ?? '-', 40) || '-';
  const now = Date.now();

  if (enforceRateLimit) {
    const dedupKey = `${user.id}|${cleanSym}|${cleanTitle}|${cleanMsg}`;
    const lastDedupAt = agentWechatDedupMap.get(dedupKey) || 0;
    if (now - lastDedupAt < AGENT_WECHAT_DEDUP_MS) {
      return {
        ok: true,
        status: 200,
        deduplicated: true,
        wechatNotified: false,
        message: '10 秒内已发送过相同通知，本次已自动去重跳过',
      };
    }

    const recentTimes = (agentWechatRateMap.get(user.id) || []).filter(
      (t) => now - t < AGENT_WECHAT_RATE_WINDOW_MS
    );
    if (recentTimes.length >= AGENT_WECHAT_RATE_LIMIT) {
      agentWechatRateMap.set(user.id, recentTimes);
      return {
        ok: false,
        status: 429,
        wechatNotified: false,
        error: `微信通知触发频控（每分钟上限 ${AGENT_WECHAT_RATE_LIMIT} 条），请稍后再试`,
      };
    }
  }

  const jumpUrl = buildChartJumpUrl(cleanSym, timeframe ? String(timeframe).trim() : undefined);
  const data = buildPriceAlertTemplateData({
    symbolText: cleanSym || 'GZchart',
    priceText: cleanPrice,
    conditionText: cleanTitle,
    timeText: formatBeijingTime(now),
    remarkText: cleanMsg,
  });

  try {
    const pushRes = await sendFn({
      url: jumpUrl,
      data,
      label: label || `Agent推送 ${cleanSym || cleanTitle}`,
    });
    const results = Array.isArray(pushRes?.results) ? pushRes.results : [];
    const sent = results.filter((r) => r?.ok).length;
    const total = results.length;
    if (pushRes?.ok === false) {
      const firstErr = results.find((r) => r?.error)?.error || pushRes?.error || '微信模板消息发送失败';
      return {
        ok: false,
        status: 502,
        wechatNotified: false,
        error: firstErr,
      };
    }

    if (enforceRateLimit) {
      const dedupKey = `${user.id}|${cleanSym}|${cleanTitle}|${cleanMsg}`;
      agentWechatDedupMap.set(dedupKey, now);
      const recentTimes = (agentWechatRateMap.get(user.id) || []).filter(
        (t) => now - t < AGENT_WECHAT_RATE_WINDOW_MS
      );
      recentTimes.push(now);
      agentWechatRateMap.set(user.id, recentTimes);
    }

    return {
      ok: true,
      status: 200,
      wechatNotified: true,
      url: jumpUrl,
      sent: total > 0 ? sent : 1,
      total: total > 0 ? total : 1,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      wechatNotified: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function trySendPaperWechatNotice(user, payload, helpers) {
  try {
    const res = await sendAgentWechatCard(
      {
        user,
        ...payload,
        enforceRateLimit: false,
      },
      helpers
    );
    if (res.wechatNotified) {
      return { wechatNotified: true };
    }
    return {
      wechatNotified: false,
      wechatError: res.error || '微信通知未发送',
    };
  } catch (err) {
    return {
      wechatNotified: false,
      wechatError: err instanceof Error ? err.message : String(err),
    };
  }
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function wrapDrawingsDoc(drawings, groups) {
  return groups && groups.length > 0
    ? { version: 1, drawings: [...drawings], groups: [...groups] }
    : { version: 1, drawings: [...drawings] };
}

function resolveExplicitTextColor(rawTextColor, nestedTextColor) {
  const raw =
    typeof rawTextColor === 'string'
      ? rawTextColor
      : typeof nestedTextColor === 'string'
        ? nestedTextColor
        : '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'auto') return undefined;
  return trimmed;
}

function getWorkspaceContext(state, workspaceSelector) {
  const storage = state.storage && typeof state.storage === 'object' ? state.storage : (state.storage = {});
  const tabsFromStorage = parseJsonSafe(storage['gzchart-workspace-tabs-v1'], null);
  const tabs = Array.isArray(state.tabs) && state.tabs.length > 0
    ? state.tabs.map((t) => ({ ...t }))
    : Array.isArray(tabsFromStorage?.tabs) && tabsFromStorage.tabs.length > 0
      ? tabsFromStorage.tabs.map((t) => ({ ...t }))
      : [{ id: 'main', name: 'Main', symbol: 'BINANCE:BTCUSDT.P', timeframe: '5' }];

  const activeTabId =
    (typeof state.activeTabId === 'string' && tabs.some((t) => t.id === state.activeTabId)
      ? state.activeTabId
      : typeof tabsFromStorage?.activeTabId === 'string' &&
          tabs.some((t) => t.id === tabsFromStorage.activeTabId)
        ? tabsFromStorage.activeTabId
        : tabs[0].id);

  let targetTabIdx = Math.max(0, tabs.findIndex((t) => t.id === activeTabId));
  const selector = typeof workspaceSelector === 'string' ? workspaceSelector.trim() : '';
  if (selector) {
    let foundIdx = tabs.findIndex((t) => t.id === selector);
    if (foundIdx < 0) foundIdx = tabs.findIndex((t) => String(t.name || '').trim() === selector);
    if (foundIdx < 0) {
      const lower = selector.toLowerCase();
      foundIdx = tabs.findIndex((t) => String(t.name || '').trim().toLowerCase() === lower);
    }
    if (foundIdx < 0) {
      return {
        error: `未找到名为 "${selector}" 的工作区，请先调用 get_chart_state 查看可用工作区 tabs`,
        availableTabs: tabs.map((t) => ({
          id: t.id,
          name: t.name,
          symbol: t.symbol,
          timeframe: t.timeframe,
          isActive: t.id === activeTabId,
        })),
      };
    }
    targetTabIdx = foundIdx;
  }

  const targetTab = tabs[targetTabIdx];
  const targetTabId = targetTab.id;
  const isTargetingActiveTab = targetTabId === activeTabId;
  const wsKey = `gzchart-mkt-${targetTabId}`;
  const symVaultKey = `gzchart-sym-drawings-${targetTabId}`;

  let wsDoc = parseJsonSafe(storage[wsKey], null);
  if (!wsDoc || typeof wsDoc !== 'object' || !Array.isArray(wsDoc.charts) || wsDoc.charts.length === 0) {
    wsDoc = {
      version: 1,
      layout: '1',
      activeIndex: 0,
      charts: [
        {
          id: 'cell-0',
          symbol: targetTab.symbol || 'BINANCE:BTCUSDT.P',
          timeframe: targetTab.timeframe || '5',
          drawings: { version: 1, drawings: [] },
        },
      ],
    };
  }

  let activeChartIdx = 0;
  if (typeof wsDoc.activeCellId === 'string') {
    const found = wsDoc.charts.findIndex((c) => c?.id === wsDoc.activeCellId);
    if (found >= 0) activeChartIdx = found;
  } else if (typeof wsDoc.activeIndex === 'number' && wsDoc.charts[wsDoc.activeIndex]) {
    activeChartIdx = wsDoc.activeIndex;
  }

  const chart = wsDoc.charts[activeChartIdx] || wsDoc.charts[0];
  const extracted = extractChartDrawings(chart);
  if (!chart.symbol) chart.symbol = targetTab.symbol || 'BINANCE:BTCUSDT.P';
  if (!chart.timeframe) chart.timeframe = targetTab.timeframe || '5';

  const rawVault = parseJsonSafe(storage[symVaultKey], null);
  const bySymbol = {};
  if (rawVault && typeof rawVault === 'object' && rawVault.bySymbol && typeof rawVault.bySymbol === 'object') {
    for (const [rawSym, rawDoc] of Object.entries(rawVault.bySymbol)) {
      const normSym = normalizeSymbol(rawSym);
      if (!normSym || !rawDoc || typeof rawDoc !== 'object') continue;
      const list = Array.isArray(rawDoc.drawings) ? [...rawDoc.drawings] : [];
      const groups = Array.isArray(rawDoc.groups) ? [...rawDoc.groups] : null;
      bySymbol[normSym] = wrapDrawingsDoc(list, groups);
    }
  }
  const symVault = { version: 1, bySymbol };
  const currentChartSym = normalizeSymbol(chart.symbol);
  if (currentChartSym) {
    symVault.bySymbol[currentChartSym] = wrapDrawingsDoc(extracted.drawings, extracted.groups);
  }

  return {
    storage,
    tabs,
    activeTabId,
    targetTabId,
    targetTabIdx,
    targetTab,
    isTargetingActiveTab,
    wsKey,
    symVaultKey,
    symVault,
    wsDoc,
    activeChartIdx,
    chart,
    drawings: extracted.drawings,
    drawingsGroups: extracted.groups,
  };
}

function extractChartDrawings(chart) {
  const raw = chart?.drawings;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray(raw.drawings)) {
    return {
      drawings: [...raw.drawings],
      groups: Array.isArray(raw.groups) ? [...raw.groups] : null,
    };
  }
  if (Array.isArray(raw)) {
    return { drawings: [...raw], groups: null };
  }
  return { drawings: [], groups: null };
}

function saveWorkspaceContext(state, ctx) {
  const doc = wrapDrawingsDoc(ctx.drawings, ctx.drawingsGroups);
  ctx.chart.drawings = doc;
  const chartSym = normalizeSymbol(ctx.chart.symbol);
  if (chartSym) {
    ctx.symVault.bySymbol[chartSym] = doc;
  }
  ctx.wsDoc.charts[ctx.activeChartIdx] = ctx.chart;
  ctx.tabs[ctx.targetTabIdx] = {
    ...ctx.tabs[ctx.targetTabIdx],
    symbol: ctx.chart.symbol,
    timeframe: ctx.chart.timeframe,
  };
  state.tabs = ctx.tabs;
  state.activeTabId = ctx.activeTabId;
  ctx.storage['gzchart-workspace-tabs-v1'] = JSON.stringify({
    tabs: ctx.tabs,
    activeTabId: ctx.activeTabId,
  });
  ctx.storage[ctx.wsKey] = JSON.stringify(ctx.wsDoc);
  ctx.storage[ctx.symVaultKey] = JSON.stringify(ctx.symVault);
}

function normalizeAnchors(rawInput) {
  const now = Date.now();
  if (Array.isArray(rawInput.anchors) && rawInput.anchors.length > 0) {
    return rawInput.anchors
      .map((a) => {
        if (!a || typeof a !== 'object') return null;
        const price = Number(a.price);
        if (!Number.isFinite(price)) return null;
        return {
          time: normalizeEpochMs(a.time, now),
          price,
        };
      })
      .filter(Boolean);
  }
  if (typeof rawInput.price === 'number' && Number.isFinite(rawInput.price)) {
    return [{ time: normalizeEpochMs(rawInput.time, now), price: rawInput.price }];
  }
  return [];
}

function normalizeDrawingInput(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') {
    return { error: '绘图项必须是对象' };
  }
  const rawType = String(rawInput.type || '').trim().toLowerCase();
  const mapped = TOOL_TYPE_ALIASES[rawType] || rawType;
  if (!mapped) {
    return { error: '缺少绘图类型 type' };
  }

  let anchors = normalizeAnchors(rawInput);
  let positionDir = null;
  let canonicalType = mapped;

  if (mapped === 'position_long' || mapped === 'position_short') {
    positionDir = mapped === 'position_long' ? 'long' : 'short';
    canonicalType = 'position';
    if (
      anchors.length < 3 &&
      typeof rawInput.entryPrice === 'number' &&
      typeof rawInput.stopPrice === 'number' &&
      typeof rawInput.targetPrice === 'number'
    ) {
      const entryTime = normalizeEpochMs(rawInput.entryTime ?? rawInput.time, Date.now());
      const endTime = normalizeEpochMs(rawInput.endTime, entryTime + 24 * 5 * 60_000);
      anchors = [
        { time: entryTime, price: rawInput.entryPrice },
        { time: endTime, price: rawInput.stopPrice },
        { time: endTime, price: rawInput.targetPrice },
      ];
    }
  } else if (mapped === 'vline' && anchors.length === 0 && rawInput.time != null) {
    anchors = [{ time: normalizeEpochMs(rawInput.time), price: 0 }];
  }

  const reqCount = REQUIRED_ANCHORS[canonicalType];
  if (reqCount && anchors.length < reqCount) {
    return {
      error: `绘图类型 ${rawType} 至少需要 ${reqCount} 个有效锚点（实际收到 ${anchors.length} 个）`,
    };
  }

  const styleIn = rawInput.style && typeof rawInput.style === 'object' ? rawInput.style : {};
  const lineColor =
    typeof rawInput.lineColor === 'string' && rawInput.lineColor.trim()
      ? rawInput.lineColor.trim()
      : typeof styleIn.lineColor === 'string' && styleIn.lineColor.trim()
        ? styleIn.lineColor.trim()
        : TV_PRIMARY_BLUE;

  const lineWidthRaw = rawInput.lineWidth ?? styleIn.lineWidth;
  const lineWidth =
    typeof lineWidthRaw === 'number' && Number.isFinite(lineWidthRaw)
      ? Math.min(8, Math.max(1, lineWidthRaw))
      : canonicalType === 'box'
        ? 1
        : 2;

  const rawStyleStr = String(rawInput.lineStyle ?? styleIn.lineStyle ?? (canonicalType === 'hline' ? 'dashed' : 'solid')).toLowerCase();
  const lineStyle = ['solid', 'dashed', 'dotted'].includes(rawStyleStr) ? rawStyleStr : 'solid';

  const style = {
    lineColor,
    lineWidth,
    lineStyle,
  };

  if (canonicalType === 'box' || canonicalType === 'parallelchannel') {
    style.fillColor =
      typeof rawInput.fillColor === 'string' && rawInput.fillColor.trim()
        ? rawInput.fillColor.trim()
        : typeof styleIn.fillColor === 'string' && styleIn.fillColor.trim()
          ? styleIn.fillColor.trim()
          : TV_PRIMARY_FILL;
  }
  if (canonicalType === 'parallelchannel') {
    style.showMidline =
      typeof rawInput.showMidline === 'boolean'
        ? rawInput.showMidline
        : typeof styleIn.showMidline === 'boolean'
          ? styleIn.showMidline
          : true;
  }

  const showOnRes = normalizeShowOn(rawInput.showOn);
  if (showOnRes.error) {
    return { error: showOnRes.error };
  }

  const doc = {
    id: typeof rawInput.id === 'string' && rawInput.id.trim() ? rawInput.id.trim() : makeId('drw'),
    type: canonicalType,
    paneId: typeof rawInput.paneId === 'string' && rawInput.paneId.trim() ? rawInput.paneId.trim() : 'price',
    anchors,
    visible: rawInput.visible !== false,
    locked: Boolean(rawInput.locked),
    createdAt: typeof rawInput.createdAt === 'number' ? rawInput.createdAt : Date.now(),
    style,
    ...(showOnRes.value ? { showOn: showOnRes.value } : {}),
  };

  const labelStr =
    typeof rawInput.label === 'string'
      ? rawInput.label
      : typeof rawInput.text === 'string'
        ? rawInput.text
        : typeof rawInput.text?.value === 'string'
          ? rawInput.text.value
          : '';
  const explicitTextColor = resolveExplicitTextColor(rawInput.textColor, rawInput.text?.color);

  if (canonicalType === 'text') {
    doc.text = {
      value: labelStr || 'Note',
      ...(explicitTextColor ? { color: explicitTextColor } : {}),
      size: typeof rawInput.text?.size === 'string' ? rawInput.text.size : 'md',
      bold: Boolean(rawInput.text?.bold),
    };
  } else if (labelStr) {
    doc.text = {
      value: labelStr,
      ...(explicitTextColor ? { color: explicitTextColor } : {}),
      size: typeof rawInput.text?.size === 'string' ? rawInput.text.size : 'md',
      place: typeof rawInput.text?.place === 'string' ? rawInput.text.place : 'middle',
      side: typeof rawInput.text?.side === 'string' ? rawInput.text.side : 'middle',
    };
  }

  if (canonicalType === 'position') {
    doc.props = {
      ...(rawInput.props && typeof rawInput.props === 'object' ? rawInput.props : {}),
      direction: positionDir || rawInput.props?.direction || 'long',
      showPrices: true,
      showHeader: true,
      showLossSize: true,
      showTargetLabel: true,
      showStopLabel: true,
    };
  }

  return { doc };
}

function getDefaultPaperSnapshot() {
  return {
    config: {
      initialBalance: 10000,
      feeRatePct: 0.04,
      sizingMode: 'qty',
      defaultQty: 1,
      defaultRiskPct: 1,
      leverage: 100,
      slippageBps: 0,
    },
    balance: 10000,
    positions: [],
    pendingOrders: [],
    closedTrades: [],
    lastMarkPriceBySymbol: {},
    lastBarTimeBySymbol: {},
  };
}

function loadPaperState(storage) {
  const parsed = parseJsonSafe(storage['gzchart-paper-broker-v1'], null);
  const def = getDefaultPaperSnapshot();
  if (!parsed || typeof parsed !== 'object') return def;
  const cfg = { ...def.config, ...(parsed.config && typeof parsed.config === 'object' ? parsed.config : {}) };
  cfg.leverage = Math.min(1000, Math.max(1, Math.round(Number(cfg.leverage) || 100)));
  cfg.slippageBps = Math.min(500, Math.max(0, Number(cfg.slippageBps) || 0));
  cfg.feeRatePct = Math.max(0, Number(cfg.feeRatePct) || 0);
  return {
    config: cfg,
    balance: typeof parsed.balance === 'number' && Number.isFinite(parsed.balance) ? parsed.balance : cfg.initialBalance,
    positions: Array.isArray(parsed.positions) ? parsed.positions.map((p) => ({ ...p })) : [],
    pendingOrders: Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders.map((o) => ({ ...o })) : [],
    closedTrades: Array.isArray(parsed.closedTrades) ? parsed.closedTrades.map((t) => ({ ...t })) : [],
    lastMarkPriceBySymbol:
      parsed.lastMarkPriceBySymbol && typeof parsed.lastMarkPriceBySymbol === 'object'
        ? { ...parsed.lastMarkPriceBySymbol }
        : {},
    lastBarTimeBySymbol:
      parsed.lastBarTimeBySymbol && typeof parsed.lastBarTimeBySymbol === 'object'
        ? { ...parsed.lastBarTimeBySymbol }
        : {},
  };
}

function applyPaperSlippage(price, side, slippageBps) {
  if (!Number.isFinite(price) || price <= 0 || slippageBps <= 0) return price;
  const factor = Math.min(500, Math.max(0, slippageBps)) / 10000;
  return side === 'buy' ? price * (1 + factor) : price * (1 - factor);
}

function computePaperMetrics(snap) {
  const leverage = Math.max(1, Number(snap.config.leverage) || 100);
  const feeRate = Number(snap.config.feeRatePct) || 0;
  let unrealizedPnl = 0;
  let usedMargin = 0;
  for (const pos of snap.positions) {
    const sym = normalizeSymbol(pos.symbol);
    const mark = snap.lastMarkPriceBySymbol[sym] ?? pos.entryPrice;
    const diff = pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark;
    unrealizedPnl += diff * pos.qty - pos.entryFee;
    usedMargin += (pos.qty * mark) / leverage;
  }
  const equity = snap.balance + unrealizedPnl;
  const freeMargin = equity - usedMargin;
  const marginLevelPct = usedMargin > 1e-8 ? (equity / usedMargin) * 100 : null;
  return { leverage, feeRate, unrealizedPnl, equity, usedMargin, freeMargin, marginLevelPct };
}

function validatePaperSlTp(side, refPrice, sl, tp) {
  if (sl !== undefined && sl !== null) {
    if (!Number.isFinite(sl) || sl <= 0) return '止损价格必须大于 0';
    if (side === 'long' && sl >= refPrice) return '做多止损 (SL) 必须低于入场价';
    if (side === 'short' && sl <= refPrice) return '做空止损 (SL) 必须高于入场价';
  }
  if (tp !== undefined && tp !== null) {
    if (!Number.isFinite(tp) || tp <= 0) return '止盈价格必须大于 0';
    if (side === 'long' && tp <= refPrice) return '做多止盈 (TP) 必须高于入场价';
    if (side === 'short' && tp >= refPrice) return '做空止盈 (TP) 必须低于入场价';
  }
  return null;
}

export async function handleAgentRoute(req, res, pathname, parsedUrl, readJsonBody, helpers = {}) {
  const user = getSessionUser(req);
  if (!user) {
    sendAgentJson(res, 401, {
      error: '未鉴权：请在 Authorization Header 中传入有效的 Bearer gzpat_... Token，或在网页登录后调用',
    });
    return true;
  }

  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '');
  if (isMutating && user.authMethod !== 'bearer' && !hasCsrfHeader(req)) {
    sendAgentJson(res, 403, { error: 'Forbidden' });
    return true;
  }

  // 1. GET /api/agent/state
  if (pathname === '/api/agent/state' && req.method === 'GET') {
    const syncRec = readUserSyncRecord(user.id);
    const workspaceParam = parsedUrl.searchParams.get('workspace') || '';
    const wsCtx = getWorkspaceContext(syncRec.state, workspaceParam);
    if (wsCtx.error) {
      sendAgentJson(res, 404, { error: wsCtx.error, tabs: wsCtx.availableTabs });
      return true;
    }
    const alertsState = parseJsonSafe(wsCtx.storage['gzchart-alerts-v1'], { alerts: [] });
    const paperSnap = loadPaperState(wsCtx.storage);
    const paperMetrics = computePaperMetrics(paperSnap);

    sendAgentJson(res, 200, {
      ok: true,
      user: { id: user.id, username: user.username },
      revision: syncRec.revision,
      activeTabId: wsCtx.activeTabId,
      workspaceId: wsCtx.targetTabId,
      workspaceName: wsCtx.targetTab.name,
      tabs: wsCtx.tabs.map((t) => ({
        id: t.id,
        name: t.name,
        symbol: t.symbol,
        timeframe: t.timeframe,
        isActive: t.id === wsCtx.activeTabId,
      })),
      symbol: wsCtx.chart.symbol,
      timeframe: wsCtx.chart.timeframe,
      layout: wsCtx.wsDoc.layout || '1',
      drawingCount: wsCtx.drawings.length,
      alertCount: Array.isArray(alertsState?.alerts) ? alertsState.alerts.length : 0,
      paperSummary: {
        balance: paperSnap.balance,
        equity: paperMetrics.equity,
        unrealizedPnl: paperMetrics.unrealizedPnl,
        leverage: paperMetrics.leverage,
        openPositions: paperSnap.positions.length,
        pendingOrders: paperSnap.pendingOrders.length,
      },
    });
    return true;
  }

  // 2. GET /api/agent/drawings
  if (pathname === '/api/agent/drawings' && req.method === 'GET') {
    const syncRec = readUserSyncRecord(user.id);
    const workspaceParam = parsedUrl.searchParams.get('workspace') || '';
    const wsCtx = getWorkspaceContext(syncRec.state, workspaceParam);
    if (wsCtx.error) {
      sendAgentJson(res, 404, { error: wsCtx.error, tabs: wsCtx.availableTabs });
      return true;
    }

    const reqSymbol = normalizeSymbol(parsedUrl.searchParams.get('symbol') || '');
    const activeSym = normalizeSymbol(wsCtx.chart.symbol);
    const targetSym = reqSymbol || activeSym;
    const targetDrawings =
      targetSym === activeSym
        ? wsCtx.drawings
        : [...(wsCtx.symVault.bySymbol[targetSym]?.drawings || [])];

    sendAgentJson(res, 200, {
      ok: true,
      revision: syncRec.revision,
      workspaceId: wsCtx.targetTabId,
      workspaceName: wsCtx.targetTab.name,
      symbol: targetSym,
      timeframe: wsCtx.chart.timeframe,
      count: targetDrawings.length,
      drawings: targetDrawings,
    });
    return true;
  }

  // 3. POST /api/agent/drawings
  if (pathname === '/api/agent/drawings' && req.method === 'POST') {
    const body = await readJsonBody(req, 2 * 1024 * 1024);
    const rawItems = Array.isArray(body?.drawings) ? body.drawings : [];
    if (rawItems.length === 0 && !body?.replaceAll) {
      sendAgentJson(res, 400, { error: 'drawings 必须是非空数组' });
      return true;
    }

    const syncRec = readUserSyncRecord(user.id);
    const wsCtx = getWorkspaceContext(syncRec.state, body?.workspace);
    if (wsCtx.error) {
      sendAgentJson(res, 404, { error: wsCtx.error, tabs: wsCtx.availableTabs });
      return true;
    }

    const prevSymbol = normalizeSymbol(wsCtx.chart.symbol);
    const reqSymbol = typeof body?.symbol === 'string' && body.symbol.trim() ? normalizeSymbol(body.symbol) : '';
    const nextSymbol = reqSymbol || prevSymbol;

    if (prevSymbol) {
      wsCtx.symVault.bySymbol[prevSymbol] = wrapDrawingsDoc(wsCtx.drawings, wsCtx.drawingsGroups);
    }
    if (nextSymbol && nextSymbol !== prevSymbol) {
      wsCtx.chart.symbol = nextSymbol;
      delete wsCtx.chart.provider;
      const existingBucket = wsCtx.symVault.bySymbol[nextSymbol];
      wsCtx.drawings = existingBucket ? [...existingBucket.drawings] : [];
      wsCtx.drawingsGroups = existingBucket?.groups ? [...existingBucket.groups] : null;
    }
    if (typeof body?.timeframe === 'string' && body.timeframe.trim()) {
      wsCtx.chart.timeframe = body.timeframe.trim();
    }

    const normalized = [];
    for (let i = 0; i < rawItems.length; i++) {
      const resNorm = normalizeDrawingInput(rawItems[i]);
      if (resNorm.error) {
        sendAgentJson(res, 400, { error: `第 ${i + 1} 个绘图无效: ${resNorm.error}` });
        return true;
      }
      normalized.push(resNorm.doc);
    }

    // Decision 4: Treat all drawings uniformly (no source separation)
    if (body?.replaceAll) {
      wsCtx.drawings = normalized;
    } else {
      const existingIds = new Set(wsCtx.drawings.map((d) => d?.id));
      for (const d of normalized) {
        if (existingIds.has(d.id)) {
          wsCtx.drawings = wsCtx.drawings.map((cur) => (cur?.id === d.id ? d : cur));
        } else {
          wsCtx.drawings.push(d);
        }
      }
    }

    saveWorkspaceContext(syncRec.state, wsCtx);
    const deviceId = wsCtx.isTargetingActiveTab ? 'agent-mcp' : 'agent-mcp-bg';
    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId });
    sendAgentJson(res, 200, {
      ok: true,
      revision: committed.revision,
      workspaceId: wsCtx.targetTabId,
      workspaceName: wsCtx.targetTab.name,
      symbol: wsCtx.chart.symbol,
      timeframe: wsCtx.chart.timeframe,
      addedCount: normalized.length,
      totalDrawings: wsCtx.drawings.length,
      added: normalized,
    });
    return true;
  }

  // 4. PATCH /api/agent/drawings/:id
  if (pathname.startsWith('/api/agent/drawings/') && req.method === 'PATCH') {
    const drawingId = decodeURIComponent(pathname.slice('/api/agent/drawings/'.length)).trim();
    if (!drawingId) {
      sendAgentJson(res, 400, { error: '缺少绘图 ID' });
      return true;
    }
    const body = await readJsonBody(req, 512 * 1024);
    const syncRec = readUserSyncRecord(user.id);
    const wsCtx = getWorkspaceContext(syncRec.state, body?.workspace || parsedUrl.searchParams.get('workspace'));
    if (wsCtx.error) {
      sendAgentJson(res, 404, { error: wsCtx.error, tabs: wsCtx.availableTabs });
      return true;
    }

    const activeSym = normalizeSymbol(wsCtx.chart.symbol);
    const reqSym = normalizeSymbol(body?.symbol || parsedUrl.searchParams.get('symbol') || '');
    let targetSym = reqSym || activeSym;
    let bucketList =
      targetSym === activeSym
        ? wsCtx.drawings
        : [...(wsCtx.symVault.bySymbol[targetSym]?.drawings || [])];
    let idx = bucketList.findIndex((d) => d?.id === drawingId);

    if (idx < 0 && !reqSym) {
      for (const [symKey, doc] of Object.entries(wsCtx.symVault.bySymbol)) {
        const hit = (doc?.drawings || []).findIndex((d) => d?.id === drawingId);
        if (hit >= 0) {
          targetSym = symKey;
          bucketList = [...doc.drawings];
          idx = hit;
          break;
        }
      }
    }

    if (idx < 0) {
      sendAgentJson(res, 404, { error: `未找到绘图 ${drawingId}` });
      return true;
    }

    const cur = { ...bucketList[idx] };
    if (Array.isArray(body?.anchors) && body.anchors.length > 0) {
      const nextAnchors = normalizeAnchors({ anchors: body.anchors });
      if (nextAnchors.length === 0) {
        sendAgentJson(res, 400, { error: 'anchors 无效' });
        return true;
      }
      cur.anchors = nextAnchors;
    }
    if (typeof body?.visible === 'boolean') cur.visible = body.visible;
    if (typeof body?.locked === 'boolean') cur.locked = body.locked;

    const nextStyle = { ...(cur.style || {}) };
    if (typeof body?.lineColor === 'string' && body.lineColor.trim()) nextStyle.lineColor = body.lineColor.trim();
    if (typeof body?.fillColor === 'string' && body.fillColor.trim()) nextStyle.fillColor = body.fillColor.trim();
    if (typeof body?.lineWidth === 'number' && Number.isFinite(body.lineWidth)) nextStyle.lineWidth = body.lineWidth;
    if (typeof body?.lineStyle === 'string' && ['solid', 'dashed', 'dotted'].includes(body.lineStyle)) {
      nextStyle.lineStyle = body.lineStyle;
    }
    if (body?.style && typeof body.style === 'object') {
      Object.assign(nextStyle, body.style);
    }
    cur.style = nextStyle;

    const hasTextColorInput =
      body?.textColor !== undefined ||
      (body?.text && typeof body.text === 'object' && body.text.color !== undefined);
    const rawTextColorVal =
      body?.textColor !== undefined
        ? body.textColor
        : body?.text && typeof body.text === 'object'
          ? body.text.color
          : undefined;

    if (typeof body?.label === 'string' || typeof body?.text === 'string') {
      const textVal = typeof body?.label === 'string' ? body.label : body.text;
      if (textVal === '') {
        delete cur.text;
      } else {
        const nextText = {
          ...(cur.text || {}),
          value: textVal,
          size: cur.text?.size || 'md',
          place: cur.text?.place || 'middle',
          side: cur.text?.side || 'middle',
        };
        if (hasTextColorInput) {
          const resolved = resolveExplicitTextColor(
            rawTextColorVal === null ? '' : String(rawTextColorVal),
            undefined
          );
          if (resolved) nextText.color = resolved;
          else delete nextText.color;
        }
        cur.text = nextText;
      }
    } else if (hasTextColorInput && cur.text) {
      const nextText = { ...cur.text };
      const resolved = resolveExplicitTextColor(
        rawTextColorVal === null ? '' : String(rawTextColorVal),
        undefined
      );
      if (resolved) nextText.color = resolved;
      else delete nextText.color;
      cur.text = nextText;
    }

    if (body?.showOn !== undefined) {
      const showOnRes = normalizeShowOn(body.showOn);
      if (showOnRes.error) {
        sendAgentJson(res, 400, { error: showOnRes.error });
        return true;
      }
      if (showOnRes.value) {
        cur.showOn = showOnRes.value;
      } else {
        delete cur.showOn;
      }
    }

    bucketList[idx] = cur;
    if (targetSym === activeSym) {
      wsCtx.drawings = bucketList;
    } else {
      const prevGroups = wsCtx.symVault.bySymbol[targetSym]?.groups || null;
      wsCtx.symVault.bySymbol[targetSym] = wrapDrawingsDoc(bucketList, prevGroups);
    }

    saveWorkspaceContext(syncRec.state, wsCtx);
    const deviceId = wsCtx.isTargetingActiveTab ? 'agent-mcp' : 'agent-mcp-bg';
    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId });
    sendAgentJson(res, 200, {
      ok: true,
      revision: committed.revision,
      workspaceId: wsCtx.targetTabId,
      symbol: targetSym,
      drawing: cur,
    });
    return true;
  }

  // 5. DELETE /api/agent/drawings (or /api/agent/drawings/:id)
  if (
    (pathname === '/api/agent/drawings' || pathname.startsWith('/api/agent/drawings/')) &&
    req.method === 'DELETE'
  ) {
    const pathId = pathname.startsWith('/api/agent/drawings/')
      ? decodeURIComponent(pathname.slice('/api/agent/drawings/'.length)).trim()
      : '';
    let body = {};
    try {
      body = await readJsonBody(req, 256 * 1024);
    } catch {
      body = {};
    }
    const clearAll = Boolean(body?.all) || parsedUrl.searchParams.get('all') === '1';
    const ids = new Set(
      [
        ...(Array.isArray(body?.ids) ? body.ids : []),
        ...(pathId ? [pathId] : []),
        ...(parsedUrl.searchParams.get('id') ? [parsedUrl.searchParams.get('id')] : []),
      ].filter((x) => typeof x === 'string' && x)
    );

    if (!clearAll && ids.size === 0) {
      sendAgentJson(res, 400, { error: '请提供要删除的 ids 或传入 all: true' });
      return true;
    }

    const syncRec = readUserSyncRecord(user.id);
    const wsCtx = getWorkspaceContext(syncRec.state, body?.workspace || parsedUrl.searchParams.get('workspace'));
    if (wsCtx.error) {
      sendAgentJson(res, 404, { error: wsCtx.error, tabs: wsCtx.availableTabs });
      return true;
    }

    const activeSym = normalizeSymbol(wsCtx.chart.symbol);
    const reqSym = normalizeSymbol(body?.symbol || parsedUrl.searchParams.get('symbol') || '');
    const targetSym = reqSym || activeSym;
    let removedCount = 0;
    let remainingDrawings = 0;

    if (clearAll) {
      if (targetSym === activeSym) {
        removedCount = wsCtx.drawings.length;
        wsCtx.drawings = [];
        wsCtx.drawingsGroups = null;
        remainingDrawings = 0;
      } else {
        const curDoc = wsCtx.symVault.bySymbol[targetSym];
        removedCount = curDoc?.drawings?.length || 0;
        wsCtx.symVault.bySymbol[targetSym] = wrapDrawingsDoc([], null);
        remainingDrawings = 0;
      }
    } else if (reqSym) {
      if (targetSym === activeSym) {
        const before = wsCtx.drawings.length;
        wsCtx.drawings = wsCtx.drawings.filter((d) => !ids.has(d?.id));
        removedCount = before - wsCtx.drawings.length;
        remainingDrawings = wsCtx.drawings.length;
      } else {
        const curDoc = wsCtx.symVault.bySymbol[targetSym];
        const prevList = curDoc?.drawings || [];
        const nextList = prevList.filter((d) => !ids.has(d?.id));
        removedCount = prevList.length - nextList.length;
        wsCtx.symVault.bySymbol[targetSym] = wrapDrawingsDoc(nextList, curDoc?.groups || null);
        remainingDrawings = nextList.length;
      }
    } else {
      const before = wsCtx.drawings.length;
      wsCtx.drawings = wsCtx.drawings.filter((d) => !ids.has(d?.id));
      removedCount += before - wsCtx.drawings.length;
      for (const [symKey, curDoc] of Object.entries(wsCtx.symVault.bySymbol)) {
        if (symKey === activeSym || !curDoc?.drawings?.length) continue;
        const nextList = curDoc.drawings.filter((d) => !ids.has(d?.id));
        if (nextList.length !== curDoc.drawings.length) {
          removedCount += curDoc.drawings.length - nextList.length;
          wsCtx.symVault.bySymbol[symKey] = wrapDrawingsDoc(nextList, curDoc.groups || null);
        }
      }
      remainingDrawings = wsCtx.drawings.length;
    }

    saveWorkspaceContext(syncRec.state, wsCtx);
    const deviceId = wsCtx.isTargetingActiveTab ? 'agent-mcp' : 'agent-mcp-bg';
    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId });
    sendAgentJson(res, 200, {
      ok: true,
      revision: committed.revision,
      workspaceId: wsCtx.targetTabId,
      symbol: targetSym,
      removedCount,
      remainingDrawings,
    });
    return true;
  }

  // 6. Alerts endpoints (/api/agent/alerts)
  if (pathname === '/api/agent/alerts' && req.method === 'GET') {
    const syncRec = readUserSyncRecord(user.id);
    const storage = syncRec.state.storage || {};
    const parsed = parseJsonSafe(storage['gzchart-alerts-v1'], { alerts: [], logs: [] });
    sendAgentJson(res, 200, {
      ok: true,
      revision: syncRec.revision,
      alerts: Array.isArray(parsed?.alerts) ? parsed.alerts : [],
    });
    return true;
  }

  if (pathname === '/api/agent/alerts' && req.method === 'POST') {
    const body = await readJsonBody(req, 128 * 1024);
    const validConditions = new Set(['crossing', 'crossing_up', 'crossing_down', 'greater_than', 'less_than']);
    const symbol = normalizeSymbol(body?.symbol);
    const targetPrice = Number(body?.targetPrice);
    const condition = validConditions.has(body?.condition) ? body.condition : 'crossing';
    if (!symbol) {
      sendAgentJson(res, 400, { error: '缺少品种 symbol' });
      return true;
    }
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      sendAgentJson(res, 400, { error: 'targetPrice 必须大于 0' });
      return true;
    }

    const display = symbol.includes(':') ? symbol.split(':', 2)[1] : symbol;
    const alertObj = {
      id: makeId('alt'),
      symbol,
      display,
      condition,
      targetPrice,
      frequency: body?.frequency === 'every_time' ? 'every_time' : 'once',
      status: 'active',
      name: typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : `${display} ${condition} ${targetPrice}`,
      message: typeof body?.message === 'string' && body.message.trim() ? body.message.trim() : undefined,
      sound: body?.sound !== false,
      notifyBrowser: Boolean(body?.notifyBrowser),
      notifyWechat: body?.notifyWechat !== false,
      createdAt: Date.now(),
    };

    const syncRec = readUserSyncRecord(user.id);
    const storage = syncRec.state.storage || (syncRec.state.storage = {});
    const parsed = parseJsonSafe(storage['gzchart-alerts-v1'], { alerts: [], logs: [] });
    const nextAlerts = [alertObj, ...(Array.isArray(parsed?.alerts) ? parsed.alerts : [])];
    storage['gzchart-alerts-v1'] = JSON.stringify({
      alerts: nextAlerts,
      logs: Array.isArray(parsed?.logs) ? parsed.logs : [],
    });

    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId: 'agent-mcp' });
    sendAgentJson(res, 200, {
      ok: true,
      revision: committed.revision,
      alert: alertObj,
      totalAlerts: nextAlerts.length,
    });
    return true;
  }

  if (pathname.startsWith('/api/agent/alerts/') && req.method === 'DELETE') {
    const alertId = decodeURIComponent(pathname.slice('/api/agent/alerts/'.length)).trim();
    const syncRec = readUserSyncRecord(user.id);
    const storage = syncRec.state.storage || (syncRec.state.storage = {});
    const parsed = parseJsonSafe(storage['gzchart-alerts-v1'], { alerts: [], logs: [] });
    const prev = Array.isArray(parsed?.alerts) ? parsed.alerts : [];
    const next = prev.filter((a) => a?.id !== alertId);
    if (next.length === prev.length) {
      sendAgentJson(res, 404, { error: `未找到警报 ${alertId}` });
      return true;
    }
    storage['gzchart-alerts-v1'] = JSON.stringify({
      alerts: next,
      logs: Array.isArray(parsed?.logs) ? parsed.logs : [],
    });
    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId: 'agent-mcp' });
    sendAgentJson(res, 200, { ok: true, revision: committed.revision, totalAlerts: next.length });
    return true;
  }

  // 6B. Direct Agent WeChat notification endpoint (POST /api/agent/notify/wechat)
  if (pathname === '/api/agent/notify/wechat' && req.method === 'POST') {
    const body = await readJsonBody(req, 64 * 1024);
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!title) {
      sendAgentJson(res, 400, { error: '缺少必填字段 title' });
      return true;
    }
    if (!message) {
      sendAgentJson(res, 400, { error: '缺少必填字段 message' });
      return true;
    }

    const syncRec = readUserSyncRecord(user.id);
    const wsCtx = getWorkspaceContext(syncRec.state);
    const symbol = normalizeSymbol(body?.symbol || wsCtx.chart.symbol);
    const timeframe =
      typeof body?.timeframe === 'string' && body.timeframe.trim() ? body.timeframe.trim() : undefined;
    const snap = loadPaperState(wsCtx.storage);
    const rawPrice = body?.price;
    const priceText =
      rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== ''
        ? String(rawPrice).trim()
        : snap.lastMarkPriceBySymbol[symbol] > 0
          ? String(snap.lastMarkPriceBySymbol[symbol])
          : '-';

    const pushRes = await sendAgentWechatCard(
      {
        user,
        symbol,
        timeframe,
        title,
        priceText,
        message,
        label: `Agent直推 ${symbol || title}`,
        enforceRateLimit: true,
      },
      helpers
    );

    sendAgentJson(res, pushRes.status || (pushRes.ok ? 200 : 500), {
      ok: Boolean(pushRes.ok),
      wechatNotified: Boolean(pushRes.wechatNotified),
      ...(pushRes.deduplicated ? { deduplicated: true, message: pushRes.message } : {}),
      ...(pushRes.url ? { url: pushRes.url, sent: pushRes.sent, total: pushRes.total } : {}),
      symbol,
      ...(timeframe ? { timeframe } : {}),
      title: clipText(title, 80),
      price: priceText,
      ...(pushRes.error ? { error: pushRes.error } : {}),
    });
    return true;
  }

  // 7. Paper trading endpoints (/api/agent/paper*)
  if (pathname === '/api/agent/paper' && req.method === 'GET') {
    const syncRec = readUserSyncRecord(user.id);
    const storage = syncRec.state.storage || {};
    const snap = loadPaperState(storage);
    const metrics = computePaperMetrics(snap);
    sendAgentJson(res, 200, {
      ok: true,
      revision: syncRec.revision,
      account: {
        config: snap.config,
        balance: snap.balance,
        equity: metrics.equity,
        unrealizedPnl: metrics.unrealizedPnl,
        usedMargin: metrics.usedMargin,
        freeMargin: metrics.freeMargin,
        marginLevelPct: metrics.marginLevelPct,
        positions: snap.positions,
        pendingOrders: snap.pendingOrders,
        recentClosedTrades: snap.closedTrades.slice(-20).reverse(),
      },
    });
    return true;
  }

  if (pathname === '/api/agent/paper/order' && req.method === 'POST') {
    const body = await readJsonBody(req, 128 * 1024);
    const fetchedPrices = new Map();
    const getCachedLatestPrice = async (sym) => {
      if (fetchedPrices.has(sym)) return fetchedPrices.get(sym);
      const val =
        typeof helpers.fetchLatestPrice === 'function'
          ? await helpers.fetchLatestPrice(sym).catch(() => undefined)
          : undefined;
      fetchedPrices.set(sym, val);
      return val;
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const syncRec = readUserSyncRecord(user.id);
      const wsCtx = getWorkspaceContext(syncRec.state);
      const symbol = normalizeSymbol(body?.symbol || wsCtx.chart.symbol);
      const side = body?.side === 'short' ? 'short' : body?.side === 'long' ? 'long' : null;
      if (!symbol || !side) {
        sendAgentJson(res, 400, { error: '请提供有效 symbol 与 side ("long" | "short")' });
        return true;
      }

      const snap = loadPaperState(wsCtx.storage);
      const metrics = computePaperMetrics(snap);
      const sl = typeof body?.sl === 'number' && Number.isFinite(body.sl) ? body.sl : undefined;
      const tp = typeof body?.tp === 'number' && Number.isFinite(body.tp) ? body.tp : undefined;

      let marketPrice =
        typeof body?.currentPrice === 'number' && body.currentPrice > 0
          ? body.currentPrice
          : snap.lastMarkPriceBySymbol[symbol];
      if (!marketPrice || marketPrice <= 0) {
        marketPrice = await getCachedLatestPrice(symbol);
      }

      const isPending = body?.orderType === 'pending' || body?.orderType === 'limit' || body?.orderType === 'stop';
      if (isPending) {
        const triggerPrice = Number(body?.price);
        if (!Number.isFinite(triggerPrice) || triggerPrice <= 0) {
          sendAgentJson(res, 400, { error: '条件挂单必须提供有效的 trigger price' });
          return true;
        }
        const slTpErr = validatePaperSlTp(side, triggerPrice, sl, tp);
        if (slTpErr) {
          sendAgentJson(res, 400, { error: slTpErr });
          return true;
        }
        const refCurr = marketPrice && marketPrice > 0 ? marketPrice : triggerPrice;
        const qty =
          typeof body?.qty === 'number' && body.qty > 0
            ? round4(body.qty)
            : body?.riskPct > 0 && sl !== undefined && Math.abs(triggerPrice - sl) > 0
              ? round4((metrics.equity * (body.riskPct / 100)) / Math.abs(triggerPrice - sl))
              : snap.config.defaultQty;
        if (!Number.isFinite(qty) || qty <= 0) {
          sendAgentJson(res, 400, { error: '下单数量无效' });
          return true;
        }
        const requiredMargin = (qty * triggerPrice) / metrics.leverage;
        if (requiredMargin > metrics.freeMargin + 1e-6) {
          sendAgentJson(res, 400, {
            error: `保证金不足：需要 $${requiredMargin.toFixed(2)}，可用 $${Math.max(0, metrics.freeMargin).toFixed(2)}`,
          });
          return true;
        }
        const orderType =
          side === 'long'
            ? triggerPrice <= refCurr
              ? 'limit'
              : 'stop'
            : triggerPrice >= refCurr
              ? 'limit'
              : 'stop';
        const order = {
          id: makeId('pord'),
          symbol,
          side,
          orderType,
          price: triggerPrice,
          qty,
          sl,
          tp,
          createdAt: Date.now(),
          note: typeof body?.note === 'string' ? body.note : 'Agent 下单',
        };
        snap.pendingOrders.push(order);
        if (refCurr > 0) snap.lastMarkPriceBySymbol[symbol] = refCurr;
        wsCtx.storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
        let committed;
        try {
          committed = commitUserSyncState(user.id, syncRec.state, {
            deviceId: 'agent-mcp',
            expectedRevision: syncRec.revision,
          });
        } catch (err) {
          if (err?.code === 'SYNC_CONFLICT' && attempt < 2) continue;
          if (err?.code === 'SYNC_CONFLICT') {
            sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
            return true;
          }
          throw err;
        }
        let wechatMeta = {};
        if (body?.notifyWechat === true) {
          const msgParts = [
            `类型: ${orderType.toUpperCase()} 条件挂单`,
            `数量: ${qty}`,
            `SL: ${sl ?? '未设'} | TP: ${tp ?? '未设'}`,
            order.note ? `备注: ${order.note}` : '',
          ].filter(Boolean);
          wechatMeta = await trySendPaperWechatNotice(
            user,
            {
              symbol,
              timeframe: wsCtx.chart.timeframe,
              title: side === 'long' ? '模拟挂单 · 多单已挂' : '模拟挂单 · 空单已挂',
              priceText: String(triggerPrice),
              message: msgParts.join(' | '),
            },
            helpers
          );
        }
        sendAgentJson(res, 200, { ok: true, revision: committed.revision, order, ...wechatMeta });
        return true;
      }

      const basePrice = typeof body?.price === 'number' && body.price > 0 ? body.price : marketPrice;
      if (!basePrice || !Number.isFinite(basePrice) || basePrice <= 0) {
        sendAgentJson(res, 400, { error: `无法获取 ${symbol} 当前市价，请显式传入 price` });
        return true;
      }
      const execPrice = applyPaperSlippage(basePrice, side === 'long' ? 'buy' : 'sell', snap.config.slippageBps);
      const slTpErr = validatePaperSlTp(side, execPrice, sl, tp);
      if (slTpErr) {
        sendAgentJson(res, 400, { error: slTpErr });
        return true;
      }
      const qty =
        typeof body?.qty === 'number' && body.qty > 0
          ? round4(body.qty)
          : body?.riskPct > 0 && sl !== undefined && Math.abs(execPrice - sl) > 0
            ? round4((metrics.equity * (body.riskPct / 100)) / Math.abs(execPrice - sl))
            : snap.config.defaultQty;
      if (!Number.isFinite(qty) || qty <= 0) {
        sendAgentJson(res, 400, { error: '下单数量无效' });
        return true;
      }
      const requiredMargin = (qty * execPrice) / metrics.leverage;
      if (requiredMargin > metrics.freeMargin + 1e-6) {
        sendAgentJson(res, 400, {
          error: `保证金不足：需要 $${requiredMargin.toFixed(2)}，可用 $${Math.max(0, metrics.freeMargin).toFixed(2)}`,
        });
        return true;
      }
      const entryFee = execPrice * qty * (metrics.feeRate / 100);
      const initialRisk = sl !== undefined ? Math.abs(execPrice - sl) * qty : undefined;
      snap.balance -= entryFee;
      const nowTime = Date.now();
      const pos = {
        id: makeId('ppos'),
        symbol,
        side,
        qty,
        originalQty: qty,
        entryPrice: execPrice,
        entryTime: nowTime,
        sl,
        tp,
        initialRisk,
        originalInitialRisk: initialRisk,
        entryFee,
        barsHeld: 0,
        note: typeof body?.note === 'string' ? body.note : 'Agent 市价下单',
      };
      snap.positions.push(pos);
      snap.lastMarkPriceBySymbol[symbol] = basePrice;
      snap.lastBarTimeBySymbol[symbol] = Math.max(snap.lastBarTimeBySymbol[symbol] || 0, nowTime);
      wsCtx.storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
      let committed;
      try {
        committed = commitUserSyncState(user.id, syncRec.state, {
          deviceId: 'agent-mcp',
          expectedRevision: syncRec.revision,
        });
      } catch (err) {
        if (err?.code === 'SYNC_CONFLICT' && attempt < 2) continue;
        if (err?.code === 'SYNC_CONFLICT') {
          sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
          return true;
        }
        throw err;
      }
      let wechatMeta = {};
      if (body?.notifyWechat === true) {
        const msgParts = [
          `成交价: ${execPrice}`,
          `数量: ${qty}`,
          `SL: ${sl ?? '未设'} | TP: ${tp ?? '未设'}`,
          pos.note ? `备注: ${pos.note}` : '',
        ].filter(Boolean);
        wechatMeta = await trySendPaperWechatNotice(
          user,
          {
            symbol,
            timeframe: wsCtx.chart.timeframe,
            title: side === 'long' ? '模拟开仓 · 多单成交' : '模拟开仓 · 空单成交',
            priceText: String(execPrice),
            message: msgParts.join(' | '),
          },
          helpers
        );
      }
      sendAgentJson(res, 200, { ok: true, revision: committed.revision, position: pos, ...wechatMeta });
      return true;
    }
    sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
    return true;
  }

  if (pathname.startsWith('/api/agent/paper/position/') && req.method === 'PATCH') {
    const posId = decodeURIComponent(pathname.slice('/api/agent/paper/position/'.length)).trim();
    const body = await readJsonBody(req, 64 * 1024);
    const fetchedPrices = new Map();
    const getCachedLatestPrice = async (sym) => {
      if (fetchedPrices.has(sym)) return fetchedPrices.get(sym);
      const val =
        typeof helpers.fetchLatestPrice === 'function'
          ? await helpers.fetchLatestPrice(sym).catch(() => undefined)
          : undefined;
      fetchedPrices.set(sym, val);
      return val;
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const syncRec = readUserSyncRecord(user.id);
      const wsCtx = getWorkspaceContext(syncRec.state);
      const storage = wsCtx.storage;
      const snap = loadPaperState(storage);
      const idx = snap.positions.findIndex((p) => p.id === posId);
      if (idx < 0) {
        sendAgentJson(res, 404, { error: `未找到持仓 ${posId}` });
        return true;
      }

      const pos = { ...snap.positions[idx] };
      const sym = normalizeSymbol(pos.symbol);
      let mark = snap.lastMarkPriceBySymbol[sym];
      if (!mark || mark <= 0) {
        mark = await getCachedLatestPrice(sym);
      }
      const refPrice = mark && mark > 0 ? mark : pos.entryPrice;

      if (body?.breakeven) {
        const inProfit = pos.side === 'long' ? refPrice > pos.entryPrice : refPrice < pos.entryPrice;
        if (!inProfit) {
          sendAgentJson(res, 400, { error: '当前持仓未处于浮盈状态，无法移至保本' });
          return true;
        }
        pos.sl = pos.entryPrice;
      } else {
        const nextSl = body?.sl === null ? undefined : typeof body?.sl === 'number' ? body.sl : pos.sl;
        const nextTp = body?.tp === null ? undefined : typeof body?.tp === 'number' ? body.tp : pos.tp;
        const err = validatePaperSlTp(pos.side, refPrice, nextSl, nextTp);
        if (err) {
          sendAgentJson(res, 400, { error: err });
          return true;
        }
        pos.sl = nextSl;
        pos.tp = nextTp;
      }

      snap.positions[idx] = pos;
      storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
      let committed;
      try {
        committed = commitUserSyncState(user.id, syncRec.state, {
          deviceId: 'agent-mcp',
          expectedRevision: syncRec.revision,
        });
      } catch (err) {
        if (err?.code === 'SYNC_CONFLICT' && attempt < 2) continue;
        if (err?.code === 'SYNC_CONFLICT') {
          sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
          return true;
        }
        throw err;
      }
      let wechatMeta = {};
      if (body?.notifyWechat === true) {
        wechatMeta = await trySendPaperWechatNotice(
          user,
          {
            symbol: sym,
            timeframe: wsCtx.chart.timeframe,
            title: body?.breakeven ? '仓位风控 · 已移至保本' : '仓位风控 · 已更新止盈止损',
            priceText: String(refPrice),
            message: `${pos.side === 'long' ? '多单' : '空单'} 开仓 ${pos.entryPrice} | 新 SL: ${pos.sl ?? '未设'} | 新 TP: ${pos.tp ?? '未设'}`,
          },
          helpers
        );
      }
      sendAgentJson(res, 200, { ok: true, revision: committed.revision, position: pos, ...wechatMeta });
      return true;
    }
    sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
    return true;
  }

  if (pathname === '/api/agent/paper/close' && req.method === 'POST') {
    const body = await readJsonBody(req, 64 * 1024);
    const fetchedPrices = new Map();
    const getCachedLatestPrice = async (sym) => {
      if (fetchedPrices.has(sym)) return fetchedPrices.get(sym);
      const val =
        typeof helpers.fetchLatestPrice === 'function'
          ? await helpers.fetchLatestPrice(sym).catch(() => undefined)
          : undefined;
      fetchedPrices.set(sym, val);
      return val;
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const syncRec = readUserSyncRecord(user.id);
      const wsCtx = getWorkspaceContext(syncRec.state);
      const storage = wsCtx.storage;
      const snap = loadPaperState(storage);
      const feeRate = Number(snap.config.feeRatePct) || 0;
      const nowTime = Date.now();

      const settlePosition = async (pos, reason, explicitPrice, partialQty) => {
        const sym = normalizeSymbol(pos.symbol);
        let rawPrice = explicitPrice ?? snap.lastMarkPriceBySymbol[sym];
        if (!rawPrice || rawPrice <= 0) {
          rawPrice = await getCachedLatestPrice(sym);
        }
        const exitBase = rawPrice && rawPrice > 0 ? rawPrice : pos.entryPrice;
        const execPrice = applyPaperSlippage(
          exitBase,
          pos.side === 'long' ? 'sell' : 'buy',
          snap.config.slippageBps
        );

        const closeQty =
          partialQty && partialQty > 0 && partialQty < pos.qty - 1e-8 ? round4(partialQty) : pos.qty;
        const isPartial = closeQty < pos.qty - 1e-8;
        const ratio = closeQty / pos.qty;
        const usedEntryFee = pos.entryFee * ratio;
        const diff = pos.side === 'long' ? execPrice - pos.entryPrice : pos.entryPrice - execPrice;
        const grossPnl = diff * closeQty;
        const exitFee = execPrice * closeQty * (feeRate / 100);
        const totalFee = usedEntryFee + exitFee;
        const netPnl = grossPnl - totalFee;
        snap.balance += grossPnl - exitFee;
        const notional = pos.entryPrice * closeQty;
        const closedRisk = pos.initialRisk !== undefined ? pos.initialRisk * ratio : undefined;
        const trade = {
          id: makeId('ptrd'),
          positionId: pos.id,
          symbol: pos.symbol,
          side: pos.side,
          qty: closeQty,
          entryPrice: pos.entryPrice,
          exitPrice: execPrice,
          entryTime: pos.entryTime,
          exitTime: nowTime,
          sl: pos.sl,
          tp: pos.tp,
          initialRisk: closedRisk,
          grossPnl,
          fee: totalFee,
          netPnl,
          returnPct: notional > 0 ? (netPnl / notional) * 100 : 0,
          rMultiple: closedRisk && closedRisk > 0 ? netPnl / closedRisk : null,
          barsHeld: pos.barsHeld || 0,
          exitReason: isPartial ? 'Partial' : reason,
          balanceAfter: snap.balance,
        };
        snap.closedTrades.push(trade);
        return { trade, isPartial, remainQty: round4(pos.qty - closeQty), usedEntryFee, closedRisk };
      };

      if (body?.closeAll) {
        const symFilter = body?.symbol ? normalizeSymbol(body.symbol) : null;
        const remaining = [];
        const closed = [];
        for (const pos of snap.positions) {
          if (symFilter && normalizeSymbol(pos.symbol) !== symFilter) {
            remaining.push(pos);
            continue;
          }
          const resSettle = await settlePosition(pos, 'CloseAll', body?.price, null);
          closed.push(resSettle.trade);
        }
        snap.positions = remaining;
        storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
        let committed;
        try {
          committed = commitUserSyncState(user.id, syncRec.state, {
            deviceId: 'agent-mcp',
            expectedRevision: syncRec.revision,
          });
        } catch (err) {
          if (err?.code === 'SYNC_CONFLICT' && attempt < 2) continue;
          if (err?.code === 'SYNC_CONFLICT') {
            sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
            return true;
          }
          throw err;
        }
        let wechatMeta = {};
        if (body?.notifyWechat === true) {
          if (closed.length === 0) {
            wechatMeta = { wechatNotified: false, wechatError: '无符合条件的持仓可平' };
          } else {
            const totalNetPnl = closed.reduce((acc, t) => acc + (Number(t.netPnl) || 0), 0);
            const pnlText = `${totalNetPnl >= 0 ? '+' : ''}$${totalNetPnl.toFixed(2)}`;
            wechatMeta = await trySendPaperWechatNotice(
              user,
              {
                symbol: symFilter || closed[0].symbol,
                timeframe: wsCtx.chart.timeframe,
                title: '模拟一键全平 · 已实现盈亏',
                priceText: String(closed[0].exitPrice),
                message: `平仓笔数: ${closed.length} | 总净盈亏: ${pnlText} | 账户余额: $${snap.balance.toFixed(2)}`,
              },
              helpers
            );
          }
        }
        sendAgentJson(res, 200, {
          ok: true,
          revision: committed.revision,
          closedCount: closed.length,
          closed,
          ...wechatMeta,
        });
        return true;
      }

      const posId = String(body?.positionId || '').trim();
      const idx = snap.positions.findIndex((p) => p.id === posId);
      if (idx < 0) {
        sendAgentJson(res, 404, { error: `未找到持仓 ${posId}` });
        return true;
      }
      const targetPos = snap.positions[idx];
      const reqQty = typeof body?.qty === 'number' && body.qty > 0 ? body.qty : null;
      const settled = await settlePosition(targetPos, 'Manual', body?.price, reqQty);
      if (settled.isPartial) {
        snap.positions[idx] = {
          ...targetPos,
          qty: settled.remainQty,
          originalQty: targetPos.originalQty ?? targetPos.qty,
          entryFee: Math.max(0, targetPos.entryFee - settled.usedEntryFee),
          initialRisk:
            targetPos.initialRisk !== undefined
              ? Math.max(0, targetPos.initialRisk - (settled.closedRisk ?? 0))
              : undefined,
        };
      } else {
        snap.positions = snap.positions.filter((p) => p.id !== posId);
      }
      storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
      let committed;
      try {
        committed = commitUserSyncState(user.id, syncRec.state, {
          deviceId: 'agent-mcp',
          expectedRevision: syncRec.revision,
        });
      } catch (err) {
        if (err?.code === 'SYNC_CONFLICT' && attempt < 2) continue;
        if (err?.code === 'SYNC_CONFLICT') {
          sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
          return true;
        }
        throw err;
      }
      let wechatMeta = {};
      if (body?.notifyWechat === true) {
        const t = settled.trade;
        const pnlText = `${t.netPnl >= 0 ? '+' : ''}$${t.netPnl.toFixed(2)}`;
        wechatMeta = await trySendPaperWechatNotice(
          user,
          {
            symbol: t.symbol,
            timeframe: wsCtx.chart.timeframe,
            title: settled.isPartial ? '模拟减仓 · 已实现盈亏' : '模拟平仓 · 已实现盈亏',
            priceText: String(t.exitPrice),
            message: `${t.side === 'long' ? '多单' : '空单'} 平仓价: ${t.exitPrice} | 数量: ${t.qty} | 净盈亏: ${pnlText} | 余额: $${snap.balance.toFixed(2)}`,
          },
          helpers
        );
      }
      sendAgentJson(res, 200, {
        ok: true,
        revision: committed.revision,
        trade: settled.trade,
        remainingPosition: settled.isPartial ? snap.positions[idx] : null,
        ...wechatMeta,
      });
      return true;
    }
    sendAgentJson(res, 409, { error: '云端同步并发冲突，请重试' });
    return true;
  }

  if (pathname.startsWith('/api/agent/paper/order/') && req.method === 'DELETE') {
    const orderId = decodeURIComponent(pathname.slice('/api/agent/paper/order/'.length)).trim();
    const syncRec = readUserSyncRecord(user.id);
    const storage = syncRec.state.storage || (syncRec.state.storage = {});
    const snap = loadPaperState(storage);
    const before = snap.pendingOrders.length;
    snap.pendingOrders = snap.pendingOrders.filter((o) => o.id !== orderId);
    if (snap.pendingOrders.length === before) {
      sendAgentJson(res, 404, { error: `未找到挂单 ${orderId}` });
      return true;
    }
    storage['gzchart-paper-broker-v1'] = JSON.stringify(snap);
    const committed = commitUserSyncState(user.id, syncRec.state, { deviceId: 'agent-mcp' });
    sendAgentJson(res, 200, { ok: true, revision: committed.revision, remainingOrders: snap.pendingOrders.length });
    return true;
  }

  sendAgentJson(res, 404, { error: 'Unknown agent endpoint' });
  return true;
}
