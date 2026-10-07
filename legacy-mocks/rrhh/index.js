document.getElementById("btnIniciarSesion").addEventListener("click", () => {
  const usuario = document.getElementById("usuario").value.trim();
  const password = document.getElementById("password").value.trim();
  const error = document.getElementById("loginError");

  if (!usuario || !password) {
    error.textContent = "Ingrese usuario y contraseña.";
    return;
  }

  error.textContent = "";
  localStorage.setItem("rrhh_mock_user", usuario);
  window.location.href = "home.html";
});
