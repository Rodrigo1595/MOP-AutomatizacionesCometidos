document.getElementById("togglePass").addEventListener("click", () => {
  const pass = document.getElementById("inp_pass");
  pass.type = pass.type === "password" ? "text" : "password";
});

document.getElementById("btnLogin").addEventListener("click", () => {
  const usuario = document.getElementById("inp_usr").value.trim();
  const clave = document.getElementById("inp_pass").value.trim();
  const error = document.getElementById("loginError");

  if (!usuario || !clave) {
    error.textContent = "Ingrese usuario y contraseña.";
    return;
  }

  error.textContent = "";
  localStorage.setItem("firmador_mock_user", usuario);
  window.location.href = "home.html";
});

document.getElementById("btnClaveUnica").addEventListener("click", () => {
  alert("ClaveÚnica no está implementada en este mock.");
});
