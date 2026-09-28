const { chromium } = require("playwright");

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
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

  await browser.close();
}

main();