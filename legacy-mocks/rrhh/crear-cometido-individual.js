document.getElementById("btnBuscarFuncionario").addEventListener("click", () => {
  const rut = document.getElementById("rutFuncionario").value.trim();
  if (!rut) {
    alert("Ingrese el RUT del funcionario.");
    return;
  }
  if (!buscarFuncionarioMock(rut)) {
    alert("Funcionario no encontrado.");
    return;
  }
  localStorage.setItem("rrhh_rut_buscado", rut);
  window.location.href = "consulta-datos-funcionario.html";
});

document.getElementById("btnCerrar").addEventListener("click", () => {
  window.location.href = "home.html";
});
