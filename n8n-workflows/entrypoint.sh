#!/usr/bin/env bash
set -euo pipefail

VPN_SERVER="${VPN_SERVER:?Debes definir VPN_SERVER}"
VPN_USER="${VPN_USER:-}"
VPN_PASSWORD="${VPN_PASSWORD:-}"
VPN_GROUP="${VPN_GROUP:-MOP-VPN-ACCESS}"
# Huella de la llave publica del certificado de conecta.mop.gob.cl (*.mop.gob.cl,
# GlobalSign, vence 2027-04-26). El servidor no envia el certificado intermedio,
# asi que openconnect no puede validar la cadena y sin esto pregunta "yes/no".
# Con la huella fija acepta solo ese certificado y rechaza cualquier otro.
# Al renovarlo el MOP, la VPN falla con "failed verification": calcular la nueva
# (ver README) y ponerla en VPN_SERVERCERT del .env o aqui.
VPN_SERVERCERT="${VPN_SERVERCERT:-pin-sha256:tomleVMY4GpDpa4DWJVKrO2xMZE7ngEKOIwDT9JIYdQ=}"
VPN_AUTO_CONNECT="${VPN_AUTO_CONNECT:-true}"
CHECK_INTERVAL="${CHECK_INTERVAL:-15}"
CONNECT_TIMEOUT="${CONNECT_TIMEOUT:-90}"
VNC_PASSWORD="${VNC_PASSWORD:-}"
VPN_KEEPALIVE_MIN="${VPN_KEEPALIVE_MIN:-5}"
VPN_KEEPALIVE_MAX="${VPN_KEEPALIVE_MAX:-0}"
VPN_KEEPALIVE_URL="${VPN_KEEPALIVE_URL:-https://personal.mop.gob.cl/}"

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
        --servercert="${VPN_SERVERCERT}" \
        --script=/usr/local/bin/vpnc-mop.sh \
        "${VPN_SERVER}" 2>&1 | tee -a /tmp/openconnect.log &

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
# Limpiar locks de una sesion anterior: con `restart: unless-stopped` Docker
# reinicia el MISMO contenedor (mismo filesystem) tras un crash o reboot del
# host, y un lock viejo de Xvfb deja el display :99 sin poder levantar,
# rompiendo noVNC en silencio hasta que alguien recree el contenedor a mano.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99

# Resolucion y color reducidos para bajar el volumen de datos por frame de
# VNC: ayuda con la latencia al verlo a traves del Tunnel de Cloudflare.
Xvfb :99 -screen 0 1024x768x16 >/tmp/xvfb.log 2>&1 &
export DISPLAY=:99

waited=0
while [ ! -e /tmp/.X11-unix/X99 ] && [ "$waited" -lt 15 ]; do
    sleep 1
    waited=$((waited + 1))
done
if [ ! -e /tmp/.X11-unix/X99 ]; then
    log "ERROR: Xvfb no levantó el display :99 tras ${waited}s. Ver /tmp/xvfb.log"
fi
# Clave del monitor: nunca en los logs (docker logs) ni en la linea de comandos
# (visible en ps). Si falta en el .env se genera una y queda solo en un archivo
# de root. x11vnc lee el archivo y lo borra (prefijo rm:). VNC usa solo los
# primeros 8 caracteres de la clave.
mkdir -p /root/.vnc && chmod 700 /root/.vnc
if [ -z "$VNC_PASSWORD" ]; then
    VNC_PASSWORD=$(head -c 16 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)
    (umask 077; printf '%s\n' "$VNC_PASSWORD" > /root/.vnc/clave-generada)
    log "VNC_PASSWORD no seteado en .env: se genero una para esta sesion. Verla con: docker exec vpn-connector cat /root/.vnc/clave-generada"
fi
(umask 077; printf '%s\n' "$VNC_PASSWORD" > /root/.vnc/clave)
unset VNC_PASSWORD
# x11vnc solo en 127.0.0.1 (-localhost): antes escuchaba en 0.0.0.0 y cualquier
# contenedor de la red Docker podia ver y controlar el escritorio.
x11vnc -display :99 -passwdfile rm:/root/.vnc/clave -localhost -forever -shared >/tmp/x11vnc.log 2>&1 &
# websockify solo como puente WebSocket->VNC en 127.0.0.1:6081; nginx (6080)
# es el unico que atiende hacia afuera y redirige todo a /vnc_lite.html.
websockify 127.0.0.1:6081 127.0.0.1:5900 >/tmp/novnc.log 2>&1 &
nginx -c /etc/nginx/novnc.conf >/tmp/nginx.log 2>&1 &

# Escritorio Openbox
mkdir -p /root/Desktop

cat > /root/Desktop/chromium.desktop << 'EOF'
[Desktop Entry]
Name=Chromium
Exec=chromium --no-sandbox --disable-dev-shm-usage --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1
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

# DNS dividido. El vpnc-script de Debian reemplaza /etc/resolv.conf por los DNS
# del MOP, y con eso se pierde el DNS interno de Docker (127.0.0.11): n8n deja
# de resolver backend y postgres (visto 2026-11-07). dnsmasq
# atiende en 127.0.0.1 y manda todo a Docker; al conectar, vpnc-mop.sh le
# agrega en /run/dnsmasq-vpn.conf los dominios del MOP hacia los DNS que
# entrega la VPN, y los quita al desconectar. n8n comparte este resolv.conf.
: > /run/dnsmasq-vpn.conf
if dnsmasq --listen-address=127.0.0.1 --bind-interfaces --no-resolv --no-hosts \
        --server=127.0.0.11 --servers-file=/run/dnsmasq-vpn.conf \
        --pid-file=/run/dnsmasq.pid; then
    printf 'nameserver 127.0.0.1\noptions edns0 trust-ad ndots:0\n' > /etc/resolv.conf
else
    # Tras un reinicio resolv.conf puede seguir apuntando a 127.0.0.1: volver al de Docker.
    printf 'nameserver 127.0.0.11\noptions edns0 trust-ad ndots:0\n' > /etc/resolv.conf
    log "ADVERTENCIA: dnsmasq no arranco. Con la VPN arriba no se resolveran los dominios del MOP."
fi

# Envoltorio del vpnc-script de Debian, usado por las dos formas de conectar:
# - Aplica rutas e IP como siempre, pero sin tocar resolv.conf (DNS dividido, arriba).
# - Anota en /tmp/vpn-diagnostico.log lo que entrega el MOP (redes, DNS,
#   timeout de inactividad) y como quedan las rutas. Solo variables de red:
#   openconnect no pasa la clave ni la cookie de sesion al script.
cat > /usr/local/bin/vpnc-mop.sh << 'VPNCEOF'
#!/usr/bin/env bash
LOG=/tmp/vpn-diagnostico.log
SERVERS=/run/dnsmasq-vpn.conf
# Dominios de RRHH (personal.mop.gob.cl), Firmador y SSD (ssdsec.mop.gov.cl).
DOMINIOS_MOP="mop.gob.cl mop.gov.cl"

{
    echo "=== $(date -u '+%Y-%m-%d %H:%M:%S') UTC reason=${reason:-?} ==="
    if [ "${reason:-}" = "connect" ]; then
        env | grep -E '^(CISCO_|INTERNAL_IP4_|TUNDEV=|VPNGATEWAY=|IDLE_TIMEOUT=)' | sort
    fi
} >> "$LOG"

env -u INTERNAL_IP4_DNS -u INTERNAL_IP6_DNS -u CISCO_DEF_DOMAIN -u CISCO_SPLIT_DNS \
    /usr/share/vpnc-scripts/vpnc-script
rc=$?

case "${reason:-}" in
    connect)
        for dominio in $DOMINIOS_MOP; do
            for ns in ${INTERNAL_IP4_DNS:-}; do
                echo "server=/$dominio/$ns"
            done
        done > "$SERVERS"
        ;;
    disconnect)
        : > "$SERVERS"
        ;;
esac
# dnsmasq relee --servers-file con SIGHUP.
[ -s /run/dnsmasq.pid ] && kill -HUP "$(cat /run/dnsmasq.pid)" 2>/dev/null

if [ "${reason:-}" = "connect" ]; then
    {
        echo "--- ip route (despues del vpnc-script, rc=$rc)"
        ip route
        # Ruta hacia el gateway de la red Docker: si sale por tun0, las
        # respuestas al Tunnel de Cloudflare (y n8n -> backend) se pierden.
        gw=$(cat /tmp/docker-gateway)
        echo "--- ip route get $gw (gateway Docker)"
        ip route get "$gw"
        echo "--- dnsmasq ($SERVERS)"
        cat "$SERVERS"
    } >> "$LOG" 2>&1
fi
exit $rc
VPNCEOF
chmod +x /usr/local/bin/vpnc-mop.sh
# Se toma al arrancar, antes de cualquier VPN que pueda cambiar la ruta por defecto.
ip -4 route show default | awk '{print $3; exit}' > /tmp/docker-gateway

# Script de conexión VPN manual (icono del escritorio o xterm). Sin argumentos
# usa la cuenta del .env; con un usuario (`vpn-connect.sh otro.usuario`) pide
# la clave en pantalla. Usar siempre este script y no openconnect a mano: sin
# --script=vpnc-mop.sh se vuelve a perder el DNS de Docker.
cat > /usr/local/bin/vpn-connect.sh << VPNEOF
#!/usr/bin/env bash
echo "=== Conectando a VPN: ${VPN_SERVER} ==="
if [ -n "\${1:-}" ]; then
    openconnect \
        --user="\$1" \
        --authgroup="${VPN_GROUP}" \
        --no-dtls \
        --servercert="${VPN_SERVERCERT}" \
        --script=/usr/local/bin/vpnc-mop.sh \
        "${VPN_SERVER}" 2>&1 | tee -a /tmp/openconnect.log
else
    printf '%s\n' "${VPN_PASSWORD}" | openconnect \
        --user="${VPN_USER}" \
        --passwd-on-stdin \
        --authgroup="${VPN_GROUP}" \
        --no-dtls \
        --servercert="${VPN_SERVERCERT}" \
        --script=/usr/local/bin/vpnc-mop.sh \
        "${VPN_SERVER}" 2>&1 | tee -a /tmp/openconnect.log
fi
VPNEOF
chmod +x /usr/local/bin/vpn-connect.sh

openbox &
sleep 1
pcmanfm --desktop --profile default &
tint2 >/tmp/tint2.log 2>&1 &

# Chromium con depuración remota activada y visible en el escritorio desde
# el arranque -- así la automatización de n8n (CDP_URL=http://127.0.0.1:9222)
# se conecta a ESTE navegador en vez de abrir uno invisible, y se puede ver
# la automatización moviéndose en vivo a través de noVNC.
# CDP solo en 127.0.0.1: n8n comparte la red de este contenedor
# (network_mode: service:vpn-connector) y llega igual. Con 0.0.0.0 cualquier
# contenedor de la red Docker controlaba el navegador, con la sesion de
# RRHH/SSD/Firmador abierta, sin clave.
chromium --no-sandbox --disable-dev-shm-usage \
    --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 \
    --start-maximized "about:blank" >/tmp/chromium.log 2>&1 &

waited=0
while ! curl -fs http://127.0.0.1:9222/json/version >/dev/null 2>&1 && [ "$waited" -lt 15 ]; do
    sleep 1
    waited=$((waited + 1))
done
if curl -fs http://127.0.0.1:9222/json/version >/dev/null 2>&1; then
    log "Chromium con depuración remota listo en el puerto 9222."
else
    log "ADVERTENCIA: Chromium no respondió en el puerto 9222 tras ${waited}s. Ver /tmp/chromium.log"
fi

log "noVNC disponible en http://localhost:6080/vnc_lite.html"

# Keepalive de la VPN. El MOP corta la sesion tras 30 min sin trafico
# (IDLE_TIMEOUT=1800) y reconectar exige otro push 2FA. Con VPN_KEEPALIVE_MAX
# mayor que 0, mientras tun0 este arriba se consulta VPN_KEEPALIVE_URL con un
# intervalo al azar entre VPN_KEEPALIVE_MIN y VPN_KEEPALIVE_MAX minutos (no
# siempre el mismo numero de minutos). Solucion provisoria del equipo
# (2026-11-07), sin autorizacion de TI del MOP: se apaga con VPN_KEEPALIVE_MAX=0.
# --insecure porque solo busca generar trafico (no envia nada) y los
# servidores del MOP no mandan el certificado intermedio.
if [ "$VPN_KEEPALIVE_MAX" -gt 0 ] 2>/dev/null; then
    case "$VPN_KEEPALIVE_MIN" in
        ''|*[!0-9]*) log "VPN_KEEPALIVE_MIN invalido (${VPN_KEEPALIVE_MIN}); usando 5."; VPN_KEEPALIVE_MIN=5 ;;
    esac
    if [ "$VPN_KEEPALIVE_MIN" -gt "$VPN_KEEPALIVE_MAX" ] 2>/dev/null; then
        log "VPN_KEEPALIVE_MIN (${VPN_KEEPALIVE_MIN}) > VPN_KEEPALIVE_MAX (${VPN_KEEPALIVE_MAX}); usando ${VPN_KEEPALIVE_MAX} fijo."
        VPN_KEEPALIVE_MIN="$VPN_KEEPALIVE_MAX"
    fi
    (
        while true; do
            rango=$((VPN_KEEPALIVE_MAX - VPN_KEEPALIVE_MIN + 1))
            minutos=$((VPN_KEEPALIVE_MIN + RANDOM % rango))
            sleep $((minutos * 60))
            if is_vpn_connected; then
                code=$(curl --insecure -s -o /dev/null -m 15 -w '%{http_code}' "$VPN_KEEPALIVE_URL" || true)
                echo "$(date -u '+%Y-%m-%d %H:%M:%S') UTC ${code} (cada ${minutos} min)" >> /tmp/vpn-keepalive.log
            fi
        done
    ) &
    log "Keepalive de la VPN cada ${VPN_KEEPALIVE_MIN}-${VPN_KEEPALIVE_MAX} min (al azar) hacia ${VPN_KEEPALIVE_URL}."
fi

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
