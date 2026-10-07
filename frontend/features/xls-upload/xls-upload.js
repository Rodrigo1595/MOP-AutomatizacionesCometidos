const MAX_FILE_BYTES = 10 * 1024 * 1024;
const VALID_EXTENSIONS = /\.(xls|xlsx|csv)$/i;
const EXPECTED_HEADERS = ["nombre", "rut", "fecha", "origen", "destino", "motivo", "monto"];
const MAX_MESSAGES = 12;
const POLL_MS = 3000;
const POLL_TIMEOUT_MS = 15 * 60 * 1000;
const SHEETJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";

// Local: backend en :3000. Producción: api.<dominio> (app.<dominio> -> api.<dominio>).
function apiBase() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return "http://localhost:3000";
  }
  return `${location.protocol}//${location.hostname.replace(/^app\./, "api.")}`;
}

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

// --- Validación de contenido -------------------------------------------------

// RUT chileno: dígito verificador por módulo 11.
function rutDvOk(rut) {
  const limpio = rut.replace(/[.\-\s]/g, "").toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return null; // formato inválido
  const cuerpo = limpio.slice(0, -1);
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  const dv = resto === 11 ? "0" : resto === 10 ? "K" : String(resto);
  return dv === limpio.slice(-1);
}

function parseFecha(texto) {
  const m = texto.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return null;
  const [, d, mes, a] = m.map(Number);
  const fecha = new Date(a, mes - 1, d);
  return fecha.getFullYear() === a && fecha.getMonth() === mes - 1 && fecha.getDate() === d ? fecha : null;
}

// Devuelve { errors, warnings } sobre el texto CSV (separador ";").
function validarCsv(texto) {
  const errors = [];
  const warnings = [];
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());

  if (lineas.length === 0) return { errors: ["El archivo está vacío."], warnings };

  const cabecera = lineas[0].split(";").map((c) => c.trim().toLowerCase());
  const faltantes = EXPECTED_HEADERS.filter((h) => !cabecera.includes(h));
  if (faltantes.length > 0) {
    errors.push(`Faltan columnas en el encabezado: ${faltantes.join(", ")}. Usa la plantilla (Nombre;RUT;Fecha;Origen;Destino;Motivo;Monto).`);
    return { errors, warnings };
  }
  if (lineas.length === 1) return { errors: ["El archivo no tiene filas de datos."], warnings };

  const idx = Object.fromEntries(EXPECTED_HEADERS.map((h) => [h, cabecera.indexOf(h)]));
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const ruts = new Map();

  lineas.slice(1).forEach((linea, i) => {
    const n = i + 2; // número de línea en el archivo
    const v = linea.split(";").map((x) => x.trim());
    const campo = (h) => v[idx[h]] || "";

    const vacios = EXPECTED_HEADERS.filter((h) => !campo(h));
    if (vacios.length > 0) {
      errors.push(`Línea ${n}: campo(s) vacío(s): ${vacios.join(", ")}.`);
      return;
    }

    const dv = rutDvOk(campo("rut"));
    if (dv === null) errors.push(`Línea ${n}: el RUT "${campo("rut")}" no tiene un formato válido.`);
    else if (dv === false) warnings.push(`Línea ${n}: el dígito verificador del RUT "${campo("rut")}" no coincide.`);

    const fecha = parseFecha(campo("fecha"));
    if (!fecha) errors.push(`Línea ${n}: la fecha "${campo("fecha")}" no es válida (formato dd-mm-aaaa).`);
    else if (fecha < hoy) warnings.push(`Línea ${n}: contiene una fecha anterior a la de hoy en el campo Fecha.`);

    const monto = Number(campo("monto").replace(/[.$\s]/g, "").replace(",", "."));
    if (!Number.isFinite(monto) || monto <= 0) errors.push(`Línea ${n}: el monto "${campo("monto")}" debe ser un número mayor a 0.`);

    const rutKey = campo("rut").replace(/[.\-\s]/g, "").toUpperCase();
    if (ruts.has(rutKey)) warnings.push(`Línea ${n}: el RUT ${campo("rut")} ya aparece en la línea ${ruts.get(rutKey)}.`);
    else ruts.set(rutKey, n);
  });

  return { errors, warnings };
}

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

// .xls/.xlsx -> texto CSV con ";" (primera hoja), para validarlo y enviarlo igual que un CSV.
async function excelACsv(file) {
  await cargarSheetJs();
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  return window.XLSX.utils.sheet_to_csv(hoja, { FS: ";", dateNF: "dd-mm-yyyy", blankrows: false });
}

function xlsUploader() {
  return {
    file: null,
    csvText: "",
    dragOver: false,
    validating: false,
    errors: [],
    warnings: [],
    success: false,
    saving: false,
    saved: false,
    saveError: "",
    run: null, // { id, estado, filas, error } de la ejecución en curso
    pollTimer: null,
    links: observeLinks(),

    get canSave() {
      return this.file && !this.validating && this.errors.length === 0 && !this.runActive;
    },

    get runActive() {
      return !!this.run && this.run.estado === "en_proceso";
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
      this.csvText = "";

      if (!VALID_EXTENSIONS.test(this.file.name)) {
        this.errors.push("Archivo no soportado, extensión incorrecta.");
      }
      if (this.file.size > MAX_FILE_BYTES) {
        this.errors.push("Archivo excede el tamaño máximo soportado (10MB).");
      }
      if (this.errors.length > 0) return;

      this.validating = true;
      try {
        this.csvText = /\.csv$/i.test(this.file.name) ? await this.file.text() : await excelACsv(this.file);
        const { errors, warnings } = validarCsv(this.csvText);
        this.errors = this.limitar(errors, "error");
        this.warnings = this.limitar(warnings, "advertencia");
        this.success = errors.length === 0;
      } catch (err) {
        this.errors = [`No se pudo leer el archivo: ${err.message}`];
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
      this.csvText = "";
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

      // Siempre se envía CSV (también cuando se subió Excel): es lo que consume el script.
      const nombre = this.file.name.replace(/\.(xls|xlsx)$/i, ".csv");
      const csv = new Blob([this.csvText], { type: "text/csv;charset=utf-8" });
      const formData = new FormData();
      formData.append("archivo", csv, nombre);

      try {
        const res = await fetch(`${apiBase()}/api/subir-cometidos?nombre=${encodeURIComponent(nombre)}`, {
          method: "POST",
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}`);

        this.saved = true;
        this.run = { id: data.ejecucionId, estado: "en_proceso", filas: [], error: null };
        this.startPolling(Date.now());
      } catch (err) {
        this.saveError = `No se pudo iniciar la automatización. ${err.message}`;
      } finally {
        this.saving = false;
      }
    },

    startPolling(desde) {
      this.stopPolling();
      this.pollTimer = setInterval(async () => {
        if (Date.now() - desde > POLL_TIMEOUT_MS) {
          this.stopPolling();
          this.run.estado = "sin_respuesta";
          this.run.error = "n8n no informó el resultado a tiempo. Revisa la ejecución en n8n.";
          return;
        }
        try {
          const res = await fetch(`${apiBase()}/api/ejecuciones/${this.run.id}`);
          if (!res.ok) return;
          const data = await res.json();
          this.run = { id: data.id, estado: data.estado, filas: data.filas, error: data.error };
          if (data.estado !== "en_proceso") this.stopPolling();
        } catch (err) {
          /* error de red transitorio: se reintenta en el próximo ciclo */
        }
      }, POLL_MS);
    },

    stopPolling() {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
    },

    runLabel() {
      const labels = {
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
