---
name: text-patterns
description: Catálogo de relleno típico de texto generado por IA en español (frases de relleno, metacomentario, rodeos, jerga, fórmulas de estructura) con cómo corregirlo. Referencia para revisar documentación, PRs, informes y mensajes.
---

# Relleno en textos en español

Las reglas que el detector aplica están en `scripts/patrones.py` (la fuente de verdad). Esta guía explica cada categoría, agrega lo que un script no puede detectar y dice cómo corregirlo.

## Lo que detecta `detect_slop.py`

### Frases de relleno
Anuncian que viene algo importante en vez de decirlo. Casi siempre se borran sin perder nada.

| Relleno | Corrección |
|---|---|
| "Cabe destacar que el backup corre a las 3" | "El backup corre a las 3" |
| "Es importante tener en cuenta que…" | Decir lo importante |
| "Vale la pena mencionar que…" | Borrar |
| "En el mundo actual, los datos…" | "Los datos…" |
| "juega un papel fundamental" | Decir qué hace: "valida el RUT antes de guardar" |
| "sin lugar a dudas", "no cabe duda de que" | Borrar, o dar la evidencia |
| "sumergirnos en", "navegar las complejidades" | "revisar", "resolver" |

### Metacomentario
El texto habla de sí mismo: "En este documento veremos…", "A continuación se presenta…", "Como vimos anteriormente…", "Antes de continuar…". Se reescribe empezando directo por el contenido. Un título ya dice de qué trata la sección.

### Conectores y muletillas
"En esencia", "básicamente", "en definitiva", "dicho esto", "es por ello que", "asimismo", "por otro lado". Sueltos son normales; el problema es que aparezcan en casi todos los párrafos. Si se borran y la idea se entiende igual, sobraban.

### Rodeos
"Podría potencialmente", "pareciera que", "en cierta medida", "se podría decir que", "de alguna manera". Si hay incertidumbre real, se dice cuál: "no lo probamos con más de 3 filas" en vez de "podría potencialmente no escalar".

### Jerga corporativa y anglicismos
"Sinergia", "holístico", "disruptivo", "de vanguardia", "solución integral", "valor agregado", "empoderar", "llevar al siguiente nivel", "wirear", "approach", "insights". Se reemplazan por lo concreto: qué hace, para quién, con qué número.

Los términos técnicos no son jerga: "deploy", "commit", "pull request", "endpoint" son el vocabulario del equipo.

### Frases largas
| Larga | Corta |
|---|---|
| "a fin de" / "con el fin de" + infinitivo | "para" |
| "debido a que", "debido al hecho de que" | "porque" |
| "en la actualidad" | "hoy" |
| "tiene la capacidad de", "es capaz de" | "puede" |
| "llevar a cabo" | "hacer" |
| "tomar una decisión" | "decidir" |
| "con anterioridad a" / "con posterioridad a" | "antes de" / "después de" |
| "en caso de que" + subjuntivo | "si" + indicativo (*a mano*: "en caso de que falle" → "si falla") |

"A fin de mes" no es "para": el detector solo marca "a fin de" seguido de un infinitivo o de "que".

### Redundancias e intensificadores
"Subir arriba", "volver a repetir", "resultado final", "lapso de tiempo", "absolutamente esencial", "muy único", "realmente importante". Los intensificadores ("sumamente", "increíblemente", "literalmente") rara vez agregan algo que un dato no diga mejor.

### Estructura
- **Párrafos que empiezan con conector**: si más de un tercio arranca con "Además,", "Asimismo,", "Sin embargo,", "Por lo tanto,", cada párrafo depende del anterior en vez de tener su idea.
- **Rayas (—) en exceso**: una incisa por párrafo está bien; muchas seguidas cansan y son una marca típica de texto generado. Usar punto o paréntesis.
- **"No solo X, sino Y" repetido**: una vez es énfasis; varias es fórmula.

## Lo que el script no detecta (revisar a mano)

- **Tríadas automáticas**: todo en grupos de tres ("rápido, seguro y escalable") aunque haya dos cosas o cuatro.
- **Pregunta retórica + respuesta**: "¿El resultado? Un sistema más robusto."
- **Cierre que repite el inicio**: "En resumen, …" que vuelve a decir lo mismo sin agregar nada.
- **Negritas por todos lados**: si todo está destacado, nada lo está. Destacar lo que el lector no puede pasar por alto (un riesgo, un "no hacer").
- **Títulos con dos puntos** ("Backups: la clave de la continuidad") y emojis decorativos en documentación técnica.
- **Afirmaciones sin dato**: "mejora significativamente el rendimiento" sin decir cuánto ni contra qué.
- **Voz pasiva y sujetos difusos**: "se realizó la validación" → "el backend valida el RUT".
- **Explicar lo obvio al público equivocado**: un README para el equipo no necesita definir qué es Docker.

## Cómo corregir

1. **Ir al grano**: la primera frase dice lo más importante. Sin preámbulo.
2. **Concreto antes que abstracto**: nombres de archivos, comandos, números, fechas. "El backup de hoy pesa 17 KB" en vez de "el backup tiene un tamaño adecuado".
3. **Una idea por frase**: si una oración tiene tres paréntesis anidados, son tres oraciones.
4. **Verbos precisos**: "valida", "rechaza", "reintenta" en vez de "gestiona", "maneja", "procesa".
5. **Releer en voz alta**: si suena a folleto, sobra algo.

## El contexto manda

No todo lo que el detector marca es un error. "Asimismo" en un informe formal para Duoc está bien; "en caso de que" en una política de seguridad puede ser la redacción correcta. El problema es la **repetición automática**, no que la frase exista. Ante la duda, preguntarse: ¿qué pierde el lector si borro esto?
