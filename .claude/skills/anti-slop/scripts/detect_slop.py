"""Detecta relleno tipico de texto generado por IA ("slop") en textos en espanol.

Uso: python detect_slop.py <archivo> [<archivo> ...] [--verbose]

Analiza solo la prosa: ignora bloques de codigo, `codigo en linea`, URLs y frontmatter.
Puntaje 0-100 (mas alto = mas relleno), ponderado por cada 1000 palabras de prosa:
0-19 bajo, 20-39 moderado, 40-59 alto, 60+ severo. Pensado para Markdown y texto plano;
el codigo fuente se revisa a mano con references/code-patterns.md.
Solo usa la libreria estandar.
"""
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from patrones import (CATEGORIAS, CONECTORES_INICIO, PESO_ESTRUCTURA, buscar, compilar,  # noqa: E402
                      configurar_salida, en_zona, sin_tildes, zonas_protegidas)

MIN_PALABRAS = 200  # en textos cortos, un hallazgo no deberia disparar el puntaje
MAX_POR_CATEGORIA = 5  # sin --verbose


def contar_palabras_de_prosa(texto, zonas):
    prosa, ultimo = [], 0
    for a, b in zonas:
        if a > ultimo:
            prosa.append(texto[ultimo:a])
        ultimo = max(ultimo, b)
    prosa.append(texto[ultimo:])
    return len(re.findall(r"\w+", " ".join(prosa)))


def problemas_de_estructura(texto, zonas, palabras):
    """Patrones de documento completo, no de una frase: lista de (clave de PESO_ESTRUCTURA, mensaje)."""
    problemas = []
    plano = sin_tildes(texto)

    # Lineas de prosa (parrafos e items) que empiezan con un conector.
    lineas, con_conector, pos = 0, 0, 0
    for linea in plano.splitlines(keepends=True):
        inicio, pos = pos, pos + len(linea)
        cuerpo = re.sub(r"^\s*(?:[-*+>]|\d+[.)])?\s*", "", linea).strip().lower()
        if not cuerpo or cuerpo.startswith(("#", "|")) or en_zona(inicio, pos, zonas):
            continue
        lineas += 1
        if any(re.match(re.escape(c) + r"(?!\w)", cuerpo) for c in CONECTORES_INICIO):
            con_conector += 1
    if lineas >= 4 and con_conector / lineas > 0.3:
        problemas.append(("conectores", f"{con_conector} de {lineas} parrafos empiezan con un conector "
                          "(ademas, asimismo, sin embargo...): lleva cada parrafo a su idea"))

    rayas = sum(1 for m in re.finditer("—", texto) if not en_zona(m.start(), m.end(), zonas))
    if rayas >= 5 and rayas * 1000 / max(palabras, 1) > 10:
        problemas.append(("rayas", f"{rayas} rayas (—): muchas incisas seguidas cansan; usa punto o parentesis"))

    no_solo = [m for m in re.finditer(r"(?<!\w)no (?:solo|solamente|simplemente|unicamente)(?!\w)[^.\n]{0,80}(?<!\w)sino(?!\w)",
                                      plano, re.I) if not en_zona(m.start(), m.end(), zonas)]
    if len(no_solo) >= 2:
        problemas.append(("no_solo", f"{len(no_solo)} construcciones 'no solo X, sino Y': formula repetida"))

    return problemas


def analizar(texto):
    zonas = zonas_protegidas(texto)
    hallazgos = buscar(texto, compilar())
    palabras = contar_palabras_de_prosa(texto, zonas)
    estructura = problemas_de_estructura(texto, zonas, palabras)

    por_categoria = Counter(categoria for _, categoria, _ in hallazgos)
    bruto = (sum(CATEGORIAS[c][1] * n for c, n in por_categoria.items())
             + sum(PESO_ESTRUCTURA[clave] for clave, _ in estructura))
    puntaje = min(100, round(bruto * 1000 / max(palabras, MIN_PALABRAS)))
    return hallazgos, estructura, palabras, puntaje


def evaluacion(puntaje):
    if puntaje < 20:
        return "bajo: el texto va al grano"
    if puntaje < 40:
        return "moderado: hay algunas formulas genericas"
    if puntaje < 60:
        return "alto: muchas formulas genericas"
    return "severo: el texto se apoya en formulas genericas"


def sugerencia(texto, match, reemplazo):
    if reemplazo is None:
        return "revisar a mano"
    if reemplazo == "":
        return "borrar"
    nuevo = re.sub(r"\\(\d)", lambda g: texto[match.start(int(g.group(1))):match.end(int(g.group(1)))], reemplazo)
    return f"-> '{nuevo}'"


def imprimir_reporte(ruta, texto, verbose):
    hallazgos, estructura, palabras, puntaje = analizar(texto)
    print("=" * 70)
    print(f"Relleno en: {ruta}")
    print("=" * 70)
    print(f"Puntaje: {puntaje}/100 ({evaluacion(puntaje)})")
    print(f"Palabras de prosa analizadas: {palabras} (se ignoran codigo, URLs y frontmatter)\n")

    for categoria, (titulo, _) in CATEGORIAS.items():
        de_esta = [(m, r) for m, c, r in hallazgos if c == categoria]
        if not de_esta:
            continue
        print(f"{titulo.upper()} ({len(de_esta)})")
        mostrar = de_esta if verbose else de_esta[:MAX_POR_CATEGORIA]
        for m, reemplazo in mostrar:
            linea = texto.count("\n", 0, m.start()) + 1
            frase = texto[m.start():m.end()]
            print(f"  L{linea}: \"{frase}\" ({sugerencia(texto, m, reemplazo)})")
            if verbose:
                inicio = texto.rfind("\n", 0, m.start()) + 1
                fin = texto.find("\n", m.end())
                print(f"        {texto[inicio:fin if fin != -1 else None].strip()[:110]}")
        if len(de_esta) > len(mostrar):
            print(f"  ... y {len(de_esta) - len(mostrar)} mas (usa --verbose)")
        print()

    if estructura:
        print("ESTRUCTURA")
        for _, mensaje in estructura:
            print(f"  - {mensaje}")
        print()

    if hallazgos:
        borrables = sum(1 for _, _, r in hallazgos if r is not None)
        if borrables:
            print(f"{borrables} de {len(hallazgos)} se pueden corregir con clean_slop.py; "
                  "el resto pide reescribir la frase.\n")
    elif not estructura:
        print("Sin hallazgos.\n")


def main():
    configurar_salida()
    rutas = [a for a in sys.argv[1:] if not a.startswith("-")]
    verbose = "--verbose" in sys.argv or "-v" in sys.argv
    if not rutas:
        print(__doc__)
        sys.exit(1)
    for ruta in rutas:
        if not Path(ruta).is_file():
            print(f"Error: no existe el archivo '{ruta}'")
            sys.exit(1)
        imprimir_reporte(ruta, Path(ruta).read_text(encoding="utf-8"), verbose)


if __name__ == "__main__":
    main()
