/**
 * Mis cometidos. Lee GET /api/mis-cometidos (los del RUT del usuario de la
 * sesión). Los roles que gestionan cometidos pueden además buscar por cualquier
 * RUT con GET /api/cometidos?rut=; para Consulta el backend responde 403, así
 * que el buscador solo se muestra a esos roles.
 */
const ROLES_BUSQUEDA = ["Administrador", "Supervisor", "Analista RRHH"];

// Textos pensados para quien no conoce el proceso por dentro.
const ESTADOS_COMETIDO = {
  en_proceso: { label: "En proceso", clase: "proceso", ayuda: "Se está registrando en los sistemas." },
  en_firma: { label: "En firma", clase: "firma", ayuda: "La resolución espera las firmas." },
  firmado: { label: "Firmado", clase: "ok", ayuda: "Trámite completo." },
  en_revision: { label: "En revisión", clase: "revision", ayuda: "RRHH lo está revisando." },
  excepcion: { label: "Requiere revisión", clase: "revision", ayuda: "RRHH lo completará manualmente." },
  rechazado: { label: "Rechazado", clase: "rechazado", ayuda: "Consulta con RRHH." },
};
const ESTADO_DESCONOCIDO = { label: "Sin información", clase: "neutro", ayuda: "" };

function cometidosPage() {
  return {
    puedeBuscar: ROLES_BUSQUEDA.includes(sessionRole()),
    cometidos: [],
    rut: "",
    sinRut: false,
    buscando: false,
    rutBusqueda: "",
    loading: true,
    loadError: "",

    init() {
      this.verMios();
    },

    verMios() {
      this.buscando = false;
      this.rutBusqueda = "";
      return this.cargar("/api/mis-cometidos");
    },

    buscar() {
      const rut = this.rutBusqueda.trim();
      if (!rut) return;
      this.buscando = true;
      return this.cargar(`/api/cometidos?rut=${encodeURIComponent(rut)}`);
    },

    async cargar(ruta) {
      this.loading = true;
      this.loadError = "";
      this.cometidos = [];
      this.sinRut = false;
      try {
        const res = await authFetch(ruta);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
        this.rut = data.rut || "";
        this.sinRut = !data.rut;
        this.cometidos = data.cometidos || [];
      } catch (err) {
        this.rut = "";
        this.loadError = err instanceof TypeError
          ? "No se pudo conectar con el servidor. Intenta de nuevo en unos minutos."
          : err.message;
      } finally {
        this.loading = false;
      }
    },

    estado(c) {
      return ESTADOS_COMETIDO[c.estado] || ESTADO_DESCONOCIDO;
    },

    contar(estado) {
      return this.cometidos.filter((c) => c.estado === estado).length;
    },

    formatFecha(iso) {
      return iso ? new Date(iso).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";
    },

    formatMonto(n) {
      return n == null ? "—" : `$${Number(n).toLocaleString("es-CL")}`;
    },
  };
}
