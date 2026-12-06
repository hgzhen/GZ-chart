# GZchart (`gzchart-local`) — 项目交接与运维指南

> 最后更新：2026-12-05（UTC+8） · 本地工作区：`e:\Work\agy` · GitHub 私有仓库：`git@github.com:hgzhen/GZ-chart.git`（`main`）

---

## 1. 线上入口与仓库信息

- **主站 HTTPS 地址**：`https://chart.154034.xyz/`（WebSocket：`wss://chart.154034.xyz/ws/market`）
  - **Cloudflare DNS**：`chart.154034.xyz -> A 95.135.208.37`（保持 **灰云「仅 DNS」**，由 Caddy 通过 TCP `443` TLS-ALPN-01 自动续期 Let's Encrypt 证书）。
  - **备用明文端口**：`http://95.135.208.37:8080/`。
- **同机独立临时静态站点**（[liver view.md](file:///E:/report/liver%20view.md)）：`https://liver.154034.xyz/`
  - 托管在 `/opt/liver3d:/srv/liver3d:ro`（仅由 `dmcharts-caddy` 提供静态文件服务，带 14 天定时清理脚本 `/opt/liver3d_cleanup.sh`）。
- **GitHub 仓库**：`git@github.com:hgzhen/GZ-chart.git`（本地已安装 Git `2.56.1`，本机 SSH 公钥已授权免密推送）。
- **本地常用命令**（`e:\Work\agy`）：
  - `npm run server`：启动本地后端服务（默认 `http://0.0.0.0:3001`）。
  - `npm run dev`：启动 Vite 前端开发服务（`http://localhost:5173/`，已代理 `/api/market`、`/api/tv`、`/api/ctrader`、`/api/auth`、`/api/sync` 及 `/ws/*`）。
  - `npm run build`：`tsc -b && vite build`（产物输出至 `dist/`，**每次上线前必须在本地构建**）。

---

## 2. 核心功能与关键模块索引

### 2.1 后端服务（`server/`，纯 Node.js ESM + `ws`）
- **[server/index.mjs](file:///e:/Work/agy/server/index.mjs)**：统一 HTTP/静态托管、`/api/market/*`、`/api/market/health`、`/api/ctrader/*`、`/api/auth/*`、`/api/sync/*` 与 `/ws/market` 复用；上游限频返回 HTTP `429` + `Retry-After`，支持 `X-GZ-Requested-With` 及旧 `X-DM-Requested-With` 头。
- **[server/binance.mjs](file:///e:/Work/agy/server/binance.mjs)**：
  - 接入 Binance 现货 / U本位 / 币本位合约（含 `8h`、`3d` 与任意自定义周期重采样及区间磁盘缓存）。
  - **UTC 00:00 日内涨跌幅（对齐 TradingView）**：以昨日 UTC `1d` 收盘价作为 `prev_close` 缓存于 `server/.cache/binance/utc_daily_baselines.json`，结合 `${symbol}@kline_1d` 与 `!ticker@arr` 实时计算日内涨跌与高低量；遇上游限频熔断时返回 `429` 且绝不回退 24h 滚动值。
- **[server/ctrader.mjs](file:///e:/Work/agy/server/ctrader.mjs)**：
  - 接入 IC Markets cTrader Open API（Live 账户 `46563370` / `Raw Trading Ltd`，200 个外汇/股指/贵金属/大宗标的；OAuth Token 自动续期写回 `.env`）。
  - **断线自愈与周末维护/离线缓存兜底**：持久化品种清单至 `server/.cache/ctrader/_symbols.json`；遇 `CANT_ROUTE_REQUEST` / 断线自动销毁失效 socket 重连重试一次并设置 15s 冷却退避；在维护期或离线状态下直接读取 `server/.cache/ctrader/*.json` 已缓存历史 K 线及兜底报价（确保 `USTEC` / `XAUUSD` 回放与历史浏览不报 `502`）。
- **[server/auth.mjs](file:///e:/Work/agy/server/auth.mjs)**：
  - 零外部依赖用户名/密码注册登录（`crypto.scrypt` 加盐哈希 + `timingSafeEqual`）、30 天 HMAC-SHA256 签名 Cookie（新签发 `gz_session`，向后兼容读取旧 `dm_session`）、单 IP 60s/15 次限流、数据目录优先读 `GZCHART_DATA_DIR || DMCHARTS_DATA_DIR`（默认 `server/.data`）。
- **[server/syncStore.mjs](file:///e:/Work/agy/server/syncStore.mjs)**：
  - 每用户原子 JSON 快照（`server/.data/sync/<uid>.json` + `.prev.json` 上代备份）、`GET /api/sync/meta`、`GET /api/sync/state`、`PUT /api/sync/state`（乐观锁 `409`）。
  - **实时 SSE 广播**：`GET /api/sync/events`（25s 心跳、防代理缓冲响应头），在 `PUT /api/sync/state` 落盘后毫秒级推送 `sync_update` 至同账号所有在线设备。
- **[server/wechatNotify.mjs](file:///e:/Work/agy/server/wechatNotify.mjs)**、[server/alertEngine.mjs](file:///e:/Work/agy/server/alertEngine.mjs)、[server/wechatCli.mjs](file:///e:/Work/agy/server/wechatCli.mjs)：
  - **24 小时后台告警与微信测试号推送**：复用 WebSocket 行情流（`watchBinanceQuotes` / `watchCtraderQuotes`）常驻监控价格警报，本地缓存与自动预刷新 `access_token`，支持冷却防刷屏、状态复位、`once`/`every_time` 语义回写同步与每日在线自检；配套 `.env.example` 与 CLI 联调工具。

### 2.2 前端架构与增强特性（`src/`）
- **品牌与无缝兼容迁移**：
  - 全面更名为 **GZchart**（[index.html](file:///e:/Work/agy/index.html)、[src/styles/gzchart.css](file:///e:/Work/agy/src/styles/gzchart.css)、[src/chart/chartTemplates.ts](file:///e:/Work/agy/src/chart/chartTemplates.ts)、[src/components/AskAiModal.tsx](file:///e:/Work/agy/src/components/AskAiModal.tsx)），事件/插件/存储键统一为 `gz:*`、`gz-*`、`gzchart-*`。
  - [src/chart/cloudSync.ts](file:///e:/Work/agy/src/chart/cloudSync.ts) + [src/main.tsx](file:///e:/Work/agy/src/main.tsx) 内置 `migrateLegacyLocalStorage()` 与 `normalizeCloudStateKeys()`，启动渲染前自动把旧 `dmcharts-*` 本地键与云端快照键无损迁移至 `gzchart-*`。
- **免确认实时静默跨设备同步**：
  - [src/App.tsx](file:///e:/Work/agy/src/App.tsx)、[src/chart/cloudSync.ts](file:///e:/Work/agy/src/chart/cloudSync.ts)、[src/components/AuthMenu.tsx](file:///e:/Work/agy/src/components/AuthMenu.tsx)、[src/components/AuthModal.tsx](file:///e:/Work/agy/src/components/AuthModal.tsx)：
  - 登录态下通过 SSE + 20s 轮询兜底实时感知远端 Agent/其他设备更新；默认**以云端最新为准免确认静默拉取**，并通过 `ws.applyState(...)` 原地无闪烁刷新画布；若远端切换至其他品种/标签页则**保留当前看盘视角**（Toast 提供「切过去查看」）；拖拽、输入或回放期间自动暂缓并于结束时立即追平；每次同步前自动备份，底部 Toast 支持一键「撤销」并重新写回云端；账号菜单可随时切换「实时自动同步」开关（默认开启）。
- **图表与交易工具**：
  - **K 线核心与快捷栏**（[VelaHost.tsx](file:///e:/Work/agy/src/chart/VelaHost.tsx)、[WorkspaceTabStrip.tsx](file:///e:/Work/agy/src/components/WorkspaceTabStrip.tsx)）：多工作区标签、左置加宽绘图栏（52px）、`Shift+F` 全屏、当前标的清除绘图、一键复制截图到剪贴板（`Shift+点击` 下载 PNG）。
  - **多空仓位工具**（[positionTools.ts](file:///e:/Work/agy/src/chart/positionTools.ts)）：拆分多头/空头、4 滑块轴向约束、点数+USD 盈亏标签（点击显隐）、浮窗拖动坐标记忆。
  - **绘图剪贴板 & 自定义周期 & CSV 导出**：[drawingClipboard.ts](file:///e:/Work/agy/src/chart/drawingClipboard.ts)（跨品种/跨周期智能 `Ctrl+C`/`Ctrl+V`）、[customTimeframes.ts](file:///e:/Work/agy/src/chart/customTimeframes.ts)（`+ 自定义周期`）、[csvExport.ts](file:///e:/Work/agy/src/chart/csvExport.ts)（含挂载指标导出，回放防未来泄露）。
  - **历史指定时间跳转（`Alt+G`）**：[historicalJump.ts](file:///e:/Work/agy/src/chart/historicalJump.ts)、[jumpHighlightOverlay.ts](file:///e:/Work/agy/src/chart/jumpHighlightOverlay.ts)、[GoToTimeModal.tsx](file:///e:/Work/agy/src/components/GoToTimeModal.tsx)、[HistoricalStatusBar.tsx](file:///e:/Work/agy/src/components/HistoricalStatusBar.tsx)。
  - **连续回放与模拟盘**：[replayExtender.ts](file:///e:/Work/agy/src/chart/replayExtender.ts)、[replayMultiTfSync.ts](file:///e:/Work/agy/src/chart/replayMultiTfSync.ts)（多周期未收盘同步）、[replayBroker.ts](file:///e:/Work/agy/src/chart/replayBroker.ts)（分批减仓/保本/实时市价校验 SL-TP）。
  - **自选表与价格警报**：[watchlistStore.ts](file:///e:/Work/agy/src/chart/watchlistStore.ts)（两级分类嵌套拖拽）、[SidePanels.tsx](file:///e:/Work/agy/src/components/SidePanels.tsx)、[alertStore.ts](file:///e:/Work/agy/src/chart/alertStore.ts)（`Alt+A` 快速预警）。

---

## 3. VPS 运行环境与操作红线（务必遵守）

- **主机**：`ssh myvps`（`95.135.208.37`，Debian，`929 MiB` RAM + `1 GB` Swap）。
- **宿主机目录**：`/opt/dmcharts`（**特意保留此宿主机目录与容器名 `dmcharts-caddy` / 网络 `dmcharts-net`，以兼容同机 `liver.154034.xyz` 与 `/opt/liver3d_cleanup.sh` 的硬编码引用**）。
- **三组持久挂载（新建容器时缺一不可）**：
  1. `-v /opt/dmcharts/cache:/app/server/.cache`（Binance & cTrader 历史 K 线与品种缓存）
  2. `-v /opt/dmcharts/data:/app/server/.data`（用户账号、`session_secret.key`、云端同步快照）
  3. `-v /opt/dmcharts/.env:/app/.env`（cTrader OAuth 凭证等，`chmod 600`）

### 严格红线
1. **严禁触碰 VPN 服务**：宿主机 `sb.service`（`sing-box`，TCP `80` + UDP 代理）绝对不可停止、重启或改动；严禁让容器/Caddy 绑定宿主机 `80` 或 UDP `443`。
2. **严禁触碰 `dmcharts-caddy` 与 `/opt/liver3d*`**：除非明确要改 Caddyfile，否则上线只需重建 `dmcharts` 容器；严禁影响 `liver.154034.xyz`。
3. **严禁在 VPS 编译前端**：务必在本地 Windows 跑完 `npm run build` 后打包上传 `dist/`。
4. **严禁覆盖或上传敏感/缓存目录**：绝对不要上传本地 `.env`、`server/.cache/`、`server/.data/`，也不要打印 `.env` 内容。

---

## 4. 一键上线部署与核验命令（Windows PowerShell）

```powershell
# 1. 本地校验与构建
foreach ($f in @('server/index.mjs','server/binance.mjs','server/ctrader.mjs','server/auth.mjs','server/syncStore.mjs','server/wechatNotify.mjs','server/alertEngine.mjs','server/wechatCli.mjs')) { node --check $f; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
npm run build

# 2. 打包纯净运行时并上传（不含 .cache / .data / .env）
tar -czf dmcharts-deploy.tgz dist package.runtime.json server/index.mjs server/binance.mjs server/ctrader.mjs server/auth.mjs server/syncStore.mjs server/wechatNotify.mjs server/alertEngine.mjs server/wechatCli.mjs
scp dmcharts-deploy.tgz myvps:/tmp/dmcharts-deploy.tgz
Remove-Item dmcharts-deploy.tgz -Force

# 3. VPS 重建仅 dmcharts 容器并保留三组持久挂载
ssh myvps "set -e; mkdir -p /opt/dmcharts/data; rm -rf /opt/dmcharts/dist && tar -xzf /tmp/dmcharts-deploy.tgz -C /opt/dmcharts && rm -f /tmp/dmcharts-deploy.tgz; cd /opt/dmcharts && docker build -t dmcharts-local:latest .; docker stop dmcharts && docker rm dmcharts; docker run -d --name dmcharts --restart unless-stopped --network dmcharts-net --memory 256m -p 8080:8080 -v /opt/dmcharts/cache:/app/server/.cache -v /opt/dmcharts/data:/app/server/.data -v /opt/dmcharts/.env:/app/.env dmcharts-local:latest"

# 4. 上线后核验（chart + liver + sb.service）
ssh myvps "systemctl is-active sb.service; docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'"
curl.exe -sI https://chart.154034.xyz/ | Select-String "HTTP/"
curl.exe -sI https://liver.154034.xyz/ | Select-String "HTTP/"
```

---

## 5. GitHub 日常备份命令

```powershell
if (Test-Path "C:\Program Files\Git\cmd") { $env:PATH = "C:\Program Files\Git\cmd;$env:PATH" }
git status --short
git add -A
git commit -m "chore: update"
git push origin main
```
