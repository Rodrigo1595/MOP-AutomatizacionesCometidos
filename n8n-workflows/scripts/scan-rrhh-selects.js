#!/usr/bin/env node
/**
 * Escaneo de parámetros de RRHH (EP-02, CLAUDE.md "TODO: mantenedor de
 * parámetros"): entra a RRHH real (personal.mop.gob.cl, vía VPN), busca un RUT
 * y en la pantalla ConsultaDatosFuncionario captura todo lo seleccionable
 * (los <select>, los buscadores de Atribución y TD5 y las casillas de Región
 * Cometido) para armar un catálogo con la misma forma que
 * backend/data/catalogos.json. El último escaneo está en
 * n8n-workflows/scripts/_scan/.
 *
 * Contrato de salida: UNA línea JSON a stdout con
 *   { ok, selects: [...], atribucion, td5, regionCometido, pasos, archivos }
 * y los archivos de depuración (HTML + captura) en SCAN_DIR, que NO se
 * versionan porque traen datos del funcionario buscado.
 *
 * Variables de entorno:
 *   RRHH_USUARIO / RRHH_CLAVE   credenciales de RRHH (obligatorias)
 *   RUT_BUSQUEDA     RUT de un funcionario real, sin dígito verificador (obligatorio)
 *   RRHH_URL         default "https://personal.mop.gob.cl"
 *   SCAN_DIR         carpeta para el HTML y la captura (default "/scripts/_scan")
 *   CDP_URL / HEADLESS / SLOW_MO   igual que cometido-completo.js
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const RRHH_URL = (process.env.RRHH_URL || "https://personal.mop.gob.cl").replace(/\/+$/, "");
const RRHH_USUARIO = process.env.RRHH_USUARIO || "";
const RRHH_CLAVE = process.env.RRHH_CLAVE || "";
const RUT_BUSQUEDA = process.env.RUT_BUSQUEDA || "";
const SCAN_DIR = process.env.SCAN_DIR || "/scripts/_scan";
const CDP_URL = process.env.CDP_URL || "";
const HEADLESS = process.env.HEADLESS !== "false";
const SLOW_MO = Number(process.env.SLOW_MO || 0);

const log = (msg) => console.error(`[scan-rrhh] ${msg}`);

async function abrirNavegador() {
  if (CDP_URL) {
    const browser = await chromium.connectOverCDP(CDP_URL, { slowMo: SLOW_MO });
    const context = browser.contexts()[0] || (await browser.newContext());
    return { browser, context };
  }
  const browser = await chromium.launch({
    headless: HEADLESS,
    slowMo: SLOW_MO,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  const context = await browser.newContext();
  return { browser, context };
}

// Enumera todos los <select> de la página sin depender de sus ids.
async function enumerarSelects(page) {
  return page.evaluate(() => {
    function etiquetaDe(select) {
      if (select.id) {
        const porFor = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
        if (porFor) return porFor.textContent.trim();
      }
      const labelAncestro = select.closest("label");
      if (labelAncestro) return labelAncestro.textContent.replace(select.textContent, "").trim();
      // Si no hay <label>: el texto más cercano antes del select.
      let nodo = select.previousElementSibling;
      while (nodo) {
        const texto = nodo.textContent.trim();
        if (texto) return texto;
        nodo = nodo.previousElementSibling;
      }
      const padre = select.parentElement;
      if (padre) {
        const texto = padre.textContent.replace(select.textContent, "").trim();
        if (texto) return texto;
      }
      return null;
    }

    return Array.from(document.querySelectorAll("select")).map((select) => ({
      id: select.id || null,
      name: select.name || null,
      etiqueta: etiquetaDe(select),
      opciones: Array.from(select.options).map((o) => ({ valor: o.value, texto: o.textContent.trim() })),
    }));
  });
}

// Los modales de Atribución y TD5 son de Bootstrap (`class="modal show"`).
// Cada fila trae sus datos como argumentos del `onclick` del botón de
// selección; se leen de ahí en vez de las columnas de texto, que pueden traer
// comas o caracteres raros.

async function cerrarModal(page, modalSelector) {
  const cerrar = page.locator(`${modalSelector} button:has-text("Cerrar")`).first();
  if (await cerrar.count()) {
    await cerrar.click({ timeout: 2000 }).catch(() => {});
  } else {
    await page.locator(`${modalSelector} [data-bs-dismiss="modal"]`).first().click({ timeout: 2000 }).catch(() => {});
  }
  await page.waitForTimeout(300);
}

async function escanearAtribucion(page) {
  await page.locator("#btnModalConfiere").click({ timeout: 5000 });
  await page.locator("#modal_confiere.show").waitFor({ timeout: 5000 });
  await page.waitForTimeout(500); // la tabla se llena por JS al abrir el modal

  const onclicks = await page
    .locator("#resultado_confiere button")
    .evaluateAll((botones) => botones.map((b) => b.getAttribute("onclick") || ""));

  const atribuciones = onclicks
    .map((raw) => {
      const m = /seleccion_confiere\((\d+),\s*(\d+),\s*(\d+),\s*'([^']*)'\)/.exec(raw);
      if (!m) return null;
      return { id: m[1], servicio: m[2], region: m[3], descripcion: m[4] };
    })
    .filter(Boolean);

  await cerrarModal(page, "#modal_confiere");
  return atribuciones;
}

async function escanearTd5(page) {
  await page.locator("#btnModalTd5").click({ timeout: 5000 });
  await page.locator("#modal_td5.show").waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);

  const onclicks = await page
    .locator("#resultado_td button")
    .evaluateAll((botones) => botones.map((b) => b.getAttribute("onclick") || ""));

  const td5s = onclicks
    .map((raw) => {
      const m = /seleccion_td5\((-?\d+),\s*(-?\d+),\s*(-?\d+),\s*'([^']*)',\s*(\d+),\s*(-?\d+),\s*'([^']*)',\s*'([^']*)',\s*(\d+)\)/.exec(
        raw
      );
      if (!m) return null;
      return {
        id: m[1],
        lineaId: m[2],
        numero: m[3],
        descripcion: m[4],
        anio: m[5],
        saldo: m[6],
        controlaSaldo: m[7],
        centroCosto: m[8],
        centroCostoId: m[9],
      };
    })
    .filter(Boolean);

  await cerrarModal(page, "#modal_td5");
  return td5s;
}

async function main() {
  const faltan = [
    ["RRHH_USUARIO", RRHH_USUARIO],
    ["RRHH_CLAVE", RRHH_CLAVE],
    ["RUT_BUSQUEDA", RUT_BUSQUEDA],
  ]
    .filter(([, valor]) => !valor)
    .map(([nombre]) => nombre);
  if (faltan.length) throw new Error(`Faltan variables de entorno: ${faltan.join(", ")}`);

  fs.mkdirSync(SCAN_DIR, { recursive: true });
  const pasos = [];
  const paso = (nombre) => {
    pasos.push(nombre);
    log(nombre);
  };

  const { browser, context } = await abrirNavegador();
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  try {
    paso("Login RRHH");
    await page.goto(RRHH_URL, { waitUntil: "domcontentloaded" });
    await page.locator("#iduser").fill(RRHH_USUARIO);
    await page.locator("#idpassword").fill(RRHH_CLAVE);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/home|inicio/i, { timeout: 15000 }).catch(() => {});

    paso(`Buscar funcionario (RUT ${RUT_BUSQUEDA}) para llegar a ConsultaDatosFuncionario`);
    await page.goto(`${RRHH_URL}/Viatico/FormCreaViatico`, { waitUntil: "domcontentloaded" });
    // El campo es type="number" y pide el RUT sin dígito verificador.
    await page.locator("#txtRut").fill(RUT_BUSQUEDA.split("-")[0]);
    await Promise.all([
      page.waitForURL(/ConsultaDatosFuncionario/i, { timeout: 15000 }).catch(() => {}),
      page.locator("#btnBuscarUsuario").click(),
    ]);
    await page.waitForTimeout(1500);

    // El TD5 exige Fecha Inicio/Término antes de buscarse. Son <input
    // type="date">: el valor va en formato AAAA-MM-DD.
    paso("Completar Fecha Inicio/Término (requisito para buscar TD5)");
    const hoy = new Date();
    const enUnaSemana = new Date(hoy.getTime() + 7 * 24 * 60 * 60 * 1000);
    const comoISO = (d) => d.toISOString().slice(0, 10);
    await page.locator("#txtFechaInicio").fill(comoISO(hoy));
    await page.locator("#txtFechaTermino").fill(comoISO(enUnaSemana));

    paso("Volcar HTML + captura + enumerar selects");
    fs.writeFileSync(path.join(SCAN_DIR, "consulta-datos-funcionario.html"), await page.content());
    await page.screenshot({ path: path.join(SCAN_DIR, "consulta-datos-funcionario.png"), fullPage: true });
    const selects = await enumerarSelects(page);

    paso("Atribución");
    const atribucion = await escanearAtribucion(page).catch((err) => {
      log(`Atribución no encontrada: ${err.message.split("\n")[0]}`);
      return null;
    });

    paso("TD5");
    const td5 = await escanearTd5(page).catch((err) => {
      log(`TD5 no encontrado: ${err.message.split("\n")[0]}`);
      return null;
    });

    paso("Región Cometido (casillas)");
    const regionCometido = await page
      .locator('input[type="checkbox"][id^="cheregion"]')
      .evaluateAll((casillas) =>
        casillas.map((c) => ({
          id: c.id,
          texto: (document.querySelector(`label[for="${c.id}"]`)?.textContent || "").trim(),
        }))
      )
      .catch(() => null);

    console.log(
      JSON.stringify({
        ok: true,
        selects,
        atribucion,
        td5,
        regionCometido,
        pasos,
        archivos: {
          html: path.join(SCAN_DIR, "consulta-datos-funcionario.html"),
          screenshot: path.join(SCAN_DIR, "consulta-datos-funcionario.png"),
        },
      })
    );
  } catch (err) {
    console.log(JSON.stringify({ ok: false, pasos, error: err.message.split("\n")[0] }));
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
