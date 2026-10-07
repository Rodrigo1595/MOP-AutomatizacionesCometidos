/**
 * Dashboard de KPIs (maqueta funcional, EP-07).
 * Genera cometidos de ejemplo con un RNG con semilla fija (los números son
 * los mismos en cada carga, útil para una demo) y calcula todos los
 * indicadores sobre el período elegido. Al integrar el backend, reemplazar
 * generarCometidos() por un fetch a la API; el resto del cálculo se mantiene.
 */
const DAY_MS = 86400000;

const ESTADOS = {
  firmado: { label: "Firmado", color: "#2D717C" },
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
      excepcion: estado === "excepcion" || estado === "rechazado" ? pick(TIPOS_EXCEPCION) : null,
    });
  }
  return lista.sort((a, b) => b.fecha - a.fecha);
}

const fmtInt = (n) => Math.round(n).toLocaleString("es-CL");
const fmtDate = (d) => d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" });
const MINUTOS_MANUALES_POR_COMETIDO = 45; // supuesto de la maqueta, a validar con el cliente

function dashboardPage() {
  return {
    estados: ESTADOS,
    all: [],
    rangeDays: 90,
    ranges: [
      { value: 30, label: "Últimos 30 días" },
      { value: 90, label: "Últimos 90 días" },
      { value: 180, label: "Últimos 6 meses" },
    ],
    now: Date.now(),

    init() {
      this.all = generarCometidos();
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
      const firmados = list.filter((c) => c.estado === "firmado").length;
      const conExc = list.filter((c) => c.estado === "excepcion" || c.estado === "rechazado").length;
      const mins = list.length
        ? list.reduce((s, c) => s + c.minRrhh + c.minSsd + c.minFirma, 0) / list.length
        : 0;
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
        if (c.estado === "firmado") out[i].ok++;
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
      const n = this.rows.length || 1;
      const sum = (k) => this.rows.reduce((s, c) => s + c[k], 0) / n;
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
