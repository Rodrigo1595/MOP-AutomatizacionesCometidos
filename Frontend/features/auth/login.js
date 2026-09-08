function loginForm() {
  return {
    usuario: "",
    clave: "",
    error: "",
    submit() {
      if (!this.usuario.trim() || !this.clave.trim()) {
        this.error = "Ingresa tu usuario y contraseña.";
        return;
      }
      this.error = "";
      localStorage.setItem("mop_user", this.usuario.trim());
      window.location.href = "features/home/home.html";
    },
  };
}
