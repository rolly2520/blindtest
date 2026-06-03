# Spec — Hotspot Wi-Fi autonome pour BlindTest

**Date :** 2026-06-03  
**Statut :** Validé

## Contexte

Le système BlindTest doit fonctionner sans router externe. Le NUC Intel sous Ubuntu crée son propre point d'accès Wi-Fi. Les ESP32, smartphones et iPad s'y connectent directement.

## Architecture réseau

```
[ESP32 P1]  ──┐
[ESP32 P2]  ──┤  Wi-Fi "BlindTest"   ┌─── 192.168.4.1 (NUC)
[iPhone]    ──┼──────────────────────▶│    Node.js :3000
[iPad]      ──┘                       └─── DHCP : .4.10 → .4.50
```

- **Machine serveur :** NUC Intel sous Ubuntu/Debian
- **Interface Wi-Fi :** `wlan0` (à adapter si `wlp2s0` ou autre)
- **SSID :** `BlindTest`
- **Password :** `boubou`
- **IP fixe du NUC :** `192.168.4.1/24`
- **DHCP :** géré par NetworkManager (`shared` mode), plage `.4.10` → `.4.50`
- **Bande :** 2.4 GHz, canal 6 (compatibilité ESP32-C3)
- **Mode :** complètement autonome, sans accès internet

## Composants à configurer

### 1. Hotspot Wi-Fi — NetworkManager (nmcli)

Création unique via `nmcli con add`, avec `autoconnect yes` pour persistance au reboot.

```bash
nmcli con add type wifi ifname wlan0 con-name blindtest-ap autoconnect yes \
  ssid "BlindTest" \
  802-11-wireless.mode ap \
  802-11-wireless.band bg \
  802-11-wireless.channel 6 \
  ipv4.method shared \
  ipv4.addresses 192.168.4.1/24 \
  wifi-sec.key-mgmt wpa-psk \
  wifi-sec.psk "boubou"

nmcli con up blindtest-ap
```

### 2. Service systemd — Node.js

Fichier `/etc/systemd/system/blindtest.service` :

```ini
[Unit]
Description=BlindTest Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=YOUR_USER
WorkingDirectory=/chemin/vers/blindtest-server
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Activation :
```bash
sudo systemctl daemon-reload
sudo systemctl enable blindtest
sudo systemctl start blindtest
```

### 3. Firmware ESP32 — config.h

```diff
- #define WIFI_SSID     "Livebox-23C0"
- #define WIFI_PASSWORD "pAa6mwD4sCtoGamE4s"
- #define WS_HOST       "192.168.1.71"
+ #define WIFI_SSID     "BlindTest"
+ #define WIFI_PASSWORD "boubou"
+ #define WS_HOST       "192.168.4.1"
```

`WS_PORT` (3000) et `WS_PATH` (`/`) restent inchangés.

## Script de déploiement

Un script `setup-hotspot.sh` sera créé à la racine du repo. Il automatise les étapes 1 et 2 en une seule exécution sur le NUC.

## Périmètre hors-spec

- Pas de bridging internet (mode isolé)
- Pas de portail captif
- Pas de configuration DNS personnalisé (le DHCP de NetworkManager suffit)

## Critères de succès

1. `nmcli con show blindtest-ap` confirme la connexion active au boot
2. Un ESP32 flashé avec le nouveau `config.h` se connecte au hotspot et apparaît dans les logs WebSocket
3. `systemctl status blindtest` affiche `active (running)` après reboot du NUC
