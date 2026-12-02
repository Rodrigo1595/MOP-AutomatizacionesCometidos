// Utilidades comunes de los sistemas simulados (ambiente QA). Todos los datos son
// ficticios. Los tres sistemas comparten origen (http://legacy-mocks), asi que
// comparten localStorage: SSD deja ahi sus documentos y Firmador los busca.
(function () {
  "use strict";

  const QA = {};

  // Franja amarilla arriba de cada pagina: nadie confunde esto con un sistema real.
  QA.franja = function () {
    const div = document.createElement("div");
    div.className = "qa-franja";
    div.textContent = "AMBIENTE DE PRUEBAS (QA) · Sistema simulado con datos ficticios · No es un sistema oficial";
    document.body.prepend(div);
  };

  // Numeros unicos aunque se borre el navegador: salen de la hora (segundos), con
  // 9 digitos y un primer digito por sistema. cometidos.numero_proceso_ssd es UNIQUE
  // en la BD: un contador en localStorage volveria a empezar y chocaria.
  QA.numero = function (primerDigito) {
    const segundos = Math.floor(Date.now() / 1000) % 100000000;
    return String(primerDigito) + String(segundos).padStart(8, "0");
  };

  QA.leer = function (clave) {
    try {
      return JSON.parse(localStorage.getItem(clave) || "null");
    } catch (e) {
      return null;
    }
  };
  QA.guardar = function (clave, valor) {
    localStorage.setItem(clave, JSON.stringify(valor));
  };

  // Sin tildes, sin mayusculas y con espacios simples (buscadores).
  QA.normalizar = function (s) {
    return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  };

  // --- Modales al estilo Bootstrap (el RPA espera la clase .show) -------------
  QA.abrirModal = function (id) {
    document.getElementById(id).classList.add("show");
  };
  QA.cerrarModal = function (id) {
    document.getElementById(id).classList.remove("show");
  };

  // Aviso en un modal propio de la pagina (no un alert nativo), como los avisos de
  // RRHH: el RPA lee `.modal.show .modal-body` y cierra con el boton del pie.
  QA.aviso = function (texto, titulo, id) {
    id = id || "modal_aviso";
    let modal = document.getElementById(id);
    if (!modal) {
      modal = document.createElement("div");
      modal.className = "modal";
      modal.id = id;
      modal.innerHTML =
        '<div class="modal-dialog" style="max-width:460px"><div class="modal-header"></div>' +
        '<div class="modal-body"></div><div class="modal-footer"><button type="button">Aceptar</button></div></div>';
      modal.querySelector(".modal-footer button").addEventListener("click", function () {
        modal.classList.remove("show");
      });
      document.body.appendChild(modal);
    }
    modal.querySelector(".modal-header").textContent = titulo || "Aviso";
    modal.querySelector(".modal-body").textContent = texto;
    modal.classList.add("show");
  };

  // --- Funcionarios ficticios ---------------------------------------------------
  // Cualquier RUT valido existe y siempre tiene el mismo nombre (sale de sus
  // digitos), asi sirve cualquier planilla de prueba. Excepcion a proposito:
  // 11.111.111-1 "no existe", para mostrar una fila que falla.
  const NOMBRES = ["CAMILA", "JAVIERA", "VALENTINA", "FERNANDA", "CONSTANZA", "DANIELA", "CATALINA", "FRANCISCA",
    "MATIAS", "SEBASTIAN", "NICOLAS", "FELIPE", "TOMAS", "IGNACIO", "CRISTOBAL", "VICENTE"];
  const APELLIDOS = ["ARAYA", "BRAVO", "CARRASCO", "DIAZ", "ESPINOZA", "FUENTES", "GALLARDO", "HERRERA", "ITURRA",
    "JARA", "LAGOS", "MORALES", "NAVARRO", "ORELLANA", "PIZARRO", "QUIROZ", "RIQUELME", "SEPULVEDA", "TAPIA", "VERGARA"];
  const CALIDADES = ["CONTRATA", "PLANTA", "CODIGO DEL TRABAJO"];
  const RUT_INEXISTENTE = "11111111";

  QA.funcionario = function (rutSinDv) {
    const rut = String(rutSinDv || "").replace(/\D/g, "");
    if (!rut || rut === RUT_INEXISTENTE) return null;
    let h = 7;
    for (const c of rut) h = (h * 31 + Number(c)) % 1000003;
    const nombre = NOMBRES[h % NOMBRES.length];
    const ap1 = APELLIDOS[Math.floor(h / 16) % APELLIDOS.length];
    const ap2 = APELLIDOS[Math.floor(h / 320) % APELLIDOS.length];
    return {
      rut: rut,
      nombre: nombre + " " + ap1 + " " + ap2,
      calidad: CALIDADES[h % CALIDADES.length],
      grado: String(10 + (h % 12)),
      estamento: h % 2 ? "TECNICO" : "ADMINISTRATIVO",
    };
  };

  window.QA = QA;
  document.addEventListener("DOMContentLoaded", QA.franja);
})();
