/**
 * Dashboard de KPIs (EP-07).
 * Lee los cometidos de GET /api/kpis (historial de ejemplo + ejecuciones reales
 * de n8n, distinguidos por `origen`) y calcula los indicadores sobre el período
 * elegido. Si el backend no responde, cae a un historial de ejemplo local
 * generado con un RNG de semilla fija y lo avisa en pantalla.
 */
const DAY_MS = 86400000;

const ESTADOS = {
  firmado: { label: "Firmado", color: "#2D717C" },
  en_firma: { label: "En flujo de firma", color: "#8A5CD6" },
  en_proceso: { label: "En proceso", color: "#006FB3" },
  en_revision: { label: "En revisión", color: "#FFA11B" },
  excepcion: { label: "Con excepción", color: "#FE6565" },
  rechazado: { label: "Rechazado", color: "#6633CC" },
};

const TIPOS_EXCEPCION = [
  "Datos del funcionario no coinciden (RRHH)",
  "Centro de costo inválido (SSD)",
  "Monto excede tope de viático",
  "Error de firma digital (Firmador)",
  "Fechas de comisión inconsistentes",
];

// RNG determinista (mulberry32) para que la demo sea reproducible.
function seededRandom(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generarCometidos() {
  const rnd = seededRandom(20261013);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const unidades = ["Vialidad", "Obras Hidráulicas", "Arquitectura", "Gabinete Ministro", "Aeropuertos", "Finanzas"];
  const nombres = ["Juan Pérez", "María González", "Pedro Soto", "Valentina Muñoz", "Diego Contreras", "Francisca Núñez", "Camila Rojas", "Andrés Vidal"];
  const hoy = Date.now();
  const lista = [];

  for (let i = 0; i < 320; i++) {
    // Más actividad en fechas recientes: rnd^1.4 sesga hacia 0 días de antigüedad.
    const dias = Math.floor(Math.pow(rnd(), 1.4) * 180);
    const r = rnd();
    let estado = "firmado";
    if (dias < 4 && r < 0.6) estado = "en_proceso";
    else if (r > 0.97) estado = "rechazado";
    else if (r > 0.88) estado = "excepcion";
    else if (r > 0.82) estado = "en_revision";

    const rrhh = 2 + rnd() * 4;
    const ssd = 3 + rnd() * 6;
    const firma = 1 + rnd() * 3;

    lista.push({
      id: 1000 + i,
      fecha: new Date(hoy - dias * DAY_MS - rnd() * DAY_MS),
      solicitante: pick(nombres),
      unidad: pick(unidades),
      estado,
      monto: Math.round(40 + rnd() * 460) * 1000,
      minRrhh: rrhh,
      minSsd: ssd,
      minFirma: firma,
      minTotal: rrhh + ssd + firma,
      origen: "ejemplo",
      excepcion: estado === "excepcion" || estado === "rechazado" ? pick(TIPOS_EXCEPCION) : null,
    });
  }
  return lista.sort((a, b) => b.fecha - a.fecha);
}

// Mismo origen del backend: local -> :3000, producción -> api.<dominio>.
function apiBase() {
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    return "http://localhost:3000";
  }
  return `${location.protocol}//${location.hostname.replace(/^app\./, "api.")}`;
}

const REFRESH_MS = 10000;

const fmtInt = (n) => Math.round(n).toLocaleString("es-CL");
const fmtDate = (d) => d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" });
const MINUTOS_MANUALES_POR_COMETIDO = 45; // supuesto de la maqueta, a validar con el cliente

function dashboardPage() {
  return {
    estados: ESTADOS,
    all: [],
    source: "cargando", // "api" | "local"
    reales: 0,
    updatedAt: "",
    refreshTimer: null,
    rangeDays: 90,
    ranges: [
      { value: 30, label: "Últimos 30 días" },
      { value: 90, label: "Últimos 90 días" },
      { value: 180, label: "Últimos 6 meses" },
    ],
    now: Date.now(),

    async init() {
      await this.load();
      this.refreshTimer = setInterval(() => this.load(), REFRESH_MS);
    },

    async load() {
      try {
        const res = await fetch(`${apiBase()}/api/kpis?days=180`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.all = data.cometidos.map((c) => ({
          id: c.numero_cometido || c.id,
          fecha: new Date(c.fecha),
          solicitante: c.solicitante || "-",
          unidad: c.unidad || "-",
          estado: c.estado,
          monto: c.monto || 0,
          minRrhh: c.min_rrhh,
          minSsd: c.min_ssd,
          minFirma: c.min_firma,
          minTotal: c.min_total,
          excepcion: c.excepcion,
          origen: c.origen,
        }));
        this.reales = data.reales;
        this.source = "api";
      } catch (err) {
        if (this.source !== "api") {
          this.all = generarCometidos();
          this.reales = 0;
          this.source = "local";
        }
      }
      this.now = Date.now();
      this.updatedAt = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    },

    get rows() {
      const desde = this.now - this.rangeDays * DAY_MS;
      return this.all.filter((c) => c.fecha.getTime() >= desde);
    },

    get previous() {
      const hasta = this.now - this.rangeDays * DAY_MS;
      const desde = hasta - this.rangeDays * DAY_MS;
      return this.all.filter((c) => c.fecha.getTime() >= desde && c.fecha.getTime() < hasta);
    },

    kpisOf(list) {
      const total = list.length;
      const terminados = list.filter((c) => c.estado !== "en_proceso");
      const firmados = list.filter((c) => c.estado === "firmado" || c.estado === "en_firma").length;
      const conExc = list.filter((c) => c.estado === "excepcion" || c.estado === "rechazado").length;
      const conTiempo = list.filter((c) => c.minTotal != null);
      const mins = conTiempo.length ? conTiempo.reduce((s, c) => s + c.minTotal, 0) / conTiempo.length : 0;
      return {
        total,
        exito: terminados.length ? (firmados / terminados.length) * 100 : 0,
        excepciones: conExc,
        tiempo: mins,
        horasAhorradas: (total * (MINUTOS_MANUALES_POR_COMETIDO - mins)) / 60,
      };
    },

    get kpis() {
      const cur = this.kpisOf(this.rows);
      const prev = this.kpisOf(this.previous);
      const delta = (a, b, invert = false) => {
        if (!b) return null;
        const pct = ((a - b) / b) * 100;
        return { pct, good: invert ? pct <= 0 : pct >= 0 };
      };
      return [
        { label: "Cometidos procesados", value: fmtInt(cur.total), delta: delta(cur.total, prev.total) },
        { label: "Tasa de éxito automático", value: cur.exito.toFixed(1) + "%", delta: delta(cur.exito, prev.exito) },
        { label: "Tiempo promedio de proceso", value: cur.tiempo.toFixed(1) + " min", delta: delta(cur.tiempo, prev.tiempo, true) },
        { label: "Excepciones detectadas", value: fmtInt(cur.excepciones), delta: delta(cur.excepciones, prev.excepciones, true) },
        { label: "Horas ahorradas (est.)", value: fmtInt(cur.horasAhorradas) + " h", delta: delta(cur.horasAhorradas, prev.horasAhorradas) },
      ];
    },

    // --- gráfico de barras por período ---------------------------------
    get buckets() {
      const n = this.rangeDays === 30 ? 10 : this.rangeDays === 90 ? 13 : 6;
      const size = (this.rangeDays * DAY_MS) / n;
      const start = this.now - this.rangeDays * DAY_MS;
      const out = Array.from({ length: n }, (_, i) => ({
        label: fmtDate(new Date(start + i * size)),
        total: 0,
        ok: 0,
        exc: 0,
      }));
      this.rows.forEach((c) => {
        const i = Math.min(n - 1, Math.floor((c.fecha.getTime() - start) / size));
        out[i].total++;
        if (c.estado === "firmado" || c.estado === "en_firma") out[i].ok++;
        if (c.estado === "excepcion" || c.estado === "rechazado") out[i].exc++;
      });
      return out;
    },

    get chart() {
      const b = this.buckets;
      const max = Math.max(1, ...b.map((x) => x.total));
      const niceMax = Math.ceil(max / 20) * 20 || 20; // múltiplo de 4 para que los 4 tramos del eje sean enteros
      return {
        ticks: [1, 0.75, 0.5, 0.25, 0].map((f) => Math.round(niceMax * f)),
        bars: b.map((x) => ({
          ...x,
          h: (x.total / niceMax) * 100,
          excPct: x.total ? (x.exc / x.total) * 100 : 0,
        })),
      };
    },

    // --- distribución por estado ---------------------------------------
    get porEstado() {
      const total = this.rows.length || 1;
      return Object.entries(ESTADOS).map(([key, meta]) => {
        const count = this.rows.filter((c) => c.estado === key).length;
        return { key, ...meta, count, pct: (count / total) * 100 };
      });
    },

    get donut() {
      let acc = 0;
      const stops = this.porEstado.filter((e) => e.count > 0).map((e) => {
        const from = acc;
        acc += e.pct;
        return `${e.color} ${from}% ${acc}%`;
      });
      return `conic-gradient(${stops.join(", ") || "#EEEEEE 0 100%"})`;
    },

    // --- tiempo por etapa ----------------------------------------------
    get porEtapa() {
      // Las ejecuciones reales de n8n no desglosan el tiempo por sistema: se promedia
      // solo sobre los cometidos que sí lo tienen.
      const sum = (k) => {
        const con = this.rows.filter((c) => c[k] != null);
        return con.length ? con.reduce((s, c) => s + c[k], 0) / con.length : 0;
      };
      const etapas = [
        { label: "RRHH", min: sum("minRrhh"), color: "#006FB3" },
        { label: "SSD", min: sum("minSsd"), color: "#2D717C" },
        { label: "Firmador", min: sum("minFirma"), color: "#E0701E" },
      ];
      const max = Math.max(...etapas.map((e) => e.min), 1);
      return etapas.map((e) => ({ ...e, pct: (e.min / max) * 100 }));
    },

    // --- excepciones por tipo ------------------------------------------
    get porExcepcion() {
      const counts = {};
      this.rows.forEach((c) => {
        if (c.excepcion) counts[c.excepcion] = (counts[c.excepcion] || 0) + 1;
      });
      const list = Object.entries(counts).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
      const max = Math.max(...list.map((e) => e.count), 1);
      return list.map((e) => ({ ...e, pct: (e.count / max) * 100 }));
    },

    // --- últimos cometidos ---------------------------------------------
    get recientes() {
      return this.rows.slice(0, 8);
    },

    money(n) {
      return "$" + fmtInt(n);
    },

    date(d) {
      return d.toLocaleDateString("es-CL");
    },

    fmtDelta(d) {
      return (d.pct >= 0 ? "▲ " : "▼ ") + Math.abs(d.pct).toFixed(1) + "% vs. período anterior";
    },
  };
}
