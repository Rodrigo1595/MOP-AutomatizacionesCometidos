(function () {
  function usuarioActual() {
    return (localStorage.getItem("firmador_mock_user") || "usuario de prueba").toUpperCase();
  }

  function pasoDots(n) {
    const dots = [1, 2, 3].map((i) => `<span class="${i <= n ? "on" : ""}"></span>`).join("");
    return `
      <div class="paso-dots">
        <div class="dots">${dots}</div>
        <button class="btn-toggle-bitacora" data-expediente-toggle title="Ver bitácora">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 15-6-6-6 6"/></svg>
        </button>
      </div>`;
  }

  function filaExpediente(row) {
    return `
      <tr data-expediente="${row.expediente}">
        <td>${row.expediente}</td>
        <td>${row.nombre}</td>
        <td>${row.descripcion}</td>
        <td>RESOLUCION</td>
        <td><span class="badge iniciado">INICIADO</span></td>
        <td>${row.fecha}</td>
        <td>${pasoDots(1)}</td>
        <td>${row.aprobador}<br />Rol: APROBADOR, Tipo: USUARIO</td>
        <td>FIRMA MOP</td>
        <td><button class="pill-btn" data-expediente-toggle>Bitácora</button></td>
      </tr>`;
  }

  // Fila de ejemplo genérica -- la captura real mostraba el apellido de un
  // funcionario real (no reproducido acá).
  const filaEjemplo = {
    expediente: "9012345",
    nombre: "Resolución Autoriza Propio Peculio (ejemplo)",
    descripcion: "Resolución Autoriza Propio Peculio (ejemplo)",
    fecha: "01/08/2026 09:40",
    aprobador: usuarioActual(),
    responsables: ["[DV-VALPARAISO] JEFE DIRECTO (MOCK) — Rol: FIRMANTE"],
  };

  const filas = [filaEjemplo];

  const flujoCreadoRaw = localStorage.getItem("firmador_flujo_creado");
  if (flujoCreadoRaw) {
    try {
      const f = JSON.parse(flujoCreadoRaw);
      filas.unshift({
        expediente: f.expediente,
        nombre: f.nombre,
        descripcion: f.descripcion,
        fecha: f.fecha,
        aprobador: usuarioActual(),
        responsables: f.responsables,
      });
    } catch (e) {
      // localStorage corrupto -- se ignora y se muestra solo el ejemplo.
    }
  }

  document.getElementById("bandejaEntradaBody").innerHTML = filas.map(filaExpediente).join("");

  const porExpediente = Object.fromEntries(filas.map((f) => [f.expediente, f]));

  document.querySelectorAll("[data-expediente-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const expediente = btn.closest("tr").dataset.expediente;
      mostrarBitacora(porExpediente[expediente]);
    });
  });

  function mostrarBitacora(row) {
    const cardsHtml = [
      `<div class="pasos-card actual">
        <div><span class="num">1</span><span class="actor">${row.aprobador}</span></div>
        <dl>
          <div><span>Rol:</span><span>APROBADOR</span></div>
          <div><span>Tipo Persona:</span><span>USUARIO</span></div>
          <div><span>Estado:</span><span>EN PROCESO</span></div>
          <div><span>Fecha Accion:</span><span></span></div>
        </dl>
      </div>`,
      ...row.responsables.map((texto, i) => {
        const [nombreRol] = texto.split(" — Rol: ");
        const rol = texto.split(" — Rol: ")[1] || "FIRMANTE";
        return `
        <div class="pasos-card pendiente">
          <div><span class="num">${i + 2}</span><span class="actor">${nombreRol}</span></div>
          <dl>
            <div><span>Rol:</span><span>${rol}</span></div>
            <div><span>Tipo Persona:</span><span>USUARIO</span></div>
            <div><span>Estado:</span><span>EN PROCESO</span></div>
            <div><span>Fecha Accion:</span><span></span></div>
          </dl>
        </div>`;
      }),
    ].join("");

    document.getElementById("bitacoraInline").innerHTML = `
      <div class="card" style="margin-top: 1.5rem">
        <h2>Interacciones del flujo - Expediente Nro: ${row.expediente}</h2>
        <div class="pasos-row">${cardsHtml}</div>
      </div>`;
  }
})();
