<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <strong>Português</strong> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    Terminal de gráficos de código aberto e auto-hospedado — feeds públicos integrados da Binance, OKX e Bybit, plugins de dados intercambiáveis, replay de barras, paper trading, scripts de indicadores personalizados e MCP para agentes de IA.<br />
    Acompanhado de um cliente desktop leve para Windows em <strong>Rust + Tauri v2</strong> com suporte nativo a múltiplas janelas sem bordas.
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

## Principais recursos

### 1. Feeds públicos integrados e arquitetura de provedores por plugins
- **Provedores de API pública prontos para uso (sem chave de API)**:
  - **Binance**: Futuros USD-M / Coin-M e Spot (paginação histórica REST, barras/cotações/profundidade em tempo real via WebSocket, proteção contra limite de requisições).
  - **OKX**: Perpétuos e Spot (histórico REST multipágina, streams WebSocket de velas `business` e ticker/livro `public`).
  - **Bybit**: Perpétuos Linear / Inverse e Spot (sincronização de ativos por cursor, paginação histórica REST, WebSocket snapshot+delta).
- **Registro de plugins (`server/providers/registry.mjs`)**: descobre automaticamente provedores internos em `server/providers/` e plugins externos/privados opcionais em `server/providers.local/` (ignorado pelo Git; configurável via `GZCHART_EXTRA_PROVIDERS_DIR`). Ative ou desative fontes com `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` no `.env`; o frontend descobre abas, categorias, emblemas e recursos dinamicamente via `GET /api/market/providers`.
- **Cache local em disco limitado e referência diária UTC 00:00**: memória LRU compartilhada + cache atômico em disco com debounce (`server/providers/_diskCache.mjs`, com limite de barras e arquivos por provedor), reconexões automáticas, reamostragem de tempos gráficos compostos (`45m` / `3h` / `8h` / `3d`) e variação diária unificada em **UTC 00:00**.

### 2. Barra de abas estilo navegador e sincronização multitela
- **Barra superior de múltiplos espaços de trabalho (`36px`)**:
  - Rótulos inteligentes: preserva nomes personalizados enquanto novas abas acompanham automaticamente `Ativo · Tempo gráfico`.
  - Renomear com clique duplo / `F2` (limpar + Enter volta ao modo automático), fechar com clique do meio, duplicar abas e **pilha limitada de 5 passos para desfazer fechamento** com limpeza adiada.
  - **Destacar em janela independente** clona um snapshot isolado do espaço de trabalho para evitar sobrescrita de desenhos/layout entre janelas.
- **Sincronização multitela submilissegundo (`BroadcastChannel`)**:
  - Clique com o botão direito em qualquer aba para atribuir **grupos de cor** (Azul / Verde / Laranja / Roxo) com contagem ao vivo de janelas conectadas e limpeza por heartbeat.
  - 4 opções independentes por grupo: **Cursor em cruz** (com linha horizontal de preço em ativos iguais), **Ativo**, **Tempo gráfico** e **Pan & zoom do intervalo**.

### 3. Layout mobile minimalista para acompanhar o mercado
- Telas estreitas (`<= 640px`) alternam automaticamente para um cabeçalho limpo de `44px` em linha única exibindo ativo atual, preço em tempo real, troca rápida de espaço, Lista de observação, Alertas e Tema.
- Oculta barras exclusivas de desktop (abas, barra lateral, replay, paper trading, exportar/captura) para devolver **100% da largura** ao gráfico de velas.
- Integra-se com a barra inferior de vidro nativa do Vela, gavetas em largura total (fecham automaticamente ao selecionar ativo), busca inferior, `100dvh` e áreas seguras.

### 4. Gráficos profissionais, fluxo de ordens e scripts personalizados
- **Paginação histórica infinita para a esquerda**: carrega barras mais antigas sob demanda em gráficos ao vivo, layouts divididos e replay (até `20.000` barras/painel) sem interromper atualizações ou pular a visão.
- **Ir para data/hora (`Alt + G`)**: salta diretamente para qualquer marca `YYYY-MM-DD HH:mm` com carregamento bidirecional e marcador vertical destacado.
- **Busca de ativos em 3 colunas**: alinhamento limpo, filtros reais de categoria e fonte, histórico recente, favoritos com estrela e navegação completa por teclado (`↑` / `↓` / `Enter` / `Esc`).
- **Tempos gráficos personalizados e acabamento visual**: crie e favorite qualquer tempo reamostrado, **pavios de 1px / corpo 0,80**, cores personalizáveis para **linha de preço** e **cursor**, e **seleção exclusiva pela linha central em canais paralelos** para evitar arrastos acidentais.
- **Orderflow e ferramentas de posição**: alterne entre gráficos **Footprint** e livro **DOM**, além de ferramentas **Long/Short de 4 controles deslizantes** com trava de eixo e posição persistente.
- **Produtividade**: área de transferência inteligente de desenhos (`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`), copiar/baixar captura PNG (`Shift + clique`), exportação CSV sem vazamento futuro e **editor de indicadores personalizados** com **pasta pessoal** persistente.

### 5. Paper trading em tempo real e replay contínuo de barras
- **Conta virtual em tempo real (Paper Trading)**: execução em segundo plano multiativo com cotações ao vivo, ordens a mercado e limite/stop, edição de SL/TP, mover para breakeven, fechamento parcial, inversão de posição, alavancagem/slippage/taxa/risco % configuráveis, coordenação entre janelas e exportação CSV.
- **Replay contínuo de barras**: corte em qualquer ponto histórico, velocidade variável e avanço barra a barra, pré-carregamento automático para trás, síntese multitempo de velas abertas e pontos de controle automáticos ou manuais.

### 6. Integração com agentes de IA (MCP e API PAT)
- Emita Personal Access Tokens (`gzpat_*`) com escopo isolado diretamente pelo menu da conta.
- Permite que agentes de IA externos (via ferramentas MCP ou API REST) consultem velas e estado do gráfico, adicionem/atualizem/excluam desenhos, gerenciem ordens/posições virtuais e configurem alertas de preço — sincronizados em tempo real via SSE.

### 7. Sincronização em nuvem entre dispositivos e alertas 24/7
- Hash de senhas `scrypt` e sessões por cookie `HttpOnly; SameSite=Lax`, **sem necessidade de banco de dados externo**.
- **SSE (`/api/sync/events`)** para sincronização silenciosa entre dispositivos (espaços, listas, desenhos, indicadores, modelos, tempos personalizados e replays salvos) com proteção de revisão, visão e desfazer em 1 clique.
- Motor de alertas no servidor 24/7 (`above` / `below` / `cross_up` / `cross_down`) com notificações opcionais via **conta de teste do WeChat** contendo links diretos para o gráfico.

### 8. Cliente desktop leve para Windows (`Rust + Tauri v2`)
- Janelas nativas sem bordas **multijanela** compartilhando o mesmo `user_data_dir` do WebView2 (cookies, `localStorage` e sincronização `BroadcastChannel` `<1ms`).
- Controles de recarregar, minimizar, maximizar e fechar integrados à **barra superior de `36px`** com arraste, clique duplo para maximizar, redimensionamento Win11 e Aero Snap.
- **Criação assíncrona não bloqueante de janelas** fora do callback `WebMessageReceived` (evita travamentos da thread principal do Tauri/WebView2).
- **Suspensão de GPU por janela**: minimizar ou ocultar na bandeja chama `SetIsVisible(false)` por janela sem pausar o monitor principal nem interromper WebSockets, SSE ou alertas.
- Limite de recarga por janela, **Nova janela** na bandeja, atalho global `Alt + Q`, persistência exclusiva da janela principal e configuração externa `config.json`.

---

## Arquitetura e estrutura de diretórios

- **Frontend**: React 19 + TypeScript + Vite + `@luxalgo/vela` (com runtime de scripts de indicadores) + Lucide Icons
- **Backend**: Servidor nativo HTTP/ESM em Node.js 22 + `ws` (bridge de mercado, cache em disco, autenticação, sincronização SSE, alertas, API MCP)
- **Desktop**: Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Frontend web (VelaHost, i18n 8 idiomas, sync multijanela, paper trading, UI)
├── server/                      # Backend Node.js (Auth / Sync / Alertas / API MCP)
│   ├── providers/               # Plugins públicos internos (registry.mjs, _diskCache.mjs, binance.mjs, okx.mjs, bybit.mjs)
│   └── providers.local/         # Plugins externos/privados opcionais (gitignored, fora do repositório)
├── public/                      # Recursos estáticos e ícones da marca
├── desktop-client/              # Cliente Windows Rust + Tauri v2
│   ├── releases/V1.04/          # Instalador NSIS arquivado (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Host Tauri, barra de título personalizada, ícones e config
├── Dockerfile                   # Build Docker multiestágio
├── Dockerfile.prebuilt          # Imagem leve com dist/ pré-compilado para VPS com pouca RAM
├── nginx.conf                   # Configuração de referência para Nginx
├── .env.example                 # Modelo de variáveis de ambiente
├── package.json                 # Dependências de desenvolvimento e build
└── package.runtime.json         # Dependências mínimas de execução em produção
```

---

## Desenvolvimento local

> Pré-requisitos: **Node.js >= 20**

1. **Instale as dependências e crie o `.env`**

   ```bash
   npm install
   cp .env.example .env
   ```

   Configure o `.env` conforme necessário (recomenda-se `SESSION_SECRET`; adicione credenciais próprias ou configurações do WeChat se usar).

2. **Inicie os servidores de backend e frontend**

   ```bash
   # Terminal 1: bridge de mercado, sincronização e alertas (porta padrão 3001)
   npm run server

   # Terminal 2: servidor de desenvolvimento Vite (http://localhost:5173/)
   npm run dev
   ```

3. **Build de produção**

   ```bash
   npm run build
   ```

---

## Implantação auto-hospedada com Docker

### Opção 1: Build padrão multiestágio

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

### Opcional: montar plugins de provedores externos/privados

As imagens Docker públicas excluem intencionalmente códigos e dependências privadas. Para carregar plugins próprios sem manter um fork:

1. Coloque seus arquivos `.mjs` e um `package.json` opcional em `/path/to/providers.local` no host, e execute `npm install --omit=dev` nesse diretório (o Node.js 22 resolve `/app/server/providers.local/node_modules` automaticamente via `pathToFileURL`).
2. Adicione uma montagem somente leitura ao `docker run`:

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

Também é possível alterar o diretório com `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir` ou filtrar provedores com `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`.

### Opção 2: implantação pré-compilada para VPS de baixa RAM

Em servidores com pouca memória (ex.: 1 GB RAM), execute `npm run build` localmente para gerar `dist/` e depois compile com `Dockerfile.prebuilt`:

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### Notas de proxy reverso

Ao usar Caddy ou Nginx na frente do GZchart (veja [nginx.conf](nginx.conf)):

- Preserve os cabeçalhos de upgrade WebSocket em `/ws/market`.
- Desative o buffer de resposta no stream SSE `/api/sync/events` (`proxy_buffering off` / `X-Accel-Buffering: no`).

---

## Cliente desktop para Windows

### Instaladores pré-compilados

- Mais recente `V1.04`: [desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- Anterior `V1.03`: [desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- Anterior `V1.01`: [desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- Anterior `V1.00`: [desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### Configuração externa (`config.json`)

Na primeira execução, o GZchart lê `config.json` no diretório do executável (ou `%APPDATA%\GZchart\`) e cria os padrões caso não exista:

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| Campo | Descrição | Padrão |
| :--- | :--- | :--- |
| `url` | Endereço do GZchart auto-hospedado carregado pelo cliente | URL do servidor configurado |
| `window_title` | Título da janela e da bandeja do sistema | `"GZchart"` |
| `always_on_top` | Manter janelas sempre no topo ao iniciar | `false` |
| `close_to_tray` | Ocultar a janela principal na bandeja ao fechar (secundárias fecham normalmente) | `true` |
| `custom_titlebar` | Ativar barra de título sem bordas integrada à barra superior de `36px` | `true` |

### Compilar a partir do código-fonte

Requer Windows 10/11, WebView2 Runtime, Rust (`stable-msvc`) e Visual Studio C++ Build Tools:

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## Atalhos de teclado

| Escopo | Atalho | Ação |
| :--- | :--- | :--- |
| Gráfico | `Alt + G` | Ir para data/hora histórica (precisão de minutos) |
| Gráfico | `Alt + A` | Criar alerta rápido de preço no cursor/último preço |
| Gráfico | `Shift + F` | Alternar tela cheia do canvas |
| Desenhos | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | Copiar / colagem inteligente / desfazer desenho |
| Captura | `Shift + Clique no ícone da câmera` | Baixar PNG (clique simples copia para a área de transferência) |
| Replay | `Space` / `→` | Reproduzir/pausar / avançar uma barra |
| Abas | Clique duplo / `F2` | Renomear aba (vazio volta a `Ativo · TF`) |
| Desktop | `Alt + Q` | Mostrar / ocultar globalmente todas as janelas |
| Desktop | `F5` / `Ctrl + R` | Recarregar janela ativa |
| Desktop | `F11` | Alternar tela cheia nativa |

---

## Suporte multilíngue (i18n)

O GZchart suporta nativamente **8 idiomas de interface e motor gráfico**. Abra **Configurações do gráfico → Idioma (Language)** (`⚙` → **Language**) para alternar instantaneamente sem recarregar a página, atualizando o motor `@luxalgo/vela`, barra superior, painéis laterais, diálogos, paper trading e modal de busca. As preferências são salvas automaticamente no `localStorage` e sincronizadas entre abas/janelas; os pacotes não padrão (`src/i18n/locales/*` e `@luxalgo/vela/locales/*`) são carregados sob demanda.

| Idioma | Nome nativo | Código |
| :--- | :--- | :--- |
| Chinês simplificado | 简体中文 | `zh-Hans` |
| Chinês tradicional | 繁體中文 | `zh-Hant` |
| Inglês | English | `en` |
| Japonês | 日本語 | `ja` |
| Coreano | 한국어 | `ko` |
| Espanhol | Español | `es` |
| Português (Brasil) | Português | `pt-BR` |
| Francês | Français | `fr` |
