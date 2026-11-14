#!/bin/sh
set -e

# /pdfs es un volumen de Docker y /scripts puede ser un bind mount del repo (en
# local): ambos nacen con dueño root, y n8n corre como el usuario "node", que no
# podria escribir ahí (EACCES al guardar un PDF desde un workflow). Se corrige una
# vez por arranque, antes de bajar privilegios.
for dir in /pdfs /scripts; do
  if [ -d "$dir" ]; then
    chmod -R a+rwX "$dir" 2>/dev/null || true
  fi
done

# Workflows versionados en el repo (/workflows, dentro de la imagen): se
# importan y publican en cada arranque, asi el servidor no depende de que
# alguien los arme a mano en la UI. El import usa el mismo id, por lo que
# actualiza el workflow existente en vez de duplicarlo. Un fallo aca NO debe
# impedir que n8n arranque (por eso `|| echo`), pero queda en los logs.
if [ "$1" = "n8n" ] && [ -d /workflows ]; then
  for f in /workflows/*.json; do
    [ -e "$f" ] || continue
    id=$(sed -n 's/^[[:space:]]*"id":[[:space:]]*"\([^"]*\)",[[:space:]]*$/\1/p' "$f" | head -1)
    echo "[entrypoint-n8n] importando $f (id=$id)"
    su-exec node n8n import:workflow --input="$f" || echo "[entrypoint-n8n] ADVERTENCIA: no se pudo importar $f"
    if [ -n "$id" ]; then
      su-exec node n8n publish:workflow --id="$id" || echo "[entrypoint-n8n] ADVERTENCIA: no se pudo publicar $id"
    fi
  done
fi

# n8n comparte la red de vpn-connector. Si este se reinicia, n8n queda en la
# red anterior (solo lo, sin eth0): 502 en n8n.* y EAI_AGAIN. Al detectarlo se
# termina el contenedor y restart: unless-stopped lo engancha a la red nueva.
if [ "$1" = "n8n" ]; then
  (
    while sleep 30; do
      if ! ip link show eth0 >/dev/null 2>&1; then
        echo "[entrypoint-n8n] sin eth0 (vpn-connector se reinicio): reiniciando n8n"
        kill -TERM 1
        exit 0
      fi
    done
  ) &
fi

exec su-exec node "$@"
