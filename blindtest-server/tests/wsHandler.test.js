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
