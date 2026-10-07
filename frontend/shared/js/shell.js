/**
 * Componente Alpine del shell de la aplicación. Carga por fetch() los
 * partials compartidos (sidebar+topbar y footer+bot) e inserta sus nodos
 * como hijos directos de .app-shell -reemplazando los marcadores <div>-
 * para que el grid layout de shell.css los posicione correctamente.
 *
 * Alpine ya observa el DOM con un MutationObserver y auto-inicializa
 * cualquier nodo nuevo conectado al documento, así que NO se debe llamar
 * Alpine.initTree() manualmente aquí: hacerlo duplica los bindings (por
 * ejemplo @click) y provoca comportamientos como abrir/cerrar el chat solo.
 *
 * Requiere que la página se sirva por http(s)://, no por file:// (fetch de
 * archivos locales es bloqueado por CORS en la mayoría de navegadores).
 */
function appShell() {
  return {
    user: "Usuario",
    year: new Date().getFullYear(),
    botOpen: false,
    menuOpen: false,
    activePage: document.body.dataset.page || "",
    chatMessages: [
      { from: "bot", text: "¡Hola! Soy el asistente virtual del sistema de Cometidos. Pregúntame por el estado de un cometido (ej: \"¿cómo va el cometido 123?\")." },
    ],
    chatInput: "",
    chatSending: false,

    async init() {
      this.user = localStorage.getItem("mop_user") || "Usuario";

      const navNodes = await this.loadPartial(
        "../../shared/partials/nav.html",
        document.getElementById("shell-nav")
      );
      const chromeNodes = await this.loadPartial(
        "../../shared/partials/chrome.html",
        document.getElementById("shell-chrome")
      );

      [...navNodes, ...chromeNodes].forEach((node) => this.markActiveLink(node));
    },

    async loadPartial(url, marker) {
      // Alpine llama a init() solo; si igual llegara a ejecutarse dos veces,
      // el marcador ya fue reemplazado y no hay nada que insertar.
      if (!marker || !marker.parentNode) return [];
      const html = await fetch(url).then((response) => response.text());
      const template = document.createElement("template");
      template.innerHTML = html.trim();
      const nodes = Array.from(template.content.childNodes);
      nodes.forEach((node) => marker.parentNode.insertBefore(node, marker));
      marker.remove();
      return nodes;
    },

    markActiveLink(node) {
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const links = [node, ...node.querySelectorAll("[data-page]")];
      links.forEach((link) => {
        if (link.dataset && link.dataset.page === this.activePage) {
          link.classList.add("nav__link--active");
          link.setAttribute("aria-current", "page");
        }
      });
    },

    logout() {
      localStorage.removeItem("mop_user");
      window.location.href = "../../index.html";
    },

    toggleBot() {
      this.botOpen = !this.botOpen;
    },

    apiBase() {
      // Local dev: backend en localhost:3000. Producción: api.<dominio>,
      // derivado del hostname actual (app.<dominio> -> api.<dominio>) para
      // no hardcodear el dominio en el JS.
      if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
        return "http://localhost:3000";
      }
      return `${location.protocol}//${location.hostname.replace(/^app\./, "api.")}`;
    },

    async sendChatMessage() {
      const text = this.chatInput.trim();
      if (!text || this.chatSending) return;

      this.chatMessages.push({ from: "user", text });
      this.chatInput = "";
      this.chatSending = true;

      try {
        const res = await fetch(`${this.apiBase()}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        });
        const data = await res.json();
        this.chatMessages.push({
          from: "bot",
          text: data.reply || data.error || "No pude procesar tu consulta, intenta de nuevo.",
        });
      } catch (err) {
        this.chatMessages.push({ from: "bot", text: "No pude conectarme al asistente, intenta de nuevo." });
      } finally {
        this.chatSending = false;
        this.$nextTick(() => {
          const body = document.querySelector(".bot-chat__body");
          if (body) body.scrollTop = body.scrollHeight;
        });
      }
    },

    toggleMenu() {
      this.menuOpen = !this.menuOpen;
    },
  };
}
