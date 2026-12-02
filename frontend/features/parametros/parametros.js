/**
 * Maestro de parámetros (solo Administrador). Árbol de grupos y valores: cada
 * nivel lista sus parámetros y al hacer clic en uno se entra a su subnivel
 * (?id=<parámetro>), donde se puede crear, editar y eliminar igual.
 * API: GET/POST /api/parametros, PUT/DELETE /api/parametros/:id.
 * Los parámetros con `clave` los usa el sistema: solo se edita su valor.
 */

// Ayuda para los parámetros del sistema que tienen un formato propio.
const AYUDA_CLAVE = {
  "reporte_semanal.destinatarios": "Correos separados por coma. Reciben el reporte semanal cada viernes a las 19:00 (y el que envía el botón de Reportes); vacío = no se envía.",
};

function idDeUrl() {
  const n = Number(new URLSearchParams(location.search).get("id"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parametrosPage() {
  return {
    id: idDeUrl(),
    nivel: null,
    ruta: [],
    parametros: [],
    loading: true,
    loadError: "",

    modalOpen: false,
    editando: null,
    form: { nombre: "", valor: "" },
    formError: "",
    saving: false,

    toast: "",
    toastTimer: null,

    init() {
      this.load();
    },

    async api(path, options = {}) {
      const res = await authFetch(path, { ...options, headers: { "Content-Type": "application/json" } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
      return data;
    },

    async load() {
      this.loading = true;
      this.loadError = "";
      try {
        const data = await this.api(`/api/parametros${this.id ? `?padre=${this.id}` : ""}`);
        this.nivel = data.nivel;
        this.ruta = data.ruta;
        this.parametros = data.parametros;
      } catch (err) {
        this.loadError = err instanceof TypeError ? "No se pudo conectar con el servidor. Intenta de nuevo en unos minutos." : err.message;
      } finally {
        this.loading = false;
      }
    },

    get titulo() {
      return this.nivel ? this.nivel.nombre : "Parámetros";
    },

    enlace(p) {
      return `index.html?id=${p.id}`;
    },

    abrir(p) {
      location.href = this.enlace(p);
    },

    // --- crear / editar ----------------------------------------------------
    openCreate() {
      this.editando = null;
      this.form = { nombre: "", valor: "" };
      this.formError = "";
      this.modalOpen = true;
      this.$nextTick(() => document.getElementById("p-nombre")?.focus());
    },

    openEdit(p) {
      this.editando = p;
      this.form = { nombre: p.nombre, valor: p.valor || "" };
      this.formError = "";
      this.modalOpen = true;
      this.$nextTick(() => document.getElementById(p.clave ? "p-valor" : "p-nombre")?.focus());
    },

    closeModal() {
      if (!this.saving) this.modalOpen = false;
    },

    get ayuda() {
      return (this.editando && AYUDA_CLAVE[this.editando.clave]) || "";
    },

    async save() {
      if (this.saving) return;
      if (!this.form.nombre.trim()) {
        this.formError = "El nombre es obligatorio.";
        return;
      }
      this.saving = true;
      this.formError = "";
      try {
        const creando = this.editando === null;
        const body = creando
          ? { padre_id: this.id, nombre: this.form.nombre, valor: this.form.valor }
          : { nombre: this.form.nombre, valor: this.form.valor };
        const p = await this.api(creando ? "/api/parametros" : `/api/parametros/${this.editando.id}`, {
          method: creando ? "POST" : "PUT",
          body: JSON.stringify(body),
        });
        if (creando) this.parametros.push(p);
        else this.parametros = this.parametros.map((x) => (x.id === p.id ? p : x));
        // Orden de creación, como el backend: el nombre se puede repetir y el orden importa (Firmador).
        this.parametros.sort((a, b) => a.id - b.id);
        this.modalOpen = false;
        this.notify(creando ? `Parámetro "${p.nombre}" creado` : `Parámetro "${p.nombre}" actualizado`);
      } catch (err) {
        this.formError = err.message;
      } finally {
        this.saving = false;
      }
    },

    // --- eliminar -----------------------------------------------------------
    motivoNoEliminar(p) {
      if (p.clave) return "Lo usa el sistema: no se puede eliminar.";
      if (p.hijos > 0) return `Tiene ${p.hijos} subnivel(es): elimínalos primero.`;
      return "";
    },

    async eliminar(p) {
      const motivo = this.motivoNoEliminar(p);
      if (motivo) return this.notify(motivo, true);
      if (!confirm(`¿Eliminar el parámetro "${p.nombre}"? No se puede deshacer.`)) return;
      try {
        await this.api(`/api/parametros/${p.id}`, { method: "DELETE" });
        this.parametros = this.parametros.filter((x) => x.id !== p.id);
        this.notify(`Parámetro "${p.nombre}" eliminado`);
      } catch (err) {
        this.notify(err.message, true);
      }
    },

    fecha(iso) {
      return new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    },

    notify(message, largo = false) {
      this.toast = message;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toast = ""; }, largo ? 6000 : 2800);
    },
  };
}
