# BlindTest — 3 Améliorations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter le renommage de joueurs via l'interface, renommer le bouton "Armer" en "Nouvelle Manche", et intégrer un lecteur musical collapsible avec support fichiers locaux et clé USB.

**Architecture:** Le serveur Node.js (server.js + wsHandler.js) gère un nouveau message WebSocket `rename` et deux nouvelles routes Express (`/api/local-tracks`, `/api/usb-tracks`, `/api/usb-track`). Le frontend display.html reçoit des modifications UI pour les noms cliquables et le panneau musique collapsible à deux onglets.

**Tech Stack:** Node.js, Express, ws (WebSocket), HTML5 Audio Element, Jest (tests)

---

## File Structure

**Fichiers modifiés :**
- `blindtest-server/wsHandler.js` — ajout handler `rename`, Map `playerAliases`, mise à jour `getPlayerNames()`
- `blindtest-server/server.js` — ajout routes GET `/api/local-tracks`, `/api/usb-tracks`, `/api/usb-track`
- `blindtest-server/public/display.html` — bouton renommé, noms cliquables, panneau musique

**Fichiers de tests :**
- `blindtest-server/tests/wsHandler.test.js` — ajout tests pour message `rename`
- `blindtest-server/tests/server.routes.test.js` — NOUVEAU, tests pour les 3 routes API

---

## Task 1 : Renommer le bouton "Armer" → "Nouvelle Manche"

**Files:**
- Modify: `blindtest-server/public/display.html:97`

- [ ] **Step 1 : Modifier le texte du bouton**

Dans `display.html`, ligne 97, remplacer :
```html
<button class="ctrl" id="btn-arm">▶ Armer</button>
```
par :
```html
<button class="ctrl" id="btn-arm">▶ Nouvelle Manche</button>
```

- [ ] **Step 2 : Vérifier visuellement**

Ouvrir `http://localhost:3000/display` dans le navigateur. Le bouton doit afficher "Nouvelle Manche".

- [ ] **Step 3 : Commit**

```bash
git add blindtest-server/public/display.html
git commit -m "fix: renommer bouton Armer en Nouvelle Manche"
```

---

## Task 2 : Renommage de joueurs — Côté serveur

**Files:**
- Modify: `blindtest-server/wsHandler.js`
- Modify: `blindtest-server/tests/wsHandler.test.js`

### Contexte wsHandler.js

Le fichier `wsHandler.js` contient :
- `players` : Map `playerId → { name, device, ws }` — nom enregistré lors du `register`
- `getPlayerNames()` : construit `{ pid: name }` depuis `players`
- Switch `msg.type` avec les cases `register`, `buzz`, `arm`, `correct`, `wrong`, `pause`, `reset`, `ping`

On ajoute :
- `playerAliases` : Map `playerId → aliasString` — override persistant des noms
- Case `rename` dans le switch
- `getPlayerNames()` utilise `playerAliases` en priorité si disponible

- [ ] **Step 1 : Écrire le test qui échoue**

Ajouter à la fin de `blindtest-server/tests/wsHandler.test.js` :

```js
describe('rename', () => {
  let server, wss, port;
  beforeEach(async () => ({ server, wss, port } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('le display peut renommer un joueur et tous les clients reçoivent players_update', async () => {
    const display = await connect(port);
    const buzzer  = await connect(port);

    // Enregistrer le display
    display.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(display, 3, 200);

    // Enregistrer un joueur
    buzzer.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'P1', device: 'esp32' }));
    await collectMessages(buzzer, 3, 200);

    // Capturer les messages broadcast avant de renommer
    const displayMsgs = collectMessages(display, 1, 400);
    const buzzerMsgs  = collectMessages(buzzer,  1, 400);

    display.send(JSON.stringify({ type: 'rename', playerId: 'P1', name: 'Alice' }));

    const [dmsg] = await displayMsgs;
    const [bmsg] = await buzzerMsgs;

    expect(dmsg.type).toBe('players_update');
    expect(dmsg.players['P1']).toBe('Alice');
    expect(bmsg.type).toBe('players_update');
    expect(bmsg.players['P1']).toBe('Alice');
  });

  test('un non-display ne peut pas renommer', async () => {
    const buzzer = await connect(port);
    buzzer.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'P1', device: 'esp32' }));
    await collectMessages(buzzer, 3, 200);

    const msgs = collectMessages(buzzer, 1, 300);
    buzzer.send(JSON.stringify({ type: 'rename', playerId: 'P1', name: 'Hacker' }));
    const received = await msgs;

    // Aucun players_update ne doit être broadcasté
    expect(received.some(m => m.type === 'players_update' && m.players['P1'] === 'Hacker')).toBe(false);
  });

  test('le renommage persiste après reconnexion du buzzer', async () => {
    const display = await connect(port);
    display.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(display, 3, 200);

    const buzzer = await connect(port);
    buzzer.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'P1', device: 'esp32' }));
    await collectMessages(buzzer, 3, 200);

    display.send(JSON.stringify({ type: 'rename', playerId: 'P1', name: 'Alice' }));
    await collectMessages(display, 1, 300);

    // Simuler reconnexion : le buzzer se déconnecte et re-register
    buzzer.terminate();
    await new Promise(r => setTimeout(r, 100));
    const buzzer2 = await connect(port);

    const msgs = collectMessages(display, 2, 400);
    buzzer2.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'P1', device: 'esp32' }));
    const received = await msgs;

    const update = received.find(m => m.type === 'players_update');
    expect(update).toBeDefined();
    expect(update.players['P1']).toBe('Alice');
    buzzer2.terminate();
  });
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

```bash
cd blindtest-server && npm test -- --testPathPattern=wsHandler
```
Attendu : 3 tests FAIL sur `rename`

- [ ] **Step 3 : Implémenter dans wsHandler.js**

Dans `wsHandler.js`, après la ligne `const players = new Map();` (ligne 9), ajouter :
```js
const playerAliases = new Map(); // playerId -> alias personnalisé
```

Remplacer `getPlayerNames()` (lignes 24-28) par :
```js
function getPlayerNames() {
  const result = {};
  players.forEach(({ name }, pid) => {
    result[pid] = playerAliases.get(pid) || name;
  });
  return result;
}
```

Dans le switch, après le case `ping` (avant la fermeture du switch), ajouter :
```js
case 'rename': {
  if (!isDisplay(ws)) return;
  const { playerId, name } = msg;
  if (!playerId || typeof name !== 'string') return;
  const trimmed = name.trim().slice(0, 32);
  if (!trimmed) return;
  playerAliases.set(playerId, trimmed);
  broadcast({ type: 'players_update', players: getPlayerNames() });
  break;
}
```

- [ ] **Step 4 : Vérifier que les tests passent**

```bash
cd blindtest-server && npm test -- --testPathPattern=wsHandler
```
Attendu : tous les tests PASS (y compris les 3 nouveaux)

- [ ] **Step 5 : Commit**

```bash
git add blindtest-server/wsHandler.js blindtest-server/tests/wsHandler.test.js
git commit -m "feat: handler WS rename joueur avec alias persistant"
```

---

## Task 3 : Renommage de joueurs — Côté display.html

**Files:**
- Modify: `blindtest-server/public/display.html`

### Comportement attendu
- Clic sur `.p-name` dans une `player-card` → remplace le texte par un `<input>` inline
- Validation par `Enter` ou `blur` (clic ailleurs)
- Envoi du message `{ type: "rename", playerId, name }` via WebSocket
- Mise à jour locale de `playerNames[pid]` immédiatement

- [ ] **Step 1 : Ajouter les styles CSS pour l'input inline**

Dans le bloc `<style>` de `display.html`, après la règle `.player-card .p-score { ... }` (ligne 60), ajouter :

```css
.p-name { cursor: pointer; }
.p-name:hover { color: #f0f0f0; text-decoration: underline dotted; }
.p-name-input {
  background: #222; color: #f0f0f0; border: 1px solid #555;
  border-radius: 6px; padding: 2px 8px;
  font-size: 1.1rem; text-align: center;
  width: 100%; outline: none;
}
```

- [ ] **Step 2 : Ajouter la fonction d'édition inline dans le `<script>`**

Dans le `<script>` de `display.html`, après la définition de `clearWinner()` et avant les event listeners (ligne ~204), ajouter :

```js
function startRename(nameDiv, pid) {
  const current = nameDiv.textContent;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'p-name-input';
  input.value = current;
  input.maxLength = 32;
  nameDiv.replaceWith(input);
  input.focus();
  input.select();

  function commit() {
    const trimmed = input.value.trim();
    const newName = trimmed || current;
    const newDiv = document.createElement('div');
    newDiv.className = 'p-name';
    newDiv.textContent = newName;
    newDiv.dataset.pid = pid;
    newDiv.addEventListener('click', () => startRename(newDiv, pid));
    input.replaceWith(newDiv);
    if (trimmed && trimmed !== current) {
      playerNames[pid] = newName;
      send({ type: 'rename', playerId: pid, name: newName });
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') {
      const cancelDiv = document.createElement('div');
      cancelDiv.className = 'p-name';
      cancelDiv.textContent = current;
      cancelDiv.dataset.pid = pid;
      cancelDiv.addEventListener('click', () => startRename(cancelDiv, pid));
      input.replaceWith(cancelDiv);
    }
  });
  input.addEventListener('blur', commit);
}
```

- [ ] **Step 3 : Rendre les noms cliquables dans updateScores()**

Dans `updateScores()`, remplacer le bloc de construction de `nameDiv` (lignes 191-194) :

```js
// AVANT :
const nameDiv = document.createElement('div');
nameDiv.className = 'p-name';
nameDiv.textContent = playerNames[pid] || pid;
```

par :

```js
const nameDiv = document.createElement('div');
nameDiv.className = 'p-name';
nameDiv.dataset.pid = pid;
nameDiv.textContent = playerNames[pid] || pid;
nameDiv.addEventListener('click', () => startRename(nameDiv, pid));
```

- [ ] **Step 4 : Vérifier manuellement**

1. Démarrer le serveur : `cd blindtest-server && node server.js`
2. Ouvrir `http://localhost:3000/display`
3. Simuler un joueur (ouvrir `http://localhost:3000` dans un autre onglet, se connecter)
4. Cliquer sur le nom du joueur → input apparaît
5. Saisir "Alice" + Enter → nom mis à jour, message `rename` envoyé
6. Ouvrir la console réseau WebSocket pour confirmer le message `{ type: "rename", playerId: "P1", name: "Alice" }`

- [ ] **Step 5 : Commit**

```bash
git add blindtest-server/public/display.html
git commit -m "feat: renommage inline des joueurs depuis display.html"
```

---

## Task 4 : Routes API musicales — server.js

**Files:**
- Modify: `blindtest-server/server.js`
- Create: `blindtest-server/tests/server.routes.test.js`

### Routes à créer

1. `GET /api/local-tracks` → scanne `public/sounds/` → `[{ name, url }]`
2. `GET /api/usb-tracks` → scanne `/media/pi/` récursivement → `[{ name, path }]`
3. `GET /api/usb-track?path=<encodedPath>` → stream le fichier, Range support, sécurité path traversal

- [ ] **Step 1 : Écrire les tests qui échouent**

Créer `blindtest-server/tests/server.routes.test.js` :

```js
const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');

// Importer uniquement app pour les tests de routes
// On mock les modules fs pour éviter de dépendre du filesystem réel
jest.mock('fs');

const { createMusicRouter } = require('../musicRoutes');

function buildApp(fsOverride) {
  const app = express();
  const router = createMusicRouter(fsOverride);
  app.use(router);
  return app;
}

function request(app, url) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      http.get(`http://localhost:${port}${url}`, (res) => {
        let body = '';
        res.on('data', d => body += d);
        res.on('end', () => {
          server.close();
          resolve({ status: res.statusCode, body, headers: res.headers });
        });
      });
    });
  });
}

describe('GET /api/local-tracks', () => {
  test('retourne la liste des MP3/OGG dans public/sounds/', async () => {
    const fsMock = {
      existsSync: () => true,
      readdirSync: () => ['song1.mp3', 'song2.ogg', 'readme.txt'],
    };
    const app = buildApp(fsMock);
    const { status, body } = await request(app, '/api/local-tracks');
    expect(status).toBe(200);
    const data = JSON.parse(body);
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ name: 'song1', url: '/sounds/song1.mp3' });
    expect(data[1]).toMatchObject({ name: 'song2', url: '/sounds/song2.ogg' });
  });

  test('retourne [] si le dossier sounds/ n\'existe pas', async () => {
    const fsMock = { existsSync: () => false };
    const app = buildApp(fsMock);
    const { status, body } = await request(app, '/api/local-tracks');
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual([]);
  });
});

describe('GET /api/usb-tracks', () => {
  test('scanne /media/pi/ récursivement et retourne les MP3/OGG', async () => {
    const tree = {
      '/media/pi': ['CLE_USB'],
      '/media/pi/CLE_USB': ['track1.mp3', 'subdir'],
      '/media/pi/CLE_USB/subdir': ['track2.ogg'],
    };
    const fsMock = {
      existsSync: (p) => tree[p] !== undefined,
      readdirSync: (p, opts) => {
        const entries = tree[p] || [];
        return entries.map(name => ({
          name,
          isDirectory: () => tree[path.join(p, name)] !== undefined,
        }));
      },
    };
    const app = buildApp(fsMock);
    const { status, body } = await request(app, '/api/usb-tracks');
    expect(status).toBe(200);
    const data = JSON.parse(body);
    expect(data).toHaveLength(2);
    expect(data[0].path).toContain('track1.mp3');
    expect(data[1].path).toContain('track2.ogg');
  });

  test('retourne [] si /media/pi/ n\'existe pas', async () => {
    const fsMock = { existsSync: () => false };
    const app = buildApp(fsMock);
    const { status, body } = await request(app, '/api/usb-tracks');
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual([]);
  });
});

describe('GET /api/usb-track', () => {
  test('rejette un path hors /media/pi/ (path traversal)', async () => {
    const fsMock = { existsSync: () => true };
    const app = buildApp(fsMock);
    const evil = encodeURIComponent('/etc/passwd');
    const { status } = await request(app, `/api/usb-track?path=${evil}`);
    expect(status).toBe(403);
  });

  test('rejette un path traversal avec ..', async () => {
    const fsMock = { existsSync: () => true };
    const app = buildApp(fsMock);
    const evil = encodeURIComponent('/media/pi/../../etc/passwd');
    const { status } = await request(app, `/api/usb-track?path=${evil}`);
    expect(status).toBe(403);
  });

  test('retourne 404 si le fichier n\'existe pas', async () => {
    const fsMock = { existsSync: () => false, statSync: () => { throw new Error('not found'); } };
    const app = buildApp(fsMock);
    const p = encodeURIComponent('/media/pi/CLE/track.mp3');
    const { status } = await request(app, `/api/usb-track?path=${p}`);
    expect(status).toBe(404);
  });
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

```bash
cd blindtest-server && npm test -- --testPathPattern=server.routes
```
Attendu : FAIL "Cannot find module '../musicRoutes'"

- [ ] **Step 3 : Créer musicRoutes.js**

Créer `blindtest-server/musicRoutes.js` :

```js
const express = require('express');
const path = require('path');
const fs = require('fs');

const SOUNDS_DIR = path.join(__dirname, 'public', 'sounds');
const USB_ROOT = '/media/pi';
const AUDIO_EXTS = new Set(['.mp3', '.ogg']);

function scanDir(fsLib, dir) {
  const results = [];
  if (!fsLib.existsSync(dir)) return results;
  const entries = fsLib.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...scanDir(fsLib, fullPath));
    } else if (AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results;
}

function createMusicRouter(fsLib = fs) {
  const router = express.Router();

  router.get('/api/local-tracks', (req, res) => {
    if (!fsLib.existsSync(SOUNDS_DIR)) return res.json([]);
    const files = fsLib.readdirSync(SOUNDS_DIR)
      .filter(f => AUDIO_EXTS.has(path.extname(f).toLowerCase()))
      .map(f => ({
        name: path.basename(f, path.extname(f)),
        url: `/sounds/${f}`,
      }));
    res.json(files);
  });

  router.get('/api/usb-tracks', (req, res) => {
    if (!fsLib.existsSync(USB_ROOT)) return res.json([]);
    const files = scanDir(fsLib, USB_ROOT).map(fullPath => ({
      name: path.basename(fullPath, path.extname(fullPath)),
      path: fullPath,
    }));
    res.json(files);
  });

  router.get('/api/usb-track', (req, res) => {
    const rawPath = req.query.path || '';
    const resolved = path.resolve(rawPath);
    if (!resolved.startsWith(USB_ROOT + path.sep) && resolved !== USB_ROOT) {
      return res.status(403).json({ error: 'Accès interdit' });
    }
    if (!fsLib.existsSync(resolved)) return res.status(404).json({ error: 'Fichier introuvable' });

    let stat;
    try { stat = fs.statSync(resolved); } catch { return res.status(404).json({ error: 'Fichier introuvable' }); }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = ext === '.mp3' ? 'audio/mpeg' : 'audio/ogg';
    const total = stat.size;

    const range = req.headers.range;
    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = parseInt(startStr, 10);
      const end = endStr ? parseInt(endStr, 10) : total - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(resolved, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(resolved).pipe(res);
    }
  });

  return router;
}

module.exports = { createMusicRouter };
```

- [ ] **Step 4 : Intégrer le router dans server.js**

Dans `server.js`, après `const { setupWebSocket } = require('./wsHandler');` (ligne 5), ajouter :
```js
const { createMusicRouter } = require('./musicRoutes');
```

Après `app.use(express.static(...))` (ligne 10), ajouter :
```js
app.use(createMusicRouter());
```

- [ ] **Step 5 : Vérifier que les tests passent**

```bash
cd blindtest-server && npm test -- --testPathPattern=server.routes
```
Attendu : tous les tests PASS

- [ ] **Step 6 : Commit**

```bash
git add blindtest-server/musicRoutes.js blindtest-server/server.js blindtest-server/tests/server.routes.test.js
git commit -m "feat: routes API local-tracks, usb-tracks, usb-track streaming"
```

---

## Task 5 : Panneau musique — display.html

**Files:**
- Modify: `blindtest-server/public/display.html`

### Interface cible

```
┌─────────────────────────────────────────────────────┐
│ ▼ Musique                           [Rafraîchir USB] │
├─────────────────────────────────────────────────────┤
│  [Fichiers locaux]  [Clé USB]                        │
│  ┌─────────────────────────────────────────────────┐ │
│  │  ♪ titre en cours...                            │ │
│  │  [▶ Play] [■ Stop]  0:15 ████░░░░░░ 3:42        │ │
│  ├─────────────────────────────────────────────────┤ │
│  │  • song1                                        │ │
│  │  • song2                                        │ │
│  └─────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────┘
```

- [ ] **Step 1 : Ajouter les styles CSS du panneau musique**

Dans le bloc `<style>`, après les règles `.ctrl { ... }` (avant `</style>`), ajouter :

```css
/* Panneau musique */
#music-panel {
  border-top: 1px solid #1a1a1a; background: #060606; flex-shrink: 0;
}
#music-header {
  padding: 10px 20px; cursor: pointer; display: flex;
  align-items: center; justify-content: space-between;
  user-select: none;
}
#music-header:hover { background: #0d0d0d; }
#music-toggle-icon { transition: transform 0.2s; font-style: normal; }
#music-panel.open #music-toggle-icon { transform: rotate(180deg); }
#music-body { display: none; padding: 0 16px 16px; }
#music-panel.open #music-body { display: block; }
#music-tabs { display: flex; gap: 8px; margin-bottom: 12px; }
.music-tab {
  padding: 6px 16px; border: 1px solid #333; border-radius: 8px;
  background: #111; color: #888; cursor: pointer; font-size: 0.85rem;
}
.music-tab.active { background: #1e3a5f; color: #60a5fa; border-color: #2563eb; }
.music-tab-panel { display: none; }
.music-tab-panel.active { display: block; }
#music-now-playing {
  font-size: 0.9rem; color: #60a5fa; margin-bottom: 10px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  min-height: 1.3em;
}
#music-controls { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.music-btn {
  padding: 7px 16px; font-size: 0.85rem; border: none;
  border-radius: 8px; cursor: pointer; font-weight: bold;
}
#btn-music-play  { background: #16a34a; color: white; }
#btn-music-stop  { background: #4b5563; color: white; }
#music-progress-wrap { flex: 1; display: flex; align-items: center; gap: 8px; font-size: 0.8rem; color: #666; }
#music-progress {
  flex: 1; height: 4px; -webkit-appearance: none; appearance: none;
  background: #333; border-radius: 2px; cursor: pointer; outline: none;
}
#music-progress::-webkit-slider-thumb {
  -webkit-appearance: none; width: 12px; height: 12px;
  border-radius: 50%; background: #3b82f6; cursor: pointer;
}
.music-track-list { max-height: 220px; overflow-y: auto; }
.music-track-item {
  padding: 8px 12px; border-radius: 8px; cursor: pointer;
  font-size: 0.9rem; color: #ccc; display: flex; align-items: center; gap: 8px;
}
.music-track-item:hover { background: #161616; }
.music-track-item.playing { background: #0f1f3a; color: #60a5fa; }
.music-track-item::before { content: '♪'; color: #444; }
.music-track-item.playing::before { content: '▶'; color: #3b82f6; }
.music-empty { color: #555; font-size: 0.85rem; padding: 8px 0; }
```

- [ ] **Step 2 : Ajouter le HTML du panneau musique**

Dans `display.html`, après `</div>` fermant `#controls` (après la ligne du `btn-reset`), et avant `</body>`, ajouter :

```html
<div id="music-panel">
  <div id="music-header" onclick="toggleMusic()">
    <span>🎵 Musique</span>
    <div style="display:flex;align-items:center;gap:12px">
      <button class="music-btn" id="btn-usb-refresh" onclick="event.stopPropagation();loadUsbTracks()" style="background:#1a1a1a;color:#888;padding:5px 12px;font-size:0.8rem">↺ Rafraîchir USB</button>
      <i id="music-toggle-icon">▲</i>
    </div>
  </div>
  <div id="music-body">
    <div id="music-now-playing">Aucune piste sélectionnée</div>
    <div id="music-controls">
      <button class="music-btn" id="btn-music-play" onclick="musicPlay()">▶ Play</button>
      <button class="music-btn" id="btn-music-stop" onclick="musicStop()">■ Stop</button>
      <div id="music-progress-wrap">
        <span id="music-time-current">0:00</span>
        <input type="range" id="music-progress" value="0" min="0" step="0.1" oninput="musicSeek(this.value)">
        <span id="music-time-total">0:00</span>
      </div>
    </div>
    <div id="music-tabs">
      <button class="music-tab active" onclick="switchMusicTab('local', this)">Fichiers locaux</button>
      <button class="music-tab"        onclick="switchMusicTab('usb',   this)">Clé USB</button>
    </div>
    <div id="tab-local" class="music-tab-panel active">
      <div class="music-track-list" id="local-track-list">
        <div class="music-empty">Chargement…</div>
      </div>
    </div>
    <div id="tab-usb" class="music-tab-panel">
      <div class="music-track-list" id="usb-track-list">
        <div class="music-empty">Cliquez sur "Rafraîchir USB" pour scanner la clé.</div>
      </div>
    </div>
  </div>
</div>

<audio id="music-audio"></audio>
```

- [ ] **Step 3 : Ajouter le JavaScript du lecteur musical**

Dans le `<script>` de `display.html`, avant la dernière ligne `connectWS();`, ajouter :

```js
// ─── Lecteur musical ─────────────────────────────────
const audio = document.getElementById('music-audio');
let currentTrackName = '';

function toggleMusic() {
  document.getElementById('music-panel').classList.toggle('open');
}

function switchMusicTab(tab, btn) {
  document.querySelectorAll('.music-tab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.music-tab-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('tab-' + tab).classList.add('active');
  if (tab === 'usb' && document.getElementById('usb-track-list').children.length === 1
      && document.getElementById('usb-track-list').querySelector('.music-empty')) {
    loadUsbTracks();
  }
}

function fmtTime(sec) {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function musicPlay() {
  if (!audio.src) return;
  if (audio.paused) { audio.play(); document.getElementById('btn-music-play').textContent = '⏸ Pause'; }
  else { audio.pause(); document.getElementById('btn-music-play').textContent = '▶ Play'; }
}

function musicStop() {
  audio.pause();
  audio.currentTime = 0;
  document.getElementById('btn-music-play').textContent = '▶ Play';
  document.getElementById('music-progress').value = 0;
  document.getElementById('music-time-current').textContent = '0:00';
  document.querySelectorAll('.music-track-item').forEach(el => el.classList.remove('playing'));
  document.getElementById('music-now-playing').textContent = 'Aucune piste sélectionnée';
}

function musicSeek(val) {
  if (audio.duration) audio.currentTime = parseFloat(val);
}

audio.addEventListener('timeupdate', () => {
  if (!audio.duration) return;
  document.getElementById('music-progress').max = audio.duration;
  document.getElementById('music-progress').value = audio.currentTime;
  document.getElementById('music-time-current').textContent = fmtTime(audio.currentTime);
  document.getElementById('music-time-total').textContent = fmtTime(audio.duration);
});
audio.addEventListener('ended', () => {
  document.getElementById('btn-music-play').textContent = '▶ Play';
  document.querySelectorAll('.music-track-item').forEach(el => el.classList.remove('playing'));
});

function loadTrack(url, name, itemEl) {
  audio.src = url;
  audio.load();
  currentTrackName = name;
  document.getElementById('music-now-playing').textContent = '♪ ' + name;
  document.querySelectorAll('.music-track-item').forEach(el => el.classList.remove('playing'));
  if (itemEl) itemEl.classList.add('playing');
  audio.play().then(() => {
    document.getElementById('btn-music-play').textContent = '⏸ Pause';
  }).catch(() => {});
}

function renderTrackList(containerId, tracks, buildUrl) {
  const container = document.getElementById(containerId);
  if (!tracks.length) {
    container.innerHTML = '<div class="music-empty">Aucun fichier audio trouvé.</div>';
    return;
  }
  container.innerHTML = '';
  tracks.forEach(track => {
    const item = document.createElement('div');
    item.className = 'music-track-item';
    item.textContent = track.name;
    item.addEventListener('click', () => loadTrack(buildUrl(track), track.name, item));
    container.appendChild(item);
  });
}

async function loadLocalTracks() {
  try {
    const res = await fetch('/api/local-tracks');
    const tracks = await res.json();
    renderTrackList('local-track-list', tracks, t => t.url);
  } catch {
    document.getElementById('local-track-list').innerHTML =
      '<div class="music-empty">Erreur de chargement.</div>';
  }
}

async function loadUsbTracks() {
  document.getElementById('usb-track-list').innerHTML =
    '<div class="music-empty">Scan en cours…</div>';
  try {
    const res = await fetch('/api/usb-tracks');
    const tracks = await res.json();
    renderTrackList('usb-track-list', tracks,
      t => `/api/usb-track?path=${encodeURIComponent(t.path)}`);
  } catch {
    document.getElementById('usb-track-list').innerHTML =
      '<div class="music-empty">Erreur de scan USB.</div>';
  }
}

// Charger les pistes locales au démarrage
loadLocalTracks();
```

- [ ] **Step 4 : Vérifier manuellement le lecteur**

1. Démarrer le serveur : `cd blindtest-server && node server.js`
2. Ouvrir `http://localhost:3000/display`
3. Un panneau "Musique" apparaît en bas, collapsible au clic
4. Onglet "Fichiers locaux" : liste vide si `public/sounds/` est vide (normal), ou fichiers si présents
5. Copier un `.mp3` dans `public/sounds/`, rafraîchir → fichier apparaît, cliquable, barre de progression fonctionnelle
6. Onglet "Clé USB" → "Rafraîchir USB" → liste (vide si pas de clé, ou fichiers si disponibles)
7. Play/Pause/Stop fonctionnent

- [ ] **Step 5 : Lancer tous les tests**

```bash
cd blindtest-server && npm test
```
Attendu : tous les tests PASS (gameState, wsHandler, server.routes)

- [ ] **Step 6 : Commit final**

```bash
git add blindtest-server/public/display.html
git commit -m "feat: panneau musique collapsible avec onglets local/USB"
```

---

## Self-Review

### Couverture du spec

| Exigence | Tâche |
|---|---|
| Clic sur nom → input inline | Task 3 |
| Validation Enter/blur | Task 3 |
| Serveur stocke mapping alias | Task 2 |
| Message WS `rename` | Task 2 |
| Broadcast à tous les clients | Task 2 |
| Bouton "Nouvelle Manche" | Task 1 |
| Panneau collapsible | Task 5 |
| Deux onglets local / USB | Task 5 |
| Liste fichiers local + Play/Pause/Stop/Progress | Task 5 |
| Route `/api/local-tracks` | Task 4 |
| Route `/api/usb-tracks` scan récursif | Task 4 |
| Route `/api/usb-track` streaming + Range | Task 4 |
| Sécurité path traversal | Task 4 |
| Bouton Rafraîchir USB | Task 5 |
| Mode sombre cohérent | Task 5 (CSS inline dans le thème existant) |
| Pas de nouvelle dépendance npm | ✓ (fs, path, express déjà disponibles) |

### Cohérence des types

- `musicRoutes.js` exporte `{ createMusicRouter }` → importé dans `server.js` et `tests/server.routes.test.js` ✓
- `playerAliases.set(playerId, trimmed)` dans wsHandler.js, `getPlayerNames()` utilise `.get(pid)` ✓
- `startRename(nameDiv, pid)` reçoit le div DOM et le pid string, cohérent avec l'appel dans `updateScores()` ✓

### Sécurité

- Path traversal : `path.resolve(rawPath).startsWith(USB_ROOT + path.sep)` — le `path.sep` garantit que `/media/pi-evil` ne passe pas ✓
- XSS : toutes les insertions dans le DOM utilisent `.textContent` (jamais `.innerHTML` avec données utilisateur) ✓
- Rename : `.trim().slice(0, 32)` évite les noms vides ou trop longs ✓
- Seul le display peut `rename` : guard `isDisplay(ws)` ✓
