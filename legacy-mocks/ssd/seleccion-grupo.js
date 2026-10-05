const usuario = localStorage.getItem("ssd_mock_user") || "usuario de prueba";
document.getElementById("usuarioLine").textContent = "Usuario: " + usuario.toUpperCase();

document.getElementById("selGrupo").addEventListener("change", (e) => {
  localStorage.setItem("ssd_mock_grupo", e.target.value);
  window.location.href = "home.html";
});
