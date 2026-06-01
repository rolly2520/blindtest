const { WebSocketServer } = require('ws');
const path = require('path');
const fs = require('fs');
const GameState = require('./gameState');

function setupWebSocket(server, config) {
  const wss = new WebSocketServer({ server });
  const gameState = new GameState(config);
  const players = new Map(); // playerId -> { name, device, ws }
  const playerAliases = new Map(); // playerId -> alias personnalisé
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
    players.forEach(({ name }, pid) => {
      result[pid] = playerAliases.get(pid) || name;
    });
    return result;
  }

  function isDisplay(ws) {
    const pid = wsToPlayer.get(ws);
    if (!pid) return false;
    const player = players.get(pid);
    return player && player.device === 'display';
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
          if (!players.has(playerId) && players.size >= config.maxPlayers) return;
          // Clean up old connection if this playerId was already registered
          const existingEntry = players.get(playerId);
          if (existingEntry && existingEntry.ws !== ws) {
            wsToPlayer.delete(existingEntry.ws);
          }
          const hasAlias = playerAliases.has(playerId);
          players.set(playerId, { name, device, ws });
          wsToPlayer.set(ws, playerId);
          gameState.registerPlayer(playerId);
          sendTo(ws, { type: 'game_state', state: gameState.state });
          sendTo(ws, { type: 'score_update', scores: gameState.getScores() });
          if (hasAlias) {
            broadcast({ type: 'players_update', players: getPlayerNames() });
          } else {
            sendTo(ws, { type: 'players_update', players: getPlayerNames() });
          }
          // Re-send buzz result if a round is in progress
          if (gameState.state === 'buzzed' && gameState.winner) {
            sendTo(ws, {
              type: 'buzz_result',
              winner: gameState.winner,
              name: gameState.winnerName,
              latency: 0,
              scores: gameState.getScores()
            });
          }
          break;
        }

        case 'buzz': {
          const playerId = wsToPlayer.get(ws);
          if (!playerId) return;
          const player = players.get(playerId);
          if (!player) return;
          const serverReceiveTime = Date.now();
          const result = gameState.buzz(playerId, player.name);
          if (!result) return;
          clearRoundTimer();
          const latency = (typeof msg.ts === 'number' && msg.ts > 0)
            ? Math.max(0, serverReceiveTime - msg.ts)
            : 0;
          broadcast({
            type: 'buzz_result',
            winner: result.winner,
            name: result.name,
            latency,
            scores: gameState.getScores()
          });
          break;
        }

        case 'arm': {
          if (!isDisplay(ws)) return;
          if (!gameState.arm()) return;
          startRoundTimer();
          broadcast({ type: 'arm', round: gameState.round });
          broadcast({ type: 'game_state', state: 'armed' });
          break;
        }

        case 'correct': {
          if (!isDisplay(ws)) return;
          if (!gameState.correct()) return;
          clearRoundTimer();
          broadcast({ type: 'score_update', scores: gameState.getScores() });
          broadcast({ type: 'game_state', state: 'scoring' });
          break;
        }

        case 'wrong': {
          if (!isDisplay(ws)) return;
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
          if (!isDisplay(ws)) return;
          if (!gameState.pause()) return;
          clearRoundTimer();
          broadcast({ type: 'game_state', state: 'waiting' });
          break;
        }

        case 'reset': {
          if (!isDisplay(ws)) return;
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
      }
    });

    ws.on('close', () => {
      const playerId = wsToPlayer.get(ws);
      if (playerId) {
        wsToPlayer.delete(ws);
        players.delete(playerId);
      }
    });

    ws.on('error', () => {});
  });

  wss.on('error', (err) => { console.error('[WS Server Error]', err.message); });

  return { wss, gameState };
}

module.exports = { setupWebSocket };
