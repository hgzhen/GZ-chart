<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <strong>Español</strong> | <a href="README.pt-BR.md">Português</a> | <a href="README.fr.md">Français</a>
  </p>
  <p>
    Terminal de gráficos de código abierto y autoalojado — feeds públicos integrados de Binance, OKX y Bybit, plugins de datos intercambiables, repetición de velas, paper trading, scripts de indicadores personalizados y MCP para agentes de IA.<br />
    Acompañado de un cliente ligero de escritorio para Windows en <strong>Rust + Tauri v2</strong> con soporte nativo multiventana sin bordes.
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

## Características principales

### 1. Feeds públicos integrados y arquitectura de proveedores por plugins
- **Proveedores de API pública listos para usar (sin clave API)**:
  - **Binance**: Futuros USD-M / Coin-M y Spot (paginación histórica REST, velas/cotizaciones/profundidad en tiempo real por WebSocket, protección contra límites de tasa).
  - **OKX**: Perpetuos y Spot (historial REST multipágina, flujos WebSocket de velas `business` y ticker/libro `public`).
  - **Bybit**: Perpetuos Linear / Inverse y Spot (sincronización de instrumentos por cursor, historial REST, WebSocket snapshot+delta).
- **Registro de plugins (`server/providers/registry.mjs`)**: descubre automáticamente proveedores integrados en `server/providers/` y plugins externos/privados opcionales en `server/providers.local/` (ignorado por Git; configurable con `GZCHART_EXTRA_PROVIDERS_DIR`). Activa o desactiva fuentes con `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` en `.env`; el frontend detecta pestañas, categorías, insignias y capacidades vía `GET /api/market/providers`.
- **Caché en disco acotada y referencia diaria UTC 00:00**: memoria LRU compartida + caché atómica en disco con debounce (`server/providers/_diskCache.mjs`, con límite de barras y archivos por proveedor), reconexiones automáticas, remuestreo de temporalidades compuestas (`45m` / `3h` / `8h` / `3d`) y variación diaria unificada a **UTC 00:00**.

### 2. Barra de pestañas tipo navegador y sincronización multipantalla
- **Barra superior de múltiples espacios de trabajo (`36px`)**:
  - Etiquetas inteligentes: conserva nombres personalizados mientras las pestañas nuevas siguen automáticamente `Símbolo · Temporalidad`.
  - Renombrado en línea con doble clic / `F2` (vaciar + Enter vuelve al seguimiento automático), cierre con clic central, duplicado y **pila acotada de 5 pasos para deshacer cierre** con limpieza diferida.
  - **Separar en ventana independiente** clona una instantánea aislada del espacio de trabajo para evitar sobrescrituras entre ventanas.
- **Sincronización multipantalla submilisegundo (`BroadcastChannel`)**:
  - Haz clic derecho en cualquier pestaña para asignar **grupos de color** (Azul / Verde / Naranja / Morado) con conteo en vivo de ventanas conectadas y limpieza por latidos.
  - 4 interruptores independientes por grupo: **Cursor en cruz** (con línea horizontal de precio en símbolos iguales), **Símbolo**, **Temporalidad** y **Desplazamiento/zoom temporal**.

### 3. Diseño móvil minimalista para seguimiento del mercado
- En pantallas estrechas (`<= 640px`) cambia automáticamente a una cabecera limpia de `44px` en una sola fila con símbolo activo, precio en vivo, selector compacto de espacio, lista de seguimiento, alertas y tema.
- Oculta las barras exclusivas de escritorio (pestañas, barra lateral, replay, paper trading, exportar/captura) para devolver el **100% del ancho** al gráfico.
- Se integra con la barra inferior de cristal nativa de Vela, paneles deslizables de ancho completo (se cierran al elegir símbolo), buscador inferior, `100dvh` y soporte de áreas seguras.

### 4. Gráficos profesionales, flujo de órdenes y scripts personalizados
- **Paginación histórica infinita hacia la izquierda**: carga barras más antiguas bajo demanda en gráficos en vivo, diseños multipanel y replay (hasta `20,000` barras/panel) sin interrumpir actualizaciones ni saltar la vista.
- **Ir a fecha/hora (`Alt + G`)**: salta a cualquier marca `YYYY-MM-DD HH:mm` con carga bidireccional y marcador vertical resaltado.
- **Buscador de símbolos de 3 columnas**: alineación nítida, filtros reales por categoría y fuente, historial reciente, favoritos y navegación completa con teclado (`↑` / `↓` / `Enter` / `Esc`).
- **Temporalidades personalizadas y precisión visual**: crea y marca temporalidades remuestreadas, **mechas de 1px / cuerpo 0.80**, colores personalizables para **línea de precio** y **cursor**, y **selección exclusiva por línea media en canales paralelos** para evitar arrastres accidentales.
- **Orderflow y herramientas de posición**: alterna gráficos **Footprint** y escalera **DOM**, además de herramientas **Long/Short de 4 deslizadores** con bloqueo de eje y posición persistente.
- **Productividad**: portapapeles inteligente de dibujos (`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`), copia/descarga de capturas PNG (`Shift + clic`), exportación CSV sin fuga de futuro y un **editor de indicadores personalizados** con **carpeta personal** persistente.

### 5. Paper trading en tiempo real y repetición continua de velas
- **Cuenta virtual en tiempo real (Paper Trading)**: ejecución en segundo plano multisímbolo con datos reales, órdenes de mercado y límite/stop, edición SL/TP, mover a breakeven, cierre parcial, inversión de posición, apalancamiento/deslizamiento/comisión/riesgo %, coordinación entre ventanas y exportación CSV.
- **Repetición continua de velas (Replay)**: corte en cualquier punto histórico, velocidad variable y avance barra a barra, precarga automática hacia atrás, síntesis multitemporalidad de velas abiertas y puntos de control automáticos o manuales.

### 6. Integración con agentes de IA (MCP y API PAT)
- Emite Personal Access Tokens (`gzpat_*`) con permisos acotados desde el menú de cuenta.
- Permite a agentes de IA externos (vía herramientas MCP o API REST) consultar velas y estado del gráfico, añadir/editar/borrar dibujos, gestionar órdenes/posiciones virtuales y configurar alertas de precio — sincronizados en tiempo real mediante SSE.

### 7. Sincronización en la nube entre dispositivos y alertas 24/7
- Hash de contraseñas `scrypt` y sesiones en cookies `HttpOnly; SameSite=Lax`, **sin necesidad de base de datos externa**.
- **SSE (`/api/sync/events`)** para sincronización silenciosa entre dispositivos (espacios, listas, dibujos, indicadores, plantillas, temporalidades y guardados de replay) con protección de revisión, vista y deshacer en 1 clic.
- Motor de alertas en servidor 24/7 (`above` / `below` / `cross_up` / `cross_down`) con notificaciones opcionales de **cuenta de prueba WeChat** con enlaces directos al gráfico.

### 8. Cliente ligero de escritorio para Windows (`Rust + Tauri v2`)
- Ventanas nativas sin bordes **multiventana** compartiendo el mismo `user_data_dir` de WebView2 (cookies, `localStorage` y sincronización `BroadcastChannel` `<1ms`).
- Controles de recarga, minimizar, maximizar y cerrar integrados en la **barra superior de `36px`** con arrastre, doble clic para maximizar, redimensionado Win11 y Aero Snap.
- **Creación asíncrona no bloqueante de ventanas** fuera del callback `WebMessageReceived` (evita interbloqueos del hilo principal de WebView2/Tauri).
- **Suspensión GPU por ventana**: al minimizar u ocultar en la bandeja invoca `SetIsVisible(false)` por ventana sin pausar el monitor principal ni cortar WebSockets, SSE o alertas.
- Limitación de recarga por ventana, **Nueva ventana** en la bandeja, atajo global `Alt + Q`, persistencia exclusiva de la ventana principal y configuración externa `config.json`.

---

## Arquitectura y estructura del proyecto

- **Frontend**: React 19 + TypeScript + Vite + `@luxalgo/vela` (con entorno de ejecución de scripts de indicadores) + Lucide Icons
- **Backend**: Servidor nativo HTTP/ESM en Node.js 22 + `ws` (puente de mercado, caché en disco, autenticación, sincronización SSE, alertas, API MCP)
- **Escritorio**: Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Frontend web (VelaHost, i18n 8 idiomas, sync multiventana, paper trading, UI)
├── server/                      # Backend Node.js (Auth / Sync / Alertas / API MCP)
│   ├── providers/               # Plugins públicos integrados (registry.mjs, _diskCache.mjs, binance.mjs, okx.mjs, bybit.mjs)
│   └── providers.local/         # Plugins externos/privados opcionales (gitignored, fuera del repo)
├── public/                      # Recursos estáticos e iconos de marca
├── desktop-client/              # Cliente Windows Rust + Tauri v2
│   ├── releases/V1.04/          # Instalador NSIS archivado (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Host Tauri, barra de título personalizada, iconos y config
├── Dockerfile                   # Build Docker multietapa
├── Dockerfile.prebuilt          # Imagen ligera con dist/ precompilado para VPS de poca RAM
├── nginx.conf                   # Configuración de referencia para Nginx
├── .env.example                 # Plantilla de variables de entorno
├── package.json                 # Dependencias de desarrollo y build
└── package.runtime.json         # Dependencias mínimas de producción
```

---

## Desarrollo local

> Requisitos: **Node.js >= 20**

1. **Instala dependencias y crea `.env`**

   ```bash
   npm install
   cp .env.example .env
   ```

   Configura `.env` según tus necesidades (se recomienda `SESSION_SECRET`; añade credenciales propias o configuración de WeChat si los usas).

2. **Inicia el backend y el servidor de desarrollo**

   ```bash
   # Terminal 1: puente de mercado, sincronización y alertas (puerto 3001 por defecto)
   npm run server

   # Terminal 2: servidor de desarrollo Vite (http://localhost:5173/)
   npm run dev
   ```

3. **Compilación para producción**

   ```bash
   npm run build
   ```

---

## Despliegue autoalojado con Docker

### Opción 1: Build estándar multietapa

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

### Opcional: montar plugins de proveedores externos/privados

Las imágenes públicas excluyen deliberadamente código y dependencias privadas. Para cargar plugins propios sin mantener un fork:

1. Coloca tus archivos `.mjs` y un `package.json` opcional en `/path/to/providers.local` del host, y ejecuta `npm install --omit=dev` allí (Node.js 22 resuelve `/app/server/providers.local/node_modules` automáticamente al cargar mediante `pathToFileURL`).
2. Añade un montaje de solo lectura en `docker run`:

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

También puedes cambiar el directorio con `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir` o filtrar fuentes con `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`.

### Opción 2: despliegue precompilado para VPS de baja RAM

En servidores con poca memoria (p. ej. 1 GB RAM), ejecuta `npm run build` en local para generar `dist/` y luego compila con `Dockerfile.prebuilt`:

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### Notas de proxy inverso

Si usas Caddy o Nginx delante de GZchart (consulta [nginx.conf](nginx.conf)):

- Conserva las cabeceras de actualización WebSocket en `/ws/market`.
- Desactiva el buffering para el flujo SSE `/api/sync/events` (`proxy_buffering off` / `X-Accel-Buffering: no`).

---

## Cliente de escritorio para Windows

### Instaladores precompilados

- Último `V1.04`: [desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- Anterior `V1.03`: [desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- Anterior `V1.01`: [desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- Anterior `V1.00`: [desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### Configuración externa (`config.json`)

En el primer inicio, GZchart lee `config.json` desde el directorio del ejecutable (o `%APPDATA%\GZchart\`) y crea valores predeterminados si no existe:

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| Campo | Descripción | Predeterminado |
| :--- | :--- | :--- |
| `url` | Dirección de GZchart autoalojado cargada por el cliente | URL del servidor configurado |
| `window_title` | Título de la ventana y de la bandeja del sistema | `"GZchart"` |
| `always_on_top` | Mantener ventanas siempre visibles encima al iniciar | `false` |
| `close_to_tray` | Ocultar la ventana principal en la bandeja al cerrar (las secundarias se cierran) | `true` |
| `custom_titlebar` | Activar barra de título sin bordes integrada en la barra superior de `36px` | `true` |

### Compilar desde código fuente

Requiere Windows 10/11, WebView2 Runtime, Rust (`stable-msvc`) y Visual Studio C++ Build Tools:

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## Atajos de teclado

| Ámbito | Atajo | Acción |
| :--- | :--- | :--- |
| Gráfico | `Alt + G` | Ir a fecha/hora histórica (precisión de minutos) |
| Gráfico | `Alt + A` | Crear alerta rápida de precio en el cursor/último precio |
| Gráfico | `Shift + F` | Alternar pantalla completa del lienzo |
| Dibujos | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | Copiar / pegado inteligente / deshacer dibujo |
| Captura | `Shift + Clic en icono de cámara` | Descargar PNG (clic simple copia al portapapeles) |
| Replay | `Space` / `→` | Reproducir/pausar / avanzar una vela |
| Pestañas | Doble clic / `F2` | Renombrar pestaña (vaciar vuelve a `Símbolo · TF`) |
| Escritorio | `Alt + Q` | Mostrar / ocultar globalmente todas las ventanas |
| Escritorio | `F5` / `Ctrl + R` | Recargar ventana activa |
| Escritorio | `F11` | Alternar pantalla completa nativa |

---

## Soporte multilenguaje (i18n)

GZchart admite de forma nativa **8 idiomas de interfaz y motor de gráficos**. Abre **Configuración del gráfico → Idioma (Language)** (`⚙` → **Language**) para cambiar al instante sin recargar la página, actualizando `@luxalgo/vela`, la barra superior, paneles laterales, diálogos, paper trading y buscador. Las preferencias se guardan automáticamente en `localStorage` y se sincronizan entre pestañas/ventanas; los paquetes no predeterminados (`src/i18n/locales/*` y `@luxalgo/vela/locales/*`) se cargan bajo demanda.

| Idioma | Nombre nativo | Código |
| :--- | :--- | :--- |
| Chino simplificado | 简体中文 | `zh-Hans` |
| Chino tradicional | 繁體中文 | `zh-Hant` |
| Inglés | English | `en` |
| Japonés | 日本語 | `ja` |
| Coreano | 한국어 | `ko` |
| Español | Español | `es` |
| Portugués (Brasil) | Português | `pt-BR` |
| Francés | Français | `fr` |
