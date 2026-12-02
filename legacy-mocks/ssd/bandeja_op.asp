<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Documentos ingresados</title>
  <link rel="stylesheet" href="/comun/mock.css">
  <link rel="stylesheet" href="/ssd/ssd.css">
  <script src="/comun/mock.js"></script>
</head>
<body class="marco">
  <div class="form-ssd">
    <h1>Documentos ingresados</h1>
    <table><thead><tr><th>N° Proceso</th><th>Tipo</th><th>Materia</th><th>Enviado a</th><th>Fecha</th></tr></thead>
      <tbody id="lista"></tbody></table>
  </div>
  <script>
    const docs = QA.leer("qa-ssd-documentos") || {};
    const tbody = document.getElementById("lista");
    const numeros = Object.keys(docs).sort().reverse();
    if (!numeros.length) tbody.innerHTML = "<tr><td colspan='5'>Sin documentos todavía.</td></tr>";
    numeros.forEach((n) => {
      const d = docs[n];
      const tr = document.createElement("tr");
      [n, d.tipo, d.materia, d.enviadoA, new Date(d.fecha).toLocaleString("es-CL")].forEach((v) => {
        const td = document.createElement("td");
        td.textContent = v;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  </script>
</body>
</html>
