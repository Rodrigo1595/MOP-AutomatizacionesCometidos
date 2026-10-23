const rut = localStorage.getItem("rrhh_rut_buscado") || "111111111";
document.getElementById("rutFuncionario").value = rut;
const funcionarioInicial = buscarFuncionarioMock(rut);
if (funcionarioInicial) {
  document.getElementById("nombreFuncionario").value = funcionarioInicial.nombre;
} else {
  // No debería pasar llegando desde crear-cometido-individual.html (ya
  // valida ahí), pero por si acaso recargan esta página con otro RUT.
  document.getElementById("nombreFuncionario").value = "";
}

document.getElementById("btnBuscarFuncionario").addEventListener("click", () => {
  const nuevoRut = document.getElementById("rutFuncionario").value.trim();
  if (!nuevoRut) {
    alert("Ingrese el RUT del funcionario.");
    return;
  }
  const funcionario = buscarFuncionarioMock(nuevoRut);
  if (!funcionario) {
    alert("Funcionario no encontrado.");
    document.getElementById("nombreFuncionario").value = "";
    document.getElementById("calidadJuridica").value = "";
    document.getElementById("grado").value = "";
    document.getElementById("centroCosto").value = "";
    return;
  }
  localStorage.setItem("rrhh_rut_buscado", nuevoRut);
  window.location.reload();
});

document.getElementById("btnCerrar").addEventListener("click", () => {
  window.location.href = "home.html";
});

document.getElementById("regionPrincipal").addEventListener("change", (e) => {
  document.getElementById("regionValparaiso").checked = e.target.value === "DE VALPARAISO";
});

let numeroCometidoActual = null;

document.getElementById("btnGrabarCometido").addEventListener("click", () => {
  const requeridos = [
    ["fechaInicio", "Fecha Inicio"],
    ["fechaTermino", "Fecha Término"],
    ["objetivo", "Objetivo"],
    ["lugarCometido", "Lugar Cometido"],
    ["valorCometido", "Valor Cometido"],
  ];
  const faltantes = requeridos.filter(([id]) => !document.getElementById(id).value.trim());

  if (faltantes.length > 0) {
    alert("Faltan campos obligatorios: " + faltantes.map(([, label]) => label).join(", "));
    return;
  }
  if (document.getElementById("tipoObjetivo").value === "Elija Opción...") {
    alert("Seleccione un Tipo Objetivo.");
    return;
  }
  if (document.getElementById("tipoMovilizacion").value === "Elija Opción...") {
    alert("Seleccione un Tipo Movilización.");
    return;
  }

  numeroCometidoActual = String(Math.floor(1000000 + Math.random() * 9000000));
  alert(`Se ha creado el Cometido N°${numeroCometidoActual} con éxito`);

  document.getElementById("botonesCometidoInicial").classList.add("hidden");
  document.getElementById("botonesCometidoFinal").classList.remove("hidden");
});

document.getElementById("btnNuevoCometido").addEventListener("click", () => {
  window.location.reload();
});

// --- Buscador de Atribución ---------------------------------------------

const ATRIBUCION_OPTIONS = [
  "DECRETO N°273/296/2020 DE 23-04-2020.",
  "DECRETO EXENTO RA N° 273/538/2022",
  "DECRETO MOP N° 213 DEL 21-03-2014 Y DECRETO MOP N° 746 DEL 14-07-2017.",
  "DECRETO MOP 213 DEL 21/03/2014 Y DECRETO MOP 746 DEL 14/07/2017.",
  "DECRETO N° 1117 DEL 24-09-2018",
  "DECRETO N°70 DE FECHA 01/04/2022",
  "EL DFL MOP N° 850 DEL 12/09/1997 Y DECRETO N° 806 DEL 07/11/2007",
  "EL DFL MOP N° 850 DEL 12-09-1997 Y DECRETO MOP N° 207 DEL 16-04-2010",
  "EL DFL MOP N° 850 DEL 12-09-1997 Y EL DECRETO MOP N° 475 DEL 31-03-2011",
  "EL DFL MOP N° 850 DEL 12-09-1997 Y LOS DECRETO MOP N° 213 DEL 21-03-2014 Y N° 291 DEL 15-05-2015",
  "EL DFL MOP N° 850 DEL 12-09-1997 Y LOS DECRETO MOP N° 213 DEL 21-03-2014 Y N° 746 DEL 14-07-2017.",
  "LA RES. D.V. N° 1338 DEL 01-06-2023 / RES. DRV N° 1100 DEL 06-06-2023",
  "LA RES. D.V. N° 1426 DEL 09-06-2023 Y LA RES. DRV N° 1158 DEL 14-06-2023",
  "LA RESOLUCION D.V. N° 1337 DEL 01-06-2023 Y LA RESOLUCION D.R.V. N° 1101 DEL 06-06-2023",
  "LA RESOLUCION D.V. N° 2947 DEL 16-09-2025 Y LA RESOLUCION D.R.V. N° 1897 DEL 23-09-2025",
  // Atribución 2698: aparece en la plantilla del cliente; descripción real a confirmar.
  "LA RESOLUCION D.V. N° 2698 (MOCK, DESCRIPCION A CONFIRMAR)",
].map((descripcion) => ({ descripcion, servicio: "204", region: "5" }));

function renderAtribucionResultados(filtro) {
  const tbody = document.getElementById("atribucionResultados");
  const texto = filtro.trim().toLowerCase();
  const filtrados = texto
    ? ATRIBUCION_OPTIONS.filter((o) => o.descripcion.toLowerCase().includes(texto))
    : ATRIBUCION_OPTIONS;

  tbody.innerHTML = filtrados
    .map(
      (o) => `
      <tr>
        <td><button class="select-btn" data-descripcion="${o.descripcion.replace(/"/g, "&quot;")}" data-servicio="${o.servicio}" data-region="${o.region}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>
        </button></td>
        <td>${o.descripcion}</td>
        <td>${o.servicio}</td>
        <td>${o.region}</td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll(".select-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const { descripcion, servicio, region } = btn.dataset;
      document.getElementById("atribucion").value = `${servicio} | ${region} | ${descripcion}`;
      document.getElementById("modalAtribucion").classList.add("hidden");
    });
  });
}

document.getElementById("btnBuscarAtribucion").addEventListener("click", () => {
  document.getElementById("buscarAtribucionInput").value = "";
  renderAtribucionResultados("");
  document.getElementById("modalAtribucion").classList.remove("hidden");
});

document.getElementById("buscarAtribucionInput").addEventListener("input", (e) => {
  renderAtribucionResultados(e.target.value);
});

// --- Buscador de TD5 -----------------------------------------------------

// 5018026 (Contrata): según indicación de Roberto -- año 2026 en vez del 2024
// que salía en la captura original, porque ese es el año en curso.
// 32940 (Código del trabajo): de la plantilla del cliente; datos del mock.
const TD5_OPTIONS = [
  {
    numero: "5018026",
    anio: "2026",
    descripcion: "2026 CONDUCTORES (SAFI 394378)",
    centroCosto: "204 - VIALIDAD",
    dependencia: "AREA DE BIENES Y SERV.",
    saldo: "425.268",
    controlaSaldo: "SI",
    // Valor día completo (100%) -- confirmado contra captura real: con
    // 100=4 y 40=1 da Valor Cometido 293.704, y con 100=0 y 40=3 da 80.100.
    valorDiario: 66751,
  },
  {
    numero: "32940",
    anio: "2026",
    descripcion: "2026 CODIGO DEL TRABAJO (MOCK)",
    centroCosto: "204 - VIALIDAD",
    dependencia: "AREA DE BIENES Y SERV.",
    saldo: "425.268",
    controlaSaldo: "SI",
    valorDiario: 66751,
  },
];

// Escala de viático (100/70/60/50/40/35 %), igual que las columnas de la
// tabla de líneas presupuestarias real.
const PORCENTAJES_VIATICO = [100, 70, 60, 50, 40, 35];

function formatoMiles(numero) {
  return numero.toLocaleString("es-CL");
}

function recalcularLineaPresupuestaria(valorDiario) {
  const fila = document.getElementById("lineasBody").querySelector("tr");
  if (!fila) return;

  let monto = 0;
  PORCENTAJES_VIATICO.forEach((pct) => {
    const input = fila.querySelector(`.pct-input[data-pct="${pct}"]`);
    const dias = Number(input.value) || 0;
    // Redondeo, no truncado: así calza con la tabla oficial de la plantilla
    // (35% = 23.363, 50% = 33.376, 60% = 40.051, 70% = 46.726) y con las capturas.
    monto += dias * Math.round((pct / 100) * valorDiario);
  });

  fila.querySelector(".monto-cell").value = formatoMiles(monto);
  document.getElementById("valorCometido").value = formatoMiles(monto);
}

function renderTd5Resultados(filtro) {
  const tbody = document.getElementById("td5Resultados");
  const texto = filtro.trim().toLowerCase();
  const filtrados = texto
    ? TD5_OPTIONS.filter(
        (o) => o.numero.includes(texto) || o.descripcion.toLowerCase().includes(texto)
      )
    : TD5_OPTIONS;

  tbody.innerHTML = filtrados
    .map(
      (o, i) => `
      <tr>
        <td><button class="select-btn" data-idx="${i}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>
        </button></td>
        <td>${o.numero}</td>
        <td>${o.anio}</td>
        <td>${o.descripcion}</td>
        <td>${o.centroCosto}</td>
        <td>${o.dependencia}</td>
        <td>${o.saldo}</td>
        <td>${o.controlaSaldo}</td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll(".select-btn").forEach((btn) => {
    btn.addEventListener("click", () => seleccionarTd5(filtrados[Number(btn.dataset.idx)]));
  });
}

function seleccionarTd5(td5) {
  document.getElementById("seleccioneTd5").value = td5.numero;
  document.getElementById("descripcionTd5").value = td5.descripcion;
  document.getElementById("anioTd5").value = td5.anio;
  document.getElementById("saldoTd5").value = td5.saldo;
  document.getElementById("centroCostoTd5").value = td5.centroCosto;
  document.getElementById("controlaSaldoTd5").value = td5.controlaSaldo;

  mostrarLineaPresupuestaria(td5);
  document.getElementById("modalTd5").classList.add("hidden");
}

function mostrarLineaPresupuestaria(td5) {
  const fechaInicio = document.getElementById("fechaInicio").value.trim();
  const mes = /^\d{2}-\d{2}-\d{4}$/.test(fechaInicio) ? fechaInicio.split("-")[1] : "";

  document.getElementById("lineasBody").innerHTML = `
    <tr>
      <td>1</td>
      <td><input type="text" value="${td5.anio}" /></td>
      <td><input type="text" value="${mes}" /></td>
      <td><input type="text" class="pct-input" data-pct="100" value="4" /></td>
      <td><input type="text" class="pct-input" data-pct="70" /></td>
      <td><input type="text" class="pct-input" data-pct="60" /></td>
      <td><input type="text" class="pct-input" data-pct="50" /></td>
      <td><input type="text" class="pct-input" data-pct="40" value="1" /></td>
      <td><input type="text" class="pct-input" data-pct="35" /></td>
      <td>
        <div class="imputacion-cell">
          <input type="text" class="imputacion-input" id="imputacionLinea" />
          <button class="btn-primary btn-icon" id="btnBuscarImputacion" title="Buscar">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          </button>
        </div>
      </td>
      <td><input type="text" class="monto-cell" disabled /></td>
      <td>
        <button class="btn-eliminar" id="btnEliminarLinea" title="Eliminar">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </td>
    </tr>
  `;
  document.getElementById("lineasPresupuestarias").classList.remove("hidden");

  document.querySelectorAll(".pct-input").forEach((input) => {
    input.addEventListener("input", () => recalcularLineaPresupuestaria(td5.valorDiario));
  });

  document.getElementById("btnBuscarImputacion").addEventListener("click", () => {
    renderAsignacionesTd5Resultados();
    document.getElementById("modalAsignacionesTd5").classList.remove("hidden");
  });
  recalcularLineaPresupuestaria(td5.valorDiario);

  document.getElementById("btnEliminarLinea").addEventListener("click", () => {
    document.getElementById("lineasBody").innerHTML = "";
    document.getElementById("lineasPresupuestarias").classList.add("hidden");
  });
}

document.getElementById("btnBuscarTd5").addEventListener("click", () => {
  document.getElementById("buscarTd5Input").value = "";
  renderTd5Resultados("");
  document.getElementById("modalTd5").classList.remove("hidden");
});

document.getElementById("buscarTd5Input").addEventListener("input", (e) => {
  renderTd5Resultados(e.target.value);
});

// Cerrar modales (botón "Cerrar" o click fuera de la caja)
document.querySelectorAll(".modal-overlay").forEach((overlay) => {
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-close]")) {
      overlay.classList.add("hidden");
    }
  });
});

// --- Dias del Cometido ----------------------------------------------------

const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function parseFechaDDMMAAAA(texto) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(texto.trim());
  if (!match) return null;
  const [, dd, mm, aaaa] = match;
  return new Date(Number(aaaa), Number(mm) - 1, Number(dd));
}

function formatoDDMMAAAA(fecha) {
  const dd = String(fecha.getDate()).padStart(2, "0");
  const mm = String(fecha.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${fecha.getFullYear()}`;
}

function diasHabilesEntre(inicio, termino) {
  const dias = [];
  const cursor = new Date(inicio);
  while (cursor <= termino) {
    const diaSemana = cursor.getDay();
    if (diaSemana !== 0 && diaSemana !== 6) {
      dias.push({ fecha: formatoDDMMAAAA(cursor), dia: DIAS_SEMANA[diaSemana] });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return dias;
}

document.getElementById("btnDiasCometido").addEventListener("click", () => {
  const inicio = parseFechaDDMMAAAA(document.getElementById("fechaInicio").value);
  const termino = parseFechaDDMMAAAA(document.getElementById("fechaTermino").value);

  if (!inicio || !termino || termino < inicio) {
    alert("Complete Fecha Inicio y Fecha Término (dd-mm-aaaa) antes de elegir los días del cometido.");
    return;
  }

  const dias = diasHabilesEntre(inicio, termino);
  document.getElementById("diasResultados").innerHTML = dias
    .map(
      (d) => `
      <tr>
        <td><input type="checkbox" class="dia-check" checked /></td>
        <td>${d.fecha}</td>
        <td>${d.dia}</td>
      </tr>`
    )
    .join("");
  document.getElementById("diasSelectAll").checked = true;
  document.getElementById("modalDiasCometido").classList.remove("hidden");
});

document.getElementById("diasSelectAll").addEventListener("change", (e) => {
  document.querySelectorAll(".dia-check").forEach((chk) => (chk.checked = e.target.checked));
});

let diasCometidoAgregados = null;

document.getElementById("btnAgregarDias").addEventListener("click", () => {
  const seleccionados = document.querySelectorAll(".dia-check:checked").length;
  if (seleccionados === 0) {
    alert("Seleccione al menos un día.");
    return;
  }
  diasCometidoAgregados = seleccionados;
  alert(`${seleccionados} día(s) agregado(s) al cometido (mock) — no hay backend real detrás.`);
  document.getElementById("modalDiasCometido").classList.add("hidden");
});

// --- Asignaciones del TD5 (Imputación Presupuestaria) ---------------------

const ASIGNACIONES_TD5 = [
  { anio: "2026", subtitulo: "21", item: "02", asignacion: "004", descripcion: "VIATICOS CONTRATA", saldo: "-4.533.316" },
  { anio: "2026", subtitulo: "21", item: "03", asignacion: "003", descripcion: "VIATICOS CODIGO DEL TRABAJO", saldo: "-586.664" },
];

function renderAsignacionesTd5Resultados() {
  const tbody = document.getElementById("asignacionesTd5Resultados");
  tbody.innerHTML = ASIGNACIONES_TD5.map(
    (a, i) => `
    <tr>
      <td><button class="select-btn" data-idx="${i}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>
      </button></td>
      <td>${a.anio}</td>
      <td>${a.subtitulo}</td>
      <td>${a.item}</td>
      <td>${a.asignacion}</td>
      <td>${a.descripcion}</td>
      <td>${a.saldo}</td>
    </tr>`
  ).join("");

  tbody.querySelectorAll(".select-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const a = ASIGNACIONES_TD5[Number(btn.dataset.idx)];
      document.getElementById("imputacionLinea").value = `${a.subtitulo}.${a.item}.${a.asignacion}`;
      document.getElementById("modalAsignacionesTd5").classList.add("hidden");
    });
  });
}

// --- Imprimir Cometido ------------------------------------------------------

function construirResolucionHtml() {
  const atribucion = document.getElementById("atribucion").value;
  const [servicio, region, descripcionAtribucion] = atribucion.includes("|")
    ? atribucion.split("|").map((p) => p.trim())
    : ["204", "5", atribucion];

  const fila = document.getElementById("lineasBody").querySelector("tr");
  const celdas = fila ? fila.querySelectorAll("input") : [];
  const [anioLinea, mesLinea, p100, p70, p60, p50, p40, p35, imputacion, monto] = Array.from(celdas).map(
    (c) => c.value || ""
  );

  const inicio = parseFechaDDMMAAAA(document.getElementById("fechaInicio").value);
  const termino = parseFechaDDMMAAAA(document.getElementById("fechaTermino").value);
  const totalDias =
    diasCometidoAgregados ?? (inicio && termino ? diasHabilesEntre(inicio, termino).length : "");

  const nombreFuncionario = document.getElementById("nombreFuncionario").value;
  const rutFuncionario = document.getElementById("rutFuncionario").value;
  const grado = document.getElementById("grado").value;
  const calidadJuridica = document.getElementById("calidadJuridica").value;
  const tipoCometido = document.getElementById("tipoCometido").value;
  const objetivo = document.getElementById("objetivo").value;
  const considerando = document.getElementById("considerando").value;
  const lugarCometido = document.getElementById("lugarCometido").value;
  const tipoMovilizacion = document.getElementById("tipoMovilizacion").value;
  const seleccioneTd5 = document.getElementById("seleccioneTd5").value;
  const valorCometido = document.getElementById("valorCometido").value;
  const procesoSsd = document.getElementById("procesoSsd").value;

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<title>resolucion_cometido_${numeroCometidoActual}.pdf</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #111; max-width: 900px; margin: 2rem auto; padding: 0 1rem; }
  .encabezado { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #c0392b; padding-bottom: 0.75rem; margin-bottom: 1rem; }
  .encabezado .logo { font-weight: bold; color: #1a3a6b; }
  .encabezado .meta { text-align: right; font-size: 12px; }
  h1 { font-size: 16px; text-align: center; margin: 1rem 0 0.25rem; }
  .subtitulo { text-align: center; margin: 0 0 1.5rem; }
  .interno { display: flex; justify-content: space-between; margin-bottom: 1.5rem; font-weight: bold; }
  p { text-align: justify; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  th, td { border: 1px solid #333; padding: 0.4rem; text-align: center; font-size: 12px; }
  .total-row td { font-weight: bold; }
  dl { display: grid; grid-template-columns: 180px 1fr; border: 1px solid #333; margin: 1rem 0; }
  dt, dd { border-bottom: 1px solid #333; padding: 0.4rem; margin: 0; }
  dt { font-weight: bold; background: #f2f2f2; }
  .firmas { display: flex; justify-content: space-around; margin-top: 3rem; text-align: center; }
  .firmas div { border-top: 1px solid #333; padding-top: 0.3rem; width: 220px; }
</style>
</head>
<body>
  <div class="encabezado">
    <div class="logo">Ministerio de Obras Públicas<br />Gobierno de Chile</div>
    <div class="meta">Servicio: ${servicio}<br />Región: ${region}</div>
  </div>

  <h1>RESOLUCIÓN COMETIDO FUNCIONARIO</h1>
  <p class="subtitulo">(${tipoCometido})</p>

  <div class="interno">
    <span>DIRECCION DE VIALIDAD</span>
    <span>N° INTERNO ${numeroCometidoActual}</span>
  </div>
  <p style="text-align:center"><strong>VALPARAÍSO</strong></p>

  <p><strong>VISTOS:</strong> Las necesidades del Servicio, lo dispuesto en el Art. 10° del D.L. N° 245 de 1974,
  la Res. N° 36 de 2024, modificada y complementada por la Resolución N° 8 de 2025; la Resolución N° 7 de 2025,
  la Resolución N°3 de 2026, todas de Contraloría General de la República. Los D.S. del Ministerio de Hacienda
  N° 262 de 1977, N° 1.117 de 1987 y N° 115 de 1992, el Art. 78° del D.F.L. N° 29 de 2004, del Ministerio de
  Hacienda y las facultades que me confiere, la ley de presupuesto vigente y ${descripcionAtribucion}</p>

  <p><strong>CONSIDERANDO:</strong> ${considerando}</p>

  <p><strong>RESUELVO LRC EXENTA (E) N°</strong></p>

  <p><strong>1.- ORDÉNASE</strong> el siguiente cometido con derecho a percibir viático, a ${nombreFuncionario},
  Rut ${rutFuncionario}, Grado ${grado}, Calidad Jurídica ${calidadJuridica}, Estamento ADMINISTRATIVO,
  Cargo Funcional (DV) ASISTENTE ADMINISTRATIVO(A), con residencia en VALPARAISO</p>

  <table>
    <thead>
      <tr>
        <th>N° Linea</th><th>Mes - Año</th><th>100%</th><th>70%</th><th>60%</th><th>50%</th><th>40%</th><th>35%</th>
        <th>Imputación Presupuestaria</th><th>Valor</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td><td>${mesLinea} - ${anioLinea}</td><td>${p100}</td><td>${p70}</td><td>${p60}</td>
        <td>${p50}</td><td>${p40}</td><td>${p35}</td><td>${imputacion}</td><td>${monto}</td>
      </tr>
      <tr class="total-row">
        <td colspan="9">TOTAL</td><td>${monto}</td>
      </tr>
    </tbody>
  </table>

  <dl>
    <dt>Total Días</dt><dd>${totalDias}</dd>
    <dt>Fecha Inicio</dt><dd>${document.getElementById("fechaInicio").value}</dd>
    <dt>Fecha Término</dt><dd>${document.getElementById("fechaTermino").value}</dd>
    <dt>Objetivo</dt><dd>${objetivo}</dd>
    <dt>Lugar</dt><dd>${lugarCometido}</dd>
    <dt>Movilización</dt><dd>${tipoMovilizacion}</dd>
    <dt>N° TD5 RRHH</dt><dd>${seleccioneTd5}</dd>
  </dl>

  <p><strong>2.- ANTICÍPESE HASTA $${valorCometido}</strong></p>

  <p style="text-align:center; margin-top:2rem"><strong>ANÓTESE Y REGÍSTRESE</strong></p>

  <div class="firmas">
    <div>FIRMA QUIEN AUTORIZA</div>
    <div>V°B° UNIDAD ADMINISTRATIVA</div>
  </div>

  <p style="margin-top:2rem">N° Proceso ${procesoSsd}</p>
</body>
</html>`;
}

document.getElementById("btnImprimirCometido").addEventListener("click", () => {
  const blob = new Blob([construirResolucionHtml()], { type: "text/html" });
  window.open(URL.createObjectURL(blob), "_blank");
});
