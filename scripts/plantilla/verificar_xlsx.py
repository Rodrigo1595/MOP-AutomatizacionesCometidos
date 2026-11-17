"""Verifica que una plantilla (.xlsm/.xlsx) sea segura para publicarla.

Uso: python scripts/plantilla/verificar_xlsx.py <archivo.xlsm> [...]
Sale con codigo 1 si encuentra algo. Solo usa la libreria estandar (corre en CI sin instalar nada).

Revisa, contra una lista de partes permitidas del paquete OOXML:
- macros: solo se acepta xl/vbaProject.bin si es identico al compilado desde las
  fuentes del repo (scripts/plantilla/macros/vbaProject.bin); nada de macros Excel 4.0
- vinculos externos, objetos OLE/ActiveX, conexiones a datos, customXml
- relaciones con TargetMode="External" (URLs o rutas que Excel abriria)
- formulas en celdas (<f>) y calcChain.xml (solo existe si hay formulas)
- rutas locales en metadatos (x15ac:absPath, C:\\..., /Users/...)
- datos en la hoja de carga (debe ir vacia) y RUT reales (solo se permite el ejemplo 11111111-1)
"""
import re
import sys
import zipfile
from pathlib import Path

PARTES_PERMITIDAS = [
    r"\[Content_Types\]\.xml",
    r"_rels/\.rels",
    r"docProps/(core|app)\.xml",
    r"xl/workbook\.xml",
    r"xl/_rels/workbook\.xml\.rels",
    r"xl/worksheets/sheet\d+\.xml",
    r"xl/theme/theme\d+\.xml",
    r"xl/styles\.xml",
    r"xl/sharedStrings\.xml",
    r"xl/vbaProject\.bin",
]
VBA_OFICIAL = Path(__file__).resolve().parent / "macros" / "vbaProject.bin"
RUT_EJEMPLO = "11111111-1"
RUT = re.compile(r"\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b")
RUTA_LOCAL = re.compile(r"absPath|[A-Za-z]:\\\\|[A-Za-z]:\\|/Users/|/home/")
LIMITE_DESCOMPRIMIDO = 5 * 1024 * 1024  # una plantilla vacia pesa ~50 KB


def verificar(ruta):
    errores = []
    try:
        z = zipfile.ZipFile(ruta)
    except zipfile.BadZipFile:
        return ["no es un .xlsx (zip) valido"]

    total = sum(i.file_size for i in z.infolist())
    if total > LIMITE_DESCOMPRIMIDO:
        errores.append(f"descomprimido pesa {total} bytes (posible zip bomb)")

    for nombre in z.namelist():
        if not any(re.fullmatch(p, nombre) for p in PARTES_PERMITIDAS):
            errores.append(f"parte no permitida: {nombre}")
            continue
        if nombre == "xl/vbaProject.bin":
            if not VBA_OFICIAL.exists() or z.read(nombre) != VBA_OFICIAL.read_bytes():
                errores.append("xl/vbaProject.bin no es el compilado desde scripts/plantilla/macros/")
            continue
        texto = z.read(nombre).decode("utf-8", errors="replace")
        if nombre.endswith(".rels") and 'TargetMode="External"' in texto:
            errores.append(f"relacion externa en {nombre}")
        if nombre.startswith("xl/worksheets/") and re.search(r"<f[\s>]", texto):
            errores.append(f"formula en celda en {nombre}")
        if nombre in ("xl/workbook.xml", "docProps/core.xml", "docProps/app.xml") and RUTA_LOCAL.search(texto):
            errores.append(f"ruta local en metadatos ({nombre})")
        for rut in RUT.findall(texto):
            if rut != RUT_EJEMPLO:
                errores.append(f"RUT en {nombre}: {rut}")

    # La primera hoja (carga) solo puede tener la fila de encabezados.
    if "xl/worksheets/sheet1.xml" in z.namelist():
        hoja = z.read("xl/worksheets/sheet1.xml").decode("utf-8", errors="replace")
        filas_con_valor = {int(r) for r in re.findall(r'<c r="[A-Z]+(\d+)"[^>]*?>\s*<(?:v|is)>', hoja)}
        if filas_con_valor - {1}:
            errores.append(f"la hoja de carga trae datos en las filas {sorted(filas_con_valor - {1})[:10]}")
    else:
        errores.append("falta xl/worksheets/sheet1.xml")
    return errores


def main(rutas):
    if not rutas:
        print(__doc__)
        return 2
    malos = 0
    for ruta in rutas:
        errores = verificar(ruta)
        if errores:
            malos += 1
            print(f"FALLA {ruta}")
            for e in errores:
                print(f"  - {e}")
        else:
            print(f"OK    {ruta}")
    return 1 if malos else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
