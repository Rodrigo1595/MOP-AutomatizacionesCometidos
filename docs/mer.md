# Modelo entidad-relación (EP-04)

Fuente versionada del MER. GitHub dibuja el diagrama; para editarlo se cambia este bloque
(o se pega en https://mermaid.live). El esquema real de la BD está en
[`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma): si cambia uno, se actualiza el otro.

```mermaid
erDiagram
    roles ||--o{ usuarios : asigna
    persona |o--o| usuarios : "es usuario"
    persona ||--o{ cometidos : "es funcionario en"
    usuarios |o--o{ ejecuciones : sube
    ejecuciones |o--o{ cometidos : contiene
    cometidos ||--o{ estados_proceso : "registra historial"
    cometidos ||--o{ log_operaciones : genera
    reportes_diarios |o--o{ log_operaciones : incluye
    cometidos ||--o{ alertas : origina
    log_operaciones |o--o{ alertas : dispara
    usuarios |o--o{ alertas : atiende

    persona {
        int id PK
        varchar rut UK "12345678-K, obligatorio"
        varchar nombre "obligatorio"
        timestamptz creado_en
        timestamptz actualizado_en
    }

    roles {
        int id PK
        varchar nombre UK
        varchar descripcion
    }

    usuarios {
        int id PK
        int rol_id FK
        int persona_id FK "UK, NULL solo el superusuario del .env"
        varchar email UK "unico, en minusculas"
        varchar unidad
        varchar password_hash "bcryptjs"
        boolean activo
        smallint intentos_fallidos
        timestamptz bloqueado_hasta
        timestamptz ultimo_acceso
        timestamptz creado_en
        timestamptz actualizado_en
    }

    ejecuciones {
        int id PK
        int usuario_id FK "NULL en cargas previas"
        varchar archivo "nombre del archivo"
        int tamano_bytes
        char hash_sha256
        int total_filas
        varchar estado "en_proceso terminada con_errores error"
        timestamptz creada
        timestamptz terminada
        int duracion_ms
        text error
    }

    cometidos {
        int id PK
        int ejecucion_id FK
        int numero_fila "UK con ejecucion_id"
        int persona_id FK "funcionario"
        varchar unidad
        varchar destino
        date fecha_inicio
        date fecha_termino
        int dias_cometido
        text considerando
        bigint monto_clp
        numeric porcentaje_cometido
        varchar imputacion_td5
        bigint saldo_td5_clp "puede ser negativo"
        varchar numero_cometido_rrhh "N° de Cometido de RRHH"
        varchar numero_proceso_ssd UK "N° de Proceso de SSD"
        varchar numero_expediente_firmador "N° de expediente del Firmador"
        estado_cometido estado "ultima etapa"
        text excepcion
        real min_rrhh
        real min_ssd
        real min_firma
        real min_total
        timestamptz firmado_en
        timestamptz creado_en
        timestamptz actualizado_en
    }

    estados_proceso {
        bigint id PK
        int cometido_id FK
        estado_cometido etapa "texto hasta crear el enum"
        text detalle
        timestamptz creado_en
    }

    log_operaciones {
        bigint id PK
        int cometido_id FK
        varchar sistema "RRHH SSD TD5 FIRMADOR"
        varchar resultado "EXITOSO o ERROR"
        smallint intento
        text detalle
        int reporte_id FK "NULL = no informado"
        timestamptz creado_en
    }

    alertas {
        bigint id PK
        int cometido_id FK
        bigint operacion_id FK
        varchar tipo "SALDO_NEGATIVO_TD5 o EXCEPCION_TECNICA"
        text mensaje
        timestamptz creada_en
        int atendida_por FK
        timestamptz atendida_en
    }

    reportes_diarios {
        int id PK
        date fecha UK "un reporte por dia"
        varchar estado "PENDIENTE ENVIADO FALLIDO"
        int total_exitosas
        int total_errores
        timestamptz enviado_en
        varchar id_mensaje_proveedor
        text error_envio
        timestamptz creado_en
    }
```

## Cambios respecto a la primera versión del MER

| Tabla | Cambio | Motivo |
|---|---|---|
| `cargas` → `ejecuciones` | Se unificó en la tabla `ejecuciones`, que ya existía con una fila por archivo subido. `nombre_archivo` es `archivo` y `creada_en` es `creada`. Se agregan `estado`, `terminada`, `duracion_ms` y `error`. | Evitar dos tablas 1:1. Las columnas nuevas las usan la pantalla de subida, `GET /api/ejecuciones/:id` y el callback de n8n. PR #35. |
| `ejecuciones.usuario_id` | Opcional. | Las cargas anteriores al cambio no guardaban quién subió el archivo. |
| `usuarios` | Se agrega `unidad`. | La usa el mantenedor de usuarios. |
| `cometidos.carga_id` → `ejecucion_id` | Obligatorio. | Todo cometido viene de una carga: el historial de ejemplo se elimina (2026-11-15). |
| `cometidos` | Se agregan `unidad`, `excepcion` y `min_rrhh`/`min_ssd`/`min_firma`/`min_total`. | Ya existen en la BD y los usan el dashboard de KPIs, el chatbot y el RPA. |
| `persona` | Tabla nueva (`rut` UK y `nombre`, ambos obligatorios). `usuarios.persona_id` reemplaza a `usuarios.rut` y `usuarios.nombre`; `cometidos.persona_id` reemplaza a `rut_funcionario` y `nombre_funcionario`. | Una persona puede ser funcionario, usuario o ambas: el RUT y el nombre se guardan una sola vez. Decidido el 2026-11-03 y detallado el 2026-11-15 (ver abajo). |
| `cometidos.numero_*` | Tres columnas, una por sistema: `numero_cometido_rrhh`, `numero_proceso_ssd` (UK) y `numero_expediente_firmador`. Salen del MER `numero_proceso` y `numero_documento_ssd`. | Los nombres anteriores se confundían: en la BD `numero_proceso` guarda el N° de Proceso de SSD (el que devuelve SSD al grabar y RRHH pide como "N° Proceso SSD"), no el número de cometido, y `numero_documento_ssd` era ese mismo número. Decidido el 2026-11-15. |

## Estado en la base de datos

- **Ya creadas** (PR #35): `roles`, `usuarios`, `ejecuciones`, `estados_proceso`, `log_operaciones`, `alertas` y `reportes_diarios`.
- **`cometidos`**: la BD todavía tiene la versión anterior. Tiene `origen`, `rut`, `solicitante`, `monto`, `fecha` y `estado` como texto, y le faltan `numero_fila`, `destino`, `fecha_inicio`, `fecha_termino`, `dias_cometido`, `considerando`, `porcentaje_cometido`, `imputacion_td5`, `saldo_td5_clp`, `firmado_en`, `creado_en` y `actualizado_en`. Se ajusta en el punto 2 del TODO, con una propuesta antes de migrar y renombres con `RENAME COLUMN`.
- **Números de cada sistema en `cometidos`**: hoy se llaman `numero_cometido` (RRHH), `numero_proceso` (SSD) y `numero_expediente` (Firmador). Se renombran con `RENAME COLUMN` a `numero_cometido_rrhh`, `numero_proceso_ssd` y `numero_expediente_firmador`. El cambio alcanza a `backend/src/models/cometido.model.js` (chatbot y detalle de la ejecución) y a la tabla de resultados de `frontend/features/xls-upload/index.html`; las claves del script del RPA (`numeroProceso`, `numeroCometido`, `numeroExpediente`) no cambian. Antes del `UNIQUE` en `numero_proceso_ssd`, revisar que no haya valores repetidos en los cometidos existentes.
- **Enum `estado_cometido`**: no existe todavía. `cometidos.estado` y `estados_proceso.etapa` son texto. Valores en uso: `en_proceso`, `en_revision`, `en_firma`, `firmado`, `rechazado` y `excepcion`.
- **`hash_sha256` y `tamano_bytes`**: falta decidir cómo se calculan. El backend recibe el JSON que arma el navegador, no el `.xlsx`.

## Tabla `persona` (decidida, sin migrar)

Decidida el 2026-11-03; las reglas de abajo, el 2026-11-15. Todavía no está en la BD. Se hace junto con el ajuste de `cometidos` (punto 2 del TODO).

Una persona puede ser funcionario, usuario del sistema o ambas cosas. Hoy su nombre y su RUT se repiten en `usuarios` (`rut`, `nombre`) y en cada cometido (`rut`, `solicitante`). Con `persona`:
- `usuarios.persona_id` FK UK (una persona tiene como máximo un usuario). `email`, la clave, el rol y la unidad se quedan en `usuarios`.
- `cometidos.persona_id` FK obligatorio.
- `roles` no se toca: es un catálogo y llega a la persona por `usuarios`. `ejecuciones.usuario_id` y `alertas.atendida_por` siguen apuntando a `usuarios`.
- La unidad no va en `persona`: la del cometido es la que tenía el funcionario en ese momento.

Reglas:
1. **`rut` y `nombre` obligatorios.** `rut` con dígito verificador válido.
2. **Superusuario del servidor**: el Administrador que se crea desde el `.env` (`ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`) no es una persona y queda con `persona_id` NULL. Es el único usuario sin persona: el mantenedor siempre crea usuarios con RUT y nombre. `GET /api/usuarios` lo muestra como "Administrador".
3. **Historial de ejemplo**: se eliminan los cometidos con `origen = 'ejemplo'` (no tienen RUT). Con eso `cometidos.ejecucion_id` pasa a obligatorio y `origen` sobra, porque todos vienen de n8n. Efectos: el dashboard queda solo con cometidos reales (el desglose por etapa venía del historial de ejemplo) y `seed.js` deja de sembrarlo. El mock de 3 cometidos del chatbot no depende de esta tabla.
4. **Nombre en la plantilla**: se agrega la columna "Nombre" a `plantilla-cometidos.xlsx` (generador `scripts/plantilla/generar_plantilla.py` y `validar-cometidos.js`, con la misma lista permitida de caracteres que el resto). Al subir: si el RUT existe se usa esa persona; si no, se crea con el RUT y el nombre de la plantilla. Así una fila que falla antes de llegar a RRHH igual queda asociada a una persona. Coordinar con Roberto (EP-01/EP-02).
5. **Nombre distinto en RRHH**: el nombre oficial es el de RRHH. El RPA lo lee (`#txtNombre`). Si no coincide con el de la persona, se actualiza `persona.nombre` con el de RRHH y el cambio queda en `log_operaciones`.
6. **Nombre histórico**: el cometido no guarda copia del nombre y muestra siempre el vigente de `persona`, también en los cometidos antiguos. No se guarda la ruta de la resolución PDF.
7. **API y frontend**: `GET /api/usuarios` sigue entregando `nombre` y `rut` (con un JOIN a `persona`), así el mantenedor no cambia. Igual para el chatbot y el dashboard.

Migración en dos pasos:
- **A**: borrar el historial de ejemplo, crear `persona`, poblarla desde `usuarios` (salvo el superusuario) y desde los cometidos de n8n agrupando por RUT, agregar y llenar `persona_id`, y marcar los `NOT NULL`. Las columnas antiguas siguen.
- **B** (otro PR, después de verificar en producción que ningún usuario ni cometido quedó sin persona): eliminar `usuarios.rut`, `usuarios.nombre`, `cometidos.rut`, `cometidos.solicitante` y `cometidos.origen`.

Hacer un backup antes de A: borrar el historial de ejemplo no se puede deshacer.
