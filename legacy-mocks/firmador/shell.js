(function () {
  const ICON_HOME = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>';
  const ICON_TABLE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/></svg>';
  const ICON_CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="chevron"><path d="m6 9 6 6 6-6"/></svg>';

  const root = document.getElementById("appShell");
  if (!root) return;
  const active = root.dataset.active || "";

  root.innerHTML = `
    <div class="top-accent"></div>
    <header class="navbar">
      <div class="navbar-brand">
        <img src="/assets/logo_mop.png" alt="MOP" />
        <span>Firma MOP</span>
      </div>
      <div class="navbar-user">
        <div class="user-info">
          <span class="user-name" id="userName">USUARIO DE PRUEBA</span>
          <span class="user-role">Funcionario (mock)</span>
        </div>
        <div style="position: relative">
          <button class="avatar" id="avatarToggle">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/></svg>
            <span class="avatar-dot"></span>
          </button>
          <div class="dropdown" id="avatarDropdown">
            <a href="#" id="logout">Cerrar sesión</a>
          </div>
        </div>
      </div>
    </header>

    <nav class="subnav">
      <a href="home.html" class="subnav-item ${active === "inicio" ? "active" : ""}">${ICON_HOME} Inicio</a>
      <a href="mis-expedientes.html" class="subnav-item ${active === "expedientes" ? "active" : ""}">${ICON_TABLE} Mis Expedientes</a>
      <a href="bandeja-busqueda.html" class="subnav-item ${active === "bandeja" ? "active" : ""}">${ICON_TABLE} Bandeja Búsqueda</a>
      <div style="position: relative">
        <button class="subnav-item ${active === "flujo" ? "active" : ""}" id="flujoToggle">${ICON_TABLE} Flujo ${ICON_CHEVRON}</button>
        <div class="dropdown" id="flujoDropdown">
          <a href="bandeja-entrada.html">Bandeja Entrada</a>
          <a href="#" data-noop>Bandeja Salida</a>
          <a href="#" data-noop>Bandeja Finalizados</a>
          <a href="creacion-flujo.html">Enviar Documento a Flujo</a>
        </div>
      </div>
    </nav>

    <button class="chat-bubble" id="chatBubble" title="Chat (no implementado en este mock)">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
    </button>
  `;

  const usuario = localStorage.getItem("firmador_mock_user") || "usuario de prueba";
  document.getElementById("userName").textContent = usuario.toUpperCase();

  document.getElementById("chatBubble").addEventListener("click", () => {
    alert("Chat no implementado en este mock.");
  });

  document.getElementById("logout").addEventListener("click", (e) => {
    e.preventDefault();
    localStorage.removeItem("firmador_mock_user");
    window.location.href = "index.html";
  });

  // Flujo (subnav) y avatar (navbar) comparten el mismo patrón de dropdown.
  [
    { toggle: "flujoToggle", dropdown: "flujoDropdown" },
    { toggle: "avatarToggle", dropdown: "avatarDropdown" },
  ].forEach(({ toggle, dropdown }) => {
    const toggleEl = document.getElementById(toggle);
    const dropdownEl = document.getElementById(dropdown);
    toggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !dropdownEl.classList.contains("open");
      document.querySelectorAll(".dropdown.open").forEach((d) => d.classList.remove("open"));
      if (willOpen) dropdownEl.classList.add("open");
    });
  });
  document.addEventListener("click", () => {
    document.querySelectorAll(".dropdown.open").forEach((d) => d.classList.remove("open"));
  });
  document.querySelectorAll(".dropdown a[data-noop]").forEach((a) => {
    a.addEventListener("click", (e) => e.preventDefault());
  });
})();
