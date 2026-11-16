/**
 * Página del enlace que llega por correo (invitación, confirmar correo nuevo o
 * nueva contraseña). El token viene en el fragmento (#t=...): el navegador no lo
 * manda al servidor al abrir la página. Se lee una vez, se borra de la barra de
 * direcciones y se envía en el body a POST /api/enlace/consultar y /api/enlace/usar.
 */
const TITULOS = {
  invitacion: "Activa tu cuenta",
  verificacion: "Confirma tu correo",
  clave: "Define una nueva contraseña",
};

function leerTokenDelEnlace() {
  const m = /(?:^#|&)t=([A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash);
  // Fuera de la barra y del historial: no queda a la vista ni se comparte al copiar la URL.
  if (location.hash) history.replaceState(null, "", location.pathname);
  return m ? m[1] : "";
}

async function postEnlace(ruta, datos) {
  const res = await fetch(`${apiBase()}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
  return data;
}

function definirClave() {
  return {
    token: leerTokenDelEnlace(),
    estado: "cargando", // cargando | formulario | listo | invalido
    tipo: "",
    nombre: "",
    email: "",
    clave: "",
    confirmacion: "",
    error: "",
    sending: false,

    async init() {
      if (!this.token) {
        this.estado = "invalido";
        this.error = "Este enlace está incompleto. Ábrelo directamente desde el correo o pide uno nuevo al administrador.";
        return;
      }
      try {
        const data = await postEnlace("/api/enlace/consultar", { token: this.token });
        Object.assign(this, { tipo: data.tipo, nombre: data.nombre, email: data.email, estado: "formulario" });
      } catch (err) {
        this.estado = "invalido";
        this.error = err instanceof TypeError ? "No se pudo conectar con el servidor, recarga la página." : err.message;
      }
    },

    get titulo() {
      return TITULOS[this.tipo] || "Simple Cometidos";
    },

    get pideClave() {
      return this.tipo !== "verificacion";
    },

    get reglas() {
      return reglasDeClave(this.clave, { nombre: this.nombre, email: this.email });
    },

    get claveCumple() {
      return this.reglas.every((r) => r.ok);
    },

    async submit() {
      if (this.sending) return;
      this.error = "";
      if (this.pideClave) {
        if (!this.claveCumple) { this.error = "La contraseña no cumple los requisitos."; return; }
        if (this.clave !== this.confirmacion) { this.error = "Las contraseñas no coinciden."; return; }
      }
      this.sending = true;
      try {
        await postEnlace("/api/enlace/usar", { token: this.token, clave: this.pideClave ? this.clave : undefined });
        this.estado = "listo";
        this.clave = "";
        this.confirmacion = "";
      } catch (err) {
        this.error = err instanceof TypeError ? "No se pudo conectar con el servidor, intenta de nuevo." : err.message;
      } finally {
        this.sending = false;
      }
    },
  };
}
