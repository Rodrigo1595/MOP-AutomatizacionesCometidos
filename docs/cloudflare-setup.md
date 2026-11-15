# Cloudflare: DNS, proxy, SSL, WAF y Tunnel

Ítem 3 del checklist de infraestructura. Dominio: `simple-cometidos-mop.cl`, ya agregado a la cuenta de Cloudflare.

## Esquema de subdominios

| Subdominio | Contenedor | Expuesto públicamente |
|---|---|---|
| `app.simple-cometidos-mop.cl` | Frontend: login, carga de planillas, dashboard, mantenedor de usuarios y widget del chatbot | Sí |
| `api.simple-cometidos-mop.cl` | Backend REST | Sí (el navegador le pega directo) |
| `n8n.simple-cometidos-mop.cl` | n8n UI | Sí, detrás de Managed Challenge (ver ítem 9) |
| `monitor.simple-cometidos-mop.cl` | noVNC (ver navegador Playwright en vivo) | Sí, detrás de Managed Challenge + password propio de VNC (ver ítem 9) |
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

Muestra una URL. Abrirla en tu navegador local y autorizar el dominio `simple-cometidos-mop.cl`. Deja un certificado en `/root/.cloudflared/cert.pem` (o `~/.cloudflared/` si no corres como root).

## 3. Crear el tunnel

```bash
sudo cloudflared tunnel create mop-cometidos
```

Anota el `TUNNEL_ID` (UUID) que imprime, porque lo necesitas para el `config.yml`. Genera además `/root/.cloudflared/<TUNNEL_ID>.json` (credenciales del tunnel, no compartir ni commitear).

## 4. Configurar el tunnel

Copiar [scripts/cloudflared-config.example.yml](../scripts/cloudflared-config.example.yml) a `/etc/cloudflared/config.yml` en el servidor, reemplazando `<TUNNEL_ID>` y ajustando los puertos para que coincidan con los que exponga `docker-compose.yml` (ítem 4) en `localhost`.

## 5. Crear los registros DNS del tunnel

```bash
sudo cloudflared tunnel route dns mop-cometidos app.simple-cometidos-mop.cl
sudo cloudflared tunnel route dns mop-cometidos api.simple-cometidos-mop.cl
sudo cloudflared tunnel route dns mop-cometidos n8n.simple-cometidos-mop.cl
sudo cloudflared tunnel route dns mop-cometidos monitor.simple-cometidos-mop.cl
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

`Security > Security rules` (Cloudflare renombró "WAF" a esto en el dashboard nuevo):
- **Cloudflare Free Managed Ruleset** (**activo**, verificado el 2026-10-23 en `Security > Settings`). En el plan Free Cloudflare lo despliega por defecto. La pestaña `Managed rules` de `Security rules` puede mostrar "No Managed rules created" igual: ahí solo aparecen los rulesets que se agregan a mano.
- `Rate limiting rules > Create rule`, regla `login-brute-force`:
  - Cuando: URI Path `equals` `/api/login`
  - Rate: el plan Free solo permite período de **10 segundos** (no 1 min/1 hora, eso es Pro+) → usar **5 requests / 10 segundos** (≈30 req/min, equivalente razonable al objetivo original de 20/min)
  - Acción: Block, duración según lo que ofrezca el dropdown (en Free suele quedar fijo en 10 s también, y sigue siendo efectivo porque se vuelve a aplicar en cada ráfaga)
  - Verificado (2026-10-22): bloquea con `error code: 1015` (429) al 6.º intento en 10 s.
- `Custom rules > Create rule`, regla `n8n-webhooks-bloqueados` (**aplicada y verificada** 2026-10-22):
  - Expresión: `(http.host eq "n8n.simple-cometidos-mop.cl" and starts_with(http.request.uri.path, "/webhook"))`
  - Escribirla en el editor de texto (**Edit expression**), no en "Use expression builder": el constructor visual no
    soporta `starts_with()` y ofrece descartar la expresión ("Discard changes" → elegir **Cancel**). Ojo con el `)` final.
  - Acción: **Block**. Execution order: **First** (antes de `n8n-managed-challenge`). Si queda después, nunca se
    evalúa: el challenge responde primero y la regla marca 0 eventos (pasó el 2026-10-22).
  - Por qué: el backend llama a n8n por la red interna (`vpn-connector:5678`), así que nadie de afuera necesita los
    webhooks; sin esta regla, cualquiera que pase el challenge puede lanzar el RPA sin login ni validación.
  - Verificar: `curl -s -X POST https://n8n.simple-cometidos-mop.cl/webhook/subir-cometidos | grep -o "you have been blocked"`.
    Solo mirar el `403` no basta: el challenge también responde 403 (con el header `cf-mitigated: challenge`).

## 9. Protección de n8n y del monitor: Managed Challenge (no Cloudflare Access)

Cloudflare Access (Zero Trust) pide tarjeta de crédito incluso en el tier gratuito de hasta 50 usuarios, así que no se activó por ahora. Alternativa sin costo ni tarjeta, en `Security > Security rules > Custom rules > Create rule`:

- Nombre: `n8n-managed-challenge` (cubre ambos hostnames, el nombre quedó del original)
- Expresión: `Hostname is in {n8n.simple-cometidos-mop.cl, monitor.simple-cometidos-mop.cl}` (operador `Hostname is in`, no `equals`: con `equals` + `and` la regla nunca calza, porque un request no puede tener dos hostnames a la vez; usar `is in` u `or` entre condiciones)
- Acción: **Managed Challenge**
- Status: `Active`

Cualquiera que entre a esos hostnames pasa primero por una verificación tipo captcha invisible de Cloudflare, y recién después llega al login real (n8n) o al password de VNC (monitor), que siguen siendo la barrera real de autenticación.

### Solo desde Chile (`paneles-solo-chile`)

**Aplicada y verificada 2026-11-15** (desde una VPN extranjera de Opera: bloqueada; orden 2 de 3, entre `n8n-webhooks-bloqueados` y `n8n-managed-challenge`).

El monitor tiene que seguir público para el cliente, y la clave VNC es débil por diseño (el protocolo usa solo los primeros 8 caracteres). Para bajar los bots y los intentos de adivinarla, se bloquea todo lo que no venga de Chile. En `Security > Security rules > Custom rules > Create rule`:

- Nombre: `paneles-solo-chile`
- Expresión (con **Edit expression**):
  `(http.host in {"monitor.simple-cometidos-mop.cl" "n8n.simple-cometidos-mop.cl"} and ip.src.country ne "CL")`
- Acción: **Block**
- Orden: después de `n8n-webhooks-bloqueados` y **antes** de `n8n-managed-challenge` (si queda después, el challenge responde primero y esta regla no actúa, igual que pasó con la de webhooks).

Qué no afecta: el deploy (entra por SSH, no por Cloudflare), `app.` y `api.` (no están en la regla), y el backend hacia n8n (red interna de Docker). Sí afecta a quien del equipo o del cliente entre desde el extranjero: para eso, desactivar la regla mientras tanto.

Verificar: desde Chile, `monitor.` sigue pidiendo el challenge y la clave. Desde una VPN de otro país, "Sorry, you have been blocked". En `Security > Events`, filtrar por la regla para ver lo que bloquea.

**Pendiente:** cuando el equipo tenga una IP de salida fija (ej. VPN del MOP con IP estática), reemplazar o complementar esto con una regla de firewall que restrinja estos hostnames a esas IPs, que es más fuerte que un challenge. También se puede reconsiderar activar Cloudflare Access en ese momento.

## Notas

- El archivo de credenciales del tunnel (`/root/.cloudflared/<TUNNEL_ID>.json`) y `cert.pem` viven solo en el servidor: no se commitean ni se copian al repo.
- Si se reinstala el servidor, hay que repetir los pasos 2-6 (el tunnel y sus credenciales son por-servidor).
- **Los puertos de `docker-compose.yml` deben publicarse solo en `127.0.0.1`** (ej. `127.0.0.1:6080:6080`), nunca en `0.0.0.0`. De lo contrario quedan alcanzables directo por IP si el firewall de Oracle llegara a permitirlos, y se saltan el Tunnel por completo.
- El monitor noVNC (`monitor.`) es lento por naturaleza al pasar por el Tunnel (VNC envía muchos paquetes pequeños y hay más saltos de red que en una LAN). Se mitigó bajando la resolución de Xvfb y, sobre todo, subiendo `mem_limit` de `vpn-connector`: con 512m el contenedor llegaba al 83% de memoria con Chromium abierto, y esa presión sumaba lentitud. Verificar con `docker stats <container>` antes de asumir que es solo la red.
