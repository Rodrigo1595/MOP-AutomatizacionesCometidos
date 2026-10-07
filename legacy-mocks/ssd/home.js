const usuario = localStorage.getItem("ssd_mock_user") || "usuario de prueba";
document.getElementById("usuarioNombre").textContent = usuario.toUpperCase();

document.getElementById("entradaToggle").addEventListener("click", (e) => {
  e.stopPropagation();
  document.getElementById("entradaDropdown").classList.toggle("open");
});

document.addEventListener("click", () => {
  document.getElementById("entradaDropdown").classList.remove("open");
});

document.querySelectorAll(".nav-dropdown a[data-noop]").forEach((a) => {
  a.addEventListener("click", (e) => e.preventDefault());
});

document.getElementById("salirLink").addEventListener("click", () => {
  localStorage.removeItem("ssd_mock_user");
  localStorage.removeItem("ssd_mock_grupo");
  window.location.href = "index.html";
});
