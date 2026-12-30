<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    自托管多市场 K 线看盘、订单流足迹图、历史回放模拟交易、24 小时后台告警与跨设备云端同步工作台<br />
    配套基于 <strong>Rust + Tauri v2</strong> 的轻量化 Windows 桌面客户端（TradingView 风格一体化标题栏）
  </p>
</div>

---

## 核心特性

### 1. 多数据源实时行情与缓存
- **Binance 现货 / U 本位永续 / 币本位永续**：支持加密合约、贵金属及股票合约，日内涨跌幅基于 **UTC 00:00** 日线收盘基线实时计算，内置本地磁盘区间缓存与上游 `429` 限频冷却保护。
- **IC Markets cTrader Open API**：接入外汇、股指（如 `USTEC` / `US30` / `US500`）、贵金属（`XAUUSD` / `XAGUSD`）等标的，支持 Token 自动续期、断线重连及休市/离线本地历史缓存兜底。

### 2. 专业图表与订单流分析
- **无限左拖自动续载**：正常看盘、多窗格联动及回放模式下，向左拖动至历史边界自动按需向后分页加载更早 K 线（单窗格软上限 `20,000` 根），不中断右侧实时推送、视口不跳动。
- **历史指定时间跳转（`Alt + G`）**：支持输入任意 `YYYY-MM-DD HH:mm` 分钟级时间戳直达对应 K 线，并自动对缺失区间进行前后双向窗口拉取与高亮竖标定位。
- **自定义任意周期**：除内置周期外，支持自由创建分钟/小时/日/周自定义周期并自动重采样与星标收藏。
- **订单流与盘口**：支持**足迹图（Footprint）**与 **DOM 盘口梯子（Price Ladder）** 一键切换。
- **TradingView 风格 4 滑块仓位工具**：拆分多头/空头仓位测算工具，左右轴向锁定防误改、浮动工具栏坐标持久化与双击复位。
- **效率工具链**：
  - 跨品种/跨周期智能绘图剪贴板（`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`）
  - 一键复制高清 PNG 截图到剪贴板（`Shift + 点击` 直接下载 PNG）
  - 图表 K 线与当前挂载可见指标一键导出标准 CSV（回放模式下严格零未来数据泄露）
  - 内置 **Pine Script（v6）** 脚本编辑器、**AI 图表助手（`Ctrl + K`）**、多窗格布局拆分与视口同步、暗色/亮色双主题。

### 3. 连续 K 线回放与模拟盘
- 支持任意历史切点或快速回退启动回放，倍速播放与单根步进。
- 自动在后台向后分段预拉更长历史区间，支持多周期未收盘同步合成。
- 支持**自动断点记录 + 手动命名存档**（完整保存账户余额、持仓、止盈/止损、挂单与成交快照），随时一键精确续播。

### 4. 跨设备实时同步与 24h 价格警报
- 基于 `scrypt` 密码哈希与 `HttpOnly; SameSite=Lax` Cookie 会话鉴权，无需外接数据库。
- 通过 **SSE（`/api/sync/events`）** 实现毫秒级实时静默跨设备同步（覆盖工作区、自选、画线、指标、模板、自定义周期与回放存档），支持视图保护与一键「撤销」。
- 服务端 24 小时常驻监听价格条件（高于 / 低于 / 上穿 / 下穿），可选接入**微信公众平台测试号**发送带图表直达链接的模板推送。

### 5. Windows 轻量化桌面客户端（`V1.03`）
- **Rust + Tauri v2** 纯原生轻量外壳，远程直连模式加载自托管服务，天然同源继承 Cookie、WebSocket 与 SSE 长连接。
- **TradingView 风格一体化自定义标题栏**：隐藏系统原生边框，将刷新、最小化、最大化、关闭无缝融入 `34px` 顶部工作区栏并自适应暗/亮主题；顶栏收起与断网页面自动提供紧凑拖拽胶囊，支持 Win11 边缘缩放与 Aero Snap 分屏。
- **稳定性与零开销修复（`V1.03`）**：修复自定义标题栏最大化图标 `MutationObserver` 空转重绘循环、修复 WebView2 后台渲染暂停状态在 `SetIsVisible` 失败时无法重试的问题，并保护损坏的 `config.json` 不被默认配置覆盖。
- **可靠刷新修复（`V1.02`）**：修复 WebView2 `AcceleratorKeyPressed` 回调内同步调用 `Reload()` 的重入问题，支持 `F5` / `Ctrl + F5` / `Shift + F5` / `Ctrl + R` / `Ctrl + Shift + R` 主线程异步防抖刷新，并新增标题栏刷新按钮与 DOM `keydown` 兜底。
- **后台零/低 GPU 省电挂机**：藏入系统托盘或最小化时自动调用 WebView2 `SetIsVisible(false)` 暂停显卡 3D 渲染与重绘帧，同时保留定时器、WebSocket/SSE、价格警报与警报音效不断线，按 `Alt + Q` 或点击托盘秒切回并自动补齐最新帧。
- **免重编外部配置**：通过同级 `config.json` 可随时切换服务地址、置顶、托盘行为与标题栏模式。

---

## 技术架构与目录结构

- **前端**：React 19 + TypeScript + Vite + `@luxalgo/vela` + `@luxalgo/vela-pinets` + Lucide Icons
- **后端**：Node.js 22 原生 HTTP/ESM 服务 + `ws`（行情转发、历史缓存、账号同步、告警引擎）
- **桌面端**：Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web 前端源码（图表包装、回放、同步、UI 组件与样式）
├── server/                      # Node.js 后端源码（Binance / cTrader / Auth / Sync / Alert）
├── public/                      # 静态资源与 GZ 品牌图标
├── desktop-client/              # Rust + Tauri v2 Windows 桌面客户端源码与打包产物
│   ├── releases/V1.03/          # 预打包的 Windows NSIS 安装包 (GZchart_1.0.3_x64-setup.exe)
│   └── src-tauri/               # Tauri 主工程（Rust 宿主、自定义标题栏脚本、图标与配置）
├── Dockerfile                   # 多阶段构建 Docker 镜像
├── Dockerfile.prebuilt          # 低内存 VPS 使用本地预构建 dist/ 的轻量镜像
├── nginx.conf                   # Nginx 反向代理参考配置
├── .env.example                 # 环境变量模板（含行情 API 与微信告警可选配置）
├── package.json                 # 前端与开发环境依赖
└── package.runtime.json         # 生产容器极简运行时依赖
```

---

## 本地开发

> 环境要求：**Node.js >= 20**

1. **安装依赖并准备环境变量**

   ```bash
   npm install
   cp .env.example .env
   ```

   按需编辑 `.env`（至少建议配置 `SESSION_SECRET`；如需 IC Markets 品种或微信后台推送，补充对应配置）。

2. **分别启动后端服务与前端热更新开发服务**

   ```bash
   # 终端 1：启动行情转发与同步后端（默认端口 3001）
   npm run server

   # 终端 2：启动 Vite 前端开发服务（默认 http://localhost:5173/）
   npm run dev
   ```

3. **生产构建**

   ```bash
   npm run build
   ```

---

## Docker 自托管部署

### 方式一：标准多阶段构建

```bash
docker build -t gzchart:latest .
docker run -d \
  --name gzchart \
  --restart unless-stopped \
  -p 8080:8080 \
  -v /path/to/gzchart/cache:/app/server/.cache \
  -v /path/to/gzchart/data:/app/server/.data \
  -v /path/to/gzchart/.env:/app/.env \
  gzchart:latest
```

### 方式二：低内存 VPS 预构建部署

若服务器内存较小（如 1 GB RAM），建议在本地执行 `npm run build` 生成 `dist/` 后，使用 `Dockerfile.prebuilt` 构建运行镜像：

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### 反向代理注意事项

如需配合 Caddy 或 Nginx 绑定 HTTPS 域名（可参考 [nginx.conf](nginx.conf)）：

- 务必保留 `/ws/market` 的 WebSocket 升级转发；
- 若使用 Nginx 反代跨设备实时同步流 `/api/sync/events`，请为该路径关闭缓冲（`proxy_buffering off` / `X-Accel-Buffering: no`）。

---

## Windows 桌面客户端

### 直接安装

仓库内已随版本归档安装包，可下载直接运行：

- 最新版 `V1.03`：[desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- 历史版本 `V1.01`：[desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- 历史版本 `V1.0.0`：[desktop-client/releases/V1.0.0/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.0.0/GZchart_1.0.0_x64-setup.exe)

### 外部配置文件（`config.json`）

首次启动会自动读取同级目录（或 `%APPDATA%\GZchart\`）下的 `config.json`，不存在时自动生成默认配置：

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| 字段 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `url` | 桌面端直连加载的 GZchart 服务入口 | 部署的在线地址 |
| `window_title` | 窗口及系统托盘提示名称 | `"GZchart"` |
| `always_on_top` | 启动时是否默认窗口置顶 | `false` |
| `close_to_tray` | 点击关闭按钮时隐藏至系统托盘（右键可彻底退出） | `true` |
| `custom_titlebar` | 启用单行融合无边框标题栏；改为 `false` 可切回 Windows 原生标题栏 | `true` |

### 从源码编译桌面端

前置条件：Windows 10/11、WebView2 Runtime、Rust（`stable-msvc`）与 Visual Studio C++ Build Tools。

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## 常用快捷键速查

| 作用域 | 快捷键 | 功能说明 |
| :--- | :--- | :--- |
| 图表通用 | `Alt + G` | 历史指定时间跳转（分钟级） |
| 图表通用 | `Alt + A` | 快速创建价格警报 |
| 图表通用 | `Ctrl + K` | 打开 AI 图表助手 |
| 图表通用 | `Shift + F` | 画布全屏切换 |
| 图表绘图 | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | 复制 / 智能粘贴 / 撤销绘图 |
| 截图导出 | `Shift + 点击相机图标` | 直接下载 PNG 截图（默认单击为复制到剪贴板） |
| K 线回放 | `Space` / `→` | 播放或暂停 / 单根步进 |
| Windows 桌面端 | `Alt + Q` | 全局呼出或隐藏 GZchart 窗口 |
| Windows 桌面端 | `F5` / `Ctrl + R` | 刷新当前页面 |
| Windows 桌面端 | `F11` | 原生窗口全屏切换 |
