<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Selección de orígenes y destinos</title>
  <link rel="stylesheet" href="/comun/mock.css">
  <link rel="stylesheet" href="/ssd/ssd.css">
  <script src="/comun/mock.js"></script>
</head>
<body class="marco">
  <div class="form-ssd">
    <h1>Seleccione</h1>
    <p class="ayuda">Haga clic en el nombre para elegirlo.</p>
    <table class="lista-sel"><thead><tr><th>Código</th><th>Nombre</th></tr></thead><tbody id="lista"></tbody></table>
  </div>
  <script>
    (function () {
      // Unidades ficticias de una direccion regional (incluye las que usa el RPA por defecto).
      const UNIDADES = [
        ["5101", "UNIDAD DE RECURSOS HUMANOS Y ADMINISTRACION DRV V REGION"],
        ["5102", "OFICINA DE PARTES DRV V REGION"],
        ["5103", "DEPARTAMENTO DE CONTABILIDAD DRV V REGION"],
        ["5104", "DEPARTAMENTO DE CONSERVACION DRV V REGION"],
        ["5105", "DEPARTAMENTO DE PROYECTOS DRV V REGION"],
        ["5106", "DIRECCION REGIONAL DE VIALIDAD V REGION"],
        ["5107", "OFICINA PROVINCIAL QUILLOTA"],
        ["5108", "OFICINA PROVINCIAL SAN ANTONIO"],
      ];
      const params = new URLSearchParams(location.search);
      const campo = params.get("campo") || "";
      const q = QA.normalizar(params.get("q") || "");
      const tbody = document.getElementById("lista");
      const encontradas = UNIDADES.filter((u) => QA.normalizar(u[1]).includes(q));
      if (!encontradas.length) tbody.innerHTML = "<tr><td colspan='2'>Sin resultados.</td></tr>";
      encontradas.forEach(function (u) {
        const tr = document.createElement("tr");
        tr.innerHTML = "<td></td><td></td>";
        tr.children[0].textContent = u[0];
        tr.children[1].textContent = u[1];
        tr.children[1].addEventListener("click", function () {
          const doc = window.opener && window.opener.document;
          if (doc && campo) {
            doc.getElementsByName(campo)[0].value = u[1];
            doc.getElementsByName("H" + campo.replace(/_Des$/, "_Cod"))[0].value = u[0];
          }
          window.close();
        });
        tbody.appendChild(tr);
      });
    })();
  </script>
</body>
</html>
