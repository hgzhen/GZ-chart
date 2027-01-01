<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <strong>한국어</strong> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    오픈소스 셀프호스트 차팅 터미널 — Binance, OKX, Bybit 공개 피드 내장, 플러그인형 데이터 공급자, 바 리플레이, 모의투자, 커스텀 지표 스크립트 및 AI Agent MCP 지원<br />
    네이티브 프레임리스 멀티윈도우를 지원하는 경량 <strong>Rust + Tauri v2</strong> Windows 데스크톱 클라이언트 포함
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

## 주요 기능

### 1. 내장 공개 피드 및 플러그인형 공급자 아키텍처
- **즉시 사용 가능한 공개 API 공급자(API 키 불필요)**:
  - **Binance**: USD-M / Coin-M 선물 및 현물(REST 과거 페이지네이션, WebSocket 실시간 봉/시세/호가, 요청 제한 보호).
  - **OKX**: 무기한 스왑 및 현물(다중 페이지 REST 과거 조회, WebSocket `business` 캔들 및 `public` 티커/호가 스트림).
  - **Bybit**: 리니어 / 인버스 무기한 및 현물(커서 기반 종목 동기화, REST 과거 조회, WebSocket snapshot+delta 병합).
- **플러그인 레지스트리(`server/providers/registry.mjs`)**: `server/providers/` 내장 공급자와 `server/providers.local/`(`.gitignore` 대상, `GZCHART_EXTRA_PROVIDERS_DIR`로 재정의 가능) 외부/비공개 플러그인을 자동 탐색합니다. `.env`의 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`로 소스를 토글할 수 있으며, 프론트엔드는 `GET /api/market/providers`에서 탭·카테고리·배지·기능을 동적으로 불러옵니다.
- **용량 제한 로컬 디스크 캐시 및 UTC 00:00 기준**: 공유 LRU 메모리 + 디바운스 원자적 디스크 캐시(`server/providers/_diskCache.mjs`, 공급자별 봉 수 및 파일 수 제한), 자동 재연결, 합성 주기 리샘플링(`45m` / `3h` / `8h` / `3d`), 통합 **UTC 00:00** 일간 변동률 계산을 제공합니다.

### 2. 브라우저형 탭 바 및 멀티스크린 동기화
- **브라우저 스타일 멀티 워크스페이스 상단 탭 바(`36px`)**:
  - 스마트 라벨: 사용자 지정 이름은 유지하고, 새 탭은 실시간 `종목 · 주기`를 자동 표시합니다.
  - 더블클릭 / `F2` 인라인 이름 변경(빈 값 Enter 시 자동 표시 복귀), 마우스 휠 클릭 닫기, 탭 복제, **최대 5단계 닫힌 탭 복구 스택** 및 지연 저장소 정리.
  - 원클릭 **독립 창 분리** 시 워크스페이스 스냅샷을 복제하여 창 간 드로잉/레이아웃 덮어쓰기를 방지합니다.
- **밀리초 미만 멀티스크린 동기화(`BroadcastChannel`)**:
  - 탭을 우클릭하여 **색상 동기화 그룹**(파랑 / 초록 / 주황 / 보라)을 지정하고, 연결된 창 수 및 하트비트 기반 만료 정리를 제공합니다.
  - 그룹별 4개 독립 토글: **십자선**(동일 종목 수평 가격선 동기화 포함), **종목**, **주기**, **시간 범위 이동 및 확대/축소**.

### 3. 미니멀 모바일 시세 보기 레이아웃
- 좁은 화면(`<= 640px`)에서 자동으로 깔끔한 `44px` 단일 행 헤더로 전환되어 현재 종목, 실시간 가격, 워크스페이스 전환, 관심종목, 알림, 테마 전환만 표시합니다.
- 데스크톱 전용 바(탭 바, 측면 아이콘 레일, 리플레이, 모의투자, 내보내기/스크린샷)를 숨겨 캔들 차트에 **화면 너비 100%**를 확보합니다.
- Vela 네이티브 글래스 모바일 하단 바, 전체 너비 오버레이 관심종목/알림 드로어(종목 선택 시 자동 닫힘), 바텀 시트 종목 검색 모달, `100dvh`, 안전 영역 여백을 지원합니다.

### 4. 전문 차팅, 오더플로우 및 커스텀 지표 스크립트
- **무한 왼쪽 드래그 과거 데이터 로딩**: 실시간 차트·분할 레이아웃·리플레이 모드에서 왼쪽 끝으로 드래그 시 이전 봉을 자동 페이지네이션(창당 최대 `20,000`봉). 실시간 업데이트나 시점을 방해하지 않습니다.
- **시간 이동(`Alt + G`)**: 분 단위 `YYYY-MM-DD HH:mm` 타임스탬프로 즉시 이동하며 양방향 구간 로딩 및 하이라이트 마커를 제공합니다.
- **3열 정렬 종목 검색 모달**: 깔끔한 3열 정렬, 실제 카테고리 및 소스 필터, 최근 검색 기록, 즐겨찾기 별표, 전체 키보드 탐색(`↑` / `↓` / `Enter` / `Esc`).
- **커스텀 주기 및 렌더링 디테일**: 임의 리샘플링 주기 생성 및 즐겨찾기, **1px 꼬리 / 0.80 캔들 몸통 비율**, **가격선** 및 **십자선** 색상 커스터마이징, 오조작 방지를 위한 **평행 채널 중앙선 전용 이동 선택**.
- **오더플로우 및 포지션 도구**: **Footprint** 차트와 **DOM 호가 사다리** 전환, 축 잠금 및 플로팅 툴바 위치 기억을 지원하는 롱/숏 분리 **4 슬라이더 손익비 도구**.
- **생산성 도구 모음**: 스마트 드로잉 클립보드(`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`), PNG 스크린샷 복사/다운로드(`Shift + 클릭`), 미래 참조 없는 CSV 내보내기, 내장 **커스텀 지표 스크립트 에디터** 및 영구 **개인 지표 폴더**.

### 5. 실시간 모의투자 및 연속 바 리플레이
- **실시간 가상 계좌(Paper Trading)**: 라이브 피드 기반 다중 종목 백그라운드 체결, 시장가 및 지정가/역지정가 주문, SL/TP 편집, 본절 이동, 부분 청산, 스위칭, 레버리지 / 슬리피지 / 수수료 / 리스크 % 수량 설정, 다중 창 저장소 동시성 제어, 체결 내역 CSV 내보내기.
- **연속 바 리플레이**: 임의 과거 시점 절단, 배속 재생 및 1봉 이동, 백그라운드 과거 데이터 선행 로딩, 다중 주기 미완성 봉 합성, 자동/수동 체크포인트 저장.

### 6. AI Agent 연동(MCP 및 PAT API)
- 계정 메뉴에서 권한이 분리된 Personal Access Token(`gzpat_*`)을 바로 발급할 수 있습니다.
- 외부 AI Agent(MCP 도구 또는 REST API)가 캔들 및 차트 상태 조회, 드로잉 추가/수정/삭제, 모의 주문 및 포지션 관리, 가격 알림 설정을 수행하고 SSE로 모든 창에 실시간 동기화됩니다.

### 7. 크로스 디바이스 클라우드 동기화 및 24시간 가격 알림
- `scrypt` 비밀번호 해싱과 `HttpOnly; SameSite=Lax` 쿠키 세션을 사용하여 **외부 데이터베이스가 필요 없습니다**.
- **SSE(`/api/sync/events`)** 를 통한 실시간 조용한 동기화(워크스페이스, 관심종목, 드로잉, 지표, 템플릿, 커스텀 주기, 리플레이 저장 포함) — 리비전 보호, 뷰포트 유지, 원클릭 Undo 지원.
- 서버 측 24시간 상시 알림 엔진(`above` / `below` / `cross_up` / `cross_down`) 및 차트 바로가기 링크가 포함된 선택형 **WeChat 테스트 계정 알림**.

### 8. 경량 Windows 데스크톱 클라이언트(`Rust + Tauri v2`)
- 동일한 WebView2 `user_data_dir`을 공유하는 네이티브 프레임리스 **멀티윈도우** 셸(인증 쿠키, `localStorage`, `<1ms` `BroadcastChannel` 동기화 공유).
- 새로고침·최소화·최대화·닫기 버튼을 **`36px` 상단 탭 바**에 통합하고 드래그/더블클릭 최대화, Win11 가장자리 크기 조절, Aero Snap을 지원합니다.
- **비동기 논블로킹 창 생성**: WebView2 `WebMessageReceived` 콜백 외부에서 새 창을 생성하여 메인 스레드 데드락을 방지합니다.
- **창별 독립 GPU 절전**: 최소화 또는 트레이 숨김 시 창별로 WebView2 `SetIsVisible(false)` 호출(보조 모니터 최소화가 주 모니터에 영향 없음, WebSocket·SSE·알림 유지).
- 창별 새로고침 쓰로틀링, 트레이 **새 창**, `Alt + Q` 전역 표시/숨김, 메인 창 전용 상태 저장 필터링, 외부 `config.json` 설정 지원.

---

## 아키텍처 및 디렉토리 구조

- **프론트엔드**: React 19 + TypeScript + Vite + `@luxalgo/vela`(커스텀 지표 스크립트 런타임 내장) + Lucide Icons
- **백엔드**: Node.js 22 네이티브 HTTP/ESM 서버 + `ws`(시세 브리지, 디스크 캐시, 인증, SSE 동기화, 알림 엔진, MCP API)
- **데스크톱**: Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Web 프론트엔드(VelaHost, 8개 언어 i18n, 멀티윈도우 동기화, 모의투자, UI)
├── server/                      # Node.js 백엔드(인증 / 동기화 / 알림 / MCP API)
│   ├── providers/               # 내장 공개 플러그인(registry.mjs, _diskCache.mjs, binance.mjs, okx.mjs, bybit.mjs)
│   └── providers.local/         # 선택형 외부/비공개 플러그인(gitignored, 저장소 미포함)
├── public/                      # 정적 자산 및 브랜드 아이콘
├── desktop-client/              # Rust + Tauri v2 Windows 데스크톱 클라이언트
│   ├── releases/V1.04/          # 아카이브된 NSIS 설치 파일 (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Tauri 호스트, 커스텀 타이틀바 주입, 아이콘 및 설정
├── Dockerfile                   # 멀티스테이지 Docker 빌드
├── Dockerfile.prebuilt          # 저메모리 VPS용 사전 빌드 dist/ 경량 이미지
├── nginx.conf                   # Nginx 리버스 프록시 참고 설정
├── .env.example                 # 환경 변수 템플릿
├── package.json                 # 개발 및 빌드 의존성
└── package.runtime.json         # 프로덕션 컨테이너 최소 런타임 의존성
```

---

## 로컬 개발

> 필수 요구 사항: **Node.js >= 20**

1. **의존성 설치 및 `.env` 생성**

   ```bash
   npm install
   cp .env.example .env
   ```

   필요에 따라 `.env`를 설정하세요(`SESSION_SECRET` 권장, 개인 시세 API 또는 WeChat 푸시 사용 시 추가).

2. **백엔드 및 프론트엔드 개발 서버 실행**

   ```bash
   # 터미널 1: 시세 브리지, 동기화 및 알림 백엔드(기본 포트 3001)
   npm run server

   # 터미널 2: Vite 개발 서버(http://localhost:5173/)
   npm run dev
   ```

3. **프로덕션 빌드**

   ```bash
   npm run build
   ```

---

## Docker 셀프호스트 배포

### 방법 1: 표준 멀티스테이지 빌드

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

### 선택 사항: 외부 / 비공개 공급자 플러그인 마운트

공개 Docker 이미지에는 비공개 공급자 코드와 의존성이 포함되지 않습니다. 포크 없이 커스텀 플러그인을 로드하려면:

1. 호스트 `/path/to/providers.local`에 플러그인 `.mjs` 파일과 선택형 `package.json`을 두고 해당 디렉토리에서 `npm install --omit=dev`를 실행합니다(Node.js 22가 `pathToFileURL` 로드 시 `/app/server/providers.local/node_modules`를 자동 해석합니다).
2. `docker run`에 읽기 전용 볼륨 마운트를 추가합니다:

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

`-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir`로 경로를 변경하거나 `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`로 소스를 필터링할 수 있습니다.

### 방법 2: 저메모리 VPS 사전 빌드 배포

1 GB RAM 등 메모리가 제한된 서버에서는 로컬에서 `npm run build`로 `dist/`를 생성한 뒤 `Dockerfile.prebuilt`를 사용하세요:

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### 리버스 프록시 유의사항

Caddy 또는 Nginx를 앞에 둘 경우([nginx.conf](nginx.conf) 참고):

- `/ws/market`의 WebSocket 업그레이드 헤더를 유지하세요.
- SSE 스트림 `/api/sync/events`의 응답 버퍼링을 비활성화하세요(`proxy_buffering off` / `X-Accel-Buffering: no`).

---

## Windows 데스크톱 클라이언트

### 사전 빌드 설치 파일

- 최신 `V1.04`: [desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- 이전 `V1.03`: [desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- 이전 `V1.01`: [desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- 이전 `V1.00`: [desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### 외부 설정 파일(`config.json`)

최초 실행 시 실행 파일 디렉토리(또는 `%APPDATA%\GZchart\`)에서 `config.json`을 읽고 없으면 기본값을 생성합니다:

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| 필드 | 설명 | 기본값 |
| :--- | :--- | :--- |
| `url` | 데스크톱 셸이 로드하는 셀프호스트 GZchart 주소 | 설정된 서버 URL |
| `window_title` | 창 및 시스템 트레이 툴팁 제목 | `"GZchart"` |
| `always_on_top` | 시작 시 항상 위 고정 여부 | `false` |
| `close_to_tray` | 메인 창 닫기 시 트레이로 숨김(보조 창은 정상 종료) | `true` |
| `custom_titlebar` | `36px` 상단 탭 바 통합 프레임리스 타이틀바 사용 | `true` |

### 소스에서 빌드

Windows 10/11, WebView2 Runtime, Rust(`stable-msvc`), Visual Studio C++ Build Tools가 필요합니다:

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## 키보드 단축키

| 범위 | 단축키 | 동작 |
| :--- | :--- | :--- |
| 차트 | `Alt + G` | 과거 특정 날짜/시간 이동(분 단위) |
| 차트 | `Alt + A` | 커서/현재가에서 빠른 가격 알림 생성 |
| 차트 | `Shift + F` | 캔버스 전체 화면 전환 |
| 드로잉 | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | 복사 / 스마트 붙여넣기 / 실행 취소 |
| 스크린샷 | `Shift + 카메라 아이콘 클릭` | PNG 다운로드(기본 클릭은 클립보드 복사) |
| 바 리플레이 | `Space` / `→` | 재생/일시정지 / 1봉 앞으로 이동 |
| 탭 | 더블클릭 / `F2` | 인라인 이름 변경(빈 값이면 자동 `종목 · 주기`) |
| 데스크톱 | `Alt + Q` | 모든 창 전역 표시 / 숨김 |
| 데스크톱 | `F5` / `Ctrl + R` | 현재 창 새로고침 |
| 데스크톱 | `F11` | 네이티브 창 전체 화면 전환 |

---

## 다국어 지원(i18n)

GZchart는 **8개 인터페이스 및 차트 엔진 언어**를 기본 지원합니다. **차트 설정 → 언어(Language)**(`⚙` → **Language**)에서 페이지 새로고침 없이 즉시 전환할 수 있으며, `@luxalgo/vela` 엔진·상단 바·사이드 패널·설정 대화상자·모의투자·검색 모달이 동시에 갱신됩니다. 설정은 `localStorage`에 자동 저장되고 탭/창 간 동기화되며, 비기본 언어 팩(`src/i18n/locales/*` 및 `@luxalgo/vela/locales/*`)은 필요 시 지연 로딩됩니다.

| 언어 | 기본 표기 | 로케일 코드 |
| :--- | :--- | :--- |
| 중국어(간체) | 简体中文 | `zh-Hans` |
| 중국어(번체) | 繁體中文 | `zh-Hant` |
| 영어 | English | `en` |
| 일본어 | 日本語 | `ja` |
| 한국어 | 한국어 | `ko` |
| 스페인어 | Español | `es` |
| 포르투갈어(브라질) | Português | `pt-BR` |
| 프랑스어 | Français | `fr` |
