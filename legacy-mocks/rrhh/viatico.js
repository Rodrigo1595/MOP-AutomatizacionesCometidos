// RRHH simulado: formulario del cometido. Imita los ids, modales y reacciones que
// usa n8n-workflows/scripts/cometido-completo.js en el sistema real.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const CAT = window.CATALOGO_RRHH;
  const COLUMNAS = ["100", "70", "60", "50", "40", "35"];
  // Valor diario al 100% (ficticio, del orden del real): 2 dias al 100% = $133.502.
  const VIATICO_100 = 66751;
  const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

  const estado = { confiere: null, td5: null, imputacion: null, dias: [], grabado: null };

  // --- Datos del funcionario ----------------------------------------------------
  const rut = new URLSearchParams(location.search).get("rut") || "";
  const funcionario = QA.funcionario(rut);
  $("txtRut").value = rut;
  if (funcionario) {
    $("txtNombre").value = funcionario.nombre;
    $("txtCalidad").value = funcionario.calidad;
    $("txtGrado").value = funcionario.grado;
    $("txtEstamento").value = funcionario.estamento;
  } else {
    document.addEventListener("DOMContentLoaded", () => QA.aviso("No se encontró un funcionario con el RUT " + rut + "."));
  }

  // --- Listas -------------------------------------------------------------------
  function llenarSelect(select, textos) {
    select.innerHTML = '<option value="">Seleccione</option>';
    textos.forEach((t, i) => {
      const o = document.createElement("option");
      o.value = String(i + 1);
      o.textContent = t;
      select.appendChild(o);
    });
  }
  llenarSelect($("ddlTipoMovilizacion"), CAT.movilizacion);
  llenarSelect($("ddlRegion"), CAT.regionesPrincipal);

  // Mismo id que el real: "cheregion" + nombre sin tildes ni espacios (rm / nc especiales).
  function idRegion(nombre) {
    const especiales = { metropolitana: "rm", nivelcentral: "nc" };
    const clave = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "").toLowerCase();
    return "cheregion" + (especiales[clave] || clave);
  }
  CAT.regionesCasilla.forEach((nombre) => {
    const label = document.createElement("label");
    label.innerHTML = '<input type="checkbox"> <span></span>';
    label.querySelector("input").id = idRegion(nombre);
    label.querySelector("span").textContent = nombre;
    $("regiones").appendChild(label);
  });

  document.querySelectorAll("[data-cerrar]").forEach((b) =>
    b.addEventListener("click", () => QA.cerrarModal(b.getAttribute("data-cerrar")))
  );

  // --- Fechas -------------------------------------------------------------------
  const aFecha = (iso) => (iso ? new Date(iso + "T00:00:00Z") : null);
  const ddmmaaaa = (f) =>
    String(f.getUTCDate()).padStart(2, "0") + "-" + String(f.getUTCMonth() + 1).padStart(2, "0") + "-" + f.getUTCFullYear();
  function rangoFechas() {
    const ini = aFecha($("txtFechaInicio").value);
    const fin = aFecha($("txtFechaTermino").value);
    if (!ini || !fin || fin < ini) return null;
    const dias = [];
    for (let f = new Date(ini); f <= fin; f = new Date(f.getTime() + 86400000)) dias.push(f);
    return dias;
  }
  const totalDias = () => (rangoFechas() || []).length;

  // --- Modal de atribucion --------------------------------------------------------
  $("btnModalConfiere").addEventListener("click", () => {
    const tbody = $("resultado_confiere");
    tbody.innerHTML = "";
    QA.abrirModal("modal_confiere");
    // El real llena la tabla por JS despues de abrir el modal.
    setTimeout(() => {
      CAT.atribuciones.forEach((a) => {
        const tr = document.createElement("tr");
        tr.innerHTML = "<td></td><td></td><td><button type='button'>Seleccionar</button></td>";
        tr.children[0].textContent = a.numero;
        tr.children[1].textContent = a.descripcion;
        tr.querySelector("button").addEventListener("click", () => {
          estado.confiere = a;
          $("txtConfiere").value = a.numero + " - " + a.descripcion;
          QA.cerrarModal("modal_confiere");
        });
        tbody.appendChild(tr);
      });
    }, 150);
  });

  // --- Modal de TD5 y linea presupuestaria -------------------------------------------
  $("btnModalTd5").addEventListener("click", () => {
    const tbody = $("resultado_td");
    tbody.innerHTML = "";
    QA.abrirModal("modal_td5");
    setTimeout(() => {
      CAT.td5.forEach((t) => {
        const tr = document.createElement("tr");
        tr.innerHTML = "<td></td><td></td><td></td><td><button type='button'>Seleccionar</button></td>";
        tr.children[0].textContent = t.numero;
        tr.children[1].textContent = t.descripcion;
        tr.children[2].textContent = t.anio;
        tr.querySelector("button").addEventListener("click", () => {
          estado.td5 = t;
          $("txtTd5").value = t.numero + " - " + t.descripcion;
          QA.cerrarModal("modal_td5");
          armarLinea();
        });
        tbody.appendChild(tr);
      });
    }, 150);
  });

  // Una linea por mes, como el real (un cometido que cruza de mes arma dos).
  function armarLinea() {
    const tbody = $("resultado_td5");
    tbody.innerHTML = "";
    estado.imputacion = null;
    const dias = rangoFechas();
    if (!dias) {
      QA.aviso("Ingrese Fecha Inicio y Fecha Término antes de elegir el TD5.");
      return;
    }
    const meses = [];
    dias.forEach((f) => {
      const clave = f.getUTCFullYear() + "-" + f.getUTCMonth();
      let m = meses.find((x) => x.clave === clave);
      if (!m) meses.push((m = { clave, anio: f.getUTCFullYear(), mes: f.getUTCMonth(), dias: 0 }));
      m.dias++;
    });
    meses.forEach((m, i) => {
      const tr = document.createElement("tr");
      let html = "<td>" + (i + 1) + "</td><td>" + m.anio + "</td><td>" + MESES[m.mes] + "</td>";
      COLUMNAS.forEach((c) => (html += "<td><input type='text' data-col='" + c + "'></td>"));
      html += "<td><span class='imputacion'>-</span> <input type='button' class='sec' value='Buscar'></td>";
      html += "<td class='monto'></td><td><button type='button' class='sec'>Quitar</button></td>";
      tr.innerHTML = html;
      // Como el real: deja los dias en la columna del 40%; el usuario la corrige.
      tr.querySelector("input[data-col='40']").value = String(m.dias);
      tr.querySelectorAll("input[data-col]").forEach((inp) => {
        inp.addEventListener("input", recalcular);
        inp.addEventListener("change", () => revisarSuma(inp));
      });
      tr.querySelector("input[type=button]").addEventListener("click", abrirAsignaciones);
      tr.querySelector("td:last-child button").addEventListener("click", () => {
        tr.remove();
        recalcular();
      });
      tbody.appendChild(tr);
    });
    recalcular();
  }
  ["txtFechaInicio", "txtFechaTermino"].forEach((id) =>
    $(id).addEventListener("change", () => {
      if (estado.td5) armarLinea();
    })
  );

  function diasDe(tr) {
    const r = {};
    tr.querySelectorAll("input[data-col]").forEach((inp) => (r[inp.dataset.col] = Number(inp.value) || 0));
    return r;
  }
  function revisarSuma(inp) {
    const tr = inp.closest("tr");
    const suma = Object.values(diasDe(tr)).reduce((a, b) => a + b, 0);
    if (suma > totalDias()) {
      QA.aviso("La cantidad de días al " + inp.dataset.col + " supera el total de días del Cometido.");
      inp.value = "";
    }
    recalcular();
  }
  function recalcular() {
    let total = 0;
    $("resultado_td5").querySelectorAll("tr").forEach((tr) => {
      const d = diasDe(tr);
      const monto = COLUMNAS.reduce((s, c) => s + d[c] * Math.round((VIATICO_100 * Number(c)) / 100), 0);
      tr.querySelector(".monto").textContent = "$ " + monto.toLocaleString("es-CL");
      total += monto;
    });
    $("txtValorViatico").value = total ? "$ " + total.toLocaleString("es-CL") : "";
  }

  function abrirAsignaciones() {
    const tbody = $("resultado_asignacion");
    tbody.innerHTML = "";
    ["VIATICOS CONTRATA", "VIATICOS PLANTA", "VIATICOS CODIGO DEL TRABAJO"].forEach((nombre) => {
      const tr = document.createElement("tr");
      tr.innerHTML = "<td></td><td><button type='button'>Seleccionar</button></td>";
      tr.children[0].textContent = nombre;
      tr.querySelector("button").addEventListener("click", () => {
        estado.imputacion = nombre;
        $("resultado_td5").querySelectorAll(".imputacion").forEach((s) => (s.textContent = nombre));
        QA.cerrarModal("modal_asignaciones");
      });
      tbody.appendChild(tr);
    });
    QA.abrirModal("modal_asignaciones");
  }

  // --- Dias con actividad (solo dias habiles del rango) ----------------------------
  $("btnCalendarioViatico").addEventListener("click", () => {
    const dias = rangoFechas();
    if (!dias) {
      QA.aviso("Ingrese Fecha Inicio y Fecha Término.");
      return;
    }
    const tbody = $("resultado_calendario");
    tbody.innerHTML = "";
    dias
      .filter((f) => f.getUTCDay() !== 0 && f.getUTCDay() !== 6)
      .forEach((f) => {
        const tr = document.createElement("tr");
        tr.innerHTML = "<td><input type='checkbox'></td><td></td><td></td>";
        tr.children[1].textContent = ddmmaaaa(f);
        tr.children[2].textContent = DIAS_SEMANA[f.getUTCDay()];
        tr.querySelector("input").checked = estado.dias.includes(ddmmaaaa(f));
        tbody.appendChild(tr);
      });
    QA.abrirModal("modal_calendario");
  });
  $("btnGrabaCalendario").addEventListener("click", () => {
    const marcados = [];
    $("resultado_calendario").querySelectorAll("tr").forEach((tr) => {
      if (tr.querySelector("input").checked) marcados.push(tr.children[1].textContent);
    });
    if (!marcados.length) {
      QA.aviso("Debe marcar al menos un día.");
      return;
    }
    estado.dias = marcados;
    $("resumenDias").textContent = "Días con actividad: " + marcados.join(", ");
    QA.cerrarModal("modal_calendario");
  });

  // --- Grabar ---------------------------------------------------------------------
  $("btnGrabarViatico").addEventListener("click", () => {
    const falta = [];
    if (!funcionario) falta.push("funcionario");
    if (!rangoFechas()) falta.push("fechas");
    if (!$("ddlTipoObjetivo").value) falta.push("tipo objetivo");
    if (!$("ddlTipoMovilizacion").value) falta.push("tipo movilización");
    if (!$("txtObjetivo").value.trim()) falta.push("objetivo");
    if (!$("txtLugar").value.trim()) falta.push("lugar");
    if (!$("ddlRegion").value) falta.push("región de origen");
    if (!document.querySelector("#regiones input:checked")) falta.push("región cometido");
    if (!estado.confiere) falta.push("atribución");
    if (!estado.td5) falta.push("TD5");
    if (!estado.imputacion) falta.push("imputación presupuestaria");
    if (!estado.dias.length) falta.push("días con actividad");
    if (!$("txtValorViatico").value) falta.push("línea presupuestaria");
    if (!/^\d+$/.test($("txtNumeroProceso").value.trim())) falta.push("N° Proceso SSD");
    if (falta.length) {
      QA.aviso("No se puede grabar. Falta: " + falta.join(", ") + ".");
      return;
    }
    const numero = QA.numero(7);
    estado.grabado = {
      numero,
      rut,
      nombre: funcionario.nombre,
      calidad: funcionario.calidad,
      inicio: ddmmaaaa(aFecha($("txtFechaInicio").value)),
      termino: ddmmaaaa(aFecha($("txtFechaTermino").value)),
      objetivo: $("txtObjetivo").value.trim(),
      considerando: $("txtConsiderando").value.trim(),
      lugar: $("txtLugar").value.trim(),
      movilizacion: $("ddlTipoMovilizacion").selectedOptions[0].textContent,
      dias: estado.dias.slice(),
      monto: $("txtValorViatico").value,
      td5: estado.td5.numero,
      atribucion: estado.confiere.descripcion,
      proceso: $("txtNumeroProceso").value.trim(),
      grabado: new Date().toISOString(),
    };
    const lista = QA.leer("qa-rrhh-cometidos") || [];
    lista.unshift(estado.grabado);
    QA.guardar("qa-rrhh-cometidos", lista.slice(0, 200));
    $("mensajeModal").querySelector(".modal-body").textContent = "Se ha creado el Cometido N°" + numero + " con éxito";
    QA.abrirModal("mensajeModal");
    $("btnGrabarViatico").disabled = true;
    $("btnImprimirViatico").style.display = "inline-block";
  });

  // --- Imprimir: PDF de la resolucion (generado aqui mismo) ----------------------------
  $("btnImprimirViatico").addEventListener("click", () => {
    if (!estado.grabado) return;
    const g = estado.grabado;
    const lineas = [
      "RESOLUCION DE COMETIDO DE SERVICIO N " + g.numero,
      "DOCUMENTO DE PRUEBA - AMBIENTE QA - SIN VALIDEZ",
      "",
      "Funcionario: " + g.nombre + "  RUT " + g.rut,
      "Calidad juridica: " + g.calidad,
      "Desde " + g.inicio + " hasta " + g.termino + "  (" + g.dias.length + " dia(s) con actividad)",
      "Dias: " + g.dias.join(", "),
      "Lugar: " + g.lugar,
      "Objetivo: " + g.objetivo,
      "Considerando: " + g.considerando,
      "Movilizacion: " + g.movilizacion,
      "Atribucion: " + g.atribucion,
      "TD5: " + g.td5 + "   Monto viatico: " + g.monto,
      "N Proceso SSD: " + g.proceso,
    ];
    const blob = new Blob([pdfDeTexto(lineas)], { type: "application/pdf" });
    const a = document.createElement("a");
    // No se revoca la URL: el RPA, conectado por CDP, vuelve a pedirla para leer el PDF.
    a.href = URL.createObjectURL(blob);
    a.download = "resolucion_cometido_" + g.numero + ".pdf";
    document.body.appendChild(a);
    a.click();
  });

  // PDF minimo de una pagina con lineas de texto (Helvetica). Se quitan las tildes;
  // los signos de grado/ordinal van con su codigo WinAnsi en octal (N° -> "N\260").
  function pdfDeTexto(lineas) {
    const OCTAL = { "°": "\\260", "º": "\\272" };
    const ascii = (s) =>
      Array.from(String(s).normalize("NFD").replace(/[̀-ͯ]/g, ""))
        .map((c) => {
          if (OCTAL[c]) return OCTAL[c];
          if (c === "\\" || c === "(" || c === ")") return "\\" + c;
          return c >= " " && c <= "~" ? c : "?";
        })
        .join("");
    const partir = (s) => {
      const out = [];
      for (let i = 0; i < s.length; i += 90) out.push(s.slice(i, i + 90));
      return out.length ? out : [""];
    };
    let texto = "BT /F1 11 Tf 15 TL 50 790 Td\n";
    // Se corta antes de escapar: un escape ("\260", "\(") nunca queda partido.
    lineas.forEach((l) => partir(String(l)).forEach((p) => (texto += "(" + ascii(p) + ") Tj T*\n")));
    texto += "ET\n";
    const objetos = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Length " + texto.length + " >>\nstream\n" + texto + "endstream",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = [];
    objetos.forEach((o, i) => {
      offsets.push(pdf.length);
      pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
    });
    const xref = pdf.length;
    pdf += "xref\n0 " + (objetos.length + 1) + "\n0000000000 65535 f \n";
    offsets.forEach((o) => (pdf += String(o).padStart(10, "0") + " 00000 n \n"));
    pdf += "trailer\n<< /Size " + (objetos.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    return pdf;
  }
})();
