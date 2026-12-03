const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_MESSAGES = 12;
const MAX_ARCHIVOS = 10; // la cola del backend acepta hasta 10 esperando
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

let siguienteUid = 1;

function xlsUploader() {
  return {
    // Planillas elegidas en esta pantalla, cada una con su propia validación:
    // { uid, file, carga, validating, errors, warnings, success, saveError }.
    archivos: [],
    dragOver: false,
    avisoArchivos: "",
    saving: false,
    run: null, // { id, estado, posicion, filas, error } de la ejecución que se está mirando
    pollTimer: null,
    pollDesde: 0,
    // Cola de cargas del servidor (GET /api/cola): sigue ahí aunque se cierre la página.
    cola: { activas: [], recientes: [] },
    colaError: "",
    colaTimer: null,
    links: observeLinks(),

    get validando() {
      return this.archivos.some((a) => a.validating);
    },
    get validos() {
      return this.archivos.filter((a) => a.success && a.carga && !a.validating);
    },
    get conErrores() {
      return this.archivos.filter((a) => !a.validating && a.errors.length > 0);
    },
    // Se puede subir aunque haya una carga en curso: quedan en la cola.
    get canSave() {
      return !this.validando && this.validos.length > 0;
    },
    get textoGuardar() {
      const n = this.validos.length;
      return n > 1 ? `Guardar e iniciar automatización (${n} planillas)` : "Guardar e iniciar automatización";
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
      this.agregar(event.target.files);
      event.target.value = ""; // permite volver a elegir el mismo archivo
    },

    handleDrop(event) {
      this.dragOver = false;
      this.agregar(event.dataTransfer.files);
    },

    // Suma las planillas a la lista (sin repetir la misma) y las valida de a una.
    async agregar(lista) {
      this.avisoArchivos = "";
      const nuevos = [];
      for (const file of Array.from(lista || [])) {
        const repetido = this.archivos.some((a) => a.file.name === file.name && a.file.size === file.size && a.file.lastModified === file.lastModified);
        if (repetido) continue;
        if (this.archivos.length + nuevos.length >= MAX_ARCHIVOS) {
          this.avisoArchivos = `Se pueden preparar hasta ${MAX_ARCHIVOS} planillas a la vez; las demás no se agregaron.`;
          break;
        }
        nuevos.push({ uid: siguienteUid++, file, carga: null, validating: true, errors: [], warnings: [], success: false, saveError: "" });
      }
      this.archivos.push(...nuevos);
      for (const n of nuevos) {
        // Alpine envuelve los objetos al guardarlos: se trabaja sobre el de la lista.
        const a = this.archivos.find((x) => x.uid === n.uid);
        if (a) await this.validar(a);
      }
    },

    async validar(a) {
      a.errors = [];
      a.warnings = [];
      a.success = false;
      a.carga = null;
      a.validating = true;

      const errores = [];
      // .xlsx también: una plantilla con macros guardada como libro normal pierde las macros, no los datos.
      if (!/\.xls[xm]$/i.test(a.file.name)) errores.push("Solo se acepta la plantilla oficial (.xlsm o .xlsx).");
      if (a.file.size > MAX_FILE_BYTES) errores.push("Archivo excede el tamaño máximo soportado (10MB).");
      if (errores.length > 0) {
        a.errors = errores;
        a.validating = false;
        return;
      }

      try {
        if (!(await esZip(a.file))) throw new Error("no es un archivo de Excel (.xlsm/.xlsx) válido.");
        const carga = await leerPlantilla(a.file);
        const res = await authFetch("/api/cometidos/validar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(carga),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `el servidor respondió ${res.status}.`);
        a.errors = this.limitar(data.errores || [], "error");
        a.warnings = this.limitar(data.advertencias || [], "advertencia");
        a.success = data.ok === true;
        if (a.success) a.carga = carga;
      } catch (err) {
        a.errors = [`No se pudo validar el archivo: ${err.message}`];
      } finally {
        a.validating = false;
      }
    },

    quitarArchivo(uid) {
      this.archivos = this.archivos.filter((a) => a.uid !== uid);
      this.avisoArchivos = "";
    },

    limitar(lista, tipo) {
      if (lista.length <= MAX_MESSAGES) return lista;
      return [...lista.slice(0, MAX_MESSAGES), `… y ${lista.length - MAX_MESSAGES} ${tipo}(s) más.`];
    },

    // Sube las planillas válidas en orden; cada una queda como una carga en la cola.
    // Las que tienen errores se quedan en la lista para corregirlas.
    async save() {
      if (!this.canSave || this.saving) return;
      this.saving = true;
      let ultima = null;
      for (const a of this.validos) {
        a.saveError = "";
        try {
          const res = await authFetch(`/api/subir-cometidos?nombre=${encodeURIComponent(a.file.name)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(a.carga), // el backend las vuelve a validar
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}`);
          ultima = ultima || data;
          this.archivos = this.archivos.filter((x) => x.uid !== a.uid);
        } catch (err) {
          a.saveError = `No se pudo iniciar la automatización. ${err.message}`;
        }
      }
      this.saving = false;
      // Muestra el avance de la primera que subió (las demás se ven en la cola).
      if (ultima) {
        this.run = { id: ultima.ejecucionId, estado: ultima.estado, posicion: ultima.posicion || 0, filas: [], error: null };
        this.startPolling(Date.now());
      }
      this.cargarCola();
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
