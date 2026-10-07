(function () {
  // Único proceso de ejemplo reconocido -- el mismo "N° Proceso SSD" usado
  // en el resto de este mock (RRHH -> SSD -> Firmador). La Materia real
  // capturada traía el nombre de un funcionario real (no reproducido acá,
  // se usa el nombre propio de Roberto en su lugar, igual criterio que en
  // el resto del proyecto).
  const PROCESOS_SSD = {
    20408456: {
      materia: "COMETIDO DE SERVICIO EMERGENCIA FEBRE BAHAMONDES 3-5-7 AGOSTO 2026",
      tipoDocumentoSsd: "RESOLUCIÓN COMETIDO DE SERVICIO",
      destino: "OFICINA DE PARTES DRV V REGION",
      tipoDocumentoFlujo: "RESOLUCIÓN DE COMETIDO (OPV)",
    },
  };

  // Única correspondencia confirmada entre "Tipo Docto." de SSD y "Tipo
  // Documento" de Firmador -- si el documento de SSD trae otro Tipo Docto,
  // se deja el combo en blanco para que el usuario lo elija a mano.
  const TIPO_DOCTO_A_FLUJO = {
    "RESOLUCIÓN COMETIDO DE SERVICIO": "RESOLUCIÓN DE COMETIDO (OPV)",
  };

  // Placeholder genérico -- la captura real mostraba el nombre y RUT real
  // de un funcionario como responsable de paso.
  const RESPONSABLES_POR_DIRECCION = {
    "dv-valparaiso": [{ value: "jefe-directo-mock", label: "[DV-VALPARAISO] JEFE DIRECTO (MOCK)" }],
  };

  function buscarEnSsdCreados(numero) {
    const documentos = JSON.parse(localStorage.getItem("ssd_documentos") || "{}");
    const doc = documentos[numero];
    if (!doc) return null;

    return {
      materia: doc.materia,
      tipoDocumentoSsd: doc.tipoDocto,
      destino: doc.destinatario,
      tipoDocumentoFlujo: TIPO_DOCTO_A_FLUJO[doc.tipoDocto] || "Seleccione Tipo Documento",
    };
  }

  document.getElementById("btnBuscarProceso").addEventListener("click", () => {
    const numero = document.getElementById("nroProceso").value.trim();
    const proceso = PROCESOS_SSD[numero] || buscarEnSsdCreados(numero);

    if (!proceso) {
      alert("Proceso no encontrado.");
      return;
    }

    document.getElementById("materiaFlujo").value = proceso.materia;
    document.getElementById("tipoDocumentoSsd").value = proceso.tipoDocumentoSsd;
    document.getElementById("destinoFlujo").value = proceso.destino;
    document.getElementById("nombreFlujo").value = proceso.materia;
    document.getElementById("descripcionFlujo").value = proceso.materia;
    document.getElementById("tipoDocumentoFlujo").value = proceso.tipoDocumentoFlujo;

    ["campoNombreFlujo", "campoDescripcionFlujo", "campoTipoDocumento", "campoMateria", "campoTipoDocSsd", "campoDestino"].forEach(
      (id) => document.getElementById(id).classList.add("confirmado")
    );
  });

  // --- Archivo -------------------------------------------------------------

  document.getElementById("archivoFlujo").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    document.getElementById("archivoNombre").textContent = file.name;
    document.getElementById("archivoSeleccionado").classList.add("visible");
  });

  document.getElementById("btnCancelarArchivo").addEventListener("click", () => {
    document.getElementById("archivoFlujo").value = "";
    document.getElementById("archivoSeleccionado").classList.remove("visible");
  });

  // --- Agregado de personas al flujo ---------------------------------------

  document.getElementById("direccionRegion").addEventListener("change", (e) => {
    const select = document.getElementById("responsablePaso");
    const opciones = RESPONSABLES_POR_DIRECCION[e.target.value];

    if (!opciones) {
      select.innerHTML = '<option value="">Seleccione Responsable...</option>';
      select.disabled = true;
      return;
    }

    select.innerHTML =
      '<option value="">Seleccione Responsable...</option>' +
      opciones.map((o) => `<option value="${o.value}">${o.label}</option>`).join("");
    select.disabled = false;
  });

  document.getElementById("btnAgregarPersona").addEventListener("click", () => {
    const responsableSelect = document.getElementById("responsablePaso");
    const rol = document.getElementById("rolResponsable").value;

    if (!responsableSelect.value || !rol) {
      alert("Seleccione un Responsable de paso y un Rol Responsable.");
      return;
    }

    const li = document.createElement("li");
    li.textContent = `${responsableSelect.options[responsableSelect.selectedIndex].text} — Rol: ${rol}`;
    document.getElementById("responsablesList").appendChild(li);

    document.getElementById("rolResponsable").value = "";
  });

  // --- Crear Flujo ----------------------------------------------------------

  document.getElementById("btnCrearFlujo").addEventListener("click", () => {
    if (!document.getElementById("nombreFlujo").value.trim()) {
      alert("Ingrese el Nombre Flujo (o busque un Nro Proceso para completarlo automáticamente).");
      return;
    }
    if (document.getElementById("tipoDocumentoFlujo").value === "Seleccione Tipo Documento") {
      alert("Seleccione un Tipo Documento.");
      return;
    }
    if (!document.getElementById("archivoFlujo").files.length) {
      alert("Seleccione el documento PDF a firmar.");
      return;
    }
    if (!document.getElementById("responsablesList").children.length) {
      alert("Agregue al menos una persona al flujo.");
      return;
    }

    document.getElementById("regionOpv").value = "";
    document.getElementById("campoDestinoOpv").classList.add("hidden");
    document.getElementById("modalConfirmarFlujo").classList.remove("hidden");
  });

  document.getElementById("regionOpv").addEventListener("change", (e) => {
    document.getElementById("campoDestinoOpv").classList.toggle("hidden", !e.target.value);
  });

  document.getElementById("btnConfirmarCrearFlujo").addEventListener("click", () => {
    if (!document.getElementById("regionOpv").value) {
      alert("Seleccione la Región Oficina Partes.");
      return;
    }

    const expediente = String(Math.floor(1000000 + Math.random() * 9000000));
    const responsables = Array.from(document.getElementById("responsablesList").children).map((li) => li.textContent);

    localStorage.setItem(
      "firmador_flujo_creado",
      JSON.stringify({
        expediente,
        nombre: document.getElementById("nombreFlujo").value,
        descripcion: document.getElementById("descripcionFlujo").value,
        archivo: document.getElementById("archivoFlujo").files[0].name,
        fecha: new Date().toLocaleString("es-CL"),
        responsables,
      })
    );

    document.getElementById("modalConfirmarFlujo").classList.add("hidden");
    alert(`Flujo creado con éxito. N° Expediente: ${expediente}`);
    window.location.href = "bandeja-entrada.html";
  });

  document.querySelectorAll("#modalConfirmarFlujo [data-close]").forEach((el) => {
    el.addEventListener("click", () => document.getElementById("modalConfirmarFlujo").classList.add("hidden"));
  });
  document.getElementById("modalConfirmarFlujo").addEventListener("click", (e) => {
    if (e.target.id === "modalConfirmarFlujo") e.currentTarget.classList.add("hidden");
  });
})();
