---
name: design-patterns
description: Patrones de diseño y textos de interfaz genéricos generados por IA (degradados, todo en tarjetas, botones "Comenzar", mensajes vacíos) con criterios para el frontend de este repo (Alpine.js + CSS propio, sistema interno para el sector público). Referencia para revisar pantallas y textos de interfaz.
---

# Relleno en diseño e interfaz

El frontend es una herramienta de trabajo para funcionarios (cargar cometidos, ver su estado, revisar KPIs), no una página de marketing. El diseño tiene que ayudar a hacer la tarea rápido y sin errores.

## Visual

**Señales de diseño genérico:**
- Degradados morado/rosado/celeste como fondo; vidrio esmerilado (glassmorphism) y sombras grandes en todo.
- Figuras 3D flotando, partículas, ilustraciones de "personas felices con un notebook".
- Todo dentro de tarjetas, tarjetas dentro de tarjetas, todas del mismo tamaño aunque el contenido no lo sea.
- Todo centrado, incluidos párrafos largos y tablas.
- Espaciado idéntico entre todo: nada se agrupa visualmente.

**En este proyecto:**
- Colores sobrios con buen contraste (WCAG AA como mínimo): el estado de un cometido (procesado, con excepción, pendiente) tiene que distinguirse sin depender solo del color.
- Tablas para datos tabulares (cometidos, usuarios), no tarjetas.
- Texto alineado a la izquierda; centrar solo cosas cortas (un estado vacío, un título de login).
- **Sin logo, nombre ni correos `@mop.gob.cl` del MOP en páginas públicas**: Google Safe Browsing marcó el dominio como phishing por eso (ver CLAUDE.md).

## Textos de interfaz

**Genéricos:**
- Botones: "Comenzar", "Saber más", "Enviar", "Aceptar" cuando no queda claro qué pasa al hacer clic.
- Títulos de marketing: "Potencia tu gestión", "Transforma tu flujo de trabajo", "Una experiencia fluida".
- Estados vacíos: "No hay nada aquí", "¡Ups! Algo salió mal".

**Mejor:**
- El botón dice la acción: "Subir planilla", "Validar cometidos", "Desactivar usuario".
- El estado vacío explica por qué está vacío y qué hacer: "Aún no hay cargas. Descarga la plantilla y sube la primera planilla".
- Los errores de validación dicen qué fila y qué columna fallan, y cómo arreglarlo: "Fila 4, RUT: el dígito verificador no corresponde".
- **Excepción por seguridad**: en el login y en la recuperación de cuenta, el mensaje no revela si el correo existe ni detalla las reglas que falló ("Correo o contraseña incorrectos"). Ese mensaje genérico es intencional, no relleno.
- Tono formal y directo, en español de Chile, sin exclamaciones ni emojis.

## Componentes

- **Botones**: uno principal por pantalla; el resto, secundarios. Área de clic de 44×44 px como mínimo.
- **Íconos**: solo si aclaran (descargar, alerta) y siempre con texto o `aria-label`; un solo set de íconos.
- **Formularios**: etiquetas visibles fuera del campo (no solo placeholder), errores junto al campo, campos agrupados por tema.
- **Modales**: para confirmar acciones destructivas o irreversibles, no para todo.

## Animación

- Transiciones cortas (menos de 300 ms) para indicar un cambio de estado, no para decorar.
- Nada de aparecer al hacer scroll, parallax ni rebotes.
- Respetar `prefers-reduced-motion`.

## Trampas propias del stack

- **Alpine y atributos booleanos**: `:disabled="loading || error"` con `error = ""` deja el atributo puesto; usar `!!error` (ver CLAUDE.md, pasó en producción).
- **Sin build step ni framework de CSS**: los estilos son propios (`frontend/shared/css/`) y los archivos no llevan hash, por eso nginx manda `Cache-Control: no-cache` (ver CLAUDE.md). Reusar las clases de `base.css` antes de crear nuevas, y no agregar librerías de UI pesadas para un detalle visual.

## Revisión rápida de una pantalla

- [ ] ¿Se entiende en 5 segundos qué se puede hacer aquí?
- [ ] ¿Cada botón dice lo que hace?
- [ ] ¿Los errores dicen qué falló y cómo arreglarlo (salvo en login)?
- [ ] ¿Se distingue el estado sin depender del color?
- [ ] ¿Funciona con teclado y en pantalla angosta?
- [ ] ¿Hay algo decorativo que se pueda sacar sin perder nada?
