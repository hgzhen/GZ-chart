# 部署到 VPS 指南

本项目包含前端构建产物（`dist/`）与统一 TradingView 行情转发后端（`server/index.mjs`，负责 `/api/tv/*` 与 `/ws/tv`）。

## 方式一：Docker 一键部署（推荐）

将项目上传到 VPS 后，在项目根目录执行：

```bash
docker build -t dmcharts-local .
docker run -d --name dmcharts -p 8080:8080 --restart unless-stopped dmcharts-local
```

如果需要使用你的 TradingView 付费账号获取更深历史或去除匿名延迟，可附带环境变量：

```bash
docker run -d --name dmcharts -p 8080:8080 \
  -e TV_SESSION=你的sessionid \
  -e TV_SIGNATURE=你的sessionid_sign \
  --restart unless-stopped dmcharts-local
```

随后访问 `http://你的VPS_IP:8080` 即可（如需绑定域名与 HTTPS，可用外层 Nginx 参考 [nginx.conf](file:///e:/Work/agy/nginx.conf) 反代到 `127.0.0.1:8080`，注意保留 `/ws/tv` 的 WebSocket 转发）。

## 方式二：直接用 Node.js 在 VPS 上运行

```bash
npm ci
npm run build
PORT=8080 npm start
```
