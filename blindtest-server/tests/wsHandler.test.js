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
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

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
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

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
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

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
    const wsDisplay = await connect(port);
    wsDisplay.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(wsDisplay, 3);
    gameState.arm();
    gameState.buzz('DISPLAY', 'Affichage');
    const p = collectMessages(wsDisplay, 2, 500);
    wsDisplay.send(JSON.stringify({ type: 'correct' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'score_update')).toBeDefined();
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'scoring')).toBeDefined();
    wsDisplay.close();
  });

  test('wrong avec allowRebuzz diffuse rebuzz + game_state:armed', async () => {
    const wsDisplay = await connect(port);
    wsDisplay.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(wsDisplay, 3);
    gameState.arm();
    gameState.buzz('DISPLAY', 'Affichage');
    const p = collectMessages(wsDisplay, 2, 500);
    wsDisplay.send(JSON.stringify({ type: 'wrong' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'rebuzz')).toBeDefined();
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'armed')).toBeDefined();
    wsDisplay.close();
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

describe('register — validation', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('ignoré si playerId manquant', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 1, 200);
    ws.send(JSON.stringify({ type: 'register', name: 'Alice', device: 'pwa' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state')).toBeUndefined();
    ws.close();
  });

  test('ignoré si name manquant', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 1, 200);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', device: 'pwa' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state')).toBeUndefined();
    ws.close();
  });
});

describe('buzz — client non enregistré', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test("ignoré si le client n'a pas envoyé de register", async () => {
    const ws = await connect(port);
    gameState.arm();
    const p = collectMessages(ws, 1, 200);
    ws.send(JSON.stringify({ type: 'buzz', ts: Date.now() }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'buzz_result')).toBeUndefined();
    ws.close();
  });
});

describe('buzz — latence sans timestamp', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('buzz sans ts valide retourne latency 0 dans buzz_result', async () => {
    const ws = await connect(port);
    ws.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws, 3);
    gameState.arm();
    const p = collectMessages(ws, 1, 500);
    // Send buzz without ts field → ternary false branch → latency = 0
    ws.send(JSON.stringify({ type: 'buzz' }));
    const msgs = await p;
    const br = msgs.find((m) => m.type === 'buzz_result');
    expect(br).toBeDefined();
    expect(br.latency).toBe(0);
    ws.close();
  });
});

describe('message malformé', () => {
  let server, wss, port;
  beforeEach(async () => ({ server, wss, port } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('JSON invalide ignoré — pas de crash serveur', async () => {
    const ws = await connect(port);
    const p = collectMessages(ws, 1, 200);
    ws.send('not-json{{{');
    const msgs = await p;
    expect(msgs.length).toBe(0);
    ws.close();
  });
});

describe('wrong — sans rebuzz', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('wrong sans allowRebuzz diffuse game_state:scoring (pas de rebuzz)', async () => {
    const s = http.createServer();
    const { wss: w2, gameState: gs2 } = setupWebSocket(s, { ...TEST_CONFIG, allowRebuzz: false });
    await new Promise((resolve) => s.listen(0, resolve));
    const p2 = s.address().port;

    const wsDisplay = await connect(p2);
    wsDisplay.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(wsDisplay, 3);
    gs2.arm();
    gs2.buzz('DISPLAY', 'Affichage');

    const p = collectMessages(wsDisplay, 1, 500);
    wsDisplay.send(JSON.stringify({ type: 'wrong' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'scoring')).toBeDefined();
    expect(msgs.find((m) => m.type === 'rebuzz')).toBeUndefined();

    wsDisplay.close();
    await new Promise((resolve) => { w2.clients.forEach((c) => c.terminate()); s.close(resolve); });
  });
});

describe('reset', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('reset diffuse new_game + score_update', async () => {
    const wsDisplay = await connect(port);
    wsDisplay.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(wsDisplay, 3);
    gameState.arm();
    gameState.buzz('DISPLAY', 'Affichage');
    gameState.correct();

    const p = collectMessages(wsDisplay, 2, 500);
    wsDisplay.send(JSON.stringify({ type: 'reset' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'new_game')).toBeDefined();
    expect(msgs.find((m) => m.type === 'score_update')).toBeDefined();
    expect(gameState.state).toBe('waiting');
    wsDisplay.close();
  });
});

describe('register — reconnexion même playerId', () => {
  let server, wss, port, gameState;
  beforeEach(async () => ({ server, wss, port, gameState } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('réenregistrer le même playerId depuis une nouvelle connexion nettoie l\'ancienne', async () => {
    const ws1 = await connect(port);
    ws1.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice', device: 'pwa' }));
    await collectMessages(ws1, 3);

    // Second connection registers with the same playerId
    const ws2 = await connect(port);
    const p = collectMessages(ws2, 3, 500);
    ws2.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'Alice2', device: 'pwa' }));
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state')).toBeDefined();
    expect(gameState.scores['P1']).toBe(0);
    ws1.close();
    ws2.close();
  });
});

describe('roundTimeout — expiration du timer', () => {
  test('arm avec roundTimeout déclenche passage à waiting après expiration', async () => {
    const s = http.createServer();
    const { wss: w2 } = setupWebSocket(s, { ...TEST_CONFIG, roundTimeout: 1 });
    await new Promise((resolve) => s.listen(0, resolve));
    const p2 = s.address().port;

    const ws = await connect(p2);
    ws.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(ws, 3);

    // arm via WebSocket message → starts the 1-second timer inside the handler
    ws.send(JSON.stringify({ type: 'arm' }));
    await collectMessages(ws, 2, 300); // consume arm + game_state:armed

    // Wait for the timeout to fire (roundTimeout=1s → waiting)
    const p = collectMessages(ws, 1, 2000);
    const msgs = await p;
    expect(msgs.find((m) => m.type === 'game_state' && m.state === 'waiting')).toBeDefined();

    ws.close();
    await new Promise((resolve) => { w2.clients.forEach((c) => c.terminate()); s.close(resolve); });
  }, 5000);
});

describe('rename', () => {
  let server, wss, port;
  beforeEach(async () => ({ server, wss, port } = await createTestServer()));
  afterEach((done) => { wss.clients.forEach((c) => c.terminate()); server.close(done); });

  test('le display peut renommer un joueur et tous les clients reçoivent players_update', async () => {
    const display = await connect(port);
    const buzzer  = await connect(port);

    display.send(JSON.stringify({ type: 'register', playerId: 'DISPLAY', name: 'Affichage', device: 'display' }));
    await collectMessages(display, 3, 200);

    buzzer.send(JSON.stringify({ type: 'register', playerId: 'P1', name: 'P1', device: 'esp32' }));
    await Promise.all([
      collectMessages(buzzer, 3, 200),
      collectMessages(display, 1, 200), // players_update broadcasted to display when buzzer joins
    ]);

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

    expect(received.some(m => m.type === 'players_update' && m.players && m.players['P1'] === 'Hacker')).toBe(false);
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
