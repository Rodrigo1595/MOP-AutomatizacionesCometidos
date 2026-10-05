(function () {
  // Nombre genérico para el segundo firmante del flujo -- en las capturas
  // reales aparecía el nombre de un funcionario real, acá se usa un
  // placeholder para no incluir datos de una persona real en el mock.
  const ACTOR_2 = "JEFE DIRECTO (MOCK)";

  function usuarioActual() {
    return (localStorage.getItem("firmador_mock_user") || "usuario de prueba").toUpperCase();
  }

  function closeBtn() {
    return '<button class="modal-close" data-close>&times;</button>';
  }

  function renderBitacora(row) {
    const actor1 = usuarioActual();
    const { expediente, archivo, fecha, pasos } = row;
    const eventos = [
      [`Creación de Expediente Nro#${expediente}`, fecha, actor1],
      ["INICIO", fecha, actor1],
      [`Registro Archivo Principal (${archivo}) del Expediente Nro# ${expediente}`, fecha, actor1],
      [`Adjunto Documento Principal ${archivo}`, fecha, actor1],
    ];
    if (pasos >= 1) {
      eventos.push(
        ["Ha Aprobado el Documento Principal", fecha, actor1],
        [
          `Registro del Flujo del Expediente Nro# ${expediente} para la interacción en el Archivo Principal por parte de ${actor1} el cual tiene el orden de 1 el a Aprobado el Archivo`,
          fecha,
          actor1,
        ]
      );
    }
    if (pasos >= 3) {
      eventos.push(
        ["Ha Firmado el Documento Principal", fecha, actor1],
        [
          `Registro del Flujo del Expediente Nro# ${expediente} para la interacción en el Archivo Principal por parte de ${actor1} el cual tiene el orden de 2 el a Firmado el Archivo`,
          fecha,
          actor1,
        ],
        ["Ha Firmado el Documento Principal", fecha, ACTOR_2],
        [
          `Registro del Flujo del Expediente Nro# ${expediente} para la interacción en el Archivo Principal por parte de ${ACTOR_2} el cual tiene el orden de 3 el a Firmado el Archivo`,
          fecha,
          ACTOR_2,
        ],
        ["Ha Finalizado el Expediente", fecha, ACTOR_2]
      );
    } else {
      eventos.push(["Ha Finalizado el Expediente", fecha, actor1]);
    }

    const rows = eventos
      .map(([desc, f, actor]) => `<tr><td>${desc}</td><td>${f}</td><td>${actor}</td></tr>`)
      .join("");

    return `
      ${closeBtn()}
      <h3>Bitácora Expediente</h3>
      <table>
        <thead><tr><th>Descripción</th><th>Fecha Evento</th><th>Actor</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function renderPasos(row) {
    const actor1 = usuarioActual();
    const { expediente, fecha, pasos } = row;
    const cards = [];
    if (pasos >= 1) cards.push({ n: 1, actor: actor1, rol: "APROBADOR", estado: "APROBADO" });
    if (pasos >= 3) {
      cards.push({ n: 2, actor: actor1, rol: "FIRMANTE", estado: "FIRMADO" });
      cards.push({ n: 3, actor: ACTOR_2, rol: "FIRMANTE", estado: "FIRMADO" });
    }

    const cardsHtml = cards
      .map(
        (c) => `
        <div class="pasos-card">
          <div><span class="num">${c.n}</span><span class="actor">${c.actor}</span></div>
          <dl>
            <div><span>Rol:</span><span>${c.rol}</span></div>
            <div><span>Tipo Persona:</span><span>USUARIO</span></div>
            <div><span>Estado:</span><span>${c.estado}</span></div>
            <div><span>Fecha Accion:</span><span>${fecha}</span></div>
          </dl>
        </div>
      `
      )
      .join("");

    return `
      ${closeBtn()}
      <h3>Interacciones del flujo - Expediente Nro: ${expediente}</h3>
      <div class="pasos-row">${cardsHtml}</div>
    `;
  }

  function renderComentarios(row) {
    const actor1 = usuarioActual();
    const { archivo, fecha } = row;
    const items = [
      ["INICIO", fecha, actor1, false],
      [`Adjunto Documento Principal ${archivo}`, fecha, actor1, false],
      ["Comentario de prueba", fecha, actor1, true],
      ["Ha Aprobado el Documento Principal", fecha, actor1, false],
    ];

    const itemsHtml = items
      .map(
        ([desc, f, actor, deletable]) => `
        <div class="comment-item">
          <div>${desc}</div>
          <div class="comment-meta">${f} ${actor}</div>
          ${
            deletable
              ? `<button class="comment-delete" title="Eliminar" data-noop>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
                </button>`
              : ""
          }
        </div>
      `
      )
      .join("");

    return `
      ${closeBtn()}
      <h3>Comentarios Y/o Documentación</h3>
      <div class="comments-list">${itemsHtml}</div>
    `;
  }

  function renderAdjuntos(row) {
    const { archivo } = row;
    return `
      ${closeBtn()}
      <h3>Documentos Adjuntos y Principal</h3>
      <table>
        <thead><tr><th>Nombre Documento</th><th>Tipo Archivo</th><th>Acciones</th></tr></thead>
        <tbody>
          <tr>
            <td>${archivo}</td>
            <td>Principal</td>
            <td><button class="btn-secondary" data-noop>Descargar Archivo</button></td>
          </tr>
        </tbody>
      </table>
    `;
  }

  const RENDERERS = {
    bitacora: renderBitacora,
    pasos: renderPasos,
    comentarios: renderComentarios,
    adjuntos: renderAdjuntos,
  };

  function openModal(html) {
    const overlay = document.getElementById("modalOverlay");
    overlay.querySelector(".modal").innerHTML = html;
    overlay.classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalOverlay").classList.add("hidden");
  }

  document.addEventListener("click", (e) => {
    const modalBtn = e.target.closest("[data-modal]");
    if (modalBtn) {
      const tr = modalBtn.closest("tr");
      const row = {
        expediente: tr.dataset.expediente,
        archivo: tr.dataset.archivo,
        fecha: tr.dataset.fecha,
        pasos: Number(tr.dataset.pasos),
      };
      openModal(RENDERERS[modalBtn.dataset.modal](row));
      return;
    }

    const alertBtn = e.target.closest("[data-alert]");
    if (alertBtn) {
      alert(alertBtn.dataset.alert);
      return;
    }

    if (e.target.closest("[data-noop]")) {
      e.preventDefault();
      return;
    }

    if (e.target.closest("[data-close]") || e.target.id === "modalOverlay") {
      closeModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });
})();
