<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Inicio</title>
  <link rel="stylesheet" href="/comun/mock.css">
  <link rel="stylesheet" href="/ssd/ssd.css">
  <script src="/comun/mock.js"></script>
</head>
<body class="marco">
  <div class="form-ssd">
    <h1>Oficina de Partes</h1>
    <p>Bienvenido(a), <span id="usuario"></span>. Use el menú de la izquierda.</p>
  </div>
  <script>document.getElementById("usuario").textContent = localStorage.getItem("qa-ssd-usuario") || "-";</script>
</body>
</html>
