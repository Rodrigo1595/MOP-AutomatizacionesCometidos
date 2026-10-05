document.getElementById("btnAceptar").addEventListener("click", () => {
  const usuario = document.getElementById("txtUsuario").value.trim();
  const clave = document.getElementById("txtPassword").value.trim();

  if (!usuario || !clave) {
    alert("Debe ingresar usuario y contraseña.");
    return;
  }

  localStorage.setItem("ssd_mock_user", usuario);
  window.location.href = "seleccion-grupo.html";
});

document.getElementById("lnkEnviarCorreo").addEventListener("click", (e) => {
  e.preventDefault();
  alert("Enviar Correo no está implementado en este mock.");
});
