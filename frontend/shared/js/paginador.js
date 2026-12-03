// Paginador comun para todas las tablas (Alpine). Uso:
//   <div class="paginado" x-data="paginador(() => lista)">
//     <table> ... <template x-for="x in pgFilas"> ... </table>
//     <div class="pager"> ...controles... </div>
//   </div>
// La lista se lee del componente padre (la funcion se evalua en su scope). 10 filas
// por pagina por defecto; el usuario elige 5, 10, 20 o 50. Si cambia la cantidad de
// filas (filtro, recarga, polling), vuelve a la pagina 1. Los nombres llevan el
// prefijo `pg` para no tapar variables del padre (p. ej. `filas`).
function paginador(fuente) {
  return {
    pgTamano: 10,
    pgPagina: 1,

    get pgLista() {
      const lista = fuente();
      return Array.isArray(lista) ? lista : [];
    },
    get pgTotal() {
      return this.pgLista.length;
    },
    get pgPaginas() {
      return Math.max(1, Math.ceil(this.pgTotal / this.pgTamano));
    },
    get pgActual() {
      return Math.min(this.pgPagina, this.pgPaginas);
    },
    get pgFilas() {
      const desde = (this.pgActual - 1) * this.pgTamano;
      return this.pgLista.slice(desde, desde + this.pgTamano);
    },
    get pgTexto() {
      if (!this.pgTotal) return "";
      const desde = (this.pgActual - 1) * this.pgTamano + 1;
      const hasta = Math.min(this.pgTotal, desde + this.pgTamano - 1);
      return `${desde}–${hasta} de ${this.pgTotal}`;
    },

    init() {
      this.$watch("pgTotal", () => {
        this.pgPagina = 1;
      });
    },
  };
}
