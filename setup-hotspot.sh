#!/usr/bin/env bash
set -e

# ─────────────────────────────────────────────────────────────────────────────
# setup-hotspot.sh — Configure le NUC Intel (Ubuntu/Debian) en point d'accès
# Wi-Fi autonome pour le système BlindTest.
#
# Usage : sudo ./setup-hotspot.sh [interface]
#   interface  Interface Wi-Fi à utiliser (défaut : wlp2s0)
#
# ⚠  AVERTISSEMENT : Ce script pivote wlp2s0 en mode AP. La connexion SSH
#    cliente (192.168.1.71) sera coupée dès le redémarrage des services.
#    C'est un comportement attendu.
# ─────────────────────────────────────────────────────────────────────────────

# ─── Paramètres ──────────────────────────────────────────────────────────────
IFACE="${1:-wlp2s0}"
SSID="BlindTest"
WPA_PASS="boubou"
AP_IP="192.168.4.1"
AP_CIDR="${AP_IP}/24"
DHCP_START="192.168.4.10"
DHCP_END="192.168.4.50"
CHANNEL=6

# ─── Vérification root ───────────────────────────────────────────────────────
if [ "$EUID" -ne 0 ]; then
  echo "[ERREUR] Ce script doit être exécuté en tant que root (sudo)." >&2
  exit 1
fi

# ─── Vérification de l'interface ─────────────────────────────────────────────
if ! ip link show "${IFACE}" >/dev/null 2>&1; then
  echo "[ERREUR] Interface Wi-Fi '${IFACE}' introuvable." >&2
  echo "  Interfaces disponibles :" >&2
  ip link show | grep -E "^[0-9]+:" | awk '{print "    " $2}' >&2
  exit 1
fi

echo "=== Setup hotspot BlindTest sur ${IFACE} ==="

# ─── Installation des paquets ─────────────────────────────────────────────────
echo "--- Installation de hostapd et dnsmasq..."
apt-get update -qq
apt-get install -y hostapd dnsmasq

# ─── Désactivation de wpa_supplicant (conflit avec hostapd en mode AP) ────────
echo "--- Arrêt et masquage de wpa_supplicant..."
systemctl stop wpa_supplicant 2>/dev/null || true
systemctl disable wpa_supplicant 2>/dev/null || true
systemctl mask wpa_supplicant

# ─── Configuration hostapd ───────────────────────────────────────────────────
echo "--- Écriture de /etc/hostapd/hostapd.conf..."
mkdir -p /etc/hostapd
cat > /etc/hostapd/hostapd.conf <<EOF
interface=${IFACE}
driver=nl80211
ssid=${SSID}
hw_mode=g
channel=${CHANNEL}
ieee80211n=1
wmm_enabled=0
macaddr_acl=0
auth_algs=1
ignore_broadcast_ssid=0
wpa=2
wpa_passphrase=${WPA_PASS}
wpa_key_mgmt=WPA-PSK
wpa_pairwise=TKIP
rsn_pairwise=CCMP
EOF

# Activer le fichier de configuration dans les defaults hostapd
echo "--- Activation de DAEMON_CONF dans /etc/default/hostapd..."
sed -i 's|#DAEMON_CONF=""|DAEMON_CONF="/etc/hostapd/hostapd.conf"|' /etc/default/hostapd
# Cas où la ligne est déjà décommentée mais vide
sed -i 's|^DAEMON_CONF=""$|DAEMON_CONF="/etc/hostapd/hostapd.conf"|' /etc/default/hostapd

# ─── Configuration dnsmasq ───────────────────────────────────────────────────
echo "--- Écriture de /etc/dnsmasq.d/blindtest.conf..."
mkdir -p /etc/dnsmasq.d
cat > /etc/dnsmasq.d/blindtest.conf <<EOF
interface=${IFACE}
dhcp-range=${DHCP_START},${DHCP_END},255.255.255.0,24h
bind-interfaces
EOF

# ─── IP statique via systemd-networkd ────────────────────────────────────────
echo "--- Configuration IP statique (systemd-networkd)..."
mkdir -p /etc/systemd/network
cat > /etc/systemd/network/10-blindtest-ap.network <<EOF
[Match]
Name=${IFACE}

[Network]
Address=${AP_CIDR}
EOF

systemctl enable --now systemd-networkd

# ─── Montée de l'interface et démarrage des services ─────────────────────────
# NOTE : À partir d'ici, la session SSH sur 192.168.1.x sera coupée.
echo "--- Activation de l'interface ${IFACE} en mode AP..."
ip link set "${IFACE}" up
ip addr flush dev "${IFACE}"
ip addr add "${AP_CIDR}" dev "${IFACE}"

echo "--- Démasquage et activation de hostapd + dnsmasq..."
systemctl unmask hostapd
systemctl enable hostapd dnsmasq

echo "--- Redémarrage de dnsmasq..."
systemctl restart dnsmasq

echo "--- Redémarrage de hostapd (SSH sur 192.168.1.x va couper ici)..."
systemctl restart hostapd

# ─── Service systemd BlindTest ───────────────────────────────────────────────
echo "--- Création du service systemd blindtest..."
cat > /etc/systemd/system/blindtest.service <<EOF
[Unit]
Description=BlindTest Server
After=network.target hostapd.service

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/Blindtest/blindtest-server
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

echo "--- Activation et démarrage du service blindtest..."
systemctl daemon-reload
systemctl enable blindtest
systemctl restart blindtest || {
  echo "[AVERTISSEMENT] Service blindtest non démarré. Le hotspot est quand même actif." >&2
  echo "  Vérifier : journalctl -u blindtest" >&2
}

# ─── Résumé final ────────────────────────────────────────────────────────────
echo ""
echo "============================================="
echo "  BlindTest Hotspot — Configuration terminée"
echo "============================================="
echo "  SSID      : ${SSID}"
echo "  Password  : ${WPA_PASS}"
echo "  IP NUC    : ${AP_IP}"
echo "  DHCP      : ${DHCP_START} → ${DHCP_END}"
echo "  Interface : ${IFACE}"
echo "---------------------------------------------"
echo "  Statut service blindtest :"
systemctl is-active blindtest && echo "  → ACTIF" || echo "  → INACTIF (vérifier: journalctl -u blindtest)"
echo "============================================="
