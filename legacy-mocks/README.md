# Legacy mocks: RRHH, SSD y Firmador

Clones estáticos (HTML y CSS, con la lógica mínima para recorrer el flujo) de las pantallas de RRHH, SSD y Firmador. Sirven para:

1. **Demostrar el avance** sin depender de la VPN del MOP ni de credenciales reales.
2. **Desarrollar y probar los scripts de Playwright de EP-02** (`n8n-workflows/scripts/`) contra algo estable, en vez de los sistemas reales, que pueden cambiar o no estar disponibles.

**No reemplazan** la automatización real contra `conecta.mop.gob.cl`: son un apoyo visual y de desarrollo mientras se coordina el acceso con el líder de equipo.

## Cómo levantarlo

Es el servicio `legacy-mocks` de `docker-compose.yml`. Desde el 2026-10-07 **también se despliega en el servidor**, porque la automatización de la demo corre sobre estas páginas. n8n llega a él por la red de Docker como `http://legacy-mocks`, y en el host queda en `127.0.0.1:8090`, solo para depurar: no sale por el Tunnel de Cloudflare.

```bash
docker compose up -d --build legacy-mocks
```

Abrir `http://localhost:8090`, una landing con enlaces a `/rrhh/`, `/ssd/` y `/firmador/`.

## Convenciones

- **Sin emojis como íconos** (🔍💾📅👁👤…). El Chromium del contenedor `n8n` no tiene fuente de emoji y los muestra como un cuadro vacío. Usar siempre SVG inline (`<svg>` con `stroke="currentColor"`; cualquier botón existente sirve de ejemplo).
- **Mismos `id` que el sistema real**, para que los selectores de Playwright escritos contra el mock sirvan también contra el real. Donde el `id` es una suposición, está marcado abajo.
- **Marca del MOP**: las páginas usan el logo (`assets/logo_mop.png`). Por eso solo escuchan en `127.0.0.1` y nunca deben publicarse en Internet (ver [CLAUDE.md](../CLAUDE.md)).
- **Privacidad**: ver [Datos de ejemplo](#datos-de-ejemplo-y-privacidad).

## Estado por sistema

| Sistema | Pantallas implementadas | Sin implementar (no hacen nada o muestran "No implementado") |
|---|---|---|
| **Firmador** | Login, Inicio, Mis Expedientes (con 4 modales), Bandeja Búsqueda, Enviar Documento a Flujo, Bandeja Entrada | Bandeja Salida, Bandeja Finalizados; en Mis Expedientes: Anular, Zip Doc Finales y Acta |
| **SSD** | Login, selección de grupo, Inicio, Crear Nuevos Documentos | Del menú Entrada: Ingreso, Derivar, ReAsignar Derivaciones y Scannear Documentos |
| **RRHH** | Login, Inicio, Crear Cometido Individual (búsqueda de funcionario y formulario completo) | Consulta Cometido y Crear Cometido Colectivo, Modificatorios y por Diferencia de Valor; "Ayuda" |

Las pantallas sin implementar quedan así porque no se capturaron todavía.

## Firmador (`firmador/`)

**Origen.** `https://firmador.mop.gob.cl/Base/inicio` no requiere VPN (redirige a `/Login/Login`), así que el login se capturó con Playwright (`goto`, `page.content()` y captura de pantalla, dentro del contenedor `n8n`). Las pantallas posteriores se armaron con capturas que Roberto compartió desde una sesión real. Está reconstruido como HTML y CSS planos, sin los assets del template Sneat que usa el sistema real, que son pesados y no hacen falta.

**Ids del login**: `inp_usr`, `inp_pass`, `btnLogin` y `btnClaveUnica`. La barra de navegación y la subbarra se comparten entre las 5 páginas posteriores al login con `shell.js` y `shell.css`.

**Recorrido probado de punta a punta con Playwright**: Login, Inicio, Mis Expedientes, Bandeja Búsqueda, menú Flujo (Bandeja Entrada y Enviar Documento a Flujo) y Logout.

**`creacion-flujo.html`** (real: `https://firmador.mop.gob.cl/Flujo/Creacion_Flujo`, "Enviar Documento a Flujo") es el paso que cierra el ciclo RRHH, SSD y Firmador:
1. El campo "Nro Proceso" y el botón "Buscar" buscan el N° de Proceso de SSD. Primero entre los documentos creados en `ssd/crear-documento.html` (`localStorage.ssd_documentos`) y, si no hay ninguno, en el número de ejemplo fijo `20408456`. Cualquier otro número muestra "Proceso no encontrado.". Si lo encuentra, rellena Materia, Tipo Documento SSD y Destino, y a partir de ahí Nombre Flujo, Descripción Flujo y Tipo Documento.
2. Se selecciona el PDF a firmar (`input[type=file]`). Solo valida extensión y tamaño de forma visual, porque no hay backend.
3. Se arma la lista "Agregado de Personas al flujo": Dirección-Región, Responsable de paso, Rol Responsable y Agregar.
4. "Crear Flujo" abre el modal "Importante" (Servicio, Región y Destino Oficina de Partes a Numerar, con las 3 opciones confirmadas por captura). Al confirmar, genera un N° de Expediente aleatorio y redirige a Bandeja Entrada.

**`bandeja-entrada.html`** (real: `https://firmador.mop.gob.cl/Flujo/Bandeja_Entrada`) muestra la misma tabla que Bandeja Búsqueda: el expediente recién creado (si existe, leído de `localStorage`) y una fila de ejemplo genérica. Su botón "Bitácora", a diferencia del modal de Mis Expedientes, despliega las tarjetas de "Interacciones del flujo" **debajo de la tabla**, como en la captura real. La primera tarjeta (el usuario logueado, rol APROBADOR) va resaltada en celeste como paso actual, y el resto en gris como pendientes.

**`mis-expedientes.html`**: sus botones de acción abren 4 modales (`expedientes.js`, con estilos en `shell.css`):
- **Pasos** ("Interacciones del flujo"): tarjetas verdes con rol y estado por firmante.
- **Comentarios** ("Comentarios Y/o Documentación").
- **Ver Adjuntos** ("Documentos Adjuntos y Principal").
- **Bitácora** ("Bitácora Expediente"): tabla de eventos.

El contenido sale de los `data-*` de cada `<tr>` (`data-expediente`, `data-archivo`, `data-fecha` y `data-pasos`), así que un expediente de 1 paso muestra una bitácora más corta que uno de 3. "Anular", "Zip Doc Finales" y "Acta" muestran un `alert` "No implementado".

## SSD (`ssd/`)

**Origen.** Reconstruido a partir de capturas de pantalla. La URL real es `https://ssdsec.mop.gov.cl/inicio.asp`. Se intentó capturar con Playwright, como Firmador, pero el contenedor `n8n` no resuelve ese dominio (`ERR_NAME_NOT_RESOLVED`): es un dominio interno del MOP, accesible solo con la VPN conectada **en la máquina que hace la petición**, y la VPN de Roberto está en su Windows, no en el contenedor.

**Flujo del login**: `index.html`, `ssd.js`, `seleccion-grupo.html` y `home.html`, probado con Playwright. El fondo con foto de tranque de la pantalla de grupo se reemplazó por un degradé (no se tiene el asset real).

> **Ids sin confirmar.** Los de los campos (`txtUsuario`, `txtPassword`, `chkCambioClave`, `btnAceptar`, `selServicio`, `lnkEnviarCorreo` y `selGrupo`) son una suposición razonable, no están confirmados contra el HTML real. Hay que ajustarlos si no calzan al probar contra el sistema real.

**`home.html`** (real: `https://ssd.mop.gov.cl/frameset_op.asp`, "Menu Oficina de Partes"): navegación Entrada, Salida, Mantención, Consulta, Informes, Ayuda y Salir, con los paneles "Novedades" e "Información de Importancia". Del menú Entrada (Ingreso, **Crear Nuevos Documentos**, Derivar, ReAsignar Derivaciones y Scannear Documentos) solo está implementado "Crear Nuevos Documentos". El "Usuario" del encabezado muestra el que se escribió en el login, no el de la captura.

**`crear-documento.html`** ("Creación de Nuevos Documentos") genera el N° de Proceso que después se usa en RRHH y Firmador:
- "Firmado / Originado por", "Destinatario" y "Enviado a" se autocompletan con nombres de unidades visibles en la captura (son unidades, no personas).
- "Tipo Docto." trae la lista completa confirmada contra la captura (18 opciones).
- "Grabar" valida solo Destinatario y Materia, genera un N° de Proceso aleatorio de 8 dígitos y muestra el mismo mensaje que el sistema real ("El Numero de Proceso es:...").
- El documento queda en `localStorage` (`ssd_documentos`) para que **Firmador, Enviar Documento a Flujo** lo encuentre por ese número (ver `firmador/creacion-flujo.js`).

## RRHH (`rrhh/`)

**Login** (`index.html`; real: `https://personal.mop.gob.cl`), reconstruido desde captura: tarjeta "Acceso a Sistema" con Usuario, Password e "Iniciar sesión" (`#usuario`, `#password`, `#btnIniciarSesion`). Guarda el usuario en `localStorage` (`rrhh_mock_user`, que `shell.js` lee para el "Bienvenido(a)" de las páginas siguientes) y navega a `home.html`. La ilustración decorativa de la captura se reemplazó por un placeholder (no se tiene el asset). El campo Usuario venía precargado con un nombre real en la captura y aquí queda vacío.

El footer del login muestra una versión distinta a las demás páginas de RRHH ("Sitio Producción – V 3.0.0 – 26 Marzo 2024", frente a "V 5.1 - 13 Julio 2026" en `home.html`). Es así en la captura real; no es un error.

**`home.html`** (`Menu/Inicio`). Se intentó capturar con Playwright como Firmador y SSD, pero `n8n` no resuelve ese dominio (`ERR_NAME_NOT_RESOLVED`, el mismo problema de la VPN), así que se reconstruyó desde captura. Header, navegación y footer están en `shell.css` y `shell.js` (el mismo patrón de Firmador) y se inyectan en `<div id="rrhhHeader">` y `<div id="rrhhFooter">`. El menú "Viáticos" (`#viaticosToggle` y `#viaticosPanel`) tiene las 5 opciones reales: Consulta Cometido, Crear Cometido Individual y Crear Cometido Colectivo, Modificatorios y por Diferencia de Valor. Solo **Crear Cometido Individual** está implementada. "Salir" vuelve al login con `#salir`.

**`crear-cometido-individual.html`** (real: `https://personal.mop.gob.cl/Viatico/FormCreaViatico`) es el paso 1 del formulario real de creación de cometido, el corazón de lo que automatiza el proyecto. Tiene el campo Rut Funcionario y el botón "Buscar Funcionario" (`#rutFuncionario` y `#btnBuscarFuncionario`), que guarda el RUT en `localStorage` (`rrhh_rut_buscado`) y navega a `consulta-datos-funcionario.html`, igual que el sistema real cambia de URL al buscar. El botón "×" (`#btnCerrar`) vuelve a `home.html`.

**`consulta-datos-funcionario.html`** (real: `https://personal.mop.gob.cl/Viatico/ConsultaDatosFuncionario`) es el paso 2, lo que muestra el sistema real tras buscar al funcionario.

*Búsqueda del funcionario*
- No hay backend. Solo "encuentra" un funcionario si el RUT está en `FUNCIONARIOS_MOCK` (`shell.js`), que contiene tres funcionarios ficticios, con RUT de dígito verificador válido: `11111111-1` Juan Andrés Pérez González, `22222222-2` María Isabel Soto Muñoz y `12345678-5` Pedro Antonio Rojas Díaz. El primero es el RUT de ejemplo de la plantilla de carga, así que su fila de ejemplo funciona en la demo.
- `buscarFuncionarioMock()` (en `shell.js`, usada por `crear-cometido-individual.js` y `consulta-datos-funcionario.js`) ignora puntos, guion, mayúsculas y el dígito verificador: "11111111", "11.111.111-1" y "111111111" sirven igual.
- Cualquier otro RUT muestra "Funcionario no encontrado." y no avanza. Si se vuelve a buscar estando ya en `consulta-datos-funcionario.html`, limpia los campos en vez de recargar.

*Campos del formulario*
- Calidad Jurídica, Grado y Centro de Costo.
- Tipo Cometido (select, "NORMAL" por defecto) y Estado Cometido (solo lectura, "PENDIENTE").
- Fecha Inicio y Fecha Término; Objetivo y Considerando (textareas).
- Tipo Objetivo, Tipo Movilización y Región Principal (selects **solo con las opciones confirmadas**: "TRASLADO DE PERSONAL", "FISCAL" y "DE VALPARAISO", porque por ahora el RPA cubre solo cometidos de traslado).
- Región Cometido: 17 checkboxes; se marca "Valparaiso" solo al elegir "DE VALPARAISO" en Región Principal.
- **Atribución**: abre el "Buscador de Atribución", con 15 decretos y resoluciones de ejemplo, filtrable por texto (incluye "N° 2947", confirmado contra captura real).
- **TD5**: "Seleccione TD5" abre el "Buscador de TD5", con una sola opción de ejemplo. Usa el año **2026** y no el 2024 de la captura, porque es la única disponible según Roberto.
- Código Pago, Valor Cometido y N° Proceso SSD. Este último empieza vacío y es un campo de texto editable, igual que en la captura real; se completa a mano con el número que se busca en SSD.

*Líneas presupuestarias*
- Elegir un TD5 rellena Descripción, Año, Saldo, Centro Costo y Controla Saldo, y muestra la **tabla de líneas presupuestarias**: N° Línea, Año, Mes, 100/70/60/50/40/35, Imputación Presupuestaria, Monto y Acción. Tiene una fila editable; el Año se hereda del TD5 y el Mes sale de Fecha Inicio.
- Las columnas 100/70/60/50/40/35 (escala de viático) son editables y recalculan Monto y Valor Cometido en vivo con el `valorDiario` del TD5 (`204 - VIALIDAD`: $66.751 el día completo). Cada tramo es ese valor por su porcentaje, redondeado hacia abajo. La fórmula está confirmada con dos ejemplos de la captura real del flujo SSD a RRHH: 100=4 y 40=1 dan $293.704, y 100=0 y 40=3 dan $80.100, ambos exactos.
- La lupa de "Imputación Presupuestaria" abre "Asignaciones del TD5", con 2 opciones confirmadas contra captura real ("VIATICOS CONTRATA" 21.02.004 y "VIATICOS CODIGO DEL TRABAJO" 21.03.003, con sus saldos). Elegir una rellena el campo con el código.
- El botón eliminar borra la fila y oculta de nuevo la tabla.

*Grabar e imprimir*
- **"Grabar Cometido"** valida campos mínimos, genera un N° de Cometido aleatorio de 7 dígitos y muestra "Se ha creado el Cometido N°... con éxito" (el mismo mensaje de la captura real). Al cerrar la alerta, los 3 botones originales se reemplazan por **"Imprimir Cometido"** (amarillo) y **"Generar Nuevo Cometido"** (recarga la página).
- **"Dias del Cometido"** abre un modal con los días **hábiles** (lunes a viernes) entre Fecha Inicio y Fecha Término, todos premarcados. "Agregar Dias" cuenta los marcados y guarda ese total como "Total Días" de la resolución impresa. "Dias Utilizados" aparecía deshabilitado en la captura real y se dejó igual.
- **"Imprimir Cometido"** genera en el momento, sin backend y con `Blob` y `URL.createObjectURL`, un documento HTML con el formato de la "Resolución Cometido Funcionario" real (VISTOS, CONSIDERANDO, RESUELVO, tabla de líneas presupuestarias, datos del cometido, "ANTICÍPESE HASTA", firmas y N° de Proceso). Lo abre en una pestaña nueva con el título `resolucion_cometido_<N°>.pdf`, para imitar la descarga de PDF de la captura real.

## Datos de ejemplo y privacidad

Las capturas reales mostraban nombres, cargos y RUT de funcionarios reales. Ninguno se reprodujo, salvo el caso de abajo:

- **Usuario**: el "Bienvenido(a)" y el "Usuario" de los encabezados muestran lo que se escribió en el login (`rrhh_mock_user`), nunca un nombre fijo.
- **Firmador**: cargo genérico "Funcionario (mock)"; tabla de expedientes inventada; "JEFE DIRECTO (MOCK)" en los modales Pasos y Bitácora; "[DV-VALPARAISO] JEFE DIRECTO (MOCK)", sin RUT, en `creacion-flujo.html`; "(ejemplo)" en la fila de ejemplo de `bandeja-entrada.html`. Los otros dos firmantes del flujo de ejemplo real tampoco se reprodujeron por nombre.
- **RRHH**: "Imprimir Cometido" usa siempre los datos del mock (el funcionario ficticio buscado y lo escrito en Objetivo y Considerando), no el cometido del funcionario real que mostraba la captura.
- **Funcionarios del mock**: los tres de `FUNCIONARIOS_MOCK` son ficticios. Los RUT tienen dígito verificador válido pero no corresponden a personas del proyecto.
