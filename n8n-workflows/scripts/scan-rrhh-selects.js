#!/usr/bin/env node
/**
 * Escaneo de parámetros RRHH (EP-02, CLAUDE.md "TODO: mantenedor de
 * parámetros"): se conecta a RRHH (real o al mock, según BASE_URL), busca un
 * RUT y, en la pantalla ConsultaDatosFuncionario, captura TODO lo
 * seleccionable -- selects, y los buscadores de Atribución/TD5 si existen
 * con los ids que usamos en el mock -- para armar un catálogo con la MISMA
 * forma que backend/data/catalogos.json (numero/descripcion, nombre/rrhh,
 * texto exacto de cada opción).
 *
 * OJO -- esto es un escaneo en dos fases porque los `id` reales de RRHH
 * NUNCA se confirmaron contra el HTML real (el mock se reconstruyó desde
 * capturas de pantalla, no desde el DOM): ver legacy-mocks/README.md.
 *   - Fase 1 (siempre segura): enumera TODOS los <select> de la página de
 *     forma genérica (no depende de ids), más una captura de pantalla y un
 *     volcado del HTML completo a SCAN_DIR.
 *   - Fase 2 (best-effort): intenta los buscadores de Atribución y TD5 con
 *     los ids que usamos en el mock (#btnBuscarAtribucion, #modalAtribucion,
 *     etc.) -- si la página real no los tiene, esta fase falla sola y queda
 *     registrada en el JSON de salida como `atribucion: null` / `td5: null`,
 *     sin tumbar el resto del escaneo. Hay que revisar el HTML volcado en la
 *     fase 1 y ajustar esta fase a mano si no calza.
 *
 * Contrato de salida: UNA línea JSON a stdout con
 *   { ok, selects: [...], atribucion, td5, regionCometido, pasos }
 * y los archivos de depuración en SCAN_DIR (html + png).
 *
 * Variables de entorno:
 *   MOCKS_BASE_URL   default "http://legacy-mocks" (mock). Para la RRHH real
 *                    usar la URL real de login, ej
 *                    "https://personal.mop.gob.cl" (vía VPN).
 *   RRHH_USUARIO / RRHH_CLAVE   credenciales de login de RRHH
 *   RUT_BUSQUEDA     RUT a buscar en "Crear Cometido Individual" para llegar
 *                    a ConsultaDatosFuncionario (default "20529998k", el del
 *                    mock -- cambiar por un RUT real válido para Hernán)
 *   SCAN_DIR         carpeta para el HTML/captura de depuración (default
 *                    "/scripts/_scan")
 *   CDP_URL / HEADLESS / SLOW_MO   igual que cometido-completo.js
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const MOCKS_BASE_URL = (process.env.MOCKS_BASE_URL || "http://legacy-mocks").replace(/\/+$/, "");
// SITIO_REAL=true -- apunta al RRHH real (login via UI por texto, no por
// rutas del mock). Requiere VPN activa con acceso a personal.mop.gob.cl.
const SITIO_REAL = process.env.SITIO_REAL === "true";
const RRHH_USUARIO = process.env.RRHH_USUARIO || "automatizacion.ep02";
const RRHH_CLAVE = process.env.RRHH_CLAVE || "mock";
const RUT_BUSQUEDA = process.env.RUT_BUSQUEDA || "20529998k";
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

// --- Fase 1: enumeración genérica de <select> --------------------------------

async function enumerarSelects(page) {
  return page.evaluate(() => {
    function etiquetaDe(select) {
      if (select.id) {
        const porFor = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
        if (porFor) return porFor.textContent.trim();
      }
      const labelAncestro = select.closest("label");
      if (labelAncestro) return labelAncestro.textContent.replace(select.textContent, "").trim();
      // Heurística: el texto más cercano antes del select en el DOM (hermano
      // previo, o del contenedor padre).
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

// --- Fase 2: Atribución / TD5 (best-effort, ids del mock) -------------------

async function intentarBuscador(page, { botonBuscar, modal, inputBuscar, filas }) {
  try {
    await page.locator(botonBuscar).click({ timeout: 3000 });
    await page.locator(`${modal}:not(.hidden)`).waitFor({ timeout: 3000 });
    if (inputBuscar) {
      await page.locator(inputBuscar).fill("");
      await page.waitForTimeout(300);
    }
    const resultados = await page.locator(filas).allInnerTexts();
    // Escape no cierra el modal del mock (no tiene listener de teclado) --
    // se cierra con el botón real ("Cerrar"/data-close) y, si no existe, con
    // un click fuera de la caja (en el overlay) como respaldo.
    const cerrar = page.locator(`${modal} [data-close], ${modal} button:has-text("Cerrar")`).first();
    if (await cerrar.count()) await cerrar.click({ timeout: 2000 }).catch(() => {});
    else await page.locator(modal).click({ position: { x: 5, y: 5 }, timeout: 2000 }).catch(() => {});
    await page.locator(`${modal}.hidden, ${modal}[hidden], ${modal}:not(:visible)`).first().waitFor({ timeout: 2000 }).catch(() => {});
    return resultados.map((r) => r.split("\t").map((c) => c.trim()));
  } catch (err) {
    log(`Buscador ${modal} no encontrado o con otra estructura: ${err.message.split("\n")[0]}`);
    return null;
  }
}

// --- Fase 2 real: Atribución / TD5 (ids confirmados por inspección el
// 2026-11-02 contra personal.mop.gob.cl) ------------------------------------
//
// Ninguno de los dos modales usa una clase ".hidden" como el mock: aparecen
// con `class="modal show"` + `style="display:block"`. Cada fila de resultado
// trae sus datos reales como argumentos de la función `onclick` del botón de
// selección (`seleccion_confiere(...)` / `seleccion_td5(...)`), así que se
// leen de ahí en vez de parsear columnas de texto (más confiable: evita
// romperse si una descripción trae comas o caracteres raros).

async function cerrarModalReal(page, modalSelector) {
  const cerrar = page.locator(`${modalSelector} button:has-text("Cerrar")`).first();
  if (await cerrar.count()) {
    await cerrar.click({ timeout: 2000 }).catch(() => {});
  } else {
    // Respaldo: algunos modales Bootstrap cierran con [data-bs-dismiss="modal"].
    await page
      .locator(`${modalSelector} [data-bs-dismiss="modal"]`)
      .first()
      .click({ timeout: 2000 })
      .catch(() => {});
  }
  await page.waitForTimeout(300);
}

async function escanearAtribucionReal(page) {
  await page.locator("#btnModalConfiere").click({ timeout: 5000 });
  await page.locator("#modal_confiere.show").waitFor({ timeout: 5000 });
  await page.waitForTimeout(500); // la tabla se llena via JS al abrir, no es instantaneo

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

  await cerrarModalReal(page, "#modal_confiere");
  return atribuciones;
}

async function escanearTd5Real(page) {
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

  await cerrarModalReal(page, "#modal_td5");
  return td5s;
}

async function main() {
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
    // SITIO_REAL=true -> MOCKS_BASE_URL es la URL real de login tal cual
    // (ej. https://personal.mop.gob.cl), sin la ruta /rrhh/... del mock.
    const urlLogin = SITIO_REAL ? MOCKS_BASE_URL : `${MOCKS_BASE_URL}/rrhh/index.html`;
    await page.goto(urlLogin, { waitUntil: "domcontentloaded" });
    if (SITIO_REAL) {
      // Ids reales confirmados por inspección el 2026-10-23 (formulario
      // "Iniciar sesión", action /Home/Index): el mock usaba otros ids,
      // nunca se habían confirmado contra el HTML real hasta ahora.
      await page.locator("#iduser").fill(RRHH_USUARIO);
      await page.locator("#idpassword").fill(RRHH_CLAVE);
      await page.locator('button[type="submit"]').click();
    } else {
      await page.locator("#usuario").fill(RRHH_USUARIO);
      await page.locator("#password").fill(RRHH_CLAVE);
      await page.locator("#btnIniciarSesion").click();
    }

    paso(`Buscar funcionario (RUT ${RUT_BUSQUEDA}) para llegar a ConsultaDatosFuncionario`);
    await page.waitForURL(/home|inicio/i, { timeout: 15000 }).catch(() => {});
    if (SITIO_REAL) {
      // No conocemos los ids reales del menú -- se navega por texto visible
      // (confirmado contra capturas), no por id.
      await page.getByText("Viáticos", { exact: false }).first().click({ timeout: 10000 });
      await page.getByText("Crear Cometido Individual", { exact: false }).first().click({ timeout: 10000 });
    } else {
      await page.goto(`${MOCKS_BASE_URL}/rrhh/crear-cometido-individual.html`).catch(() => {});
    }
    if (SITIO_REAL) {
      // Ids reales confirmados por inspeccion el 2026-11-02 en
      // /Viatico/FormCreaViatico: el campo es type="number" y pide el RUT
      // "sin digito" (sin el digito verificador).
      await page.locator("#txtRut").fill(RUT_BUSQUEDA);
      // El formulario postea de verdad a /Viatico/ConsultaDatosFuncionario
      // (action="...", method="post"), no es un fetch/AJAX como el mock.
      await Promise.all([
        page.waitForURL(/ConsultaDatosFuncionario/i, { timeout: 15000 }).catch(() => {}),
        page.locator("#btnBuscarUsuario").click(),
      ]);
    } else {
      await page.locator("#rutFuncionario").fill(RUT_BUSQUEDA);
      await page.locator("#btnBuscarFuncionario").click();
    }
    await page.waitForTimeout(1500);

    if (SITIO_REAL) {
      // El TD5 exige Fecha Inicio/Termino llenas antes de poder buscarse
      // (confirmado: el sistema real tira un aviso si están vacías). Son
      // inputs HTML5 type="date" -- el value va en formato AAAA-MM-DD, no
      // en el dd-mm-aaaa que se ve en pantalla.
      paso("Completar Fecha Inicio/Termino (requisito para buscar TD5)");
      const hoy = new Date();
      const enUnaSemana = new Date(hoy.getTime() + 7 * 24 * 60 * 60 * 1000);
      const comoISO = (d) => d.toISOString().slice(0, 10);
      await page.locator("#txtFechaInicio").fill(comoISO(hoy));
      await page.locator("#txtFechaTermino").fill(comoISO(enUnaSemana));
    }

    paso("Fase 1: volcar HTML + captura + enumerar selects");
    fs.writeFileSync(path.join(SCAN_DIR, "consulta-datos-funcionario.html"), await page.content());
    await page.screenshot({ path: path.join(SCAN_DIR, "consulta-datos-funcionario.png"), fullPage: true });
    const selects = await enumerarSelects(page);

    paso("Fase 2: Atribución");
    let atribucion = null;
    try {
      atribucion = SITIO_REAL
        ? await escanearAtribucionReal(page)
        : await intentarBuscador(page, {
            botonBuscar: "#btnBuscarAtribucion",
            modal: "#modalAtribucion",
            inputBuscar: "#buscarAtribucionInput",
            filas: "#atribucionResultados tr",
          });
    } catch (err) {
      log(`Atribución no encontrada: ${err.message.split("\n")[0]}`);
    }

    paso("Fase 2: TD5");
    let td5 = null;
    try {
      td5 = SITIO_REAL
        ? await escanearTd5Real(page)
        : await intentarBuscador(page, {
            botonBuscar: "#btnBuscarTd5",
            modal: "#modalTd5",
            inputBuscar: "#buscarTd5Input",
            filas: "#td5Resultados tr",
          });
    } catch (err) {
      log(`TD5 no encontrado: ${err.message.split("\n")[0]}`);
    }

    paso("Fase 2: Región Cometido (checkboxes, best-effort)");
    let regionCometido = null;
    try {
      regionCometido = await page.evaluate(() => {
        const fieldset = Array.from(document.querySelectorAll("label")).find((l) =>
          l.textContent.trim().toLowerCase().startsWith("región cometido")
        )?.closest("div");
        if (!fieldset) return null;
        return Array.from(fieldset.querySelectorAll('input[type="checkbox"]')).map((c) => {
          const label = c.closest("label");
          return label ? label.textContent.trim() : c.id;
        });
      });
    } catch (err) {
      log(`Región Cometido no encontrada: ${err.message.split("\n")[0]}`);
    }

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
