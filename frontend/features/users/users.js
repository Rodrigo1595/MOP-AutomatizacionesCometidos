/**
 * Mantenedor de usuarios (EP-04). Lee y guarda contra el backend:
 * GET/POST /api/usuarios, PUT /api/usuarios/:id y GET /api/roles
 * (solo rol Administrador; el backend responde 403 a los demás).
 * No hay borrado: un usuario se desactiva y deja de poder entrar.
 */
const UNIDADES = ["Gabinete Ministro", "Dirección de Vialidad", "Dirección de Obras Hidráulicas", "Dirección de Arquitectura", "Recursos Humanos", "Finanzas"];

// Mismas reglas que backend/src/services/rut.js y backend/src/services/password-policy.js
// (largo, datos del usuario, repetición). El backend vuelve a validar todo; esto
// solo avisa mientras se escribe. La lista de contraseñas filtradas y las palabras
// del sistema se revisan SOLO en el servidor: no se publican en este archivo.
const CLAVE_MIN = 12;
const CLAVE_MAX = 64;
const CLAVE_MIN_DISTINTOS = 5;

// Minúsculas, sin tildes y solo letras/dígitos (igual que password-policy.js).
function simplificar(texto) {
  return String(texto ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

// Partes del nombre, correo y RUT que la contraseña no puede contener.
function palabrasDelUsuario({ nombre, email, rut }) {
  const local = String(email || "").split("@")[0];
  const partes = [...String(nombre || "").split(/\s+/), ...local.split(/[._+-]/), local];
  const rutCuerpo = String(rut || "").replace(/[^\dkK]/g, "").slice(0, -1);
  return [...partes.map(simplificar).filter((p) => p.length >= 4), ...(rutCuerpo.length >= 7 ? [rutCuerpo] : [])];
}

// Requisitos que se muestran mientras se escribe (textos genéricos a propósito).
function reglasDeClave(clave, usuario) {
  const c = String(clave).normalize("NFKC");
  const largo = [...c].length;
  const simple = simplificar(c);
  return [
    { texto: `Entre ${CLAVE_MIN} y ${CLAVE_MAX} caracteres`, ok: largo >= CLAVE_MIN && largo <= CLAVE_MAX },
    { texto: "No es repetitiva", ok: new Set(c.toLowerCase()).size >= CLAVE_MIN_DISTINTOS },
    { texto: "No incluye datos del usuario", ok: !palabrasDelUsuario(usuario).some((p) => simple.includes(p)) },
  ];
}

// Devuelve el RUT como "12345678-K" si el dígito verificador es correcto, o null.
function normalizarRut(valor) {
  const limpio = String(valor).replace(/[.\s-]/g, "").toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return null;
  const cuerpo = limpio.slice(0, -1);
  let suma = 0, factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const dv = 11 - (suma % 11);
  const esperado = dv === 11 ? "0" : dv === 10 ? "K" : String(dv);
  return limpio.slice(-1) === esperado ? `${cuerpo}-${esperado}` : null;
}

function usersPage() {
  return {
    roles: [],
    unidades: UNIDADES,
    users: [],
    loading: true,
    loadError: "",
    search: "",
    filterRol: "",
    filterEstado: "",
    page: 1,
    pageSize: 6,

    modalOpen: false,
    editingId: null,
    form: {},
    formError: "",
    saving: false,

    toast: "",
    toastTimer: null,

    init() {
      this.load();
    },

    // --- backend ----------------------------------------------------------
    async api(path, options = {}) {
      const res = await authFetch(path, {
        ...options,
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}.`);
      return data;
    },

    async load() {
      this.loading = true;
      this.loadError = "";
      try {
        const [roles, users] = await Promise.all([this.api("/api/roles"), this.api("/api/usuarios")]);
        this.roles = roles.map((r) => r.nombre);
        this.users = users;
      } catch (err) {
        this.loadError = err instanceof TypeError ? "No se pudo conectar con el servidor." : err.message;
      } finally {
        this.loading = false;
      }
    },

    replaceUser(user) {
      const i = this.users.findIndex((u) => u.id === user.id);
      if (i === -1) this.users.unshift(user);
      else this.users.splice(i, 1, user);
    },

    // --- listado ----------------------------------------------------------
    get filtered() {
      const q = this.search.trim().toLowerCase();
      return this.users.filter((u) => {
        if (this.filterRol && u.rol !== this.filterRol) return false;
        if (this.filterEstado === "activo" && !u.activo) return false;
        if (this.filterEstado === "inactivo" && u.activo) return false;
        if (!q) return true;
        return [u.nombre, u.email, u.rut, u.unidad].some((v) => (v || "").toLowerCase().includes(q));
      });
    },

    get totalPages() {
      return Math.max(1, Math.ceil(this.filtered.length / this.pageSize));
    },

    get pageRows() {
      const start = (Math.min(this.page, this.totalPages) - 1) * this.pageSize;
      return this.filtered.slice(start, start + this.pageSize);
    },

    get stats() {
      return {
        total: this.users.length,
        activos: this.users.filter((u) => u.activo).length,
        inactivos: this.users.filter((u) => !u.activo).length,
        admins: this.users.filter((u) => u.rol === "Administrador").length,
      };
    },

    resetPage() {
      this.page = 1;
    },

    initials(nombre) {
      return nombre.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
    },

    formatAcceso(fecha) {
      if (!fecha) return "Nunca";
      return new Date(fecha).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" });
    },

    // --- crear / editar ---------------------------------------------------
    openCreate() {
      this.editingId = null;
      this.form = { nombre: "", rut: "", email: "", rol: "Consulta", unidad: UNIDADES[0], activo: true, clave: "" };
      this.formError = "";
      this.modalOpen = true;
    },

    openEdit(user) {
      this.editingId = user.id;
      this.form = { nombre: user.nombre, rut: user.rut || "", email: user.email, rol: user.rol, unidad: user.unidad || "", activo: user.activo, clave: "" };
      this.formError = "";
      this.modalOpen = true;
    },

    closeModal() {
      this.modalOpen = false;
    },

    // Validación rápida en el navegador; la definitiva (RUT, duplicados) la hace el backend.
    validate() {
      const f = this.form;
      if (!f.nombre.trim() || !f.email.trim() || !f.rut.trim()) return "Nombre, correo y RUT son obligatorios.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return "El correo no tiene un formato válido.";
      const rut = normalizarRut(f.rut);
      if (!rut) return "El RUT no es válido (revisa el dígito verificador).";
      f.rut = rut;
      if ((this.editingId === null || f.clave) && !this.claveCumple) {
        return "La contraseña no cumple los requisitos.";
      }
      return "";
    },

    // Checklist en vivo bajo el campo de contraseña.
    get reglasClave() {
      return reglasDeClave(this.form.clave || "", this.form);
    },

    get claveCumple() {
      return this.reglasClave.every((r) => r.ok);
    },

    async save() {
      this.formError = this.validate();
      if (this.formError || this.saving) return;

      const data = { ...this.form };
      if (!data.clave) delete data.clave;
      this.saving = true;
      try {
        const creando = this.editingId === null;
        const user = await this.api(creando ? "/api/usuarios" : `/api/usuarios/${this.editingId}`, {
          method: creando ? "POST" : "PUT",
          body: JSON.stringify(data),
        });
        this.replaceUser(user);
        this.notify(creando ? "Usuario creado" : "Usuario actualizado");
        this.modalOpen = false;
      } catch (err) {
        this.formError = err.message;
      } finally {
        this.saving = false;
      }
    },

    // Formatea el RUT al salir del campo, para que se vea si quedó bien escrito.
    formatRut() {
      const rut = normalizarRut(this.form.rut);
      if (rut) this.form.rut = rut;
    },

    get rutInvalido() {
      return this.form.rut.trim() !== "" && !normalizarRut(this.form.rut);
    },

    // --- activar / desactivar / desbloquear -------------------------------
    async update(user, cambios, mensaje) {
      try {
        this.replaceUser(await this.api(`/api/usuarios/${user.id}`, { method: "PUT", body: JSON.stringify(cambios) }));
        this.notify(mensaje);
      } catch (err) {
        this.notify(err.message);
      }
    },

    toggleActive(user) {
      this.update(user, { activo: !user.activo }, `${user.email} ${user.activo ? "desactivado" : "activado"}`);
    },

    unlock(user) {
      this.update(user, { desbloquear: true }, `${user.email} desbloqueado`);
    },

    notify(message) {
      this.toast = message;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toast = ""; }, 2800);
    },
  };
}
