/**
 * "Mi cuenta" (EP-04): estado del segundo factor de la persona que inició sesión.
 *  - Cambiar de teléfono: pide un código actual (o de recuperación) -> QR -> código
 *    de la app nueva. Cierra las demás sesiones y entrega una nueva.
 *  - Generar códigos de recuperación nuevos: solo con un código de la app.
 *  - Activar / desactivar: solo si el MFA no es obligatorio (desarrollo local).
 * API: GET /api/cuenta y POST /api/cuenta/mfa/{enrolar,activar,codigos,desactivar}.
 */
function cuentaPage() {
  return {
    cargando: true,
    loadError: "",
    datos: null,

    modo: "", // "" | pedir-codigo | enrolar | codigos | regenerar | desactivar
    codigo: "",
    qr: "",
    secreto: "",
    codigos: [],
    guardados: false,
    copiado: false,
    error: "",
    enviando: false,
    toast: "",
    apps: MFA_APPS,

    init() {
      this.load();
    },

    async api(path, options = {}) {
      const res = await authFetch(path, { ...options, headers: { "Content-Type": "application/json" } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
      return data;
    },

    async load() {
      this.cargando = true;
      this.loadError = "";
      try {
        this.datos = await this.api("/api/cuenta");
      } catch (err) {
        this.loadError = err instanceof TypeError ? "No se pudo conectar con el servidor." : err.message;
      } finally {
        this.cargando = false;
      }
    },

    get mfa() {
      return this.datos ? this.datos.mfa : {};
    },

    formatoFecha(fecha) {
      return fecha ? new Date(fecha).toLocaleDateString("es-CL", { dateStyle: "long" }) : "";
    },

    abrir(modo) {
      Object.assign(this, { modo, codigo: "", error: "", qr: "", secreto: "", guardados: false, copiado: false });
      this.$nextTick(() => this.$refs.codigo && this.$refs.codigo.focus());
    },

    cerrar() {
      this.modo = "";
      this.codigos = [];
      this.load();
    },

    async enviar(accion) {
      if (this.enviando) return;
      this.error = "";
      this.enviando = true;
      try {
        await accion();
      } catch (err) {
        this.error = err instanceof TypeError ? "No se pudo conectar con el servidor." : err.message;
      } finally {
        this.enviando = false;
      }
    },

    // Activar (sin MFA) o cambiar de teléfono (con MFA: primero un código actual).
    empezarCambio() {
      if (this.mfa.activo) this.abrir("pedir-codigo");
      else this.pedirQr();
    },

    pedirQr() {
      this.enviar(async () => {
        const data = await this.api("/api/cuenta/mfa/enrolar", { method: "POST", body: JSON.stringify({ codigo: this.codigo }) });
        this.abrir("enrolar");
        this.qr = mfaQr(data.uri);
        this.secreto = mfaClaveLegible(data.secreto);
      });
    },

    confirmar() {
      if (!/^\d{6}$/.test(this.codigo)) {
        this.error = "Escribe los 6 dígitos que muestra la app.";
        return;
      }
      this.enviar(async () => {
        const data = await this.api("/api/cuenta/mfa/activar", { method: "POST", body: JSON.stringify({ codigo: this.codigo }) });
        startSession(data); // las demás sesiones se cerraron; esta es la nueva
        this.codigos = data.codigos;
        this.abrir("codigos");
      });
    },

    regenerar() {
      this.enviar(async () => {
        const data = await this.api("/api/cuenta/mfa/codigos", { method: "POST", body: JSON.stringify({ codigo: this.codigo }) });
        this.codigos = data.codigos;
        this.abrir("codigos");
      });
    },

    desactivar() {
      this.enviar(async () => {
        await this.api("/api/cuenta/mfa/desactivar", { method: "POST", body: JSON.stringify({ codigo: this.codigo }) });
        this.cerrar();
        this.notify("Segundo factor desactivado");
      });
    },

    limpiarCodigo() {
      if (this.modo !== "pedir-codigo") this.codigo = mfaSoloDigitos(this.codigo);
    },

    descargar() {
      mfaDescargarCodigos(this.codigos, this.datos.email);
      this.guardados = true;
    },

    async copiar() {
      this.copiado = await mfaCopiarCodigos(this.codigos, this.datos.email);
      if (!this.copiado) this.error = "No se pudo copiar: usa Descargar.";
    },

    notify(mensaje) {
      this.toast = mensaje;
      setTimeout(() => { this.toast = ""; }, 3000);
    },
  };
}
