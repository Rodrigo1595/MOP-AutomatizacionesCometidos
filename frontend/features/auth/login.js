/**
 * Login en dos pasos (EP-04, MFA TOTP):
 *  1. correo + clave -> POST /api/login. Sin MFA responde la sesión; con MFA, un
 *     `desafio` (5 min) y `mfa`: "codigo" (ya tiene app autenticadora) o "enrolar".
 *  2a. código de la app o de recuperación -> POST /api/mfa/verificar -> sesión.
 *  2b. enrolar: POST /api/mfa/enrolar (QR) -> POST /api/mfa/activar con el primer
 *      código -> códigos de recuperación + sesión.
 * El desafío vive solo en memoria (no en storage). Si vence, se vuelve al paso 1.
 * "¿Olvidaste tu contraseña?": POST /api/recuperar {email} -> enlace por correo a
 * definir-clave.html, que pide el segundo factor antes de la clave nueva.
 */
function loginForm() {
  return {
    paso: "clave", // clave | codigo | enrolar | codigos | aviso | recuperar | recuperar-enviado
    usuario: "",
    clave: "",
    error: "",
    sending: false,

    desafio: "",
    codigo: "",
    usarRecuperacion: false,
    qr: "",
    secreto: "",
    codigos: [],
    guardados: false,
    copiado: false,
    sesion: null,
    restantes: null,
    apps: MFA_APPS,

    async post(ruta, datos) {
      let res;
      try {
        res = await fetch(`${apiBase()}${ruta}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(datos),
        });
      } catch {
        throw new Error("No se pudo conectar con el servidor, intenta de nuevo.");
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `El servidor respondió ${res.status}.`);
        // Desafío vencido o cuenta bloqueada: hay que volver a empezar.
        err.reinicio = Boolean(data.reinicio) || res.status === 429;
        throw err;
      }
      return data;
    },

    async enviar(accion) {
      if (this.sending) return;
      this.error = "";
      this.sending = true;
      try {
        await accion();
      } catch (err) {
        this.error = err.message;
        if (err.reinicio && this.paso !== "clave") this.reiniciar(err.message);
      } finally {
        this.sending = false;
      }
    },

    reiniciar(mensaje = "") {
      Object.assign(this, { paso: "clave", desafio: "", codigo: "", clave: "", qr: "", secreto: "", usarRecuperacion: false, error: mensaje });
    },

    // --- ¿Olvidaste tu contraseña? -------------------------------------------
    // El backend responde lo mismo exista o no la cuenta. El mensaje muestra solo
    // las 3 primeras letras de lo que se escribió (con un largo fijo de censura).
    correoRecuperar: "",
    correoCensurado: "",

    irARecuperar() {
      Object.assign(this, { paso: "recuperar", error: "", clave: "", correoRecuperar: this.usuario.trim() });
      this.$nextTick(() => this.$refs.correo && this.$refs.correo.focus());
    },

    recuperar() {
      const email = this.correoRecuperar.trim();
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
        this.error = "Escribe tu correo.";
        return;
      }
      this.enviar(async () => {
        await this.post("/api/recuperar", { email });
        this.correoCensurado = `${email.slice(0, 3)}xxxxx`;
        this.paso = "recuperar-enviado";
      });
    },

    // --- Paso 1 -------------------------------------------------------------
    submit() {
      if (!this.usuario.trim() || !this.clave.trim()) {
        this.error = "Ingresa tu correo y contraseña.";
        return;
      }
      this.enviar(async () => {
        try {
          const data = await this.post("/api/login", { usuario: this.usuario.trim(), clave: this.clave });
          this.clave = "";
          if (!data.mfa) return this.entrar(data);
          this.desafio = data.desafio;
          if (data.mfa === "codigo") {
            this.paso = "codigo";
          } else {
            const qr = await this.post("/api/mfa/enrolar", { desafio: this.desafio });
            this.mostrarQr(qr);
            this.paso = "enrolar";
          }
          this.enfocar();
        } catch (err) {
          this.clave = "";
          throw err;
        }
      });
    },

    // --- Paso 2a: código ---------------------------------------------------
    verificar() {
      if (!this.codigoListo) {
        this.error = this.usarRecuperacion ? "Escribe uno de tus códigos de recuperación." : "Escribe los 6 dígitos de tu app.";
        return;
      }
      this.enviar(async () => {
        const data = await this.post("/api/mfa/verificar", { desafio: this.desafio, codigo: this.codigo });
        this.codigo = "";
        if (data.codigos_restantes === undefined) return this.entrar(data);
        // Entró con un código de recuperación: avisar cuántos quedan antes de seguir.
        this.sesion = data;
        this.restantes = data.codigos_restantes;
        this.paso = "aviso";
      });
    },

    alternarRecuperacion() {
      this.usarRecuperacion = !this.usarRecuperacion;
      this.codigo = "";
      this.error = "";
      this.enfocar();
    },

    get codigoListo() {
      return this.usarRecuperacion ? this.codigo.replace(/[\s-]/g, "").length === 10 : /^\d{6}$/.test(this.codigo);
    },

    limpiarCodigo() {
      if (!this.usarRecuperacion) this.codigo = mfaSoloDigitos(this.codigo);
    },

    // --- Paso 2b: enrolamiento ---------------------------------------------
    mostrarQr({ uri, secreto }) {
      this.qr = mfaQr(uri);
      this.secreto = mfaClaveLegible(secreto);
    },

    activar() {
      if (!/^\d{6}$/.test(this.codigo)) {
        this.error = "Escribe los 6 dígitos que muestra la app.";
        return;
      }
      this.enviar(async () => {
        const data = await this.post("/api/mfa/activar", { desafio: this.desafio, codigo: this.codigo });
        this.codigo = "";
        this.sesion = data;
        this.codigos = data.codigos;
        this.desafio = "";
        this.paso = "codigos";
      });
    },

    descargar() {
      mfaDescargarCodigos(this.codigos, this.sesion.usuario);
      this.guardados = true;
    },

    async copiar() {
      this.copiado = await mfaCopiarCodigos(this.codigos, this.sesion.usuario);
      if (!this.copiado) this.error = "No se pudo copiar: usa Descargar.";
    },

    // --- Final -------------------------------------------------------------
    continuar() {
      this.entrar(this.sesion);
    },

    entrar(data) {
      startSession(data);
      window.location.replace(sessionHomeUrl());
    },

    enfocar() {
      this.$nextTick(() => this.$refs.codigo && this.$refs.codigo.focus());
    },
  };
}
