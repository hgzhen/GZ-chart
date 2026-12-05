# DM Orderflow Charts (`dmcharts-local`) 更新修改报告

> 记录范围：基于 `PROJECT_HANDOFF.md` 基线之后的新增功能与交互优化（含本地开发验证与 VPS 线上同步）。

---

## 一、历史指定时间（分钟级）跳转与多布局时间同步

### 1. 功能能力
- **分钟级精确跳转（`Alt + G`）**：
  - 入口：顶部标签栏「跳转时间」按钮（`WorkspaceTabStrip.tsx`）、全局快捷键 `Alt + G`（`App.tsx`）、画布与时间轴右键菜单（`orderflowPlugins.ts`：`dm-goto-time-axis` / `dm-goto-time-body`），以及回放条（`ReplayBar.tsx`）内的分钟级时间输入。
  - 弹窗（`GoToTimeModal.tsx`）：支持年月日时分输入、快速粘贴 `YYYY-MM-DD HH:mm`、相对快捷偏移、时区切换（默认跟随图表当前显示时区，可切换本地时区或 UTC），并支持「浏览历史K线」与「从此处开启回放」双模式。
- **未加载区间前后双向窗口拉取与边缘自动续载**：
  - 在 `tradingViewProvider.ts` 实现 `fetchHistoricalWindow`（以目标时间为中心拉取前 750 根 + 后 750 根 K 线，针对 cTrader 休市/周末自动扩窗重试），以及 `fetchOlderHistoricalBars` / `fetchNewerHistoricalBars`。
  - 在 `historicalJump.ts`（`createHistoricalJumpManager`）中：目标若已在本地缓存范围内直接居中定位不重复请求；超出当前缓存时切换为独立历史浏览模式（通过 `WeakMap` 抑制 `orchestrator.startLive()` 自动跳回实时），左右平移距边界 `<= 80` 根时自动向前/向后补拉历史 K 线。
- **底部非遮挡状态胶囊（`HistoricalStatusBar.tsx`）**：
  - 通过 Portal 嵌入 `.vela-widget-bottombar`（替代早先遮挡顶栏指标与 K 线的浮窗），并在全屏状态下于右下角提供轻量返回实时胶囊（`.of-hist-fs-pill`）。
  - 展开菜单提供：清除图表定位竖线标记、跳转其他历史时间、从当前位置开启 K 线回放、回到最新实时行情。
- **定位竖线标记与切周期状态保持**：
  - `jumpHighlightOverlay.ts` 注册渲染层 `jump-target-highlight`，高亮目标柱并绘制虚线竖标及顶部时间徽章。
  - 在 `historicalJump.ts` 中记录 `highlightDismissed`：清除竖线后即使切换时间周期（`market:changed`）或在多布局下联动补拉历史（`syncPeersToRange`），也不会误重绘已清除的竖线标记；仅在用户主动发起下一次 `jumpToTimestamp` 时重新显示。
- **双/多布局时间平移缩放联动**：
  - 在 `VelaHost.tsx` 扩展布局同步菜单 `ws.syncRows`，新增「时间（平移与缩放）」（`viewport`）开关并默认开启（一次性初始化标记 `dmcharts-vp-sync-init:${persistKey}`）。
  - 跳转历史时间、平移/缩放、开启 `viewport` 同步或退出历史浏览回到实时，均自动联动同步组内全部图表布局。

### 2. 涉及文件
- 新增：`src/chart/timezoneUtils.ts`、`src/chart/historicalJump.ts`、`src/chart/jumpHighlightOverlay.ts`、`src/components/GoToTimeModal.tsx`、`src/components/HistoricalStatusBar.tsx`
- 修改：`src/chart/tradingViewProvider.ts`、`src/chart/orderflowPlugins.ts`、`src/chart/VelaHost.tsx`、`src/components/WorkspaceTabStrip.tsx`、`src/components/ReplayBar.tsx`、`src/App.tsx`、`src/styles/dmcharts.css`

---

## 二、图表绘图复制/粘贴与一键复制截图到剪贴板

### 1. 绘图完整复制与智能粘贴
- **共享剪贴板（`src/chart/drawingClipboard.ts`）**：
  - 新增内存 + `localStorage`（`dmcharts-drawing-clipboard-v1`）双持久化剪贴板，支持跨布局、跨时间周期、跨品种及多标签页共享。
  - 解决 Vela 原生仅限画布获焦时才监听 `Ctrl+V` 及原生中文将 `Duplicate` 译为「复制」导致的认知混淆问题：
    - 全局接管 `Ctrl+C` / `Ctrl+V`（存在浏览器文字选区或焦点在输入框/弹窗内时自动让行给文本操作）。
    - 在选中绘图浮动工具栏与设置框注册 `dm-copy-drawing`（「复制绘图 (Ctrl+C)」）；在画布右键菜单注册 `dm-copy-context-drawing` 与 `dm-paste-drawings`（「粘贴绘图 (Ctrl+V)」）。
    - 将 Vela 原生 `drawing.bar.duplicate` / `widget.objectTree.duplicate` 文案明确区分改为「克隆 (原位复制)」。
  - **智能坐标映射**：
    - 通过右键菜单粘贴时，锚定落点至鼠标右键位置。
    - 通过 `Ctrl+V` 粘贴时，若目标图表为同品种且原绘图处于可视范围，精确保留原始时间戳与价格坐标；若已滚出可视区域或跨品种粘贴，则自动居中到当前视口并按价格比例换算区间（保留百分比幅度与盈亏比），同时支持 `Ctrl+Z` 单步撤销。

### 2. 截图改为直接复制 PNG 到剪贴板
- **顶部相机按钮与快捷键升级（`orderflowPlugins.ts` + `drawingClipboard.ts`）**：
  - 覆写 Vela 原生顶部栏 `screenshot` 槽位（同步作用于相机按钮、移动端菜单与 `Ctrl+Alt+S` 快捷键），调用 `copyWorkspaceScreenshot` 将单图或多布局合成图像转为 PNG `Blob` 写入系统剪贴板，复制成功后可直接 `Ctrl+V` 粘贴发送。
  - 保留本地下载回退：按住 `Shift + 点击` 相机按钮仍可直接下载 PNG；若访问环境不支持剪贴板写入（如非 HTTPS 局域网 IP），自动降级为下载 PNG 并给出 Toast 提示。

### 3. 涉及文件
- 新增：`src/chart/drawingClipboard.ts`
- 修改：`src/chart/orderflowPlugins.ts`、`src/chart/VelaHost.tsx`

---

## 三、多头/空头仓位工具优化（浮窗记忆 + TradingView 风格 4 滑块）

### 1. 仓位浮动设置栏避让文字与固定位置记忆
- 在 `src/chart/positionTools.ts` 新增 `installDrawingPopupMemoryPatch`（注入 `DrawingSettingsPopup.prototype`）：
  - **默认智能避让**：未保存固定坐标时，点击仓位绘图优先将浮动工具栏（`.vela-dpop`）置于仓位框**下方**（`anchor.y + anchor.h + 10`），避免遮挡顶部「盈利 / 亏损 / 仓位」信息文字；若下方空间不足才置于上方并预留 `44px` 标签高度。
  - **拖动位置记忆**：拖动左侧抓手（`.vela-dpop-grip`）超过 `3px` 后松手，自动将 `{ left, top }` 持久化至 `localStorage`（`dmcharts-dpop-pos-v1`）；后续点击任意仓位/绘图（含刷新页面后）都会停留在你放置的固定位置，并在容器缩窄时自动钳制不溢出边界。
  - **双击复位**：双击左侧抓手即可清除记忆坐标，立即恢复默认智能避让位置。

### 2. TradingView 风格 4 滑块布局与轴向约束
- 在 `src/chart/positionTools.ts` 的 `installPositionDirectionLock` 中覆写 `PositionTool.prototype.handlePoints` 与 `dragHandle`（保持索引 `0/1/2` 与 Vela `box(proj)` 几何兼容）：
  - `0`（左中）：`[xLeft, yEntry]` —— 拖动可同时调整开仓价与左边界时间（受方向锁与右边界约束）。
  - `1`（左止损）：`[xLeft, yStop]` —— 拖动**仅修改止损价**，锁定左边界时间不偏移。
  - `2`（左止盈）：`[xLeft, yTarget]` —— 拖动**仅修改止盈价**，锁定左边界时间不偏移。
  - `3`（右中）：`[xRight, yEntry]` —— 拖动**仅左右拉伸时间宽度**，锁定入场价与止盈/止损价不被误改。
- `wireSplitPositionTools` 初始化时会对工作区全部单元格的既有仓位实例执行 `installLockOnExisting`，确保多布局及历史持久化恢复的仓位立即生效。

### 3. 涉及文件
- 修改：`src/chart/positionTools.ts`

---

## 四、构建与线上部署规范校验
- 每次上线均在本地执行 `npm run build`（`tsc -b && vite build`）生成 `dist/` 后再同步至 VPS，遵守 `PROJECT_HANDOFF.md` 红线（不触碰 `sb.service` / `/opt/dmcharts/.env` / `/opt/dmcharts/cache`）。
