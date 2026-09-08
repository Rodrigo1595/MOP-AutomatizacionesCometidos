#!/usr/bin/env bash
set -euo pipefail

VPN_SERVER="${VPN_SERVER:?Debes definir VPN_SERVER}"
VPN_USER="${VPN_USER:-}"
VPN_PASSWORD="${VPN_PASSWORD:-}"
VPN_GROUP="${VPN_GROUP:-MOP-VPN-ACCESS}"
VPN_AUTO_CONNECT="${VPN_AUTO_CONNECT:-true}"
CHECK_INTERVAL="${CHECK_INTERVAL:-15}"
CONNECT_TIMEOUT="${CONNECT_TIMEOUT:-90}"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

is_vpn_connected() {
    ip link show tun0 >/dev/null 2>&1
}

start_vpn() {
    log "Iniciando conexión VPN (usuario/contraseña + push 2FA)..."
    printf '%s\n' "${VPN_PASSWORD}" | openconnect \
        --user="${VPN_USER}" \
        --passwd-on-stdin \
        --authgroup="${VPN_GROUP}" \
        --background \
        --pid-file=/tmp/openconnect.pid \
        --no-dtls \
        "${VPN_SERVER}" 2>&1 | tee /tmp/openconnect.log &

    log "Credenciales enviadas. Aprueba el push 2FA en tu celular (timeout ${CONNECT_TIMEOUT}s)..."
    local waited=0
    while [ "$waited" -lt "$CONNECT_TIMEOUT" ]; do
        if is_vpn_connected; then
            log "VPN conectada correctamente. Interfaz tun0 activa."
            return 0
        fi
        sleep 3
        waited=$((waited + 3))
    done

    log "Timeout esperando confirmacion 2FA. No se logro levantar el tunel."
    return 1
}

log "=== Contenedor iniciado. Servidor VPN: $VPN_SERVER ==="

# Display virtual + noVNC
Xvfb :99 -screen 0 1280x800x24 >/tmp/xvfb.log 2>&1 &
export DISPLAY=:99
sleep 2
x11vnc -display :99 -nopw -listen 0.0.0.0 -forever -shared >/tmp/x11vnc.log 2>&1 &
websockify --web=/usr/share/novnc 6080 localhost:5900 >/tmp/novnc.log 2>&1 &

# Escritorio Openbox
mkdir -p /root/Desktop

cat > /root/Desktop/chromium.desktop << 'EOF'
[Desktop Entry]
Name=Chromium
Exec=chromium --no-sandbox --disable-dev-shm-usage
Icon=chromium
Type=Application
Terminal=false
EOF

cat > /root/Desktop/terminal.desktop << 'EOF'
[Desktop Entry]
Name=Terminal
Exec=xterm -fa Monospace -fs 12 -bg black -fg white
Icon=utilities-terminal
Type=Application
Terminal=false
EOF

cat > /root/Desktop/vpn-connect.desktop << 'EOF'
[Desktop Entry]
Name=Conectar VPN
Exec=xterm -fa Monospace -fs 12 -e bash -c "/usr/local/bin/vpn-connect.sh; read -p 'Presiona Enter para cerrar'"
Icon=network-vpn
Type=Application
Terminal=false
EOF

cat > /root/Desktop/vpn-status.desktop << 'EOF'
[Desktop Entry]
Name=Estado Red
Exec=xterm -fa Monospace -fs 12 -bg black -fg green -e bash -c "watch -n 2 'ip addr; echo; ss -tnp'"
Icon=network-wired
Type=Application
Terminal=false
EOF

chmod +x /root/Desktop/*.desktop

# Script de conexión VPN manual (invocable desde el icono del escritorio)
cat > /usr/local/bin/vpn-connect.sh << VPNEOF
#!/usr/bin/env bash
echo "=== Conectando a VPN: ${VPN_SERVER} ==="
printf '%s\n' "${VPN_PASSWORD}" | openconnect \
    --user="${VPN_USER}" \
    --passwd-on-stdin \
    --authgroup="${VPN_GROUP}" \
    --no-dtls \
    "${VPN_SERVER}" 2>&1 | tee /tmp/openconnect.log
VPNEOF
chmod +x /usr/local/bin/vpn-connect.sh

openbox &
sleep 1
pcmanfm --desktop --profile default &
tint2 >/tmp/tint2.log 2>&1 &

log "noVNC disponible en http://localhost:6080/vnc.html"

# Loop principal
if [ "${VPN_AUTO_CONNECT}" = "true" ]; then
    log "Auto-connect activo."
    while true; do
        if is_vpn_connected; then
            log "VPN OK (tun0 activa)."
        else
            start_vpn || log "Fallo al iniciar VPN. Reintentando en ${CHECK_INTERVAL}s."
        fi
        sleep "$CHECK_INTERVAL"
    done
else
    log "Auto-connect desactivado (VPN_AUTO_CONNECT=false). Usa el icono 'Conectar VPN' en el escritorio."
    # Mantener el contenedor vivo
    tail -f /dev/null
fi
