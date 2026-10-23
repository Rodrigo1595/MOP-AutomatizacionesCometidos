"""Corrige el relleno de un texto en espanol que tiene un arreglo seguro (ver patrones.py).

Uso: python clean_slop.py <archivo> [--save | --output ARCHIVO] [--agresivo]
  (sin opciones)   muestra el diff de lo que cambiaria, sin tocar nada
  --save           sobrescribe el archivo y deja una copia en <archivo>.backup
  --output ARCHIVO escribe el resultado en otro archivo
  --agresivo       ademas borra conectores al inicio de oracion ("Ademas, ...", "Asimismo, ...")
(tambien acepta --guardar, --salida y --aggressive)

Solo cambia las frases detectadas: no toca codigo, URLs, sangrias ni finales de linea, y lo que
pide criterio (metacomentario, rodeos, jerga) queda para revisar a mano con detect_slop.py.
Solo usa la libreria estandar.
"""
import difflib
import re
import shutil
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from patrones import CATEGORIAS, buscar, compilar, configurar_salida  # noqa: E402

MAX_LINEAS_DIFF = 80


def reemplazo_para(texto, match, reemplazo):
    """Texto que va en lugar de la coincidencia, con \\1 tomado del original y la mayuscula inicial respetada."""
    nuevo = re.sub(r"\\(\d)", lambda g: texto[match.start(int(g.group(1))):match.end(int(g.group(1)))], reemplazo)
    if nuevo and texto[match.start()].isupper():
        nuevo = nuevo[0].upper() + nuevo[1:]
    return nuevo


def limpiar(texto, agresivo=False):
    """Devuelve (texto_limpio, Counter de cambios por categoria)."""
    partes, cambios, ultimo = [], Counter(), 0
    for m, categoria, reemplazo in buscar(texto, compilar(agresivo=agresivo, para_limpiar=True)):
        if m.start() < ultimo:  # quedo dentro de un borrado anterior (que se comio espacios)
            continue
        partes.append(texto[ultimo:m.start()])
        fin = m.end()
        if reemplazo == "":
            # Borrar tambien los espacios que siguen; si la frase abria la oracion, la que queda
            # empieza con mayuscula ("Cabe destacar que el backup" -> "El backup").
            while fin < len(texto) and texto[fin] in " \t":
                fin += 1
            if texto[m.start()].isupper() and fin < len(texto) and texto[fin].islower():
                partes.append(texto[fin].upper())
                fin += 1
        else:
            partes.append(reemplazo_para(texto, m, reemplazo))
        ultimo = fin
        cambios[categoria] += 1
    partes.append(texto[ultimo:])
    return "".join(partes), cambios


def mostrar_diff(ruta, original, limpio):
    diff = list(difflib.unified_diff(original.splitlines(), limpio.splitlines(),
                                     f"{ruta} (actual)", f"{ruta} (limpio)", n=0, lineterm=""))
    for linea in diff[:MAX_LINEAS_DIFF]:
        print(linea)
    if len(diff) > MAX_LINEAS_DIFF:
        print(f"... ({len(diff) - MAX_LINEAS_DIFF} lineas mas de diff)")


def main():
    configurar_salida()
    args = sys.argv[1:]
    rutas = [a for a in args if not a.startswith("-")]
    agresivo = "--agresivo" in args or "--aggressive" in args
    salida = None
    for opcion in ("--output", "--salida"):
        if opcion in args:
            i = args.index(opcion)
            if i + 1 >= len(args):
                print(f"Error: {opcion} necesita el nombre del archivo")
                sys.exit(1)
            salida = args[i + 1]
            rutas.remove(salida)
    guardar = salida is not None or "--save" in args or "--guardar" in args

    if len(rutas) != 1:
        print(__doc__)
        sys.exit(1)
    ruta = Path(rutas[0])
    if not ruta.is_file():
        print(f"Error: no existe el archivo '{ruta}'")
        sys.exit(1)

    # newline="" conserva los CRLF/LF tal como estan en el archivo.
    with open(ruta, encoding="utf-8", newline="") as f:
        original = f.read()
    limpio, cambios = limpiar(original, agresivo)

    if not cambios:
        print("Nada que corregir automaticamente (revisa el resto con detect_slop.py).")
        return

    resumen = ", ".join(f"{CATEGORIAS[c][0].lower()}: {n}" for c, n in cambios.items())
    if not guardar:
        mostrar_diff(ruta, original, limpio)
        print(f"\n{sum(cambios.values())} cambios ({resumen}). Para aplicarlos: --save o --output ARCHIVO")
        return

    destino = Path(salida) if salida else ruta
    if not salida:
        respaldo = ruta.with_name(ruta.name + ".backup")
        shutil.copy2(ruta, respaldo)
        print(f"Copia del original en {respaldo}")
    with open(destino, "w", encoding="utf-8", newline="") as f:
        f.write(limpio)
    print(f"{sum(cambios.values())} cambios guardados en {destino} ({resumen})")


if __name__ == "__main__":
    main()
