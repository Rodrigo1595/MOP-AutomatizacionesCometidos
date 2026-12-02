# n8n-workflows: VPN, monitor y automatización

Esta carpeta es el contexto de build de **dos imágenes** que trabajan juntas. El flujo completo está en [docs/e2e.md](../docs/e2e.md).

| Imagen | Dockerfile | Qué contiene |
|---|---|---|
| `vpn-connector` | `Dockerfile` | Cliente VPN (`openconnect`), escritorio virtual con Chromium y noVNC. Es el "monitor" donde se ve trabajar a la automatización. |
| `n8n` | `Dockerfile.n8n` | n8n y Playwright (versiones fijas), más los scripts y workflows del proyecto. Comparte la red de `vpn-connector` (`network_mode`). |

```
n8n-workflows/
├── Dockerfile, entrypoint.sh, novnc-nginx.conf   imagen vpn-connector
├── Dockerfile.n8n, entrypoint-n8n.sh             imagen n8n
├── scripts/                                      script de Playwright (va dentro de la imagen n8n)
├── workflows/                                    workflows de n8n exportados (JSON)
└── .env.example                                  variables de la VPN, del monitor y de la automatización
```

## vpn-connector

`entrypoint.sh` levanta un escritorio virtual (Xvfb, openbox) y deja abierto Chromium con depuración remota en el puerto `9222`. n8n se conecta a **ese** navegador por CDP, y por eso la automatización se ve moverse en vivo desde noVNC (puerto `6080`, protegido con `VNC_PASSWORD`).

La VPN es de usuario y contraseña con un segundo factor por notificación al celular. Con `VPN_AUTO_CONNECT=true`, el contenedor conecta al arrancar con `openconnect`, espera hasta `CONNECT_TIMEOUT` segundos a que apruebes el push y revisa cada `CHECK_INTERVAL` segundos que la interfaz `tun0` siga activa. Con `false` no conecta, y en el escritorio hay un icono "Conectar VPN" para hacerlo a mano.

Variables (`n8n-workflows/.env`, plantilla en `.env.example`):

| Variable | Para qué sirve |
|---|---|
| `VPN_AUTO_CONNECT` | `true` conecta al arrancar; `false` no conecta (se conecta a mano con `vpn-connect.sh` o el icono del escritorio) |
| `VPN_SERVER`, `VPN_USER`, `VPN_PASSWORD` | Datos de la VPN. `VPN_SERVER` es obligatorio: sin valor el contenedor no arranca |
| `VPN_GROUP` | Grupo de autenticación (por defecto `MOP-VPN-ACCESS`) |
| `VPN_SERVERCERT` | Huella del certificado de `conecta.mop.gob.cl`. Por defecto, la del certificado vigente hasta el 2027-04-26 (ver [Certificado del servidor VPN](#certificado-del-servidor-vpn)) |
| `CHECK_INTERVAL`, `CONNECT_TIMEOUT` | Segundos entre revisiones del túnel (15) y espera máxima del push 2FA (90) |
| `VPN_KEEPALIVE_MIN`, `VPN_KEEPALIVE_MAX`, `VPN_KEEPALIVE_URL` | Mientras la VPN está arriba, se consulta esa URL con un intervalo al azar entre `MIN` y `MAX` minutos (no siempre el mismo). `VPN_KEEPALIVE_MAX=0` (por defecto) lo apaga; en el servidor se usa `MIN=5 MAX=25` |
| `VNC_PASSWORD` | Clave del noVNC. Si queda vacía, se genera una nueva al azar en cada arranque y aparece en los logs |

### Limitaciones de la VPN

1. **El push 2FA no se puede automatizar.** Es el sentido de un segundo factor: alguien aprueba la conexión cada vez que se inicia sesión desde cero.
2. **Posible mitigación:** muchos proveedores de identidad (Duo, Okta, Azure AD) permiten "recordar este dispositivo" por varios días, lo que evita el push en cada reconexión. Hay que preguntar a TI si esa política está habilitada para la cuenta.
3. **Permisos:** crear la interfaz TUN exige `cap_add: NET_ADMIN` y el dispositivo `/dev/net/tun`. No funciona sin ellos.
4. **Corte por inactividad:** el servidor del MOP cierra el túnel (`Received server disconnect: b0 'Idle Timeout'`) si pasan 30 minutos sin tráfico (`IDLE_TIMEOUT=1800` en el diagnóstico), y reconectar exige otro push. Durante una carga no pasa, porque el RPA genera tráfico; pasa entre cargas. Solución provisoria: con `VPN_KEEPALIVE_MAX=25` (y `VPN_KEEPALIVE_MIN=5` por defecto), mientras `tun0` está arriba se consulta `VPN_KEEPALIVE_URL` con un intervalo al azar entre 5 y 25 minutos, no siempre el mismo. Cada consulta queda en `/tmp/vpn-keepalive.log` (código HTTP y los minutos de esa vuelta; `000` = sin respuesta). Esto evita la política de inactividad del MOP sin autorización de su TI. Si lo detectan, pueden bloquear la cuenta. Además, el túnel queda abierto todo el día, así que hay que endurecer el monitor antes de usar la VPN real en producción (TODO en `CLAUDE.md`). La sesión dura igual un máximo de ~14 días (`Session authentication will expire at ...`) y después pide un push nuevo.

### Certificado del servidor VPN

`conecta.mop.gob.cl` usa un certificado válido de GlobalSign (`*.mop.gob.cl`), pero el servidor no envía el certificado intermedio. Por eso openconnect muestra `signer not found` y, sin más configuración, pregunta si se acepta. Las tres formas de conectar usan `--servercert` con la huella de la llave pública (`VPN_SERVERCERT`): solo aceptan ese certificado y rechazan cualquier otro.

Cuando el MOP renueve el certificado (el actual vence el **2027-04-26**), la VPN fallará con `failed verification`. Para corregirlo, hay que calcular la huella nueva desde una red distinta a la del servidor, por ejemplo un PC. Si coincide con la que muestra openconnect en el servidor, se pone en `VPN_SERVERCERT` del `.env` y se reinicia `vpn-connector`:

```bash
echo | openssl s_client -connect conecta.mop.gob.cl:443 -servername conecta.mop.gob.cl 2>/dev/null \
  | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der \
  | openssl dgst -sha256 -binary | openssl base64
```

El resultado va con el prefijo `pin-sha256:`.

### Rutas y DNS de la VPN

La VPN del MOP envía rutas para `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` y subredes más específicas como `172.18.0.0/20`. Hasta el 2026-11-07, la red Docker usaba la subred automática `172.18.0.0/16`, y la ruta `/20` del MOP le ganaba: con la VPN arriba, el gateway Docker salía por `tun0`, el monitor daba 524 y n8n perdía `backend` y `postgres`. Además, el `vpnc-script` reemplazaba `/etc/resolv.conf` por los DNS del MOP y se perdía el DNS de Docker. Se resolvió así:

- **Subred fija `100.64.250.0/24`** en `docker-compose.yml`, un rango que el MOP no enruta.
- **DNS dividido con `dnsmasq`** en `127.0.0.1`: `mop.gob.cl` y `mop.gov.cl` van a los DNS que entrega la VPN, y todo lo demás va al DNS de Docker. `vpnc-mop.sh` (el envoltorio del `vpnc-script`) agrega y quita esos dominios al conectar y desconectar. Si se suma un sistema del MOP con otro dominio, hay que agregarlo en `DOMINIOS_MOP` dentro de `entrypoint.sh`.

**Conectar siempre con `vpn-connect.sh`**, ya sea con el icono o en el xterm. Así se usa el envoltorio. Si se llama a `openconnect` a mano sin `--script=/usr/local/bin/vpnc-mop.sh`, vuelve a romperse el DNS.

```bash
vpn-connect.sh                  # cuenta del .env
vpn-connect.sh otro.usuario     # otra cuenta: pide la clave en pantalla
```

**Cambiar la subred** obliga a recrear la red y todos los contenedores. `docker compose up -d` no lo hace solo. En el servidor, antes de que el deploy aplique el cambio: hacer un backup (`scripts/backup-postgres.sh`) y luego `docker compose -f docker-compose.yml down`. Los volúmenes se conservan.

### Diagnóstico

`vpnc-mop.sh` también deja en el contenedor:

- `/tmp/vpn-diagnostico.log`: por cada conexión y desconexión, la hora (UTC), las redes y el DNS que entrega el MOP (`CISCO_SPLIT_INC_*`, `INTERNAL_IP4_*`), el timeout de inactividad, la tabla de rutas resultante, por dónde sale el tráfico hacia el gateway Docker y los dominios que quedaron en `dnsmasq`.
- `/tmp/openconnect.log`: la salida de openconnect, acumulada; no se sobrescribe en cada intento.

```bash
docker exec vpn-connector cat /tmp/vpn-diagnostico.log
```

`ip route get <gateway docker>` debe salir por `dev eth0`. Si sale por `dev tun0`, la VPN volvió a pisar la red Docker. `/tmp` se borra al recrear el contenedor (por ejemplo, con un deploy de esta imagen); un reinicio lo conserva.

## n8n

El workflow `Subir cometidos` ([`workflows/subir-cometidos.json`](workflows/subir-cometidos.json)) recibe las filas validadas del backend y ejecuta el script principal. `entrypoint-n8n.sh` importa y publica en cada arranque los workflows de `workflows/`, así que el servidor no depende de armarlos a mano en la interfaz.

El workflow `Subir cometidos QA` ([`workflows/subir-cometidos-qa.json`](workflows/subir-cometidos-qa.json), webhook `subir-cometidos-qa`) es una copia que corre el mismo script contra los sistemas simulados de [`legacy-mocks`](../legacy-mocks/README.md), sin VPN. Las personas que firman salen de Parámetros › Firmador (QA) (ver [docs/e2e.md](../docs/e2e.md#personas-que-firman)); las URLs, credenciales, trabas y un `FIRMADOR_PERSONAS` de respaldo van escritos en el comando del nodo "Ejecutar automatizacion" y pisan las del `.env`: un cometido de QA nunca llega a RRHH, SSD ni Firmador reales. Si cambia el workflow de producción, repetir el cambio en el de QA.

| Script | Qué hace |
|---|---|
| `scripts/cometido-completo.js` | Corre RRHH, SSD, RRHH y Firmador reales por cada fila, con un porcentaje por día en la línea presupuestaria y el monto que calcula RRHH. Imprime una línea JSON con el resultado de todas las filas |
| `scripts/scan-rrhh-selects.js` | Lee de RRHH todas las opciones de los combos y buscadores (Atribución, TD5, movilización, regiones) para actualizar `backend/data/catalogos.json` |

En producción los dos corren contra los sistemas reales y necesitan la VPN arriba (en QA, `cometido-completo.js` va contra los mocks). Credenciales, personas que firman y trabas (`CONFIRMAR_RRHH_SSD`, `CONFIRMAR_FIRMADOR`) van en `n8n-workflows/.env`; el detalle está en [docs/e2e.md](../docs/e2e.md#variables-del-servidor).

Variables útiles al correr los scripts a mano: `CDP_URL` (conectarse a un Chromium ya abierto, como el del monitor: `http://127.0.0.1:9222`, no `localhost`), `HEADLESS` y `SLOW_MO` (pausa en ms entre acciones, solo para poder seguirlos con la vista).

En producción, `scripts/` y `workflows/` van **dentro de la imagen** de n8n, porque el deploy solo copia `docker-compose.yml` al servidor. En local, `docker-compose.override.yml` los monta desde el repo para que puedas editar sin reconstruir.

## Cómo levantarlo

Se usa el `docker-compose.yml` de la **raíz del repo**:

```bash
docker compose up -d --build vpn-connector n8n
```
