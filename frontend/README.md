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

1. **Login** (`index.html`) — usuario/contraseña no vacíos (mock, sin backend aún; guarda el nombre en `localStorage`).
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
