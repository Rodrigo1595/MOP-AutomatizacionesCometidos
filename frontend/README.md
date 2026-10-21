# Frontend — Automatización de Cometidos MOP

HTML5 + CSS + Alpine.js, sin build step ni dependencias que instalar.

## Cómo levantarlo

Los partials del shell (sidebar, topbar, footer, bot) se cargan con `fetch()`, así que **no se puede abrir con doble clic** (`file://`) — necesita servirse por `http://`. El servidor debe pararse **directamente dentro de esta carpeta** (`frontend/`), no desde la raíz del repo ni desde una subcarpeta.

```bash
cd frontend
python -m http.server 8080   # o: npx serve .
```

Abrir `http://localhost:8080`.

## Flujo

1. **Login** (`index.html`) — valida contra el backend (`POST /api/login`) y guarda el token en `sessionStorage`
   (se borra al cerrar el navegador). En local: correo `demo@local.test`, clave `demo-cometidos` (ver `docker-compose.override.yml`).
   El mantenedor de usuarios solo aparece para el rol `Administrador` (el backend igual lo exige).
   Necesita el backend corriendo en `localhost:3000`.
   [`shared/js/auth.js`](shared/js/auth.js) va **sin `defer`** en el `<head>` de cada página: si no hay sesión vigente redirige
   al login antes de pintar, y `authFetch()` agrega el token a cada llamada y vuelve al login ante un `401`.
   Página nueva = incluir ese script; llamada nueva al backend = usar `authFetch("/api/...")`, no `fetch` directo.
2. Redirige a **Bienvenida** (`features/home/home.html`), con acceso a Subir XLS, Dashboard KPIs y Mantenedor de usuarios.
3. "Cerrar sesión" en el menú vuelve al login.

## Estructura

```
frontend/
├── index.html          → login
├── assets/              → logo, imágenes
├── shared/               → css/js/partials compartidos por todas las features
└── features/             → una carpeta por sección (auth, home, xls-upload, dashboard, users)
```
