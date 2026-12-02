#!/usr/bin/env node
/**
 * Automatización EP-02: crea un cometido de traslado en los sistemas reales del
 * MOP (vía VPN), en el orden en que lo hace el funcionario a mano:
 *   1. RRHH (personal.mop.gob.cl): llena el cometido y deja el N° de Proceso SSD en blanco.
 *   2. SSD (ssd.mop.gob.cl, perfil Oficina de Partes): crea el documento y obtiene ese N° de Proceso.
 *   3. RRHH, en la MISMA pestaña: completa el N° de Proceso, graba e imprime la resolución.
 *   4. Firmador (firmador.mop.gob.cl): sube la resolución y crea el flujo de firmas.
 *
 * Lee el JSON { filas: [...] } que arma n8n con las filas ya validadas por el
 * backend (backend/src/services/validar-cometidos.js, a partir de
 * frontend/plantillas/plantilla-cometidos.xlsm) y corre un cometido por fila.
 * Cada fila trae fechas, diasActividad (días del cometido), porDia ([{ fecha,
 * porcentaje }], uno por día), origen/región/movilización con el texto exacto de
 * las opciones de RRHH, atribución y TD5. El monto no viene: lo calcula RRHH y se
 * informa en el resultado. Una fila que falla queda como excepción y el resto sigue.
 *
 * Contrato con n8n (nodo Execute Command):
 *   - stdout: UNA línea JSON { ok, archivo, filas: [ { ok, rut, nombre, monto,
 *     numeroProceso, numeroCometido, numeroExpediente, pdf, pasos } |
 *     { ok:false, rut, error, pasos, ...lo que alcanzó a crear } ] }.
 *     `pasos` ("RRHH: login", "SSD: ...") le dice al backend en qué sistema se
 *     cortó una fila (log_operaciones). `tiempos` = { rrhh, ssd, firmador } en ms
 *     (lo que alcanzó a medir si falló): min_rrhh / min_ssd / min_firma.
 *   - stderr: log legible para depurar.
 *   - exit code: 0 si todas las filas pasaron, 1 si alguna falló.
 *
 * Variables de entorno (las credenciales y trabas viven en n8n-workflows/.env):
 *   COMETIDOS_FILE      ruta al JSON de cometidos (obligatoria)
 *   RRHH_USUARIO / RRHH_CLAVE, SSD_USUARIO / SSD_CLAVE,
 *   FIRMADOR_USUARIO / FIRMADOR_CLAVE      credenciales de cada sistema
 *   FIRMADOR_PERSONAS   quiénes firman si el archivo no trae `firmantes`, ver más abajo
 *   CONFIRMAR_RRHH_SSD  "true" para grabar de verdad en RRHH y SSD
 *   CONFIRMAR_FIRMADOR  "true" para crear de verdad el flujo de firmas
 *   RRHH_URL / SSD_URL / FIRMADOR_URL      solo si cambian las direcciones
 *   PDF_DIR             dónde guardar cada resolución. Default "/pdfs"
 *   CDP_URL             conectarse a un Chromium ya abierto (el del monitor
 *                       noVNC, http://127.0.0.1:9222) en vez de lanzar uno propio.
 *                       Usar 127.0.0.1 y no localhost: localhost puede resolver a
 *                       IPv6 y Chromium solo escucha en IPv4 (ECONNREFUSED ::1).
 *   HEADLESS / SLOW_MO / SCREENSHOT_DIR
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / PLAYWRIGHT_CHANNEL
 *
 * Uso dentro del contenedor n8n:
 *   COMETIDOS_FILE=/pdfs/cometidos-1.json CDP_URL=http://127.0.0.1:9222 \
 *     NODE_PATH=$(npm root -g) node /scripts/cometido-completo.js
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const sinBarraFinal = (url) => url.replace(/\/+$/, "");

const COMETIDOS_FILE = process.env.COMETIDOS_FILE || "";
const PDF_DIR = process.env.PDF_DIR || "/pdfs";
const CDP_URL = process.env.CDP_URL || "";
const HEADLESS = process.env.HEADLESS !== "false";
const SLOW_MO = Number(process.env.SLOW_MO || 0);
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || os.tmpdir();

const RRHH_URL = sinBarraFinal(process.env.RRHH_URL || "https://personal.mop.gob.cl");
const SSD_URL = sinBarraFinal(process.env.SSD_URL || "https://ssd.mop.gob.cl");
const FIRMADOR_URL = sinBarraFinal(process.env.FIRMADOR_URL || "https://firmador.mop.gob.cl");

const RRHH_USUARIO = process.env.RRHH_USUARIO || "";
const RRHH_CLAVE = process.env.RRHH_CLAVE || "";
const SSD_USUARIO = process.env.SSD_USUARIO || "";
const SSD_CLAVE = process.env.SSD_CLAVE || "";
const FIRMADOR_USUARIO = process.env.FIRMADOR_USUARIO || "";
const FIRMADOR_CLAVE = process.env.FIRMADOR_CLAVE || "";

const SSD_FIRMADO_POR = process.env.SSD_FIRMADO_POR || "UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION";
const SSD_DESTINATARIO = process.env.SSD_DESTINATARIO || "OFICINA DE PARTES DRV V REGION";
const SSD_ENVIADO_A = process.env.SSD_ENVIADO_A || "OFICINA DE PARTES DRV V REGION";

// Personas del flujo de firmas, en orden. Desde 2026-12-02 las manda el backend en
// el archivo de cometidos (`firmantes`, del maestro de Parámetros › Firmador del
// ambiente); si no vienen, se usan las de FIRMADOR_PERSONAS. Formato de la variable:
// "texto a buscar:ROL" separado por ";", ej. "NOMBRE APELLIDO:APROBADOR;OTRO
// NOMBRE:FIRMANTE". Sin default: quién firma es una decisión del MOP.
let FIRMADOR_PERSONAS = (process.env.FIRMADOR_PERSONAS || "")
  .split(";")
  .map((par) => par.trim())
  .filter(Boolean)
  .map((par) => {
    const [responsable, rol] = par.split(":").map((x) => x.trim());
    return { responsable, rol: rol || "FIRMANTE" };
  });

// Dos trabas separadas. Sin ellas el script llena todo pero no graba nada.
// Grabar en RRHH/SSD deja registros que se pueden dar de baja; crear el flujo
// en Firmador notifica de verdad a las personas que firman, por eso va aparte.
const CONFIRMAR_RRHH_SSD = process.env.CONFIRMAR_RRHH_SSD === "true";
const CONFIRMAR_FIRMADOR = process.env.CONFIRMAR_FIRMADOR === "true";

const log = (msg) => console.error(`[cometido-completo] ${msg}`);
// Los errores de Playwright traen un volcado largo: el JSON de salida lleva solo la primera línea.
const primeraLinea = (err) => err.message.split("\n")[0];

// Los diálogos nativos (alert/confirm) bloquean el hilo de JS de la página. Un
// `page.on("dialog")` global los acepta apenas aparecen: esperarlos junto al
// click() con `Promise.all` deja el click colgado, porque la página no puede
// "asentarse" con un alert abierto. También captura los alert de los frames.
function aceptarDialogos(page) {
  const alertas = [];
  page.on("dialog", async (dialog) => {
    alertas.push(dialog.message());
    await dialog.accept();
  });
  return alertas;
}

async function clickYEsperarAlerta(locator, alertas, { timeout = 15000 } = {}) {
  const antes = alertas.length;
  await locator.click();
  const inicio = Date.now();
  while (alertas.length === antes) {
    if (Date.now() - inicio > timeout) {
      throw new Error("No apareció ninguna alerta tras el click (timeout).");
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return alertas[alertas.length - 1];
}

// Hace clic en el botón de entrar y exige que la página llegue a `destino`. Si
// no llega, el sistema rechazó la entrada (clave mala, cuenta bloqueada o sin
// acceso a ese perfil): el error dice dónde quedó y qué avisó, en vez de un
// timeout más adelante en un botón que nunca aparece.
async function entrar(page, boton, destino, alertas, que) {
  const antes = alertas.length;
  await boton.click();
  const llego = await page.waitForURL(destino, { timeout: 15000 }).then(
    () => true,
    () => false
  );
  if (llego) return;
  const avisos = alertas.slice(antes).join(" | ");
  throw new Error(
    `${que}: no se pudo entrar (quedó en ${page.url()})` +
      (avisos ? `. El sitio avisó: "${avisos}"` : "") +
      ". Revisar el usuario y la clave en n8n-workflows/.env."
  );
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
  const context = await browser.newContext({ acceptDownloads: true });
  return { browser, context };
}

function revisarConfiguracion() {
  const faltan = [
    ["COMETIDOS_FILE", COMETIDOS_FILE],
    ["RRHH_USUARIO", RRHH_USUARIO],
    ["RRHH_CLAVE", RRHH_CLAVE],
    ["SSD_USUARIO", SSD_USUARIO],
    ["SSD_CLAVE", SSD_CLAVE],
    ["FIRMADOR_USUARIO", FIRMADOR_USUARIO],
    ["FIRMADOR_CLAVE", FIRMADOR_CLAVE],
  ]
    .filter(([, valor]) => !valor)
    .map(([nombre]) => nombre);
  if (faltan.length) throw new Error(`Faltan variables de entorno: ${faltan.join(", ")}`);
}

// --- Archivo de cometidos (JSON validado por el backend) ---------------------

// { filas, firmantes? }. `firmantes` = [{ responsable, rol }] (los revisa n8n).
function leerCometidos(filePath) {
  const { filas, firmantes } = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!Array.isArray(filas)) throw new Error(`${filePath} no trae "filas"`);
  if (Array.isArray(firmantes) && firmantes.length) {
    FIRMADOR_PERSONAS = firmantes.map(({ responsable, rol }) => ({ responsable: String(responsable), rol: String(rol || "FIRMANTE") }));
  }
  if (FIRMADOR_PERSONAS.length === 0) {
    throw new Error("No hay personas para el Firmador: cárgalas en Parámetros › Firmador o en FIRMADOR_PERSONAS");
  }
  return filas;
}

// "133.502" / "$ 133.502" -> 133502
function aEntero(texto) {
  return Number(String(texto).replace(/[^\d]/g, "")) || 0;
}

// "06-11-2030" (formato de la fila validada) -> "2030-11-06" (formato que pide
// el <input type="date"> de RRHH).
function aFechaISO(ddmmaaaa) {
  const [d, m, a] = ddmmaaaa.split("-");
  return `${a}-${m}-${d}`;
}

// El RUT de la fila viene como "11111111-1"; RRHH lo pide sin dígito verificador.
function rutSinDv(rut) {
  return rut.split("-")[0];
}

// Checkbox de "Región Cometido": id = "cheregion" + nombre de la región sin
// tildes ni espacios, salvo Metropolitana (rm) y Nivel Central (nc).
function idRegionCometido(nombreRegion) {
  const ESPECIALES = { metropolitana: "rm", nivelcentral: "nc" };
  const clave = nombreRegion
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  return `cheregion${ESPECIALES[clave] || clave}`;
}

// --- 1. RRHH: llenar el cometido (sin el N° de Proceso SSD) ------------------
//
// Así trabaja el funcionario: primero llena el cometido en RRHH y recién después
// va a SSD a sacar el N° de Proceso. Por eso `iniciarCometidoRrhh` y
// `marcarDiasRrhh` llenan todo menos ese número y dejan la pestaña abierta (sin
// navegar, para no perder lo tipeado); `terminarCometidoRrhh` la retoma cuando
// ya existe el número.

async function iniciarCometidoRrhh(context, fila, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const alertas = aceptarDialogos(page);

  paso("RRHH: login");
  await page.goto(RRHH_URL, { waitUntil: "domcontentloaded" });
  await page.locator("#iduser").fill(RRHH_USUARIO);
  await page.locator("#idpassword").fill(RRHH_CLAVE);
  // Tras entrar se llega a /Menu/Inicio. No basta /home/: el formulario de
  // login envía a /Home/Index aunque la clave esté mala.
  await entrar(page, page.locator('button[type="submit"]'), /\/Menu\/Inicio/i, alertas, "RRHH");

  paso(`RRHH: buscar funcionario (RUT ${fila.rut})`);
  await page.goto(`${RRHH_URL}/Viatico/FormCreaViatico`, { waitUntil: "domcontentloaded" });
  await page.locator("#txtRut").fill(rutSinDv(fila.rut));
  await Promise.all([
    page.waitForURL(/ConsultaDatosFuncionario/i, { timeout: 15000 }).catch(() => {}),
    page.locator("#btnBuscarUsuario").click(),
  ]);
  const nombreFuncionario = (await page.locator("#txtNombre").inputValue()).trim();
  if (!nombreFuncionario) throw new Error(`RRHH no reconoció el RUT ${fila.rut}`);

  paso("RRHH: completar fechas, objetivo, considerando, lugar, tipo objetivo, movilización y región");
  await page.locator("#txtFechaInicio").fill(aFechaISO(fila.fechaInicio));
  await page.locator("#txtFechaTermino").fill(aFechaISO(fila.fechaTermino));
  await page.locator("#txtObjetivo").fill(fila.motivo.toUpperCase());
  await page.locator("#txtConsiderando").fill(fila.considerando);
  await page.selectOption("#ddlTipoObjetivo", { label: "TRASLADO DE PERSONAL" });
  await page.selectOption("#ddlTipoMovilizacion", { label: fila.movilizacion.rrhh });
  await page.locator("#txtLugar").fill(fila.destino);
  await page.selectOption("#ddlRegion", { label: fila.origen.rrhhPrincipal });

  paso(`RRHH: marcar Región Cometido (${fila.region.rrhhCasilla})`);
  await page.locator(`#${idRegionCometido(fila.region.rrhhCasilla)}`).check();

  const descripcionAtribucion = fila.atribucion.descripcion.trim();
  paso(`RRHH: elegir Atribución ("${descripcionAtribucion}")`);
  await page.locator("#btnModalConfiere").click();
  await page.locator("#modal_confiere.show").waitFor();
  await page.waitForTimeout(500); // la tabla se llena por JS al abrir el modal
  const filaAtribucion = page.locator("#resultado_confiere tr").filter({ hasText: descripcionAtribucion });
  if ((await filaAtribucion.count()) === 0) {
    throw new Error(`RRHH no tiene la atribución "${descripcionAtribucion}"`);
  }
  await filaAtribucion.first().locator("button").click();
  await page.locator("#modal_confiere.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  paso(`RRHH: elegir TD5 ${fila.td5.numero}`);
  await page.locator("#btnModalTd5").click();
  await page.locator("#modal_td5.show").waitFor();
  await page.waitForTimeout(500);
  const filaTd5 = page.locator("#resultado_td tr").filter({ hasText: fila.td5.numero });
  if ((await filaTd5.count()) === 0) throw new Error(`RRHH no tiene el TD5 ${fila.td5.numero}`);
  await filaTd5.first().locator("button").click();
  await page.locator("#modal_td5.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  // La línea presupuestaria (días por porcentaje y monto) la arma RRHH sola al
  // elegir el TD5. Falta la Imputación Presupuestaria: la lupa está en la 10ª
  // columna de esa fila (N° Linea, Año, Mes, 100, 70, 60, 50, 40, 35,
  // Imputación, Monto, Acción). La fila se crea por JS y el botón no tiene id.
  paso("RRHH: elegir Imputación Presupuestaria (Asignación del TD5)");
  const filaLinea = page.locator("#resultado_td5 tr").first();
  await filaLinea.waitFor({ timeout: 10000 });
  // RRHH arma una línea por mes. Con más de una (cometido que cruza de mes)
  // habría que repartir los días entre líneas: todavía no está hecho.
  if ((await page.locator("#resultado_td5 tr").count()) > 1) {
    throw new Error("RRHH armó más de una línea presupuestaria (cometido que cruza de mes): todavía no se automatiza, hacerlo a mano");
  }
  await filaLinea.locator("td").nth(9).locator("button, input[type=button]").click();
  await page.locator("#modal_asignaciones.show").waitFor({ timeout: 5000 }).catch(() => {});
  // La asignación corresponde a la calidad jurídica: "VIATICOS CONTRATA", "VIATICOS CODIGO DEL TRABAJO"...
  const calidad = (await page.locator("#txtCalidad").inputValue()).trim().toUpperCase();
  let filaAsignacion = page.locator("#resultado_asignacion tr").filter({ hasText: `VIATICOS ${calidad}` });
  if ((await filaAsignacion.count()) === 0) {
    log(`RRHH: no hay asignación "VIATICOS ${calidad}", se usa la primera disponible`);
    filaAsignacion = page.locator("#resultado_asignacion tr");
  }
  await filaAsignacion.first().locator("button").click();
  await page.locator("#modal_asignaciones.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});

  // RRHH llena sola las columnas de porcentaje (para 1 día pone 1 en "40"), pero
  // manda la planilla: cada día trae su porcentaje (Fecha/Porc. Cometido N) y en
  // cada columna va la cantidad de días con ese porcentaje. Las columnas se
  // ubican por su encabezado.
  const diasPorPorcentaje = new Map();
  for (const { porcentaje } of fila.porDia) {
    const clave = String(porcentaje);
    diasPorPorcentaje.set(clave, (diasPorPorcentaje.get(clave) || 0) + 1);
  }
  const resumen = [...diasPorPorcentaje].map(([p, n]) => `${n} día(s) al ${p}%`).join(", ");
  paso(`RRHH: línea presupuestaria, ${resumen}`);
  const encabezados = (await page.locator("#tabla_linea thead th").allInnerTexts()).map((t) => t.trim());
  const COLUMNAS_PORCENTAJE = ["100", "70", "60", "50", "40", "35"];
  for (const porcentaje of diasPorPorcentaje.keys()) {
    if (!encabezados.includes(porcentaje) || !COLUMNAS_PORCENTAJE.includes(porcentaje)) {
      throw new Error(`RRHH no tiene columna para el ${porcentaje}% (hay: ${COLUMNAS_PORCENTAJE.join(", ")})`);
    }
  }
  // RRHH revisa la suma de días al salir de cada casilla: si por un momento suma
  // más días que el cometido avisa "La cantidad de días al 100 supera el total
  // de días del Cometido" (visto el 2026-11-16). Por eso primero se vacían las
  // que tienen algo (también las que se van a usar: RRHH pudo dejarles un valor)
  // y después se escriben las de la planilla: la suma nunca pasa del total.
  // OJO: escribir varias columnas no se ha probado en vivo; con un solo
  // porcentaje es casi lo mismo que lo probado (vaciar las otras, escribir esa).
  const casillaDe = (columna) => filaLinea.locator("td").nth(encabezados.indexOf(columna)).locator("input");
  const escribir = async (columna, valor) => {
    const casilla = casillaDe(columna);
    await casilla.fill(valor);
    await casilla.press("Tab"); // RRHH recalcula el monto al salir de la casilla
    const aviso = page.locator(".modal.show .modal-body").first();
    if (await aviso.isVisible().catch(() => false)) {
      const texto = (await aviso.innerText()).replace(/\s+/g, " ").trim();
      throw new Error(`RRHH rechazó la línea presupuestaria: "${texto}"`);
    }
  };
  const casillasLlenas = [];
  for (const columna of COLUMNAS_PORCENTAJE) {
    if (!encabezados.includes(columna)) continue;
    if ((await casillaDe(columna).inputValue()).trim() !== "") casillasLlenas.push(columna);
  }
  // Primero las que no se usan (lo probado), después las que sí tenían algo.
  for (const columna of casillasLlenas.filter((c) => !diasPorPorcentaje.has(c))) await escribir(columna, "");
  for (const columna of casillasLlenas.filter((c) => diasPorPorcentaje.has(c))) await escribir(columna, "");
  for (const [columna, n] of diasPorPorcentaje) await escribir(columna, String(n));
  await page.waitForTimeout(1000);

  // El monto ya no viene en la planilla: lo calcula RRHH con los días y
  // porcentajes, y se informa para guardarlo en el cometido.
  paso("RRHH: leer el monto calculado");
  const montoRrhh = aEntero(await page.locator("#txtValorViatico").inputValue());
  if (!Number.isSafeInteger(montoRrhh) || montoRrhh <= 0) {
    throw new Error(`RRHH no calculó un monto válido ("${await page.locator("#txtValorViatico").inputValue()}")`);
  }

  return { page, alertas, nombreFuncionario, montoRrhh };
}

// --- 2. SSD: crear el documento y obtener el N° de Proceso -------------------
//
// Se usa el perfil Oficina de Partes de SSD (ssd.mop.gob.cl): el login lleva
// directo a frameset_op.asp y el documento se crea en "Entrada > Crear Nuevos
// Documentos". Es un sitio de <frameset> clásico: el menú vive en el frame
// "frmMenu" y el contenido en "frmMain". En vez de recorrer el menú (hecho con
// JavaScript al pasar el mouse) se navega directo a la página del formulario,
// cuyo nombre trae el propio formulario en el campo oculto HTxtPagina.

async function crearDocumentoSsd(context, materia, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const alertas = aceptarDialogos(page);

  paso("SSD: login");
  await page.goto(SSD_URL, { waitUntil: "domcontentloaded" });
  await page.locator('input[name="txtUsuario"]').fill(SSD_USUARIO);
  await page.locator('input[name="txtPass"]').fill(SSD_CLAVE);
  // Si SSD rechaza la entrada, vuelve a un login en vez de ir al menú.
  await entrar(page, page.locator('input[name="BtnEnviarRut"]'), /frameset_op\.asp/i, alertas, "SSD");

  paso("SSD: abrir el formulario de Enviar Nuevos Documentos");
  const frame = page.frame({ name: "frmMain" });
  if (!frame) throw new Error('SSD: no aparece el frame "frmMain" (¿falló el login?)');
  await frame.goto(`${SSD_URL}/Salida_no_Respuesta.asp`, { waitUntil: "domcontentloaded" });

  paso('SSD: dejar el documento "A Trámite"');
  const radioTramite = frame.locator('input[name="RdbDoc"][value="T"]');
  if (!(await radioTramite.isChecked())) await radioTramite.check();

  paso(`SSD: Firmado/Originado por = "${SSD_FIRMADO_POR}"`);
  await elegirDesdePopupSsd(context, frame, "TxtOriginado_Des", SSD_FIRMADO_POR);

  paso(`SSD: Destinatario = "${SSD_DESTINATARIO}"`);
  await elegirDesdePopupSsd(context, frame, "TxtDestinatario_Des", SSD_DESTINATARIO);

  // Cambiar el Tipo Documento envía el formulario y recarga el frame; los
  // campos ya llenos se conservan.
  paso('SSD: Tipo Documento = "RESOLUCIÓN COMETIDO DE SERVICIO"');
  await Promise.all([
    frame.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => {}),
    frame.locator('select[name="Cbo_TipoDocto"]').selectOption({ label: "RESOLUCIÓN COMETIDO DE SERVICIO" }),
  ]);

  paso(`SSD: Materia = "${materia}"`);
  await frame.locator('input[name="TxtDescripcion"]').fill(materia);

  // Obligatorio: sin él, Grabar avisa "Ingrese Enviado a:" y no graba.
  paso(`SSD: Enviado a = "${SSD_ENVIADO_A}"`);
  await elegirDesdePopupSsd(context, frame, "TxtDirigido_Des", SSD_ENVIADO_A);

  if (!CONFIRMAR_RRHH_SSD) {
    await page.close();
    throw new Error("SSD: formulario llenado pero no grabado (CONFIRMAR_RRHH_SSD no está en true).");
  }

  paso("SSD: grabar y capturar N° de Proceso");
  const mensaje = await clickYEsperarAlerta(frame.locator('input[name="Grabar"]'), alertas);
  const match = /El Numero de Proceso es:\s*(\d+)/.exec(mensaje);
  if (!match) throw new Error(`SSD: no se pudo leer el N° de Proceso del mensaje: "${mensaje}"`);

  await page.close();
  return match[1];
}

// "Firmado/Originado por", "Destinatario" y "Enviado a" no son texto libre: al escribir y
// presionar Enter se abre una ventana (seleccion_origenes_destinos.asp) donde
// hay que clickear el nombre encontrado. La elección queda en un campo oculto
// con el mismo nombre ("TxtOriginado_Des" -> "HTxtOriginado_Cod").
//
// Una vez la ventana se cerró antes del clic ("Target page ... has been
// closed", ejecución 26): se reintenta una vez. Si el clic falló pero el
// código oculto quedó lleno, la elección sí se hizo y se sigue.
async function elegirDesdePopupSsd(context, frame, campo, textoABuscar) {
  const input = frame.locator(`input[name="${campo}"]`);
  const codigo = frame.locator(`input[name="H${campo.replace(/_Des$/, "_Cod")}"]`);
  for (let intento = 1; intento <= 2; intento++) {
    try {
      await input.fill(textoABuscar);
      const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 15000 }), input.press("Enter")]);
      await popup.waitForLoadState();
      await popup.locator(`td:text-is("${textoABuscar}")`).first().click();
      await popup.waitForEvent("close", { timeout: 5000 }).catch(() => {});
      return;
    } catch (err) {
      log(`SSD: falló la ventana de búsqueda de ${campo} (intento ${intento}): ${primeraLinea(err)}`);
      if (await codigo.inputValue().catch(() => "")) return;
    }
  }
  throw new Error(`SSD: no se pudo elegir "${textoABuscar}" en ${campo} desde la ventana de búsqueda`);
}

// --- 3. RRHH: completar el N° de Proceso, grabar e imprimir -----------------

// Guarda en `destino` un archivo que el navegador descargó. Con CDP el navegador
// vive en otro contenedor (vpn-connector) y descarga en SU disco, así que
// download.saveAs() no encuentra el archivo desde n8n (ENOENT, visto el
// 2026-11-16). En ese caso se pide de nuevo la misma URL desde la página, con
// su sesión, y el contenido viaja por CDP.
async function guardarDescarga(page, descarga, destino) {
  try {
    await descarga.saveAs(destino);
    return;
  } catch (err) {
    if (!CDP_URL) throw err;
  }
  const base64 = await page.evaluate(async (url) => {
    const resp = await fetch(url, { credentials: "include" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} al pedir ${url}`);
    const bytes = new Uint8Array(await resp.arrayBuffer());
    let binario = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binario += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binario);
  }, descarga.url());
  const contenido = Buffer.from(base64, "base64");
  if (contenido.subarray(0, 4).toString() !== "%PDF") {
    throw new Error(`La descarga de ${descarga.url()} no es un PDF`);
  }
  fs.writeFileSync(destino, contenido);
}

// Se hace ANTES de ir a SSD: al agregar los días RRHH revisa si la persona ya
// tiene un cometido en esa fecha ("Ya existe un cometido N° ... para esa fecha
// seleccionada"). Si eso pasara después de SSD, quedaría grabado un documento
// en SSD para un cometido que nunca se crea (visto el 2026-11-16, ejecución 18).
async function marcarDiasRrhh(page, diasActividad, paso) {
  paso(`RRHH: marcar los días con actividad (${diasActividad.join(", ")})`);
  await page.locator("#btnCalendarioViatico:visible").first().click();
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
    // El modal de RRHH solo lista los días hábiles entre Fecha Inicio y Término.
    throw new Error(`RRHH no permite marcar ${faltantes.join(", ")} (¿fin de semana?) -- revisar el Considerando`);
  }
  await page.locator("#btnGrabaCalendario").click();

  // Un rechazo aparece como otro modal sobre el de los días (el aviso de
  // "Ya existe un cometido..."); sin revisarlo, el script seguía y fallaba más
  // adelante con un timeout porque el modal tapaba los botones.
  const aviso = page.locator(".modal.show:not(#modal_calendario) .modal-body").first();
  const hayAviso = await aviso.waitFor({ timeout: 3000 }).then(
    () => true,
    () => false
  );
  if (hayAviso) {
    const texto = (await aviso.innerText()).replace(/\s+/g, " ").trim();
    if (/no puede|ya existe|error|no es posible/i.test(texto)) {
      throw new Error(`RRHH rechazó los días: "${texto}"`);
    }
    log(`RRHH: aviso al agregar los días: "${texto}"`);
    await page.locator(".modal.show:not(#modal_calendario) .modal-footer button").first().click().catch(() => {});
  }
  await page.locator("#modal_calendario.show").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
}

async function terminarCometidoRrhh(page, numeroProceso, paso, avance) {
  paso(`RRHH: de vuelta en la pestaña abierta, completar N° Proceso SSD (${numeroProceso})`);
  await page.locator("#txtNumeroProceso").fill(numeroProceso);

  if (!CONFIRMAR_RRHH_SSD) {
    await page.close();
    throw new Error("RRHH: formulario llenado pero no grabado (CONFIRMAR_RRHH_SSD no está en true).");
  }

  // A esta altura RRHH tiene el mismo id repetido en varios botones (visto: 3
  // "#btnGrabarViatico", los demás ocultos); se usa siempre el visible.
  // El aviso de éxito no es un alert() nativo: es el modal de la página
  // #mensajeModal ("Se ha creado el Cometido N°6242836 con éxito").
  // El monto se vuelve a leer justo antes de grabar: RRHH lo recalcula con
  // retraso al salir de cada casilla de la línea presupuestaria, y al leído en
  // iniciarCometidoRrhh le podía faltar la última columna (visto el 2026-11-17:
  // 133.502 = 2 días al 100%, en vez de 160.202 = 2 al 100% + 1 al 40%).
  const montoFinal = aEntero(await page.locator("#txtValorViatico").inputValue());
  if (Number.isSafeInteger(montoFinal) && montoFinal > 0 && montoFinal !== avance.monto) {
    log(`RRHH: el monto cambió de ${avance.monto} a ${montoFinal} antes de grabar; se informa ${montoFinal}`);
    avance.monto = montoFinal;
  }

  paso("RRHH: grabar cometido y capturar N° de Cometido");
  await page.locator("#btnGrabarViatico:visible").first().click();
  const modalExito = page.locator("#mensajeModal.show").first();
  await modalExito.waitFor({ timeout: 15000 });
  const mensajeGrabar = (await modalExito.locator(".modal-body").innerText()).trim();
  await modalExito.locator(".modal-footer button").first().click();

  const matchCometido = /N°\s*(\d+)/.exec(mensajeGrabar);
  if (!matchCometido) throw new Error(`No se pudo leer el N° de Cometido del mensaje: "${mensajeGrabar}"`);
  const numeroCometido = matchCometido[1];
  avance.numeroCometido = numeroCometido;
  paso(`RRHH: cometido grabado, N° ${numeroCometido}`);

  // "Imprimir Cometido" descarga el PDF directo, sin ventana emergente.
  paso("RRHH: imprimir cometido y guardar el PDF de la resolución");
  fs.mkdirSync(PDF_DIR, { recursive: true });
  const pdfPath = path.join(PDF_DIR, `resolucion_cometido_${numeroCometido}.pdf`);
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#btnImprimirViatico:visible").first().click(),
  ]);
  await guardarDescarga(page, descarga, pdfPath);

  await page.close();
  return { numeroCometido, pdfPath };
}

// --- 4. Firmador: subir la resolución y crear el flujo de firmas ------------
//
// No se escribe la Materia: se busca el documento SSD por su N° de Proceso y
// Firmador trae solo la Materia, el Tipo Documento SSD y el Destino.

async function crearFlujoFirmador(context, numeroProceso, pdfPath, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const alertas = aceptarDialogos(page);

  paso("Firmador: login");
  await page.goto(FIRMADOR_URL, { waitUntil: "domcontentloaded" });
  await page.locator("#inp_usr").fill(FIRMADOR_USUARIO);
  await page.locator("#inp_pass").fill(FIRMADOR_CLAVE);
  await entrar(page, page.locator("#btnLogin"), /Base\/inicio/i, alertas, "Firmador");

  paso(`Firmador: buscar N° de Proceso (${numeroProceso}) en Enviar Documento a Flujo`);
  await page.goto(`${FIRMADOR_URL}/Flujo/Creacion_Flujo`, { waitUntil: "domcontentloaded" });
  // Ojo: en Firmador el tipo se llama distinto que en SSD.
  await page.selectOption("#ddl_TipoDocumento", { label: "RESOLUCIÓN DE COMETIDO (OPV)" });
  await page.locator("#inp_nroproceso").fill(numeroProceso);
  await page.locator("#btnBussd").click();
  await page
    .waitForFunction(() => document.querySelector("#inp_materia")?.value, null, { timeout: 15000 })
    .catch(() => {});
  const materia = await page.locator("#inp_materia").inputValue();
  if (!materia) throw new Error(`Firmador no encontró el documento SSD con N° de Proceso ${numeroProceso}`);

  paso("Firmador: Nombre y Descripción del Flujo (= Materia del documento SSD)");
  await page.locator("#inp_nombreflujo").fill(materia.slice(0, 80));
  await page.locator("#inp_descripcionflujo").fill(materia.slice(0, 180));

  paso("Firmador: subir el PDF de la resolución");
  // Widget "Fine Uploader": el id del input cambia en cada carga, el name no.
  // Hay dos cargadores: "Seleccione Documento a Firmar" (el primero) y
  // "Adjuntar Documentación" (más abajo, para anexos). La resolución va en el primero.
  await page.locator('input[type="file"][name="qqfile"]').first().setInputFiles(pdfPath);
  const nombrePdf = path.basename(pdfPath);
  const adjuntado = await page
    .getByText(nombrePdf)
    .first()
    .waitFor({ timeout: 15000 })
    .then(
      () => true,
      () => false
    );
  if (!adjuntado) throw new Error(`Firmador no muestra el PDF adjuntado (${nombrePdf})`);

  for (const { responsable, rol } of FIRMADOR_PERSONAS) {
    paso(`Firmador: agregar responsable de paso ("${responsable}", ${rol})`);
    // "Responsable de paso" es un buscador (librería selectize). selectize busca
    // con las teclas, no con el evento input: con fill() no aparecía ninguna
    // sugerencia (visto el 2026-11-17). Se hace clic en el control y se teclea.
    const buscador = page.locator('input[placeholder="Seleccione Responsable..."]');
    await buscador.click();
    // El buscador de Firmador no encuentra el nombre si se escribe con tildes
    // (visto el 2026-11-17): se teclea sin tildes en las vocales. La ñ se deja.
    const sinTildes = responsable.replace(/[áéíóúüÁÉÍÓÚÜ]/g, (c) => c.normalize("NFD")[0]);
    await buscador.pressSequentially(sinTildes, { delay: 80 });
    // Puede haber varias personas con el mismo nombre o apellido: solo sirve la
    // sugerencia que contiene el nombre completo (sin mayúsculas ni acentos).
    // Nunca se toma "la primera" a ciegas.
    const normalizar = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const buscado = normalizar(responsable);
    const opciones = page.locator(".selectize-dropdown-content .option:visible");
    await opciones.first().waitFor({ timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000); // la lista termina de cargar
    const textos = (await opciones.allInnerTexts()).map(normalizar);
    // Todas las palabras del nombre, en cualquier orden (Firmador podría mostrar
    // primero los apellidos).
    const palabras = buscado.split(" ");
    const calza = (t) => palabras.every((p) => t.split(/[^a-z0-9ñ]+/).includes(p));
    const coincidencias = textos.map((t, i) => (calza(t) ? i : -1)).filter((i) => i >= 0);
    if (coincidencias.length !== 1) {
      throw new Error(
        `Firmador: el buscador de responsables ${coincidencias.length ? "sugirió a varias personas" : "no sugirió"} ` +
          `"${responsable}" (${textos.length} sugerencia(s): ${JSON.stringify(textos).slice(0, 200)})`
      );
    }
    await opciones.nth(coincidencias[0]).click();
    await page.selectOption("#ddl_Rol", { label: rol });
    await page.locator("#btnAgregarPersona").click();
    await page.waitForTimeout(500);
  }

  // El "Servicio Oficina Partes" se deja con su valor por defecto.
  paso("Firmador: Oficina de Partes = Valparaíso / Resoluciones RCF Valparaíso");
  await page.locator("#btnCrearFlujo").click();
  await page.selectOption("#ddl_OficinaPartes_reg", { label: "VALPARAISO" });
  await page.selectOption("#ddl_OficinaPartes_nom", { label: "Resoluciones RCF Valparaíso" });

  if (!CONFIRMAR_FIRMADOR) {
    await page.locator('.modal.show button:has-text("Cerrar")').click().catch(() => {});
    await page.close();
    throw new Error("Firmador: flujo armado pero no creado (CONFIRMAR_FIRMADOR no está en true).");
  }

  // Al confirmar, Firmador muestra un popup (tipo SweetAlert, no un modal de
  // Bootstrap) con "Creación de flujo Correcto, Expediente NRO. #9468333" y un
  // botón Aceptar (visto el 2026-11-17). Se lee el número de ese texto exacto:
  // tomar "el primer número" podía devolver otro dato de la página. Si no
  // aparece, el flujo pudo quedar creado igual: se registra y se devuelve null.
  paso("Firmador: crear el flujo");
  const alertasAntes = alertas.length;
  await page.locator("#btnConfCreaFlujo").click();
  const EXPEDIENTE = /Expediente\s*N(?:RO|°|o)?\.?\s*#?\s*(\d+)/i;
  const aviso = page.getByText(EXPEDIENTE).first();
  const hayAviso = await aviso.waitFor({ timeout: 30000 }).then(() => true, () => false);
  const textos = alertas.slice(alertasAntes);
  if (hayAviso) textos.push((await aviso.innerText().catch(() => "")).replace(/\s+/g, " ").trim());
  log(`Firmador: respuesta al crear el flujo: ${JSON.stringify(textos)}`);
  const matchExpediente = EXPEDIENTE.exec(textos.join(" "));
  if (hayAviso) await page.getByRole("button", { name: "Aceptar" }).first().click().catch(() => {});

  await page.close();
  return matchExpediente ? matchExpediente[1] : null;
}

// --- orquestación de un cometido (una fila) ---------------------------------

// `avance` guarda lo que ya quedó creado en los sistemas (nombre, N° de Proceso,
// N° de Cometido) apenas se obtiene: si la fila falla después, el resultado lo
// informa igual y el backend lo guarda en la excepción, para saber qué dar de baja.
async function procesarCometido(context, fila, avance) {
  const pasos = [];
  // También en el resultado de una fila que falla: el backend sabe así en qué
  // sistema se cortó (log_operaciones).
  avance.pasos = pasos;
  // Milisegundos en cada sistema (dashboard: "Tiempo promedio por etapa"). Cada
  // paso empieza con su sistema ("RRHH: ...", "SSD: ...", "Firmador: ...") y cierra
  // el tramo del paso anterior; el ultimo tramo se cierra al terminar o fallar.
  const tiempos = { rrhh: 0, ssd: 0, firmador: 0 };
  avance.tiempos = tiempos;
  let tramo = null;
  const cerrarTramo = () => {
    if (tramo) tiempos[tramo.sistema] += Date.now() - tramo.desde;
    tramo = null;
  };
  const paso = (nombre) => {
    cerrarTramo();
    const sistema = nombre.startsWith("SSD:") ? "ssd" : nombre.startsWith("Firmador:") ? "firmador" : "rrhh";
    tramo = { sistema, desde: Date.now() };
    pasos.push(nombre);
    log(`[${fila.rut}] ${nombre}`);
  };

  const materia = `COMETIDO DE SERVICIO ${fila.motivo || "TRASLADO"} ${fila.rut} ${fila.fechaInicio} AL ${fila.fechaTermino}`.toUpperCase();

  try {
    const { page: paginaRrhh, nombreFuncionario, montoRrhh } = await iniciarCometidoRrhh(context, fila, paso);
    avance.nombre = nombreFuncionario;
    avance.monto = montoRrhh;
    await marcarDiasRrhh(paginaRrhh, fila.diasActividad, paso);
    paso("RRHH: datos listos salvo N° Proceso SSD -- se deja la pestaña abierta y se va a SSD");
    const numeroProceso = await crearDocumentoSsd(context, materia, paso);
    avance.numeroProceso = numeroProceso;
    paso(`SSD: documento grabado, N° de Proceso ${numeroProceso}`);
    const { numeroCometido, pdfPath } = await terminarCometidoRrhh(paginaRrhh, numeroProceso, paso, avance);
    const numeroExpediente = await crearFlujoFirmador(context, numeroProceso, pdfPath, paso);

    return {
      ok: true,
      rut: fila.rut,
      nombre: nombreFuncionario,
      monto: avance.monto,
      numeroProceso,
      numeroCometido,
      numeroExpediente,
      pdf: pdfPath,
      pasos,
      tiempos,
    };
  } finally {
    // Antes de serializar el resultado (exito o error): `tiempos` es el mismo objeto.
    cerrarTramo();
  }
}

// --- main --------------------------------------------------------------------

async function main() {
  revisarConfiguracion();
  const filas = leerCometidos(COMETIDOS_FILE);
  const { browser, context } = await abrirNavegador();
  log(`Leídas ${filas.length} fila(s) de ${COMETIDOS_FILE}`);
  log(`Firmador: ${FIRMADOR_PERSONAS.map((p) => `${p.responsable} (${p.rol})`).join(", ")}`);

  try {
    const resultados = [];
    for (const fila of filas) {
      const avance = {};
      try {
        resultados.push(await procesarCometido(context, fila, avance));
      } catch (err) {
        log(`Fila RUT ${fila.rut} falló: ${primeraLinea(err)}`);
        if (avance.numeroProceso || avance.numeroCometido) {
          const { pasos, tiempos, ...creado } = avance;
          log(`Fila RUT ${fila.rut} dejó creado: ${JSON.stringify(creado)}`);
        }
        const captura = path.join(SCREENSHOT_DIR, `cometido-error-${Date.now()}.png`);
        const paginas = context.pages();
        const ultima = paginas[paginas.length - 1];
        if (ultima) await ultima.screenshot({ path: captura, fullPage: true }).catch(() => {});
        resultados.push({ ok: false, rut: fila.rut, ...avance, error: primeraLinea(err), captura });
      }
    }

    console.log(JSON.stringify({ ok: resultados.every((r) => r.ok), archivo: COMETIDOS_FILE, filas: resultados }));
    if (!resultados.every((r) => r.ok)) process.exitCode = 1;
  } finally {
    if (CDP_URL) await context.close().catch(() => {});
    else await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: primeraLinea(err) }));
  process.exit(1);
});
