# Cloudflare: DNS, proxy, SSL, WAF y Tunnel

Ítem 3 del checklist de infraestructura. Dominio: `simple-cometidos-mop.cl`, ya agregado a la cuenta de Cloudflare.

## Esquema de subdominios

| Subdominio | Contenedor | Expuesto públicamente |
|---|---|---|
| `app.simple-cometidos-mop.cl` | Frontend (Uploader + monitor noVNC + dashboard + chatbot UI) | Sí |
| `api.simple-cometidos-mop.cl` | Backend REST | Sí (el navegador le pega directo) |
| `n8n.simple-cometidos-mop.cl` | n8n UI | Sí, pero detrás de Cloudflare Access |
| Ollama (chatbot) | — | No. El backend lo consume por red interna de Docker |

La raíz `simple-cometidos-mop.cl` puede quedar sin usar por ahora, o redirigir a `app.` más adelante (Bulk Redirects en el dashboard).

## 1. Instalar cloudflared en el servidor

```bash
ssh ubuntu@<ORACLE_HOST> 'sudo bash -s' < scripts/04-install-cloudflared.sh
```

## 2. Autenticar el tunnel (interactivo, requiere navegador)

Dentro del servidor (SSH):

```bash
cloudflared tunnel login
```

Muestra una URL — abrirla en tu navegador local y autorizar el dominio `simple-cometidos-mop.cl`. Deja un certificado en `/root/.cloudflared/cert.pem` (o `~/.cloudflared/` si no corres como root).

## 3. Crear el tunnel

```bash
sudo cloudflared tunnel create mop-cometidos
```

Anota el `TUNNEL_ID` (UUID) que imprime — lo necesitas para el `config.yml`. Genera además `/root/.cloudflared/<TUNNEL_ID>.json` (credenciales del tunnel, no compartir ni commitear).

## 4. Configurar el tunnel

Copiar [scripts/cloudflared-config.example.yml](../scripts/cloudflared-config.example.yml) a `/etc/cloudflared/config.yml` en el servidor, reemplazando `<TUNNEL_ID>` y ajustando los puertos para que coincidan con los que exponga `docker-compose.yml` (ítem 4) en `localhost`.

## 5. Crear los registros DNS del tunnel

```bash
sudo cloudflared tunnel route dns mop-cometidos app.simple-cometidos-mop.cl
sudo cloudflared tunnel route dns mop-cometidos api.simple-cometidos-mop.cl
sudo cloudflared tunnel route dns mop-cometidos n8n.simple-cometidos-mop.cl
```

Esto crea automáticamente los CNAME proxied (naranja) en Cloudflare apuntando al tunnel. No hace falta tocar la sección DNS del dashboard a mano.

## 6. Instalar cloudflared como servicio systemd

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared
```

Verificar que arranca sin errores y que los hostnames responden (una vez que `docker-compose.yml` esté levantado en el ítem 4).

## 7. SSL/TLS (dashboard de Cloudflare)

`SSL/TLS > Overview` → modo **Full (Strict)**. Como el tráfico entra por el Tunnel (cifrado por diseño, no HTTP plano expuesto), esto es seguro sin certificado propio en el origen.

`SSL/TLS > Edge Certificates` → activar **"Always Use HTTPS"** y **"Automatic HTTPS Rewrites"**.

## 8. WAF (dashboard de Cloudflare, plan Free)

`Security > WAF`:
- Activar el **Cloudflare Free Managed Ruleset**.
- Agregar una regla de **Rate Limiting** básica sobre `api.simple-cometidos-mop.cl/auth/*` (ej: 20 requests/min por IP) para mitigar fuerza bruta sobre el login/JWT.
- Opcional: regla de challenge (Managed Challenge) para países fuera de Chile, si el uso es 100% interno al MOP.

## 9. Cloudflare Access para n8n

`Zero Trust dashboard > Access > Applications > Add an application > Self-hosted`:

1. Domain: `n8n.simple-cometidos-mop.cl`.
2. Policy: `Allow` — Include: **Emails** → agregar los correos autorizados (equipo del proyecto; ampliar si el MOP designa administradores de n8n).
3. Session duration: 24h es razonable para trabajo diario.

Con esto, cualquiera que entre a `n8n.simple-cometidos-mop.cl` primero pasa por el login de Cloudflare Access (email + código OTP) antes de siquiera ver la pantalla de login de n8n — doble capa.

## Notas

- El archivo de credenciales del tunnel (`/root/.cloudflared/<TUNNEL_ID>.json`) y `cert.pem` viven solo en el servidor — no se commitean ni se copian al repo.
- Si se reinstala el servidor, hay que repetir los pasos 2-6 (el tunnel y sus credenciales son por-servidor).
