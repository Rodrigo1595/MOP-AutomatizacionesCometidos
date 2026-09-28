#!/usr/bin/env node
/**
 * Automatización EP-01: ingresa a la app con un usuario/clave aleatorios y
 * cierra sesión. El login del frontend es un mock (acepta cualquier valor no
 * vacío y guarda el usuario en localStorage), así que las credenciales al azar
 * bastan para recorrer el flujo completo.
 *
 * Contrato con n8n (nodo Execute Command):
 *   - stdout: UNA línea JSON con el resultado ({ ok, usuario, pasos, ... }).
 *   - stderr: log legible para depurar.
 *   - exit code: 0 si todo pasó, 1 si algún paso falló.
 *
 * Variables de entorno (todas opcionales):
 *   APP_URL          URL de la app (default https://app.simple-cometidos-mop.cl)
 *   CDP_URL          si se define (p.ej. http://localhost:9222), se conecta a un
 *                    Chromium ya abierto en vez de lanzar uno propio
 *   HEADLESS         "false" para ver el navegador (solo local o vía CDP/noVNC)
 *   SCREENSHOT_DIR   dónde guardar la captura si falla (default: carpeta temporal)
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH  binario de Chromium (ya lo setea el compose)
 *   PLAYWRIGHT_CHANNEL                   "chrome" | "msedge" (útil en Windows local)
 *
 * Uso dentro del contenedor n8n:
 *   NODE_PATH=$(npm root -g) node /scripts/login-logout.js
 */
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const APP_URL = (process.env.APP_URL || "https://app.simple-cometidos-mop.cl").replace(/\/+$/, "");
const CDP_URL = process.env.CDP_URL || "";
const HEADLESS = process.env.HEADLESS !== "false";
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || os.tmpdir();

const log = (msg) => console.error(`[login-logout] ${msg}`);
const rand = (bytes) => crypto.randomBytes(bytes).toString("hex");

async function abrirNavegador() {
  if (CDP_URL) {
    log(`Conectando por CDP a ${CDP_URL}`);
    const browser = await chromium.connectOverCDP(CDP_URL);
    // Reutiliza el contexto por defecto del Chromium remoto (el que se ve en noVNC).
    const context = browser.contexts()[0] || (await browser.newContext());
    return { browser, context };
  }

  const launchOptions = {
    headless: HEADLESS,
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

async function main() {
  const usuario = `usuario.${rand(3)}`;
  const clave = rand(8);
  const pasos = [];
  const paso = (nombre) => {
    pasos.push(nombre);
    log(nombre);
  };

  const { browser, context } = await abrirNavegador();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    paso(`Abrir ${APP_URL}`);
    await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();

    paso(`Ingresar credenciales aleatorias (${usuario})`);
    await page.locator("#usuario").fill(usuario);
    await page.locator("#clave").fill(clave);
    await page.getByRole("button", { name: "Ingresar" }).click();

    paso("Verificar redirección a home y usuario en el badge");
    await page.waitForURL(/features\/home\/home\.html/);
    await page.locator(".user-badge strong").filter({ hasText: usuario }).waitFor();

    paso("Abrir menú lateral y cerrar sesión");
    // El sidebar es off-canvas: hay que abrirlo con el botón hamburguesa antes.
    await page.getByRole("button", { name: "Abrir menú de navegación" }).click();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();

    paso("Verificar vuelta al login y sesión limpia");
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    const guardado = await page.evaluate(() => localStorage.getItem("mop_user"));
    if (guardado !== null) {
      throw new Error(`mop_user seguía en localStorage tras cerrar sesión: ${guardado}`);
    }

    console.log(JSON.stringify({ ok: true, app: APP_URL, usuario, pasos }));
  } catch (err) {
    const captura = path.join(SCREENSHOT_DIR, `login-logout-error-${Date.now()}.png`);
    await page.screenshot({ path: captura, fullPage: true }).catch(() => {});
    console.log(
      JSON.stringify({
        ok: false,
        app: APP_URL,
        usuario,
        pasos,
        errorEnPaso: pasos[pasos.length - 1],
        error: err.message.split("\n")[0],
        captura,
      })
    );
    process.exitCode = 1;
  } finally {
    // Con CDP no cerramos el Chromium remoto (es el del monitor noVNC): solo la pestaña.
    if (CDP_URL) await page.close().catch(() => {});
    else await browser.close();
  }
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: err.message.split("\n")[0] }));
  process.exit(1);
});
