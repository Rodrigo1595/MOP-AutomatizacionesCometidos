function loginForm() {
  return {
    usuario: "",
    clave: "",
    error: "",
    sending: false,
    async submit() {
      if (!this.usuario.trim() || !this.clave.trim()) {
        this.error = "Ingresa tu correo y contraseña.";
        return;
      }
      if (this.sending) return;
      this.error = "";
      this.sending = true;

      try {
        const res = await fetch(`${apiBase()}/api/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ usuario: this.usuario.trim(), clave: this.clave }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);

        startSession(data);
        window.location.replace(sessionHomeUrl());
      } catch (err) {
        this.clave = "";
        this.error = err instanceof TypeError ? "No se pudo conectar con el servidor, intenta de nuevo." : err.message;
      } finally {
        this.sending = false;
      }
    },
  };
}
