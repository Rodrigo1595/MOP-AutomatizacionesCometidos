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

exec su-exec node "$@"
