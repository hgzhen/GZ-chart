<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <strong>繁體中文</strong> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    開源自託管 K 線看盤終端 — 內建 Binance、OKX 與 Bybit 公共行情源、可插拔資料來源外掛、K 線回放、模擬交易、自訂指標腳本與 AI Agent MCP 聯動<br />
    配套基於 <strong>Rust + Tauri v2</strong> 的輕量化 Windows 桌面用戶端（原生無邊框多視窗）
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

### 1. 內建公共行情源與可插拔外掛架構
- **開箱即用的三大公共 API 資料來源（免 API Key）**：
  - **Binance**：U 本位 / 幣本位永續合約與現貨（REST 歷史分頁、WebSocket 即時 K 線/報價/深度、限頻冷卻保護）。
  - **OKX**：永續合約與現貨（多頁 REST 歷史拉取、WebSocket `business` K 線與 `public` 行情/盤口推流）。
  - **Bybit**：正向 / 反向永續合約與現貨（游標分頁商品同步、REST 歷史分頁、WebSocket snapshot+delta 行情/盤口合併）。
- **後端外掛註冊表（`server/providers/registry.mjs`）**：啟動時自動載入 `server/providers/` 內建來源與 `server/providers.local/`（已在 `.gitignore` 中忽略，可透過 `GZCHART_EXTRA_PROVIDERS_DIR` 覆蓋）外部/私有外掛；支援在 `.env` 透過 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` 按需開關，前端透過 `GET /api/market/providers` 自動發現來源分頁、分類、配色與能力。
- **有界本地磁碟快取與 UTC 00:00 日內基準**：共用 LRU 記憶體快取 + 防抖原子落盤（`server/providers/_diskCache.mjs`，限制單序列根數與單來源最大檔案數防爆碟），內建斷線重連、合成週期重取樣（`45m` / `3h` / `8h` / `3d`）及統一的 **UTC 00:00** 日內漲跌幅基準。

### 2. 多分頁列與多螢幕跨視窗聯動
- **瀏覽器式多工作區頂部分頁列（`36px`）**：
  - 智慧命名：已有自訂名稱的工作區保持原名；新建臨時分頁自動跟隨顯示即時 `商品 · 週期`。
  - 雙擊或 `F2` 原地重新命名（清空按 Enter 恢復自動顯示）、中鍵快速關閉、分頁複製、**最多 5 步有界復原堆疊 + 延遲實體清理**。
  - 一鍵「在獨立視窗開啟」會先落盤並複製獨立副螢幕工作區快照，徹底避免雙視窗互相覆蓋繪圖與版面。
- **毫秒級多螢幕聯動（`BroadcastChannel`）**：
  - 右鍵任意分頁即可切換 **顏色聯動群組**（藍 / 綠 / 澄 / 紫），即時顯示同組線上視窗數並具備心跳與失聯回收。
  - 4 項獨立開關按群組共用並跨視窗即時互通：**十字線同步**（同商品同步水平價格線）、**商品同步**、**週期同步**、**時間平移縮放**。

### 3. 行動端極簡看盤模式
- 窄螢幕（`<= 640px`）自動切換為清爽的 `44px` 單行看盤頂列：僅保留帳號、目前商品與即時現價、精簡工作區切換、**自選 / 警報 / 主題**。
- 自動隱藏桌面專屬列與次要工具（分頁列、右側直列、回放、模擬交易、匯出 CSV、截圖），將 **100% 螢幕寬度**留給 K 線圖。
- 配合 Vela 原生毛玻璃手機底列、全寬覆蓋式自選/警報抽屜（點擊商品自動收合回 K 線）、底部彈出商品搜尋面板、`100dvh` 動態高度與全面螢幕安全區適配。

### 4. 專業圖表、訂單流與自訂指標腳本
- **無限左拖自動續載**：正常看盤、多窗格聯動及回放模式下，向左拖動至歷史邊界自動按需向後分頁載入更早 K 線（單窗格軟上限 `20,000` 根），不中斷右側即時推送、視口不跳動。
- **歷史指定時間跳轉（`Alt + G`）**：輸入任意 `YYYY-MM-DD HH:mm` 分鐘級時間戳記直達對應 K 線，並自動雙向補拉缺失區間與高亮直標定位。
- **三列對齊商品搜尋視窗**：嚴格三列對齊、真實品類與來源篩選、本地最近搜尋紀錄、收藏星號及完整鍵盤導航（`↑` / `↓` / `Enter` / `Esc`）。
- **自訂週期與渲染細節**：支援自由建立並星號標記任意重取樣週期、**1px 銳利影線 / 0.80 實體占空比**、自訂**價格線顏色**與**十字游標顏色**、**平行通道中軸線命中移動**防誤觸。
- **訂單流與倉位工具**：支援**足跡圖（Footprint）**與 **DOM 盤口梯子（Price Ladder）** 切換；拆分多頭/空頭 **4 滑桿倉位測算工具**，支援左右軸向鎖定與浮動工具列位置記憶。
- **效率工具鏈**：跨商品/週期智慧繪圖剪貼簿（`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`）、一鍵複製高畫質 PNG 截圖（`Shift + 點擊` 下載）、回放零未來洩漏 CSV 匯出、內建**自訂指標腳本編輯器**與持久化**個人指標資料夾**。

### 5. 即時模擬交易與連續 K 線回放
- **虛擬帳戶即時模擬交易（Paper Trading）**：即時行情多商品背景撮合、市價單與限價/突破掛單、停盈停損修改、一鍵移保本、部分減倉、反手開倉、可配置槓桿 / 滑點 / 手續費 / 按風險百分比定倉、多視窗狀態協調同步及成交 CSV 匯出。
- **連續 K 線回放**：任意歷史切點啟動回放、倍速播放與單根步進、背景分段預拉更長歷史、多週期未收盤同步合成、自動斷點與手動命名存檔。

### 6. AI Agent 整合（MCP 與 API Token）
- 帳號選單內一鍵簽發具權限隔離的 `gzpat_*` Personal Access Token。
- 支援外部 AI Agent（透過 MCP 工具或 REST API）讀取 K 線與圖表狀態、建立/修改/清除繪圖、管理模擬訂單與持倉、配置價格警報，並透過 SSE 毫秒級即時同步至所有開啟的螢幕。

### 7. 跨裝置即時同步與 24h 價格警報
- 基於 `scrypt` 密碼雜湊與 `HttpOnly; SameSite=Lax` Cookie 工作階段驗證，無需外接資料庫。
- 透過 **SSE（`/api/sync/events`）** 實現即時靜默跨裝置同步（涵蓋工作區、自選、畫線、指標、範本、自訂週期與回放存檔），內建版本校驗、檢視保護與一鍵「復原」。
- 伺服器端 24 小時常駐監聽價格條件（高於 / 低於 / 上穿 / 下穿），可選接入**微信公眾平台測試號**發送帶圖表直達連結的範本推播。

### 8. Windows 輕量化桌面用戶端（`Rust + Tauri v2`）
- 純原生無邊框**多視窗**外殼，共用同一 WebView2 `user_data_dir`（共用登入 Cookie、`localStorage` 與 `<1ms` `BroadcastChannel` 聯動）。
- 將重新整理、最小化、最大化、關閉無縫融合至 **`36px` 頂部分頁列**，支援拖曳/雙擊最大化、Win11 邊緣縮放與 Aero Snap 分割螢幕。
- **非同步無阻塞建窗**：將副視窗建立移出 WebView2 `WebMessageReceived` 回呼，避免 Tauri/WebView2 主執行緒同步建窗死鎖。
- **按視窗獨立 GPU 休眠**：最小化或隱藏進系統匣時按視窗呼叫 WebView2 `SetIsVisible(false)`（最小化副螢幕不影響主螢幕流暢度），同時保持 WebSocket、SSE 與價格警報不斷線。
- 按視窗獨立重新整理節流、系統匣「新增視窗」、`Alt + Q` 全域喚出/隱藏全部視窗、僅快取主視窗狀態防止外掛表膨脹，支援外部 `config.json` 免重編設定。

---

## 技術架構與目錄結構

- **前端**：React 19 + TypeScript + Vite + `@luxalgo/vela`（內建自訂指標腳本引擎）+ Lucide Icons
- **後端**：Node.js 22 原生 HTTP/ESM 服務 + `ws`（行情轉發、歷史快取、帳號同步、告警引擎、MCP 介面）
- **桌面端**：Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web 前端原始碼（VelaHost、8 語言國際化、多窗同步、模擬交易、UI 元件）
├── server/                      # Node.js 後端原始碼（驗證 / 同步 / 告警 / MCP 介面）
│   ├── providers/               # 內建公共行情外掛（registry.mjs、_diskCache.mjs、binance.mjs、okx.mjs、bybit.mjs）
│   └── providers.local/         # 可選外部/私有行情外掛目錄（gitignored，不隨倉庫提交）
├── public/                      # 靜態資源與 GZ 品牌圖示
├── desktop-client/              # Rust + Tauri v2 Windows 桌面用戶端原始碼與歸檔安裝檔
│   ├── releases/V1.04/          # 預先封裝的 Windows NSIS 安裝檔 (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Tauri 主專案（Rust 宿主、自訂標題列腳本、圖示與設定）
├── Dockerfile                   # 多階段建置 Docker 映像檔
├── Dockerfile.prebuilt          # 低記憶體 VPS 使用本地預建 dist/ 的輕量映像檔
├── nginx.conf                   # Nginx 反向代理參考設定
├── .env.example                 # 環境變數範本
├── package.json                 # 前端與開發環境相依套件
└── package.runtime.json         # 生產容器極簡執行期相依套件
```

---

## 本地開發

> 環境需求：**Node.js >= 20**

1. **安裝相依套件並準備環境變數**

   ```bash
   npm install
   cp .env.example .env
   ```

   依需求編輯 `.env`（至少建議設定 `SESSION_SECRET`；如需接入自備行情介面或微信推播，請按需補充對應設定）。

2. **分別啟動後端服務與前端熱更新開發服務**

   ```bash
   # 終端機 1：啟動行情轉發與同步後端（預設連接埠 3001）
   npm run server

   # 終端機 2：啟動 Vite 前端開發服務（預設 http://localhost:5173/）
   npm run dev
   ```

3. **生產建置**

   ```bash
   npm run build
   ```

---

## Docker 自託管部署

### 方式一：標準多階段建置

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

### 可選：掛載外部 / 私有資料來源外掛

公開映像檔預設不包含任何私有資料來源原始碼與相依套件。如需在個人部署中擴充額外資料來源（避免維護雙分支）：

1. 在宿主機 `/path/to/providers.local` 放入外掛 `.mjs` 檔案及獨立的 `package.json`，並在該目錄內執行 `npm install --omit=dev`（Node.js 22 透過 `pathToFileURL` 動態載入時，會自動解析 `/app/server/providers.local/node_modules` 下的相依套件）。
2. 在 `docker run` 中增加唯讀磁碟區掛載：

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

如需自訂外掛目錄位置，可傳入 `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir`；也可用 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` 彈性開關已載入的資料來源。

### 方式二：低記憶體 VPS 預建部署

若伺服器記憶體較小（如 1 GB RAM），建議在本地執行 `npm run build` 產生 `dist/` 後，使用 `Dockerfile.prebuilt` 建置執行映像檔：

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### 反向代理注意事項

如需配合 Caddy 或 Nginx 綁定 HTTPS 網域（可參考 [nginx.conf](nginx.conf)）：

- 務必保留 `/ws/market` 的 WebSocket 升級轉發；
- 若使用 Nginx 反向代理跨裝置即時同步串流 `/api/sync/events`，請為該路徑關閉緩衝（`proxy_buffering off` / `X-Accel-Buffering: no`）。

---

## Windows 桌面用戶端

### 直接安裝

倉庫內已隨版本歸檔安裝檔，可下載直接執行：

- 最新版 `V1.04`：[desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- 歷史版本 `V1.03`：[desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- 歷史版本 `V1.01`：[desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- 歷史版本 `V1.00`：[desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### 外部設定檔（`config.json`）

首次啟動會自動讀取同級目錄（或 `%APPDATA%\GZchart\`）下的 `config.json`，不存在時自動產生預設設定：

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| 欄位 | 說明 | 預設值 |
| :--- | :--- | :--- |
| `url` | 桌面端直連載入的 GZchart 服務入口 | 部署的線上位址 |
| `window_title` | 視窗及系統匣提示名稱 | `"GZchart"` |
| `always_on_top` | 啟動時是否預設視窗置頂 | `false` |
| `close_to_tray` | 點擊主視窗關閉按鈕時隱藏至系統匣（副視窗直接關閉銷毀） | `true` |
| `custom_titlebar` | 啟用融入 `36px` 頂部分頁列的無邊框標題列；改為 `false` 切回原生邊框 | `true` |

### 從原始碼編譯桌面端

前置條件：Windows 10/11、WebView2 Runtime、Rust（`stable-msvc`）與 Visual Studio C++ Build Tools。

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## 常用快速鍵速查

| 作用域 | 快速鍵 | 功能說明 |
| :--- | :--- | :--- |
| 圖表通用 | `Alt + G` | 歷史指定時間跳轉（分鐘級） |
| 圖表通用 | `Alt + A` | 快速建立價格警報 |
| 圖表通用 | `Shift + F` | 畫布全螢幕切換 |
| 圖表繪圖 | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | 複製 / 智慧貼上 / 復原繪圖 |
| 截圖匯出 | `Shift + 點擊相機圖示` | 直接下載 PNG 截圖（預設單擊為複製到剪貼簿） |
| K 線回放 | `Space` / `→` | 播放或暫停 / 單根步進 |
| 分頁 | 雙擊 / `F2` | 原地重新命名（清空按 Enter 恢復自動 `商品 · 週期`） |
| Windows 桌面端 | `Alt + Q` | 全域喚出或隱藏全部視窗 |
| Windows 桌面端 | `F5` / `Ctrl + R` | 重新整理目前視窗 |
| Windows 桌面端 | `F11` | 原生視窗全螢幕切換 |

---

## 多語言支援（i18n）

GZchart 原生內建 **8 種介面與圖表引擎語言**。點擊 **圖表設定 → 語言（Language）**（`⚙` → **Language**）即可即時切換，無需重新整理頁面即可同步更新 `@luxalgo/vela` 圖表引擎、頂列、側邊欄、設定視窗、模擬交易與搜尋面板。語言偏好自動儲存至 `localStorage` 並跨分頁/多視窗同步，非預設語言包（`src/i18n/locales/*` 與 `@luxalgo/vela/locales/*`）按需懶載入。

| 語言 | 原生名稱 | 語言代碼 |
| :--- | :--- | :--- |
| 簡體中文 | 简体中文 | `zh-Hans` |
| 繁體中文 | 繁體中文 | `zh-Hant` |
| 英語 | English | `en` |
| 日語 | 日本語 | `ja` |
| 韓語 | 한국어 | `ko` |
| 西班牙語 | Español | `es` |
| 葡萄牙語（巴西） | Português | `pt-BR` |
| 法語 | Français | `fr` |
