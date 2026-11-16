/**
 * Página del enlace que llega por correo (invitación, confirmar correo nuevo,
 * nueva contraseña o recuperar contraseña). El token viene en el fragmento (#t=...):
 * el navegador no lo manda al servidor al abrir la página. Se lee una vez, se borra
 * de la barra de direcciones y se envía en el body a /api/enlace/*.
 *
 * Recuperar contraseña con MFA: antes de la clave nueva se pide el código de la app
 * (POST /api/enlace/verificar -> `permiso`). Tras 3 fallos solo se acepta un código
 * de recuperación; con él, la app se borra y se vuelve a configurar al iniciar sesión.
 */
const TITULOS = {
  invitacion: "Activa tu cuenta",
  verificacion: "Confirma tu correo",
  clave: "Define una nueva contraseña",
  recuperacion: "Restablece tu contraseña",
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
  if (!res.ok) {
    const err = new Error(data.error || `El servidor respondió ${res.status}.`);
    err.data = data;
    throw err;
  }
  return data;
}

const mensajeDe = (err, sinConexion) => (err instanceof TypeError ? sinConexion : err.message);

function definirClave() {
  return {
    token: leerTokenDelEnlace(),
    estado: "cargando", // cargando | factor | formulario | listo | invalido
    tipo: "",
    nombre: "",
    email: "",
    clave: "",
    confirmacion: "",
    error: "",
    sending: false,

    // Segundo factor (solo recuperación con MFA).
    codigo: "",
    soloRecuperacion: false, // el backend ya no acepta la app (3 fallos en este enlace)
    usarRecuperacion: false, // la persona eligió "Perdí mi teléfono"
    permiso: "",
    configurarMfa: false,

    async init() {
      if (!this.token) {
        this.estado = "invalido";
        this.error = "Este enlace está incompleto. Ábrelo directamente desde el correo o pide uno nuevo.";
        return;
      }
      try {
        const data = await postEnlace("/api/enlace/consultar", { token: this.token });
        Object.assign(this, { tipo: data.tipo, nombre: data.nombre, email: data.email, soloRecuperacion: Boolean(data.solo_recuperacion) });
        this.estado = data.mfa ? "factor" : "formulario";
        if (data.mfa) this.enfocar();
      } catch (err) {
        this.estado = "invalido";
        this.error = mensajeDe(err, "No se pudo conectar con el servidor, recarga la página.");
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

    // --- Segundo factor --------------------------------------------------------
    get modoRecuperacion() {
      return this.soloRecuperacion || this.usarRecuperacion;
    },

    // "Perdí mi teléfono" / "Usar el código de la app" (esto último solo si aún se acepta).
    alternarRecuperacion() {
      if (this.soloRecuperacion) return;
      this.usarRecuperacion = !this.usarRecuperacion;
      this.codigo = "";
      this.error = "";
      this.enfocar();
    },

    get codigoListo() {
      return this.modoRecuperacion ? this.codigo.replace(/[\s-]/g, "").length === 10 : /^\d{6}$/.test(this.codigo);
    },

    limpiarCodigo() {
      if (!this.modoRecuperacion) this.codigo = mfaSoloDigitos(this.codigo);
    },

    async verificar() {
      if (this.sending) return;
      if (!this.codigoListo) {
        this.error = this.modoRecuperacion ? "Escribe uno de tus códigos de recuperación." : "Escribe los 6 dígitos de tu app.";
        return;
      }
      this.error = "";
      this.sending = true;
      try {
        const data = await postEnlace("/api/enlace/verificar", { token: this.token, codigo: this.codigo });
        this.permiso = data.permiso;
        this.estado = "formulario";
      } catch (err) {
        this.error = mensajeDe(err, "No se pudo conectar con el servidor, intenta de nuevo.");
        const d = err.data || {};
        if (d.anulado) this.estado = "invalido";
        if (d.solo_recuperacion && !this.soloRecuperacion) this.soloRecuperacion = true;
        this.enfocar();
      } finally {
        this.codigo = "";
        this.sending = false;
      }
    },

    enfocar() {
      this.$nextTick(() => this.$refs.codigo && this.$refs.codigo.focus());
    },

    // --- Clave nueva -----------------------------------------------------------
    async submit() {
      if (this.sending) return;
      this.error = "";
      if (this.pideClave) {
        if (!this.claveCumple) { this.error = "La contraseña no cumple los requisitos."; return; }
        if (this.clave !== this.confirmacion) { this.error = "Las contraseñas no coinciden."; return; }
      }
      this.sending = true;
      try {
        const data = await postEnlace("/api/enlace/usar", {
          token: this.token, clave: this.pideClave ? this.clave : undefined, permiso: this.permiso || undefined,
        });
        this.configurarMfa = Boolean(data.configurar_mfa);
        this.estado = "listo";
        this.clave = "";
        this.confirmacion = "";
      } catch (err) {
        this.error = mensajeDe(err, "No se pudo conectar con el servidor, intenta de nuevo.");
        // El permiso venció (10 min): hay que volver a pasar el segundo factor.
        if (err.data && err.data.factor) {
          this.permiso = "";
          this.estado = "factor";
          this.enfocar();
        }
      } finally {
        this.sending = false;
      }
    },
  };
}
