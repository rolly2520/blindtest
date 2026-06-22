# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Projet

Système de blind test musical autonome avec buzzers physiques Wi-Fi. Le cahier des charges complet est dans `blindtest-cahier-des-charges.md`.

## Architecture

```
[ESP32 buzzers] ──┐
[Smartphones PWA] ┼── WebSocket ──▶ [RPi serveur Node.js :3000]
[iPad affichage]  ┘                      │
                                   hotspot Wi-Fi 192.168.4.1
```

**Trois composants distincts :**

1. **Serveur Node.js** (`blindtest-server/server.js`) — machine à états, WebSocket, fichiers statiques
2. **Firmware Arduino/C++** (`firmware/`) — un binaire par ESP32, avec `PLAYER_ID` unique dans `config.h`
3. **Frontend web** (`blindtest-server/public/`) — `index.html` (PWA buzzer) + `display.html` (iPad animateur)

## Commandes (une fois le projet initialisé)

```bash
# Serveur Node.js
cd blindtest-server
npm install
node server.js

# Tests (à configurer avec Jest ou Mocha)
npm test
npm run test -- --testNamePattern="nom du test"
```

Le firmware ESP32 se compile et se flashe via **Arduino IDE** (pas de CLI npm).

## Structure cible

```
blindtest-server/
├── server.js          # WebSocket + HTTP (Express), machine à états
├── config.json        # Paramètres runtime (maxPlayers, roundTimeout…)
├── package.json
└── public/
    ├── index.html     # PWA buzzer smartphones
    ├── display.html   # Affichage iPad + contrôles animateur
    ├── manifest.json
    ├── sw.js          # Service Worker (offline)
    └── assets/
        ├── style.css
        └── sounds/    # buzz, victoire, échec (mp3/ogg)

firmware/
├── config.h           # WIFI_SSID, PLAYER_ID, WS_HOST — à flasher individuellement
└── blindtest.ino      # Loop principal : handleButton / updateLED / updateBuzzer
```

## Protocole WebSocket

**Client → Serveur :**
```json
{ "type": "register", "playerId": "P1", "name": "Alice", "device": "esp32" }
{ "type": "buzz",     "playerId": "P1", "ts": 1718000000123 }
{ "type": "ping" }
```

**Serveur → Clients :**
```json
{ "type": "game_state",  "state": "waiting|armed|buzzed|scoring" }
{ "type": "arm",         "round": 3 }
{ "type": "buzz_result", "winner": "P1", "latency": 7, "scores": {} }
{ "type": "score_update","scores": { "P1": 4, "P2": 2 } }
{ "type": "rebuzz" }
{ "type": "new_game" }
```

**Machine à états :** `waiting → armed → buzzed → scoring → armed`

Seul l'état `armed` accepte les messages `buzz`. Le timestamp **serveur** fait foi (pas le client).

## Points critiques

- **Anti-triche** : ignorer tous les buzz reçus hors état `armed`
- **ESP32** : reconnexion automatique WebSocket toutes les 5s si coupure
- **iOS PWA** : le son Web Audio API nécessite un premier tap utilisateur
- **Timestamps** : toujours utiliser `Date.now()` côté serveur pour départager les appuis simultanés
- **config.h** : chaque ESP32 doit avoir un `PLAYER_ID` unique (`P1`…`PN`) — flasher individuellement

## Dépendances Node.js prévues

- `ws` — WebSocket serveur (léger, pas Socket.io)
- `express` — servir les fichiers statiques PWA

## Librairies Arduino requises

- `arduinoWebSockets` (Links2004)
- `ArduinoJson`
- Board : ESP32-C3 Mini (via Arduino IDE board manager)

## Tu as accès au NUC via SSH :
- Host : 192.168.1.54
- User : pi
- Mdp : admin
- Port : 22

Connecte-toi en SSH
