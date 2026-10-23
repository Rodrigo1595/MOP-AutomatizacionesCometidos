# n8n-workflows: VPN, monitor y automatización

Esta carpeta es el contexto de build de **dos imágenes** que trabajan juntas. El flujo completo de la demo está en [docs/e2e-demo.md](../docs/e2e-demo.md).

| Imagen | Dockerfile | Qué contiene |
|---|---|---|
| `vpn-connector` | `Dockerfile` | Cliente VPN (`openconnect`), escritorio virtual con Chromium y noVNC. Es el "monitor" donde se ve trabajar a la automatización. |
| `n8n` | `Dockerfile.n8n` | n8n y Playwright (versiones fijas), más los scripts y workflows del proyecto. Comparte la red de `vpn-connector` (`network_mode`). |

```
n8n-workflows/
├── Dockerfile, entrypoint.sh, novnc-nginx.conf   imagen vpn-connector
├── Dockerfile.n8n, entrypoint-n8n.sh             imagen n8n
├── scripts/                                      scripts de Playwright (van dentro de la imagen n8n)
├── workflows/                                    workflows de n8n exportados (JSON)
└── .env.example                                  variables de la VPN y del monitor
```

## vpn-connector

`entrypoint.sh` levanta un escritorio virtual (Xvfb, openbox) y deja abierto Chromium con depuración remota en el puerto `9222`. n8n se conecta a **ese** navegador por CDP, y por eso la automatización se ve moverse en vivo desde noVNC (puerto `6080`, protegido con `VNC_PASSWORD`).

La VPN es de usuario y contraseña con un segundo factor por notificación al celular. Con `VPN_AUTO_CONNECT=true`, el contenedor conecta al arrancar con `openconnect`, espera hasta `CONNECT_TIMEOUT` segundos a que apruebes el push y revisa cada `CHECK_INTERVAL` segundos que la interfaz `tun0` siga activa. Con `false` no conecta, y en el escritorio hay un icono "Conectar VPN" para hacerlo a mano.

Variables (`n8n-workflows/.env`, plantilla en `.env.example`):

| Variable | Para qué sirve |
|---|---|
| `VPN_AUTO_CONNECT` | `true` conecta al arrancar; `false` no conecta (local y servidor de la demo) |
| `VPN_SERVER`, `VPN_USER`, `VPN_PASSWORD` | Datos de la VPN. `VPN_SERVER` es obligatorio: sin valor el contenedor no arranca |
| `VPN_GROUP` | Grupo de autenticación (por defecto `MOP-VPN-ACCESS`) |
| `CHECK_INTERVAL`, `CONNECT_TIMEOUT` | Segundos entre revisiones del túnel (15) y espera máxima del push 2FA (90) |
| `VNC_PASSWORD` | Clave del noVNC. Si queda vacía, se genera una nueva al azar en cada arranque y aparece en los logs |

`N8N_BASIC_AUTH_USER` y `N8N_BASIC_AUTH_PASSWORD` siguen en la plantilla, pero n8n 2.x usa sus propias cuentas y ya no las lee para el login.

### Limitaciones de la VPN

1. **El push 2FA no se puede automatizar.** Es el sentido de un segundo factor: alguien aprueba la conexión cada vez que se inicia sesión desde cero.
2. **Posible mitigación:** muchos proveedores de identidad (Duo, Okta, Azure AD) permiten "recordar este dispositivo" por varios días, lo que evita el push en cada reconexión. Hay que preguntar a TI si esa política está habilitada para la cuenta.
3. **Permisos:** crear la interfaz TUN exige `cap_add: NET_ADMIN` y el dispositivo `/dev/net/tun`. No funciona sin ellos.

## n8n

El workflow `Subir cometidos` ([`workflows/subir-cometidos.json`](workflows/subir-cometidos.json)) recibe las filas validadas del backend y ejecuta el script principal. `entrypoint-n8n.sh` importa y publica en cada arranque los workflows de `workflows/`, así que el servidor no depende de armarlos a mano en la interfaz.

| Script | Qué hace |
|---|---|
| `scripts/cometido-completo.js` | Script principal: corre RRHH, SSD, RRHH y Firmador por cada fila, con verificación del monto contra RRHH. Imprime una línea JSON con el resultado de todas las filas |
| `scripts/login-logout.js` | Recorre el login y el cierre de sesión de la aplicación (EP-01) |
| `scripts/mi-prueba.js` | Prueba mínima de Playwright contra la aplicación, útil para comprobar la conexión por CDP |

Variables útiles al correr los scripts a mano: `CDP_URL` (conectarse a un Chromium ya abierto, como el del monitor), `HEADLESS` y `SLOW_MO` (pausa en ms entre acciones, solo para poder seguirlos con la vista).

En producción, `scripts/` y `workflows/` van **dentro de la imagen** de n8n, porque el deploy solo copia `docker-compose.yml` al servidor. En local, `docker-compose.override.yml` los monta desde el repo para que puedas editar sin reconstruir.

## Cómo levantarlo

Se usa el `docker-compose.yml` de la **raíz del repo**:

```bash
docker compose up -d --build vpn-connector n8n
```

Esta carpeta trae además su propio `docker-compose.yml`, anterior al de la raíz. Sirve para probar solo la VPN y el monitor, pero no es el que se despliega: publica los puertos en todas las interfaces (no en `127.0.0.1`) y espera `N8N_USER` y `N8N_PASSWORD` en vez de las variables de la plantilla.
