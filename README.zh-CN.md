<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <strong>简体中文</strong> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    开源自托管 K 线看盘终端 — 内置 Binance、OKX 与 Bybit 公共行情源、可插拔数据源插件、K 线回放、模拟交易、自定义指标脚本与 AI Agent MCP 联动<br />
    配套基于 <strong>Rust + Tauri v2</strong> 的轻量化 Windows 桌面客户端（原生无边框多窗口）
  </p>
  <p>
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.8" />
    <img src="https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white" alt="Vite 6" />
    <img src="https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white" alt="Node.js 22" />
    <img src="https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=black" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/AI_Agent-MCP_Ready-0A84FF" alt="MCP Ready" />
    <img src="https://img.shields.io/badge/i18n-8_Languages-34C759" alt="8 Languages" />
  </p>
</div>

---

## 核心特性

### 1. 内置公共行情源与可插拔插件架构
- **开箱即用的三大公共 API 数据源（免 API Key）**：
  - **Binance**：U 本位 / 币本位永续合约与现货（REST 历史分页、WebSocket 实时 K 线/报价/深度、限频冷却保护）。
  - **OKX**：永续合约与现货（多页 REST 历史拉取、WebSocket `business` K 线与 `public` 行情/盘口推流）。
  - **Bybit**：正向 / 反向永续合约与现货（游标分页品种同步、REST 历史分页、WebSocket snapshot+delta 行情/盘口合并）。
- **后端插件注册表（`server/providers/registry.mjs`）**：启动时自动加载 `server/providers/` 内置源与 `server/providers.local/`（已在 `.gitignore` 中忽略，可通过 `GZCHART_EXTRA_PROVIDERS_DIR` 覆盖）外部/私有插件；支持在 `.env` 通过 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` 按需开关，前端通过 `GET /api/market/providers` 自动发现来源标签、分类、配色与能力。
- **有界本地磁盘缓存与 UTC 00:00 日内基准**：共享 LRU 内存缓存 + 防抖原子落盘（`server/providers/_diskCache.mjs`，限制单序列根数与单源最大文件数防爆盘），内置断线重连、合成周期重采样（`45m` / `3h` / `8h` / `3d`）及统一的 **UTC 00:00** 日内涨跌幅基准。

### 2. 多标签页栏与多屏跨窗联动
- **浏览器式多工作区顶部标签栏（`36px`）**：
  - 智能命名：已有自定义名称的工作区保持原名；新建临时标签自动跟随显示实时 `品种 · 周期`。
  - 双击或 `F2` 原地重命名（清空回车恢复自动显示）、中键快速关闭、标签复制、**最多 5 步有界撤销栈 + 延迟物理清理**。
  - 一键「在独立窗口打开」会先落盘并克隆独立副屏工作区快照，彻底避免双窗互相覆盖绘图与布局。
- **毫秒级多屏联动（`BroadcastChannel`）**：
  - 右键任意标签页即可切换 **颜色联动组**（蓝 / 绿 / 橙 / 紫），实时显示同组在线窗口数并带心跳与失联回收。
  - 4 项独立开关按组共享并跨窗实时互通：**十字线同步**（同品种同步水平价格线）、**品种同步**、**周期同步**、**时间平移缩放**。

### 3. 移动端极简看盘模式
- 窄屏（`<= 640px`）自动切换为清爽的 `44px` 单行看盘顶栏：仅保留账号、当前品种与实时现价、紧凑工作区切换、**自选 / 警报 / 主题**。
- 自动隐藏桌面专属栏与次要工具（标签栏、右侧竖条、回放、模拟交易、导出 CSV、截图），将 **100% 屏幕宽度**留给 K 线图。
- 配合 Vela 原生毛玻璃手机底栏、全宽覆盖式自选/警报抽屉（点击品种自动收起回 K 线）、底部弹出品种搜索面板、`100dvh` 动态高度与全面屏安全区适配。

### 4. 专业图表、订单流与自定义指标脚本
- **无限左拖自动续载**：正常看盘、多窗格联动及回放模式下，向左拖动至历史边界自动按需向后分页加载更早 K 线（单窗格软上限 `20,000` 根），不中断右侧实时推送、视口不跳动。
- **历史指定时间跳转（`Alt + G`）**：输入任意 `YYYY-MM-DD HH:mm` 分钟级时间戳直达对应 K 线，并自动双向补拉缺失区间与高亮竖标定位。
- **三列对齐品种搜索弹窗**：严格三列对齐、真实品类与来源筛选、本地最近搜索记录、收藏星标及完整键盘导航（`↑` / `↓` / `Enter` / `Esc`）。
- **自定义周期与渲染细节**：支持自由创建并星标任意重采样周期、**1px 锐利影线 / 0.80 实体占空比**、自定义**价格线颜色**与**十字光标颜色**、**平行通道中轴线命中移动**防误触。
- **订单流与仓位工具**：支持**足迹图（Footprint）**与 **DOM 盘口梯子（Price Ladder）** 切换；拆分多头/空头 **4 滑块仓位测算工具**，支持左右轴向锁定与浮动工具栏位置记忆。
- **效率工具链**：跨品种/周期智能绘图剪贴板（`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`）、一键复制高清 PNG 截图（`Shift + 点击` 下载）、回放零未来泄露 CSV 导出、内置**自定义指标脚本编辑器**与持久化**个人指标夹**。

### 5. 实时模拟交易与连续 K 线回放
- **虚拟账户实时模拟交易（Paper Trading）**：实时行情多品种后台撮合、市价单与限价/突破挂单、止盈止损修改、一键移保本、部分减仓、反手开仓、可配置杠杆 / 滑点 / 手续费 / 按风险百分比定仓、多窗状态协调同步及成交 CSV 导出。
- **连续 K 线回放**：任意历史切点启动回放、倍速播放与单根步进、后台分段预拉更长历史、多周期未收盘同步合成、自动断点与手动命名存档。

### 6. AI Agent 集成（MCP 与 API Token）
- 账号菜单内一键签发带权限隔离的 `gzpat_*` Personal Access Token。
- 支持外部 AI Agent（通过 MCP 工具或 REST API）读取 K 线与图表状态、创建/修改/清除绘图、管理模拟订单与持仓、配置价格警报，并通过 SSE 毫秒级实时同步到所有打开的屏幕。

### 7. 跨设备实时同步与 24h 价格警报
- 基于 `scrypt` 密码哈希与 `HttpOnly; SameSite=Lax` Cookie 会话鉴权，无需外接数据库。
- 通过 **SSE（`/api/sync/events`）** 实现实时静默跨设备同步（覆盖工作区、自选、画线、指标、模板、自定义周期与回放存档），内置版本校验、视图保护与一键「撤销」。
- 服务端 24 小时常驻监听价格条件（高于 / 低于 / 上穿 / 下穿），可选接入**微信公众平台测试号**发送带图表直达链接的模板推送。

### 8. Windows 轻量化桌面客户端（`Rust + Tauri v2`）
- 纯原生无边框**多窗口**外壳，共享同一 WebView2 `user_data_dir`（共享登录 Cookie、`localStorage` 与 `<1ms` `BroadcastChannel` 联动）。
- 将刷新、最小化、最大化、关闭无缝融合至 **`36px` 顶部标签页栏**，支持拖拽/双击最大化、Win11 边缘缩放与 Aero Snap 分屏。
- **异步非阻塞建窗**：将副窗创建移出 WebView2 `WebMessageReceived` 回调，规避 Tauri/WebView2 主线程同步建窗死锁。
- **按窗口独立 GPU 休眠**：最小化或隐藏进托盘时按窗口调用 WebView2 `SetIsVisible(false)`（最小化副屏不影响主屏流畅度），同时保持 WebSocket、SSE 与价格警报不断线。
- 按窗口独立刷新节流、系统托盘「新建窗口」、`Alt + Q` 全局呼出/隐藏全部窗口、仅缓存主窗状态防止插件表膨胀，支持外部 `config.json` 免重编配置。

---

## 技术架构与目录结构

- **前端**：React 19 + TypeScript + Vite + `@luxalgo/vela`（内置自定义指标脚本引擎）+ Lucide Icons
- **后端**：Node.js 22 原生 HTTP/ESM 服务 + `ws`（行情转发、历史缓存、账号同步、告警引擎、MCP 接口）
- **桌面端**：Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web 前端源码（VelaHost、8 语言国际化、多窗同步、模拟交易、UI 组件）
├── server/                      # Node.js 后端源码（鉴权 / 同步 / 告警 / MCP 接口）
│   ├── providers/               # 内置公共行情插件（registry.mjs、_diskCache.mjs、binance.mjs、okx.mjs、bybit.mjs）
│   └── providers.local/         # 可选外部/私有行情插件目录（gitignored，不随仓库提交）
├── public/                      # 静态资源与 GZ 品牌图标
├── desktop-client/              # Rust + Tauri v2 Windows 桌面客户端源码与归档安装包
│   ├── releases/V1.04/          # 预打包的 Windows NSIS 安装包 (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Tauri 主工程（Rust 宿主、自定义标题栏脚本、图标与配置）
├── Dockerfile                   # 多阶段构建 Docker 镜像
├── Dockerfile.prebuilt          # 低内存 VPS 使用本地预构建 dist/ 的轻量镜像
├── nginx.conf                   # Nginx 反向代理参考配置
├── .env.example                 # 环境变量模板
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

   按需编辑 `.env`（至少建议配置 `SESSION_SECRET`；如需接入自备行情接口或微信后台推送，按需补充对应配置）。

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

### 可选：挂载外部 / 私有数据源插件

公开镜像默认不包含任何私有数据源源码与依赖。如需在个人部署中扩展额外数据源（避免维护双分支）：

1. 在宿主机 `/path/to/providers.local` 放入插件 `.mjs` 文件及独立的 `package.json`，并在该目录内执行 `npm install --omit=dev`（Node.js 22 通过 `pathToFileURL` 动态加载时，会自动解析 `/app/server/providers.local/node_modules` 下的依赖）。
2. 在 `docker run` 中增加只读卷挂载：

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

如需自定义插件目录位置，可传入 `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir`；也可用 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` 灵活开关已加载的数据源。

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

- 最新版 `V1.04`：[desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- 历史版本 `V1.03`：[desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- 历史版本 `V1.01`：[desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- 历史版本 `V1.00`：[desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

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
| `close_to_tray` | 点击主窗口关闭按钮时隐藏至系统托盘（副窗口直接关闭销毁） | `true` |
| `custom_titlebar` | 启用融入 `36px` 顶部标签栏的无边框标题栏；改为 `false` 切回原生边框 | `true` |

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
| 图表通用 | `Shift + F` | 画布全屏切换 |
| 图表绘图 | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | 复制 / 智能粘贴 / 撤销绘图 |
| 截图导出 | `Shift + 点击相机图标` | 直接下载 PNG 截图（默认单击为复制到剪贴板） |
| K 线回放 | `Space` / `→` | 播放或暂停 / 单根步进 |
| 标签页 | 双击 / `F2` | 原地重命名（清空回车恢复自动 `品种 · 周期`） |
| Windows 桌面端 | `Alt + Q` | 全局呼出或隐藏全部窗口 |
| Windows 桌面端 | `F5` / `Ctrl + R` | 刷新当前窗口 |
| Windows 桌面端 | `F11` | 原生窗口全屏切换 |

---

## 多语言支持（i18n）

GZchart 原生内置 **8 种界面与图表引擎语言**。点击 **图表设置 → 语言（Language）**（`⚙` → **Language**）即可实时切换，无需刷新页面即可同步更新 `@luxalgo/vela` 图表引擎、顶栏、侧边栏、设置弹窗、模拟交易与搜索面板。语言偏好自动保存至 `localStorage` 并跨标签页/多窗口同步，非默认语言包（`src/i18n/locales/*` 与 `@luxalgo/vela/locales/*`）按需懒加载。

| 语言 | 原生名称 | 语言代码 |
| :--- | :--- | :--- |
| 简体中文 | 简体中文 | `zh-Hans` |
| 繁体中文 | 繁體中文 | `zh-Hant` |
| 英语 | English | `en` |
| 日语 | 日本語 | `ja` |
| 韩语 | 한국어 | `ko` |
| 西班牙语 | Español | `es` |
| 葡萄牙语（巴西） | Português | `pt-BR` |
| 法语 | Français | `fr` |
