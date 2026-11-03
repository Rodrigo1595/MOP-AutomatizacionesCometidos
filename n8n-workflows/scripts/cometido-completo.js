#!/usr/bin/env node
/**
 * Automatización EP-02: crea un cometido de traslado recorriendo los tres
 * sistemas en el orden en que lo hace el funcionario a mano:
 *   1. RRHH: empieza a llenar el cometido y deja el N° de Proceso SSD en blanco.
 *   2. SSD: crea el documento y obtiene ese N° de Proceso.
 *   3. RRHH, en la MISMA pestaña: completa el N° de Proceso, graba e imprime la resolución.
 *   4. Firmador: sube la resolución y crea el flujo de firmas.
 *
 * Corre contra los mocks de `legacy-mocks/`, no contra los sistemas reales del
 * MOP (que requieren VPN y credenciales). Sirve para desarrollar el flujo antes
 * de apuntarlo a los reales (ver n8n-workflows/README.md).
 *
 * Dos modos:
 *   - Con COMETIDOS_FILE: lee el JSON { filas: [...] } que arma n8n con las filas
 *     ya validadas por el backend (backend/src/services/validar-cometidos.js, a
 *     partir de frontend/plantillas/plantilla-cometidos.xlsx) y corre un cometido
 *     por fila, uno tras otro. Cada fila trae fechas, diasActividad (días del
 *     Considerando), origen/región/movilización con el texto exacto de las
 *     opciones de RRHH, atribución, TD5, porcentaje y monto.
 *     El mock de RRHH solo reconoce los RUT de `FUNCIONARIOS_MOCK`
 *     (legacy-mocks/rrhh/shell.js): con cualquier otro, esa fila falla con
 *     "Funcionario no encontrado." y el resto sigue. La fila también queda como
 *     excepción si el monto que calcula RRHH no coincide con el del archivo o si
 *     un día de actividad no aparece en el modal de días.
 *   - Sin COMETIDOS_FILE (modo single): una sola fila armada con las variables
 *     de entorno de abajo, para pruebas rápidas.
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
 *                    (volumen `pdfs_data` del compose)
 *   CDP_URL          si se define, se conecta a un Chromium ya abierto
 *                    (p.ej. el de noVNC) en vez de lanzar uno propio
 *   HEADLESS         "false" para ver el navegador (solo local o vía CDP)
 *   SLOW_MO          ms de pausa antes de cada acción (solo para grabar/mirar)
 *   SCREENSHOT_DIR   dónde guardar la captura si falla (default: carpeta temporal)
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / PLAYWRIGHT_CHANNEL  usar un Chromium
 *                    o Chrome ya instalado en vez del que trae Playwright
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

const log = (msg) => console.error(`[cometido-completo] ${msg}`);
// Los errores de Playwright traen un volcado largo: el JSON de salida lleva solo la primera línea.
const primeraLinea = (err) => err.message.split("\n")[0];

// Los diálogos nativos (alert/confirm) bloquean el hilo de JS de la página. Un
// `page.on("dialog")` global los acepta apenas aparecen: esperarlos junto al
// click() con `Promise.all` deja el click colgado, porque la página no puede
// "asentarse" con un alert abierto.
function aceptarDialogos(page) {
  const alertas = [];
  page.on("dialog", async (dialog) => {
    alertas.push(dialog.message());
    await dialog.accept();
  });
  return alertas;
}

async function clickYEsperarAlerta(locator, alertas, { timeout = 5000 } = {}) {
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

// --- 1. SSD: crear el documento y obtener el N° de Proceso -----------------

async function crearDocumentoSsd(context, materia, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alertas = aceptarDialogos(page);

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
  const mensaje = await clickYEsperarAlerta(page.locator("#btnGrabar"), alertas);

  const match = /El Numero de Proceso es:(\d+)/.exec(mensaje);
  if (!match) throw new Error(`No se pudo leer el N° de Proceso del mensaje: "${mensaje}"`);

  await page.close();
  return match[1];
}

// --- 2. RRHH: llenar y grabar el cometido, imprimir la resolución ----------
//
// Así trabaja el funcionario a mano (indicado por Roberto): primero se empieza a
// llenar el cometido en RRHH y recién después se va a SSD a sacar el N° de
// Proceso, no al revés. Por eso son dos funciones: `iniciarCometidoRrhh` llena
// todo MENOS el N° de Proceso y deja la pestaña abierta (sin navegar, para no
// perder lo tipeado); `terminarCometidoRrhh` retoma esa misma pestaña cuando ya
// existe el N° de Proceso.

async function iniciarCometidoRrhh(context, fila, paso) {
  const { rut, fechaInicio, fechaTermino } = fila;
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alertas = aceptarDialogos(page);

  paso("RRHH: login");
  await page.goto(`${MOCKS_BASE_URL}/rrhh/index.html`, { waitUntil: "domcontentloaded" });
  await page.locator("#usuario").fill("automatizacion.ep02");
  await page.locator("#password").fill("mock");
  await page.locator("#btnIniciarSesion").click();

  paso(`RRHH: buscar funcionario (RUT ${rut})`);
  await page.waitForURL(/home\.html/);
  await page.goto(`${MOCKS_BASE_URL}/rrhh/crear-cometido-individual.html`);
  await page.locator("#rutFuncionario").fill(rut);

  const alertasPrevias = alertas.length;
  await page.locator("#btnBuscarFuncionario").click();
  const avanzo = await page
    .waitForURL(/consulta-datos-funcionario\.html/, { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!avanzo) {
    const mensaje = alertas.length > alertasPrevias ? alertas[alertas.length - 1] : "(sin alerta)";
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
  return { page, alertas, diasActividad: fila.diasActividad };
}

async function terminarCometidoRrhh(page, alertas, numeroProceso, diasActividad, paso) {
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
  await clickYEsperarAlerta(page.locator("#btnAgregarDias"), alertas);

  paso("RRHH: grabar cometido y capturar N° de Cometido");
  const mensajeGrabar = await clickYEsperarAlerta(page.locator("#btnGrabarCometido"), alertas);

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
    log(`popup.pdf() falló (¿no headless?), se guarda como HTML en su lugar: ${primeraLinea(err)}`);
    pdfPath = path.join(PDF_DIR, `resolucion_cometido_${numeroCometido}.html`);
    fs.writeFileSync(pdfPath, await popup.content());
  }
  await popup.close();

  const nombreFuncionario = await page.locator("#nombreFuncionario").inputValue();

  await page.close();
  return { numeroCometido, pdfPath, nombreFuncionario };
}

// --- 3. Firmador: subir la resolución y crear el flujo de firmas -----------

async function crearFlujoFirmador(context, numeroProceso, pdfPath, paso) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const alertas = aceptarDialogos(page);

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

  const mensaje = await clickYEsperarAlerta(page.locator("#btnConfirmarCrearFlujo"), alertas);
  await page.waitForURL(/bandeja-entrada\.html/);

  const matchExpediente = /Expediente:\s*(\d+)/.exec(mensaje);
  if (!matchExpediente) throw new Error(`No se pudo leer el N° de Expediente del mensaje: "${mensaje}"`);
  const numeroExpediente = matchExpediente[1];

  paso("Firmador: verificar que el expediente aparece en Bandeja Entrada");
  await page.locator(`#bandejaEntradaBody tr[data-expediente="${numeroExpediente}"]`).waitFor();

  await page.close();
  return numeroExpediente;
}

// --- orquestación de un cometido (una fila) ---------------------------------

async function procesarCometido(context, fila) {
  const pasos = [];
  const paso = (nombre) => {
    pasos.push(nombre);
    log(`[${fila.rut}] ${nombre}`);
  };

  const materia = `COMETIDO DE SERVICIO ${fila.motivo || "TRASLADO"} ${fila.rut} ${fila.fechaInicio} AL ${fila.fechaTermino}`.toUpperCase();

  const { page: paginaRrhh, alertas: alertasRrhh, diasActividad } = await iniciarCometidoRrhh(context, fila, paso);
  const numeroProceso = await crearDocumentoSsd(context, materia, paso);
  const { numeroCometido, pdfPath, nombreFuncionario } = await terminarCometidoRrhh(
    paginaRrhh,
    alertasRrhh,
    numeroProceso,
    diasActividad,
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
          log(`Fila RUT ${fila.rut} falló: ${primeraLinea(err)}`);
          resultados.push({ ok: false, rut: fila.rut, error: primeraLinea(err) });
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
        error: primeraLinea(err),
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
  console.log(JSON.stringify({ ok: false, error: primeraLinea(err) }));
  process.exit(1);
});
