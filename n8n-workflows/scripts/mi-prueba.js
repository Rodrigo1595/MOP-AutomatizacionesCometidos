const { chromium } = require("playwright");

// Si se define CDP_URL, se conecta al Chrome visible en noVNC (vpn-connector)
// en vez de abrir uno invisible. Así se puede grabar la automatización
// corriendo "sola" al disparar el workflow desde n8n.
const CDP_URL = process.env.CDP_URL || "";

// Pausa en milisegundos antes de cada acción de Playwright (clic, fill, etc.),
// solo para que un humano pueda seguirla con los ojos al grabar. En una
// automatización real esto no debe usarse: solo la hace más lenta sin motivo.
const SLOW_MO = Number(process.env.SLOW_MO || 0);

async function main() {
  let browser, context, page;
  try {
    if (CDP_URL) {
      browser = await chromium.connectOverCDP(CDP_URL, { slowMo: SLOW_MO });
      context = browser.contexts()[0] || (await browser.newContext());
    } else {
      browser = await chromium.launch({
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        args: ["--no-sandbox"],
        slowMo: SLOW_MO,
      });
      context = await browser.newContext();
    }
    page = await context.newPage();
    await page.goto("https://app.simple-cometidos-mop.cl");

    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();

    await page.locator("#usuario").fill("mi.usuario");
    await page.locator("#clave").fill("cualquier-clave-123");

    await page.getByRole("button", { name: "Ingresar" }).click();

    await page.waitForURL(/features\/home\/home\.html/);

    console.log("Título después de ingresar:", await page.title());

    // NUEVO: leer el dato directamente de donde la app lo guarda
    const guardado = await page.evaluate(() => localStorage.getItem("mop_user"));
    console.log("Guardado en localStorage:", guardado);

    // Abrir el menú lateral (está oculto hasta hacer clic en el hamburguesa)
    await page.getByRole("button", { name: "Abrir menú de navegación" }).click();

    // Hacer clic en "Cerrar sesión"
    await page.getByRole("button", { name: "Cerrar sesión" }).click();

    // Esperar a volver a la pantalla de login
    await page.getByRole("heading", { name: "Iniciar sesión" }).waitFor();

    // Validar que el dato ya NO está en localStorage
    const guardadoDespues = await page.evaluate(() => localStorage.getItem("mop_user"));
    console.log("localStorage después de cerrar sesión:", guardadoDespues);
  } finally {
    // OJO: browser.close() en modo CDP NO mata el Chrome de noVNC (verificado):
    // solo corta la conexión de Playwright. Si no se llama, el proceso de Node
    // se queda colgado esperando por el socket CDP y n8n nunca ve que terminó.
    // El finally asegura que esto corra también si algo falla a mitad de camino,
    // para no dejar pestañas colgando en el Chrome visible de noVNC.
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});