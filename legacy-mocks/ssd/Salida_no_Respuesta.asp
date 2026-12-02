<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Enviar Nuevos Documentos</title>
  <link rel="stylesheet" href="/comun/mock.css">
  <link rel="stylesheet" href="/ssd/ssd.css">
  <script src="/comun/mock.js"></script>
</head>
<body class="marco">
  <!-- Como el real: cambiar el Tipo Documento envia el formulario y recarga la pagina
       conservando lo ya escrito (aqui, por GET). -->
  <form class="form-ssd" name="frmDocumento" method="get" action="/ssd/Salida_no_Respuesta.asp" autocomplete="off">
    <h1>Entrada › Crear Nuevos Documentos</h1>
    <input type="hidden" name="HTxtPagina" value="Salida_no_Respuesta.asp">
    <div class="tarjeta grilla">
      <label>Documento</label>
      <div class="radios">
        <label><input type="radio" name="RdbDoc" value="T"> A Trámite</label>
        <label><input type="radio" name="RdbDoc" value="C"> Conocimiento</label>
      </div>

      <label for="TxtOriginado_Des">Firmado/Originado por</label>
      <div><input type="text" id="TxtOriginado_Des" name="TxtOriginado_Des" placeholder="Escriba y presione Enter">
        <input type="hidden" name="HTxtOriginado_Cod"></div>

      <label for="TxtDestinatario_Des">Destinatario</label>
      <div><input type="text" id="TxtDestinatario_Des" name="TxtDestinatario_Des" placeholder="Escriba y presione Enter">
        <input type="hidden" name="HTxtDestinatario_Cod"></div>

      <label for="Cbo_TipoDocto">Tipo Documento</label>
      <select id="Cbo_TipoDocto" name="Cbo_TipoDocto">
        <option value="">Seleccione</option>
        <option value="OF">OFICIO</option>
        <option value="ME">MEMORANDUM</option>
        <option value="RC">RESOLUCIÓN COMETIDO DE SERVICIO</option>
        <option value="RE">RESOLUCIÓN EXENTA</option>
      </select>

      <label for="TxtDescripcion">Materia</label>
      <input type="text" id="TxtDescripcion" name="TxtDescripcion" maxlength="250">

      <label for="TxtDirigido_Des">Enviado a</label>
      <div><input type="text" id="TxtDirigido_Des" name="TxtDirigido_Des" placeholder="Escriba y presione Enter">
        <input type="hidden" name="HTxtDirigido_Cod"></div>
    </div>
    <div class="fila-botones"><input type="button" name="Grabar" value="Grabar"></div>
  </form>

  <script>
    (function () {
      const form = document.forms.frmDocumento;
      const params = new URLSearchParams(location.search);
      // Recupera lo escrito antes de la recarga por el cambio de Tipo Documento.
      ["TxtOriginado_Des", "HTxtOriginado_Cod", "TxtDestinatario_Des", "HTxtDestinatario_Cod",
        "Cbo_TipoDocto", "TxtDescripcion", "TxtDirigido_Des", "HTxtDirigido_Cod"].forEach(function (n) {
        if (params.has(n)) form.elements[n].value = params.get(n);
      });
      const rdb = params.get("RdbDoc");
      if (rdb) form.querySelector('input[name="RdbDoc"][value="' + rdb + '"]').checked = true;

      form.elements.Cbo_TipoDocto.addEventListener("change", function () {
        form.submit();
      });

      // Estos campos no son texto libre: Enter abre la ventana de busqueda.
      ["TxtOriginado_Des", "TxtDestinatario_Des", "TxtDirigido_Des"].forEach(function (campo) {
        const input = form.elements[campo];
        input.addEventListener("input", function () {
          form.elements["H" + campo.replace(/_Des$/, "_Cod")].value = "";
        });
        input.addEventListener("keydown", function (e) {
          if (e.key !== "Enter") return;
          e.preventDefault();
          window.open("/ssd/seleccion_origenes_destinos.asp?campo=" + encodeURIComponent(campo) +
            "&q=" + encodeURIComponent(input.value), "seleccion", "width=560,height=460");
        });
      });

      form.elements.Grabar.addEventListener("click", function () {
        const v = (n) => (form.elements[n].value || "").trim();
        if (!form.querySelector('input[name="RdbDoc"]:checked')) return alert("Indique si el documento es A Trámite o Conocimiento.");
        if (!v("HTxtOriginado_Cod")) return alert("Ingrese Firmado/Originado por:");
        if (!v("HTxtDestinatario_Cod")) return alert("Ingrese Destinatario:");
        if (!v("Cbo_TipoDocto")) return alert("Ingrese Tipo Documento:");
        if (!v("TxtDescripcion")) return alert("Ingrese Materia:");
        if (!v("HTxtDirigido_Cod")) return alert("Ingrese Enviado a:");
        const numero = QA.numero(9);
        const docs = QA.leer("qa-ssd-documentos") || {};
        docs[numero] = {
          materia: v("TxtDescripcion"),
          tipo: form.elements.Cbo_TipoDocto.selectedOptions[0].textContent,
          originado: v("TxtOriginado_Des"),
          destinatario: v("TxtDestinatario_Des"),
          enviadoA: v("TxtDirigido_Des"),
          fecha: new Date().toISOString(),
        };
        QA.guardar("qa-ssd-documentos", docs);
        alert("Documento ingresado correctamente. El Numero de Proceso es: " + numero);
        location.href = "/ssd/bandeja_op.asp";
      });
    })();
  </script>
</body>
</html>
