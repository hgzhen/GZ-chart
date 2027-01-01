<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    Open-source self-hosted charting terminal — built-in Binance, OKX &amp; Bybit public feeds, pluggable data plugins, bar replay, paper trading, custom indicator scripting &amp; AI Agent MCP.<br />
    Paired with a lightweight <strong>Rust + Tauri v2</strong> Windows desktop client with native borderless multi-window support.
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

## Key Features

### 1. Built-in Public Feeds &amp; Pluggable Provider Architecture
- **Out-of-the-Box Public API Providers (No API Key Required)**:
  - **Binance**: USD-M / Coin-M Futures &amp; Spot (REST history paging, WebSocket live bars/quotes/depth, rate-limit protection).
  - **OKX**: Perpetual Swap &amp; Spot (multi-page REST history, WebSocket business candles &amp; public ticker/orderbook streams).
  - **Bybit**: Linear / Inverse Perpetual &amp; Spot (cursor instrument sync, REST history paging, WebSocket snapshot+delta ticker/orderbook streams).
- **Plugin Registry (`server/providers/registry.mjs`)**: auto-discovers built-in providers under `server/providers/` and optional external/private plugins from `server/providers.local/` (gitignored; overridable via `GZCHART_EXTRA_PROVIDERS_DIR`). Toggle any source with `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` in `.env`, and the frontend discovers source tabs, categories, badges, and capabilities dynamically via `GET /api/market/providers`.
- **Bounded Local Disk Cache &amp; UTC 00:00 Daily Baseline**: shared LRU memory + debounced atomic disk range cache (`server/providers/_diskCache.mjs`, capped bars and file count per provider), automatic reconnects, composite timeframe resampling (`45m` / `3h` / `8h` / `3d`), and unified **UTC 00:00** daily change calculations.

### 2. Browser Tab Bar & Multi-Screen Sync
- **Browser-Style Multi-Workspace Top Tab Bar (`36px`)**:
  - Smart labels: preserves custom workspace names, while newly created tabs auto-track live `Symbol · Timeframe`.
  - Inline double-click / `F2` rename (clear and press Enter to revert to auto-tracking), middle-click close, tab duplication, and a **bounded 5-step undo-close stack** with deferred storage cleanup.
  - One-click **pop-out to independent windows** clones an isolated workspace snapshot per window, preventing cross-window drawing/layout overwrites.
- **Sub-Millisecond Multi-Screen Sync (`BroadcastChannel`)**:
  - Right-click any tab to assign **Color Sync Groups** (Blue / Green / Orange / Purple) with live connected window counts and heartbeat-based stale-peer cleanup.
  - 4 independent per-group toggles: **Crosshair** (with horizontal price line sync on matching symbols), **Symbol**, **Timeframe**, and **Time Range Pan & Zoom**.

### 3. Minimalist Mobile Market-Watching Layout
- Narrow viewports (`<= 640px`) automatically switch to a distraction-free `44px` single-row header displaying the active symbol, live price, compact workspace switcher, Watchlist, Alerts, and Theme toggle.
- Hides desktop-only bars (tab strip, side icon rail, replay, paper trading, export/screenshot) to return **100% of screen width** to the K-line chart.
- Pairs with Vela's native glass mobile bottom bar, full-width overlay Watchlist/Alerts drawers (auto-close on symbol pick), bottom-sheet Symbol Search modal, `100dvh`, and safe-area inset support.

### 4. Pro Charting, Orderflow & Custom Indicator Scripting
- **Infinite Left-Drag Historical Paging**: smoothly fetches older bars on demand across live charts, multi-pane layouts, and replay mode (up to `20,000` bars/pane) without interrupting live updates or jumping the viewport.
- **Go-To-Time (`Alt + G`)**: jump directly to any minute-level `YYYY-MM-DD HH:mm` timestamp with bidirectional range loading and highlight marker.
- **Multi-Column Symbol Search Modal**: crisp 3-column alignment, real category & source filters, persistent recent history, favorite stars, and full keyboard navigation (`↑` / `↓` / `Enter` / `Esc`).
- **Custom Timeframes & Rendering Polish**: create & star arbitrary resampled timeframes, **1px wicks / 0.80 candle body ratio**, customizable **price line** & **crosshair** colors, and **parallel channel midline-only hit selection** to avoid accidental drags.
- **Orderflow & Position Tools**: toggle **Footprint** charts and **DOM Price Ladder**, plus split Long/Short **4-slider risk/reward position tools** with axis locking and persistent floating toolbar coordinates.
- **Productivity Chain**: smart drawing clipboard (`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`), PNG screenshot copy/download (`Shift + click`), zero-leak CSV export (bars + visible indicators), and a built-in **Custom Indicator Script Editor** with a persistent **Personal Indicators Folder**.

### 5. Real-Time Paper Trading & Continuous Bar Replay
- **Real-Time Virtual Account (Paper Trading)**: multi-symbol background matching on live feeds, market & limit/stop pending orders, SL/TP editing, move-to-breakeven, partial close, reverse, configurable leverage / slippage / fee / risk-% sizing, cross-window storage concurrency coordination, and CSV trade log export.
- **Continuous Bar Replay**: arbitrary historical cut point, variable speed & single-bar stepping, automatic backward history pre-fetching, multi-timeframe unclosed bar synthesis, and auto/manual named checkpoints.

### 6. AI Agent Integration (MCP & PAT API)
- Issue scoped Personal Access Tokens (`gzpat_*`) directly from the account menu.
- Lets external AI Agents (via MCP tools or REST API) inspect candles and chart state, add/update/delete chart drawings, manage paper orders and positions, and configure price alerts — synced in real time via SSE to all open screens.

### 7. Cross-Device Cloud Sync & 24/7 Price Alerts
- Built-in `scrypt` password hashing and `HttpOnly; SameSite=Lax` cookie sessions with **no external database required**.
- Real-time **SSE (`/api/sync/events`)** silent cross-device sync covering workspaces, watchlists, drawings, indicators, templates, custom timeframes, and replay saves — with revision guards, viewport protection, and 1-click Undo.
- 24/7 server-side alert engine (`above` / `below` / `cross_up` / `cross_down`) with optional **WeChat test-account template push notifications** containing deep chart links.

### 8. Lightweight Windows Desktop Client (`Rust + Tauri v2`)
- Native borderless **multi-window** shell sharing a single WebView2 `user_data_dir` (shared auth cookies, `localStorage`, and `<1ms` `BroadcastChannel` sync).
- Reload, minimize, maximize, and close controls integrated into the **`36px` top tab bar** with drag/double-click maximize, Win11 edge resize, and Aero Snap support.
- **Non-blocking async window creation** off the WebView2 `WebMessageReceived` callback (prevents Tauri/WebView2 main-thread deadlocks).
- **Per-window GPU sleep**: minimizing or hiding to tray invokes WebView2 `SetIsVisible(false)` per window (minimizing a secondary monitor never pauses the primary monitor) while keeping WebSockets, SSE, and alerts live.
- Per-window reload throttling, tray **New Window** entry, `Alt + Q` global show/hide toggle, main-window-only state persistence filtering, and external `config.json` configuration.

---

## Architecture & Directory Structure

- **Frontend**: React 19 + TypeScript + Vite + `@luxalgo/vela` (with built-in indicator scripting runtime) + Lucide Icons
- **Backend**: Node.js 22 native HTTP/ESM server + `ws` (market bridge, disk cache, auth, SSE sync, alert engine, MCP API)
- **Desktop**: Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web frontend (VelaHost, 8-language i18n, multi-window sync, paper trading, UI)
├── server/                      # Node.js backend (Auth / Sync / Alerts / MCP API)
│   ├── providers/               # Built-in public plugins (registry.mjs, _diskCache.mjs, binance.mjs, okx.mjs, bybit.mjs)
│   └── providers.local/         # Optional external/private plugins (gitignored, not in repo)
├── public/                      # Static assets and brand icons
├── desktop-client/              # Rust + Tauri v2 Windows desktop client
│   ├── releases/V1.04/          # Archived NSIS installer (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Tauri host, custom titlebar injection, icons & config
├── Dockerfile                   # Multi-stage Docker build
├── Dockerfile.prebuilt          # Lightweight image for low-RAM VPS using prebuilt dist/
├── nginx.conf                   # Reference Nginx reverse proxy config
├── .env.example                 # Environment variable template
├── package.json                 # Development & build dependencies
└── package.runtime.json         # Minimal production container dependencies
```

---

## Local Development

> Prerequisites: **Node.js >= 20**

1. **Install dependencies and create `.env`**

   ```bash
   npm install
   cp .env.example .env
   ```

   Configure `.env` as needed (`SESSION_SECRET` is recommended; add your own market-data provider credentials or optional WeChat push settings if used).

2. **Start backend and frontend dev servers**

   ```bash
   # Terminal 1: market bridge, sync & alerts backend (default port 3001)
   npm run server

   # Terminal 2: Vite dev server (http://localhost:5173/)
   npm run dev
   ```

3. **Production build**

   ```bash
   npm run build
   ```

---

## Docker Self-Hosted Deployment

### Option 1: Standard Multi-Stage Build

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

### Optional: Mounting External / Private Provider Plugins

The public Docker images intentionally exclude private provider code and dependencies. To load custom plugins at runtime without maintaining a fork:

1. Place your plugin `.mjs` files and an optional `package.json` inside `/path/to/providers.local` on the host, then run `npm install --omit=dev` in that directory (Node.js 22 ESM resolves packages inside `/app/server/providers.local/node_modules` automatically when loaded via `pathToFileURL`).
2. Add a read-only bind mount to `docker run`:

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

You can also override the plugin directory path with `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir`, or filter active providers via `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`.

### Option 2: Low-RAM VPS Prebuilt Deployment

On memory-constrained servers (e.g. 1 GB RAM), run `npm run build` locally to produce `dist/`, then build using `Dockerfile.prebuilt`:

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### Reverse Proxy Notes

When placing Caddy or Nginx in front of GZchart (see [nginx.conf](nginx.conf)):

- Preserve WebSocket upgrade headers on `/ws/market`.
- Disable response buffering for the SSE stream `/api/sync/events` (`proxy_buffering off` / `X-Accel-Buffering: no`).

---

## Windows Desktop Client

### Prebuilt Installers

- Latest `V1.04`: [desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- Previous `V1.03`: [desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- Previous `V1.01`: [desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- Previous `V1.00`: [desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### External Configuration (`config.json`)

On first launch, GZchart loads `config.json` from the executable directory (or `%APPDATA%\GZchart\`) and creates defaults if missing:

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| Field | Description | Default |
| :--- | :--- | :--- |
| `url` | Self-hosted GZchart endpoint loaded by the shell | Configured server URL |
| `window_title` | Window and system tray tooltip title | `"GZchart"` |
| `always_on_top` | Keep windows pinned above others on startup | `false` |
| `close_to_tray` | Hide main window to tray on close (secondary windows close normally) | `true` |
| `custom_titlebar` | Enable frameless titlebar integrated into the `36px` top tab bar | `true` |

### Build from Source

Requires Windows 10/11, WebView2 Runtime, Rust (`stable-msvc`), and Visual Studio C++ Build Tools:

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## Keyboard Shortcuts

| Scope | Shortcut | Action |
| :--- | :--- | :--- |
| Chart | `Alt + G` | Go to historical date/time (minute precision) |
| Chart | `Alt + A` | Quick-create price alert at cursor/last price |
| Chart | `Shift + F` | Toggle canvas fullscreen |
| Drawings | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | Copy / smart paste / undo drawing |
| Screenshot | `Shift + Click camera icon` | Download PNG (single click copies to clipboard) |
| Bar Replay | `Space` / `→` | Play/pause / step forward one bar |
| Tabs | Double-click / `F2` | Rename tab inline (empty reverts to auto `Symbol · TF`) |
| Desktop | `Alt + Q` | Global show / hide all windows |
| Desktop | `F5` / `Ctrl + R` | Reload active window |
| Desktop | `F11` | Native window fullscreen toggle |

---

## Multi-Language Support (i18n)

GZchart natively supports **8 interface & chart engine languages**. Open **Chart Settings → Language** (`⚙` → **Language**) to switch instantly without reloading the page — updating the `@luxalgo/vela` engine, topbar, side panels, settings dialog, paper trading, and search modal together. Preferences persist automatically in `localStorage` and sync across tabs/windows, while non-default locale packs (`src/i18n/locales/*` and `@luxalgo/vela/locales/*`) are lazy-loaded on demand.

| Language | Native Name | Locale Code |
| :--- | :--- | :--- |
| Simplified Chinese | 简体中文 | `zh-Hans` |
| Traditional Chinese | 繁體中文 | `zh-Hant` |
| English | English | `en` |
| Japanese | 日本語 | `ja` |
| Korean | 한국어 | `ko` |
| Spanish | Español | `es` |
| Portuguese (Brazil) | Português | `pt-BR` |
| French | Français | `fr` |
