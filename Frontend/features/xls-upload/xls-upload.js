const MAX_FILE_BYTES = 10 * 1024 * 1024;
const VALID_EXTENSIONS = /\.(xls|xlsx)$/i;

function xlsUploader() {
  return {
    file: null,
    dragOver: false,
    validating: false,
    errors: [],
    warnings: [],
    success: false,
    saved: false,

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
      this.$refs.fileInput.value = "";
    },

    save() {
      if (!this.canSave) return;
      this.saved = true;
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
