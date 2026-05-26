# Spec — BlindTest DIY avec buzzers physiques et mobiles

> Date : 2026-05-26  
> Statut : draft  
> Source : blindtest-cahier-des-charges.md v1.0

---

## 1. Vue d'ensemble

Système de blind test musical autonome utilisable en soirée ou en association. Chaque joueur dispose d'un buzzer physique (ESP32 + bouton + LED) connecté en Wi-Fi, ou d'un smartphone (PWA) comme alternative. Un iPad branché sur TV affiche les scores et les résultats en temps réel.

**Périmètre de ce document :** Serveur Node.js (machine à états + WebSocket + fichiers statiques), frontend web (PWA buzzer + affichage animateur), firmware ESP32 (Arduino/C++). La configuration OS du RPi (hostapd, dnsmasq) est hors périmètre de développement logiciel.

---

## 2. Architecture système

```
[ESP32 Buzzer P1..PN]  ──┐
[Smartphones PWA]        ├── ws://192.168.4.1:3000  ──▶  [RPi Node.js :3000]
[iPad display.html]      ┘                                       │
                                                    hotspot Wi-Fi 192.168.4.1
                                                    DHCP 192.168.4.10–50
```

### Composants

| Composant | Technologie | Rôle |
|---|---|---|
| `blindtest-server/server.js` | Node.js 20 + `ws` + `express` | Machine à états, WebSocket, HTTP statique |
| `blindtest-server/public/index.html` | HTML/CSS/JS (PWA) | Buzzer smartphone |
| `blindtest-server/public/display.html` | HTML/CSS/JS | Affichage TV + contrôles animateur |
| `firmware/blindtest.ino` | Arduino C++ (ESP32-C3) | Buzzer physique (un binaire par joueur) |

---

## 3. Structure des fichiers

```
blindtest-server/
├── server.js
├── config.json
├── package.json
└── public/
    ├── index.html
    ├── display.html
    ├── manifest.json
    ├── sw.js
    └── assets/
        ├── style.css
        └── sounds/          # buzz.mp3, victoire.mp3, echec.mp3

firmware/
├── config.h                 # WIFI_SSID, PLAYER_ID, WS_HOST — flashé individuellement
└── blindtest.ino
```

---

## 4. Serveur Node.js

### 4.1 Machine à états

```
waiting ──[arm]──▶ armed ──[buzz reçu]──▶ buzzed ──[scoring]──▶ scoring
   ▲                                                                │
   └──────────────────────[new_round / rebuzz]─────────────────────┘
```

| État | Description | Transitions sortantes |
|---|---|---|
| `waiting` | En attente du démarrage d'une manche | `arm` → `armed` |
| `armed` | Buzzers activés, accepte les messages `buzz` | premier `buzz` → `buzzed` |
| `buzzed` | Un gagnant désigné, attendant validation animateur | `correct` → `scoring`, `wrong` → `armed` (rebuzz) |
| `scoring` | Score mis à jour, manche terminée | `new_round` → `armed`, `reset` → `waiting` |

**Règle anti-triche :** tout message `buzz` reçu hors état `armed` est ignoré silencieusement. Le timestamp `Date.now()` serveur fait foi — le champ `ts` client est ignoré pour le départage.

### 4.2 Protocole WebSocket

#### Client → Serveur

```json
{ "type": "register", "playerId": "P1", "name": "Alice", "device": "esp32|pwa" }
{ "type": "buzz",     "playerId": "P1", "ts": 1718000000123 }
{ "type": "arm" }
{ "type": "correct" }
{ "type": "wrong" }
{ "type": "pause" }
{ "type": "reset" }
{ "type": "ping" }
```

#### Serveur → Tous les clients

```json
{ "type": "game_state",  "state": "waiting|armed|buzzed|scoring" }
{ "type": "arm",         "round": 3 }
{ "type": "buzz_result", "winner": "P1", "name": "Alice", "latency": 7, "scores": { "P1": 3 } }
{ "type": "score_update","scores": { "P1": 4, "P2": 2, "P3": 3 } }
{ "type": "rebuzz" }
{ "type": "new_game" }
{ "type": "pong" }
```

### 4.3 Gestion des connexions

- Chaque client WebSocket est identifié par son `playerId` à la réception du message `register`.
- Un `playerId` déjà enregistré met à jour la connexion (reconnexion transparente).
- À la déconnexion d'un client, son score est conservé en mémoire pour la session.
- Timeout configurable (`roundTimeout` secondes) : si aucun buzz en état `armed`, retour à `waiting` avec diffusion `game_state: waiting`.

### 4.4 Persistance

- Scores en mémoire (objet JS) pour la durée de la session.
- En fin de partie (`reset`), export automatique d'un fichier `scores-YYYY-MM-DD-HH-mm.json` dans `./exports/`.
- Pas de base de données.

### 4.5 HTTP statique

Express sert `public/` sur `/`. Routes spécifiques :
- `GET /` → `public/index.html` (PWA buzzer)
- `GET /display` → `public/display.html` (affichage iPad)
- `GET /manifest.json`, `GET /sw.js` → fichiers PWA

### 4.6 config.json

```json
{
  "maxPlayers": 8,
  "roundTimeout": 30,
  "pointsPerRound": 1,
  "allowRebuzz": true,
  "soundEnabled": true,
  "serverPort": 3000
}
```

---

## 5. Frontend — PWA Buzzer (index.html)

### 5.1 Fonctionnalités

- Saisie du nom du joueur au premier lancement (stocké en `localStorage`).
- Grand bouton central occupant toute la hauteur d'écran — couleur = état courant.
- Vibration haptic à l'appui (`navigator.vibrate(200)`).
- Son de buzz généré via Web Audio API (oscillateur, pas de fichier — fonctionne offline).
- Reconnexion WebSocket automatique toutes les 3 secondes si coupure.
- Installable en PWA (plein écran, icône home screen).

### 5.2 États visuels

| État reçu | Couleur fond | Texte | Action bouton |
|---|---|---|---|
| `waiting` | `#555` gris | "En attente…" | Désactivé |
| `armed` | `#22c55e` vert | "BUZZER !" | Actif (tap) |
| `buzzed` (gagnant) | `#3b82f6` bleu | "TU AS BUZZÉ !" | Désactivé + animation confetti |
| `buzzed` (perdant) | `#ef4444` rouge | "Trop lent !" | Désactivé |
| `scoring` | `#555` gris | "En attente…" | Désactivé |

### 5.3 Service Worker (sw.js)

Cache statique `cache-first` pour `index.html`, `style.css`, `manifest.json`. Les WebSocket ne passent pas par le SW.

---

## 6. Frontend — Affichage iPad (display.html)

### 6.1 Vue principale

- Liste des joueurs avec score affiché en grande police (min 48px).
- Animation centrale au buzz : nom du gagnant en très grand, fond flashant.
- Indicateur de latence (ms) en petit coin bas-droit.
- Timer de manche optionnel (configurable via config.json `roundTimeout`).
- Mode sombre par défaut (fond `#0f0f0f`, texte blanc).

### 6.2 Contrôles animateur (bas d'écran)

| Bouton | Action | Message WS envoyé |
|---|---|---|
| Armer | Lance une nouvelle manche | `{ "type": "arm" }` |
| Bonne réponse | +1 point au gagnant, fin de manche | `{ "type": "correct" }` |
| Mauvaise réponse | Rebuzz (autres joueurs) ou passer | `{ "type": "wrong" }` |
| Pause | Désarme sans passer à une nouvelle manche | `{ "type": "pause" }` |
| Nouvelle partie | Remet tous les scores à zéro | `{ "type": "reset" }` |

### 6.3 Design

- Pas de framework CSS lourd — CSS custom + variables.
- Animations CSS uniquement (keyframes pour le flash du nom).
- Police : system-ui ou Google Fonts (Oswald) si connexion disponible.

---

## 7. Firmware ESP32 (blindtest.ino)

### 7.1 Matériel par buzzer (ESP32-C3 Mini)

| Composant | Broche | Notes |
|---|---|---|
| Bouton arcade 60mm | GPIO4 | INPUT_PULLUP, debounce 50ms |
| LED R | GPIO5 | PWM, 220Ω |
| LED G | GPIO6 | PWM, 220Ω |
| LED B | GPIO7 | PWM, 220Ω |
| Buzzer piezo passif | GPIO8 | PWM via `tone()` |

### 7.2 Machine à états LED

| État firmware | Couleur | Effet |
|---|---|---|
| `CONNECTING` | Blanc | Clignotant rapide (200ms) |
| `IDLE` | Orange | Respiration lente (2s) |
| `ARMED` | Vert | Pulsation lente (1s) |
| `BUZZED` | Bleu | Fixe |
| `WINNER` | Bleu | Flash rapide ×3 puis fixe |
| `LOSER` | Rouge | Fixe 2s puis éteint |

### 7.3 Comportements sonores

| Événement | Son |
|---|---|
| Connexion OK | 2 bips courts aigus (1000Hz, 100ms) |
| Armé | 1 bip très court (800Hz, 50ms) |
| Buzz envoyé | 1 bip court (1200Hz, 80ms) |
| Gagnant | Mélodie 3 notes montantes (C5–E5–G5, 150ms chacune) |
| Perdant | 1 bip grave long (300Hz, 500ms) |

### 7.4 Logique réseau

- Reconnexion WebSocket automatique toutes les 5 secondes si coupure (`webSocket.loop()` + timer).
- Message `register` envoyé à chaque (re)connexion.
- Ping WebSocket toutes les 30 secondes pour maintenir la connexion.

### 7.5 config.h (flashé individuellement par buzzer)

```cpp
#define WIFI_SSID     "BlindTest"
#define WIFI_PASSWORD "blindtest2024"
#define WS_HOST       "192.168.4.1"
#define WS_PORT       3000
#define PLAYER_ID     "P1"          // Unique : P1, P2, P3…
#define PLAYER_NAME   "Alice"
```

### 7.6 Structure loop()

```cpp
void loop() {
  webSocket.loop();    // Gestion WebSocket (réception + heartbeat)
  handleButton();      // Debounce 50ms + envoi buzz si état ARMED
  updateLED();         // Machine à états LED non-bloquante (millis)
  updateBuzzer();      // Sons non-bloquants (tone avec timer millis)
}
```

---

## 8. Tests

### 8.1 Tests serveur (Jest)

| Catégorie | Cas à couvrir |
|---|---|
| Machine à états | Transitions valides, transitions invalides (ex: buzz hors armed) |
| Anti-triche | Buzz ignoré en état `waiting`, `buzzed`, `scoring` |
| Priorité timestamp | Deux buzz simultanés → le premier enregistré serveur gagne |
| Gestion joueurs | Register, reconnexion, déconnexion |
| Protocole WS | Messages malformés, type inconnu |
| Timeout | Retour à `waiting` si pas de buzz après `roundTimeout` |
| Export scores | Fichier JSON créé en fin de partie |

### 8.2 Tests manuels firmware

- LED : vérifier chaque état visuellement.
- Son : vérifier chaque mélodie/bip.
- Rebond bouton : appuis rapides multiples → un seul buzz envoyé.
- Reconnexion : couper le Wi-Fi du RPi, rallumer → ESP32 se reconnecte.

### 8.3 Test d'intégration bout-en-bout

- Connecter 4 buzzers simultanément.
- Mesurer la latence affichée sur l'iPad (cible < 10ms en réseau local).
- Simuler deux appuis simultanés : vérifier qu'un seul gagnant est désigné.
- Coupure Wi-Fi d'un buzzer en cours de partie : vérifier la récupération sans crash serveur.

---

## 9. Points critiques et décisions d'architecture

| Sujet | Décision |
|---|---|
| Timestamp | `Date.now()` serveur fait foi — le `ts` client est logué mais ignoré pour départager |
| Framework WS | `ws` (pas Socket.io) — plus léger, suffisant pour ce cas d'usage |
| Framework HTTP | `express` — simple, compatible avec `ws` en partage du même port via `http.createServer` |
| Offline PWA | Service Worker cache-first pour le fichier buzzer — fonctionne sans réseau externe |
| Son iOS | Web Audio API avec contexte audio initialisé au premier tap utilisateur |
| Multi-connexion | Un `playerId` unique par session — la reconnexion remplace l'ancienne connexion |
| Export | JSON dans `./exports/` — pas de BDD, pas de migration |

---

## 10. Hors périmètre (extensions futures)

- Intégration Spotify
- Écran OLED par buzzer
- Mode équipes
- Historique multi-parties (BDD)
- QR code affiché sur TV
