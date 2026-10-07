const MAX_FILE_BYTES = 10 * 1024 * 1024;
// El botón "Descargar template" genera un .csv (ver downloadTemplate más
// abajo) -- hay que aceptarlo también, si no el usuario no puede resubir su
// propia plantilla sin cambiarle la extensión a mano.
const VALID_EXTENSIONS = /\.(xls|xlsx|csv)$/i;

// Llamada directa navegador -> n8n (sin pasar por el backend, que todavía
// no tiene endpoint de subida). Local: webhook de tu n8n en localhost:5678.
// TODO(producción): cuando se decida la arquitectura final con Rodrigo,
// esto probablemente deba pasar por el backend en vez de llamar a n8n
// directo desde el navegador (hoy expondría la URL del webhook al público).
function n8nWebhookUrl() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return "http://localhost:5678/webhook/subir-cometidos";
  }
  return `${location.protocol}//n8n.${location.hostname.replace(/^app\./, "")}/webhook/subir-cometidos`;
}

function xlsUploader() {
  return {
    file: null,
    dragOver: false,
    validating: false,
    errors: [],
    warnings: [],
    success: false,
    saving: false,
    saved: false,
    saveError: "",

    get canSave() {
      return this.file && !this.validating && this.errors.length === 0;
    },

    handleSelect(event) {
      this.processFile(event.target.files[0]);
    },

    handleDrop(event) {
      this.dragOver = false;
      this.processFile(event.dataTransfer.files[0]);
    },

    processFile(selected) {
      if (!selected) return;
      this.file = selected;
      this.saved = false;
      this.saveError = "";
      this.validate();
    },

    validate() {
      this.errors = [];
      this.warnings = [];
      this.success = false;

      if (!VALID_EXTENSIONS.test(this.file.name)) {
        this.errors.push("Archivo no soportado, extensión incorrecta.");
      }
      if (this.file.size > MAX_FILE_BYTES) {
        this.errors.push("Archivo excede el tamaño máximo soportado (10MB).");
      }
      if (this.errors.length > 0) return;

      // Validación de contenido simulada (mock) hasta conectar el webhook
      // de n8n que hará esta revisión fila por fila sobre el archivo real.
      this.validating = true;
      setTimeout(() => {
        this.warnings = [
          "Línea 2: contiene una fecha anterior a la de hoy en el campo Fecha.",
        ];
        this.success = true;
        this.validating = false;
      }, 700);
    },

    reset() {
      this.file = null;
      this.errors = [];
      this.warnings = [];
      this.success = false;
      this.saved = false;
      this.saveError = "";
      this.$refs.fileInput.value = "";
    },

    async save() {
      if (!this.canSave || this.saving) return;

      this.saving = true;
      this.saveError = "";

      const formData = new FormData();
      formData.append("archivo", this.file, this.file.name);

      try {
        const res = await fetch(n8nWebhookUrl(), { method: "POST", body: formData });
        if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
        this.saved = true;
      } catch (err) {
        this.saveError =
          "No se pudo iniciar la automatización (¿está corriendo tu n8n local y el workflow con el Webhook activo?). " +
          "Detalle: " + err.message;
      } finally {
        this.saving = false;
      }
    },

    formatSize(bytes) {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    },

    downloadTemplate() {
      const headers = ["Nombre", "RUT", "Fecha", "Origen", "Destino", "Motivo", "Monto"];
      const blob = new Blob([headers.join(";") + "\n"], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "plantilla_cometidos.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
  };
}
