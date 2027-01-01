<div align="center">
  <img src="public/gz-favicon.png" width="76" height="76" alt="GZchart Logo" />
  <h1>GZchart</h1>
  <p>
    <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <strong>Français</strong>
  </p>
  <p>
    Terminal graphique open source et auto-hébergé — flux publics intégrés Binance, OKX et Bybit, plugins de données modulaires, replay de bougies, paper trading, scripts d’indicateurs personnalisés et MCP pour agents IA.<br />
    Accompagné d’un client léger Windows en <strong>Rust + Tauri v2</strong> avec gestion native multi-fenêtres sans bordure.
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

## Fonctionnalités clés

### 1. Flux publics intégrés et architecture à plugins
- **Fournisseurs d’API publique prêts à l’emploi (sans clé API)** :
  - **Binance** : Contrats à terme USD-M / Coin-M et Spot (pagination historique REST, bougies/cotations/carnet temps réel WebSocket, protection contre la limitation de requêtes).
  - **OKX** : Perpétuels et Spot (historique REST multipage, flux WebSocket bougies `business` et ticker/carnet `public`).
  - **Bybit** : Perpétuels Linear / Inverse et Spot (synchronisation des instruments par curseur, historique REST, fusion WebSocket snapshot+delta).
- **Registre de plugins (`server/providers/registry.mjs`)** : découvre automatiquement les fournisseurs intégrés dans `server/providers/` et les plugins externes/privés optionnels dans `server/providers.local/` (ignoré par Git ; configurable via `GZCHART_EXTRA_PROVIDERS_DIR`). Activez ou désactivez chaque source avec `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS` dans `.env` ; le frontend découvre dynamiquement onglets, catégories, badges et capacités via `GET /api/market/providers`.
- **Cache disque borné et base journalière UTC 00:00** : mémoire LRU partagée + cache disque atomique avec debounce (`server/providers/_diskCache.mjs`, plafonné en bougies et fichiers par fournisseur), reconnexions automatiques, rééchantillonnage d’unités composées (`45m` / `3h` / `8h` / `3d`) et variation journalière unifiée à **UTC 00:00**.

### 2. Barre d’onglets façon navigateur et synchronisation multi-écrans
- **Barre supérieure multi-espaces de travail (`36px`)** :
  - Libellés intelligents : conserve les noms personnalisés tandis que les nouveaux onglets suivent automatiquement `Symbole · Unité`.
  - Renommage en ligne par double-clic / `F2` (vider + Entrée restaure le suivi auto), fermeture au clic molette, duplication et **pile bornée de 5 annulations de fermeture** avec nettoyage différé.
  - **Détacher en fenêtre indépendante** clone un instantané isolé de l’espace de travail pour éviter les écrasements de dessins/dispositions entre fenêtres.
- **Synchronisation multi-écrans sub-milliseconde (`BroadcastChannel`)** :
  - Clic droit sur un onglet pour assigner un **groupe de couleur** (Bleu / Vert / Orange / Violet) avec compteur en direct et purge des pairs inactifs.
  - 4 bascules indépendantes par groupe : **Réticule** (avec ligne de prix horizontale sur symboles identiques), **Symbole**, **Unité de temps** et **Plage temporelle (déplacement/zoom)**.

### 3. Interface mobile minimaliste pour suivre le marché
- Sur écran étroit (`<= 640px`), bascule automatiquement vers un en-tête épuré de `44px` sur une ligne affichant le symbole actif, le prix en direct, le sélecteur d’espace compact, la Liste de suivi, les Alertes et le Thème.
- Masque les barres desktop (onglets, rail latéral, replay, paper trading, export/capture) pour consacrer **100 % de la largeur** au graphique.
- S’associe à la barre inférieure vitrée native de Vela, aux tiroirs pleine largeur (fermeture auto après sélection), à la recherche en feuille inférieure, à `100dvh` et aux marges de zone sûre.

### 4. Graphiques avancés, orderflow et scripts d’indicateurs
- **Pagination historique infinie vers la gauche** : charge les bougies plus anciennes à la demande sur les graphiques temps réel, multi-panneaux et replay (jusqu’à `20 000` bougies/panneau) sans interrompre le flux ni faire sauter la vue.
- **Aller à la date/heure (`Alt + G`)** : saute directement à n’importe quel horodatage `YYYY-MM-DD HH:mm` avec chargement bidirectionnel et repère vertical surligné.
- **Recherche de symboles sur 3 colonnes** : alignement net, filtres réels par catégorie et source, historique récent, favoris étoilés et navigation complète au clavier (`↑` / `↓` / `Enter` / `Esc`).
- **Unités personnalisées et finition visuelle** : créez et épinglez toute unité rééchantillonnée, **mèches 1px / corps 0,80**, couleurs personnalisables de la **ligne de prix** et du **réticule**, et **sélection du canal parallèle uniquement par sa médiane** pour éviter les déplacements involontaires.
- **Orderflow et outils de position** : bascule entre graphiques **Footprint** et échelle **DOM**, plus des outils **Long/Short à 4 curseurs** avec verrouillage d’axe et position mémorisée.
- **Productivité** : presse-papiers intelligent de dessins (`Ctrl + C` / `Ctrl + V` / `Ctrl + Z`), copie/téléchargement de capture PNG (`Shift + clic`), export CSV sans fuite future et **éditeur d’indicateurs personnalisés** avec **dossier personnel** persistant.

### 5. Paper trading en temps réel et replay continu de bougies
- **Compte virtuel temps réel (Paper Trading)** : exécution en arrière-plan multi-symboles sur flux live, ordres au marché et limite/stop, édition SL/TP, mise à breakeven, clôture partielle, retournement, levier/slippage/frais/risque % configurables, coordination multi-fenêtres et export CSV.
- **Replay continu de bougies** : coupe à tout point historique, vitesse variable et pas-à-pas, préchargement arrière automatique, synthèse multi-unités des bougies en cours et points de sauvegarde automatiques ou nommés.

### 6. Intégration d’agents IA (MCP et API PAT)
- Générez des Personal Access Tokens (`gzpat_*`) à portée dédiée depuis le menu compte.
- Permet aux agents IA externes (via outils MCP ou API REST) de consulter bougies et état du graphique, ajouter/modifier/supprimer des dessins, gérer ordres/positions virtuels et configurer des alertes — synchronisés en temps réel par SSE.

### 7. Synchronisation cloud multi-appareils et alertes 24/7
- Hachage `scrypt` des mots de passe et sessions par cookies `HttpOnly; SameSite=Lax`, **sans base de données externe**.
- **SSE (`/api/sync/events`)** pour une synchronisation silencieuse en temps réel (espaces, listes, dessins, indicateurs, modèles, unités personnalisées et sauvegardes replay) avec contrôle de révision, protection de la vue et annulation en 1 clic.
- Moteur d’alertes serveur 24/7 (`above` / `below` / `cross_up` / `cross_down`) avec notifications optionnelles via **compte de test WeChat** incluant des liens directs vers le graphique.

### 8. Client Windows léger (`Rust + Tauri v2`)
- Fenêtres natives sans bordure **multi-fenêtres** partageant le même `user_data_dir` WebView2 (cookies, `localStorage` et synchronisation `BroadcastChannel` `<1ms`).
- Boutons recharger, réduire, agrandir et fermer intégrés à la **barre supérieure de `36px`** avec déplacement, double-clic pour agrandir, redimensionnement Win11 et Aero Snap.
- **Création asynchrone non bloquante des fenêtres** hors du callback `WebMessageReceived` (évite tout blocage du thread principal Tauri/WebView2).
- **Mise en veille GPU par fenêtre** : réduire ou masquer dans la barre système appelle `SetIsVisible(false)` par fenêtre sans figer l’écran principal ni couper WebSockets, SSE ou alertes.
- Limitation de rechargement par fenêtre, **Nouvelle fenêtre** dans la barre système, raccourci global `Alt + Q`, persistance réservée à la fenêtre principale et configuration externe `config.json`.

---

## Architecture et structure du projet

- **Frontend** : React 19 + TypeScript + Vite + `@luxalgo/vela` (avec moteur de scripts d’indicateurs) + Lucide Icons
- **Backend** : Serveur natif HTTP/ESM Node.js 22 + `ws` (pont marché, cache disque, auth, sync SSE, alertes, API MCP)
- **Desktop** : Rust + Tauri v2 + WebView2 (`webview2-com` / `windows`)

```text
.
├── src/                         # Frontend web (VelaHost, i18n 8 langues, sync multi-fenêtres, paper trading, UI)
├── server/                      # Backend Node.js (Auth / Sync / Alertes / API MCP)
│   ├── providers/               # Plugins publics intégrés (registry.mjs, _diskCache.mjs, binance.mjs, okx.mjs, bybit.mjs)
│   └── providers.local/         # Plugins externes/privés optionnels (gitignored, hors dépôt)
├── public/                      # Ressources statiques et icônes de la marque
├── desktop-client/              # Client Windows Rust + Tauri v2
│   ├── releases/V1.04/          # Installateur NSIS archivé (GZchart_1.0.4_x64-setup.exe)
│   └── src-tauri/               # Hôte Tauri, barre de titre personnalisée, icônes et config
├── Dockerfile                   # Build Docker multi-étapes
├── Dockerfile.prebuilt          # Image légère utilisant dist/ précompilé pour VPS peu doté en RAM
├── nginx.conf                   # Configuration de référence Nginx
├── .env.example                 # Modèle de variables d’environnement
├── package.json                 # Dépendances de développement et build
└── package.runtime.json         # Dépendances minimales de production
```

---

## Développement local

> Prérequis : **Node.js >= 20**

1. **Installer les dépendances et créer `.env`**

   ```bash
   npm install
   cp .env.example .env
   ```

   Configurez `.env` selon vos besoins (`SESSION_SECRET` recommandé ; ajoutez vos propres identifiants ou la notification WeChat si nécessaire).

2. **Lancer le backend et le serveur de développement**

   ```bash
   # Terminal 1 : pont de marché, synchronisation et alertes (port par défaut 3001)
   npm run server

   # Terminal 2 : serveur de développement Vite (http://localhost:5173/)
   npm run dev
   ```

3. **Build de production**

   ```bash
   npm run build
   ```

---

## Déploiement auto-hébergé Docker

### Option 1 : Build standard multi-étapes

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

### Optionnel : monter des plugins de fournisseurs externes/privés

Les images publiques excluent volontairement le code et les dépendances privés. Pour charger vos propres plugins sans maintenir de fork :

1. Placez vos fichiers `.mjs` et un `package.json` optionnel dans `/path/to/providers.local` sur l’hôte, puis exécutez `npm install --omit=dev` dans ce dossier (Node.js 22 résout `/app/server/providers.local/node_modules` automatiquement via `pathToFileURL`).
2. Ajoutez un montage en lecture seule à `docker run` :

```bash
  -v /path/to/providers.local:/app/server/providers.local:ro
```

Vous pouvez aussi redéfinir le chemin avec `-e GZCHART_EXTRA_PROVIDERS_DIR=/custom/dir` ou filtrer les sources via `ENABLED_PROVIDERS` / `DISABLED_PROVIDERS`.

### Option 2 : déploiement précompilé pour VPS faible RAM

Sur un serveur limité en mémoire (ex. 1 Go RAM), lancez `npm run build` en local pour générer `dist/`, puis construisez avec `Dockerfile.prebuilt` :

```bash
docker build -f Dockerfile.prebuilt -t gzchart:latest .
```

### Notes sur le reverse proxy

Si vous placez Caddy ou Nginx devant GZchart (voir [nginx.conf](nginx.conf)) :

- Conservez les en-têtes d’upgrade WebSocket sur `/ws/market`.
- Désactivez la mise en tampon pour le flux SSE `/api/sync/events` (`proxy_buffering off` / `X-Accel-Buffering: no`).

---

## Client de bureau Windows

### Installateurs précompilés

- Dernière `V1.04` : [desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe](desktop-client/releases/V1.04/GZchart_1.0.4_x64-setup.exe)
- Précédente `V1.03` : [desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe](desktop-client/releases/V1.03/GZchart_1.0.3_x64-setup.exe)
- Précédente `V1.01` : [desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe](desktop-client/releases/V1.01/GZchart_1.0.1_x64-setup.exe)
- Précédente `V1.00` : [desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe](desktop-client/releases/V1.00/GZchart_1.0.0_x64-setup.exe)

### Configuration externe (`config.json`)

Au premier lancement, GZchart lit `config.json` depuis le répertoire de l’exécutable (ou `%APPDATA%\GZchart\`) et crée des valeurs par défaut si le fichier est absent :

```json
{
  "url": "https://your-domain.com",
  "window_title": "GZchart",
  "always_on_top": false,
  "close_to_tray": true,
  "custom_titlebar": true
}
```

| Champ | Description | Défaut |
| :--- | :--- | :--- |
| `url` | URL de l’instance GZchart auto-hébergée chargée par le client | URL serveur configurée |
| `window_title` | Titre de la fenêtre et de l’info-bulle dans la barre système | `"GZchart"` |
| `always_on_top` | Garder les fenêtres toujours au premier plan au démarrage | `false` |
| `close_to_tray` | Masquer la fenêtre principale dans la barre système (les secondaires se ferment) | `true` |
| `custom_titlebar` | Activer la barre de titre sans bordure intégrée à la barre supérieure `36px` | `true` |

### Compiler depuis les sources

Nécessite Windows 10/11, WebView2 Runtime, Rust (`stable-msvc`) et Visual Studio C++ Build Tools :

```powershell
cd desktop-client
npx @tauri-apps/cli build
```

---

## Raccourcis clavier

| Portée | Raccourci | Action |
| :--- | :--- | :--- |
| Graphique | `Alt + G` | Aller à une date/heure historique (à la minute) |
| Graphique | `Alt + A` | Créer rapidement une alerte de prix au curseur/dernier prix |
| Graphique | `Shift + F` | Basculer le plein écran du canevas |
| Dessins | `Ctrl + C` / `Ctrl + V` / `Ctrl + Z` | Copier / collage intelligent / annuler le dessin |
| Capture | `Shift + Clic sur l’icône caméra` | Télécharger le PNG (un clic copie dans le presse-papiers) |
| Replay | `Space` / `→` | Lire/pause / avancer d’une bougie |
| Onglets | Double-clic / `F2` | Renommer l’onglet (vide restaure `Symbole · TF`) |
| Desktop | `Alt + Q` | Afficher / masquer toutes les fenêtres |
| Desktop | `F5` / `Ctrl + R` | Recharger la fenêtre active |
| Desktop | `F11` | Basculer le plein écran natif |

---

## Support multilingue (i18n)

GZchart prend nativement en charge **8 langues d’interface et de moteur graphique**. Ouvrez **Paramètres du graphique → Langue (Language)** (`⚙` → **Language**) pour changer instantanément sans recharger la page, en mettant à jour `@luxalgo/vela`, la barre supérieure, les panneaux latéraux, les dialogues, le paper trading et la recherche. Les préférences sont enregistrées automatiquement dans `localStorage` et synchronisées entre onglets/fenêtres ; les packs non par défaut (`src/i18n/locales/*` et `@luxalgo/vela/locales/*`) sont chargés à la demande.

| Langue | Nom natif | Code |
| :--- | :--- | :--- |
| Chinois simplifié | 简体中文 | `zh-Hans` |
| Chinois traditionnel | 繁體中文 | `zh-Hant` |
| Anglais | English | `en` |
| Japonais | 日本語 | `ja` |
| Coréen | 한국어 | `ko` |
| Espagnol | Español | `es` |
| Portugais (Brésil) | Português | `pt-BR` |
| Français | Français | `fr` |
