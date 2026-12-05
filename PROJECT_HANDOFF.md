# GZchart (`gzchart-local`) — 项目现状与 VPS 部署交接文档

> 最后更新：2026-11-29（UTC+8） · 本地工作区：`e:\Work\agy` · 线上前端包：`index-CA27uQX0.js`

---

## 1. 线上入口与本地开发速查

- **正式 HTTPS 地址**：`https://chart.154034.xyz/`（WebSocket：`wss://chart.154034.xyz/ws/market`）
  - **DNS**：Cloudflare `chart.154034.xyz -> A 95.135.208.37`（**保持灰云「仅 DNS」，勿开橙云**，由 Caddy 通过 `443` TLS-ALPN-01 自动续期 Let's Encrypt 证书）。
  - **备用明文端口**：`http://95.135.208.37:8080/`。
- **本地常用命令**（`e:\Work\agy`）：
  - `npm run server`：启动本地行情桥接与静态服务（默认监听 `http://127.0.0.1:3001`，Docker 镜像内通过环境变量运行在 `8080`）。
  - `npm run dev`：启动 Vite 前端开发服务（`http://localhost:5173/`，含接口与 WS 代理）。
  - `npm run build`：`tsc -b && vite build`（构建产物输出至 `dist/`，上线前必须在本地执行）。

---

## 2. 已上线核心功能与关键模块索引

### 后端行情与缓存（`server/`）
- `server/index.mjs`：统一 HTTP/静态托管、`/api/market/*`、`/api/market/health`（含 Binance 限频权重状态与 cTrader 连接状态）及 `/ws/market` 实时推送；遇到上游限频时返回 HTTP `429` + `Retry-After`。
- `server/binance.mjs`：
  - 接入 Binance 现货/U本位/币本位合约行情及分类筛选。
  - **零权重报价流**：`/api/market/quotes` 优先复用全市场 `!ticker@arr` WebSocket 内存推送（替代高频 REST 轮询）。
  - **区间磁盘缓存 + 限频熔断**：K 线按区间持久缓存至 `server/.cache/binance/*.json`（含请求去重，Futures `limit=1000`），遇到 `429`/`418` 立即触发对应市场熔断并停止跨域名重试。
- `server/ctrader.mjs`：接入 IC Markets cTrader Open API（当前 Live 账户 `46563370` / `Raw Trading Ltd`，`200` 个外汇/股指/贵金属/大宗标的），含 `server/.cache` 历史缓存及 OAuth Token 自动续期写回 `.env`。

### 前端图表、自选与交易工具（`src/`）
- **图表核心与画线/仓位工具**：
  - `src/App.tsx`、`src/chart/VelaHost.tsx`：Vela 多布局工作区管理、统一 `Shift+F` 全屏、当前品种一键清除画线、全局快捷键（`Alt + A` 添加警报、`Ctrl + K` 提问面板）、左侧工具栏加宽（`52px`）。
  - `src/chart/orderflowPlugins.ts`：足迹图（Footprint）、成交量分布（Volume Profile）与画布右键交互。
  - `src/chart/positionTools.ts`：独立一键「多头仓位 / 空头仓位」工具，支持止损/止盈点数与 USD 盈亏显示、**点击对应仓位才显示详细文字标签（未点击时仅保留色块与线条防遮挡）**。
- **多周期回放与模拟交易**：
  - `src/chart/replayExtender.ts`：回放连续自动续载，消除 1000 根 K 线限制（不再自动退出回放），`10x` 快进遇加载会自动等待续播，追平实时行情后自动暂停并提示「已回放至最新行情」，遇限频显示倒计时提示。
  - `src/chart/replayMultiTfSync.ts`：多布局回放中只要存在同品种不同周期（如 `5m + 1h`，不依赖「品种同步」开关），自动把小周期已回放 K 线实时聚合成大周期未收盘柱体（含开高低收、量、最新价线与指标联动），支持非整点进入与中途切周期；模拟盘价格路由至最细周期，避免聚焦大周期画线时误触发止盈/止损。
  - `src/chart/tradingViewProvider.ts`：历史回溯锚点管理、`sameTvSymbol` 品种等价判断与多周期 K 线保留。
  - `src/chart/replayBroker.ts`、`src/chart/replayOverlay.ts`、`src/components/ReplayBar.tsx`、`src/components/ReplayPanel.tsx`：回放模拟盘开平仓、**分批减仓（`减仓`）与按订单分组统计**、**持仓止损/止盈按当前市价校验（支持多/空盈利后移动止损锁利）**，以及**浮盈前提下的「保本」保护**。
- **自选列表、搜索与警报**：
  - `src/chart/watchlistStore.ts`、`src/components/SidePanels.tsx`：两级嵌套自定义分类/子分组、整行拖拽排序与列排序。
  - `src/components/SymbolSearchModal.tsx`：数据源 + 资产分类两级搜索过滤。
  - `src/chart/alertStore.ts`、`src/chart/alertNotifications.ts`、`src/components/AlertsPanel.tsx`：价格警报、日志与页内/声音/浏览器通知。

---

## 3. VPS 运行环境与红线约束

- **主机**：`ssh -o BatchMode=yes myvps`（`95.135.208.37`，Debian，约 `929 MiB` RAM + `1 GB` Swap）。
- **宿主机目录**：`/opt/dmcharts`（历史运维路径保持不变以兼容同机 `/opt/liver3d_cleanup.sh`；运行时配置位于 `/opt/dmcharts/.env`，容器依赖由 `package.runtime.json` + `Dockerfile.prebuilt` 构建）。

### 操作红线（每次上线前必看）
1. **严禁触碰 VPN 服务**：宿主机 `sb.service`（`sing-box`，PID `1043`）占用 **TCP `80`** 及 UDP 代理端口。**严禁**停止、重启或修改 `sb.service`，**严禁**让 Caddy/容器占用宿主机 `80` 端口或 UDP `443`。
2. **严禁在 VPS 上编译前端**：VPS 内存较小，务必在本地 Windows 跑完 `npm run build` 后上传 `dist/`。
3. **严禁覆盖/删改宿主机持久目录与密钥**：严禁修改、删除或打印 `/opt/dmcharts/.env`（保持 `chmod 600`）；严禁删除 `/opt/dmcharts/cache`、`/opt/dmcharts/data` 与 `/opt/dmcharts/caddy`；**严禁将本地 `server/.cache` 与 `server/.data` 上传到 VPS**。
4. **保持同网段只重建 `dmcharts`**：容器 `dmcharts`（内存限制 `256m`，端口 `8080:8080`）必须连接 `--network dmcharts-net`，`dmcharts-caddy`（内存限制 `128m`，仅映射 `443:443/tcp`）无需重建即可继续反代 `dmcharts:8080`。

---

## 4. 一键部署与上线验证清单（Windows PowerShell）

1. **确认基线（`sb.service` 必须 `active`，`sing-box` PID 应不变）**：
   ```powershell
   ssh -o BatchMode=yes myvps "systemctl is-active sb.service; pidof sing-box; docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'"
   ```
2. **本地编译**：
   ```powershell
   npm run build
   ```
3. **清理旧包并上传代码（不上传本地 `server/.cache`）**：
   ```powershell
   ssh -o BatchMode=yes myvps "rm -rf /opt/dmcharts/dist /opt/dmcharts/server && mkdir -p /opt/dmcharts/dist /opt/dmcharts/server /opt/dmcharts/cache"
   scp -o BatchMode=yes -r "e:\Work\agy\dist" "myvps:/opt/dmcharts/"
   scp -o BatchMode=yes "e:\Work\agy\server\index.mjs" "e:\Work\agy\server\binance.mjs" "e:\Work\agy\server\ctrader.mjs" "e:\Work\agy\server\auth.mjs" "e:\Work\agy\server\syncStore.mjs" "myvps:/opt/dmcharts/server/"
   scp -o BatchMode=yes "e:\Work\agy\Dockerfile.prebuilt" "myvps:/opt/dmcharts/Dockerfile"
   scp -o BatchMode=yes "e:\Work\agy\package.runtime.json" "myvps:/opt/dmcharts/package.runtime.json"
   ```
4. **VPS 重建并重启 `dmcharts` 容器**：
   ```powershell
   ssh -o BatchMode=yes myvps "chmod -R go-w,a+rX /opt/dmcharts/dist /opt/dmcharts/server && mkdir -p /opt/dmcharts/data && docker build -t dmcharts-local:latest /opt/dmcharts && (docker rm -f dmcharts || true) && docker run -d --name dmcharts --restart unless-stopped --memory=256m --network dmcharts-net -p 8080:8080 -v /opt/dmcharts/.env:/app/.env -v /opt/dmcharts/cache:/app/server/.cache -v /opt/dmcharts/data:/app/server/.data dmcharts-local:latest"
   ```
5. **上线后核验**：
   ```powershell
   ssh -o BatchMode=yes myvps "systemctl is-active sb.service; pidof sing-box; docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'"
   curl.exe -fsS https://chart.154034.xyz/ | Select-String "index-"
   curl.exe -fsS https://chart.154034.xyz/api/market/health
   ```
   确认 `sb.service` 仍为 `active`、线上 HTML 命中最新 `dist/index.html` 的 bundle hash、`/api/market/health` 中 `ok: true`、`ctrader.connected: true` 且 `binanceRateLimit.um.rateLimited: false`。

---

## 5. 后续待办 / 可选方向

- **AI 提问助手（`Ctrl + K`）**：目前 `src/components/AskAiModal.tsx` 与 `src/App.tsx` 中的 `handleAiCommand` 为前端本地指令匹配，如需自然语言分析可由 `server/index.mjs` 增加后端代理调用外部大模型 API。
- **公网 `8080` 端口收紧（可选）**：确认无需明文备用入口后，可将 `docker run` 中的 `-p 8080:8080` 收紧为 `-p 127.0.0.1:8080:8080`，仅通过 Caddy HTTPS（`443`）对外暴露。
