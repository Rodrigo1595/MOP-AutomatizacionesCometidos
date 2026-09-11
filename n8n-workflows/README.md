# Contenedor VPN Cisco (SAML/2FA) para automatización con n8n

## Build y ejecución manual

```bash
docker build -t vpn-connector .

docker run -d \
  --name vpn-connector \
  --cap-add=NET_ADMIN \
  --device=/dev/net/tun \
  -e VPN_SERVER="vpn.tuempresa.com" \
  -e VPN_USER="tu_usuario" \
  vpn-connector
```

O con docker-compose:

```bash
docker compose up -d --build
```

## Cómo usar la VPN desde n8n

Si n8n corre en otro contenedor y necesita salir a través de este túnel,
compártele la pila de red así (en el servicio de n8n en tu compose):

```yaml
  n8n:
    network_mode: "service:vpn-connector"
```

Esto hace que n8n use la interfaz de red del contenedor vpn-connector,
incluida la ruta que crea openconnect.

## Limitaciones importantes (léelas antes de automatizar)

1. **El push de 2FA a tu celular NO se puede automatizar.** Es el punto
   central de un segundo factor: alguien tiene que aprobar la conexión
   manualmente cada vez que se inicia sesión desde cero.
2. **Mitigación posible:** muchos IdP (Duo, Okta, Azure AD) permiten
   marcar "recordar este dispositivo" por N días, lo que evita el push
   en cada reconexión mientras la cookie de sesión SAML siga vigente.
   Pregunta a TI si esa política está habilitada para tu cuenta/servidor.
3. **Permisos del contenedor:** crear una interfaz TUN y rutas requiere
   `--cap-add=NET_ADMIN` y acceso a `/dev/net/tun`. No es posible sin
   estos permisos, ni en modo completamente sin privilegios.
4. **openconnect-sso** guarda credenciales/tokens vía keyring del sistema;
   dentro de un contenedor efímero eso normalmente no persiste entre
   rebuilds — considera un volumen para `~/.local/share/python_keyring`
   o similar si quieres reutilizar sesión entre reinicios del contenedor.




Use uptime kuma.
Create a health check workflow.