#!/usr/bin/env node
/**
 * Automatización EP-02: simula la creación completa de un cometido de
 * traslado recorriendo los 3 sistemas legacy en el orden real en que lo
 * hace el funcionario a mano: RRHH (empieza a llenar el cometido, pero deja
 * el N° Proceso SSD en blanco) -> SSD (crea el documento y saca ese N° de
 * Proceso) -> vuelta a la MISMA pestaña de RRHH (completa el N° Proceso,
 * graba e imprime la resolución) -> Firmador (sube esa resolución y crea el
 * flujo de firmas) — contra los mocks estáticos de `legacy-mocks/` (no
 * contra los sistemas reales del MOP, que requieren VPN y credenciales
 * reales).
 *
 * Pensada para desarrollar/probar el flujo de Playwright antes de apuntarlo
 * a los sistemas reales vía VPN (ver n8n-workflows/README.md).
 *
 * Dos modos:
 *   - Sin COMETIDOS_FILE: corre UN cometido con los datos de las variables de
 *     entorno sueltas (modo original, útil para pruebas rápidas).
 *   - Con COMETIDOS_FILE: lee el JSON { filas: [...] } que arma n8n con las
 *     filas YA VALIDADAS por el backend (backend/validar-cometidos.js, a
 *     partir de la plantilla oficial frontend/plantillas/plantilla-cometidos.xlsx)
 *     y corre un cometido POR FILA, uno detrás de otro. Cada fila trae fechas,
 *     diasActividad (días del Considerando), origen/región/movilización con el
 *     texto exacto de las opciones de RRHH, atribución, TD5, porcentaje y monto.
 *     El mock de RRHH solo reconoce los RUT de `FUNCIONARIOS_MOCK` en
 *     `legacy-mocks/rrhh/shell.js` -- cualquier otro RUT hace fallar esa fila
 *     con "Funcionario no encontrado." (no detiene el resto).
 *     Si el monto que calcula RRHH no coincide con el del archivo, o un día de
 *     actividad no aparece en el modal de días, la fila queda como excepción.
 *
 * Contrato con n8n (nodo Execute Command):
 *   - stdout: UNA línea JSON con el resultado.
 *     Modo single: { ok, modo:"single", rut, numeroProceso, numeroCometido,
 *       numeroExpediente, pdf, pasos }.
 *     Modo archivo: { ok, modo:"archivo", archivo, filas: [ { ok, rut, nombre,
 *       numeroProceso, numeroCometido, numeroExpediente, pdf, pasos } |
 *       { ok:false, rut, nombre, error } ] }.
 *   - stderr: log legible para depurar.
 *   - exit code: 0 si TODO pasó (o todas las filas en modo archivo), 1 si algo falló.
 *
 * Variables de entorno (todas opcionales):
 *   MOCKS_BASE_URL   URL base de legacy-mocks. Default "http://legacy-mocks"
 *                    (nombre del servicio Docker, válido corriendo DENTRO del
 *                    contenedor n8n). Si se corre fuera de Docker, usar
 *                    "http://localhost:8090".
 *   COMETIDOS_FILE   ruta al JSON de cometidos (ver arriba). Si se define,
 *                    activa el modo archivo e ignora RUT_FUNCIONARIO /
 *                    FECHA_INICIO / FECHA_TERMINO / LUGAR_COMETIDO.
 *   RUT_FUNCIONARIO  (modo single) default "111111111" (funcionario ficticio;
 *                    el mock reconoce otros dos, ver legacy-mocks/rrhh/shell.js)
 *   FECHA_INICIO / FECHA_TERMINO   (modo single) default "03-08-2026" / "07-08-2026"
 *   LUGAR_COMETIDO   (modo single) default "PETORCA-SAN FELIPE-LOS ANDES"
 *   PDF_DIR          dónde guardar cada resolución impresa. Default "/pdfs"
 *                    (volumen `./n8n-workflows/pdfs:/pdfs` del compose)
 *   CDP_URL          si se define, se conecta a un Chromium ya abierto
 *                    (p.ej. el de noVNC) en vez de lanzar uno propio
 *   HEADLESS         "false" para ver el navegador (solo local o vía CDP)
 *   SLOW_MO          ms de pausa antes de cada acción (solo para grabar/mirar)
 *   SCREENSHOT_DIR   dónde guardar la captura si falla (default: carpeta temporal)
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / PLAYWRIGHT_CHANNEL  igual que el
 *                    resto de los scripts de este proyecto
 *
 * Uso dentro del contenedor n8n:
 *   NODE_PATH=$(npm root -g) node /scripts/cometido-completo.js
 *   COMETIDOS_FILE=/pdfs/cometidos-1.json NODE_PATH=$(npm root -g) node /scripts/cometido-completo.js
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const MOCKS_BASE_URL = (process.env.MOCKS_BASE_URL || "http://legacy-mocks").replace(/\/+$/, "");
const COMETIDOS_FILE = process.env.COMETIDOS_FILE || "";
const PDF_DIR = process.env.PDF_DIR || "/pdfs";
const CDP_URL = process.env.CDP_URL || "";
const HEADLESS = process.env.HEADLESS !== "false";
const SLOW_MO = Number(process.env.SLOW_MO || 0);
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || os.tmpdir();

// --- SITIO_REAL: sitios reales del MOP en vez de legacy-mocks ---------------
// Selectores de RRHH y SSD mapeados a mano (DevTools, vía VPN) el 2026-11-09/10.
// Firmador real: AUN NO MAPEADO (ver abajo, sigue yendo contra el mock).
const SITIO_REAL = process.env.SITIO_REAL === "true";
const RRHH_BASE_URL_REAL = (process.env.RRHH_BASE_URL_REAL || "https://personal.mop.gob.cl").replace(/\/+$/, "");
const SSD_BASE_URL_REAL = (process.env.SSD_BASE_URL_REAL || "http://ssdsec.mop.gov.cl").replace(/\/+$/, "");
const RRHH_USUARIO = process.env.RRHH_USUARIO || "";
const RRHH_CLAVE = process.env.RRHH_CLAVE || "";
// Label visible del "Grupo" de SSD a elegir (si el login real pide uno) y de
// "Firmado/Originado por" dentro del documento -- mismo valor que ya usaba el
// mock para esto ultimo.
const SSD_FIRMADO_POR = process.env.SSD_FIRMADO_POR || "UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION";
const SSD_DESTINATARIO = process.env.SSD_DESTINATARIO || "OFICINA DE PARTES DRV V REGION";
const FIRMADOR_BASE_URL_REAL = (process.env.FIRMADOR_BASE_URL_REAL || "https://firmador.mop.gob.cl").replace(/\/+$/, "");
const FIRMADOR_USUARIO = process.env.FIRMADOR_USUARIO || "";
const FIRMADOR_CLAVE = process.env.FIRMADOR_CLAVE || "";
// Personas a agregar al flujo (normalmente 3: 1 Aprobador + 2 Firmantes,
// confirmado en vivo el 2026-11-11). Formato: "texto a buscar:ROL" separados
// por ";", ej. "HERNAN SAAVEDRA:APROBADOR;LEONARDO RODRIGUEZ:FIRMANTE;LUCIANO
// RETAMALES:FIRMANTE". No tiene un default razonable -- depende de quien
// corresponda en cada region, es una decision de negocio, no algo que se
// pueda adivinar.
const FIRMADOR_PERSONAS = (process.env.FIRMADOR_PERSONAS || "")
  .split(";")
  .map((par) => par.trim())
  .filter(Boolean)
  .map((par) => {
    const [responsable, rol] = par.split(":").map((x) => x.trim());
    return { responsable, rol: rol || "FIRMANTE" };
  });
const SSD_USUARIO = process.env.SSD_USUARIO || "";
const SSD_CLAVE = process.env.SSD_CLAVE || "";
// Traba de seguridad: sin esto en "true", el script llena todo pero NUNCA
// hace clic en los botones que graban de verdad (ni en RRHH ni en SSD) --
// pensado para poder probar el llenado contra el sitio real sin crear
// cometidos/documentos reales por accidente.
const SITIO_REAL_CONFIRMAR = process.env.SITIO_REAL_CONFIRMAR === "true";
// Traba APARTE para el ultimo paso de Firmador (confirmar el flujo): a
// diferencia de grabar en RRHH/SSD (que solo deja un registro para dar de
// baja despues), confirmar el flujo en Firmador NOTIFICA DE VERDAD a
// personas reales (Aprobador/Firmante) -- por eso necesita su propio
// interruptor, independiente de SITIO_REAL_CONFIRMAR, para poder probar
// RRHH+SSD reales sin arriesgarse a disparar esto por accidente.
const FIRMADOR_CONFIRMAR = process.env.FIRMADOR_CONFIRMAR === "true";

const log = (msg) => console.error(`[cometido-completo] ${msg}`);

// Los diálogos nativos (alert/confirm) bloquean el hilo de JS de la página
// mientras están abiertos. Un `page.on("dialog")` global los acepta en
// cuanto aparecen; usar `Promise.all([page.waitForEvent("dialog"), click()])`
// en su lugar deja el click() colgado esperando que la página "se asiente"
// -- algo que no puede pasar con un alert nativo bloqueándola (reproducido
// y confirmado durante el desarrollo de este script).
function wireDialogs(page) {
  const alerts = [];
  page.on("dialog", async (dialog) => {
    alerts.push(dialog.message());
    await dialog.accept();
  });
  return alerts;
}

async function clickYEsperarAlerta(locator, alerts, { timeout = 5000 } = {}) {
  const antes = alerts.length;
  await locator.click();
  const inicio = Date.now();
  while (alerts.length === antes) {
    if (Date.now() - inicio > timeout) {
      throw new Error("No apareció ninguna alerta tras el click (timeout).");
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return alerts[alerts.length - 1];
}

async function abrirNavegador() {
  if (CDP_URL) {
    log(`Conectando por CDP a ${CDP_URL}`);
    const browser = await chromium.connectOverCDP(CDP_URL, { slowMo: SLOW_MO });
    const context = browser.contexts()[0] || (await browser.newContext());
    return { browser, context };
  }

  const launchOptions = {
    headless: HEADLESS,
    slowMo: SLOW_MO,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  if (process.env.PLAYWRIGHT_CHANNEL) {
    launchOptions.channel = process.env.PLAYWRIGHT_CHANNEL;
  }
  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext();
  return { browser, context };
}

// --- Archivo de cometidos (JSON validado por el backend) ---------------------

function leerCometidos(filePath) {
  const { filas } = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(filas)) throw new Error(`${filePath} no trae "filas"`);
  return filas;
}

// "133.502" / "$ 133.502" -> 133502
function aEntero(texto) {
  return Number(String(texto).replace(/[^\d]/g, "")) || 0;
}

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "06-11-2030" (formato de la fila validada) -> "2030-11-06" (formato que
// pide <input type="date"> en el formulario real de RRHH).
function aFechaISO(ddmmaaaa) {
  const [d, m, a] = ddmmaaaa.split("-");
  return `${a}-${m}-${d}`;
}

// El RUT de la fila viene normalizado como "11111111-1" (con DV); el campo
// real de RRHH pide el RUT "sin digito" (sin el DV).
function rutSinDv(rut) {
  return rut.split("-")[0];
}

// Checkbox real de "Región Cometido": id = "cheregion" + nombre de la region
// sin tildes/espacios, salvo dos casos especiales (confirmado en vivo el
// 2026-11-09 contra personal.mop.gob.cl).
function idRegionCometido(nombreRegion) {
  const ESPECIALES = { metropolitana: "rm", nivelcentral: "nc" };
  const clave = nombreRegion
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  return `cheregion${ESPECIALES[clave] || clave}`;
}

// --- 1. SSD: crear el documento y obtener el N° de Proceso -----------------

async function crearDocumentoSsd(context, materia, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alerts = wireDialogs(page);

  paso("SSD: login");
  await page.goto(`${MOCKS_BASE_URL}/ssd/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator("#txtUsuario").fill("automatizacion.ep02");
  await page.locator("#txtPassword").fill("mock");
  await page.locator("#btnAceptar").click();

  paso("SSD: seleccionar grupo (Unidad de RRHH y Administración)");
  await page.waitForURL(/seleccion-grupo\.html/);
  await page.selectOption("#selGrupo", "rrhh");
  await page.waitForURL(/home\.html/);

  paso("SSD: abrir Entrada > Crear Nuevos Documentos");
  await page.locator("#entradaToggle").click();
  await page.locator("#entradaDropdown.open").waitFor();
  await page.locator('a[href="crear-documento.html"]').click();
  await page.waitForURL(/crear-documento\.html/);

  paso("SSD: completar formulario del documento");
  await page.locator("#firmadoPor").click();
  await page.locator("#firmadoPorList.open").waitFor();
  await page
    .locator('#firmadoPorList div[data-valor="UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION"]')
    .click();

  await page.locator("#destinatario").click();
  await page.locator("#destinatarioList.open").waitFor();
  await page.locator('#destinatarioList div[data-valor="OFICINA DE PARTES DRV V REGION"]').click();

  await page.locator("#tipoDocto").selectOption("RESOLUCIÓN COMETIDO DE SERVICIO");
  await page.locator("#materia").fill(materia);

  await page.locator("#enviadoA").click();
  await page.locator("#enviadoAList.open").waitFor();
  await page.locator('#enviadoAList div[data-valor="OFICINA DE PARTES DRV V REGION"]').click();

  paso("SSD: grabar y capturar N° de Proceso");
  const mensaje = await clickYEsperarAlerta(page.locator("#btnGrabar"), alerts);

  const match = /El Numero de Proceso es:(\d+)/.exec(mensaje);
  if (!match) throw new Error(`No se pudo leer el N° de Proceso del mensaje: "${mensaje}"`);

  await page.close();
  return match[1];
}

// --- 1b. SSD REAL: idem, contra ssdsec.mop.gov.cl ---------------------------
//
// Mapeado en vivo el 2026-11-10/13 (ver memoria "ep02_mapeo_sitio_real").
// Login real confirmado el 2026-11-13 en `${SSD_BASE_URL_REAL}/` (formulario
// name="FrmLogin"): `#txtUsuario` no existe, es `input[name="txtUsuario"]`,
// clave `input[name="txtPass"]`, boton `input[name="BtnEnviarRut"]`
// (`value="Aceptar"`, no es submit nativo, usa `onclick="irpagina(...)"`).
//
// Es una pagina de <frameset> clasica (sin SPA): el menu vive en el frame
// "frmMenu" y el contenido en "frmMain". No se inspeccionaron los links del
// menu (Salidas > Enviar Nuevos Documentos) con DevTools -- en su lugar se
// navega DIRECTO a la pagina real del formulario, cuyo nombre se descubrio
// en un campo oculto del propio formulario (`HTxtPagina` = "Salida_no_Respuesta.asp").
// TODO: confirmar que esta ruta directa funciona igual que entrar por el menu.
async function crearDocumentoSsdReal(context, materia, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  paso("SSD real: login");
  await page.goto(SSD_BASE_URL_REAL, { waitUntil: "domcontentloaded" });
  await page.locator('input[name="txtUsuario"]').fill(SSD_USUARIO);
  await page.locator('input[name="txtPass"]').fill(SSD_CLAVE);
  await page.locator('input[name="BtnEnviarRut"]').click();

  paso('SSD real: confirmar Grupo (se deja el que sale por defecto) e ingresar al menú principal');
  await page.waitForURL(/inicio\.asp/i, { timeout: 15000 }).catch(() => {});
  await page.locator('input[name="Aceptar"]').click();
  await page.waitForURL(/frameset_sec\.asp/i, { timeout: 15000 }).catch(() => {});

  paso("SSD real: ir directo al formulario de Enviar Nuevos Documentos");
  const frame = page.frame({ name: "frmMain" });
  if (!frame) throw new Error('SSD real: no se encontro el frame "frmMain" (¿la pagina pidio login?)');
  await frame.goto(`${SSD_BASE_URL_REAL}/Salida_no_Respuesta.asp`, { waitUntil: "domcontentloaded" }).catch(() => {});
  // Si la navegacion directa del frame no funciona en este sitio, queda
  // disponible como respaldo clickear el menu real: frmMenu > "Salidas" >
  // "Enviar Nuevos Documentos" (hay que inspeccionar esos links primero).

  paso('SSD real: confirmar que el radio quede en "A Trámite" (viene marcado por defecto)');
  const radioTramite = frame.locator('input[name="RdbDoc"][value="T"]');
  if (!(await radioTramite.isChecked())) await radioTramite.check();

  paso(`SSD real: Firmado/Originado por = "${SSD_FIRMADO_POR}"`);
  await elegirDesdePopupSsd(context, frame, 'input[name="TxtOriginado_Des"]', SSD_FIRMADO_POR);

  paso(`SSD real: Destinatario = "${SSD_DESTINATARIO}"`);
  await elegirDesdePopupSsd(context, frame, 'input[name="TxtDestinatario_Des"]', SSD_DESTINATARIO);

  paso('SSD real: Tipo Documento = "RESOLUCIÓN COMETIDO DE SERVICIO" (esto recarga la pagina sola, es normal)');
  await frame.locator('select[name="Cbo_TipoDocto"]').selectOption({ label: "RESOLUCIÓN COMETIDO DE SERVICIO" });
  await page.waitForLoadState("domcontentloaded");

  paso(`SSD real: Materia = "${materia}"`);
  await frame.locator('input[name="TxtDescripcion"]').fill(materia);

  if (!SITIO_REAL_CONFIRMAR) {
    paso("SSD real: SITIO_REAL_CONFIRMAR no esta activo -- NO se graba, se corta aqui a proposito");
    await page.close();
    throw new Error(
      "SSD real: formulario llenado pero no grabado (SITIO_REAL_CONFIRMAR!=true). " +
        "Revisar a mano en el monitor antes de activar la grabacion real."
    );
  }

  paso("SSD real: grabar y capturar N° de Proceso (TODO: confirmar que el mensaje es un alert() nativo como en el mock)");
  const alerts = wireDialogs(page);
  const mensaje = await clickYEsperarAlerta(frame.locator('input[name="Grabar"]'), alerts);
  const match = /El Numero de Proceso es:(\d+)/.exec(mensaje);
  if (!match) throw new Error(`SSD real: no se pudo leer el N° de Proceso del mensaje: "${mensaje}"`);

  await page.close();
  return match[1];
}

// Los campos "Firmado/Originado por" y "Destinatario" del SSD real no son
// texto libre: al escribir y presionar Enter abren una ventana emergente
// (seleccion_origenes_destinos.asp) que hay que buscar y clickear -- mapeado
// en vivo el 2026-11-10.
async function elegirDesdePopupSsd(context, frame, selectorInput, textoABuscar) {
  const input = frame.locator(selectorInput);
  await input.fill(textoABuscar);
  const [popup] = await Promise.all([context.waitForEvent("page"), input.press("Enter")]);
  await popup.waitForLoadState();
  await popup.locator(`td:text-is("${textoABuscar}")`).first().click();
  await popup.waitForEvent("close", { timeout: 3000 }).catch(() => {});
}

// --- 2. RRHH: llenar y grabar el cometido, imprimir la resolución ----------
//
// Orden real (indicado por Roberto, así trabaja el funcionario a mano):
// primero se empieza a llenar el cometido en RRHH, y recién ahí se va a
// buscar/crear el documento en SSD para sacar el N° de Proceso -- NO al
// revés. Por eso esto queda partido en dos funciones: `iniciarCometidoRrhh`
// llena todo MENOS el N° Proceso SSD y deja la pestaña de RRHH abierta (sin
// navegar a otro lado, para no perder lo ya tipeado); después se crea el
// documento en SSD; y `terminarCometidoRrhh` retoma esa misma pestaña para
// completar el N° Proceso, grabar e imprimir.

async function iniciarCometidoRrhh(context, fila, paso) {
  const { rut, fechaInicio, fechaTermino } = fila;
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alerts = wireDialogs(page);

  paso("RRHH: login");
  await page.goto(`${MOCKS_BASE_URL}/rrhh/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator("#usuario").fill("automatizacion.ep02");
  await page.locator("#password").fill("mock");
  await page.locator("#btnIniciarSesion").click();

  paso(`RRHH: buscar funcionario (RUT ${rut})`);
  await page.waitForURL(/home\.html/);
  await page.goto(`${MOCKS_BASE_URL}/rrhh/crear-cometido-individual.html`);
  await page.locator("#rutFuncionario").fill(rut);

  const alertasPrevias = alerts.length;
  await page.locator("#btnBuscarFuncionario").click();
  const avanzo = await Promise.race([
    page
      .waitForURL(/consulta-datos-funcionario\.html/, { timeout: 5000 })
      .then(() => true)
      .catch(() => false),
  ]);
  if (!avanzo) {
    const mensaje = alerts.length > alertasPrevias ? alerts[alerts.length - 1] : "(sin alerta)";
    throw new Error(`RRHH no reconoció el RUT ${rut}: "${mensaje}"`);
  }

  paso("RRHH: completar fechas, objetivo, considerando y lugar del cometido");
  await page.locator("#fechaInicio").fill(fechaInicio);
  await page.locator("#fechaTermino").fill(fechaTermino);
  await page.locator("#objetivo").fill(fila.motivo.toUpperCase());
  await page.locator("#considerando").fill(fila.considerando);
  await page.locator("#lugarCometido").fill(fila.destino);
  await page.selectOption("#tipoObjetivo", "TRASLADO DE PERSONAL");
  await page.selectOption("#tipoMovilizacion", { label: fila.movilizacion.rrhh });
  await page.selectOption("#regionPrincipal", { label: fila.origen.rrhhPrincipal });

  paso(`RRHH: marcar Región Cometido (${fila.region.rrhhCasilla})`);
  await page
    .locator(".region-checks label")
    .filter({ hasText: new RegExp(`^\\s*${escaparRegex(fila.region.rrhhCasilla)}\\s*$`) })
    .locator("input")
    .check();

  paso(`RRHH: elegir Atribución (N° ${fila.atribucion.numero})`);
  await page.locator("#btnBuscarAtribucion").click();
  await page.locator("#modalAtribucion:not(.hidden)").waitFor();
  await page.locator("#buscarAtribucionInput").fill(fila.atribucion.numero);
  await page.waitForTimeout(150);
  const atribucion = page.locator("#atribucionResultados tr").filter({ hasText: fila.atribucion.numero });
  if ((await atribucion.count()) === 0) throw new Error(`RRHH no tiene la atribución N° ${fila.atribucion.numero}`);
  await atribucion.first().locator(".select-btn").click();

  paso(`RRHH: elegir TD5 ${fila.td5.numero} y su Imputación Presupuestaria`);
  await page.locator("#btnBuscarTd5").click();
  await page.locator("#modalTd5:not(.hidden)").waitFor();
  await page.locator("#buscarTd5Input").fill(fila.td5.numero);
  await page.waitForTimeout(150);
  const td5 = page.locator("#td5Resultados tr").filter({ hasText: fila.td5.numero });
  if ((await td5.count()) === 0) throw new Error(`RRHH no tiene el TD5 ${fila.td5.numero}`);
  await td5.first().locator(".select-btn").click();

  await page.locator("#btnBuscarImputacion").click();
  await page.locator("#modalAsignacionesTd5:not(.hidden)").waitFor();
  await page.locator("#asignacionesTd5Resultados .select-btn").first().click();

  paso(`RRHH: línea presupuestaria ${fila.dias} día(s) al ${fila.porcentaje}% y verificar el monto`);
  const porcentajes = page.locator("#lineasBody .pct-input");
  for (let i = 0; i < (await porcentajes.count()); i++) await porcentajes.nth(i).fill("");
  await page.locator(`#lineasBody .pct-input[data-pct="${fila.porcentaje}"]`).fill(String(fila.dias));
  const montoRrhh = aEntero(await page.locator("#valorCometido").inputValue());
  if (montoRrhh !== fila.monto) {
    throw new Error(`El monto que calcula RRHH (${montoRrhh}) no coincide con el del archivo (${fila.monto})`);
  }

  paso("RRHH: datos listos salvo N° Proceso SSD -- se deja la pestaña abierta y se va a SSD");
  return { page, alerts, fechaInicio, fechaTermino, diasActividad: fila.diasActividad };
}

async function terminarCometidoRrhh(page, alerts, numeroProceso, { diasActividad }, paso) {
  paso(`RRHH: de vuelta en la pestaña abierta, completar N° Proceso SSD (${numeroProceso})`);
  await page.locator("#procesoSsd").fill(numeroProceso);

  paso(`RRHH: marcar los días con actividad (${diasActividad.join(", ")})`);
  await page.locator("#btnDiasCometido").click();
  await page.locator("#modalDiasCometido:not(.hidden)").waitFor();
  const filasDias = page.locator("#diasResultados tr");
  const enModal = new Set();
  for (let i = 0; i < (await filasDias.count()); i++) {
    const filaDia = filasDias.nth(i);
    const fecha = (await filaDia.locator("td").nth(1).innerText()).trim();
    enModal.add(fecha);
    await filaDia.locator(".dia-check").setChecked(diasActividad.includes(fecha));
  }
  const faltantes = diasActividad.filter((d) => !enModal.has(d));
  if (faltantes.length) {
    // El modal de RRHH solo lista días hábiles entre Fecha Inicio y Término.
    throw new Error(`RRHH no permite marcar ${faltantes.join(", ")} (¿fin de semana?) -- revisar el Considerando`);
  }
  await clickYEsperarAlerta(page.locator("#btnAgregarDias"), alerts);

  paso("RRHH: grabar cometido y capturar N° de Cometido");
  const mensajeGrabar = await clickYEsperarAlerta(page.locator("#btnGrabarCometido"), alerts);

  const matchCometido = /N°(\d+)/.exec(mensajeGrabar);
  if (!matchCometido) throw new Error(`No se pudo leer el N° de Cometido del mensaje: "${mensajeGrabar}"`);
  const numeroCometido = matchCometido[1];

  paso("RRHH: imprimir cometido y guardar el PDF de la resolución");
  const [popup] = await Promise.all([
    page.context().waitForEvent("page"),
    page.locator("#btnImprimirCometido").click(),
  ]);
  await popup.waitForLoadState();

  fs.mkdirSync(PDF_DIR, { recursive: true });
  let pdfPath = path.join(PDF_DIR, `resolucion_cometido_${numeroCometido}.pdf`);
  try {
    // page.pdf() solo funciona en Chromium headless -- si se corre con
    // HEADLESS=false o vía CDP (noVNC) para mirar la automatización, cae a
    // guardar el HTML tal cual (el input de Firmador no valida el MIME real).
    await popup.pdf({ path: pdfPath, format: "A4" });
  } catch (err) {
    log(`popup.pdf() falló (¿no headless?), se guarda como HTML en su lugar: ${err.message.split("\n")[0]}`);
    pdfPath = path.join(PDF_DIR, `resolucion_cometido_${numeroCometido}.html`);
    fs.writeFileSync(pdfPath, await popup.content());
  }
  await popup.close();

  const nombreFuncionario = await page.locator("#nombreFuncionario").inputValue();

  await page.close();
  return { numeroCometido, pdfPath, nombreFuncionario };
}

// --- 2b. RRHH REAL: idem, contra personal.mop.gob.cl ------------------------
//
// Mapeado en vivo el 2026-11-09 (formulario completo, modales de Atribución/
// TD5/Imputación/Días) -- ver memoria "ep02_mapeo_sitio_real". Huecos sin
// confirmar, marcados abajo con TODO: (1) que pasa justo despues de hacer
// clic en "Grabar Cometido" (N° de Cometido, boton de imprimir) -- nunca se
// probo en vivo a proposito, para no crear un cometido real durante el
// mapeo; (2) el selector exacto del boton de busqueda de "Imputación
// Presupuestaria" (se infiere por posicion de columna, la fila se arma con
// JS y no se inspecciono su HTML puntual).

async function iniciarCometidoRrhhReal(context, fila, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const alerts = wireDialogs(page);

  paso("RRHH real: login");
  await page.goto(RRHH_BASE_URL_REAL, { waitUntil: "domcontentloaded" });
  await page.locator("#iduser").fill(RRHH_USUARIO);
  await page.locator("#idpassword").fill(RRHH_CLAVE);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/home|inicio/i, { timeout: 15000 }).catch(() => {});

  paso(`RRHH real: buscar funcionario (RUT ${fila.rut})`);
  await page.goto(`${RRHH_BASE_URL_REAL}/Viatico/FormCreaViatico`, { waitUntil: "domcontentloaded" });
  await page.locator("#txtRut").fill(rutSinDv(fila.rut));
  await Promise.all([
    page.waitForURL(/ConsultaDatosFuncionario/i, { timeout: 15000 }).catch(() => {}),
    page.locator("#btnBuscarUsuario").click(),
  ]);
  const nombreFuncionario = (await page.locator("#txtNombre").inputValue()).trim();
  if (!nombreFuncionario) throw new Error(`RRHH real no reconoció el RUT ${fila.rut}`);

  paso("RRHH real: completar fechas, objetivo, considerando, lugar, tipo objetivo/movilización y región");
  await page.locator("#txtFechaInicio").fill(aFechaISO(fila.fechaInicio));
  await page.locator("#txtFechaTermino").fill(aFechaISO(fila.fechaTermino));
  await page.locator("#txtObjetivo").fill(fila.motivo.toUpperCase());
  await page.locator("#txtConsiderando").fill(fila.considerando);
  await page.selectOption("#ddlTipoObjetivo", { label: "TRASLADO DE PERSONAL" });
  await page.selectOption("#ddlTipoMovilizacion", { label: fila.movilizacion.rrhh });
  await page.locator("#txtLugar").fill(fila.destino);
  await page.selectOption("#ddlRegion", { label: fila.origen.rrhhPrincipal });

  paso(`RRHH real: marcar Región Cometido (${fila.region.rrhhCasilla})`);
  await page.locator(`#${idRegionCometido(fila.region.rrhhCasilla)}`).check();

  paso(`RRHH real: elegir Atribución ("${fila.atribucion.descripcion.trim()}")`);
  await page.locator("#btnModalConfiere").click();
  await page.locator("#modal_confiere.show").waitFor();
  await page.waitForTimeout(500); // la tabla se llena via JS al abrir, no es instantaneo
  const filaAtribucion = page
    .locator("#resultado_confiere tr")
    .filter({ hasText: fila.atribucion.descripcion.trim() });
  if ((await filaAtribucion.count()) === 0) {
    throw new Error(`RRHH real no tiene la atribución "${fila.atribucion.descripcion.trim()}"`);
  }
  await filaAtribucion.first().locator("button").click();
  await page.locator("#modal_confiere.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  paso(`RRHH real: elegir TD5 ${fila.td5.numero}`);
  await page.locator("#btnModalTd5").click();
  await page.locator("#modal_td5.show").waitFor();
  await page.waitForTimeout(500);
  const filaTd5 = page.locator("#resultado_td tr").filter({ hasText: fila.td5.numero });
  if ((await filaTd5.count()) === 0) throw new Error(`RRHH real no tiene el TD5 ${fila.td5.numero}`);
  await filaTd5.first().locator("button").click();
  await page.locator("#modal_td5.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  paso("RRHH real: elegir Imputación Presupuestaria (Asignación del TD5)");
  // TODO: selector del boton de busqueda inferido por posicion de columna
  // (la 10a: N° Linea/Año/Mes/100/70/60/50/40/35/Imputación Presupuestaria/
  // Monto/Accion) -- confirmar con DevTools si esto falla.
  const filaLinea = page.locator("#resultado_td5 tr").first();
  await filaLinea.waitFor({ timeout: 10000 });
  await filaLinea.locator("td").nth(9).locator("button, input[type=button]").click();
  await page.locator("#modal_asignaciones.show").waitFor({ timeout: 5000 }).catch(() => {});
  const calidad = (await page.locator("#txtCalidad").inputValue()).trim().toUpperCase();
  let filaAsignacion = page.locator("#resultado_asignacion tr").filter({ hasText: `VIATICOS ${calidad}` });
  if ((await filaAsignacion.count()) === 0) {
    log(`RRHH real: no se encontró una asignación "VIATICOS ${calidad}", se usa la primera disponible`);
    filaAsignacion = page.locator("#resultado_asignacion tr").first();
  } else {
    filaAsignacion = filaAsignacion.first();
  }
  await filaAsignacion.locator("button").click();
  await page.locator("#modal_asignaciones.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  paso("RRHH real: verificar el monto calculado");
  const montoRrhh = aEntero(await page.locator("#txtValorViatico").inputValue());
  if (montoRrhh !== fila.monto) {
    throw new Error(`El monto que calcula RRHH real (${montoRrhh}) no coincide con el del archivo (${fila.monto})`);
  }

  paso("RRHH real: datos listos salvo N° Proceso SSD -- se deja la pestaña abierta y se va a SSD");
  return { page, alerts, diasActividad: fila.diasActividad, nombreFuncionario };
}

async function terminarCometidoRrhhReal(page, alerts, numeroProceso, { diasActividad, nombreFuncionario }, paso) {
  paso(`RRHH real: completar N° Proceso SSD (${numeroProceso})`);
  await page.locator("#txtNumeroProceso").fill(numeroProceso);

  paso(`RRHH real: marcar los días con actividad (${diasActividad.join(", ")})`);
  await page.locator("#btnCalendarioViatico").click();
  await page.locator("#modal_calendario.show").waitFor();
  const filasDias = page.locator("#resultado_calendario tr");
  await filasDias.first().waitFor({ timeout: 10000 });
  const enModal = new Set();
  for (let i = 0; i < (await filasDias.count()); i++) {
    const filaDia = filasDias.nth(i);
    const fecha = (await filaDia.locator("td").nth(1).innerText()).trim();
    enModal.add(fecha);
    await filaDia.locator('input[type="checkbox"]').setChecked(diasActividad.includes(fecha));
  }
  const faltantes = diasActividad.filter((d) => !enModal.has(d));
  if (faltantes.length) {
    throw new Error(`RRHH real no permite marcar ${faltantes.join(", ")} (¿fin de semana?) -- revisar el Considerando`);
  }
  await page.locator("#btnGrabaCalendario").click();
  await page.locator("#modal_calendario.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  if (!SITIO_REAL_CONFIRMAR) {
    paso("RRHH real: SITIO_REAL_CONFIRMAR no está activo -- NO se graba, se corta aquí a propósito");
    await page.close();
    throw new Error(
      "RRHH real: formulario llenado pero no grabado (SITIO_REAL_CONFIRMAR!=true). " +
        "Revisar a mano en el monitor antes de activar la grabación real."
    );
  }

  // Confirmado en vivo el 2026-11-12: NO es un alert() nativo como el mock --
  // es un modal propio de la pagina, id="mensajeModal" (reutilizado para
  // otros avisos de exito tambien), con el texto en ".modal-body" y el boton
  // "Cerrar" en ".modal-footer".
  paso("RRHH real: grabar cometido y capturar N° de Cometido");
  await page.locator("#btnGrabarViatico").click();
  await page.locator("#mensajeModal.show").waitFor({ timeout: 10000 });
  const mensajeGrabar = (await page.locator("#mensajeModal .modal-body").innerText()).trim();
  await page.locator("#mensajeModal .modal-footer button").click();

  const matchCometido = /N°(\d+)/.exec(mensajeGrabar);
  if (!matchCometido) throw new Error(`No se pudo leer el N° de Cometido del mensaje: "${mensajeGrabar}"`);
  const numeroCometido = matchCometido[1];

  // Confirmado en vivo: "Imprimir Cometido" descarga el PDF directo (sin
  // ventana emergente como en el mock).
  paso("RRHH real: imprimir cometido y guardar el PDF de la resolución");
  fs.mkdirSync(PDF_DIR, { recursive: true });
  const pdfPath = path.join(PDF_DIR, `resolucion_cometido_${numeroCometido}.pdf`);
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#btnImprimirViatico").click(),
  ]);
  await descarga.saveAs(pdfPath);

  await page.close();
  return { numeroCometido, pdfPath, nombreFuncionario };
}

// --- 3. Firmador: subir la resolución y crear el flujo de firmas -----------

async function crearFlujoFirmador(context, numeroProceso, pdfPath, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alerts = wireDialogs(page);

  paso("Firmador: login");
  await page.goto(`${MOCKS_BASE_URL}/firmador/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator("#inp_usr").fill("automatizacion.ep02");
  await page.locator("#inp_pass").fill("mock");
  await page.locator("#btnLogin").click();
  await page.waitForURL(/home\.html/);

  paso(`Firmador: buscar N° de Proceso (${numeroProceso}) en Enviar Documento a Flujo`);
  await page.goto(`${MOCKS_BASE_URL}/firmador/creacion-flujo.html`);
  await page.locator("#nroProceso").fill(numeroProceso);
  await page.locator("#btnBuscarProceso").click();

  const materiaEncontrada = await page.locator("#materiaFlujo").inputValue();
  if (!materiaEncontrada) {
    throw new Error(`Firmador no encontró el documento SSD con N° de Proceso ${numeroProceso}`);
  }

  paso("Firmador: subir el PDF de la resolución");
  await page.locator("#archivoFlujo").setInputFiles(pdfPath);

  paso("Firmador: agregar responsable de paso (firmante)");
  await page.locator("#direccionRegion").selectOption("dv-valparaiso");
  await page.locator("#responsablePaso").selectOption("jefe-directo-mock");
  await page.locator("#rolResponsable").selectOption("FIRMANTE");
  await page.locator("#btnAgregarPersona").click();

  paso("Firmador: crear flujo y numerar en Oficina de Partes");
  await page.locator("#btnCrearFlujo").click();
  await page.locator("#modalConfirmarFlujo:not(.hidden)").waitFor();
  await page.locator("#regionOpv").selectOption("valparaiso");

  const mensaje = await clickYEsperarAlerta(page.locator("#btnConfirmarCrearFlujo"), alerts);
  await page.waitForURL(/bandeja-entrada\.html/);

  const matchExpediente = /Expediente:\s*(\d+)/.exec(mensaje);
  if (!matchExpediente) throw new Error(`No se pudo leer el N° de Expediente del mensaje: "${mensaje}"`);
  const numeroExpediente = matchExpediente[1];

  paso("Firmador: verificar que el expediente aparece en Bandeja Entrada");
  await page.locator(`#bandejaEntradaBody tr[data-expediente="${numeroExpediente}"]`).waitFor();

  await page.close();
  return numeroExpediente;
}

// --- 3b. Firmador REAL: idem, contra firmador.mop.gob.cl --------------------
//
// Mapeado en vivo el 2026-11-11 (ver memoria "ep02_mapeo_sitio_real"). El
// formulario real es bastante distinto al que asumía el mock: no hay
// "Materia" de texto libre -- se busca por N° de Proceso SSD y la Materia/
// Tipo Documento SSD/Destino se traen solos (de solo lectura, para verificar)
// desde el mismo documento que se creo en SSD.
//
// TODO sin confirmar (a proposito, para no notificar de verdad a 3 personas
// reales durante el mapeo): que pasa tras hacer clic en el boton de
// confirmacion final del modal (#btnConfCreaFlujo) -- no se sabe si alerta
// con el N° de Expediente como el mock, si redirige a una bandeja, etc.
async function crearFlujoFirmadorReal(context, numeroProceso, pdfPath, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  paso("Firmador real: login");
  await page.goto(FIRMADOR_BASE_URL_REAL, { waitUntil: "domcontentloaded" });
  await page.locator("#inp_usr").fill(FIRMADOR_USUARIO);
  await page.locator("#inp_pass").fill(FIRMADOR_CLAVE);
  await page.locator("#btnLogin").click();
  await page.waitForURL(/Base\/inicio/i, { timeout: 15000 }).catch(() => {});

  paso(`Firmador real: buscar N° de Proceso (${numeroProceso}) en Enviar Documento a Flujo`);
  await page.goto(`${FIRMADOR_BASE_URL_REAL}/Flujo/Creacion_Flujo`, { waitUntil: "domcontentloaded" });
  await page.selectOption("#ddl_TipoDocumento", { label: "RESOLUCIÓN DE COMETIDO (OPV)" });
  await page.locator("#inp_nroproceso").fill(numeroProceso);
  await page.locator("#btnBussd").click();

  const materiaEncontrada = await page.locator("#inp_materia").inputValue();
  if (!materiaEncontrada) {
    throw new Error(`Firmador real no encontró el documento SSD con N° de Proceso ${numeroProceso}`);
  }

  paso("Firmador real: Nombre Flujo / Descripción Flujo (= Materia del documento SSD)");
  await page.locator("#inp_nombreflujo").fill(materiaEncontrada.slice(0, 80));
  await page.locator("#inp_descripcionflujo").fill(materiaEncontrada.slice(0, 180));

  paso("Firmador real: subir el PDF de la resolución");
  await page.locator('input[type="file"][name="qqfile"]').setInputFiles(pdfPath);
  await page.waitForTimeout(500); // el widget (Fine Uploader) tarda un poco en mostrar el archivo adjuntado

  if (FIRMADOR_PERSONAS.length === 0) {
    throw new Error("Firmador real: falta FIRMADOR_PERSONAS (a quienes asignarles el paso) -- es una decisión de negocio, no tiene default.");
  }
  for (const { responsable, rol } of FIRMADOR_PERSONAS) {
    paso(`Firmador real: agregar responsable de paso ("${responsable}", rol ${rol})`);
    // "Responsable de paso" es un combobox de busqueda (libreria "selectize"),
    // no un <select> comun -- se escribe en el input visible y se elige la
    // sugerencia. TODO: el selector de la sugerencia se infiere por la
    // convencion de esa libreria (".selectize-dropdown-content .option"), no
    // se confirmo con DevTools -- revisar si falla.
    await page.locator('input[placeholder="Seleccione Responsable..."]').fill(responsable);
    await page.locator(".selectize-dropdown-content .option").first().waitFor({ timeout: 5000 });
    await page.locator(".selectize-dropdown-content .option").first().click();
    await page.selectOption("#ddl_Rol", { label: rol });
    await page.locator("#btnAgregarPersona").click();
    await page.waitForTimeout(300); // dar tiempo a que se agregue a la tabla antes de la siguiente persona
  }

  paso("Firmador real: abrir modal de confirmación y fijar Oficina de Partes = Valparaíso / Resoluciones RCF Valparaíso");
  // "Servicio Oficina Partes" se deja con su valor por defecto (confirmado
  // con Roberto el 2026-11-11, no se toca).
  await page.locator("#btnCrearFlujo").click();
  await page.selectOption("#ddl_OficinaPartes_reg", { label: "VALPARAISO" });
  await page.selectOption("#ddl_OficinaPartes_nom", { label: "Resoluciones RCF Valparaíso" });

  if (!FIRMADOR_CONFIRMAR) {
    paso("Firmador real: FIRMADOR_CONFIRMAR no está activo -- NO se crea el flujo, se corta aquí a propósito");
    await page.locator('.modal.show button:has-text("Cerrar")').click().catch(() => {});
    await page.close();
    throw new Error(
      "Firmador real: formulario llenado pero el flujo no se creó (FIRMADOR_CONFIRMAR!=true). " +
        "OJO: confirmar el flujo de verdad notifica a personas reales (Aprobador/Firmante) -- es un " +
        "interruptor aparte de SITIO_REAL_CONFIRMAR a propósito."
    );
  }

  // TODO: no se probó en vivo qué pasa después de este clic (¿alert() con el
  // N° de Expediente? ¿redirige a una bandeja?) -- a propósito, para no
  // notificar a 3 personas reales durante el mapeo.
  paso("Firmador real: confirmar creación del flujo (comportamiento posterior SIN CONFIRMAR, ver TODO arriba)");
  await page.locator("#btnConfCreaFlujo").click();
  throw new Error(
    "Firmador real: se confirmó la creación del flujo, pero capturar el N° de Expediente no está " +
      "implementado todavía (falta inspeccionar qué pasa en pantalla después de confirmar)."
  );
}

// --- orquestación de un cometido (una fila) ---------------------------------

async function procesarCometido(context, fila) {
  const pasos = [];
  const paso = (nombre) => {
    pasos.push(nombre);
    log(`[${fila.rut}] ${nombre}`);
  };

  const materia = `COMETIDO DE SERVICIO ${fila.motivo || "TRASLADO"} ${fila.rut} ${fila.fechaInicio} AL ${fila.fechaTermino}`.toUpperCase();

  // Orden real: se empieza en RRHH, se deja esa pestaña abierta a medio
  // llenar, se va a SSD a sacar el N° de Proceso, y se vuelve a la MISMA
  // pestaña de RRHH para terminar -- no al revés.
  if (SITIO_REAL) {
    // crearFlujoFirmadorReal corta con un error explícito apenas después de
    // confirmar el flujo (ver TODO adentro) hasta confirmar en vivo qué pasa
    // en pantalla en ese punto -- a propósito, para no avanzar a ciegas.
    const {
      page: paginaRrhhReal,
      alerts: alertsRrhhReal,
      diasActividad,
      nombreFuncionario,
    } = await iniciarCometidoRrhhReal(context, fila, paso);
    const numeroProcesoReal = await crearDocumentoSsdReal(context, materia, paso);
    const { numeroCometido, pdfPath } = await terminarCometidoRrhhReal(
      paginaRrhhReal,
      alertsRrhhReal,
      numeroProcesoReal,
      { diasActividad, nombreFuncionario },
      paso
    );
    const numeroExpediente = await crearFlujoFirmadorReal(context, numeroProcesoReal, pdfPath, paso);

    return {
      ok: true,
      rut: fila.rut,
      nombre: nombreFuncionario,
      numeroProceso: numeroProcesoReal,
      numeroCometido,
      numeroExpediente,
      pdf: pdfPath,
      pasos,
    };
  }

  const { page: paginaRrhh, alerts: alertsRrhh, ...fechas } = await iniciarCometidoRrhh(context, fila, paso);
  const numeroProceso = await crearDocumentoSsd(context, materia, paso);
  const { numeroCometido, pdfPath, nombreFuncionario } = await terminarCometidoRrhh(
    paginaRrhh,
    alertsRrhh,
    numeroProceso,
    fechas,
    paso
  );
  const numeroExpediente = await crearFlujoFirmador(context, numeroProceso, pdfPath, paso);

  return {
    ok: true,
    rut: fila.rut,
    nombre: nombreFuncionario,
    numeroProceso,
    numeroCometido,
    numeroExpediente,
    pdf: pdfPath,
    pasos,
  };
}

// --- main --------------------------------------------------------------------

async function main() {
  const { browser, context } = await abrirNavegador();

  try {
    if (COMETIDOS_FILE) {
      const filas = leerCometidos(COMETIDOS_FILE);
      log(`Leídas ${filas.length} fila(s) de ${COMETIDOS_FILE}`);

      const resultados = [];
      for (const fila of filas) {
        try {
          resultados.push(await procesarCometido(context, fila));
        } catch (err) {
          log(`Fila RUT ${fila.rut} falló: ${err.message.split("\n")[0]}`);
          resultados.push({ ok: false, rut: fila.rut, error: err.message.split("\n")[0] });
        }
      }

      console.log(
        JSON.stringify({
          ok: resultados.every((r) => r.ok),
          modo: "archivo",
          archivo: COMETIDOS_FILE,
          filas: resultados,
        })
      );
      if (!resultados.every((r) => r.ok)) process.exitCode = 1;
    } else {
      // Modo single (pruebas rápidas): una fila con la misma forma que manda el backend.
      const fechaInicio = process.env.FECHA_INICIO || "03-08-2026";
      const fila = {
        rut: process.env.RUT_FUNCIONARIO || "111111111",
        fechaInicio,
        fechaTermino: process.env.FECHA_TERMINO || "07-08-2026",
        diasActividad: [fechaInicio],
        dias: 1,
        porcentaje: 100,
        monto: 66751,
        origen: { rrhhPrincipal: "DE VALPARAISO" },
        region: { rrhhCasilla: "Valparaiso" },
        destino: process.env.LUGAR_COMETIDO || "PETORCA-SAN FELIPE-LOS ANDES",
        motivo: "TRASLADO DE PERSONAL A EMERGENCIAS",
        considerando: "SIGLA AB 1234_DIA 3 J.PEREZ_COMETIDO DE PRUEBA DE LA AUTOMATIZACION EP-02",
        movilizacion: { rrhh: "FISCAL" },
        atribucion: { numero: "2947" },
        td5: { numero: "5018026" },
      };

      const resultado = await procesarCometido(context, fila);
      console.log(JSON.stringify({ ...resultado, modo: "single" }));
    }
  } catch (err) {
    const captura = path.join(SCREENSHOT_DIR, `cometido-completo-error-${Date.now()}.png`);
    const paginas = context.pages();
    const ultimaPagina = paginas[paginas.length - 1];
    if (ultimaPagina) await ultimaPagina.screenshot({ path: captura, fullPage: true }).catch(() => {});

    console.log(
      JSON.stringify({
        ok: false,
        error: err.message.split("\n")[0],
        captura,
      })
    );
    process.exitCode = 1;
  } finally {
    if (CDP_URL) await context.close().catch(() => {});
    else await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: err.message.split("\n")[0] }));
  process.exit(1);
});
