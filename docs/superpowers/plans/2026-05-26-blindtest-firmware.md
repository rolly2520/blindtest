# BlindTest — Firmware ESP32

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Programmer le firmware Arduino/C++ pour les buzzers ESP32-C3 : connexion Wi-Fi, WebSocket, LED RVB animée, buzzer piezo, bouton avec debounce.

**Architecture:** Un seul `.ino` contient la loop principale. `config.h` est modifié avant chaque flash pour définir le `PLAYER_ID` unique du buzzer. Toute la logique LED et son est non-bloquante via `millis()`.

**Tech Stack:** Arduino IDE 2.x, ESP32-C3 board support (Espressif v2.x), librairies `WebSockets` (Links2004) et `ArduinoJson` (v7)

> **Prérequis :** Le serveur Node.js (plan `2026-05-26-blindtest-server-frontend.md`) doit être démarré avant de tester le firmware.

---

## Map des fichiers

| Fichier | Responsabilité |
|---|---|
| `firmware/config.h` | Constantes réseau et identité du joueur — modifié avant chaque flash |
| `firmware/blindtest.ino` | Loop principale : WebSocket, LED, son, bouton |

---

### Task 1 : Configurer Arduino IDE

- [ ] **Step 1 : Ajouter le support ESP32-C3**

Dans Arduino IDE → Fichier → Préférences → "URL de gestionnaire de cartes supplémentaires", ajouter :
```
https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json
```

Outils → Gestionnaire de cartes → chercher **esp32** → installer **"esp32 by Espressif Systems"** (v2.x recommandé).

Sélectionner la carte : **Outils → Type de carte → ESP32 Arduino → ESP32C3 Dev Module**

- [ ] **Step 2 : Installer les librairies**

Outils → Gérer les bibliothèques :
- Chercher **WebSockets** by Markus Sattler (Links2004) → installer (v2.x)
- Chercher **ArduinoJson** by Benoit Blanchon → installer (v7.x)

- [ ] **Step 3 : Vérifier la compilation d'un sketch vide**

Nouveau sketch → Vérifier (✓). Résultat attendu : `Compilation terminée`.

---

### Task 2 : Créer config.h

**Files:**
- Create: `firmware/config.h`

- [ ] **Step 1 : Créer `firmware/config.h`**

```cpp
#pragma once

// Réseau Wi-Fi (hotspot RPi)
#define WIFI_SSID     "BlindTest"
#define WIFI_PASSWORD "blindtest2024"

// Serveur WebSocket
#define WS_HOST  "192.168.4.1"
#define WS_PORT  3000
#define WS_PATH  "/"

// Identité du joueur — à modifier pour chaque buzzer avant de flasher
#define PLAYER_ID    "P1"
#define PLAYER_NAME  "Alice"

// Broches ESP32-C3 Mini
#define PIN_BTN   4    // Bouton arcade (INPUT_PULLUP)
#define PIN_LED_R 5    // LED rouge (220 Ω en série)
#define PIN_LED_G 6    // LED verte
#define PIN_LED_B 7    // LED bleue
#define PIN_BUZZ  8    // Buzzer piezo passif (PWM)
```

---

### Task 3 : Firmware principal (blindtest.ino)

**Files:**
- Create: `firmware/blindtest.ino`

- [ ] **Step 1 : Créer `firmware/blindtest.ino`**

```cpp
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include "config.h"

// ── Machine à états ───────────────────────────────────────
enum State { CONNECTING, IDLE, ARMED, BUZZED, WINNER, LOSER };
State state = CONNECTING;

// ── WebSocket ─────────────────────────────────────────────
WebSocketsClient webSocket;
bool wsConnected = false;

// ── LED : animation non-bloquante ─────────────────────────
unsigned long ledTimer = 0;
int ledPhase = 0;

void setLed(int r, int g, int b) {
  analogWrite(PIN_LED_R, r);
  analogWrite(PIN_LED_G, g);
  analogWrite(PIN_LED_B, b);
}

void updateLED() {
  unsigned long now = millis();
  switch (state) {

    case CONNECTING: {
      // Blanc clignotant rapide (150 ms)
      if (now - ledTimer > 150) {
        ledPhase ^= 1;
        ledTimer = now;
        setLed(ledPhase ? 255 : 0, ledPhase ? 255 : 0, ledPhase ? 255 : 0);
      }
      break;
    }

    case IDLE: {
      // Respiration orange (période 2 s)
      float t  = (float)(now % 2000) / 2000.0f;
      float br = t < 0.5f ? t * 2.0f : (1.0f - t) * 2.0f;
      setLed((int)(255 * br), (int)(60 * br), 0);
      break;
    }

    case ARMED: {
      // Pulsation verte (période 1 s), minimum 30 % de luminosité
      float t  = (float)(now % 1000) / 1000.0f;
      float br = t < 0.5f ? t * 2.0f : (1.0f - t) * 2.0f;
      br = 0.3f + br * 0.7f;
      setLed(0, (int)(255 * br), 0);
      break;
    }

    case BUZZED:
      setLed(0, 0, 180);
      break;

    case WINNER: {
      // Bleu clignotant rapide x3 puis fixe (géré par le changement d'état)
      if (now - ledTimer > 150) {
        ledPhase ^= 1;
        ledTimer = now;
      }
      setLed(0, 0, ledPhase ? 255 : 60);
      break;
    }

    case LOSER:
      setLed(200, 0, 0);
      break;
  }
}

// ── Buzzer : séquence non-bloquante ───────────────────────
struct ToneStep { int freq; int dur; int delay; };
static ToneStep toneQueue[8];
static int toneCount = 0, toneIdx = 0;
static unsigned long toneStepStart = 0;

void clearTones() { toneCount = 0; toneIdx = 0; toneStepStart = 0; noTone(PIN_BUZZ); }

void addTone(int freq, int dur, int delayMs = 0) {
  if (toneCount < 8) toneQueue[toneCount++] = { freq, dur, delayMs };
}

void playConnectSound() { clearTones(); addTone(1000,100); addTone(1400,100,120); }
void playArmedSound()   { clearTones(); addTone(800,50); }
void playBuzzSound()    { clearTones(); addTone(1200,80); }
void playWinnerSound()  { clearTones(); addTone(523,150); addTone(659,150,170); addTone(784,250,340); }
void playLoserSound()   { clearTones(); addTone(200,500); }

void updateBuzzer() {
  if (toneIdx >= toneCount) return;
  unsigned long now = millis();
  ToneStep& t = toneQueue[toneIdx];
  if (toneStepStart == 0) toneStepStart = now;
  unsigned long elapsed = now - toneStepStart;
  if (elapsed < (unsigned long)t.delay) return;
  if (elapsed < (unsigned long)(t.delay + t.dur)) {
    tone(PIN_BUZZ, t.freq);
  } else {
    noTone(PIN_BUZZ);
    toneStepStart = 0;
    toneIdx++;
  }
}

// ── Bouton avec debounce 50 ms ─────────────────────────────
bool lastBtnState         = HIGH;
unsigned long lastBtnTime = 0;

void handleButton() {
  if (state != ARMED || !wsConnected) return;
  bool pressed = (digitalRead(PIN_BTN) == LOW);
  if (pressed && lastBtnState == HIGH && millis() - lastBtnTime > 50) {
    lastBtnTime = millis();
    playBuzzSound();

    StaticJsonDocument<128> doc;
    doc["type"]     = "buzz";
    doc["playerId"] = PLAYER_ID;
    doc["ts"]       = (unsigned long)millis();
    char buf[128];
    serializeJson(doc, buf);
    webSocket.sendTXT(buf);

    state = BUZZED;
  }
  lastBtnState = pressed ? LOW : HIGH;
}

// ── Réception des messages WebSocket ─────────────────────
void onWebSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {

    case WStype_CONNECTED: {
      wsConnected = true;
      state       = IDLE;
      ledPhase    = 0;
      playConnectSound();

      StaticJsonDocument<128> doc;
      doc["type"]     = "register";
      doc["playerId"] = PLAYER_ID;
      doc["name"]     = PLAYER_NAME;
      doc["device"]   = "esp32";
      char buf[128];
      serializeJson(doc, buf);
      webSocket.sendTXT(buf);
      Serial.println("[WS] Connecté — register envoyé");
      break;
    }

    case WStype_DISCONNECTED:
      wsConnected = false;
      state       = CONNECTING;
      Serial.println("[WS] Déconnecté");
      break;

    case WStype_TEXT: {
      StaticJsonDocument<256> doc;
      if (deserializeJson(doc, payload)) return;
      const char* msgType = doc["type"];
      if (!msgType) return;

      if (strcmp(msgType, "arm") == 0 || strcmp(msgType, "rebuzz") == 0) {
        state    = ARMED;
        ledPhase = 0;
        playArmedSound();

      } else if (strcmp(msgType, "buzz_result") == 0) {
        const char* winner = doc["winner"];
        if (winner && strcmp(winner, PLAYER_ID) == 0) {
          state    = WINNER;
          ledPhase = 0;
          ledTimer = millis();
          playWinnerSound();
        } else {
          state = LOSER;
          playLoserSound();
        }

      } else if (strcmp(msgType, "game_state") == 0) {
        const char* s = doc["state"];
        if (s && (strcmp(s, "waiting") == 0 || strcmp(s, "scoring") == 0)) {
          if (state != CONNECTING) state = IDLE;
        }

      } else if (strcmp(msgType, "new_game") == 0) {
        state = IDLE;
      }
      break;
    }

    default: break;
  }
}

// ── Setup & Loop ──────────────────────────────────────────
void setup() {
  Serial.begin(115200);

  pinMode(PIN_BTN,   INPUT_PULLUP);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_B, OUTPUT);
  pinMode(PIN_BUZZ,  OUTPUT);

  Serial.printf("[WiFi] Connexion à %s...\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  webSocket.begin(WS_HOST, WS_PORT, WS_PATH);
  webSocket.onEvent(onWebSocketEvent);
  webSocket.setReconnectInterval(5000);
}

void loop() {
  webSocket.loop();
  handleButton();
  updateLED();
  updateBuzzer();
}
```

- [ ] **Step 2 : Compiler le sketch**

Arduino IDE → Vérifier (✓). Résultat attendu : `Compilation terminée` sans erreur.

Si erreur `tone() not found` : ce board ESP32-C3 supporte `tone()` depuis espressif v2.x. Vérifier la version du board support installé.

- [ ] **Step 3 : Flasher le premier buzzer (P1)**

`config.h` doit avoir :
```cpp
#define PLAYER_ID   "P1"
#define PLAYER_NAME "Alice"
```

Connecter l'ESP32-C3 en USB. Outils → Port → sélectionner le port COM de l'ESP32. Arduino IDE → Téléverser (→).

Ouvrir le Moniteur Série (115200 baud). Résultat attendu :
```
[WiFi] Connexion à BlindTest...
[WS] Connecté — register envoyé
```

- [ ] **Step 4 : Tester le buzzer physique**

Avec le serveur Node.js démarré sur le RPi (ou PC local avec SSID BlindTest) :

1. **Connexion :** LED clignote blanc → passe en orange (IDLE). Moniteur Série affiche `[WS] Connecté`.
2. **Armement :** Depuis `http://192.168.4.1:3000/display`, cliquer "Armer" → LED passe au vert pulsé.
3. **Buzz :** Appuyer sur le bouton → LED bleue, son de buzz, buzz_result s'affiche sur l'iPad.
4. **Victoire :** Si gagnant → LED bleue clignotante + mélodie montante.
5. **Défaite :** Si perdant → LED rouge + bip grave.
6. **Fin de manche :** Cliquer "Bonne réponse" sur l'iPad → LED repasse en orange.

- [ ] **Step 5 : Flasher les buzzers suivants**

Pour chaque buzzer supplémentaire, modifier `config.h` avant de flasher :

| Buzzer | PLAYER_ID | PLAYER_NAME |
|---|---|---|
| 2 | `"P2"` | `"Bob"` |
| 3 | `"P3"` | `"Charlie"` |
| 4 | `"P4"` | `"Diana"` |

Répéter le Step 3 pour chacun.

---

### Task 4 : Test multi-buzzers

- [ ] **Step 1 : Connecter 3+ buzzers simultanément**

Démarrer le serveur. Connecter les ESP32 en USB (ou alimentation externe). Tous doivent passer en orange dans les 10 secondes.

- [ ] **Step 2 : Tester les appuis simultanés**

Armer depuis l'affichage. Faire appuyer deux joueurs en même temps. Vérifier qu'**un seul** gagnant est désigné (celui dont le signal arrive en premier au serveur).

- [ ] **Step 3 : Tester la reconnexion**

Couper et rallumer le Wi-Fi d'un ESP32 (retirer/rebrancher l'USB ou éteindre le hotspot 5 s). Vérifier que l'ESP32 se reconnecte automatiquement dans les 10 secondes.

- [ ] **Step 4 : Mesurer la latence**

Depuis l'affichage iPad, vérifier que la latence affichée après un buzz est inférieure à 15 ms en réseau local.
