"""Genera la plantilla oficial de cometidos desde backend/data/catalogos.json.

Uso (desde la raiz del repo):
    pip install -r scripts/plantilla/requirements.txt
    python scripts/plantilla/generar_plantilla.py
    python scripts/plantilla/verificar_xlsx.py frontend/plantillas/plantilla-cometidos.xlsx
    python scripts/plantilla/generar_plantilla.py --comparar   # CI: la commiteada esta al dia con el catalogo

La plantilla se edita SOLO aqui (o en el catalogo), nunca a mano en Excel: un
archivo guardado desde Excel arrastra la ruta local, el autor y GUIDs, y es
facil dejarle datos reales de prueba. Salida: frontend/plantillas/plantilla-cometidos.xlsx

Las validaciones de datos de Excel son solo ayuda para quien llena la planilla;
las reglas que mandan estan en backend/src/services/validar-cometidos.js.
"""
import datetime
import json
import sys
import tempfile
import zipfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Protection
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

RAIZ = Path(__file__).resolve().parents[2]
CATALOGO = RAIZ / "backend" / "data" / "catalogos.json"
SALIDA = RAIZ / "frontend" / "plantillas" / "plantilla-cometidos.xlsx"

FILAS_DATOS = 200  # igual que limites.filas del catalogo
NEGRITA = Font(bold=True, color="FFFFFF")
FONDO_ENCABEZADO = PatternFill("solid", fgColor="0A132D")
AJUSTE = Alignment(wrap_text=True, vertical="top")

# Ejemplo ficticio (RUT con digito verificador valido, nombres inventados).
EJEMPLO_CONSIDERANDO = (
    "SIGLA AB 1234_DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS_"
    "POR RAZONES DE SERVICIO ESTE COMETIDO SE TRAMITA POSTERIOR A SU REALIZACION"
)

# clave -> (ancho, descripcion, ejemplo, reglas). El orden de las columnas lo da el catalogo.
DEFINICIONES = {
    "rut": (13, "RUT del funcionario.", "11111111-1", "Sin puntos y con guion. Se valida el digito verificador."),
    "nombre": (30, "Nombre completo del funcionario.", "JUAN PEREZ SOTO",
               "Maximo 150 caracteres. Si el RUT ya esta registrado se usa el nombre guardado; "
               "al procesar el cometido se reemplaza por el nombre oficial de RRHH."),
    "fechaInicio": (13, "Primer dia del cometido.", "06-11-2026", "Fecha valida, formato dd-mm-aaaa."),
    "fechaTermino": (13, "Ultimo dia del cometido.", "07-11-2026", "Fecha valida, no puede ser anterior a Fecha Inicio."),
    "dias": (10, "Cantidad de dias con actividad.", "2", "Debe ser igual a la cantidad de dias listados en Considerando (segmento 2)."),
    "origen": (16, "Region principal de salida.", "Valparaíso", "Elegir de la lista."),
    "destino": (40, "Lugares del cometido. '/' separa lugares del mismo dia y '-' dias distintos.", "PETORCA/SAN FELIPE-LOS ANDES", "Maximo 240 caracteres."),
    "region": (16, "Region de destino del cometido.", "Valparaíso", "Elegir de la lista."),
    "motivo": (30, "Motivo del cometido.", "Traslado de personal", "Texto, maximo 150 caracteres."),
    "considerando": (60, "Nomenclatura en 4 partes separadas por '_' (guion bajo): "
                     "1) sigla de la camioneta (siempre, tambien con Particular o Bus); 2) DIA + numero del dia y "
                     "persona(s): '/' une personas del mismo dia y ',' pasa al dia siguiente (ej. 'DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS'); "
                     "3) razones DS; 4) razon aparte (opcional).",
                     EJEMPLO_CONSIDERANDO, "Maximo 240 caracteres. Los dias deben caer entre Fecha Inicio y Fecha Termino."),
    "monto": (12, "Monto del cometido en pesos.", "133502", "Entero. Debe ser Dias x valor diario del porcentaje (hoja Valores viatico)."),
    "porcentaje": (12, "Porcentaje del viatico.", "100", "Uno de 35, 40, 50, 60, 70 o 100."),
    "movilizacion": (14, "Tipo de transporte.", "Fiscal", "Elegir de la lista."),
    "atribucion": (50, "Resolucion o decreto que autoriza el cometido (texto completo, no solo el numero).",
                   "LA RESOLUCION D.V. N° 2947 DEL 16-09-2025 Y LA RESOLUCION D.R.V. N° 1897 DEL 23-09-2025",
                   "Elegir de la lista."),
    "td5": (12, "Numero de caja TD5.", "5018026", "Elegir de la lista. Se actualiza cada año."),
}


def cargar_catalogo():
    with open(CATALOGO, encoding="utf-8") as f:
        return json.load(f)


def encabezado(ws, fila, titulos):
    for col, titulo in enumerate(titulos, start=1):
        celda = ws.cell(row=fila, column=col, value=titulo)
        celda.font = NEGRITA
        celda.fill = FONDO_ENCABEZADO
        celda.alignment = AJUSTE


def hoja_listas(wb, cat):
    """Hoja oculta con las listas de las validaciones (Excel limita las listas inline a 255 caracteres)."""
    ws = wb.create_sheet("Listas")
    columnas = {
        "porcentaje": sorted(int(p) for p in cat["valorDiarioPorPorcentaje"]),
        "movilizacion": [t["nombre"] for t in cat["tiposMovilizacion"]],
        "region": [r["nombre"] for r in cat["regiones"]],
        "origen": [r["nombre"] for r in cat["regiones"]] + [o["nombre"] for o in cat["origenesExtra"]],
        # Texto completo, no el numero de decreto: en el catalogo real el numero
        # se repite entre resoluciones distintas (ver catalogos.json), la
        # descripcion completa es la unica que es unica.
        "atribucion": [a["descripcion"] for a in cat["atribuciones"]],
        "td5": [t["numero"] for t in cat["td5"]],
    }
    rangos = {}
    for col, (clave, valores) in enumerate(columnas.items(), start=1):
        letra = get_column_letter(col)
        ws.cell(row=1, column=col, value=clave)
        for i, valor in enumerate(valores, start=2):
            celda = ws.cell(row=i, column=col, value=valor)
            if clave in ("atribucion", "td5"):
                celda.number_format = "@"
        rangos[clave] = f"Listas!${letra}$2:${letra}${len(valores) + 1}"
    ws.sheet_state = "hidden"
    ws.protection.sheet = True
    return rangos


def validacion(ws, rango, titulo, mensaje, **kwargs):
    dv = DataValidation(allow_blank=True, showInputMessage=True, showErrorMessage=True,
                        promptTitle=titulo[:32], prompt=mensaje[:255],
                        errorTitle="Valor no permitido", error=mensaje[:255], **kwargs)
    dv.add(rango)
    ws.add_data_validation(dv)


def hoja_cometidos(wb, cat, rangos):
    ws = wb.active
    ws.title = "Cometidos"
    columnas = cat["columnas"]
    encabezado(ws, 1, [c["titulo"] for c in columnas])
    ws.freeze_panes = "A2"

    ultima = FILAS_DATOS + 1
    letra = {c["clave"]: get_column_letter(i) for i, c in enumerate(columnas, start=1)}
    for i, c in enumerate(columnas, start=1):
        ws.column_dimensions[get_column_letter(i)].width = DEFINICIONES[c["clave"]][0]

    formatos = {"rut": "@", "td5": "@", "atribucion": "@", "fechaInicio": "dd-mm-yyyy",
                "fechaTermino": "dd-mm-yyyy", "dias": "0", "monto": "0", "porcentaje": "0"}
    for fila in ws.iter_rows(min_row=2, max_row=ultima, max_col=len(columnas)):
        for celda in fila:
            celda.protection = Protection(locked=False)
            clave = columnas[celda.column - 1]["clave"]
            if clave in formatos:
                celda.number_format = formatos[clave]

    def col(clave):
        return f"{letra[clave]}2:{letra[clave]}{ultima}"

    validacion(ws, col("rut"), "RUT", "Sin puntos y con guion, ej. 11111111-1.",
               type="textLength", operator="between", formula1="9", formula2="10")
    for clave, titulo in (("fechaInicio", "Fecha Inicio"), ("fechaTermino", "Fecha Termino")):
        validacion(ws, col(clave), titulo, "Fecha dd-mm-aaaa. Fecha Termino no puede ser anterior a Fecha Inicio.",
                   type="date", operator="between",
                   formula1="DATE(2020,1,1)", formula2="DATE(2100,12,31)")
    validacion(ws, col("dias"), "Dias cometido",
               "Cantidad de dias listados en Considerando (segmento 2).",
               type="whole", operator="between", formula1="1", formula2=str(cat["limites"]["diasMaximo"]))
    for clave in ("nombre", "destino", "considerando", "motivo"):
        maximo = cat["limites"][clave]
        validacion(ws, col(clave), DEFINICIONES[clave][1][:32], f"Maximo {maximo} caracteres.",
                   type="textLength", operator="lessThanOrEqual", formula1=str(maximo))
    validacion(ws, col("monto"), "Monto", "Entero: Dias x valor diario del porcentaje (hoja Valores viatico).",
               type="whole", operator="greaterThan", formula1="0")
    for clave, titulo in (("porcentaje", "Porc. Cometido"), ("movilizacion", "Tipo Movilizacion"),
                          ("region", "Region cometido"), ("origen", "Origen"),
                          ("atribucion", "Atribucion"), ("td5", "TD5 (caja)")):
        validacion(ws, col(clave), titulo, "Elegir un valor de la lista.",
                   type="list", formula1=f"={rangos[clave]}")

    # Sin clave: solo evita renombrar o borrar los encabezados por accidente.
    ws.protection.sheet = True
    ws.protection.formatColumns = False
    ws.protection.formatRows = False
    ws.protection.insertRows = False
    ws.protection.deleteRows = False
    ws.protection.sort = False
    ws.protection.autoFilter = False


def hoja_definiciones(wb, cat):
    ws = wb.create_sheet("Definición de campos")
    encabezado(ws, 1, ["Campo", "Descripción", "Ejemplo", "Reglas"])
    for fila, c in enumerate(cat["columnas"], start=2):
        _, descripcion, ejemplo, reglas = DEFINICIONES[c["clave"]]
        for col, valor in enumerate((c["titulo"], descripcion, ejemplo, reglas), start=1):
            ws.cell(row=fila, column=col, value=valor).alignment = AJUSTE
    fila += 2
    notas = [
        "Una fila por funcionario y cometido. No agregar columnas ni cambiar los encabezados.",
        "No se aceptan formulas ni macros: el archivo se rechaza al subirlo.",
        "Tampoco se aceptan textos que empiecen con = + - @ ni el caracter ';'.",
    ]
    for nota in notas:
        ws.cell(row=fila, column=1, value=nota)
        fila += 1
    for letra, ancho in zip("ABCD", (18, 60, 45, 50)):
        ws.column_dimensions[letra].width = ancho
    ws.protection.sheet = True


def hoja_valores(wb, cat):
    ws = wb.create_sheet("Valores viático")
    encabezado(ws, 1, ["Porcentaje", "Valor diario"])
    valores = sorted((int(p), v) for p, v in cat["valorDiarioPorPorcentaje"].items())
    for fila, (pct, valor) in enumerate(valores, start=2):
        ws.cell(row=fila, column=1, value=pct)
        ws.cell(row=fila, column=2, value=valor).number_format = "#,##0"
    fila += 2
    ws.cell(row=fila, column=1, value=f"Vigencia {cat['vigencia']}. Se actualiza en diciembre según Gobierno Transparente.")
    ws.cell(row=fila + 1, column=1, value="Monto = Días cometido x valor diario del porcentaje.")
    ws.column_dimensions["A"].width = 14
    ws.column_dimensions["B"].width = 14
    ws.protection.sheet = True


def generar(salida):
    cat = cargar_catalogo()
    wb = Workbook()
    rangos = hoja_listas(wb, cat)
    hoja_cometidos(wb, cat, rangos)
    hoja_definiciones(wb, cat)
    hoja_valores(wb, cat)
    # Listas al final y oculta; Cometidos primera y activa.
    wb.move_sheet("Listas", offset=len(wb.sheetnames) - 1 - wb.sheetnames.index("Listas"))
    wb.active = 0

    # Sin autor ni fechas reales de quien la genera (openpyxl igual pone la de modificacion al guardar).
    fecha = datetime.datetime(cat["vigencia"], 1, 1)
    wb.properties.creator = "Simple Cometidos"
    wb.properties.lastModifiedBy = "Simple Cometidos"
    wb.properties.title = f"Plantilla de cometidos {cat['vigencia']}"
    wb.properties.created = fecha
    wb.properties.modified = fecha

    salida.parent.mkdir(parents=True, exist_ok=True)
    wb.save(salida)


def partes(ruta):
    """Contenido del .xlsx sin docProps/core.xml (trae la fecha de guardado)."""
    with zipfile.ZipFile(ruta) as z:
        return {n: z.read(n) for n in z.namelist() if n != "docProps/core.xml"}


def main(args):
    if "--comparar" in args:
        with tempfile.TemporaryDirectory() as tmp:
            nueva = Path(tmp) / "plantilla.xlsx"
            generar(nueva)
            if not SALIDA.exists() or partes(nueva) != partes(SALIDA):
                print("La plantilla commiteada no corresponde al catalogo: corre "
                      "python scripts/plantilla/generar_plantilla.py y commitea el resultado.")
                return 1
        print("Plantilla al dia con el catalogo.")
        return 0
    generar(SALIDA)
    print(f"Plantilla generada: {SALIDA.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
