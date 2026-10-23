// El mock solo "conoce" a estos funcionarios ficticios (RUT con dígito
// verificador válido, sin relación con personas reales). El primero es el RUT
// de ejemplo de la plantilla de carga. Cualquier otro RUT debe devolver "no
// encontrado", para que el flujo se comporte como una búsqueda real en vez de
// aceptar cualquier cosa.
const FUNCIONARIOS_MOCK = [
  { rutPrefijo: "11111111", nombre: "PEREZ GONZALEZ JUAN ANDRES" }, // 11111111-1
  { rutPrefijo: "22222222", nombre: "SOTO MUNOZ MARIA ISABEL" }, // 22222222-2
  { rutPrefijo: "12345678", nombre: "ROJAS DIAZ PEDRO ANTONIO" }, // 12345678-5
];

function limpiarRut(rut) {
  return (rut || "").replace(/[^0-9kK]/g, "").toUpperCase();
}

function buscarFuncionarioMock(rut) {
  const limpio = limpiarRut(rut);
  return FUNCIONARIOS_MOCK.find((f) => limpio.startsWith(f.rutPrefijo)) || null;
}

(function () {
  const header = document.getElementById("rrhhHeader");
  const footer = document.getElementById("rrhhFooter");
  if (!header || !footer) return;

  const usuario = (localStorage.getItem("rrhh_mock_user") || "usuario de prueba").toUpperCase();

  header.innerHTML = `
    <header class="app-header">
      <h1>Sistema de Recursos Humanos</h1>
      <div class="bienvenido">
        <div class="nombre">Bienvenido(a): ${usuario}</div>
        <div class="org">DIRECCION DE VIALIDAD<br />DE VALPARAISO</div>
      </div>
    </header>
    <div class="accent-bar"><span class="blue"></span><span class="red"></span></div>

    <nav class="app-nav">
      <div class="nav-left">
        <a href="home.html">⌂ Inicio</a>
        <div class="nav-dropdown">
          <a href="#" id="viaticosToggle">▤ Viáticos ▾</a>
          <div class="nav-dropdown-panel" id="viaticosPanel">
            <a href="#" data-noop>Consulta Cometido</a>
            <a href="crear-cometido-individual.html">Crear Cometido Individual</a>
            <a href="#" data-noop>Crear Cometido Colectivo</a>
            <a href="#" data-noop>Crear Cometidos Modificatorios</a>
            <a href="#" data-noop>Crear Cometidos por Diferencia de Valor</a>
          </div>
        </div>
        <a href="index.html" id="salir">✕ Salir</a>
      </div>
      <div class="nav-right">
        <a href="#" data-noop>ⓘ Ayuda</a>
      </div>
    </nav>
  `;

  footer.innerHTML = `
    <footer class="app-footer">
      Ministerio de Obras Públicas | Gobierno de Chile<br />
      Subdivisión de Tecnologías de la Información y Telecomunicaciones<br />
      - V 5.1 - 13 Julio 2026
    </footer>
    <div class="accent-bar"><span class="blue"></span><span class="red"></span></div>
  `;

  const viaticosToggle = document.getElementById("viaticosToggle");
  const viaticosPanel = document.getElementById("viaticosPanel");
  viaticosToggle.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    viaticosPanel.classList.toggle("open");
  });
  document.addEventListener("click", () => viaticosPanel.classList.remove("open"));

  document.querySelectorAll("[data-noop]").forEach((el) => {
    el.addEventListener("click", (e) => e.preventDefault());
  });
})();
