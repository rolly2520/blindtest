# Hotspot Wi-Fi Autonome — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendre le NUC Intel (Ubuntu) autonome : il crée son propre hotspot Wi-Fi "BlindTest" auquel les ESP32, smartphones et iPad se connectent directement, sans router externe.

**Architecture:** NetworkManager gère le hotspot Wi-Fi (`wlan0`, 192.168.4.1/24, DHCP inclus). Un service systemd démarre le serveur Node.js automatiquement au boot. Le firmware ESP32 est reconfiguré pour pointer sur le nouveau réseau.

**Tech Stack:** Ubuntu/Debian, NetworkManager (nmcli), systemd, Node.js, PlatformIO (ESP32-C3)

---

## Fichiers concernés

| Action | Fichier |
|--------|---------|
| Créer | `setup-hotspot.sh` (racine du repo, à copier sur le NUC) |
| Créer (sur NUC) | `/etc/systemd/system/blindtest.service` |
| Modifier | `C:\Users\sebas\Documents\PlatformIO\Projects\Blindtest\src\config.h` |

---

## Task 1 : Vérifier l'environnement sur le NUC

> Ces commandes sont à exécuter **sur le NUC** (en SSH ou directement).

**Fichiers :** aucun

- [ ] **Step 1 : Identifier l'interface Wi-Fi**

```bash
ip link show
```

Cherche une interface dont le nom commence par `wlan` ou `wlp`. Exemple de sortie :
```
2: wlp2s0: <BROADCAST,MULTICAST,UP,LOWER_UP> ...
```

Note le nom exact : `wlan0`, `wlp2s0`, etc. (utilisé dans toutes les étapes suivantes).

- [ ] **Step 2 : Vérifier que NetworkManager gère l'interface**

```bash
nmcli device status
```

Sortie attendue : l'interface Wi-Fi apparaît avec STATE `disconnected` ou `connected`.

Si STATE = `unmanaged`, exécute :
```bash
sudo nmcli device set wlan0 managed yes
# Remplace wlan0 par le nom réel
```

- [ ] **Step 3 : Trouver le chemin exact de node**

```bash
which node || which nodejs
```

Sortie typique : `/usr/bin/node` ou `/usr/local/bin/node`. Note ce chemin pour la Task 3.

---

## Task 2 : Créer le script de déploiement `setup-hotspot.sh`

> Cette tâche s'exécute **sur ta machine Windows** (dans le repo Claude Blindtest).

**Fichiers :**
- Créer : `setup-hotspot.sh`

- [ ] **Step 1 : Créer le script**

Crée `setup-hotspot.sh` à la racine du repo avec ce contenu exact :

```bash
#!/usr/bin/env bash
# Configure le hotspot Wi-Fi BlindTest sur le NUC Ubuntu.
# Usage : sudo ./setup-hotspot.sh [interface]
# Exemple : sudo ./setup-hotspot.sh wlp2s0

set -e

IFACE="${1:-wlan0}"
SSID="BlindTest"
PSK="boubou"
CON_NAME="blindtest-ap"
IP="192.168.4.1/24"
NODE_BIN="$(which node 2>/dev/null || which nodejs)"
SERVICE_FILE="/etc/systemd/system/blindtest.service"
WORK_DIR="/home/pi/Blindtest/blindtest-server"

echo "=== Configuration hotspot BlindTest ==="
echo "Interface : $IFACE"
echo "SSID      : $SSID"
echo "IP        : $IP"

# ─── 1. Supprimer une ancienne connexion du même nom ───────────────────────
if nmcli con show "$CON_NAME" &>/dev/null; then
  echo "[nmcli] Suppression de l'ancienne connexion..."
  nmcli con delete "$CON_NAME"
fi

# ─── 2. Créer le hotspot ───────────────────────────────────────────────────
echo "[nmcli] Création du hotspot..."
nmcli con add type wifi ifname "$IFACE" con-name "$CON_NAME" autoconnect yes \
  ssid "$SSID" \
  802-11-wireless.mode ap \
  802-11-wireless.band bg \
  802-11-wireless.channel 6 \
  ipv4.method shared \
  ipv4.addresses "$IP" \
  wifi-sec.key-mgmt wpa-psk \
  wifi-sec.psk "$PSK"

echo "[nmcli] Activation du hotspot..."
nmcli con up "$CON_NAME"

echo "[nmcli] OK — hotspot actif sur $IFACE à 192.168.4.1"

# ─── 3. Créer le service systemd ──────────────────────────────────────────
echo "[systemd] Création du service blindtest..."
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=BlindTest Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=pi
WorkingDirectory=$WORK_DIR
ExecStart=$NODE_BIN server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

echo "[systemd] Rechargement et activation..."
systemctl daemon-reload
systemctl enable blindtest
systemctl restart blindtest

echo ""
echo "=== Installation terminée ==="
echo "Hotspot   : SSID=$SSID / mdp=$PSK"
echo "Serveur   : http://192.168.4.1:3000"
echo "Statut    : $(systemctl is-active blindtest)"
```

- [ ] **Step 2 : Vérifier la syntaxe du script (sur Windows, optionnel)**

```powershell
# Vérification basique : fichier non vide, pas de CRLF problématiques
(Get-Content setup-hotspot.sh).Count
```

Sortie attendue : un nombre > 50.

- [ ] **Step 3 : Commiter**

```bash
git add setup-hotspot.sh
git commit -m "feat: script setup-hotspot.sh pour NUC Ubuntu autonome"
```

---

## Task 3 : Déployer le script sur le NUC et l'exécuter

> Ces commandes s'exécutent **sur ta machine Windows** puis **sur le NUC**.

**Fichiers :** aucun (le script créé en Task 2 est copié sur le NUC)

- [ ] **Step 1 : Copier le script sur le NUC via SCP**

```powershell
scp setup-hotspot.sh pi@192.168.1.71:/home/pi/
```

Sortie attendue : transfert sans erreur.

> Si le NUC est sur un autre réseau ou accessible autrement, adapte l'IP.

- [ ] **Step 2 : Se connecter en SSH au NUC**

```powershell
ssh pi@192.168.1.71
```

- [ ] **Step 3 : Rendre le script exécutable**

```bash
chmod +x /home/pi/setup-hotspot.sh
```

- [ ] **Step 4 : Exécuter le script** (remplace `wlan0` par le nom réel trouvé en Task 1)

```bash
sudo /home/pi/setup-hotspot.sh wlan0
```

Sortie attendue (dernières lignes) :
```
=== Installation terminée ===
Hotspot   : SSID=BlindTest / mdp=boubou
Serveur   : http://192.168.4.1:3000
Statut    : active
```

- [ ] **Step 5 : Vérifier le hotspot actif**

```bash
nmcli con show blindtest-ap | grep -E "GENERAL.STATE|IP4.ADDRESS"
```

Sortie attendue :
```
GENERAL.STATE:  activated
IP4.ADDRESS[1]: 192.168.4.1/24
```

- [ ] **Step 6 : Vérifier le service Node.js**

```bash
systemctl status blindtest --no-pager
```

Sortie attendue : `Active: active (running)` avec les logs du serveur.

---

## Task 4 : Mettre à jour le firmware ESP32

> Cette tâche s'exécute **sur ta machine Windows** dans PlatformIO.

**Fichiers :**
- Modifier : `C:\Users\sebas\Documents\PlatformIO\Projects\Blindtest\src\config.h`

- [ ] **Step 1 : Modifier config.h**

Remplace les trois lignes concernées dans `config.h` :

```c
// === Wi-Fi ===
#define WIFI_SSID     "BlindTest"
#define WIFI_PASSWORD "boubou"

// === Serveur WebSocket ===
#define WS_HOST       "192.168.4.1"
#define WS_PORT       3000
#define WS_PATH       "/"
```

> `PLAYER_ID`, `PLAYER_NAME`, les pins et les couleurs restent inchangés.

- [ ] **Step 2 : Compiler et flasher via PlatformIO**

Dans VS Code avec l'extension PlatformIO, clique sur **Upload** (flèche → en bas de la barre), ou en terminal :

```bash
cd "C:\Users\sebas\Documents\PlatformIO\Projects\Blindtest"
pio run --target upload
```

Sortie attendue (fin) :
```
Writing at 0x... (100 %)
Leaving...
Hard resetting via RTS pin...
```

- [ ] **Step 3 : Ouvrir le moniteur série et vérifier la connexion**

```bash
pio device monitor --baud 115200
```

Sortie attendue dans les 10 secondes après le boot :
```
[WiFi] Connexion à BlindTest...
[WiFi] Connecté ! IP : 192.168.4.x
[WS] Connecté !
```

Si `[WiFi] Échec connexion !` apparaît : vérifie que le hotspot est actif sur le NUC (`nmcli con show blindtest-ap`).

---

## Task 5 : Test end-to-end et vérification au reboot

> Mix de commandes NUC et test physique.

- [ ] **Step 1 : Connecter un smartphone au réseau "BlindTest" (mdp : boubou)**

Ouvre `http://192.168.4.1:3000` dans le navigateur du smartphone.  
Attendu : page PWA du buzzer s'affiche.

- [ ] **Step 2 : Vérifier que l'ESP32 apparaît dans les logs serveur**

Sur le NUC :
```bash
journalctl -u blindtest -f
```

Attendu dans les logs :
```
[WS] Joueur connecté : P1 (Joueur Jaune)
```

- [ ] **Step 3 : Redémarrer le NUC et vérifier l'autonomie**

```bash
sudo reboot
```

Après reboot, attendre ~30 secondes puis depuis un autre appareil :
```bash
# Ou simplement vérifier que le réseau "BlindTest" apparaît dans les Wi-Fi disponibles
nmcli dev wifi list
```

Attendu : SSID `BlindTest` visible.

- [ ] **Step 4 : Vérifier le statut des services après reboot** (SSH depuis Windows)

```powershell
ssh pi@192.168.4.1 "systemctl is-active blindtest && nmcli con show blindtest-ap | grep GENERAL.STATE"
```

> Note : après reboot le NUC sera à `192.168.4.1` (plus `192.168.1.71`). Connecte d'abord ton PC au réseau "BlindTest" pour pouvoir SSH.

Attendu :
```
active
GENERAL.STATE:  activated
```

- [ ] **Step 5 : Commiter la mise à jour du firmware**

```bash
cd "C:\Users\sebas\Documents\PlatformIO\Projects\Blindtest"
git add src/config.h
git commit -m "feat: firmware ESP32 pointe sur hotspot BlindTest (192.168.4.1)"
```

---

## Checklist finale

| Critère | Commande de vérification | Attendu |
|---------|--------------------------|---------|
| Hotspot actif | `nmcli con show blindtest-ap \| grep GENERAL.STATE` | `activated` |
| IP correcte | `nmcli con show blindtest-ap \| grep IP4.ADDRESS` | `192.168.4.1/24` |
| Serveur Node.js | `systemctl is-active blindtest` | `active` |
| ESP32 connecté | `journalctl -u blindtest \| grep "Joueur connecté"` | log présent |
| PWA accessible | `curl http://192.168.4.1:3000` | HTML retourné |
