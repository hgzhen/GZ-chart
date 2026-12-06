# GZchart Desktop Client Planning Brief (`desktop_client_brief.md`)

> 本文档为**只读核查摘要**，旨在为后续规划与构建基于 **Rust + Tauri v2** 的 Windows 桌面客户端提供准确的技术输入。涉及敏感凭据、真实公网 IP 与私有域名均已按规范脱敏处理。

---

## 1. 项目与图标信息

- **应用名称**：**GZchart**（包名 `gzchart-local`，版本 `1.0.0`）
- **核心前端技术栈**：
  - `React 19.1.0` + `React DOM 19.1.0`
  - `TypeScript 5.8.3`
  - `Vite 6.3.5`（生产构建启用 `terser` 压缩与 `react` / `vela` / `pinets` 手动分包）
  - `lucide-react ^0.511.0`（界面矢量图标）
- **核心图表与脚本引擎**：
  - `@luxalgo/vela ^0.10.19`（主力 K 线渲染、多窗格工作区、绘图工具、回放内核与订单流足迹图）
  - `@luxalgo/vela-pinets ^0.3.5` + `pinets ^0.13.1`（Pine Script v6 / Monkey 指标脚本 Worker 执行引擎）
- **配套后端运行时**（部署在 VPS 容器中）：
  - `Node.js` 原生 HTTP / 静态服务（ESM 模块）+ `ws ^8.23.0`
- **现有 Logo / Favicon 资源清单**（位于 `public/`，无 `.svg` / `.ico` 文件）：

| 文件路径 | 格式与色彩模式 | 像素尺寸 | 文件大小 | 用途与 Tauri 适配提示 |
| :--- | :--- | :--- | :--- | :--- |
| [public/gz-favicon.png](file:///e:/Work/agy/public/gz-favicon.png) | `PNG` (`RGBA`) | `256 × 256` | `6,512 B` | 网页 Favicon 与 `apple-touch-icon`（白底圆角 + 黑字 `GZ`）；适合直接作为 `cargo tauri icon` 的输入源图（建议若需更高清 `.ico`/`.icns` 可由原始 `1024×1024` 源图或此图放大生成多尺寸图标） |
| [public/gz-logo-dark.png](file:///e:/Work/agy/public/gz-logo-dark.png) | `PNG` (`RGBA` 透明底) | `168 × 96` | `2,948 B` | 暗色主题下图表左下角纯白 `GZ` 角标 |
| [public/gz-logo-light.png](file:///e:/Work/agy/public/gz-logo-light.png) | `PNG` (`RGBA` 透明底) | `168 × 96` | `2,910 B` | 亮色主题下图表左下角纯黑 `GZ` 角标 |

> 备注：当前版本已通过 [VelaHost.tsx](file:///e:/Work/agy/src/chart/VelaHost.tsx) 移除底层 `@luxalgo/vela` 默认生成的左下角外链 `<a class="vela-attribution">`，改为不可点击的纯 PNG 品牌角标。

---

## 2. 访问方式与网络协议

- **线上访问协议与证书**：
  - **主入口**：`https://域名`（由宿主机反代层提供 **Let's Encrypt 正式受信 TLS 证书**，非自签名证书，WebView2 可直接信任，无需跳过证书校验）。
  - **备用明文端口**：`http://IP:端口`（容器直接暴露的 HTTP 端口）。
  - **本地开发**：`http://localhost:5173`（Vite 开发代理）或 `http://localhost:3001`（本地 Node 服务）。
- **实时行情与推送通道协议**：
  - **行情 WebSocket**：前端（[tradingViewProvider.ts](file:///e:/Work/agy/src/chart/tradingViewProvider.ts)、[DomWidget.tsx](file:///e:/Work/agy/src/components/DomWidget.tsx)）根据页面协议自动拼接 `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/market`，因此在 HTTPS 生产环境下使用 **`wss://域名/ws/market`**，明文端口下为 `ws://IP:端口/ws/market`。
  - **云端同步实时推送**：同源 SSE 长连接 **`GET /api/sync/events`**（[cloudSync.ts](file:///e:/Work/agy/src/chart/cloudSync.ts)），`25s` 心跳保活。
- **前端请求路由策略（全同源后端代理）**：
  - 前端业务请求（`/api/market/*`、`/api/auth/*`、`/api/sync/*`、`/api/alerts/*`、`/ws/market`）**100% 请求同源 VPS 后端服务**，**无**浏览器端直接跨域请求外部交易所/数据源 API 的代码（所有 Binance / IC Markets cTrader / 微信测试号通信均在 VPS 后端完成，前端不持有任何外部 API Key）。
  - **唯一外部静态资源引用**：[index.html](file:///e:/Work/agy/index.html) 中引入了 Google Fonts 样式表（`fonts.googleapis.com` / `fonts.gstatic.com`）；若桌面端需考虑离线/弱网首屏体验，可后续内嵌字体或设置回退字体。

---

## 3. 登录鉴权与本地数据存储

### 3.1 登录鉴权机制
- **鉴权方式**：自建用户名 + 密码认证（[server/auth.mjs](file:///e:/Work/agy/server/auth.mjs)），支持注册/登录/登出，**无 Basic Auth**，**不强制前置登录**（未登录状态下仍可使用看盘与本地存储功能；登录后解锁云端同步与 24h 微信告警）。
- **会话与凭据机制**：
  - 服务端使用 `crypto.scrypt` 加盐存储密码哈希（`***`），登录成功后签发 HMAC-SHA256 签名（密钥 `***`）的 **Cookie**（新签名为 `gz_session`，向后兼容旧 `dm_session`），属性为 `HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`（HTTPS 下附加 `Secure`）。
  - 所有写操作（`POST`/`PUT`）要求携带自定义 CSRF 防护请求头：`X-GZ-Requested-With: 1`（服务端同时兼容 `X-DM-Requested-With: 1`），请求需 `credentials: 'include'`。
  - **Tauri v2 架构提示**：
    - 若采用 **远程 URL 套壳加载 `https://域名`**（`app.windows[].url` 直接指向线上站点），Cookie 与同源请求天然同域生效，登录态可自动保持在 WebView2 用户数据目录中；
    - 若未来改成 **本地打包前端静态资源（`tauri://` / `http://tauri.localhost`）直连远程后端**，由于当前后端 Cookie 为 `SameSite=Lax` 且 `/api/auth`、`/api/sync` 依赖同源 Cookie，跨源请求时将无法自动附带第三方 `SameSite=Lax` Cookie（需改为同源代理、调整 Cookie 策略或由 Rust/Bearer Token 层转发）。

### 3.2 浏览器本地存储清单
经全量检索 [src/](file:///e:/Work/agy/src)，前端**未使用 `sessionStorage`、`IndexedDB` 或 `Cache API`**，全部本地持久化均使用 **`window.localStorage`**（历史 K 线原始大缓存保存在 VPS 服务端磁盘缓存中，不占浏览器配额）。

具体键名与用途如下：

| `localStorage` Key（或前缀） | 是否参与云端同步 | 存储内容说明 |
| :--- | :--- | :--- |
| `gzchart-workspace-tabs-v1` | 是 | 工作区标签列表（工作区名、品种、周期）与当前激活工作区 ID |
| `gzchart-mkt-<tabId>`（动态前缀） | 是 | 各工作区对应的 Vela 画布状态：多窗格布局、绘图/画线对象、指标参数、时区与周期偏好等 |
| `gzchart-vp-sync-init:<persistKey>` | 是 | 各工作区多窗格视口时间联动开关初始化标记 |
| `gzchart-watchlist-v2` | 是 | 自选列表两级嵌套分类分组与标的顺序 |
| `gzchart-custom-timeframes-v1` | 是 | 用户创建的自定义时间周期列表及置顶收藏周期 |
| `gzchart-active-style-v1` | 是 | 当前激活的图表亮/暗主题与 K 线/画布样式配置 |
| `gzchart-chart-templates-v1` | 是 | 用户保存的图表外观方案模板 |
| `gzchart-alerts-v1` | 是 | 价格警报规则列表与触发日志 |
| `gzchart-replay-broker-v1` | 是 | K 线回放模拟交易账户配置、余额、持仓、挂单与成交历史 |
| `gzchart-replay-saves-v1` | 是 | 回放自动断点（`autoCheckpoint`）及手动命名存档（`manualSaves`，含订单快照） |
| `gzchart-dpop-pos-v1` | 是 | 多空仓位工具盈亏浮窗的自定义拖动坐标 |
| `gzchart-drawing-clipboard-v1` | **否**（仅本机） | 跨品种/跨周期复制的绘图剪贴板缓存 |
| `gzchart-sync-meta-v1` | **否**（仅本机） | 设备 ID、最近一次云端同步版本号/摘要/时间戳 |
| `gzchart-sync-preapply-backup-v1` | **否**（仅本机） | 应用云端快照前的本地回滚备份（用于底部“撤销”功能） |
| `gzchart-auto-sync-enabled-v1` | **否**（仅本机） | 「实时自动同步」开关状态 |

---

## 4. 浏览器特性与交互依赖

### 4.1 文件下载与导入
- **文件导出 / 下载（全部通过 `Blob` + `URL.createObjectURL` + `<a download>` 触发）**：
  - 图表 K 线与可见指标数据 CSV 导出（[csvExport.ts](file:///e:/Work/agy/src/chart/csvExport.ts)）
  - 模拟回放成交明细 CSV 导出（[ReplayPanel.tsx](file:///e:/Work/agy/src/components/ReplayPanel.tsx)）
  - 图表 PNG 截图下载（`Shift + 点击截图` 或剪贴板失败自动降级下载，[drawingClipboard.ts](file:///e:/Work/agy/src/chart/drawingClipboard.ts)）
- **文件导入**：
  - Pine Script / Monkey 指标脚本导入（`<input type="file" accept=".pine,.txt">` 在 [SidePanels.tsx](file:///e:/Work/agy/src/components/SidePanels.tsx)）
  - *Tauri 注意*：桌面客户端需确保 WebView2 的文件下载处理器（保存对话框/默认下载目录）与 `<input type="file">` 本地文件选择权限未被禁用。

### 4.2 弹窗跳转、剪贴板、通知与音效
- **外部跳转（`window.open` / `target="_blank"`）**：前端业务代码及当前图标改造后均**无**主动 `window.open` 或外链 `target="_blank"`（`OAuth` 回调仅面向后端部署维护）。
- **剪贴板读写（Clipboard API）**：
  - `navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])`：用于顶部截图按钮将 PNG 图像直接写入系统剪贴板（失败时自动降级下载 PNG）；
  - `navigator.clipboard.writeText(...)`：用于一键复制导出 CSV 文本；
  - 绘图复制/粘贴优先使用应用内 `localStorage`（`gzchart-drawing-clipboard-v1`）。
  - *Tauri 注意*：HTTPS 或受信任本地源下 WebView2 通常允许用户手势触发剪贴板写入，若后续增加直接读取/原生快捷键可对接 `tauri-plugin-clipboard-manager`。
- **桌面弹窗通知（Web Notification API）**：
  - [alertNotifications.ts](file:///e:/Work/agy/src/chart/alertNotifications.ts) 封装了 `Notification.permission` 与 `Notification.requestPermission()` 及 `new Notification(...)`；
  - *Tauri 注意*：Windows WebView2 环境下浏览器的 `Notification.requestPermission()` 有时会受宿主权限代理控制，后续规划桌面端时可考虑通过 Tauri 原生 `tauri-plugin-notification` 统一接管系统通知弹窗（尤其用于系统托盘/最小化状态）。
- **警报音效（Web Audio API 自动播放）**：
  - [alertNotifications.ts](file:///e:/Work/agy/src/chart/alertNotifications.ts) 使用原生 **`AudioContext` / `webkitAudioContext`**（`createOscillator` 合成三音阶提示音），**不依赖外部 `.mp3`/`.wav` 音频文件**；首次自动播放若遇策略挂起会尝试 `sharedAudioCtx.resume()`，后续在桌面端建议放宽 WebView2 自动播放策略或与用户首次点击激活联动。

### 4.3 网页已绑定快捷键清单（避免与桌面端全局快捷键冲突）

> 当焦点位于 `INPUT` / `TEXTAREA` / `SELECT` / `contentEditable` 元素时，网页单键快捷键会自动跳过，避免干扰输入。

| 快捷键组合 | 网页内作用 | 桌面端设计避让建议 |
| :--- | :--- | :--- |
| **`Shift + F`** | 进入 / 退出图表全屏模式（[VelaHost.tsx](file:///e:/Work/agy/src/chart/VelaHost.tsx) 已显式屏蔽 Vela 默认 `Esc` 退全屏与 `Alt+Enter`） | **切勿**将该组合注册为 Tauri 全局快捷键；桌面端原生窗口全屏（如 `F11`）可与之区分 |
| **`Alt + A`** | 快速创建当前品种（十字光标价格/现价）的价格警报 | **避免**将其占用为桌面端全局快捷键（常见截屏工具也常用 `Alt+A`，建议桌面端不抢占） |
| **`Alt + G`** | 打开「跳转至指定历史时间」弹窗 | **避免**将其占用为桌面端全局快捷键 |
| **`Ctrl + K`** | 打开 / 关闭 AI 图表助手弹窗 | **避免**被桌面端菜单加速键拦截 |
| **`Ctrl + C` / `Ctrl + V`** | 复制 / 粘贴图表选中绘图 | 保持 WebView2 标准编辑/剪贴板事件透传，切勿被全局热键劫持 |
| **`Ctrl + Z`** | 撤销绘图操作（含一键清图后恢复） | 保持 WebView2 标准快捷键透传 |
| **`Space`** | 回放模式下播放 / 暂停 K 线回放 | 保持焦点在页面时正常传递 |
| **`ArrowRight` (`→`)** | 回放模式下向前步进 1 根 K 线 | 保持焦点在页面时正常传递 |
| **`Escape` (`Esc`)** | 依次取消回放选点、关闭工作区/回放下拉菜单、取消行内编辑、关闭设置/模板弹窗 | 切勿将 `Esc` 全局绑定为隐藏桌面窗口（否则会与菜单/选点取消冲突） |
| **`Shift + 点击截图按钮`** | 直接下载 `.png` 图表截图 | 网页鼠标修饰键组合 |

---

## 5. 本机打包环境现状（只读检测结果）

> 检测时间：2026-12-06 · 操作系统：`Microsoft Windows NT 10.0.26200.0`（Windows 11）

| 组件 | 当前状态 | 实测版本 / 路径信息 | 说明 |
| :--- | :--- | :--- | :--- |
| **WebView2 Runtime** | **已安装** | `158.0.4370.61`（系统级注册表 `HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-...}`） | 已就绪，运行与调试 Tauri v2 Windows 客户端无需额外安装运行时 |
| **Node.js / npm** | **已安装** | `Node v26.13.1` / `npm 11.20.0` | 可直接运行 `@tauri-apps/cli` 与前端构建脚本 |
| **Rust (`rustc` / `cargo` / `rustup`)** | **未安装** | `PATH` 与默认路径 `%USERPROFILE%\.cargo\bin\` 均未检测到 | 后续搭建 Tauri v2 需先通过官方 `rustup` 安装 stable 工具链（`x86_64-pc-windows-msvc`） |
| **MSVC C++ 编译工具链与 Windows SDK** | **未安装** | 未检测到 `vswhere.exe`、`cl.exe`、`link.exe`、Visual Studio 目录及 `Windows Kits\10\Include` | 后续编译 Rust Windows 原生目标需安装 Visual Studio Build Tools（勾选「使用 C++ 的桌面开发」与 Windows 10/11 SDK） |

**环境总结**：当前本机已具备 **WebView2 Runtime + Node.js + npm**；若开始着手开发与打包 Tauri v2 桌面端，只需补装 **Visual Studio C++ Build Tools（含 Windows SDK）** 与 **Rust (`rustup` + `stable-msvc`)** 即可。
