#!/bin/sh
set -e

# /pdfs y /scripts son bind mounts del host (docker-compose.yml). Si el host
# los crea en el primer `docker compose up` (por ejemplo porque Docker
# Desktop los crea antes de que exista la carpeta en el repo), quedan
# dueños de root -- y este contenedor corre n8n como el usuario "node", que
# no puede escribir ahí (visto como EACCES al generar un PDF desde un
# workflow). Se corrige una vez por arranque, antes de bajar privilegios.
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

exec su-exec node "$@"
