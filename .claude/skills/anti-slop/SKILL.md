---
name: anti-slop
description: Detecta y corrige relleno típico de contenido generado por IA ("slop") en textos en español, código y diseño de interfaz. Usar al revisar o escribir documentación, descripciones de PR, informes, comentarios de código o textos de pantalla; cuando el usuario pida "revisar el relleno", "que suene menos a IA", "anti-slop", "limpiar el texto" o "slop".
---

# Anti-slop

Detecta y elimina el relleno típico del contenido generado por IA: frases que no dicen nada, metacomentario, jerga, rodeos, comentarios obvios en el código y diseños genéricos. Está ajustada al **español** y a las convenciones de este repo.

## Cuándo usarla

- Antes de entregar documentación, una descripción de PR, un informe o un mensaje escrito con ayuda de IA.
- Al revisar texto o código que "suena genérico".
- Cuando el usuario lo pide con `/anti-slop`. Si no dice qué revisar, se revisa lo que se escribió o cambió en la sesión (o el archivo abierto) y se le dice qué alcance se tomó.

## Flujo

1. **Detectar.** Para texto (Markdown, texto plano), correr el detector. Para código y diseño, revisar a mano con la guía que corresponda.
2. **Decidir con criterio.** No todo hallazgo es un error (ver "El contexto manda" en cada guía). Lo marcado "revisar a mano" pide reescribir la frase, no borrarla.
3. **Corregir.** Lo mecánico con `clean_slop.py` (siempre ver el diff antes de `--save`); el resto a mano.
4. **Verificar** que no se perdió información: versiones, fechas, comandos, nombres. Limpiar relleno nunca justifica borrar un dato.

## Scripts (solo librería estándar de Python)

Correr desde la raíz del repo. `-I` evita que Python cargue módulos de la carpeta actual.

```bash
# Reporte: puntaje 0-100 y hallazgos con línea y sugerencia (acepta varios archivos)
python -I .claude/skills/anti-slop/scripts/detect_slop.py docs/backups.md [--verbose]

# Ver qué corregiría (diff), sin tocar el archivo
python -I .claude/skills/anti-slop/scripts/clean_slop.py docs/backups.md

# Aplicar: sobrescribe y deja docs/backups.md.backup (ignorado por git)
python -I .claude/skills/anti-slop/scripts/clean_slop.py docs/backups.md --save

# Además borrar conectores al inicio de oración ("Además, ...", "Asimismo, ...")
python -I .claude/skills/anti-slop/scripts/clean_slop.py docs/backups.md --save --agresivo
```

**Puntaje** (por cada 1000 palabras de prosa): 0–19 bajo, 20–39 moderado, 40–59 alto, 60+ severo.

**Qué hacen y qué no:**
- Analizan solo la prosa: ignoran bloques de código, `código en línea`, URLs, destinos de enlaces, HTML, frontmatter y el texto entre comillas ("…", “…”, «…»), que son ejemplos o textos de la interfaz citados.
- Comparan sin tildes: "señalar" y "senalar" calzan con la misma regla (los comentarios del repo van sin tildes).
- `clean_slop.py` solo cambia las frases con un arreglo seguro (relleno, frases largas, redundancias); conserva sangrías, finales de línea (LF/CRLF) y el salto final. Metacomentario, rodeos y jerga quedan para revisar a mano.
- Las reglas están en `scripts/patrones.py`. Para agregar una: escribirla en minúsculas y sin tildes, elegir categoría y reemplazo (`None` = solo detectar), y probarla con `detect_slop.py` sobre los docs del repo para confirmar que no da falsos positivos.

## Guías

- [references/text-patterns.md](references/text-patterns.md): relleno en textos en español, lo que el script no detecta y cómo corregirlo.
- [references/code-patterns.md](references/code-patterns.md): nombres, comentarios, abstracciones y manejo de errores, con las convenciones de este repo.
- [references/design-patterns.md](references/design-patterns.md): diseño y textos de interfaz para el frontend (Alpine.js + CSS propio, sistema interno para el sector público).

## Principios

- **Directo**: lo importante en la primera frase, sin preámbulo ni metacomentario.
- **Concreto**: archivos, comandos, números y fechas en vez de adjetivos.
- **Verbos precisos**: "valida", "rechaza", "reintenta" en vez de "gestiona", "maneja", "procesa".
- **Respetar el contexto**: un informe formal para Duoc admite más conectores que un README; un mensaje de login genérico es intencional por seguridad.
- **No perder información**: si al limpiar se cae un dato, la limpieza está mal.

## Límites

- El detector usa listas de frases: encuentra lo frecuente, no todo. Lo que no detecta está en la guía de texto ("Lo que el script no detecta").
- Está pensado para español. Un texto en inglés da puntaje 0 sin que eso signifique que está limpio.
- El código y el diseño se revisan a mano.
