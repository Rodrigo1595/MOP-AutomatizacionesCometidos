(function () {
  const usuario = localStorage.getItem("ssd_mock_user") || "usuario de prueba";
  document.getElementById("usuarioNombre").textContent = usuario.toUpperCase();

  document.getElementById("entradaToggle").addEventListener("click", (e) => {
    e.stopPropagation();
    document.getElementById("entradaDropdown").classList.toggle("open");
  });
  document.addEventListener("click", () => {
    document.getElementById("entradaDropdown").classList.remove("open");
  });
  document.querySelectorAll(".nav-dropdown a[data-noop]").forEach((a) => {
    a.addEventListener("click", (e) => e.preventDefault());
  });
  document.getElementById("salirLink").addEventListener("click", () => {
    localStorage.removeItem("ssd_mock_user");
    localStorage.removeItem("ssd_mock_grupo");
    window.location.href = "index.html";
  });

  // --- Autocompletados (nombres de unidades, confirmados contra captura real) ---

  const ORIGEN_OPTIONS = [
    "UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION",
    "AREA DE ADMINISTRACIÓN Y FINANZAS DRV V REGION",
    "DIRECTOR REGIONAL DE VIALIDAD V REGION",
  ];

  const DESTINO_OPTIONS = [
    "OFICINA DE PARTES DRV V REGION",
    "AREA DE ADQUISICIONES DRV V REGION",
    "UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION",
    "DEPARTAMENTO DE ADMINISTRACION Y FINANZAS",
    "PARTICULAR",
    "UNIDAD DE GESTION Y EJECUCION DE CONTRATOS",
  ];

  function wireAutocomplete(inputId, listId, opciones) {
    const input = document.getElementById(inputId);
    const list = document.getElementById(listId);

    function render(filtro) {
      const texto = filtro.trim().toLowerCase();
      const filtrados = texto ? opciones.filter((o) => o.toLowerCase().includes(texto)) : opciones;
      list.innerHTML = filtrados.map((o) => `<div data-valor="${o}">${o}</div>`).join("");
      list.classList.toggle("open", filtrados.length > 0);
    }

    input.addEventListener("focus", () => render(input.value));
    input.addEventListener("input", () => render(input.value));
    list.addEventListener("click", (e) => {
      const item = e.target.closest("[data-valor]");
      if (!item) return;
      input.value = item.dataset.valor;
      list.classList.remove("open");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(`#${inputId}`) && !e.target.closest(`#${listId}`)) {
        list.classList.remove("open");
      }
    });
  }

  wireAutocomplete("firmadoPor", "firmadoPorList", ORIGEN_OPTIONS);
  wireAutocomplete("destinatario", "destinatarioList", DESTINO_OPTIONS);
  wireAutocomplete("enviadoA", "enviadoAList", DESTINO_OPTIONS);

  // --- Lista Distribucion / Documentos relacionados ---

  document.getElementById("btnAgregarDistribucion").addEventListener("click", () => {
    const nombre = document.getElementById("distribucionNombre").value.trim();
    if (!nombre) return;
    const li = document.createElement("li");
    li.textContent = nombre;
    document.getElementById("distribucionList").appendChild(li);
    document.getElementById("distribucionNombre").value = "";
  });

  document.getElementById("btnAgregarRelacionado").addEventListener("click", () => {
    const proceso = document.getElementById("procesoRelacionado").value.trim();
    if (!proceso) return;
    const relacion = document.getElementById("relacion").value;
    const li = document.createElement("li");
    li.textContent = `${proceso} — ${relacion}`;
    document.getElementById("relacionadosList").appendChild(li);
    document.getElementById("procesoRelacionado").value = "";
  });

  // --- Grabar ----------------------------------------------------------------

  document.getElementById("btnGrabar").addEventListener("click", () => {
    const destinatario = document.getElementById("destinatario").value.trim();
    const materia = document.getElementById("materia").value.trim();

    if (!destinatario || !materia) {
      alert("Complete al menos Destinatario y Materia antes de grabar.");
      return;
    }

    const numero = String(Math.floor(10000000 + Math.random() * 90000000));

    const documentos = JSON.parse(localStorage.getItem("ssd_documentos") || "{}");
    documentos[numero] = {
      numero,
      firmadoPor: document.getElementById("firmadoPor").value.trim(),
      destinatario,
      tipoDocto: document.getElementById("tipoDocto").value,
      materia,
      enviadoA: document.getElementById("enviadoA").value.trim(),
      numeroInterno: document.getElementById("numeroInterno").value.trim(),
    };
    localStorage.setItem("ssd_documentos", JSON.stringify(documentos));

    alert(`El Numero de Proceso es:${numero}`);
  });
})();
