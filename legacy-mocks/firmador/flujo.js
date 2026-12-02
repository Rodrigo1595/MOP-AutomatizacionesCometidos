// Firmador simulado: creacion del flujo de firmas. Imita lo que usa
// n8n-workflows/scripts/cometido-completo.js en el sistema real.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);

  // Personas ficticias. Hay nombres parecidos a proposito: el RPA solo acepta la
  // sugerencia con el nombre completo, nunca "la primera".
  const PERSONAS = [
    "ANA MARÍA SOTO VERA - Jefa Unidad de Recursos Humanos",
    "ANA SOTO PINO - Analista de Personal",
    "JORGE PÉREZ LAGOS - Director Regional (S)",
    "JORGE PÉREZ - Encargado de Bodega",
    "CLAUDIA ROJAS MUÑOZ - Jefa Departamento de Administración",
    "PATRICIO NÚÑEZ ARAYA - Abogado Regional",
    "MARCELA FUENTES ROJAS - Secretaria Dirección Regional",
  ];
  const OFICINAS = {
    VALPARAISO: ["Resoluciones RCF Valparaíso", "Oficina de Partes Valparaíso"],
    METROPOLITANA: ["Resoluciones RCF Santiago", "Oficina de Partes Santiago"],
    BIOBIO: ["Resoluciones RCF Concepción", "Oficina de Partes Concepción"],
  };

  const estado = { documento: null, anexos: [], responsables: [], elegido: null };

  document.querySelectorAll("[data-cerrar]").forEach((b) =>
    b.addEventListener("click", () => QA.cerrarModal(b.getAttribute("data-cerrar")))
  );

  // --- Documento SSD por N° de Proceso --------------------------------------------
  $("btnBussd").addEventListener("click", () => {
    const n = $("inp_nroproceso").value.trim();
    ["inp_materia", "inp_tiposdd", "inp_destino"].forEach((id) => ($(id).value = ""));
    // Como el real, la respuesta llega un momento despues.
    setTimeout(() => {
      const doc = (QA.leer("qa-ssd-documentos") || {})[n];
      if (!doc) {
        QA.aviso("No se encontró un documento SSD con el N° de Proceso " + n + ".");
        return;
      }
      $("inp_materia").value = doc.materia;
      $("inp_tiposdd").value = doc.tipo;
      $("inp_destino").value = doc.enviadoA;
    }, 400);
  });

  // --- Cargadores (solo se muestra el nombre: no se sube nada a ningun servidor) ---
  function cargador(id, alElegir) {
    const caja = $(id);
    const input = caja.querySelector('input[type="file"]');
    input.addEventListener("change", () => {
      const nombres = Array.from(input.files).map((f) => f.name);
      alElegir(nombres);
      const ul = caja.querySelector(".archivos");
      ul.innerHTML = "";
      nombres.forEach((n) => {
        const li = document.createElement("li");
        li.textContent = n;
        ul.appendChild(li);
      });
    });
  }
  cargador("cargador_documento", (n) => (estado.documento = n[0] || null));
  cargador("cargador_anexos", (n) => (estado.anexos = n));

  // --- Buscador de responsables (selectize) -----------------------------------------
  const buscador = document.querySelector('input[placeholder="Seleccione Responsable..."]');
  const desplegable = document.querySelector(".selectize-dropdown");
  const contenido = document.querySelector(".selectize-dropdown-content");
  function filtrar() {
    estado.elegido = null;
    const palabras = QA.normalizar(buscador.value).split(" ").filter(Boolean);
    contenido.innerHTML = "";
    if (!palabras.length) {
      desplegable.style.display = "none";
      return;
    }
    const encontradas = PERSONAS.filter((p) => {
      const t = QA.normalizar(p);
      return palabras.every((w) => t.includes(w));
    });
    // Cualquier otra persona (las de Parametros › Firmador (QA) se pueden cambiar en
    // la demo): con 2 o mas palabras y sin coincidencias, se ofrece tal como se escribio.
    if (!encontradas.length && palabras.length >= 2) {
      encontradas.push(`${buscador.value.trim().toUpperCase()} - Funcionario (QA)`);
    }
    encontradas.forEach((p) => {
      const div = document.createElement("div");
      div.className = "option";
      div.textContent = p;
      div.addEventListener("click", () => {
        estado.elegido = p.split(" - ")[0];
        buscador.value = estado.elegido;
        desplegable.style.display = "none";
      });
      contenido.appendChild(div);
    });
    desplegable.style.display = encontradas.length ? "block" : "none";
  }
  buscador.addEventListener("input", filtrar);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".selectize-control")) desplegable.style.display = "none";
  });

  $("btnAgregarPersona").addEventListener("click", () => {
    if (!estado.elegido) return QA.aviso("Seleccione un responsable de la lista.");
    if (!$("ddl_Rol").value) return QA.aviso("Seleccione el rol.");
    estado.responsables.push({ nombre: estado.elegido, rol: $("ddl_Rol").value });
    const tr = document.createElement("tr");
    [estado.responsables.length, estado.elegido, $("ddl_Rol").value].forEach((v) => {
      const td = document.createElement("td");
      td.textContent = v;
      tr.appendChild(td);
    });
    $("tbl_responsables").appendChild(tr);
    estado.elegido = null;
    buscador.value = "";
  });

  // --- Crear el flujo -------------------------------------------------------------------
  $("ddl_OficinaPartes_reg").addEventListener("change", () => {
    const nom = $("ddl_OficinaPartes_nom");
    nom.innerHTML = '<option value="">Seleccione</option>';
    (OFICINAS[$("ddl_OficinaPartes_reg").value] || []).forEach((o) => {
      const op = document.createElement("option");
      op.textContent = o;
      nom.appendChild(op);
    });
  });
  $("btnCrearFlujo").addEventListener("click", () => QA.abrirModal("modal_crear"));

  $("btnConfCreaFlujo").addEventListener("click", () => {
    const falta = [];
    if (!$("ddl_TipoDocumento").value) falta.push("tipo de documento");
    if (!$("inp_materia").value) falta.push("documento SSD");
    if (!$("inp_nombreflujo").value.trim()) falta.push("nombre del flujo");
    if (!estado.documento) falta.push("documento a firmar");
    if (!estado.responsables.length) falta.push("responsables");
    if (!$("ddl_OficinaPartes_nom").value) falta.push("oficina de partes");
    if (falta.length) return popup("No se pudo crear el flujo. Falta: " + falta.join(", ") + ".");
    const expediente = QA.numero(8);
    const lista = QA.leer("qa-firmador-expedientes") || [];
    lista.unshift({
      expediente,
      nombre: $("inp_nombreflujo").value.trim(),
      documento: estado.documento,
      proceso: $("inp_nroproceso").value.trim(),
      responsables: estado.responsables,
      oficina: $("ddl_OficinaPartes_nom").value,
      creado: new Date().toISOString(),
    });
    QA.guardar("qa-firmador-expedientes", lista.slice(0, 200));
    QA.cerrarModal("modal_crear");
    popup("Creación de flujo Correcto, Expediente NRO. #" + expediente, () => (location.href = "/firmador/Base/inicio"));
  });

  // Popup al estilo SweetAlert (no es un modal de Bootstrap ni un alert nativo).
  function popup(texto, alAceptar) {
    const fondo = document.createElement("div");
    fondo.className = "swal-fondo";
    fondo.innerHTML = '<div class="swal-popup"><h2></h2><button type="button">Aceptar</button></div>';
    fondo.querySelector("h2").textContent = texto;
    fondo.querySelector("button").addEventListener("click", () => {
      fondo.remove();
      if (alAceptar) alAceptar();
    });
    document.body.appendChild(fondo);
  }
})();
