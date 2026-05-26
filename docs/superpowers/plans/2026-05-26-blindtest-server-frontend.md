# BlindTest — Serveur Node.js + Frontend Web

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire le serveur WebSocket Node.js, la PWA buzzer smartphone et l'affichage iPad/TV du système BlindTest.

**Architecture:** Un serveur HTTP Express partage le même port avec un serveur WebSocket `ws`. La logique de jeu est isolée dans un module `GameState` pur (sans effets de bord) pour faciliter les tests unitaires. Trois types de clients se connectent : ESP32 buzzers, smartphones PWA, iPad affichage. Un message `players_update` supplémentaire est ajouté au protocole pour informer l'affichage des noms des joueurs.

**Tech Stack:** Node.js 20, `ws` ^8, `express` ^4, Jest ^29

---

## Map des fichiers

| Fichier | Responsabilité |
|---|---|
| `blindtest-server/gameState.js` | Machine à états pure — aucun side effect, 100% testable |
| `blindtest-server/wsHandler.js` | Logique WebSocket, gestion des joueurs, export scores |
| `blindtest-server/server.js` | Point d'entrée : HTTP + démarrage |
| `blindtest-server/config.json` | Paramètres runtime |
| `blindtest-server/package.json` | Dépendances + scripts |
| `blindtest-server/tests/gameState.test.js` | Tests unitaires GameState |
| `blindtest-server/tests/wsHandler.test.js` | Tests intégration WebSocket |
| `blindtest-server/public/index.html` | PWA buzzer smartphone |
| `blindtest-server/public/display.html` | Affichage iPad + contrôles animateur |
| `blindtest-server/public/manifest.json` | PWA manifest |
| `blindtest-server/public/sw.js` | Service Worker (offline cache-first) |

---

### Task 1 : Initialiser le projet Node.js

**Files:**
- Create: `blindtest-server/package.json`
- Create: `blindtest-server/config.json`
- Create: `blindtest-server/.gitignore`

- [ ] **Step 1 : Créer les dossiers**

```powershell
New-Item -ItemType Directory -Force blindtest-server/public/assets/sounds
New-Item -ItemType Directory -Force blindtest-server/tests
New-Item -ItemType Directory -Force blindtest-server/exports
```

- [ ] **Step 2 : Créer `blindtest-server/package.json`**

```json
{
  "name": "blindtest-server",
  "version": "1.0.0",
  "description": "Serveur BlindTest — WebSocket + PWA",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "test": "jest --runInBand",
    "test:watch": "jest --watch",
    "test:coverage": "jest --coverage --runInBand"
  },
  "dependencies": {
    "express": "^4.18.2",
    "ws": "^8.16.0"
  },
  "devDependencies": {
    "jest": "^29.7.0"
  }
}
```

- [ ] **Step 3 : Créer `blindtest-server/config.json`**

```json
{
  "maxPlayers": 8,
  "roundTimeout": 30,
  "pointsPerRound": 1,
  "allowRebuzz": true,
  "serverPort": 3000
}
```

- [ ] **Step 4 : Créer `blindtest-server/.gitignore`**

```
node_modules/
exports/
coverage/
```

- [ ] **Step 5 : Installer les dépendances**

```bash
cd blindtest-server && npm install
```

Résultat attendu : `node_modules/` créé, `package-lock.json` généré, aucune erreur.

- [ ] **Step 6 : Commit**

```bash
git add blindtest-server/package.json blindtest-server/config.json blindtest-server/.gitignore
git commit -m "feat: initialiser le projet blindtest-server"
```

---

### Task 2 : Module GameState (TDD)

**Files:**
- Create: `blindtest-server/tests/gameState.test.js`
- Create: `blindtest-server/gameState.js`

- [ ] **Step 1 : Écrire les tests**

Créer `blindtest-server/tests/gameState.test.js` :

```javascript
const GameState = require('../gameState');

const cfg = { pointsPerRound: 1, allowRebuzz: true, roundTimeout: 30 };

describe('GameState — état initial', () => {
  test('state est waiting, round à 0, scores vide', () => {
    const gs = new GameState(cfg);
    expect(gs.state).toBe('waiting');
    expect(gs.round).toBe(0);
    expect(gs.scores).toEqual({});
    expect(gs.winner).toBeNull();
  });
});

describe('GameState — arm()', () => {
  test('depuis waiting passe à armed et incrémente le round', () => {
    const gs = new GameState(cfg);
    expect(gs.arm()).toBe(true);
    expect(gs.state).toBe('armed');
    expect(gs.round).toBe(1);
  });

  test('depuis scoring passe à armed', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    expect(gs.arm()).toBe(true);
    expect(gs.state).toBe('armed');
    expect(gs.round).toBe(2);
  });

  test('depuis buzzed échoue et laisse l\'état inchangé', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.arm()).toBe(false);
    expect(gs.state).toBe('buzzed');
  });

  test('réinitialise winner et buzzTime', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.arm();
    expect(gs.winner).toBeNull();
    expect(gs.buzzTime).toBeNull();
  });
});

describe('GameState — buzz()', () => {
  test('ignoré hors état armed — retourne null', () => {
    const gs = new GameState(cfg);
    expect(gs.buzz('P1', 'Alice')).toBeNull();
    expect(gs.state).toBe('waiting');
  });

  test('en état armed désigne le gagnant et passe à buzzed', () => {
    const gs = new GameState(cfg);
    gs.arm();
    const result = gs.buzz('P1', 'Alice');
    expect(result).toEqual({ winner: 'P1', name: 'Alice' });
    expect(gs.state).toBe('buzzed');
    expect(gs.winner).toBe('P1');
    expect(gs.buzzTime).not.toBeNull();
  });

  test('deuxième buzz ignoré — le premier gagnant est conservé', () => {
    const gs = new GameState(cfg);
    gs.arm();
    gs.buzz('P1', 'Alice');
    expect(gs.buzz('P2', 'Bob')).toBeNull();
    expect(gs.winner).toBe('P1');
  });
});

describe('GameState — correct()', () => {
  test('ajoute pointsPerRound au gagnant et passe à scoring', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.correct()).toBe(true);
    expect(gs.state).toBe('scoring');
    expect(gs.scores['P1']).toBe(1);
  });

  test('ignoré hors état buzzed', () => {
    const gs = new GameState(cfg);
    expect(gs.correct()).toBe(false);
  });

  test('cumule les points sur plusieurs manches', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    expect(gs.scores['P1']).toBe(2);
  });
});

describe('GameState — wrong()', () => {
  test('avec allowRebuzz=true repasse à armed', () => {
    const gs = new GameState(cfg);
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.wrong()).toBe(true);
    expect(gs.state).toBe('armed');
  });

  test('avec allowRebuzz=false passe à scoring', () => {
    const gs = new GameState({ ...cfg, allowRebuzz: false });
    gs.arm(); gs.buzz('P1', 'Alice');
    expect(gs.wrong()).toBe(true);
    expect(gs.state).toBe('scoring');
  });

  test('ignoré hors état buzzed', () => {
    const gs = new GameState(cfg);
    expect(gs.wrong()).toBe(false);
  });
});

describe('GameState — pause()', () => {
  test('depuis armed passe à waiting', () => {
    const gs = new GameState(cfg);
    gs.arm();
    expect(gs.pause()).toBe(true);
    expect(gs.state).toBe('waiting');
  });

  test('ignoré hors état armed', () => {
    const gs = new GameState(cfg);
    expect(gs.pause()).toBe(false);
  });
});

describe('GameState — reset()', () => {
  test('remet state, round, scores et winner à zéro', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.reset();
    expect(gs.state).toBe('waiting');
    expect(gs.round).toBe(0);
    expect(gs.scores).toEqual({});
    expect(gs.winner).toBeNull();
  });
});

describe('GameState — registerPlayer()', () => {
  test('initialise le score à 0', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    expect(gs.scores['P1']).toBe(0);
  });

  test('ne réinitialise pas un joueur déjà inscrit', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    gs.arm(); gs.buzz('P1', 'Alice'); gs.correct();
    gs.registerPlayer('P1');
    expect(gs.scores['P1']).toBe(1);
  });
});

describe('GameState — getScores()', () => {
  test('retourne une copie, pas une référence', () => {
    const gs = new GameState(cfg);
    gs.registerPlayer('P1');
    const scores = gs.getScores();
    scores['P1'] = 999;
    expect(gs.scores['P1']).toBe(0);
  });
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

```bash
cd blindtest-server && npm test -- --testPathPattern=gameState
```

Résultat attendu : `Cannot find module '../gameState'`

- [ ] **Step 3 : Implémenter `blindtest-server/gameState.js`**

```javascript
class GameState {
  constructor(config) {
    this.config = config;
    this.state = 'waiting';
    this.round = 0;
    this.scores = {};
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
  }

  registerPlayer(playerId) {
    if (!(playerId in this.scores)) {
      this.scores[playerId] = 0;
    }
  }

  arm() {
    if (this.state !== 'waiting' && this.state !== 'scoring') return false;
    this.state = 'armed';
    this.round++;
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
    return true;
  }

  buzz(playerId, playerName) {
    if (this.state !== 'armed') return null;
    this.state = 'buzzed';
    this.winner = playerId;
    this.winnerName = playerName;
    this.buzzTime = Date.now();
    return { winner: playerId, name: playerName };
  }

  correct() {
    if (this.state !== 'buzzed') return false;
    this.scores[this.winner] = (this.scores[this.winner] || 0) + this.config.pointsPerRound;
    this.state = 'scoring';
    return true;
  }

  wrong() {
    if (this.state !== 'buzzed') return false;
    this.state = this.config.allowRebuzz ? 'armed' : 'scoring';
    return true;
  }

  pause() {
    if (this.state !== 'armed') return false;
    this.state = 'waiting';
    return true;
  }

  reset() {
    this.state = 'waiting';
    this.round = 0;
    this.scores = {};
    this.winner = null;
    this.winnerName = null;
    this.buzzTime = null;
    return true;
  }

  getScores() {
    return { ...this.scores };
  }
}

module.exports = GameState;
```

- [ ] **Step 4 : Vérifier que les tests passent**

```bash
cd blindtest-server && npm test -- --testPathPattern=gameState
```

Résultat attendu : tous les tests **PASS** (environ 18 tests).

- [ ] **Step 5 : Commit**

```bash
git add blindtest-server/gameState.js blindtest-server/tests/gameState.test.js
git commit -m "feat: module GameState avec machine à états (TDD)"
```

---

### Task 3 : Gestionnaire WebSocket (wsHandler.js)

**Files:**
- Create: `blindtest-server/tests/wsHandler.test.js`
- Create: `blindtest-server/wsHandler.js`

- [ ] **Step 1 : Écrire les tests d'intégration**

Créer `blindtest-server/tests/wsHandler.test.js` :

```javascript
const http = require('http');
const WebSocket = require('ws');
const { setupWebSocket } = require('../wsHandler');

const TEST_CONFIG = {
  pointsPerRound: 1,
  allowRebuzz: true,
  roundTimeout: 0,
  maxPlayers: 8
};

function createTestServer() {
  const server = http.createServer();
  const { wss, gameState } = setupWebSocket(server, TEST_CONFIG);
  return new Promise((resolve) => {
    server.listen(0, () => {
      resolve({ server, wss, gameState, port: server.address().port });
    });
  });
}

function connect(port) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}`);
    ws.on('open', () => resolve(ws));
  });
}

function collectMessages(ws, count, timeoutMs = 500) {
  return new Promise((resolve) => {
    const msgs = [];
    const handler = (data) => {
      msgs.push(JSON.parse(data));
      if (msgs.length >= count) { ws.off('message', handler); resolve(msgs); }
    };
    ws.on('message', handler);
    setTimeout(() => { ws.off('message', handler); resolve(msgs); }, timeoutMs);
  });
}

describe('register', () => {
  let server, port, gameState;
  beforeEach(async () => ({ server, port, gameState } = await createTestServer()));
  afterEach((done) => server.close(done));

  test('envoie game_state + score_update au client', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 2);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    const msgs = await p;
    const types = msgs.map((m) => m.type);
    expect(types).toContain('game_state');
    expect(types).toContain('score_update');
    ws.close();
  });

  test('initialise le score du joueur à 0 dans gameState', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 3);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await p;
    expect(gameState.scores['P1']).toBe(0);
    ws.close();
  });
});

describe('buzz', () => {
  let server, port, gameState;
  beforeEach(async () => ({ server, port, gameState } = await createTestServer()));
  afterEach((done) => server.close(done));

  test('ignoré hors état armed — aucun buzz_result diffusé', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws, 3); // game_state + score_update + players_update
    const p = collectMessages(ws, 1, 200);
    ws.send(JSON.stringify({ type: 'buzz', playerId: 'P1', ts: Date.now() }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'buzz_result')).toBeUndefined();
    expect(gameState.state).toBe('waiting');
    ws.close();
  });

  test('en état armed diffuse buzz_result avec winner et name', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws, 3);
    gameState.arm();
    const p = collectMessages(ws, 1, 500);
    ws.send(JSON.stringify({ type: 'buzz', playerId: 'P1', ts: Date.now() }));
    const msgs = await p;
    const br = msgs.find((m) => m.type === 'buzz_result');
    expect(br).toBeDefined();
    expect(br.winner).toBe('P1');
    expect(br.name).toBe('Alice');
    expect(typeof br.latency).toBe('number');
    ws.close();
  });
});

describe('contrôles animateur', () => {
  let server, port, gameState;
  beforeEach(async () => ({ server, port, gameState } = await createTestServer()));
  afterEach((done) => server.close(done));

  test('arm diffuse arm + game_state:armed', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(ws, 3);
    const p = collectMessages(ws, 2, 500);
    ws.send(JSON.stringify({ type: 'arm' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'arm')).toBeDefined();
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'armed')).toBeDefined();
    ws.close();
  });

  test('correct diffuse score_update + game_state:scoring', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws, 3);
    gameState.arm();
    gameState.buzz('P1', 'Alice');
    const p = collectMessages(ws, 2, 500);
    ws.send(JSON.stringify({ type: 'correct' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'score_update')).toBeDefined();
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'scoring')).toBeDefined();
    ws.close();
  });

  test('wrong avec allowRebuzz diffuse rebuzz + game_state:armed', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws, 3);
    gameState.arm();
    gameState.buzz('P1', 'Alice');
    const p = collectMessages(ws, 2, 500);
    ws.send(JSON.stringify({ type: 'wrong' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'rebuzz')).toBeDefined();
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'armed')).toBeDefined();
    ws.close();
  });

  test('pause diffuse game_state:waiting', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(ws, 3);
    gameState.arm();
    const p = collectMessages(ws, 1, 500);
    ws.send(JSON.stringify({ type: 'pause' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'waiting')).toBeDefined();
    ws.close();
  });

  test('ping répond pong', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 1, 300);
    ws.send(JSON.stringify({ type: 'ping' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'pong')).toBeDefined();
    ws.close();
  });
});
```

- [ ] **Step 2 : Vérifier que les tests échouent**

```bash
cd blindtest-server && npm test -- --testPathPattern=wsHandler
```

Résultat attendu : `Cannot find module '../wsHandler'`

- [ ] **Step 3 : Implémenter `blindtest-server/wsHandler.js`**

```javascript
const { WebSocketServer } = require('ws');
const path = require('path');
const fs = require('fs');
const GameState = require('./gameState');

function setupWebSocket(server, config) {
  const wss = new WebSocketServer({ server });
  const gameState = new GameState(config);
  const players = new Map(); // playerId -> { name, device, ws }
  const wsToPlayer = new Map(); // ws -> playerId
  let roundTimer = null;

  function broadcast(data) {
    const msg = JSON.stringify(data);
    wss.clients.forEach((client) => {
      if (client.readyState === client.OPEN) client.send(msg);
    });
  }

  function sendTo(ws, data) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
  }

  function getPlayerNames() {
    const result = {};
    players.forEach(({ name }, pid) => { result[pid] = name; });
    return result;
  }

  function startRoundTimer() {
    clearTimeout(roundTimer);
    if (config.roundTimeout > 0) {
      roundTimer = setTimeout(() => {
        if (gameState.state === 'armed') {
          gameState.pause();
          broadcast({ type: 'game_state', state: 'waiting' });
        }
      }, config.roundTimeout * 1000);
    }
  }

  function clearRoundTimer() {
    clearTimeout(roundTimer);
  }

  function exportScores(scores) {
    try {
      const dir = path.join(__dirname, 'exports');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const now = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      fs.writeFileSync(
        path.join(dir, `scores-${now}.json`),
        JSON.stringify({ timestamp: now, scores }, null, 2)
      );
    } catch (_) {}
  }

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data); } catch { return; }

      switch (msg.type) {
        case 'register': {
          const { playerId, name, device } = msg;
          if (!playerId || !name) return;
          players.set(playerId, { name, device, ws });
          wsToPlayer.set(ws, playerId);
          gameState.registerPlayer(playerId);
          sendTo(ws, { type: 'game_state', state: gameState.state });
          sendTo(ws, { type: 'score_update', scores: gameState.getScores() });
          broadcast({ type: 'players_update', players: getPlayerNames() });
          break;
        }

        case 'buzz': {
          const playerId = wsToPlayer.get(ws);
          if (!playerId) return;
          const player = players.get(playerId);
          if (!player) return;
          const serverTime = Date.now();
          const result = gameState.buzz(playerId, player.name);
          if (!result) return;
          clearRoundTimer();
          broadcast({
            type: 'buzz_result',
            winner: result.winner,
            name: result.name,
            latency: Date.now() - serverTime,
            scores: gameState.getScores()
          });
          break;
        }

        case 'arm': {
          if (!gameState.arm()) return;
          startRoundTimer();
          broadcast({ type: 'arm', round: gameState.round });
          broadcast({ type: 'game_state', state: 'armed' });
          break;
        }

        case 'correct': {
          if (!gameState.correct()) return;
          clearRoundTimer();
          broadcast({ type: 'score_update', scores: gameState.getScores() });
          broadcast({ type: 'game_state', state: 'scoring' });
          break;
        }

        case 'wrong': {
          if (!gameState.wrong()) return;
          if (gameState.state === 'armed') {
            startRoundTimer();
            broadcast({ type: 'rebuzz' });
            broadcast({ type: 'game_state', state: 'armed' });
          } else {
            clearRoundTimer();
            broadcast({ type: 'game_state', state: 'scoring' });
          }
          break;
        }

        case 'pause': {
          if (!gameState.pause()) return;
          clearRoundTimer();
          broadcast({ type: 'game_state', state: 'waiting' });
          break;
        }

        case 'reset': {
          clearRoundTimer();
          exportScores(gameState.getScores());
          gameState.reset();
          players.forEach((_, pid) => gameState.registerPlayer(pid));
          broadcast({ type: 'new_game' });
          broadcast({ type: 'score_update', scores: gameState.getScores() });
          break;
        }

        case 'ping': {
          sendTo(ws, { type: 'pong' });
          break;
        }
      }
    });

    ws.on('close', () => {
      const playerId = wsToPlayer.get(ws);
      if (playerId) {
        wsToPlayer.delete(ws);
        players.delete(playerId);
      }
    });
  });

  return { wss, gameState };
}

module.exports = { setupWebSocket };
```

- [ ] **Step 4 : Vérifier que les tests passent**

```bash
cd blindtest-server && npm test -- --testPathPattern=wsHandler
```

Résultat attendu : tous les tests **PASS**.

- [ ] **Step 5 : Commit**

```bash
git add blindtest-server/wsHandler.js blindtest-server/tests/wsHandler.test.js
git commit -m "feat: gestionnaire WebSocket avec protocole complet (TDD)"
```

---

### Task 4 : Point d'entrée serveur (server.js)

**Files:**
- Create: `blindtest-server/server.js`

- [ ] **Step 1 : Créer `blindtest-server/server.js`**

```javascript
const http = require('http');
const express = require('express');
const path = require('path');
const config = require('./config.json');
const { setupWebSocket } = require('./wsHandler');

const app = express();
const server = http.createServer(app);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/display', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'display.html'));
});

setupWebSocket(server, config);

server.listen(config.serverPort, () => {
  console.log(`BlindTest démarré  : http://localhost:${config.serverPort}`);
  console.log(`Affichage iPad     : http://localhost:${config.serverPort}/display`);
});

module.exports = { app, server };
```

- [ ] **Step 2 : Vérifier que le serveur démarre sans erreur**

```bash
cd blindtest-server && node server.js
```

Résultat attendu :
```
BlindTest démarré  : http://localhost:3000
Affichage iPad     : http://localhost:3000/display
```

Arrêter avec `Ctrl+C`.

- [ ] **Step 3 : Commit**

```bash
git add blindtest-server/server.js
git commit -m "feat: point d'entrée HTTP + WebSocket (server.js)"
```

---

### Task 5 : PWA Buzzer smartphone (index.html)

**Files:**
- Create: `blindtest-server/public/index.html`

- [ ] **Step 1 : Créer `blindtest-server/public/index.html`**

```html
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <title>BlindTest Buzzer</title>
  <link rel="manifest" href="/manifest.json">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      height: 100vh; height: 100dvh;
      display: flex; flex-direction: column;
      overflow: hidden;
      user-select: none; -webkit-user-select: none;
      touch-action: manipulation;
    }
    #name-screen {
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      height: 100%; background: #1a1a2e; color: white;
      gap: 24px; padding: 32px;
    }
    #name-screen h1 { font-size: 2.5rem; }
    #name-screen input {
      width: 100%; max-width: 320px;
      padding: 14px 20px; font-size: 1.3rem;
      border: 2px solid #444; border-radius: 12px;
      background: #2a2a3e; color: white;
      text-align: center; outline: none;
    }
    #name-screen input:focus { border-color: #22c55e; }
    #join-btn {
      padding: 14px 48px; font-size: 1.2rem; font-weight: bold;
      background: #22c55e; color: white;
      border: none; border-radius: 12px; cursor: pointer;
    }
    #buzzer-screen { display: none; flex-direction: column; height: 100%; }
    #player-info {
      padding: 10px 20px; background: #111;
      color: #888; font-size: 0.85rem; text-align: center; flex-shrink: 0;
    }
    #buzz-btn {
      flex: 1; border: none; cursor: pointer;
      font-size: 2.8rem; font-weight: bold; color: white;
      letter-spacing: 3px;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 16px; background: #333;
      transition: background-color 0.25s;
      -webkit-tap-highlight-color: transparent;
    }
    #buzz-btn:disabled { cursor: not-allowed; }
    #buzz-btn.armed   { background: #16a34a; }
    #buzz-btn.armed:active { background: #15803d; transform: scale(0.98); }
    #buzz-btn.winner  { background: #2563eb; animation: pulse 0.5s ease-in-out 3; }
    #buzz-btn.loser   { background: #dc2626; }
    #status-sub { font-size: 1rem; font-weight: normal; opacity: 0.75; letter-spacing: 1px; }
    @keyframes pulse {
      0%, 100% { background: #2563eb; }
      50%       { background: #60a5fa; }
    }
    #conn-dot {
      position: fixed; bottom: 12px; right: 12px;
      width: 10px; height: 10px; border-radius: 50%;
      background: #dc2626; transition: background 0.3s;
    }
    #conn-dot.ok { background: #22c55e; }
  </style>
</head>
<body>

<div id="name-screen">
  <h1>🎵 BlindTest</h1>
  <input type="text" id="name-input" placeholder="Ton prénom" maxlength="20"
         autocomplete="off" enterkeyhint="done">
  <button id="join-btn">Rejoindre</button>
</div>

<div id="buzzer-screen">
  <div id="player-info">Joueur : <strong id="player-name-display"></strong></div>
  <button id="buzz-btn" disabled>
    <span id="btn-label">EN ATTENTE…</span>
    <span id="status-sub"></span>
  </button>
</div>

<div id="conn-dot"></div>

<script>
  let audioCtx = null, playerId = null, playerName = null, gameState = 'waiting', ws = null;

  function initAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }

  function beep(freq, dur, delay = 0) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.frequency.value = freq; osc.type = 'square';
    const t = audioCtx.currentTime + delay;
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur / 1000);
    osc.start(t); osc.stop(t + dur / 1000 + 0.02);
  }

  const savedName = localStorage.getItem('blindtest_name');
  if (savedName) document.getElementById('name-input').value = savedName;

  function joinGame() {
    const name = document.getElementById('name-input').value.trim();
    if (!name) return;
    initAudio();
    playerName = name;
    playerId = 'PWA_' + Math.random().toString(36).slice(2, 8).toUpperCase();
    localStorage.setItem('blindtest_name', name);
    document.getElementById('player-name-display').textContent = name;
    document.getElementById('name-screen').style.display = 'none';
    document.getElementById('buzzer-screen').style.display = 'flex';
    connectWS();
  }

  document.getElementById('join-btn').addEventListener('click', joinGame);
  document.getElementById('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGame(); });

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);
    ws.onopen = () => {
      document.getElementById('conn-dot').classList.add('ok');
      ws.send(JSON.stringify({ type: 'register', playerId, name: playerName, device: 'pwa' }));
    };
    ws.onclose = () => { document.getElementById('conn-dot').classList.remove('ok'); setTimeout(connectWS, 3000); };
    ws.onerror = () => ws.close();
    ws.onmessage = ({ data }) => handleMessage(JSON.parse(data));
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'game_state': applyState(msg.state); break;
      case 'arm':        applyState('armed');   break;
      case 'rebuzz':     applyState('armed');   break;
      case 'new_game':   applyState('waiting'); break;
      case 'buzz_result':
        applyState(msg.winner === playerId ? 'winner' : 'loser'); break;
    }
  }

  function applyState(state) {
    gameState = state;
    const btn = document.getElementById('buzz-btn');
    const label = document.getElementById('btn-label');
    const sub = document.getElementById('status-sub');
    btn.className = ''; btn.disabled = true; sub.textContent = '';
    switch (state) {
      case 'waiting': case 'scoring':
        label.textContent = 'EN ATTENTE…'; break;
      case 'armed':
        btn.classList.add('armed'); btn.disabled = false;
        label.textContent = 'BUZZER !';
        beep(880, 60); break;
      case 'winner':
        btn.classList.add('winner');
        label.textContent = '🏆 TU AS BUZZÉ !';
        beep(523, 150); beep(659, 150, 0.18); beep(784, 200, 0.36);
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]); break;
      case 'loser':
        btn.classList.add('loser');
        label.textContent = 'TROP LENT !';
        sub.textContent = 'Attends la prochaine manche';
        if (navigator.vibrate) navigator.vibrate(300); break;
    }
  }

  document.getElementById('buzz-btn').addEventListener('click', () => {
    if (gameState !== 'armed' || !ws || ws.readyState !== WebSocket.OPEN) return;
    initAudio(); beep(1200, 80);
    if (navigator.vibrate) navigator.vibrate(150);
    ws.send(JSON.stringify({ type: 'buzz', playerId, ts: Date.now() }));
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
</script>
</body>
</html>
```

- [ ] **Step 2 : Tester manuellement dans le navigateur**

Démarrer `node server.js`, ouvrir `http://localhost:3000`.

Valider :
1. L'écran de saisie de nom s'affiche.
2. Après validation, le grand bouton gris "EN ATTENTE…" apparaît.
3. Le point vert (bas-droite) confirme la connexion WebSocket.

- [ ] **Step 3 : Commit**

```bash
git add blindtest-server/public/index.html
git commit -m "feat: PWA buzzer smartphone (index.html)"
```

---

### Task 6 : Affichage iPad (display.html)

**Files:**
- Create: `blindtest-server/public/display.html`

- [ ] **Step 1 : Créer `blindtest-server/public/display.html`**

```html
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>BlindTest — Affichage</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #0a0a0a; color: #f0f0f0;
      min-height: 100vh; display: flex; flex-direction: column;
    }
    #conn-bar {
      text-align: center; padding: 6px;
      font-size: 0.75rem; background: #1a0a0a; color: #ef4444; flex-shrink: 0;
    }
    #conn-bar.ok { background: transparent; color: #22c55e; }
    #header {
      padding: 16px 24px; display: flex;
      align-items: center; justify-content: space-between;
      border-bottom: 1px solid #1a1a1a; flex-shrink: 0;
    }
    #header h1 { font-size: 1.8rem; }
    #round-badge {
      background: #1a1a1a; border: 1px solid #333;
      border-radius: 20px; padding: 6px 18px;
      font-size: 0.9rem; color: #888;
    }
    #winner-zone {
      padding: 32px; text-align: center; min-height: 180px;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center; flex-shrink: 0;
    }
    #winner-name {
      font-size: clamp(3rem, 10vw, 7rem); font-weight: 900;
      letter-spacing: -2px; opacity: 0;
      transition: opacity 0.2s; line-height: 1;
    }
    #winner-name.show { opacity: 1; }
    #winner-name.flash { animation: flash 0.4s ease-in-out 5; }
    @keyframes flash {
      0%, 100% { color: #f0f0f0; }
      50% { color: #fbbf24; text-shadow: 0 0 40px #fbbf24; }
    }
    #latency-info { color: #444; font-size: 0.8rem; margin-top: 8px; }
    #scores {
      flex: 1; display: flex; flex-wrap: wrap;
      gap: 16px; padding: 0 24px 24px;
      align-content: flex-start; justify-content: center;
    }
    .player-card {
      background: #141414; border: 2px solid #2a2a2a;
      border-radius: 16px; padding: 20px 28px;
      text-align: center; min-width: 140px;
      transition: border-color 0.3s, background 0.3s;
    }
    .player-card.winner { border-color: #3b82f6; background: #0f1f3a; }
    .player-card .p-name { font-size: 1.1rem; color: #aaa; margin-bottom: 4px; }
    .player-card .p-score { font-size: 3.5rem; font-weight: 900; line-height: 1; }
    #controls {
      padding: 16px 20px; display: flex; flex-wrap: wrap;
      gap: 10px; justify-content: center;
      border-top: 1px solid #1a1a1a; background: #060606; flex-shrink: 0;
    }
    .ctrl {
      padding: 12px 24px; font-size: 0.95rem; font-weight: bold;
      border: none; border-radius: 10px; cursor: pointer;
      transition: opacity 0.15s, transform 0.1s;
    }
    .ctrl:active { transform: scale(0.97); }
    .ctrl:disabled { opacity: 0.35; cursor: not-allowed; transform: none; }
    #btn-arm     { background: #16a34a; color: white; }
    #btn-correct { background: #2563eb; color: white; }
    #btn-wrong   { background: #d97706; color: white; }
    #btn-pause   { background: #4b5563; color: white; }
    #btn-reset   { background: #dc2626; color: white; }
  </style>
</head>
<body>

<div id="conn-bar">● Connexion en cours…</div>

<div id="header">
  <h1>🎵 BlindTest</h1>
  <div id="round-badge">Manche <span id="round-num">—</span></div>
</div>

<div id="winner-zone">
  <div id="winner-name"></div>
  <div id="latency-info"></div>
</div>

<div id="scores"></div>

<div id="controls">
  <button class="ctrl" id="btn-arm">▶ Armer</button>
  <button class="ctrl" id="btn-correct" disabled>✓ Bonne réponse</button>
  <button class="ctrl" id="btn-wrong"   disabled>✗ Mauvaise réponse</button>
  <button class="ctrl" id="btn-pause"   disabled>⏸ Pause</button>
  <button class="ctrl" id="btn-reset">↺ Nouvelle partie</button>
</div>

<script>
  let ws = null;
  const playerNames = {}; // playerId -> displayName

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);
    ws.onopen = () => {
      setConn(true);
      ws.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    };
    ws.onclose = () => { setConn(false); setTimeout(connectWS, 3000); };
    ws.onerror  = () => ws.close();
    ws.onmessage = ({ data }) => handleMessage(JSON.parse(data));
  }

  function setConn(ok) {
    const bar = document.getElementById('conn-bar');
    bar.textContent = ok ? '● Connecté' : '● Déconnecté — reconnexion…';
    bar.className = ok ? 'ok' : '';
  }

  function send(data) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'game_state':     applyState(msg.state); break;
      case 'players_update': Object.assign(playerNames, msg.players); break;
      case 'arm':
        document.getElementById('round-num').textContent = msg.round;
        clearWinner(); applyState('armed'); break;
      case 'buzz_result':
        playerNames[msg.winner] = msg.name;
        showWinner(msg.winner, msg.name, msg.latency);
        updateScores(msg.scores); applyState('buzzed'); break;
      case 'score_update': updateScores(msg.scores); break;
      case 'rebuzz':       clearWinner(); applyState('armed'); break;
      case 'new_game':
        clearWinner(); updateScores({});
        document.getElementById('round-num').textContent = '—';
        applyState('waiting'); break;
    }
  }

  function applyState(state) {
    const armed  = state === 'armed';
    const buzzed = state === 'buzzed';
    document.getElementById('btn-arm').disabled     = armed || buzzed;
    document.getElementById('btn-correct').disabled = !buzzed;
    document.getElementById('btn-wrong').disabled   = !buzzed;
    document.getElementById('btn-pause').disabled   = !armed;
  }

  function showWinner(winnerId, winnerName, latency) {
    const el = document.getElementById('winner-name');
    el.textContent = winnerName;
    el.className = ''; void el.offsetWidth;
    el.className = 'show flash';
    document.getElementById('latency-info').textContent = `Latence : ${latency} ms`;
    document.querySelectorAll('.player-card').forEach((c) => {
      c.classList.toggle('winner', c.dataset.pid === winnerId);
    });
  }

  function clearWinner() {
    const el = document.getElementById('winner-name');
    el.className = ''; el.textContent = '';
    document.getElementById('latency-info').textContent = '';
    document.querySelectorAll('.player-card').forEach((c) => c.classList.remove('winner'));
  }

  function updateScores(scores) {
    const container = document.getElementById('scores');
    container.innerHTML = '';
    Object.entries(scores)
      .filter(([pid]) => pid !== 'DISPLAY')
      .sort(([, a], [, b]) => b - a)
      .forEach(([pid, score]) => {
        const card = document.createElement('div');
        card.className = 'player-card';
        card.dataset.pid = pid;
        card.innerHTML = `<div class="p-name">${playerNames[pid] || pid}</div><div class="p-score">${score}</div>`;
        container.appendChild(card);
      });
  }

  document.getElementById('btn-arm').addEventListener('click',     () => send({ type: 'arm' }));
  document.getElementById('btn-correct').addEventListener('click', () => send({ type: 'correct' }));
  document.getElementById('btn-wrong').addEventListener('click',   () => send({ type: 'wrong' }));
  document.getElementById('btn-pause').addEventListener('click',   () => send({ type: 'pause' }));
  document.getElementById('btn-reset').addEventListener('click',   () => {
    if (confirm('Remettre les scores à zéro ?')) send({ type: 'reset' });
  });

  connectWS();
</script>
</body>
</html>
```

- [ ] **Step 2 : Test de scénario complet dans le navigateur**

Démarrer `node server.js`. Ouvrir deux onglets :
- `http://localhost:3000` → saisir "Alice", rejoindre
- `http://localhost:3000/display`

Valider le scénario bout en bout :
1. Cliquer "Armer" → le bouton buzzer passe au vert, manche 1 s'affiche
2. Cliquer le buzzer → le nom "Alice" apparaît en grand sur l'affichage avec animation jaune
3. Cliquer "Bonne réponse" → score d'Alice passe à 1
4. Cliquer "Armer" → manche 2, winner zone vidée
5. Cliquer "Mauvaise réponse" → le buzzer repasse au vert (rebuzz)
6. Cliquer "Pause" → le buzzer repasse au gris
7. Cliquer "Nouvelle partie" → confirmer → scores à zéro

- [ ] **Step 3 : Commit**

```bash
git add blindtest-server/public/display.html
git commit -m "feat: affichage iPad avec contrôles animateur (display.html)"
```

---

### Task 7 : PWA manifest + Service Worker

**Files:**
- Create: `blindtest-server/public/manifest.json`
- Create: `blindtest-server/public/sw.js`

- [ ] **Step 1 : Créer `blindtest-server/public/manifest.json`**

```json
{
  "name": "BlindTest Buzzer",
  "short_name": "BlindTest",
  "description": "Buzzer pour blind test musical",
  "start_url": "/",
  "display": "fullscreen",
  "orientation": "portrait",
  "background_color": "#1a1a2e",
  "theme_color": "#1a1a2e",
  "icons": [
    {
      "src": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%8E%B5%3C/text%3E%3C/svg%3E",
      "sizes": "any",
      "type": "image/svg+xml",
      "purpose": "any maskable"
    }
  ]
}
```

- [ ] **Step 2 : Créer `blindtest-server/public/sw.js`**

```javascript
const CACHE = 'blindtest-v1';
const PRECACHE = ['/', '/manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.url.includes('ws://') || e.request.url.includes('wss://')) return;
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
```

- [ ] **Step 3 : Vérifier l'installabilité PWA**

Ouvrir `http://localhost:3000` dans Chrome DevTools → Application → Service Workers : vérifier Status = "activated and running". Onglet Manifest : vérifier aucune erreur critique.

- [ ] **Step 4 : Commit**

```bash
git add blindtest-server/public/manifest.json blindtest-server/public/sw.js
git commit -m "feat: PWA manifest et Service Worker (offline)"
```

---

### Task 8 : Validation finale

**Files:** aucun

- [ ] **Step 1 : Lancer tous les tests**

```bash
cd blindtest-server && npm test
```

Résultat attendu : tous les tests **PASS** (GameState + wsHandler).

- [ ] **Step 2 : Couverture de code**

```bash
cd blindtest-server && npm run test:coverage
```

Résultat attendu : `gameState.js` et `wsHandler.js` > 80% de branches couvertes.

- [ ] **Step 3 : Commit final**

```bash
git add -A
git commit -m "test: validation couverture complète"
```
