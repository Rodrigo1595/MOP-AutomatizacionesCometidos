"""Genera la plantilla oficial de cometidos desde backend/data/catalogos.json.

Uso (desde la raiz del repo):
    pip install -r scripts/plantilla/requirements.txt
    python scripts/plantilla/generar_plantilla.py
    python scripts/plantilla/verificar_xlsx.py frontend/plantillas/plantilla-cometidos.xlsm
    python scripts/plantilla/generar_plantilla.py --comparar   # CI: la commiteada esta al dia con el catalogo y las macros
    python scripts/plantilla/generar_plantilla.py --sin-macros RUTA.xlsx   # base para compilar_macros.ps1

La plantilla se edita SOLO aqui (o en el catalogo), nunca a mano en Excel: un
archivo guardado desde Excel arrastra la ruta local, el autor y GUIDs, y es
facil dejarle datos reales de prueba. Salida: frontend/plantillas/plantilla-cometidos.xlsm

Macros (desde 2026-11-17): el codigo VBA vive como texto en scripts/plantilla/macros/*.vba
y se compila a macros/vbaProject.bin con compilar_macros.ps1 (necesita Excel). Aqui
solo se inserta ese binario. --comparar falla si los .vba cambiaron y no se recompilo.

Las validaciones de datos de Excel y las macros son solo ayuda para quien llena la
planilla; las reglas que mandan estan en backend/src/services/validar-cometidos.js.
"""
import datetime
import hashlib
import io
import json
import sys
import tempfile
import zipfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Protection
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

RAIZ = Path(__file__).resolve().parents[2]
CATALOGO = RAIZ / "backend" / "data" / "catalogos.json"
SALIDA = RAIZ / "frontend" / "plantillas" / "plantilla-cometidos.xlsm"
MACROS = Path(__file__).resolve().parent / "macros"
FUENTES_VBA = ("Plantilla.vba", "HojaCometidos.vba")
VBA_BIN = MACROS / "vbaProject.bin"
VBA_HASH = MACROS / "vbaProject.sha256"

FILAS_DATOS = 200  # igual que limites.filas del catalogo
NEGRITA = Font(bold=True, color="FFFFFF")
FONDO_ENCABEZADO = PatternFill("solid", fgColor="0A132D")
AJUSTE = Alignment(wrap_text=True, vertical="top")
HOJA_LISTAS = "Listas"

# codeName de cada hoja: el proyecto VBA compilado los trae, tienen que calzar.
CODIGOS = {"Cometidos": "HojaCometidos", "Definición de campos": "HojaDefiniciones",
           "Valores viático": "HojaPorcentajes", HOJA_LISTAS: "HojaListas"}

# Ejemplo ficticio (RUT con digito verificador valido, nombres inventados).
EJEMPLO_CONSIDERANDO = (
    "SIGLA AB 1234_DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS_"
    "POR RAZONES DE SERVICIO ESTE COMETIDO SE TRAMITA POSTERIOR A SU REALIZACION"
)

# clave -> (ancho, descripcion, ejemplo, reglas). El orden de las columnas lo da el catalogo.
DEFINICIONES = {
    "rut": (13, "RUT del funcionario.", "11111111-1", "Sin puntos y con guion. Se valida el digito verificador."),
    "fechaInicio": (13, "Primer dia del cometido.", "06-11-2026", "Fecha valida, formato dd-mm-aaaa."),
    "fechaTermino": (13, "Ultimo dia del cometido.", "07-11-2026",
                     "Fecha valida, no puede ser anterior a Fecha Inicio. Con 1 dia de cometido debe ser igual a Fecha Inicio."),
    "dias": (10, "Cantidad de dias del cometido.", "2",
             "Entero. Define cuantos pares Fecha Cometido / Porc. Cometido se llenan."),
    "origen": (16, "Region principal de salida.", "Valparaíso", "Elegir de la lista."),
    "destino": (40, "Lugares del cometido. '/' separa lugares del mismo dia y '-' dias distintos.", "PETORCA/SAN FELIPE-LOS ANDES", "Maximo 240 caracteres."),
    "region": (16, "Region de destino del cometido.", "Valparaíso", "Elegir de la lista."),
    "motivo": (30, "Motivo del cometido.", "Traslado de personal", "Texto, maximo 150 caracteres."),
    "considerando": (60, "Nomenclatura en 4 partes separadas por '_' (guion bajo): "
                     "1) sigla de la camioneta (siempre, tambien con Particular o Bus); 2) DIA + numero del dia y "
                     "persona(s): '/' une personas del mismo dia y ',' pasa al dia siguiente (ej. 'DIA 6 J.PEREZ, 7 M.SOTO/A.ROJAS'); "
                     "3) razones DS; 4) razon aparte (opcional).",
                     EJEMPLO_CONSIDERANDO, "Maximo 240 caracteres."),
    "fecha": (13, "Dia en que se realizo el cometido (uno por cada dia).", "06-11-2026",
              "Elegir de la lista: dias entre Fecha Inicio y Fecha Termino, sin repetir. "
              "Con 1 dia no se llena (la fecha es Fecha Inicio)."),
    "porc": (11, "Porcentaje del viatico de ese dia.", "100",
             "Uno de 35, 40, 50, 60, 70 o 100. Con 1 dia la columna se llama Porc. Cometido."),
    "movilizacion": (14, "Tipo de transporte.", "Fiscal", "Elegir de la lista."),
    "atribucion": (50, "Resolucion o decreto que autoriza el cometido (texto completo, no solo el numero).",
                   "LA RESOLUCION D.V. N° 2947 DEL 16-09-2025 Y LA RESOLUCION D.R.V. N° 1897 DEL 23-09-2025",
                   "Elegir de la lista."),
    "td5": (12, "Numero de caja TD5.", "5018026", "Elegir de la lista. Se actualiza cada año."),
}


def cargar_catalogo():
    with open(CATALOGO, encoding="utf-8") as f:
        return json.load(f)


def columnas_hoja(cat):
    """Columnas de la hoja Cometidos en orden, con el bloque por dia expandido
    (igual que COLUMNAS en validar-cometidos.js). Cada una: (clave, titulo, tipo)."""
    salida = []
    for c in cat["columnas"]:
        if c["clave"] != "porDia":
            salida.append((c["clave"], c["titulo"], c["clave"]))
            continue
        for k in range(1, cat["limites"]["diasMaximo"] + 1):
            salida.append((f"fecha{k}", f"{c['tituloFecha']} {k}", "fecha"))
            salida.append((f"porc{k}", f"{c['tituloPorcentaje']} {k}", "porc"))
    return salida


def hash_macros():
    """sha256 de las fuentes VBA (con LF, para que de igual en Windows y en la CI)."""
    h = hashlib.sha256()
    for nombre in FUENTES_VBA:
        h.update((MACROS / nombre).read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()


def encabezado(ws, fila, titulos):
    for col, titulo in enumerate(titulos, start=1):
        celda = ws.cell(row=fila, column=col, value=titulo)
        celda.font = NEGRITA
        celda.fill = FONDO_ENCABEZADO
        celda.alignment = AJUSTE


def hoja_listas(wb, cat):
    """Hoja oculta con las listas de las validaciones (Excel limita las listas inline a 255 caracteres)."""
    ws = wb.create_sheet(HOJA_LISTAS)
    columnas = {
        "porcentaje": cat["porcentajes"],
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
        rangos[clave] = f"{HOJA_LISTAS}!${letra}$2:${letra}${len(valores) + 1}"
    # Columna de trabajo de la macro: las fechas posibles de la celda Fecha Cometido elegida.
    col_fechas = len(columnas) + 1
    ws.cell(row=1, column=col_fechas, value="fechasFila")
    ws.column_dimensions[get_column_letter(col_fechas)].number_format = "dd-mm-yyyy"
    ws.sheet_state = "hidden"
    ws.protection.sheet = True
    return rangos, col_fechas


def hoja_cometidos(wb, cat, rangos):
    ws = wb.active
    ws.title = "Cometidos"
    columnas = columnas_hoja(cat)
    titulos = [t for _, t, _ in columnas]
    # Estado inicial (sin dias): solo "Porc. Cometido", como lo deja la macro con 1 dia.
    bloque = next(c for c in cat["columnas"] if c["clave"] == "porDia")
    titulos[[c for c, _, _ in columnas].index("porc1")] = bloque["tituloPorcentaje"]
    encabezado(ws, 1, titulos)
    ws.freeze_panes = "A2"

    ultima = FILAS_DATOS + 1
    letra = {c: get_column_letter(i) for i, (c, _, _) in enumerate(columnas, start=1)}
    for i, (clave, _, tipo) in enumerate(columnas, start=1):
        dim = ws.column_dimensions[get_column_letter(i)]
        dim.width = DEFINICIONES[tipo][0]
        # Los pares que sobran van ocultos; la macro muestra los que hacen falta.
        if (tipo == "fecha") or (tipo == "porc" and clave != "porc1"):
            dim.hidden = True

    formatos = {"rut": "@", "td5": "@", "atribucion": "@", "fechaInicio": "dd-mm-yyyy",
                "fechaTermino": "dd-mm-yyyy", "dias": "0", "fecha": "dd-mm-yyyy", "porc": "0"}
    for fila in ws.iter_rows(min_row=2, max_row=ultima, max_col=len(columnas)):
        for celda in fila:
            celda.protection = Protection(locked=False)
            tipo = columnas[celda.column - 1][2]
            if tipo in formatos:
                celda.number_format = formatos[tipo]

    def col(clave):
        return f"{letra[clave]}2:{letra[clave]}{ultima}"

    def cols(tipo):
        return " ".join(col(c) for c, _, t in columnas if t == tipo)

    validacion(ws, col("rut"), "RUT", "Sin puntos y con guion, ej. 11111111-1.",
               type="textLength", operator="between", formula1="9", formula2="10")
    for clave, titulo in (("fechaInicio", "Fecha Inicio"), ("fechaTermino", "Fecha Termino")):
        validacion(ws, col(clave), titulo, "Fecha dd-mm-aaaa. Fecha Termino no puede ser anterior a Fecha Inicio.",
                   type="date", operator="between",
                   formula1="DATE(2020,1,1)", formula2="DATE(2100,12,31)")
    validacion(ws, col("dias"), "Dias cometido",
               "Cantidad de dias del cometido: define cuantos pares Fecha / Porc. Cometido se llenan.",
               type="whole", operator="between", formula1="1", formula2=str(cat["limites"]["diasMaximo"]))
    for clave in ("destino", "considerando", "motivo"):
        maximo = cat["limites"][clave]
        validacion(ws, col(clave), DEFINICIONES[clave][1][:32], f"Maximo {maximo} caracteres.",
                   type="textLength", operator="lessThanOrEqual", formula1=str(maximo))
    # Respaldo sin macros: con macros, cada celda Fecha recibe la lista de su fila al seleccionarla.
    validacion(ws, cols("fecha"), "Fecha Cometido", "Dia entre Fecha Inicio y Fecha Termino, dd-mm-aaaa.",
               type="date", operator="between", formula1="DATE(2020,1,1)", formula2="DATE(2100,12,31)")
    validacion(ws, cols("porc"), "Porc. Cometido", "Elegir un valor de la lista.",
               type="list", formula1=f"={rangos['porcentaje']}")
    for clave, titulo in (("movilizacion", "Tipo Movilizacion"), ("region", "Region cometido"),
                          ("origen", "Origen"), ("atribucion", "Atribucion"), ("td5", "TD5 (caja)")):
        validacion(ws, col(clave), titulo, "Elegir un valor de la lista.",
                   type="list", formula1=f"={rangos[clave]}")

    # Sin clave: solo evita renombrar o borrar los encabezados por accidente.
    # Las macros desprotegen y vuelven a proteger con estos mismos permisos.
    ws.protection.sheet = True
    ws.protection.formatColumns = False
    ws.protection.formatRows = False
    ws.protection.insertRows = False
    ws.protection.deleteRows = False
    ws.protection.sort = False
    ws.protection.autoFilter = False
    return columnas


def validacion(ws, rango, titulo, mensaje, **kwargs):
    dv = DataValidation(allow_blank=True, showInputMessage=True, showErrorMessage=True,
                        promptTitle=titulo[:32], prompt=mensaje[:255],
                        errorTitle="Valor no permitido", error=mensaje[:255], **kwargs)
    for parte in rango.split():  # uno o varios rangos separados por espacio
        dv.add(parte)
    ws.add_data_validation(dv)


def hoja_definiciones(wb, cat):
    ws = wb.create_sheet("Definición de campos")
    encabezado(ws, 1, ["Campo", "Descripción", "Ejemplo", "Reglas"])
    fila = 2
    for c in cat["columnas"]:
        if c["clave"] == "porDia":
            filas = [(f"{c['tituloFecha']} N", "fecha"), (f"{c['tituloPorcentaje']} N", "porc")]
        else:
            filas = [(c["titulo"], c["clave"])]
        for titulo, tipo in filas:
            _, descripcion, ejemplo, reglas = DEFINICIONES[tipo]
            for col, valor in enumerate((titulo, descripcion, ejemplo, reglas), start=1):
                ws.cell(row=fila, column=col, value=valor).alignment = AJUSTE
            fila += 1
    fila += 1
    notas = [
        "Una fila por funcionario y cometido. No agregar columnas ni cambiar los encabezados.",
        "El monto no va en la planilla: lo calcula RRHH (sistema Cometidos) con los dias y porcentajes.",
        "Macros: al abrir el archivo, habilitar el contenido. Si Excel dice que bloqueo las macros, cerrar el archivo, "
        "clic derecho > Propiedades > marcar Desbloquear > Aceptar, y volver a abrirlo.",
        "Con macros, al escribir Dias cometido aparecen los pares Fecha / Porc. Cometido que corresponden "
        "y el desplegable de cada fecha ofrece solo los dias del rango que no se han elegido.",
        "Sin macros: mostrar las columnas ocultas (seleccionar las columnas vecinas > clic derecho > Mostrar) "
        "y llenar solo los pares que correspondan.",
        "No se aceptan formulas: el archivo se rechaza al subirlo.",
        "Tampoco se aceptan textos que empiecen con = + - @ ni el caracter ';'.",
    ]
    for nota in notas:
        ws.cell(row=fila, column=1, value=nota)
        fila += 1
    for letra, ancho in zip("ABCD", (18, 60, 45, 50)):
        ws.column_dimensions[letra].width = ancho
    ws.protection.sheet = True


def hoja_porcentajes(wb, cat):
    ws = wb.create_sheet("Valores viático")
    encabezado(ws, 1, ["Porcentaje"])
    for fila, pct in enumerate(sorted(cat["porcentajes"]), start=2):
        ws.cell(row=fila, column=1, value=pct)
    fila += 2
    ws.cell(row=fila, column=1, value="Porcentajes de viático permitidos en Porc. Cometido.")
    ws.cell(row=fila + 1, column=1, value="El monto lo calcula RRHH (sistema Cometidos).")
    ws.column_dimensions["A"].width = 14
    ws.protection.sheet = True


def nombres_macros(wb, cat, columnas, col_fechas):
    """Constantes que leen las macros (cfg*), para no recompilar si cambian las columnas."""
    claves = [c for c, _, _ in columnas]
    bloque = next(c for c in cat["columnas"] if c["clave"] == "porDia")
    valores = {
        "cfgColInicio": claves.index("fechaInicio") + 1,
        "cfgColTermino": claves.index("fechaTermino") + 1,
        "cfgColDias": claves.index("dias") + 1,
        "cfgColFecha1": claves.index("fecha1") + 1,
        "cfgPares": cat["limites"]["diasMaximo"],
        "cfgUltimaFila": FILAS_DATOS + 1,
        "cfgColListaFechas": col_fechas,
        "cfgTituloPorc": f'"{bloque["tituloPorcentaje"]}"',
        "cfgHojaListas": f'"{HOJA_LISTAS}"',
    }
    for nombre, valor in valores.items():
        wb.defined_names[nombre] = DefinedName(nombre, attr_text=str(valor), hidden=True)


def generar(salida, con_macros=True):
    cat = cargar_catalogo()
    wb = Workbook()
    rangos, col_fechas = hoja_listas(wb, cat)
    columnas = hoja_cometidos(wb, cat, rangos)
    hoja_definiciones(wb, cat)
    hoja_porcentajes(wb, cat)
    nombres_macros(wb, cat, columnas, col_fechas)
    # Listas al final y oculta; Cometidos primera y activa.
    wb.move_sheet(HOJA_LISTAS, offset=len(wb.sheetnames) - 1 - wb.sheetnames.index(HOJA_LISTAS))
    wb.active = 0
    wb.code_name = "ThisWorkbook"
    for ws in wb.worksheets:
        ws.sheet_properties.codeName = CODIGOS[ws.title]

    # Sin autor ni fechas reales de quien la genera (openpyxl igual pone la de modificacion al guardar).
    fecha = datetime.datetime(cat["vigencia"], 1, 1)
    wb.properties.creator = "Simple Cometidos"
    wb.properties.lastModifiedBy = "Simple Cometidos"
    wb.properties.title = f"Plantilla de cometidos {cat['vigencia']}"
    wb.properties.created = fecha
    wb.properties.modified = fecha

    salida.parent.mkdir(parents=True, exist_ok=True)
    if not con_macros:
        wb.save(salida)
        return
    libro = io.BytesIO()
    wb.save(libro)
    salida.write_bytes(meter_macros(libro.getvalue()))


TIPO_LIBRO = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"
TIPO_LIBRO_MACROS = "application/vnd.ms-excel.sheet.macroEnabled.main+xml"


def meter_macros(xlsx):
    """Convierte el .xlsx de openpyxl en .xlsm: agrega xl/vbaProject.bin, su
    relacion desde el libro y los tipos de contenido de un libro con macros."""
    entrada = zipfile.ZipFile(io.BytesIO(xlsx))
    salida = io.BytesIO()
    with zipfile.ZipFile(salida, "w", zipfile.ZIP_DEFLATED) as z:
        for info in entrada.infolist():
            datos = entrada.read(info.filename)
            if info.filename == "[Content_Types].xml":
                texto = datos.decode("utf-8")
                assert TIPO_LIBRO in texto and "<Types " in texto
                texto = texto.replace(TIPO_LIBRO, TIPO_LIBRO_MACROS)
                fin_apertura = texto.index(">", texto.index("<Types ")) + 1
                texto = (texto[:fin_apertura]
                         + '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>'
                         + texto[fin_apertura:])
                datos = texto.encode("utf-8")
            elif info.filename == "xl/_rels/workbook.xml.rels":
                texto = datos.decode("utf-8")
                assert "</Relationships>" in texto
                datos = texto.replace("</Relationships>", (
                    '<Relationship Id="rIdVbaProject" '
                    'Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" '
                    'Target="vbaProject.bin"/></Relationships>')).encode("utf-8")
            z.writestr(info, datos)
        z.writestr("xl/vbaProject.bin", VBA_BIN.read_bytes())
    return salida.getvalue()


def partes(ruta):
    """Contenido del paquete sin docProps/core.xml (trae la fecha de guardado)."""
    with zipfile.ZipFile(ruta) as z:
        return {n: z.read(n) for n in z.namelist() if n != "docProps/core.xml"}


def macros_compiladas_al_dia():
    return VBA_BIN.exists() and VBA_HASH.exists() and VBA_HASH.read_text().strip() == hash_macros()


def main(args):
    if "--sin-macros" in args:
        generar(Path(args[args.index("--sin-macros") + 1]), con_macros=False)
        return 0
    if not macros_compiladas_al_dia():
        print("Las macros (scripts/plantilla/macros/*.vba) cambiaron y no se recompilaron: "
              "corre scripts/plantilla/compilar_macros.ps1 en un equipo con Excel y commitea vbaProject.bin y vbaProject.sha256.")
        return 1
    if "--comparar" in args:
        with tempfile.TemporaryDirectory() as tmp:
            nueva = Path(tmp) / "plantilla.xlsm"
            generar(nueva)
            if not SALIDA.exists() or partes(nueva) != partes(SALIDA):
                print("La plantilla commiteada no corresponde al catalogo: corre "
                      "python scripts/plantilla/generar_plantilla.py y commitea el resultado.")
                return 1
        print("Plantilla al dia con el catalogo y las macros.")
        return 0
    generar(SALIDA)
    print(f"Plantilla generada: {SALIDA.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
