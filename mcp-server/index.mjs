#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE_URL = (process.env.GZCHART_URL || 'https://chart.154034.xyz').replace(/\/+$/, '');
const TOKEN = (process.env.GZCHART_TOKEN || '').trim();

function okResult(data) {
  return {
    content: [
      {
        type: 'text',
        text: typeof data === 'string' ? data : JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errResult(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: String(message || 'Unknown error') }],
  };
}

async function apiFetch(pathname, opts = {}) {
  const requireAuth = opts.requireAuth !== false;
  if (requireAuth) {
    if (!TOKEN) {
      throw new Error(
        '缺少 GZCHART_TOKEN 环境变量。请在 GZchart 网页左上角「账号菜单 → Agent API Token (MCP)」生成 Token 后填入 Antigravity mcp_config.json，并重载 MCP Server。'
      );
    }
    if (!/^[\x21-\x7E]+$/.test(TOKEN)) {
      throw new Error(
        '当前 GZCHART_TOKEN 包含非法字符、空白或中文占位符（仅支持 ASCII 可打印字符，例如 gzpat_...）。请在 GZchart 网页左上角「账号菜单 → Agent API Token (MCP)」生成真实 Token，替换 mcp_config.json 中的 GZCHART_TOKEN 后重启/重载 MCP Server。'
      );
    }
  }

  const headers = {
    Accept: 'application/json',
    ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    ...(requireAuth && TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
  };

  const url = `${BASE_URL}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg = json?.error || `HTTP ${res.status}`;
    throw new Error(`${opts.method || 'GET'} ${pathname} failed (${res.status}): ${msg}`);
  }
  return json;
}

const AnchorSchema = z.object({
  time: z.union([z.number(), z.string()]).describe('时间戳（Unix 毫秒、Unix 秒或 ISO 时间字符串）'),
  price: z.number().describe('价格坐标'),
});

const DrawingItemSchema = z.object({
  id: z.string().optional().describe('可选自定义绘图 ID；不填则自动生成'),
  type: z
    .enum([
      'trendline',
      'ray',
      'extendedline',
      'hline',
      'hray',
      'vline',
      'box',
      'parallelchannel',
      'fibretracement',
      'text',
      'pricelabel',
      'polyline',
      'position_long',
      'position_short',
    ])
    .describe(
      '图形类型：trendline(趋势线,2锚点), ray(射线,2), extendedline(延长线,2), hline(水平线,1或price), hray(水平射线,1), vline(垂直线,1), box(矩形/OB/FVG,2), parallelchannel(平行通道,3), fibretracement(斐波那契,2), text(文本,1), pricelabel(价格标注,1), polyline(多点折线/市场结构,>=2锚点), position_long(多头仓位,3或entryPrice/stopPrice/targetPrice), position_short(空头仓位,3或entryPrice/stopPrice/targetPrice)'
    ),
  anchors: z.array(AnchorSchema).optional().describe('锚点列表 [{ time, price }, ...]'),
  price: z.number().optional().describe('单价图形便捷字段（用于 hline / hray / pricelabel / text）'),
  time: z.union([z.number(), z.string()]).optional().describe('单点时间（用于 vline / text / hray）'),
  entryPrice: z.number().optional().describe('仓位框便捷字段：入场价'),
  stopPrice: z.number().optional().describe('仓位框便捷字段：止损价'),
  targetPrice: z.number().optional().describe('仓位框便捷字段：止盈价'),
  entryTime: z.union([z.number(), z.string()]).optional().describe('仓位框便捷字段：起点时间'),
  endTime: z.union([z.number(), z.string()]).optional().describe('仓位框便捷字段：右边界时间'),
  label: z.string().optional().describe('可选线条居中文字标签 / 文本标注内容'),
  textColor: z
    .string()
    .optional()
    .describe('文字标签颜色（十六进制如 #000000；不填或传 "auto" 时自动随网页深/浅主题反色）'),
  lineColor: z.string().optional().describe('线条颜色（十六进制，默认 #2962FF）'),
  fillColor: z.string().optional().describe('填充色（用于 box / parallelchannel，如 rgba(41, 98, 255, 0.2)）'),
  lineWidth: z.number().min(1).max(8).optional().describe('线宽 1-8，默认 2'),
  lineStyle: z.enum(['solid', 'dashed', 'dotted']).optional().describe('线型：solid / dashed / dotted'),
  showMidline: z.boolean().optional().describe('平行通道是否显示中线（默认 true）'),
  showOn: z
    .array(z.enum(['s', '1', '5', '15', '60', '240', 'D', 'W', 'M']))
    .optional()
    .describe('可选周期可见性过滤，如 ["240"] 仅在4H显示、["60"] 仅在1H显示、["60","240"] 在1H与4H显示；不填或传 [] 表示全周期显示'),
});

const server = new McpServer({
  name: 'gzchart-mcp',
  version: '1.0.0',
});

function wrap(handler) {
  return async (args) => {
    try {
      const result = await handler(args ?? {});
      return okResult(result);
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  };
}

// 1. State & Market tools
server.registerTool(
  'get_chart_state',
  {
    description:
      '获取当前 GZchart 工作区列表 (tabs) 与目标/活跃主图的品种、周期、画线数量、活跃警报数及虚拟模拟账户概览',
    inputSchema: {
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID；不填默认当前激活工作区'),
    },
  },
  wrap(async ({ workspace } = {}) => {
    const qs = workspace ? `?workspace=${encodeURIComponent(workspace)}` : '';
    return apiFetch(`/api/agent/state${qs}`);
  })
);

server.registerTool(
  'search_symbols',
  {
    description: '在 GZchart 真实数据源（Binance 合约/现货 + IC Markets cTrader）中检索品种代码',
    inputSchema: {
      query: z.string().default('').describe('搜索关键词（代码或名称，如 BTC、XAUUSD、USTEC、黄金）'),
      market: z
        .enum(['all', 'futures', 'spot', 'ctrader'])
        .optional()
        .describe('数据源筛选：all / futures / spot / ctrader'),
      limit: z.number().int().min(1).max(100).optional().describe('返回条数（默认 25）'),
    },
  },
  wrap(async ({ query = '', market = 'all', limit = 25 }) => {
    const qs = new URLSearchParams({
      q: query,
      market,
      limit: String(limit),
    });
    return apiFetch(`/api/market/search?${qs.toString()}`, { requireAuth: false });
  })
);

function parseEndTimeToSec(endTime) {
  if (typeof endTime === 'number' && Number.isFinite(endTime) && endTime > 0) {
    return endTime > 1e11 ? Math.floor(endTime / 1000) : Math.floor(endTime);
  }
  if (typeof endTime === 'string' && endTime.trim()) {
    const raw = endTime.trim();
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e11 ? Math.floor(asNum / 1000) : Math.floor(asNum);
    }
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.floor(ms / 1000);
    }
  }
  return null;
}

server.registerTool(
  'get_candles',
  {
    description:
      '获取指定品种和周期的精确 OHLCV K线数据与高低点摘要（单次最多 1500 根，支持 endTime 游标向前回溯），用于计算支撑阻力、趋势线锚点、FVG/OB 区间或斐波那契极值',
    inputSchema: {
      symbol: z.string().describe('完整品种代码，例如 BINANCE:BTCUSDT.P 或 ICMARKETS:XAUUSD'),
      timeframe: z
        .string()
        .default('15')
        .describe('周期：1 / 5 / 15 / 30 / 60 / 240 / D / W（也支持 3m / 2h / 8h 等自定义周期）'),
      count: z.number().int().min(10).max(1500).optional().describe('拉取 K 线数量（默认 120，最大 1500）'),
      endTime: z
        .union([z.number(), z.string()])
        .optional()
        .describe('可选截止时间游标（Unix 毫秒、Unix 秒或 ISO 时间字符串），拉取该时刻之前的 count 根 K 线'),
    },
  },
  wrap(async ({ symbol, timeframe = '15', count = 120, endTime }) => {
    const qs = new URLSearchParams({
      symbol,
      timeframe,
      count: String(count),
    });
    const toSec = parseEndTimeToSec(endTime);
    if (toSec !== null && toSec > 0) {
      qs.set('to', String(toSec));
    }
    const data = await apiFetch(`/api/market/candles?${qs.toString()}`, { requireAuth: false });
    const rawBars = Array.isArray(data?.bars) ? data.bars : [];
    let highBar = null;
    let lowBar = null;
    const bars = rawBars.map((b) => {
      if (!highBar || b.high > highBar.high) highBar = b;
      if (!lowBar || b.low < lowBar.low) lowBar = b;
      return {
        time: b.time,
        iso: new Date(b.time).toISOString(),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      };
    });
    return {
      symbol,
      timeframe,
      summary: {
        count: bars.length,
        firstTime: bars[0]?.time ?? null,
        firstIso: bars[0]?.iso ?? null,
        lastTime: bars.at(-1)?.time ?? null,
        lastIso: bars.at(-1)?.iso ?? null,
        lastClose: bars.at(-1)?.close ?? null,
        periodHigh: highBar ? { price: highBar.high, time: highBar.time, iso: new Date(highBar.time).toISOString() } : null,
        periodLow: lowBar ? { price: lowBar.low, time: lowBar.time, iso: new Date(lowBar.time).toISOString() } : null,
      },
      bars,
    };
  })
);

// 2. Drawing tools
server.registerTool(
  'list_drawings',
  {
    description: '查看指定工作区（默认活跃工作区）与指定品种上的全部已有绘图（包含手动绘图与 Agent 绘图）',
    inputSchema: {
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID'),
      symbol: z.string().optional().describe('可选品种代码（如 ICMARKETS:XAUUSD），可查看该品种隔离保存的绘图'),
    },
  },
  wrap(async ({ workspace, symbol } = {}) => {
    const qs = new URLSearchParams();
    if (workspace) qs.set('workspace', workspace);
    if (symbol) qs.set('symbol', symbol);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch(`/api/agent/drawings${suffix}`);
  })
);

server.registerTool(
  'add_drawings',
  {
    description:
      '向目标工作区（默认活跃工作区）主图批量添加结构化绘图并毫秒级推送到在线网页/桌面端渲染。指定 workspace 时仅更新该工作区而不打断用户当前正在浏览的标签页；传入不同 symbol/timeframe 时自动切换该工作区主图至目标品种并按品种独立隔离存储。',
    inputSchema: {
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID；强烈建议用于隔离受保护工作区'),
      symbol: z.string().optional().describe('目标品种（如 ICMARKETS:XAUUSD）；传入且不同时自动切过去画并按品种隔离保存'),
      timeframe: z.string().optional().describe('目标周期（如 15 / 60 / D）；可选'),
      replaceAll: z.boolean().optional().describe('是否先清空目标品种已有全部绘图再绘制（默认 false 追加）'),
      drawings: z.array(DrawingItemSchema).min(1).describe('待绘制的图形数组'),
    },
  },
  wrap(async (args) =>
    apiFetch('/api/agent/drawings', {
      method: 'POST',
      body: args,
    })
  )
);

server.registerTool(
  'update_drawing',
  {
    description: '修改指定工作区主图上指定 ID 绘图的锚点坐标、居中文字标签、文字颜色或颜色线型样式',
    inputSchema: {
      id: z.string().describe('要修改的绘图 ID（可从 list_drawings 获取）'),
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID'),
      symbol: z.string().optional().describe('可选目标品种（默认先查当前品种，找不到时自动检索该工作区其他品种）'),
      anchors: z.array(AnchorSchema).optional().describe('新的锚点数组'),
      label: z.string().optional().describe('新的居中文字标签（传空字符串可清除标签）'),
      textColor: z
        .string()
        .optional()
        .describe('文字标签颜色（十六进制如 #000000；传 "" 或 "auto" 恢复随网页主题自动反色）'),
      lineColor: z.string().optional().describe('新的线条颜色'),
      fillColor: z.string().optional().describe('新的填充颜色'),
      lineWidth: z.number().min(1).max(8).optional().describe('新的线宽'),
      lineStyle: z.enum(['solid', 'dashed', 'dotted']).optional().describe('新的线型'),
      visible: z.boolean().optional().describe('显示或隐藏'),
      locked: z.boolean().optional().describe('锁定或解锁'),
      showOn: z
        .array(z.enum(['s', '1', '5', '15', '60', '240', 'D', 'W', 'M']))
        .nullable()
        .optional()
        .describe('可选周期可见性过滤，如 ["240"] 仅在4H显示、["60"] 仅在1H显示、["5","15"] 在5m/15m显示；传 [] 或 null 恢复全周期显示'),
    },
  },
  wrap(async ({ id, ...patch }) =>
    apiFetch(`/api/agent/drawings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: patch,
    })
  )
);

server.registerTool(
  'delete_drawings',
  {
    description: '按 ID 列表删除目标工作区指定品种上的绘图，并立即推屏刷新',
    inputSchema: {
      ids: z.array(z.string()).min(1).describe('要删除的绘图 ID 列表'),
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID'),
      symbol: z.string().optional().describe('可选目标品种'),
    },
  },
  wrap(async ({ ids, workspace, symbol }) =>
    apiFetch('/api/agent/drawings', {
      method: 'DELETE',
      body: { ids, ...(workspace ? { workspace } : {}), ...(symbol ? { symbol } : {}) },
    })
  )
);

server.registerTool(
  'clear_drawings',
  {
    description: '清空目标工作区指定品种上的全部绘图（含手动绘图）并立即推屏刷新',
    inputSchema: {
      workspace: z.string().optional().describe('可选目标工作区名称（如 AI）或 ID'),
      symbol: z.string().optional().describe('可选目标品种（默认清空当前主图品种的绘图）'),
    },
  },
  wrap(async ({ workspace, symbol } = {}) =>
    apiFetch('/api/agent/drawings', {
      method: 'DELETE',
      body: { all: true, ...(workspace ? { workspace } : {}), ...(symbol ? { symbol } : {}) },
    })
  )
);

// 3. Alert tools
server.registerTool(
  'list_alerts',
  {
    description: '列出当前账号下配置的所有价格警报',
  },
  wrap(async () => apiFetch('/api/agent/alerts'))
);

server.registerTool(
  'create_alert',
  {
    description: '在指定品种的关键价位创建价格警报（同步触发服务端 24h 监控与微信推送）',
    inputSchema: {
      symbol: z.string().describe('品种代码，如 ICMARKETS:XAUUSD 或 BINANCE:BTCUSDT.P'),
      targetPrice: z.number().positive().describe('目标触发价格'),
      condition: z
        .enum(['crossing', 'crossing_up', 'crossing_down', 'greater_than', 'less_than'])
        .default('crossing')
        .describe('触发条件：crossing(穿过) / crossing_up(上穿) / crossing_down(下穿) / greater_than(高于) / less_than(低于)'),
      frequency: z.enum(['once', 'every_time']).optional().describe('触发频率：once(仅一次) / every_time(每次)'),
      name: z.string().optional().describe('警报名称'),
      message: z.string().optional().describe('触发附带备注'),
      notifyWechat: z.boolean().optional().describe('是否联动微信测试号推送（默认 true）'),
    },
  },
  wrap(async (args) =>
    apiFetch('/api/agent/alerts', {
      method: 'POST',
      body: args,
    })
  )
);

server.registerTool(
  'delete_alert',
  {
    description: '删除指定 ID 的价格警报',
    inputSchema: {
      id: z.string().describe('警报 ID'),
    },
  },
  wrap(async ({ id }) =>
    apiFetch(`/api/agent/alerts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  )
);

server.registerTool(
  'send_wechat_notice',
  {
    description:
      '不创建假价格警报，直接通过服务端微信测试号发送结构化行情/风控通知卡片（点击卡片直达对应品种与周期；自带 10 秒去重与每分钟 10 条防刷屏保护）',
    inputSchema: {
      symbol: z.string().optional().describe('可选品种代码（如 ICMARKETS:USTEC；默认回退当前主图品种）'),
      timeframe: z.string().optional().describe('可选周期（如 5 / 15 / 60；用于拼接微信跳转链接 &tf=）'),
      title: z.string().min(1).describe('通知标题/触发原因（如 "模拟开空成交"、"到达 1:1.5 移至保本"）'),
      price: z.union([z.number(), z.string()]).optional().describe('可选价格展示值（不填自动取标记价或 "-"）'),
      message: z.string().min(1).describe('通知正文备注（上限约 300 字，包含入场/止损/目标/逻辑说明）'),
    },
  },
  wrap(async (args) =>
    apiFetch('/api/agent/notify/wechat', {
      method: 'POST',
      body: args,
    })
  )
);

// 4. Live Paper Trading tools
server.registerTool(
  'get_paper_account',
  {
    description: '查询虚拟模拟交易账户余额、净值、保证金占用、杠杆、滑点、当前持仓与挂单明细',
  },
  wrap(async () => apiFetch('/api/agent/paper'))
);

server.registerTool(
  'place_paper_order',
  {
    description: '操纵虚拟模拟账户下单（支持市价直接成交与限价/突破条件挂单，自动执行杠杆与保证金校验）',
    inputSchema: {
      symbol: z.string().optional().describe('交易品种（默认当前主图品种）'),
      side: z.enum(['long', 'short']).describe('方向：long(做多) / short(做空)'),
      orderType: z.enum(['market', 'pending']).default('market').describe('下单类型：market(市价) / pending(条件挂单)'),
      price: z.number().positive().optional().describe('pending 挂单必填触发价；market 可选覆盖成交基准价'),
      qty: z.number().positive().optional().describe('下单数量（若未传且设了 riskPct 则按风险比例算）'),
      riskPct: z.number().positive().optional().describe('按账户净值风险比例 (%) 自动计算手数（需同时设 sl）'),
      sl: z.number().positive().optional().describe('止损价 (SL)'),
      tp: z.number().positive().optional().describe('止盈价 (TP)'),
      note: z.string().optional().describe('下单备注'),
      notifyWechat: z
        .boolean()
        .optional()
        .default(false)
        .describe('操作成功后是否自动推送微信通知卡片（默认 false；微信超时或未就绪绝不影响模拟盘成交）'),
    },
  },
  wrap(async (args) =>
    apiFetch('/api/agent/paper/order', {
      method: 'POST',
      body: args,
    })
  )
);

server.registerTool(
  'update_paper_position',
  {
    description: '修改虚拟模拟账户已有持仓的止损/止盈，或一键将止损移至开仓价保本 (breakeven)',
    inputSchema: {
      positionId: z.string().describe('持仓 ID'),
      sl: z.number().positive().nullable().optional().describe('新止损价（传 null 清除）'),
      tp: z.number().positive().nullable().optional().describe('新止盈价（传 null 清除）'),
      breakeven: z.boolean().optional().describe('设为 true 时将浮盈持仓的止损移至开仓价（保本）'),
      notifyWechat: z
        .boolean()
        .optional()
        .default(false)
        .describe('操作成功后是否自动推送微信通知卡片（默认 false；微信异常不影响持仓修改）'),
    },
  },
  wrap(async ({ positionId, ...patch }) =>
    apiFetch(`/api/agent/paper/position/${encodeURIComponent(positionId)}`, {
      method: 'PATCH',
      body: patch,
    })
  )
);

server.registerTool(
  'close_paper_position',
  {
    description: '平掉虚拟模拟账户指定持仓（支持部分减仓 qty），或一键全平 (closeAll: true)',
    inputSchema: {
      positionId: z.string().optional().describe('要平仓的持仓 ID（closeAll 为 true 时可省略）'),
      qty: z.number().positive().optional().describe('部分减仓数量；不传则全平该笔持仓'),
      closeAll: z.boolean().optional().describe('设为 true 时一键全平所有持仓（可配合 symbol 过滤）'),
      symbol: z.string().optional().describe('配合 closeAll 使用的品种过滤'),
      price: z.number().positive().optional().describe('可选指定平仓价格（默认自动读取最新市价）'),
      notifyWechat: z
        .boolean()
        .optional()
        .default(false)
        .describe('平仓成功后是否自动推送微信通知卡片（默认 false；微信异常不影响平仓成交）'),
    },
  },
  wrap(async (args) =>
    apiFetch('/api/agent/paper/close', {
      method: 'POST',
      body: args,
    })
  )
);

server.registerTool(
  'cancel_paper_order',
  {
    description: '撤销虚拟模拟账户中的指定条件挂单',
    inputSchema: {
      orderId: z.string().describe('挂单 ID'),
    },
  },
  wrap(async ({ orderId }) =>
    apiFetch(`/api/agent/paper/order/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
    })
  )
);

const transport = new StdioServerTransport();
await server.connect(transport);
