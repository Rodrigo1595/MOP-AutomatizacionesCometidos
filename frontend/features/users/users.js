/**
 * Mantenedor de usuarios (maqueta funcional, EP-04).
 * Los datos viven en localStorage hasta que el backend exponga /api/usuarios;
 * al integrarlo, solo hay que reemplazar load()/persist() por llamadas fetch.
 */
const USERS_STORAGE_KEY = "mop_users_demo";

const ROLES = ["Administrador", "Supervisor", "Analista RRHH", "Consulta"];
const UNIDADES = ["Gabinete Ministro", "Dirección de Vialidad", "Dirección de Obras Hidráulicas", "Dirección de Arquitectura", "Recursos Humanos", "Finanzas"];

const USERS_SEED = [
  { id: 1, nombre: "Camila Rojas Fuentes", usuario: "camila.rojas", correo: "camila.rojas@mop.gob.cl", rol: "Administrador", unidad: "Gabinete Ministro", activo: true, ultimoAcceso: "2026-10-05 09:42" },
  { id: 2, nombre: "Juan Pérez Soto", usuario: "juan.perez", correo: "juan.perez@mop.gob.cl", rol: "Supervisor", unidad: "Dirección de Vialidad", activo: true, ultimoAcceso: "2026-10-05 08:15" },
  { id: 3, nombre: "María González Díaz", usuario: "maria.gonzalez", correo: "maria.gonzalez@mop.gob.cl", rol: "Analista RRHH", unidad: "Recursos Humanos", activo: true, ultimoAcceso: "2026-10-04 17:03" },
  { id: 4, nombre: "Pedro Soto Araya", usuario: "pedro.soto", correo: "pedro.soto@mop.gob.cl", rol: "Analista RRHH", unidad: "Recursos Humanos", activo: false, ultimoAcceso: "2026-09-12 11:20" },
  { id: 5, nombre: "Valentina Muñoz Lagos", usuario: "valentina.munoz", correo: "valentina.munoz@mop.gob.cl", rol: "Consulta", unidad: "Finanzas", activo: true, ultimoAcceso: "2026-10-03 15:47" },
  { id: 6, nombre: "Diego Contreras Vera", usuario: "diego.contreras", correo: "diego.contreras@mop.gob.cl", rol: "Supervisor", unidad: "Dirección de Obras Hidráulicas", activo: true, ultimoAcceso: "2026-10-02 10:31" },
  { id: 7, nombre: "Francisca Núñez Pino", usuario: "francisca.nunez", correo: "francisca.nunez@mop.gob.cl", rol: "Consulta", unidad: "Dirección de Arquitectura", activo: true, ultimoAcceso: "2026-09-29 14:08" },
  { id: 8, nombre: "Sebastián Herrera Mora", usuario: "sebastian.herrera", correo: "sebastian.herrera@mop.gob.cl", rol: "Analista RRHH", unidad: "Recursos Humanos", activo: false, ultimoAcceso: "2026-08-21 09:00" },
];

function usersPage() {
  return {
    roles: ROLES,
    unidades: UNIDADES,
    users: [],
    search: "",
    filterRol: "",
    filterEstado: "",
    page: 1,
    pageSize: 6,

    modalOpen: false,
    editingId: null,
    form: {},
    formError: "",

    deleteTarget: null,
    toast: "",
    toastTimer: null,

    init() {
      this.users = this.load();
    },

    // --- persistencia -----------------------------------------------------
    load() {
      try {
        const saved = JSON.parse(localStorage.getItem(USERS_STORAGE_KEY));
        if (Array.isArray(saved)) return saved;
      } catch (err) {
        /* localStorage vacío o corrupto: se parte desde el seed */
      }
      return structuredClone(USERS_SEED);
    },

    persist() {
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(this.users));
    },

    resetDemo() {
      this.users = structuredClone(USERS_SEED);
      this.persist();
      this.page = 1;
      this.notify("Datos de ejemplo restaurados");
    },

    // --- listado ----------------------------------------------------------
    get filtered() {
      const q = this.search.trim().toLowerCase();
      return this.users.filter((u) => {
        if (this.filterRol && u.rol !== this.filterRol) return false;
        if (this.filterEstado === "activo" && !u.activo) return false;
        if (this.filterEstado === "inactivo" && u.activo) return false;
        if (!q) return true;
        return [u.nombre, u.usuario, u.correo, u.unidad].some((v) => v.toLowerCase().includes(q));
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

    // --- crear / editar ---------------------------------------------------
    openCreate() {
      this.editingId = null;
      this.form = { nombre: "", usuario: "", correo: "", rol: "Consulta", unidad: UNIDADES[0], activo: true };
      this.formError = "";
      this.modalOpen = true;
    },

    openEdit(user) {
      this.editingId = user.id;
      this.form = { ...user };
      this.formError = "";
      this.modalOpen = true;
    },

    closeModal() {
      this.modalOpen = false;
    },

    validate() {
      const f = this.form;
      if (!f.nombre.trim() || !f.usuario.trim() || !f.correo.trim()) {
        return "Nombre, usuario y correo son obligatorios.";
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.correo.trim())) {
        return "El correo no tiene un formato válido.";
      }
      const dup = this.users.find(
        (u) => u.id !== this.editingId && u.usuario.toLowerCase() === f.usuario.trim().toLowerCase()
      );
      if (dup) return `El usuario "${f.usuario.trim()}" ya existe.`;
      return "";
    },

    save() {
      this.formError = this.validate();
      if (this.formError) return;

      const data = {
        ...this.form,
        nombre: this.form.nombre.trim(),
        usuario: this.form.usuario.trim().toLowerCase(),
        correo: this.form.correo.trim().toLowerCase(),
      };

      if (this.editingId === null) {
        const id = this.users.reduce((max, u) => Math.max(max, u.id), 0) + 1;
        this.users.unshift({ ...data, id, ultimoAcceso: "Nunca" });
        this.notify("Usuario creado");
      } else {
        this.users = this.users.map((u) => (u.id === this.editingId ? { ...u, ...data } : u));
        this.notify("Usuario actualizado");
      }
      this.persist();
      this.modalOpen = false;
    },

    // --- activar / desactivar / eliminar ----------------------------------
    toggleActive(user) {
      user.activo = !user.activo;
      this.persist();
      this.notify(user.activo ? `${user.usuario} activado` : `${user.usuario} desactivado`);
    },

    askDelete(user) {
      this.deleteTarget = user;
    },

    confirmDelete() {
      const target = this.deleteTarget;
      this.users = this.users.filter((u) => u.id !== target.id);
      this.persist();
      this.deleteTarget = null;
      this.notify(`Usuario ${target.usuario} eliminado`);
    },

    notify(message) {
      this.toast = message;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toast = ""; }, 2800);
    },
  };
}
