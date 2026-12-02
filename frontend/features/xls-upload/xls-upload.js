const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_MESSAGES = 12;
const POLL_MS = 3000;
const COLA_MS = 5000;
const POLL_TIMEOUT_MS = 15 * 60 * 1000;
const HOJA_CARGA = "Cometidos";
const MAX_FILAS_LEIDAS = 202; // encabezado + 200 filas + 1 para detectar que sobran
// SheetJS 0.20.3 servido desde el propio sitio (ver shared/vendor/README.md):
// las versiones de cdnjs/npm (<= 0.18.5) tienen CVE-2023-30533 y CVE-2024-22363.
const SHEETJS_URL = "../../shared/vendor/xlsx.full.min.js";
const PLANTILLA_URL = "/plantillas/plantilla-cometidos.xlsm";

// Enlaces para observar la automatización: monitor noVNC y ejecuciones de n8n.
function observeLinks() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return { monitor: "http://localhost:6080/", n8n: "http://localhost:5678/home/executions" };
  }
  const domain = location.hostname.replace(/^app\./, "");
  return {
    monitor: `${location.protocol}//monitor.${domain}/`,
    n8n: `${location.protocol}//n8n.${domain}/home/executions`,
  };
}

// --- Lectura del .xlsx -------------------------------------------------------
// Aquí solo se leen las celdas: TODAS las reglas (RUT, fechas, montos, listas,
// fórmulas, caracteres) las aplica el backend (backend/src/services/validar-cometidos.js).

function cargarSheetJs() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SHEETJS_URL;
    s.onload = resolve;
    s.onerror = () => reject(new Error("No se pudo cargar el lector de Excel."));
    document.head.appendChild(s);
  });
}

// Un .xlsx es un zip: empieza con los bytes 50 4B 03 04 ("PK.."). Corta archivos renombrados (.xls, .csv, .exe...).
async function esZip(file) {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
}

// Devuelve { encabezados, filas } de la hoja "Cometidos", o lanza Error con el motivo de rechazo.
// Partes del paquete que la plantilla nunca trae: macros Excel 4.0, controles
// ActiveX, objetos incrustados y vínculos externos (no customXml: Office lo agrega
// solo, p. ej. con etiquetas de confidencialidad). Los nombres de las entradas de
// un zip van sin comprimir, así que basta buscarlos en los bytes.
// Las macros VBA (xl/vbaProject.bin) sí vienen desde 2026-11-17, porque la
// plantilla .xlsm las trae: aquí nunca se ejecutan (SheetJS solo lee celdas) y el
// archivo no sale del navegador, al backend solo llegan las celdas en JSON.
const PARTES_PROHIBIDAS = /xl\/macrosheets\/|xl\/dialogsheets\/|xl\/activeX\/|xl\/embeddings\/|xl\/externalLinks\//i;

async function leerPlantilla(file) {
  await cargarSheetJs();
  const datos = await file.arrayBuffer();
  if (PARTES_PROHIBIDAS.test(new TextDecoder("latin1").decode(datos))) {
    throw new Error("el archivo contiene macros Excel 4.0, objetos incrustados o vínculos externos. Usa la plantilla oficial (.xlsm).");
  }
  // sheetStubs: sin él, SheetJS omite las celdas con fórmula que no tienen valor calculado.
  const wb = window.XLSX.read(datos, {
    type: "array", cellFormula: true, cellDates: true, dense: true, sheetStubs: true, sheetRows: MAX_FILAS_LEIDAS,
  });
  const hoja = wb.Sheets[HOJA_CARGA];
  if (!hoja) throw new Error(`no tiene la hoja "${HOJA_CARGA}". Usa la plantilla oficial.`);
  for (const fila of hoja["!data"] || []) {
    if ((fila || []).some((celda) => celda && celda.f)) {
      throw new Error("el archivo contiene fórmulas. Escribe solo valores en la plantilla.");
    }
  }
  const [encabezados = [], ...filas] = window.XLSX.utils.sheet_to_json(hoja, {
    header: 1, raw: false, dateNF: "dd-mm-yyyy", defval: "", blankrows: false,
  });
  return { encabezados, filas };
}

function xlsUploader() {
  return {
    file: null,
    carga: null, // { encabezados, filas } leídos del .xlsx
    dragOver: false,
    validating: false,
    errors: [],
    warnings: [],
    success: false,
    saving: false,
    saved: false,
    saveError: "",
    run: null, // { id, estado, posicion, filas, error } de la ejecución que se está mirando
    pollTimer: null,
    pollDesde: 0,
    // Cola de cargas del servidor (GET /api/cola): sigue ahí aunque se cierre la página.
    cola: { activas: [], recientes: [] },
    colaError: "",
    colaTimer: null,
    links: observeLinks(),

    // Se puede subir otra planilla aunque haya una en curso: queda en la cola.
    get canSave() {
      return this.file && this.carga && !this.validating && this.errors.length === 0;
    },

    get runActive() {
      return !!this.run && (this.run.estado === "en_proceso" || this.run.estado === "en_cola");
    },

    // Al entrar (o volver) a la página: muestra la cola y retoma el avance de la carga en curso.
    async init() {
      await this.cargarCola();
      const enCurso = this.cola.activas.find((e) => e.estado === "en_proceso" && e.id);
      const mia = this.cola.activas.find((e) => e.id);
      if (enCurso || mia) this.verEjecucion((enCurso || mia).id);
      this.colaTimer = setInterval(() => this.cargarCola(), COLA_MS);
    },

    async cargarCola() {
      try {
        const res = await authFetch("/api/cola");
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `el servidor respondió ${res.status}.`);
        this.cola = { activas: data.activas || [], recientes: data.recientes || [] };
        this.colaError = "";
      } catch (err) {
        this.colaError = `No se pudo leer la cola: ${err.message}`;
      }
    },

    verEjecucion(id) {
      this.run = { id, estado: "consultando", posicion: 0, filas: [], error: null };
      this.startPolling(Date.now());
    },

    async quitar(item) {
      if (!confirm(`¿Quitar "${item.archivo}" de la cola? Sus cometidos no se procesarán.`)) return;
      try {
        const res = await authFetch(`/api/ejecuciones/${item.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `el servidor respondió ${res.status}.`);
        if (this.run && this.run.id === item.id) this.verEjecucion(item.id);
      } catch (err) {
        alert(`No se pudo quitar la carga: ${err.message}`);
      }
      this.cargarCola();
    },

    estadoCola(e) {
      if (e.estado === "en_proceso") return "En curso";
      if (e.estado === "en_cola") return `En cola (lugar ${e.posicion})`;
      return { terminada: "Terminada", con_errores: "Con errores", error: "No se pudo iniciar", cancelada: "Quitada de la cola" }[e.estado] || e.estado;
    },

    hora(iso) {
      return iso ? new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }) : "—";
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

    async validate() {
      this.errors = [];
      this.warnings = [];
      this.success = false;
      this.carga = null;

      // .xlsx también: una plantilla con macros guardada como libro normal pierde las macros, no los datos.
      if (!/\.xls[xm]$/i.test(this.file.name)) {
        this.errors.push("Solo se acepta la plantilla oficial (.xlsm o .xlsx).");
      }
      if (this.file.size > MAX_FILE_BYTES) {
        this.errors.push("Archivo excede el tamaño máximo soportado (10MB).");
      }
      if (this.errors.length > 0) return;

      this.validating = true;
      try {
        if (!(await esZip(this.file))) throw new Error("no es un archivo de Excel (.xlsm/.xlsx) válido.");
        const carga = await leerPlantilla(this.file);
        const res = await authFetch("/api/cometidos/validar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(carga),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `el servidor respondió ${res.status}.`);
        this.errors = this.limitar(data.errores || [], "error");
        this.warnings = this.limitar(data.advertencias || [], "advertencia");
        this.success = data.ok === true;
        if (this.success) this.carga = carga;
      } catch (err) {
        this.errors = [`No se pudo validar el archivo: ${err.message}`];
      } finally {
        this.validating = false;
      }
    },

    limitar(lista, tipo) {
      if (lista.length <= MAX_MESSAGES) return lista;
      return [...lista.slice(0, MAX_MESSAGES), `… y ${lista.length - MAX_MESSAGES} ${tipo}(s) más.`];
    },

    reset() {
      this.stopPolling();
      this.file = null;
      this.carga = null;
      this.errors = [];
      this.warnings = [];
      this.success = false;
      this.saved = false;
      this.saveError = "";
      this.run = null;
      this.$refs.fileInput.value = "";
    },

    async save() {
      if (!this.canSave || this.saving) return;

      this.saving = true;
      this.saveError = "";
      this.run = null;

      // Se envían las mismas celdas ya validadas; el backend las vuelve a validar.
      const nombre = this.file.name;
      try {
        const res = await authFetch(`/api/subir-cometidos?nombre=${encodeURIComponent(nombre)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.carga),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}`);

        this.saved = true;
        this.run = { id: data.ejecucionId, estado: data.estado, posicion: data.posicion || 0, filas: [], error: null };
        this.startPolling(Date.now());
        // Libera el selector para poder subir la siguiente planilla (queda en la cola).
        this.file = null;
        this.carga = null;
        this.success = false;
        this.warnings = [];
        this.$refs.fileInput.value = "";
        this.cargarCola();
      } catch (err) {
        this.saveError = `No se pudo iniciar la automatización. ${err.message}`;
      } finally {
        this.saving = false;
      }
    },

    startPolling(desde) {
      this.stopPolling();
      this.pollDesde = desde;
      this.pollTimer = setInterval(() => this.consultarRun(), POLL_MS);
      this.consultarRun();
    },
    async consultarRun() {
      if (!this.run) return;
      if (Date.now() - this.pollDesde > POLL_TIMEOUT_MS) {
        this.stopPolling();
        this.run.estado = "sin_respuesta";
        this.run.error = "n8n no informó el resultado a tiempo. Revisa la ejecución en n8n.";
        return;
      }
      try {
        const res = await authFetch(`/api/ejecuciones/${this.run.id}`);
        if (!res.ok) return;
        const data = await res.json();
        // El plazo de espera de n8n cuenta desde que la carga sale de la cola.
        if (data.estado === "en_cola") this.pollDesde = Date.now();
        this.run = { id: data.id, estado: data.estado, posicion: data.posicion || 0, filas: data.filas, error: data.error };
        if (data.estado !== "en_proceso" && data.estado !== "en_cola") this.stopPolling();
      } catch {
        /* error de red transitorio: se reintenta en el próximo ciclo */
      }
    },

    stopPolling() {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
    },

    runLabel() {
      const labels = {
        en_cola: `En cola (lugar ${this.run.posicion}): empieza cuando termine la anterior`,
        consultando: "Consultando estado…",
        cancelada: "Quitada de la cola",
        en_proceso: "Automatización en curso…",
        terminada: "Automatización terminada",
        con_errores: "Terminada con errores",
        error: "No se pudo iniciar",
        sin_respuesta: "Sin respuesta de n8n",
      };
      return labels[this.run.estado] || this.run.estado;
    },

    formatSize(bytes) {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    },

    downloadTemplate() {
      const link = document.createElement("a");
      link.href = PLANTILLA_URL;
      link.download = "plantilla-cometidos.xlsm";
      document.body.appendChild(link);
      link.click();
      link.remove();
    },
  };
}
