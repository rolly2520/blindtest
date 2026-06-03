# Cahier des charges — Blind Test DIY avec buzzers physiques + mobiles

> Version 1.0 — Projet personnel / associatif  
> Stack : Raspberry Pi 3B+ · ESP32-C3 Mini · Node.js · WebSocket · PWA

---

## 1. Vision du projet

Système de blind test musical autonome utilisable en soirée, réunion ou association. Chaque joueur dispose d'un **buzzer physique** (bouton + LED) connecté en Wi-Fi via un ESP32, ou d'un **smartphone** (PWA) comme buzzer de secours. Un **iPad** branché en HDMI sur une TV affiche les scores et le gagnant de chaque manche en temps réel.

---

## 2. Architecture système

```
┌─────────────────────────────────────────────────────────┐
│                  Réseau Wi-Fi local (hotspot RPi)        │
│                                                          │
│  [ESP32 Buzzer 1] ──┐                                    │
│  [ESP32 Buzzer 2] ──┤                                    │
│  [ESP32 Buzzer 3] ──┼──── WebSocket ──▶ [RPi Serveur]   │
│  [ESP32 Buzzer N] ──┤       (2-10ms)     Node.js         │
│  [iPhone/Android] ──┤                   Port 3000        │
│                     │                       │            │
│  [iPad Affichage] ◀─┴────── WebSocket ──────┘            │
└─────────────────────────────────────────────────────────┘
```

### Rôles des composants

| Composant | Rôle |
|---|---|
| Raspberry Pi 3B+ | Serveur WebSocket + hotspot Wi-Fi + fichiers statiques PWA |
| ESP32-C3 Mini | Buzzer physique : bouton + LED RVB + buzzer piezo |
| iPad (Safari) | Affichage maître : scores, gagnant, timer, contrôles animateur |
| Smartphone (Safari/Chrome) | Buzzer de secours via PWA |

---

## 3. Fonctionnement détaillé — séquence d'une manche

```
1. L'animateur appuie sur "Nouvelle manche" (iPad)
   → Tous les buzzers sont ACTIVÉS (LED verte pulsée)
   → Smartphones PWA : grand bouton vert actif

2. La musique joue (externe, géré par l'animateur)

3. Un joueur appuie sur son buzzer
   → ESP32 envoie {type:"buzz", playerId:"P1", ts: 1718000000123}
   → Serveur enregistre le timestamp, ignore les suivants
   → Serveur diffuse à tous : {winner:"P1", latency: 7}

4. Sur chaque ESP32 :
   - Gagnant  → LED bleue fixe + son victoire (3 bips montants)
   - Perdants → LED rouge fixe + son échec (1 bip grave)
   - Tous buzzers DÉSACTIVÉS (anti-triche)

5. Sur iPad :
   - Animation "flash" nom du gagnant
   - Score mis à jour
   - Bouton "Bonne réponse / Mauvaise réponse" pour l'animateur

6. L'animateur valide ou invalide
   → Bonne réponse : +1 point, son fanfare
   → Mauvaise réponse : buzz remis en jeu (autres joueurs)

7. L'animateur passe à la manche suivante → retour étape 1
```

---

## 4. Spécifications serveur (Node.js / RPi)

### 4.1 Stack technique

- **Runtime** : Node.js 20 LTS
- **WebSocket** : `ws` (npm) — léger, pas de dépendance lourde
- **Fichiers statiques** : `serve-static` ou `express` pour servir la PWA
- **Hotspot** : `hostapd` + `dnsmasq` configurés au niveau OS

### 4.2 Structure du projet

```
blindtest-server/
├── server.js              # Serveur principal WebSocket + HTTP
├── public/
│   ├── index.html         # PWA buzzer (smartphones)
│   ├── display.html       # Affichage iPad animateur
│   ├── manifest.json      # PWA manifest
│   ├── sw.js              # Service Worker (offline)
│   └── assets/
│       ├── sounds/        # Sons mp3/ogg (buzz, victoire, échec)
│       └── style.css
├── package.json
└── config.json            # Paramètres : nb joueurs, points par manche, etc.
```

### 4.3 Protocole WebSocket (messages JSON)

#### Client → Serveur

```json
{ "type": "register",  "playerId": "P1", "name": "Alice", "device": "esp32" }
{ "type": "buzz",      "playerId": "P1", "ts": 1718000000123 }
{ "type": "ping" }
```

#### Serveur → Clients

```json
{ "type": "game_state",  "state": "waiting|armed|buzzed|scoring" }
{ "type": "arm",         "round": 3 }
{ "type": "buzz_result", "winner": "P1", "name": "Alice", "latency": 7, "scores": {...} }
{ "type": "score_update","scores": { "P1": 4, "P2": 2, "P3": 3 } }
{ "type": "rebuzz" }
{ "type": "new_game" }
{ "type": "pong" }
```

### 4.4 Logique anti-triche

- État machine : `waiting` → `armed` → `buzzed` → `scoring` → `armed`
- Seul l'état `armed` accepte les messages `buzz`
- Timestamp serveur utilisé pour départager (pas le timestamp client)
- Timeout configurable : si personne ne buze en X secondes → `waiting`

### 4.5 Persistance

- Scores en mémoire (session) + export JSON en fin de partie
- Pas de base de données requise

---

## 5. Spécifications ESP32 (firmware Arduino/C++)

### 5.1 Matériel par buzzer

| Composant | Quantité | Broche ESP32-C3 |
|---|---|---|
| Bouton arcade 60mm | 1 | GPIO4 (INPUT_PULLUP) |
| LED RVB commune cathode | 1 | GPIO5 (R), GPIO6 (G), GPIO7 (B) |
| Buzzer piezo passif | 1 | GPIO8 (PWM) |
| Résistances 220Ω | 3 | (pour LED) |

### 5.2 Comportement LED par état

| État | Couleur | Effet |
|---|---|---|
| Démarrage / connexion | Blanc | Clignotant rapide |
| Connecté, en attente | Orange | Respiration lente |
| Armé (prêt à buzzer) | Vert | Pulsation lente |
| Buzz envoyé | Bleu | Fixe |
| Gagnant | Bleu | Flash rapide x3 puis fixe |
| Perdant / désactivé | Rouge | Fixe 2s puis éteint |

### 5.3 Comportement sonore

| Événement | Son |
|---|---|
| Connexion OK | 2 bips courts aigus |
| Armé | 1 bip très court |
| Buzz envoyé | 1 bip court |
| Gagnant | Mélodie 3 notes montantes |
| Perdant | 1 bip grave long |

### 5.4 Firmware (structure)

```cpp
// Librairies requises
#include <WiFi.h>
#include <WebSocketsClient.h>  // arduinoWebSockets
#include <ArduinoJson.h>
#include <Ticker.h>

// États
enum State { CONNECTING, IDLE, ARMED, BUZZED, WINNER, LOSER };

// Loop principal
void loop() {
  webSocket.loop();
  handleButton();    // Debounce + envoi buzz
  updateLED();       // Machine à états LED
  updateBuzzer();    // Sons non-bloquants
}
```

### 5.5 Configuration Wi-Fi (config.h)

```cpp
#define WIFI_SSID     "BlindTest"
#define WIFI_PASSWORD "blindtest2024"
#define WS_HOST       "192.168.4.1"   // IP fixe du RPi hotspot
#define WS_PORT       3000
#define PLAYER_ID     "P1"            // Unique par buzzer
#define PLAYER_NAME   "Alice"
```

> À flasher individuellement sur chaque ESP32 avec le bon `PLAYER_ID`.

---

## 6. Spécifications PWA Buzzer (smartphones)

### 6.1 Fonctionnalités

- Grand bouton central (toute la hauteur d'écran) — couleur = état
- Vibration haptic à l'appui (`navigator.vibrate`)
- Son de buzz via Web Audio API (pas de fichier = fonctionne offline)
- Reconnexion automatique WebSocket si coupure
- Fonctionne en mode plein écran (PWA installable)
- Saisie du nom du joueur à la première connexion

### 6.2 États visuels (mêmes que ESP32)

| État | Fond | Action |
|---|---|---|
| En attente | Gris | Bouton désactivé |
| Armé | Vert | Bouton actif (tap) |
| Buzzé (gagnant) | Bleu | Animation confetti |
| Buzzé (perdant) | Rouge | Message "trop lent !" |

---

## 7. Spécifications affichage iPad

### 7.1 Vue principale (display.html)

- Liste des joueurs avec score en gros (Bootstrap ou Tailwind CDN)
- Animation centrale au buzz : nom du gagnant en très grand
- Timer de manche (optionnel, configurable)
- Indicateur de latence (ms) affiché en petit pour l'anecdote

### 7.2 Contrôles animateur (même page, bas d'écran)

- Bouton "Armer" (nouvelle manche)
- Bouton "Bonne réponse" → +1 point gagnant
- Bouton "Mauvaise réponse" → rebuzz ou passer
- Bouton "Remettre à zéro" (fin de partie)
- Bouton "Pause" (désarme sans passer à une nouvelle manche)

### 7.3 Design

- Mode sombre recommandé (TV en soirée)
- Police grande et lisible (min 48px pour les noms)
- Animations CSS (pas de librairie lourde)

---

## 8. Configuration Raspberry Pi

### 8.1 OS

- Raspberry Pi OS Lite (64-bit, Bookworm)
- Node.js 20 via `nvm` ou repo NodeSource

### 8.2 Hotspot Wi-Fi

```bash
# SSID   : BlindTest
# Pass   : blindtest2024
# IP RPi : 192.168.4.1
# DHCP   : 192.168.4.10 → 192.168.4.50
```

- Configurer avec `nmcli` (NetworkManager) ou `hostapd` + `dnsmasq`
- Le RPi distribue les IPs ET sert le WebSocket ET sert les fichiers PWA

### 8.3 Démarrage automatique

```bash
# systemd service
[Unit]
Description=BlindTest Server
After=network.target

[Service]
WorkingDirectory=/home/pi/blindtest-server
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

### 8.4 Accès

- Serveur WebSocket : `ws://192.168.4.1:3000`
- PWA buzzer : `http://192.168.4.1:3000` (smartphones)
- Affichage iPad : `http://192.168.4.1:3000/display`

---

## 9. Liste du matériel

### 9.1 Électronique (par buzzer, multiplier par nb de joueurs)

| Référence | Qté | Prix unit. est. | Notes |
|---|---|---|---|
| ESP32-C3 Super Mini | 1 | ~3 € | AliExpress, compact |
| Bouton arcade 60mm (coloré) | 1 | ~1,50 € | À customiser |
| LED RVB 5mm cathode commune | 1 | ~0,20 € | Ou module WS2812B |
| Buzzer piezo passif 5V | 1 | ~0,30 € | Passif = tonalités variables |
| Résistances 220Ω (pack) | 3 | ~0,05 € | |
| Câble micro-USB ou USB-C | 1 | ~1 € | Alimentation ESP32 |
| Boîte imprimée 3D ou boitier arcade | 1 | ~2–5 € | DIY / impression |

**Coût par buzzer : ~8–12 €**

### 9.2 Infrastructure

| Référence | Qté | Prix est. | Notes |
|---|---|---|---|
| Raspberry Pi 3B+ | 1 | 40–55 € | Neuf ou d'occasion |
| Carte microSD 16Go+ Classe 10 | 1 | ~8 € | Samsung Endurance recommandé |
| Alimentation RPi 5V 3A | 1 | ~8 € | Officielle ou equiv. |
| Câble HDMI (iPad → TV) | 1 | ~10 € | + adaptateur Lightning/USB-C |
| Powerbank 10000mAh (optionnel) | 1 | ~15 € | Pour RPi sans prise secteur |

### 9.3 Outillage DIY

| Outil | Notes |
|---|---|
| Fer à souder + soudure | Liaisons ESP32 → LED/bouton/buzzer |
| Tournevis, perceuse | Perçage boitier buzzer |
| Imprimante 3D (optionnel) | Boitier custom, sinon boitier arcade acheté |
| Multimètre | Débogage câblage |
| Câbles dupont M-F | Prototypage avant soudure |

---

## 10. Étapes de réalisation

### Phase 1 — Infrastructure RPi (2–3h)
1. Flasher Raspberry Pi OS Lite sur la carte SD
2. Activer SSH + configurer le Wi-Fi domestique
3. Installer Node.js 20 + npm
4. Configurer le hotspot Wi-Fi (SSID BlindTest)
5. Tester la connectivité depuis un smartphone

### Phase 2 — Serveur Node.js (3–4h)
6. Initialiser le projet Node.js + installer `ws`, `express`
7. Coder le serveur WebSocket avec la machine à états
8. Coder `display.html` (affichage iPad)
9. Coder `index.html` (PWA smartphone)
10. Tester le protocole depuis le navigateur (onglet réseau)

### Phase 3 — Firmware ESP32 (3–4h)
11. Installer Arduino IDE + board ESP32-C3
12. Installer les librairies : `arduinoWebSockets`, `ArduinoJson`
13. Coder et flasher le firmware sur 1 ESP32 de test
14. Tester la connexion WebSocket + LED + buzzer piezo
15. Flasher les N autres ESP32 avec leurs `PLAYER_ID` respectifs

### Phase 4 — Hardware DIY (2–4h selon nb buzzers)
16. Câbler sur breadboard : ESP32 + LED + bouton + buzzer (test)
17. Percer le boitier buzzer arcade pour le bouton et la LED
18. Souder les composants sur le boitier définitif
19. Vérifier l'étanchéité des soudures + test fonctionnel

### Phase 5 — Intégration & tests (1–2h)
20. Test complet avec tous les buzzers connectés
21. Mesurer les latences (affichées sur iPad)
22. Tester les cas limites : appuis simultanés, coupure Wi-Fi, reboot
23. Ajuster les sons et effets LED
24. Test de soirée avec 4–6 joueurs réels

### Phase 6 — Finitions (optionnel)
25. Customiser les boitiers (peinture, stickers, noms des joueurs)
26. Créer un script de démarrage rapide (1 commande)
27. Documenter les SSID/mot de passe sur une étiquette sous le RPi
28. Ajouter un bouton physique "reset" sur le RPi (GPIO)

---

## 11. Paramètres configurables (config.json)

```json
{
  "maxPlayers": 8,
  "roundTimeout": 30,
  "pointsPerRound": 1,
  "allowRebuzz": true,
  "soundEnabled": true,
  "hotspotSSID": "BlindTest",
  "hotspotPassword": "blindtest2024",
  "serverPort": 3000
}
```

---

## 12. Contraintes et points d'attention

| Sujet | Recommandation |
|---|---|
| Latence Wi-Fi | 2–10ms en réseau local — imperceptible humainement |
| Appuis simultanés | Timestamp serveur fait foi (pas le client) |
| Déconnexion ESP32 | Reconnexion automatique toutes les 5s |
| Batterie ESP32 | Prévoir USB chargeur ou powerbank par buzzer |
| iOS PWA | Fonctionne en plein écran, son nécessite un tap préalable |
| HDMI iPad | Adaptateur Lightning→HDMI ou USB-C→HDMI selon modèle |

---

## 13. Extensions futures possibles

- Écran OLED sur chaque buzzer (affiche le nom du joueur)
- Mode "équipes" (2 équipes, couleurs différentes)
- Intégration Spotify pour lancer les extraits musicaux depuis l'iPad
- Historique des parties (export CSV)
- QR code affiché sur TV pour rejoindre sans saisir l'IP
- Son spatialisé (Bluetooth speaker relié au RPi)

---

*Document généré pour Claude Code — projet BlindTest DIY v1.0*
