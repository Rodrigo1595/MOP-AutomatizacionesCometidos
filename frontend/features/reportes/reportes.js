/**
 * Reportes diarios y semanales (EP-07). Lee GET /api/reportes?periodo= y
 * GET /api/reportes/:periodo/:aaaa-mm-dd (detalle). Los totales los calcula el
 * backend desde los cometidos; los días y semanas son los de Chile.
 * Lo usan index.html (lista) y detalle.html.
 */

// Mismos textos que "Mis cometidos" (features/cometidos/cometidos.js).
const ESTADOS_REPORTE = {
  en_proceso: { label: "En proceso", clase: "proceso" },
  en_firma: { label: "En firma", clase: "firma" },
  firmado: { label: "Firmado", clase: "ok" },
  en_revision: { label: "En revisión", clase: "revision" },
  excepcion: { label: "Requiere revisión", clase: "revision" },
  rechazado: { label: "Rechazado", clase: "rechazado" },
};
const ESTADO_REPORTE_DESCONOCIDO = { label: "Sin información", clase: "neutro" };

const SISTEMAS = { RRHH: "RRHH", SSD: "SSD", TD5: "TD5", FIRMADOR: "Firmador", AUTOMATIZACION: "Automatización" };

// "aaaa-mm-dd" es una fecha de calendario: se formatea en UTC para que la zona
// del navegador no la corra un día.
function fechaDia(dia, opciones) {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("es-CL", { timeZone: "UTC", ...opciones });
}

function nombrePeriodo(f, periodo, largo = false) {
  if (periodo === "semanal") {
    const fmt = { day: "2-digit", month: "2-digit" };
    return `Semana del ${fechaDia(f.desde, fmt)} al ${fechaDia(f.hasta, { ...fmt, year: "numeric" })}`;
  }
  return largo
    ? fechaDia(f.desde, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : fechaDia(f.desde, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
}

const fmtMonto = (n) => (n == null ? "—" : `$${Number(n).toLocaleString("es-CL")}`);
const fmtMin = (n) => (n == null ? "—" : `${n.toFixed(1)} min`);

async function pedirReporte(ruta) {
  let res;
  try {
    res = await authFetch(ruta);
  } catch {
    throw new Error("No se pudo conectar con el servidor. Intenta de nuevo en unos minutos.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
  return data;
}

function periodoDeUrl() {
  const p = new URLSearchParams(location.search).get("periodo");
  return p === "semanal" ? "semanal" : "diario";
}

// --- Lista: index.html --------------------------------------------------
function reportesPage() {
  return {
    periodo: periodoDeUrl(),
    filas: [],
    loading: true,
    loadError: "",
    enviando: false,
    envioMensaje: "",
    envioError: false,

    init() {
      this.cargar();
    },

    // Botón "Enviar reporte ahora" (Administrador): correo con los últimos 7 días
    // hábiles del ambiente de la sesión. No cambia el envío programado del viernes.
    async enviarReporte() {
      if (this.enviando) return;
      this.enviando = true;
      this.envioMensaje = "";
      this.envioError = false;
      try {
        const res = await authFetch("/api/reportes/enviar", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
        const fmt = { day: "2-digit", month: "2-digit" };
        this.envioMensaje = `Reporte enviado a ${data.para} destinatario(s): ${data.cometidos} cometido(s) del ` +
          `${fechaDia(data.desde, fmt)} al ${fechaDia(data.hasta, { ...fmt, year: "numeric" })}, solo lunes a viernes` +
          `${data.ambiente === "qa" ? " (ambiente QA)" : ""}.`;
      } catch (err) {
        this.envioError = true;
        this.envioMensaje = err.message === "Failed to fetch"
          ? "No se pudo conectar con el servidor. Intenta de nuevo en unos minutos."
          : err.message;
      } finally {
        this.enviando = false;
      }
    },

    cambiar(periodo) {
      if (periodo === this.periodo) return;
      this.periodo = periodo;
      // Queda en la URL para que "volver" desde el detalle muestre la misma vista.
      history.replaceState(null, "", `?periodo=${periodo}`);
      this.cargar();
    },

    async cargar() {
      this.loading = true;
      this.loadError = "";
      this.filas = [];
      try {
        const data = await pedirReporte(`/api/reportes?periodo=${this.periodo}`);
        this.filas = data.filas || [];
      } catch (err) {
        this.loadError = err.message;
      } finally {
        this.loading = false;
      }
    },

    get totales() {
      const sum = (k) => this.filas.reduce((s, f) => s + f[k], 0);
      return { total: sum("total"), exitosos: sum("exitosos"), con_problemas: sum("con_problemas") };
    },

    enlace(f) {
      return `detalle.html?periodo=${this.periodo}&fecha=${f.clave}`;
    },

    abrir(f) {
      location.href = this.enlace(f);
    },

    nombre(f) {
      return nombrePeriodo(f, this.periodo);
    },

    fmtMonto,
    fmtMin,
  };
}

// --- Detalle: detalle.html ----------------------------------------------
function reporteDetallePage() {
  const params = new URLSearchParams(location.search);
  return {
    periodo: periodoDeUrl(),
    fecha: params.get("fecha") || "",
    reporte: null,
    abiertos: {},
    loading: true,
    loadError: "",

    async init() {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(this.fecha)) {
        this.loading = false;
        this.loadError = "Falta la fecha del reporte. Vuelve a la lista y elige uno.";
        return;
      }
      try {
        this.reporte = await pedirReporte(`/api/reportes/${this.periodo}/${this.fecha}`);
      } catch (err) {
        this.loadError = err.message;
      } finally {
        this.loading = false;
      }
    },

    get titulo() {
      if (!this.reporte) return this.periodo === "semanal" ? "Reporte semanal" : "Reporte diario";
      return nombrePeriodo(this.reporte, this.periodo, true);
    },

    get volver() {
      return `index.html?periodo=${this.periodo}`;
    },

    get cometidos() {
      return this.reporte ? this.reporte.cometidos : [];
    },

    estado(c) {
      return ESTADOS_REPORTE[c.estado] || ESTADO_REPORTE_DESCONOCIDO;
    },

    alternar(c) {
      this.abiertos[c.id] = !this.abiertos[c.id];
    },

    // Etapas y operaciones por sistema en una sola línea de tiempo.
    historial(c) {
      const etapas = c.estados_proceso.map((e) => ({
        cuando: e.creado_en,
        tipo: "etapa",
        titulo: `Etapa: ${this.estado({ estado: e.etapa }).label}`,
        detalle: e.detalle,
        ok: !["excepcion", "rechazado"].includes(e.etapa),
      }));
      const ops = c.operaciones.map((o) => ({
        cuando: o.creado_en,
        tipo: "operacion",
        titulo: `${SISTEMAS[o.sistema] || o.sistema}: ${o.resultado === "EXITOSO" ? "exitoso" : "error"}${o.intento > 1 ? ` (intento ${o.intento})` : ""}`,
        detalle: o.detalle,
        ok: o.resultado === "EXITOSO",
      }));
      // Lo que guarda el resultado del RPA (operaciones y etapa final) comparte la
      // misma hora: el sort es estable, así que ante empate van las operaciones
      // antes que la etapa a la que llevaron.
      return [...ops, ...etapas].sort((a, b) => (a.cuando < b.cuando ? -1 : a.cuando > b.cuando ? 1 : 0));
    },

    hora(iso) {
      return new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
    },

    fechaHora(iso) {
      return new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    },

    fmtMonto,
    fmtMin,
  };
}
