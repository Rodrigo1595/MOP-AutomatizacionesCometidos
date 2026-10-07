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

**Convención:** nunca usar emojis como ícono en estas páginas (🔍💾📅👁👤, etc.)
— el Chromium del contenedor `n8n` no tiene fuente de emoji y los muestra como
un cuadro vacío ("tofu"). Usar siempre SVG inline (`<svg>` con `stroke="currentColor"`,
ver cualquier botón existente como referencia).

## Estado actual

- **`firmador/`** — login + 5 pantallas post-login (`home.html`,
  `mis-expedientes.html`, `bandeja-busqueda.html`, `creacion-flujo.html`,
  `bandeja-entrada.html`, con el dropdown de "Flujo").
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
  compartidos vía `shell.js`/`shell.css` entre las 5 páginas post-login.
  Login → Inicio → Mis Expedientes → Bandeja Búsqueda → dropdown Flujo
  (Bandeja Entrada / Enviar Documento a Flujo) → Logout, todo probado
  end-to-end con Playwright. "Bandeja Salida" y "Bandeja Finalizados" del
  dropdown siguen sin capturar, quedan como no-op.

  **`creacion-flujo.html`** (URL real `https://firmador.mop.gob.cl/Flujo/Creacion_Flujo`,
  "Enviar Documento a Flujo") es el paso que cierra el ciclo RRHH→SSD→Firmador:
  el campo "Nro Proceso" + botón "Buscar" busca el N° de Proceso SSD, primero
  entre los documentos recién creados en `ssd/crear-documento.html`
  (`localStorage.ssd_documentos`) y si no encuentra nada cae al número de
  ejemplo fijo `20408456`; en cualquier caso rellena Materia/Tipo Documento
  SSD/Destino y a partir de ahí Nombre Flujo/Descripción Flujo/Tipo Documento
  — cualquier otro número muestra "Proceso no encontrado.". Luego se
  selecciona el PDF a firmar (`input[type=file]`, solo valida extensión/tamaño
  visualmente, no hay backend), se arma la lista de "Agregado de Personas al
  flujo" (Dirección-Región → Responsable de paso → Rol Responsable → Agregar)
  y "Crear Flujo" abre el modal "Importante" (Servicio/Región/Destino Oficina
  de Partes a Numerar, con las 3 opciones confirmadas por captura) que al
  confirmar genera un N° de Expediente aleatorio y redirige a Bandeja Entrada.

  **`bandeja-entrada.html`** (URL real `https://firmador.mop.gob.cl/Flujo/Bandeja_Entrada`)
  muestra la misma tabla que Bandeja Búsqueda, con el expediente recién creado
  (si existe, leído de `localStorage`) más una fila de ejemplo genérica. El
  botón "Bitácora" de esta bandeja (a diferencia del modal de Mis Expedientes)
  despliega las tarjetas de "Interacciones del flujo" **debajo de la tabla**,
  igual que en la captura real — la primera tarjeta (el usuario logueado,
  Rol APROBADOR) resaltada en celeste como paso actual, el resto en gris como
  pendientes.

  **Nota de privacidad:** las capturas reales mostraban el nombre y cargo de
  un funcionario real (Jefe Área Regional...). El mock usa el usuario que se
  ingresó en el login (no el nombre real) y un cargo genérico
  ("Funcionario (mock)"); los datos de la tabla de expedientes son inventados,
  no los números/nombres reales de la captura. En los modales de "Pasos" y
  "Bitácora" (que en la captura real mostraban un segundo funcionario
  firmando el documento) se usa el placeholder "JEFE DIRECTO (MOCK)" en vez
  del nombre real de esa persona. Mismo criterio en `creacion-flujo.html`
  (el "Responsable de paso" real tenía nombre y RUT de un funcionario, acá
  es "[DV-VALPARAISO] JEFE DIRECTO (MOCK)" sin RUT) y en `bandeja-entrada.html`
  (la fila de ejemplo real mostraba el apellido de otro funcionario, acá dice
  "(ejemplo)"; los otros dos firmantes del flujo de ejemplo real tampoco se
  reprodujeron por nombre).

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
  se reemplazó por un degradé (no se tiene el asset real). Flujo completo
  probado con Playwright.

  **`home.html`** (URL real `https://ssd.mop.gov.cl/frameset_op.asp`, "Menu
  Oficina de Partes") ya no es placeholder: reconstruido desde captura con el
  nav Entrada/Salida/Mantención/Consulta/Informes/Ayuda/Salir y los paneles
  "Novedades"/"Información de Importancia". Del dropdown "Entrada" (Ingreso /
  **Crear Nuevos Documentos** / Derivar / ReAsignar Derivaciones / Scannear
  Documentos) solo "Crear Nuevos Documentos" está implementado, el resto
  queda como no-op (no se capturaron esas pantallas). El "Usuario" del
  encabezado muestra el que se tipeó en el login, no el usuario real de la
  captura (igual criterio de privacidad que el resto del proyecto).

  **`crear-documento.html`** ("Creación de Nuevos Documentos") es el paso que
  genera el N° de Proceso que después se usa en RRHH y Firmador. "Firmado /
  Originado por", "Destinatario" y "Enviado a" son autocompletados con los
  nombres de unidades visibles en la captura real (no son personas, no
  aplica el criterio de privacidad); "Tipo Docto." trae la lista completa
  confirmada contra la captura (18 opciones). Al presionar "Grabar" (validando
  solo Destinatario y Materia) se genera un N° de Proceso aleatorio de 8
  dígitos y se muestra el mismo mensaje que el sistema real
  ("El Numero de Proceso es:..."); el documento queda guardado en
  `localStorage` (`ssd_documentos`) para que **Firmador → Enviar Documento a
  Flujo** lo encuentre dinámicamente por ese número (antes solo reconocía el
  número de ejemplo fijo `20408456`; ahora revisa primero los documentos
  creados acá y cae a ese ejemplo si no encuentra nada — ver
  `firmador/creacion-flujo.js`).
- **`rrhh/`** — login + pantalla de inicio listos. El login (`index.html`,
  URL real `https://personal.mop.gob.cl`) reconstruido desde captura:
  tarjeta "Acceso a Sistema" con Usuario/Password/"Iniciar sesión"
  (`#usuario`/`#password`/`#btnIniciarSesion`), guarda el usuario en
  `localStorage` (`rrhh_mock_user`, leído por `shell.js` para el
  "Bienvenido(a)" de las páginas siguientes) y navega a `home.html`. La
  ilustración decorativa de la captura se reemplazó por un placeholder (no
  se tiene el asset real). El campo Usuario venía precargado con un nombre
  real en la captura — se dejó vacío acá. Ojo: el footer de esta pantalla
  muestra una versión distinta a las demás páginas de RRHH ("Sitio
  Producción – V 3.0.0 – 26 Marzo 2024" vs "V 5.1 - 13 Julio 2026" en
  `home.html`) — así es la captura real, no es un error. `home.html`
  (`Menu/Inicio`) se intentó capturar con Playwright igual que
  Firmador/SSD pero el contenedor `n8n` no resuelve ese dominio
  (`ERR_NAME_NOT_RESOLVED`, mismo problema de VPN que SSD), así que se
  reconstruyó desde captura. El header/nav/footer se factorizaron a
  `shell.css` + `shell.js` (igual patrón que Firmador) para no repetir
  markup entre páginas — se inyectan en `<div id="rrhhHeader">` /
  `<div id="rrhhFooter">`. El dropdown de "Viáticos" (`#viaticosToggle` /
  `#viaticosPanel`) tiene las 5 opciones reales: Consulta Cometido, Crear
  Cometido Colectivo/Modificatorios/por Diferencia de Valor quedan como
  placeholder (no capturadas); **Crear Cometido Individual** sí está
  implementada, ver más abajo. "Salir" vuelve al login vía `#salir`; "Ayuda"
  queda como no-op.
- **`rrhh/crear-cometido-individual.html`** — paso 1 del formulario real de
  creación de cometido (URL real
  `https://personal.mop.gob.cl/Viatico/FormCreaViatico`), el corazón de lo
  que automatiza el proyecto. Campo Rut Funcionario + botón "Buscar
  Funcionario" (`#rutFuncionario` / `#btnBuscarFuncionario`) que guarda el
  RUT en `localStorage` (`rrhh_rut_buscado`) y navega a
  `consulta-datos-funcionario.html` — igual que el sistema real cambia de
  URL al buscar. El botón "×" (`#btnCerrar`) vuelve a `home.html`.
- **`rrhh/consulta-datos-funcionario.html`** — paso 2, lo que muestra el
  sistema real tras buscar al funcionario (URL real
  `https://personal.mop.gob.cl/Viatico/ConsultaDatosFuncionario`). No hay
  backend real detrás: solo "encuentra" un funcionario si el RUT ingresado
  está en `FUNCIONARIOS_MOCK` (`shell.js`) — **datos propios de Roberto y de
  su familia, dados por él mismo para sus pruebas de este mock** (RUT
  20529998-k Roberto Febre, 10195227-4 Luisa Bahamondes Anacona, 16401342-1
  Francisco Bahamondes Moreno), no de un tercero ajeno al proyecto, por eso
  no se genericizaron. La comparación (`buscarFuncionarioMock()` en
  `shell.js`, reusada por `crear-cometido-individual.js` y
  `consulta-datos-funcionario.js`) ignora puntos/guion/mayúsculas y el
  dígito verificador, así que "20529998", "20.529.998-K" o "20529998k"
  sirven igual. Cualquier otro RUT muestra "Funcionario no encontrado." y no
  avanza (o, si se re-busca ya estando en `consulta-datos-funcionario.html`,
  limpia los campos en vez de
  recargar). Incluye Calidad Jurídica/Grado/Centro de
  Costo, Tipo Cometido (select, "NORMAL" por defecto) / Estado Cometido
  (solo lectura, "PENDIENTE"), Fecha Inicio/Término, Objetivo/Considerando
  (textareas), Tipo Objetivo/Tipo Movilización/Región Principal (selects,
  **solo con las opciones confirmadas** — "TRASLADO DE PERSONAL" / "FISCAL"
  / "DE VALPARAISO" — porque por ahora el alcance del RPA es solo cometidos
  de traslado) y Región Cometido (17 checkboxes; se auto-marca "Valparaiso"
  al elegir "DE VALPARAISO" en Región Principal). Debajo: Atribución (abre
  "Buscador de Atribución", lista de 15 decretos/resoluciones de ejemplo
  (incluye "N° 2947", confirmado contra captura real), filtrable por texto)
  / Código Pago / Seleccione TD5 (abre "Buscador de
  TD5" — una sola opción de ejemplo, año **2026** en vez del 2024 de la
  captura original porque es la única disponible según indicación de
  Roberto) / Descripción TD5 / Año TD5 / Saldo TD5 / Centro Costo TD5 /
  Controla Saldo TD5 / Valor Cometido / N° Proceso SSD (éste último empieza
  vacío pero es un campo de texto editable, igual que en la captura real —
  se completa a mano con el número que se busca en SSD). Elegir el TD5 rellena Descripción/Año/Saldo/
  Centro Costo/Controla Saldo y revela la **tabla de líneas
  presupuestarias** (N° Línea/Año/Mes/100/70/60/50/40/35/Imputación
  Presupuestaria/Monto/Acción — una fila editable, Año heredado del TD5,
  Mes derivado de Fecha Inicio). Las columnas 100/70/60/50/40/35 (escala de
  viático) son editables y recalculan Monto/Valor Cometido en vivo usando
  el `valorDiario` del TD5 (`204 - VIALIDAD`: $66.751 el día completo,
  cada tramo es ese valor multiplicado por su porcentaje y redondeado
  hacia abajo) — fórmula confirmada contra dos ejemplos de la captura real
  del flujo SSD→RRHH (100=4/40=1 → $293.704, y 100=0/40=3 → $80.100,
  ambos exactos). La lupa de "Imputación Presupuestaria" abre **"Asignaciones
  del TD5"** (modal con 2 opciones de ejemplo confirmadas contra captura real
  — "VIATICOS CONTRATA" 21.02.004 y "VIATICOS CODIGO DEL TRABAJO" 21.03.003,
  con sus saldos); elegir una rellena el campo con el código. El botón
  eliminar borra la fila y oculta la tabla de nuevo. Botón "Grabar Cometido"
  valida campos mínimos, genera un N° de Cometido aleatorio de 7 dígitos y
  muestra "Se ha creado el Cometido N°... con éxito" (igual mensaje que la
  captura real); al cerrar la alerta, los 3 botones originales se reemplazan
  por **"Imprimir Cometido"** (amarillo) y **"Generar Nuevo Cometido"**
  (recarga la página). "Dias del Cometido" abre un modal con los días
  **hábiles** (lunes a viernes) entre Fecha Inicio y Fecha Término, todos
  pre-marcados; "Agregar Dias" cuenta los marcados y guarda ese total para
  usarlo como "Total Días" en la resolución impresa. "Dias Utilizados"
  aparecía deshabilitado en la captura real, se dejó igual.

  **"Imprimir Cometido"** genera en el momento (sin backend, con
  `Blob`/`URL.createObjectURL`) un documento HTML con el mismo formato que
  la "Resolución Cometido Funcionario" real (VISTOS/CONSIDERANDO/RESUELVO,
  tabla de líneas presupuestarias, datos del cometido, "ANTICÍPESE HASTA",
  firmas y N° de Proceso) y lo abre en una pestaña nueva, con el título
  `resolucion_cometido_<N°>.pdf` para imitar visualmente la descarga de PDF
  de la captura real. **Usa siempre los datos propios de este mock**
  (nombre/RUT/grado de Roberto, lo que se haya tecleado en Objetivo/
  Considerando) — la captura real mostraba el cometido de un funcionario
  real de ejemplo (Carlos Albanes, RUT real), que **no** se reprodujo acá,
  mismo criterio de privacidad que el resto de este documento.

  El "Bienvenido(a)" del header (`shell.js`) muestra el usuario que se
  tipeó en el login (`rrhh_mock_user`), no un nombre fijo — en las capturas
  del dropdown/formulario aparecía el nombre de un *tercero* real (otro
  funcionario, no Roberto), por eso nunca se hardcodeó ese nombre, mismo
  criterio de privacidad que en Firmador/SSD.

## Cómo levantarlo

Es el servicio `legacy-mocks` de `docker-compose.yml` (desde el 2026-10-07 **también se
despliega en el servidor**, porque la automatización de la demo corre sobre estas páginas):
n8n llega a él por la red de Docker como `http://legacy-mocks` y en el host queda en
`127.0.0.1:8090` (solo para depurar, no sale por el Tunnel de Cloudflare).

```bash
docker compose up -d --build legacy-mocks
```

Abrir `http://localhost:8090` (landing con links a `/rrhh/`, `/ssd/` y
`/firmador/`).
