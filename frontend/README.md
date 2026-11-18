# Frontend: Automatización de Cometidos MOP

HTML5 + CSS propio + Alpine.js 3, sin build step ni dependencias que instalar. nginx lo sirve en producción (`app.simple-cometidos-mop.cl`).

## Cómo levantarlo

Lo normal es levantarlo con el resto del stack, que lo deja en `http://localhost:8080` y conectado al backend:

```bash
docker compose up -d --build frontend backend postgres
```

Para trabajar solo con los archivos, sirve la carpeta con cualquier servidor estático. Los partials del shell (sidebar, topbar, footer y bot) se cargan con `fetch()`, así que **no se puede abrir con doble clic** (`file://`). El servidor debe pararse **directamente dentro de `frontend/`**, no desde la raíz del repo ni desde una subcarpeta.

```bash
cd frontend
python -m http.server 8080   # o: npx serve .
```

En `localhost` la aplicación busca el backend en `http://localhost:3000`; en cualquier otro dominio usa el mismo nombre cambiando `app.` por `api.` ([`shared/js/auth.js`](shared/js/auth.js)).

## Flujo

1. **Login** (`index.html`): valida contra el backend (`POST /api/login`) y guarda el token en `sessionStorage`, que se borra al cerrar el navegador. En local entras con `demo@local.test` / `demo-cometidos` (ver `docker-compose.override.yml`).
2. **Bienvenida** (`features/home/`): acceso a Subir XLS, Dashboard KPIs y Mantenedor de usuarios. Este último solo aparece para el rol `Administrador`, aunque el backend igual lo exige.
   **Rol `Consulta`**: entra directo a **Mis cometidos** (`features/cometidos/`) y es lo único que ve: sin Inicio, Subir XLS, Dashboard ni chatbot; cualquier otra página lo devuelve ahí (`auth.js`). Ve los cometidos de su propio RUT; los demás roles tienen además un buscador por RUT. El backend responde `403` a Consulta en KPIs, ejecuciones, búsqueda por RUT y chat.
3. **Cerrar sesión** en el menú vuelve al login.

[`shared/js/auth.js`](shared/js/auth.js) va **sin `defer`** en el `<head>` de cada página: si no hay sesión vigente, redirige al login antes de pintar, y `authFetch()` agrega el token a cada llamada y vuelve al login ante un `401`.
- Página nueva: incluir ese script.
- Llamada nueva al backend: usar `authFetch("/api/...")`, no `fetch` directo.

## Estructura

```
frontend/
├── index.html            login
├── nginx.conf            sirve los archivos con Cache-Control: no-cache (ver CLAUDE.md)
├── Dockerfile
├── plantillas/           plantilla-cometidos.xlsm (con macros), generada desde backend/data/catalogos.json
├── shared/
│   ├── css/              base.css y shell.css
│   ├── js/               auth.js y shell.js
│   ├── partials/         chrome.html (shell y widget del chatbot) y nav.html
│   └── vendor/           librerías de terceros servidas localmente (SheetJS)
└── features/             una carpeta por sección
    ├── auth/             login
    ├── home/             bienvenida
    ├── xls-upload/       descarga de la plantilla y carga de planillas
    ├── cometidos/        Mis cometidos (y búsqueda por RUT para roles de gestión)
    ├── dashboard/        KPIs
    ├── reportes/         Reportes diarios y semanales con detalle
    ├── parametros/       Maestro de parámetros en árbol (solo Administrador)
    └── users/            mantenedor de usuarios
```

No edites `plantillas/plantilla-cometidos.xlsm` a mano: se regenera con `scripts/plantilla/generar_plantilla.py` (ver [scripts/README.md](../scripts/README.md)).
