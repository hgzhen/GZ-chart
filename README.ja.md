<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <strong>日本語</strong> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    オープンソースのセルフホスト型チャートターミナル — Binance・OKX・Bybit 公開フィード内蔵、プラグイン式データプロバイダー、バーリプレイ、ペーパートレード、カスタムインジケーター＆AI Agent MCP 対応<br />
    ネイティブフレームレス・マルチウィンドウ対応の軽量 <strong>Rust + Tauri v2</strong> Windows デスクトップクライアント付き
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

## 主な機能

### 1. 内蔵公開フィード＆プラグイン式プロバイダー構成
- **すぐ使える公開 API プロバイダー（API キー不要）**：
  - **Binance**：USD-M / Coin-M 先物＆現物（REST 履歴ページング、WebSocket リアルタイム足/価格/板情報、レート制限保護）。
  - **OKX**：無期限スワップ＆現物（複数ページ REST 履歴取得、WebSocket `business` ローソク足＆ `public` ティッカー/板配信）。
  - **Bybit**：リニア / インバース無期限＆現物（カーソル銘柄同期、REST 履歴ページング、WebSocket snapshot+delta 統合）。
- **プラグインレジストリ（`server/providers/registry.mjs`）**：`server/providers/` の内蔵ソースと `server/providers.local/`（`.gitignore` 対象、`GZCHART_EXTRA_PROVIDERS_DIR` で上書き可能）の外部/プライベートプラグインを自動検出。`.env` の `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` でソースを切り替えられ、フロントエンドは `GET /api/market/providers` からソースタブ・カテゴリ・バッジを動的に取得します。
- **容量制限付きローカルディスクキャッシュ＆UTC 00:00 基準**：共有 LRU メモリ＋デバウンス付きアトミックディスクキャッシュ（`server/providers/_diskCache.mjs`、プロバイダーごとに本数・ファイル数上限あり）、自動再接続、合成時間足リサンプリング（`45m` / `3h` / `8h` / `3d`）、統一された **UTC 00:00** 日次騰落基準を備えています。

### 2. ブラウザ型タブバー＆マルチスクリーン同期
- **ブラウザ風マルチワークスペース上部タブバー（`36px`）**：
  - スマートラベル：カスタム名を維持しつつ、新規タブはリアルタイムの `銘柄 · 時間足` を自動追従表示。
  - ダブルクリック / `F2` でインライン名変更（空欄 Enter で自動表示に復帰）、中クリックで閉じる、タブ複製、**最大 5 段階のタブ復元スタック**と遅延ストレージ掃除。
  - ワンクリックの**独立ウィンドウ分離**はワークスペーススナップショットを複製し、ウィンドウ間の描画・レイアウト上書きを防止します。
- **サブミリ秒マルチスクリーン同期（`BroadcastChannel`）**：
  - タブを右クリックして**カラー同期グループ**（青 / 緑 / オレンジ / 紫）を割り当て、接続中ウィンドウ数とハートビートによる自動クリーンアップを表示。
  - グループ別に 4 つの独立トグルを提供：**十字カーソル**（同一銘柄の水平価格線同期付き）、**銘柄**、**時間足**、**時間軸パン＆ズーム**。

### 3. ミニマルなモバイル相場チェック表示
- 狭い画面（`<= 640px`）では自動的に `44px` のすっきりした 1 行ヘッダーへ切り替え、銘柄・現在値・コンパクトなワークスペース切替・ウォッチリスト・アラート・テーマ切替のみを表示します。
- デスクトップ専用バー（タブバー、サイドレール、リプレイ、ペーパートレード、CSV 出力/スクショ）を隠し、**画面幅 100%** をローソク足チャートに確保。
- Vela ネイティブのグラス調ボトムバー、全幅オーバーレイ式ウォッチリスト/アラートドロワー（銘柄選択で自動収納）、ボトムシート検索モーダル、`100dvh`、セーフエリア余白に対応。

### 4. プロ向けチャート・オーダーフロー＆カスタムインジケーター
- **無限左ドラッグ履歴読み込み**：通常表示・分割表示・リプレイモードすべてで左端ドラッグ時に過去の足を自動ページ取得（単一ペイン最大 `20,000` 本）。リアルタイム更新や表示位置を乱しません。
- **日時ジャンプ（`Alt + G`）**：分単位の `YYYY-MM-DD HH:mm` を指定して該当バーへ直接移動し、前後区間を双方向ロード＆ハイライト表示。
- **3 列整列の銘柄検索モーダル**：見やすい 3 列表示、カテゴリ・ソース絞り込み、履歴保持、お気に入りスター、フルキーボード操作（`↑` / `↓` / `Enter` / `Esc`）。
- **カスタム時間足＆描画の細部調整**：任意のリサンプリング時間足の作成・お気に入り登録、**1px ヒゲ / 0.80 実体比率**、**価格ライン**・**十字カーソル**の色カスタマイズ、誤操作を防ぐ**平行チャネル中央線のみ移動**判定。
- **オーダーフロー＆ポジションツール**：**Footprint** チャートと **DOM 板情報ラダー**を切替可能。ロング/ショート分離の **4 スライダー損益比率ツール**は軸ロックとフローティングバー座標記憶に対応。
- **効率化ツール群**：スマート描画クリップボード（`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`）、PNG スクショコピー/保存（`Shift + クリック`）、先読みリークなしの CSV 出力、内蔵**カスタムインジケーターエディタ**＆永続的な**個人インジケーターフォルダ**。

### 5. リアルタイム・ペーパートレード＆連続バーリプレイ
- **リアルタイム仮想口座（Paper Trading）**：ライブ配信での複数銘柄バックグラウンド約定、成行＆指値/逆指値注文、SL/TP 編集、建値移動、部分決済、ドテン、レバレッジ / スリッページ / 手数料 / リスク% ロット計算、複数ウィンドウ間のストレージ排他制御、取引履歴 CSV 出力。
- **連続バーリプレイ**：任意の過去時点からの再生、可変速度＆1 本送り、バックグラウンド履歴先読み、複数時間足の未確定足合成、自動/手動チェックポイント保存。

### 6. AI Agent 連携（MCP＆PAT API）
- アカウントメニューからスコープ分離された Personal Access Token（`gzpat_*`）をワンクリック発行。
- 外部 AI Agent（MCP ツールまたは REST API）からローソク足・チャート状態の参照、描画の追加/更新/削除、仮想注文・ポジション管理、価格アラート設定を行え、SSE で全画面にリアルタイム同期されます。

### 7. クロスデバイス同期＆24 時間価格アラート
- `scrypt` パスワードハッシュと `HttpOnly; SameSite=Lax` Cookie セッションを採用し、**外部データベース不要**。
- **SSE（`/api/sync/events`）** によりワークスペース・ウォッチリスト・描画・インジケーター・テンプレート・カスタム時間足・リプレイ保存を静かにリアルタイム同期（リビジョン検証、表示位置保護、ワンクリック Undo 付き）。
- サーバー常駐の 24 時間アラートエンジン（`above` / `below` / `cross_up` / `cross_down`）。オプションでチャート直リンク付きの **WeChat テストアカウント通知**にも対応。

### 8. 軽量 Windows デスクトップクライアント（`Rust + Tauri v2`）
- 同一の WebView2 `user_data_dir` を共有するネイティブ無枠**マルチウィンドウ**構成（認証 Cookie、`localStorage`、`<1ms` `BroadcastChannel` 同期を共有）。
- リロード・最小化・最大化・閉じるボタンを **`36px` 上部タブバー**に統合し、ドラッグ/ダブルクリック最大化、Win11 端リサイズ、Aero Snap に対応。
- **非同期ノンブロッキング・ウィンドウ生成**：WebView2 の `WebMessageReceived` コールバック外で子ウィンドウを生成し、メインスレッドデッドロックを防止。
- **ウィンドウ単位の GPU スリープ**：最小化・トレイ格納時にウィンドウごとに WebView2 `SetIsVisible(false)` を適用（サブモニター最小化がメインモニターに影響せず、WebSocket・SSE・アラートは継続稼働）。
- ウィンドウ単位のリロード制御、トレイの**新規ウィンドウ**、`Alt + Q` 全画面表示/非表示、メインウィンドウのみ状態永続化、外部 `config.json` 設定に対応。

---

## アーキテクチャ＆ディレクトリ構成

- **フロントエンド**：React 19 + TypeScript + Vite + `@luxalgo/vela`（カスタムインジケーター実行エンジン内蔵）+ Lucide Icons
- **バックエンド**：Node.js 22 ネイティブ HTTP/ESM サーバー + `ws`（相場ブリッジ、ディスクキャッシュ、認証、SSE 同期、アラート、MCP API）
- **デスクトップ**：Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web フロントエンド（VelaHost、8 言語 i18n、マルチウィンドウ同期、仮想取引、UI）
├── server/                      # Node.js バックエンド（認証 / 同期 / アラート / MCP API）
│   ├── providers/               # 内蔵公開プロバイダー（registry.mjs、_diskCache.mjs、binance.mjs、okx.mjs、bybit.mjs）
│   └── providers.local/         # 任意の外部/プライベートプラグイン（gitignored、リポジトリ対象外）
├── public/                      # 静的アセット・ブランドアイコン
├── desktop-client/              # Rust + Tauri v2 Windows デスクトップクライアント
│   ├── releases/V1.04/          # アーカイブ済み NSIS インストーラー (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Tauri ホスト、カスタムタイトルバー注入、アイコン＆設定
├── Dockerfile                   # マルチステージ Docker ビルド
├── Dockerfile.prebuilt          # 低メモリ VPS 向け事前ビルド dist/ 軽量イメージ
├── nginx.conf                   # Nginx リバースプロキシ参考設定
├── .env.example                 # 環境変数テンプレート
├── package.json                 # 開発・ビルド用依存関係
└── package.runtime.json         # 本番コンテナ最小ランタイム依存関係
```

---

## ローカル開発

> 必要環境：**Node.js >= 20**

1. **依存関係のインストールと `.env` 作成**

   ```bash
   npm install
   cp .env.example .env
   ```

   必要に応じて `.env` を編集してください（`SESSION_SECRET` の設定を推奨。独自の相場データ API や WeChat 通知を使う場合のみ追記してください）。

2. **バックエンドとフロントエンド開発サーバーの起動**

   ```bash
   # ターミナル 1: 相場ブリッジ・同期・アラートバックエンド（デフォルトポート 3001）
   npm run server

   # ターミナル 2: Vite 開発サーバー（http://localhost:5173/）
   npm run dev
   ```

3. **本番ビルド**

   ```bash
   npm run build
   ```

---

## Docker セルフホストデプロイ

### 方法 1: 標準マルチステージビルド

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

### オプション: 外部 / プライベートプロバイダーのマウント

公開 Docker イメージにはプライベートプロバイダーのコードや依存関係を含めません。フォークを維持せずにカスタムプラグインを読み込むには：

1. ホスト側の `/path/to/providers.local` にプラグイン `.mjs` ファイルと任意の `package.json` を配置し、そのディレクトリ内で `npm install --omit=dev` を実行します（Node.js 22 は `pathToFileURL` 経由で読み込む際に `/app/server/providers.local/node_modules` を自動解決します）。
2. `docker run` に読み取り専用マウントを追加します：

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

`-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir` でディレクトリを上書きできるほか、`ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` で有効なソースを切り替えられます。

### 方法 2: 低メモリ VPS 向け事前ビルドデプロイ

1 GB RAM などメモリに制約のあるサーバーでは、ローカルで `npm run build` を実行して `dist/` を生成し、`Dockerfile.prebuilt` でイメージをビルドします：

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### リバースプロキシの注意点

Caddy や Nginx を前段に配置する場合（[nginx.conf](nginx.conf) 参照）：

- `/ws/market` で WebSocket アップグレードヘッダーを保持してください。
- SSE ストリーム `/api/sync/events` のレスポンスバッファリングを無効にしてください（`proxy_buffering off` / `X-Accel-Buffering: no`）。

---

## Windows デスクトップクライアント

### ビルド済みインストーラー

- 最新版 `V1.04`：[desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- 旧版 `V1.03`：[desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- 旧版 `V1.01`：[desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- 旧版 `V1.00`：[desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### 外部設定ファイル（`config.json`）

初回起動時に実行ファイルと同じディレクトリ（または `%APPDATA%\GZchart\`）の `config.json` を読み込み、存在しない場合は既定値で自動生成します：

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| 項目 | 説明 | 既定値 |
| :--- | :--- | :--- |
| `url` | デスクトップシェルが読み込むセルフホスト GZchart URL | 設定されたサーバー URL |
| `window_title` | ウィンドウとタスクトレイのツールチップ表示名 | `"GZchart"` |
| `always_on_top` | 起動時に常に最前面表示にするか | `false` |
| `close_to_tray` | メインウィンドウを閉じる際にトレイへ格納（サブウィンドウは通常終了） | `true` |
| `custom_titlebar` | `36px` タブバー統合フレームレスタイトルバーを有効化 | `true` |

### ソースからのビルド

Windows 10/11、WebView2 Runtime、Rust（`stable-msvc`）、Visual Studio C++ Build Tools が必要です：

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## キーボードショートカット

| 対象 | ショートカット | 操作 |
| :--- | :--- | :--- |
| チャート | `Alt + G` | 指定日時（分単位）へジャンプ |
| チャート | `Alt + A` | カーソル/現在値で価格アラートを素早く作成 |
| チャート | `Shift + F` | キャンバス全画面切替 |
| 描画 | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | コピー / スマート貼り付け / 元に戻す |
| スクショ | `Shift + カメラアイコンをクリック` | PNG 保存（通常クリックはクリップボードコピー） |
| バーリプレイ | `Space` / `→` | 再生・一時停止 / 1 本送り |
| タブ | ダブルクリック / `F2` | インライン名変更（空欄で自動 `銘柄 · 時間足`） |
| デスクトップ | `Alt + Q` | 全ウィンドウの一括表示 / 非表示 |
| デスクトップ | `F5` / `Ctrl + R` | アクティブウィンドウ再読み込み |
| デスクトップ | `F11` | ネイティブ全画面切替 |

---

## 多言語対応（i18n）

GZchart は **8 種類のインターフェース＆チャートエンジン言語** にネイティブ対応しています。**チャート設定 → 言語（Language）**（`⚙` → **Language**）から再読み込みなしで即座に切り替えられ、`@luxalgo/vela` エンジン・トップバー・サイドパネル・設定ダイアログ・ペーパートレード・検索モーダルが一括で更新されます。設定は `localStorage` に自動保存され、複数タブ/ウィンドウ間でも同期されます。非デフォルト言語パック（`src/i18n/locales/*` および `@luxalgo/vela/locales/*`）はオンデマンドで遅延読み込みされます。

| 言語 | ネイティブ表記 | ロケールコード |
| :--- | :--- | :--- |
| 簡体字中国語 | 简体中文 | `zh-Hans` |
| 繁体字中国語 | 繁體中文 | `zh-Hant` |
| 英語 | English | `en` |
| 日本語 | 日本語 | `ja` |
| 韓国語 | 한국어 | `ko` |
| スペイン語 | Español | `es` |
| ポルトガル語（ブラジル） | Português | `pt-BR` |
| フランス語 | Français | `fr` |
