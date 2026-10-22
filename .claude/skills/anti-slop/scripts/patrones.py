"""Patrones de relleno ("slop") en espanol y utilidades comunes de detect_slop.py y clean_slop.py.

Los patrones se escriben en minusculas y SIN tildes: el texto se compara contra una copia sin
tildes del mismo largo (a cada letra con tilde le corresponde una sin tilde), asi una sola regla
captura "senalar" y "señalar" y las posiciones calzan con el texto original.

Cada patron: (categoria, regex, reemplazo, opciones)
- reemplazo None  -> solo se detecta (cambiarlo exige criterio, p. ej. "en caso de que" + subjuntivo)
- reemplazo ""    -> clean_slop.py lo borra (y el espacio que sigue)
- reemplazo "..." -> clean_slop.py lo reemplaza; \\1 copia el grupo 1 tal como estaba en el original
- opciones: "inicio" solo calza al inicio de oracion; "agresivo" solo lo usa clean_slop.py --agresivo
"""
import re
import sys

CATEGORIAS = {
    # clave: (titulo en el reporte, peso en el puntaje)
    "relleno": ("Frases de relleno", 15),
    "meta": ("Metacomentario (el texto habla de si mismo)", 10),
    "conector": ("Conectores y muletillas", 6),
    "rodeo": ("Rodeos (hedging)", 6),
    "jerga": ("Jerga corporativa y anglicismos", 5),
    "verboso": ("Frases largas con alternativa corta", 4),
    "redundancia": ("Redundancias", 4),
    "intensificador": ("Intensificadores vacios", 3),
}
# Problemas de documento completo (detect_slop.py). Las rayas son una nota de estilo, no relleno:
# pesan menos para que solas no lleven un documento a "alto".
PESO_ESTRUCTURA = {"conectores": 20, "no_solo": 10, "rayas": 8}

# Infinitivo (con o sin pronombre pegado) o "que": lo que sigue a "a fin de" cuando significa "para".
_INFINITIVO = r"(?= \w+(?:ar|er|ir)(?:l[oa]s?|l[ea]s?|se|me|te|nos)?(?!\w)| que(?!\w))"

PATRONES = [
    # --- Relleno: casi siempre se pueden borrar sin perder nada ---
    ("relleno", r"cabe (?:destacar|mencionar|senalar|resaltar|recordar|agregar|anadir) que", "", ""),
    ("relleno", r"es (?:importante|fundamental|crucial|esencial|necesario) (?:destacar|mencionar|senalar|resaltar|recordar|notar|tener en cuenta|considerar|entender|comprender) que", "", ""),
    ("relleno", r"vale la pena (?:destacar|mencionar|senalar|recordar|resaltar) que", "", ""),
    ("relleno", r"no (?:hay que|se debe|debemos) olvidar que", "", ""),
    ("relleno", r"en el (?:mundo|panorama|contexto|entorno) (?:actual|de hoy|moderno|globalizado),?", "", "inicio"),
    ("relleno", r"en la (?:era|epoca) (?:digital|actual|moderna),?", "", "inicio"),
    ("relleno", r"en un mundo cada vez mas \w+,?", "", "inicio"),
    ("relleno", r"en constante (?:evolucion|cambio)", None, ""),
    ("relleno", r"(?:sumergir|adentrar|zambullir)(?:nos|se|te)? (?:a fondo )?en", None, ""),
    ("relleno", r"navegar (?:por )?(?:las|la) complejidad(?:es)?", None, ""),
    ("relleno", r"al final del dia", None, ""),  # calco de "at the end of the day"
    ("relleno", r"(?:juega|juegan|desempena|desempenan) un (?:papel|rol) (?:fundamental|crucial|clave|esencial|vital|importante)", None, ""),
    ("relleno", r"marca(?:r|n)? un antes y un despues", None, ""),
    ("relleno", r"sin lugar a dudas", None, ""),
    ("relleno", r"no cabe (?:ninguna )?duda de que", None, ""),

    # --- Metacomentario: se reescribe a mano (borrar la oracion entera rara vez queda bien) ---
    ("meta", r"en (?:este|el presente) (?:articulo|documento|apartado|informe|capitulo|texto|post)", None, ""),
    ("meta", r"a continuacion,? (?:veremos|exploraremos|revisaremos|analizaremos|se (?:presenta|presentan|detalla|detallan|describe|describen))", None, ""),
    ("meta", r"(?:exploremos|analicemos|profundicemos)", None, ""),
    ("meta", r"veamos (?:mas )?(?:de cerca|en detalle|con calma)", None, ""),
    ("meta", r"(?:ahora|una vez) que (?:ya )?(?:hemos (?:visto|revisado|cubierto)|vimos|revisamos)", None, ""),
    ("meta", r"antes de (?:continuar|seguir|profundizar|adentrarnos)", None, ""),
    ("meta", r"como (?:hemos visto|se (?:menciono|dijo|vio)|mencionamos) (?:anteriormente|antes|arriba)", None, ""),
    ("meta", r"en las (?:siguientes|proximas) (?:lineas|secciones|paginas)", None, ""),
    ("meta", r"es crucial (?:entender|comprender)", None, ""),

    # --- Conectores: legitimos de vez en cuando; el problema es la repeticion ---
    ("conector", r"en esencia", None, ""),
    ("conector", r"basicamente", None, ""),
    ("conector", r"fundamentalmente", None, ""),
    ("conector", r"en definitiva", None, ""),
    ("conector", r"en ultima instancia", None, ""),
    ("conector", r"dicho (?:esto|lo anterior)", None, ""),
    ("conector", r"es por (?:ello|esto|eso) que", None, ""),
    ("conector", r"asimismo", None, ""),
    ("conector", r"por otro lado", None, ""),
    ("conector", r"en (?:conclusion|resumen)", None, ""),
    # Solo con --agresivo: el conector al inicio de oracion se borra y la oracion sigue igual.
    ("conector", r"(?:ademas|asimismo|por otro lado|en esencia|basicamente|fundamentalmente|dicho esto|en definitiva),", "", "inicio agresivo"),

    # --- Rodeos: si hay incertidumbre, decir cual y por que ---
    ("rodeo", r"(?:podria|podrian) potencialmente", None, ""),
    ("rodeo", r"(?:posiblemente|quizas|quiza|tal vez) (?:podria|podrian)", None, ""),
    ("rodeo", r"puede o no (?:ser|que)", None, ""),
    ("rodeo", r"pareciera (?:ser )?que", None, ""),
    ("rodeo", r"al parecer", None, ""),
    ("rodeo", r"(?:en cierta medida|hasta cierto punto)", None, ""),
    ("rodeo", r"en terminos generales", None, ""),
    ("rodeo", r"se podria decir que", None, ""),
    ("rodeo", r"algunos (?:dirian|podrian decir) que", None, ""),
    ("rodeo", r"de (?:alguna manera|algun modo)", None, ""),

    # --- Jerga ---
    ("jerga", r"sinergias?", None, ""),
    ("jerga", r"holistic[oa]s?", None, ""),
    ("jerga", r"cambio de paradigma", None, ""),
    ("jerga", r"disruptiv[oa]s?", None, ""),
    ("jerga", r"revolucionari[oa]s?", None, ""),
    ("jerga", r"de vanguardia", None, ""),
    ("jerga", r"de ultima generacion", None, ""),
    ("jerga", r"de clase mundial", None, ""),
    ("jerga", r"empoder\w+", None, ""),
    ("jerga", r"apalanc\w+", None, ""),
    ("jerga", r"soluci(?:on|ones) integral(?:es)?", None, ""),
    ("jerga", r"valor agregado", None, ""),
    ("jerga", r"experiencia fluida", None, ""),
    ("jerga", r"sin fisuras", None, ""),
    ("jerga", r"impulsar la innovacion", None, ""),
    ("jerga", r"desbloquear (?:el|todo su|su) potencial", None, ""),
    ("jerga", r"potenciar al maximo", None, ""),
    ("jerga", r"llevar(?:lo|la)? al siguiente nivel", None, ""),
    ("jerga", r"wire(?:ar|o|a|amos|ado)", None, ""),
    ("jerga", r"(?:approach|insights?)", None, ""),

    # --- Frases largas: el reemplazo no cambia el sentido ---
    ("verboso", r"(?:a|con el) fin de" + _INFINITIVO, "para", ""),
    ("verboso", r"con el (?:objetivo|proposito) de" + _INFINITIVO, "para", ""),
    ("verboso", r"debido al hecho de que", "porque", ""),
    ("verboso", r"debido a que", "porque", ""),
    ("verboso", r"dado el hecho de que", "dado que", ""),
    ("verboso", r"a pesar del hecho de que", "aunque", ""),
    ("verboso", r"en la actualidad", "hoy", ""),
    ("verboso", r"tiene la capacidad de", "puede", ""),
    ("verboso", r"tienen la capacidad de", "pueden", ""),
    ("verboso", r"es capaz de", "puede", ""),
    ("verboso", r"son capaces de", "pueden", ""),
    ("verboso", r"llevar a cabo", "hacer", ""),
    ("verboso", r"tomar una decision", "decidir", ""),
    ("verboso", r"realizar una investigacion", "investigar", ""),
    ("verboso", r"con anterioridad a", "antes de", ""),
    ("verboso", r"con posterioridad a", "después de", ""),
    # Solo deteccion: el cambio arrastra el verbo ("en caso de que falle" -> "si falla").
    ("verboso", r"en (?:el )?caso de que", None, ""),
    ("verboso", r"a nivel de", None, ""),
    ("verboso", r"de cara a", None, ""),

    # --- Redundancias ---
    ("redundancia", r"volver a repetir", "repetir", ""),
    ("redundancia", r"(sub(?:ir|e|en|io|imos|ieron|ido|iendo|a|an)) arriba", r"\1", ""),
    ("redundancia", r"(baj(?:ar|a|an|o|amos|aron|ado|ando|e|en)) abajo", r"\1", ""),
    ("redundancia", r"(sal(?:ir|e|en|io|imos|ieron|ido|iendo|ga|gan)) afuera", r"\1", ""),
    ("redundancia", r"(entr(?:ar|a|an|o|amos|aron|ado|ando|e|en)) adentro", r"\1", ""),
    ("redundancia", r"(resultados?) final(?:es)?", r"\1", ""),
    ("redundancia", r"(conclusion) final", r"\1", ""),
    ("redundancia", r"(planes) futuros", r"\1", ""),
    ("redundancia", r"(lapso) de tiempo", r"\1", ""),
    ("redundancia", r"(prever) con antelacion", r"\1", ""),
    ("redundancia", r"absolutamente (esencial(?:es)?|imprescindibles?|necesari[oa]s?)", r"\1", ""),
    ("redundancia", r"(?:muy|totalmente) (unic[oa]s?)", r"\1", ""),

    # --- Intensificadores ---
    ("intensificador", r"realmente (importantes?)", r"\1", ""),
    ("intensificador", r"(?:verdaderamente|sumamente|increiblemente|extremadamente|tremendamente|literalmente)", None, ""),
]

# Conectores que, al inicio de demasiados parrafos, delatan texto generado.
CONECTORES_INICIO = ["ademas", "asimismo", "por otro lado", "sin embargo", "por lo tanto",
                     "en conclusion", "en resumen", "en definitiva", "cabe", "es importante"]

_SIN_TILDE = str.maketrans("áéíóúàèìòùäëïöüâêîôûñÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÑ",
                           "aeiouaeiouaeiouaeiounAEIOUAEIOUAEIOUAEIOUN")

# Partes que no son prosa y nunca se tocan: frontmatter, bloques de codigo, codigo en linea,
# URLs, destinos de enlaces Markdown, etiquetas/comentarios HTML y texto entre comillas.
_PROTEGIDO = [
    re.compile(r"\A---\r?\n.*?\r?\n---[ \t]*(?:\r?\n|\Z)", re.S),
    # \r? porque con CRLF "$" no calza antes del \r: sin eso, el cierre no se reconoce y todo lo
    # que sigue al bloque queda como codigo.
    re.compile(r"^[ \t]*(`{3,}|~{3,}).*?(?:^[ \t]*\1[ \t]*\r?$|\Z)", re.S | re.M),
    re.compile(r"``[^\n]+?``|`[^`\n]+`"),
    re.compile(r"https?://[^\s)>\]]+"),
    re.compile(r"\]\([^)\n]*\)"),
    re.compile(r"<!--.*?-->|<[^>\n]+>", re.S),
    # Texto citado (ejemplos, textos de botones, mensajes de error): no es prosa del autor. Sin
    # esto, limpiar una guia de estilo borraria sus propios ejemplos.
    re.compile(r'"[^"\n]{1,200}"|“[^”\n]{1,200}”|«[^»\n]{1,200}»'),
]


def sin_tildes(texto):
    """Copia del texto sin tildes ni enies, del mismo largo (las posiciones calzan)."""
    return texto.translate(_SIN_TILDE)


def zonas_protegidas(texto):
    """Lista ordenada de (inicio, fin) que no son prosa."""
    zonas = []
    for regex in _PROTEGIDO:
        zonas.extend(m.span() for m in regex.finditer(texto))
    return sorted(zonas)


def en_zona(inicio, fin, zonas):
    return any(a < fin and inicio < b for a, b in zonas)


def es_inicio_de_oracion(texto, pos):
    """True si en pos empieza una oracion: inicio de linea (tras vineta, numero, > o #) o tras . ! ? :"""
    linea = texto[texto.rfind("\n", 0, pos) + 1:pos]
    return bool(re.fullmatch(r"\s*(?:[-*+>]|\d+[.)]|#+)?\s*", linea) or re.search(r"[.!?:]\s+$", linea))


def compilar(agresivo=False, para_limpiar=False):
    """Patrones compilados como (categoria, regex, reemplazo, solo_inicio).

    Detectar ignora los patrones "agresivo"; limpiar usa solo los que tienen reemplazo.
    """
    compilados = []
    for categoria, regex, reemplazo, opciones in PATRONES:
        if "agresivo" in opciones and not agresivo:
            continue
        if para_limpiar and reemplazo is None:
            continue
        compilados.append((categoria, re.compile(r"(?<!\w)(?:" + regex + r")(?!\w)", re.I),
                           reemplazo, "inicio" in opciones))
    return compilados


def buscar(texto, patrones):
    """Coincidencias en la prosa, sin solapes (gana la mas larga): lista de (match, categoria, reemplazo).

    Los match son sobre la copia sin tildes; sus posiciones valen para el texto original.
    """
    plano = sin_tildes(texto)
    zonas = zonas_protegidas(texto)
    candidatos = []
    for categoria, regex, reemplazo, solo_inicio in patrones:
        for m in regex.finditer(plano):
            if en_zona(m.start(), m.end(), zonas):
                continue
            if solo_inicio and not es_inicio_de_oracion(texto, m.start()):
                continue
            candidatos.append((m, categoria, reemplazo))
    candidatos.sort(key=lambda c: (c[0].start(), -(c[0].end() - c[0].start())))
    elegidos, fin_anterior = [], -1
    for c in candidatos:
        if c[0].start() >= fin_anterior:
            elegidos.append(c)
            fin_anterior = c[0].end()
    return elegidos


def configurar_salida():
    """Salida en UTF-8. En Windows, si la salida va a una tuberia o a un archivo, Python usa cp1252:
    las tildes llegaban como basura y un caracter fuera de cp1252 cortaba el programa con
    UnicodeEncodeError. En la consola de Windows no cambia nada (ya escribe Unicode)."""
    for flujo in (sys.stdout, sys.stderr):
        try:
            flujo.reconfigure(encoding="utf-8", errors="replace")
        except AttributeError:
            pass
