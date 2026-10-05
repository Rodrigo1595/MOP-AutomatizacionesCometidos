# Legacy mocks — RRHH / SSD / Firmador

Clones estáticos (HTML + CSS, sin lógica real) de las pantallas de RRHH, SSD y
Firmador, usados para dos cosas:

1. **Demo de avance** sin depender de la VPN del MOP ni de credenciales reales.
2. **Desarrollar y probar los scripts de Playwright de EP-02** (`n8n-workflows/scripts/`)
   contra algo estable, en vez de los sistemas reales (que pueden cambiar o no
   estar disponibles).

Esto **no** reemplaza la automatización real contra `conecta.mop.gob.cl` — es
un apoyo visual/de desarrollo mientras se coordina el acceso con el líder de
equipo.

## Estado actual

- **`firmador/`** — login + 3 pantallas post-login (`home.html`,
  `mis-expedientes.html`, `bandeja-busqueda.html`, con el dropdown de "Flujo").
  `https://firmador.mop.gob.cl/Base/inicio` no requiere VPN (redirige a
  `/Login/Login`), así que el login se capturó con Playwright (`chromium.goto`
  + `page.content()` + screenshot, corrido dentro del contenedor `n8n` que ya
  trae Playwright instalado); las pantallas post-login se armaron a partir de
  capturas de pantalla que Roberto compartió (ya logueado en el sistema real).
  Reconstruido como HTML/CSS plano (sin tirar de los assets reales del
  template Sneat, que son pesados y no hacen falta para el mock). Mantiene los
  mismos `id` que el sistema real (`inp_usr`, `inp_pass`, `btnLogin`,
  `btnClaveUnica`) para que los selectores de Playwright que se escriban
  contra el mock sirvan también contra el sistema real. Navbar/subnav
  compartidos vía `shell.js`/`shell.css` entre las 3 páginas post-login.
  Login → Inicio → Mis Expedientes → Bandeja Búsqueda → dropdown Flujo →
  Logout, todo probado end-to-end con Playwright.

  **Nota de privacidad:** las capturas reales mostraban el nombre y cargo de
  un funcionario real (Jefe Área Regional...). El mock usa el usuario que se
  ingresó en el login (no el nombre real) y un cargo genérico
  ("Funcionario (mock)"); los datos de la tabla de expedientes son inventados,
  no los números/nombres reales de la captura. En los modales de "Pasos" y
  "Bitácora" (que en la captura real mostraban un segundo funcionario
  firmando el documento) se usa el placeholder "JEFE DIRECTO (MOCK)" en vez
  del nombre real de esa persona.

  En "Mis Expedientes" (`mis-expedientes.html`), los botones de acción abren
  4 modales (`expedientes.js`, estilos en `shell.css`): **Pasos**
  ("Interacciones del flujo", tarjetas verdes con rol/estado por firmante),
  **Comentarios** ("Comentarios Y/o Documentación"), **Ver Adjuntos**
  ("Documentos Adjuntos y Principal") y **Bitácora** ("Bitácora Expediente",
  tabla de eventos). El contenido se genera dinámicamente a partir de
  `data-*` en cada `<tr>` (`data-expediente`, `data-archivo`, `data-fecha`,
  `data-pasos`), así que el expediente con 1 paso muestra una bitácora más
  corta que los de 3 pasos. "Anular", "Zip Doc Finales" y "Acta" quedan como
  placeholder (alert "No implementado") porque no se capturaron esas
  pantallas todavía.
- **`ssd/`** — login + selección de grupo listos (`index.html` → `ssd.js` →
  `seleccion-grupo.html` → `home.html`), reconstruidos a partir de capturas de
  pantalla. URL real: `https://ssdsec.mop.gov.cl/inicio.asp` — se intentó
  capturar con Playwright igual que Firmador pero el contenedor `n8n` no
  resuelve ese dominio (`ERR_NAME_NOT_RESOLVED`, es un dominio interno del
  MOP, solo accesible con la VPN conectada **en la máquina que hace la
  petición** — la VPN de Roberto está en su Windows, no en el contenedor
  Docker). **Los `id` de los campos (`txtUsuario`, `txtPassword`,
  `chkCambioClave`, `btnAceptar`, `selServicio`, `lnkEnviarCorreo`,
  `selGrupo`) son una suposición razonable, no están confirmados contra el
  HTML real** — hay que ajustarlos si no calzan cuando se pruebe contra el
  sistema real. El fondo con foto de tranque/represa de la pantalla de grupo
  se reemplazó por un degradé (no se tiene el asset real). `home.html` sigue
  siendo placeholder (falta capturar qué hay después de elegir el grupo).
  Flujo completo probado con Playwright.
- **`rrhh/`** — sigue con el placeholder genérico (dominio
  `conecta.mop.gob.cl`, requiere VPN). Reemplazar cuando haya acceso:

  1. Entra a la página real con la VPN conectada.
  2. "Guardar página como" (HTML completo) desde el navegador, o copia el HTML
     servido (DevTools → Elements → Copy outerHTML) + los CSS/imágenes que
     uses — o, si el login no exige VPN para la pantalla inicial, se puede
     capturar igual que `firmador/` (ver `legacy-mocks/firmador/index.html`
     como referencia de qué tan literal conviene copiar).
  3. Pega el resultado en la carpeta correspondiente, reemplazando el
     `index.html` placeholder (ajusta rutas de CSS/imágenes si hace falta).
  4. Quita del HTML cualquier script o endpoint que intente llamar de verdad al
     sistema real (login, submit de formularios) — esto es solo una cáscara
     visual, no debe intentar autenticarse contra el MOP.

## Cómo levantarlo

Ya está agregado como servicio `legacy-mocks` en `docker-compose.override.yml`
(solo desarrollo local, no se despliega en el servidor):

```bash
docker compose up -d --build legacy-mocks
```

Abrir `http://localhost:8090` (landing con links a `/rrhh/`, `/ssd/` y
`/firmador/`).
