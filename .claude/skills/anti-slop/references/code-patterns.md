---
name: code-patterns
description: Patrones de código genérico generado por IA (nombres vacíos, comentarios obvios, abstracciones de sobra, manejo de errores vacío) con ejemplos y convenciones de este repo (Node CommonJS, Python, Dockerfiles, GitHub Actions). Referencia para revisar código y PRs.
---

# Relleno en código

No hay script para código: se revisa a mano. Las convenciones del repo mandan sobre cualquier regla general. Antes de cambiar algo, mirar cómo está escrito el código de alrededor.

## Convenciones de este repo

- **Nombres en español** y del dominio: `cometido`, `ejecucion`, `soloRoles`, `validarCarga`, `RUT_EJEMPLO`. No `data`, `result`, `item`, `handler2`.
- **Comentarios en español sin tildes** en el código (`// Version fija`, `# Solo usa la libreria estandar`). La documentación (`.md`) sí lleva tildes.
- **Comentarios que explican el porqué**, a menudo con fecha o con el incidente que los motivó: `# 2026-10-21: Launchpad caido dejo la imagen sin poder construirse`.
- **Sin dependencias de más**: Node puro sin framework en el backend, Python solo con la librería estándar en `scripts/`.

## Nombres

**Genéricos** (no dicen nada): `data`, `result`, `res2`, `temp`, `info`, `obj`, `item`, `valor`, `datos`, `manejar()`, `procesarDatos()`, `gestionarUsuarios()`.

```js
// Mal
const data = await prisma.cometido.findMany();
const result = data.filter((x) => x.excepcion);

// Bien
const cometidos = await prisma.cometido.findMany();
const conExcepcion = cometidos.filter((c) => c.excepcion);
```

**Demasiado largos**: `obtenerCometidoDesdeBaseDeDatosPorIdYDevolverlo()`. El contexto (archivo `cometido.model.js`, parámetro `id`) ya dice el resto: `porId(id)`.

En un ámbito de tres líneas, `i`, `c`, `m` están bien.

## Comentarios

### Obvios: borrar
```js
// Crear el usuario
const usuario = await crearUsuario(datos);

// Recorrer las filas
for (const fila of filas) { ... }
```

### De bitácora: el historial va en git, no en el código
```js
// Mal: describe el cambio, no el codigo
// Antes respondia 200 a todo; ahora 404 (PR #26)

// Bien: el porque que sigue valiendo
// 404 explicito: con un 200 generico un escaner ve existir cualquier ruta.
```
Excepción útil: la fecha de un incidente que explica una decisión que alguien podría querer revertir ("no volver a usar el PPA: el 2026-10-21 Launchpad cayó").

### Secciones anunciadas con banners
```python
########################################
# PROCESAMIENTO PRINCIPAL
########################################
```
Si hace falta un banner para entender la estructura, hace falta una función.

### TODO genéricos
`// TODO: mejorar esto` no sirve. Decir qué, por qué y quién: `// TODO(EP-04): paginar /api/usuarios cuando pasen de ~200`.

## Estructura

- **Capas sin necesidad**: una fábrica que devuelve un manager que devuelve un repositorio que hace una consulta. En este backend las capas son `routes → controllers → services → models` y ninguna más.
- **Patrones de diseño porque sí**: Singleton, Strategy o Factory solo si resuelven un problema que existe hoy.
- **Configuración para casos que no existen**: opciones, flags y parámetros "por si acaso". Se agregan cuando aparece el caso.
- **Copiar y pegar con variaciones mínimas**: tres funciones casi iguales → una con un parámetro.

## Manejo de errores

```js
// Mal: el error desaparece
try { await enviarAN8n(filas); } catch (e) {}

// Mal: captura todo y sigue como si nada
} catch (err) { console.log('Ocurrio un error'); }

// Bien: se registra con contexto y se responde algo util sin filtrar detalles internos
} catch (err) {
  console.error(`Error en ${req.method} ${url.pathname}:`, err);
  if (!res.headersSent) json(res, 500, { error: 'Error interno del servidor.' });
}
```
Si ignorar un error es correcto, un comentario dice por qué.

## Números mágicos

```python
if horas > 26:  # ?
```
```yaml
MAX_HORAS: "26" # un dia + margen; si fallo el de hoy, el mas nuevo tiene ~27 h
```

## Infraestructura (Dockerfiles, compose, workflows)

- **Versiones fijas** y un comentario con el porqué cuando no es obvio (`node:24.22.1-alpine`, no `node:24-alpine` ni `latest`).
- **Nada de pasos "por si acaso"** (`apt-get install` de paquetes que no se usan): cada paquete suma vulnerabilidades.
- **Comentarios en el workflow que expliquen lo que no se ve en el YAML**: el costo en minutos, quién recibe el correo, por qué ese horario.

## Señales de código generado sin criterio

1. Todas las funciones tienen docstring, incluso las de una línea.
2. Validaciones de casos imposibles (verificar `null` de algo que la función acaba de crear).
3. El mismo patrón aplicado igual en todas partes, aunque no venga al caso.
4. Nombres en inglés en un archivo donde todo lo demás está en español (o al revés).
5. Comentarios que repiten la línea de abajo con otras palabras.

## El contexto manda

Un docstring largo en una función pública compleja está bien; validar entradas en un endpoint expuesto a internet es necesario, no "defensivo de más". La pregunta es si cada línea responde a una necesidad real de este código.
