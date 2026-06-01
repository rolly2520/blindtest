const http = require('http');
const express = require('express');
const path = require('path');
const config = require('./config.json');
const { setupWebSocket } = require('./wsHandler');
const { createMusicRouter } = require('./musicRoutes');

const app = express();
const server = http.createServer(app);

app.use(express.static(path.join(__dirname, 'public')));
app.use(createMusicRouter());
app.get('/display', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'display.html'));
});

setupWebSocket(server, config);

server.listen(config.serverPort, () => {
  console.log(`BlindTest démarré  : http://localhost:${config.serverPort}`);
  console.log(`Affichage iPad     : http://localhost:${config.serverPort}/display`);
});

module.exports = { app, server };
