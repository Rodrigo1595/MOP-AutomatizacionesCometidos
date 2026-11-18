/**
 * Dashboard de KPIs (EP-07).
 * Lee los cometidos de GET /api/kpis (los procesados por la automatizacion)
 * y calcula los indicadores sobre el período
 * elegido. Si el backend no responde, lo avisa en pantalla y no inventa datos
 * (si ya habia cargado antes, mantiene esos datos hasta el proximo intento).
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

const REFRESH_MS = 10000;

const fmtInt = (n) => Math.round(n).toLocaleString("es-CL");
// Bajo 1 minuto se muestra en segundos (una carga de 1 fila que falla al inicio dura ~20 s).
const fmtMin = (m) => (m < 1 ? `${Math.round(m * 60)} s` : `${m.toFixed(1)} min`);
const fmtDate = (d) => d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" });

function dashboardPage() {
  return {
    estados: ESTADOS,
    all: [],
    source: "cargando", // "api" | "error"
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
        const res = await authFetch("/api/kpis?days=180");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.all = data.cometidos.map((c) => ({
          id: c.numero_cometido_rrhh || c.id,
          fecha: new Date(c.creado_en),
          solicitante: c.nombre || "-",
          unidad: c.unidad || "-",
          estado: c.estado,
          monto: c.monto_clp || 0,
          minRrhh: c.min_rrhh,
          minSsd: c.min_ssd,
          minFirma: c.min_firma,
          minTotal: c.min_total,
          excepcion: c.excepcion,
        }));
        this.source = "api";
      } catch {
        if (this.source !== "api") this.source = "error";
      }
      this.now = Date.now();
      this.updatedAt = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    },

    // /api/kpis entrega el doble de la ventana pedida (para comparar con el período
    // anterior): `all` trae hasta 360 días, el contador del encabezado cuenta 180.
    get ultimos6Meses() {
      const desde = this.now - 180 * DAY_MS;
      return this.all.filter((c) => c.fecha.getTime() >= desde).length;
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
      // null = ningún cometido del período tiene tiempo: se muestra "—", no "0.0 min".
      const mins = conTiempo.length ? conTiempo.reduce((s, c) => s + c.minTotal, 0) / conTiempo.length : null;
      return {
        total,
        exito: terminados.length ? (firmados / terminados.length) * 100 : 0,
        excepciones: conExc,
        tiempo: mins,
      };
    },

    get kpis() {
      const cur = this.kpisOf(this.rows);
      const prev = this.kpisOf(this.previous);
      const delta = (a, b, invert = false) => {
        if (a == null || !b) return null;
        const pct = ((a - b) / b) * 100;
        return { pct, good: invert ? pct <= 0 : pct >= 0 };
      };
      return [
        { label: "Cometidos procesados", value: fmtInt(cur.total), delta: delta(cur.total, prev.total) },
        { label: "Tasa de éxito automático", value: cur.exito.toFixed(1) + "%", delta: delta(cur.exito, prev.exito) },
        { label: "Tiempo promedio de proceso", value: cur.tiempo == null ? "—" : fmtMin(cur.tiempo), delta: delta(cur.tiempo, prev.tiempo, true) },
        { label: "Excepciones detectadas", value: fmtInt(cur.excepciones), delta: delta(cur.excepciones, prev.excepciones, true) },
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
      // El RPA mide el tiempo en cada sistema desde 2026-11-18 (los cometidos de antes
      // no lo tienen). Solo cuentan los que llegaron a firma: una fila que falló por
      // timeout inflaría el tiempo del sistema donde se cortó. null = sin datos ("—").
      const completos = this.rows.filter((c) => c.estado === "en_firma" || c.estado === "firmado");
      const sum = (k) => {
        const con = completos.filter((c) => c[k] != null);
        return con.length ? con.reduce((s, c) => s + c[k], 0) / con.length : null;
      };
      const etapas = [
        { label: "RRHH", min: sum("minRrhh"), color: "#006FB3" },
        { label: "SSD", min: sum("minSsd"), color: "#2D717C" },
        { label: "Firmador", min: sum("minFirma"), color: "#E0701E" },
      ];
      const max = Math.max(...etapas.map((e) => e.min || 0), 1 / 60);
      return etapas.map((e) => ({ ...e, pct: e.min == null ? 0 : (e.min / max) * 100, texto: e.min == null ? "—" : fmtMin(e.min) }));
    },

    get sinTiemposPorEtapa() {
      return this.porEtapa.every((e) => e.min == null);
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
