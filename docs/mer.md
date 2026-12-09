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
    cometidos ||--o{ cometido_dias : "un porcentaje por dia"
    log_operaciones ||--o{ alertas : dispara
    usuarios |o--o{ alertas : atiende
    usuarios ||--o{ tokens_correo : "recibe enlaces"
    usuarios ||--o{ codigos_recuperacion : "tiene (MFA)"
    parametros |o--o{ parametros : "subniveles"
    usuarios |o--o{ parametros : "edita"

    persona {
        int id PK
        varchar rut UK "12345678-K, obligatorio"
        varchar nombre "NULL hasta que RRHH lo entrega"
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
        timestamptz email_verificado_en "NULL = sin login"
        timestamptz sesiones_desde "revoca tokens anteriores"
        varchar totp_secreto "MFA, cifrado AES-256-GCM"
        varchar totp_secreto_pendiente
        timestamptz totp_activo_desde
        bigint totp_ultimo_paso "anti-reuso del codigo"
        timestamptz creado_en
        timestamptz actualizado_en
    }

    tokens_correo {
        int id PK
        int usuario_id FK
        varchar tipo "invitacion o recuperacion"
        char hash UK "SHA-256 del token"
        varchar email
        int creado_por
        timestamptz creado_en
        timestamptz expira_en
        timestamptz usado_en
        int intentos
    }

    codigos_recuperacion {
        int id PK
        int usuario_id FK
        char hash "HMAC del codigo"
        timestamptz creado_en
        timestamptz usado_en
    }

    ejecuciones {
        int id PK
        int usuario_id FK "NULL en cargas previas"
        varchar archivo "nombre del archivo"
        int tamano_bytes
        char hash_sha256
        int total_filas
        estado_ejecucion estado "en_cola en_proceso terminada con_errores error cancelada"
        ambiente ambiente "produccion o qa"
        jsonb carga "filas mientras espera en la cola"
        timestamptz creada
        timestamptz iniciada "sale de la cola"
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
        bigint monto_clp "lo calcula RRHH"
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

    cometido_dias {
        int id PK
        int cometido_id FK
        date fecha "UK con cometido_id"
        numeric porcentaje
    }

    estados_proceso {
        bigint id PK
        int cometido_id FK
        estado_cometido etapa
        text detalle
        timestamptz creado_en
    }

    log_operaciones {
        bigint id PK
        int cometido_id FK
        varchar sistema "RRHH SSD TD5 FIRMADOR AUTOMATIZACION"
        varchar resultado "EXITOSO o ERROR"
        smallint intento
        text detalle
        int reporte_id FK "NULL = no informado"
        timestamptz creado_en
    }

    alertas {
        bigint id PK
        bigint operacion_id FK "obligatoria; el cometido es el de la operacion"
        varchar tipo "SALDO_NEGATIVO_TD5 o EXCEPCION_TECNICA"
        text mensaje
        timestamptz creada_en
        int atendida_por FK
        timestamptz atendida_en
    }

    reportes_diarios {
        int id PK
        date fecha "UK con ambiente"
        ambiente ambiente "produccion o qa"
        estado_reporte estado "PENDIENTE ENVIADO FALLIDO"
        int total_exitosas
        int total_errores
        timestamptz enviado_en
        varchar id_mensaje_proveedor
        text error_envio
        timestamptz creado_en
    }

    parametros {
        int id PK
        int padre_id FK "NULL = raiz"
        varchar nombre "se puede repetir entre hermanos"
        varchar valor
        varchar clave UK "solo los que usa el sistema"
        int actualizado_por FK
        timestamptz creado_en
        timestamptz actualizado_en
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
| `persona` | Tabla nueva (`rut` UK obligatorio y `nombre`, que lo pone RRHH). `usuarios.persona_id` reemplaza a `usuarios.rut` y `usuarios.nombre`; `cometidos.persona_id` reemplaza a `rut_funcionario` y `nombre_funcionario`. | Una persona puede ser funcionario, usuario o ambas: el RUT y el nombre se guardan una sola vez. Decidido el 2026-11-03 y detallado el 2026-11-15 (ver abajo). |
| `usuarios`, `tokens_correo`, `codigos_recuperacion` | Verificación de correo por invitación (`email_verificado_en`, enlaces de un solo uso con solo su hash), cierre de sesiones (`sesiones_desde`) y MFA TOTP (`totp_*`, códigos de recuperación con HMAC). | Seguridad del login (EP-04, 2026-11-16). Ningún token, clave ni código se guarda en claro. |
| `ambiente` en `ejecuciones` y `reportes_diarios` | Enum `produccion`/`qa`. `reportes_diarios.fecha` pasa a ser única junto con `ambiente`. Un cometido toma el ambiente de su carga (`ejecucion_id`). | Ambiente QA con sistemas simulados para la presentación: KPIs, reportes y búsquedas no mezclan los dos (2026-12-02). `cometidos.ambiente` existió como copia de `ejecuciones.ambiente` y se eliminó el 2026-12-08 (paso de 2FN a 3FN: era una dependencia transitiva). |
| `ejecuciones.estado`, `reportes_diarios.estado` | Pasan de texto libre a enum (`estado_ejecucion`, `estado_reporte`), con los mismos nombres y valores. | Integridad: la BD rechaza un estado fuera de la lista, como ya hacía con `cometidos.estado` (2026-12-09, migración `20261209120000_estados_enum`, que se detiene si encuentra un valor desconocido). |
| `ejecuciones` | Estados `en_cola` y `cancelada`, `carga` (las filas mientras espera) e `iniciada` (cuando sale de la cola). | Cola de cargas: varias planillas seguidas, procesadas de a una (2026-12-02). |
| `parametros` | Tabla nueva, en árbol. Las personas del Firmador y los destinatarios del reporte son subniveles de parámetros con `clave`. | Maestro de parámetros (2026-11-18), fuera del MER original. |
| `cometidos.numero_*` | Tres columnas, una por sistema: `numero_cometido_rrhh`, `numero_proceso_ssd` (UK) y `numero_expediente_firmador`. Salen del MER `numero_proceso` y `numero_documento_ssd`. | Los nombres anteriores se confundían: en la BD `numero_proceso` guarda el N° de Proceso de SSD (el que devuelve SSD al grabar y RRHH pide como "N° Proceso SSD"), no el número de cometido, y `numero_documento_ssd` era ese mismo número. Decidido el 2026-11-15. |

## Estado en la base de datos

- **Ya creadas** (PR #35): `roles`, `usuarios`, `ejecuciones`, `estados_proceso`, `log_operaciones`, `alertas` y `reportes_diarios`.
- **`persona` y `cometidos` según el MER** (migración `20261116120000_persona_y_cometidos_mer`, punto 2 del TODO): `persona` creada y poblada; `cometidos` con los renombres (`numero_cometido_rrhh`, `numero_proceso_ssd` UK, `numero_expediente_firmador`, `monto_clp`, `creado_en`) y las columnas nuevas; enum `estado_cometido` en `cometidos.estado` y `estados_proceso.etapa`. Las claves del script del RPA (`numeroProceso`, `numeroCometido`, `numeroExpediente`) no cambian.
- **`cometido_dias`** (migración `20261117120000_cometido_dias`, 2026-11-17): cada día del cometido con su porcentaje de viático (columnas Fecha Cometido N / Porc. Cometido N de la plantilla). `monto_clp` ya no viene de la planilla: lo calcula RRHH y llega con el resultado del RPA.
- **Columnas antiguas eliminadas** (migración B, `20261202120000_quitar_columnas_antiguas`, 2026-12-02): `usuarios.rut`, `usuarios.nombre`, `cometidos.origen`, `cometidos.rut`, `cometidos.solicitante` y `cometidos.porcentaje_cometido` (reemplazada por `cometido_dias`). La migración se detiene sin borrar nada si algún usuario con RUT quedó sin persona.
- **`log_operaciones` y `reportes_diarios`** (2026-11-18): con cada resultado de n8n se guarda una operación por sistema que alcanzó el cometido (RRHH, SSD, RRHH, Firmador; `EXITOSO` o el `ERROR` donde se cortó), enlazada al reporte del día de Chile (`PENDIENTE`, con sus totales). El correo es **semanal** (viernes 19:00 desde 2026-12-02, lunes a viernes de esa semana; antes, lunes 08:00 con la semana anterior) y marca esos días `ENVIADO`/`FALLIDO`; no hay correo diario, para ahorrar envíos de Resend. `alertas` sigue sin uso. **Desde 2026-12-08** (migración `20261208150000_alertas_por_operacion`, paso de 2FN a 3FN: `alertas.cometido_id` dependía de la operación): una fila que la automatización no informó (n8n caído o sin resultado para ese RUT) deja una operación `AUTOMATIZACION`/`ERROR`, y toda alerta cuelga de una operación: `alertas.cometido_id` se eliminó (el cometido se obtiene por `alertas → log_operaciones → cometidos`) y `operacion_id` es obligatoria, con `ON DELETE RESTRICT`. La migración se detiene si hay alertas sin operación o con un cometido distinto al de su operación.
- **`parametros`** (migración `20261118120000_parametros`, 2026-11-18): maestro de parámetros en árbol (`padre_id` → `parametros.id`, NULL = raíz; `nombre`, `valor`, `clave` UK solo para los que usa el sistema, `actualizado_por` → `usuarios`). Fuera del MER original.
- **Ambiente QA** (migración `20261202180000_ambiente_qa`) y **cola de cargas** (`20261202210000_cola_de_cargas`), 2026-12-02. **`cometidos.ambiente` eliminada** (`20261208120000_quitar_ambiente_cometidos`, 2026-12-08): era una dependencia transitiva (cometido → ejecución → ambiente); el backend filtra por `ejecucion.ambiente` (índice `ejecuciones_ambiente_idx`). La migración se detiene sin cambiar nada si algún cometido no coincide con su carga. Las personas del Firmador (`firmador.produccion`/`firmador.qa`, migración `20261202200000_firmador_parametros`) y los destinatarios del reporte son datos en `parametros`, no tablas.
- **Sin llenar todavía** (el RPA no entrega el dato): `saldo_td5_clp`, `firmado_en`, `min_rrhh`, `min_ssd` y `min_firma`. `min_total` es la duración de la ejecución dividida por sus filas.
- **`hash_sha256` y `tamano_bytes`**: falta decidir cómo se calculan. El backend recibe el JSON que arma el navegador, no el `.xlsx`.

## Tabla `persona`

Decidida el 2026-11-03; las reglas de abajo, el 2026-11-15. Creada en la migración A (2026-11-16, punto 2 del TODO).

Una persona puede ser funcionario, usuario del sistema o ambas cosas. Hoy su nombre y su RUT se repiten en `usuarios` (`rut`, `nombre`) y en cada cometido (`rut`, `solicitante`). Con `persona`:
- `usuarios.persona_id` FK UK (una persona tiene como máximo un usuario). `email`, la clave, el rol y la unidad se quedan en `usuarios`.
- `cometidos.persona_id` FK obligatorio.
- `roles` no se toca: es un catálogo y llega a la persona por `usuarios`. `ejecuciones.usuario_id` y `alertas.atendida_por` siguen apuntando a `usuarios`.
- La unidad no va en `persona`: la del cometido es la que tenía el funcionario en ese momento.

Reglas:
1. **`rut` obligatorio** con dígito verificador válido. **`nombre` puede ser NULL** mientras RRHH no lo entregue (cambio del 2026-11-16, ver punto 4).
2. **Superusuario del servidor**: el Administrador que se crea desde el `.env` (`ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`) no es una persona y queda con `persona_id` NULL. Es el único usuario sin persona: el mantenedor siempre crea usuarios con RUT y nombre. `GET /api/usuarios` lo muestra como "Administrador".
3. **Historial de ejemplo**: se eliminan los cometidos con `origen = 'ejemplo'` (no tienen RUT). Con eso `cometidos.ejecucion_id` pasa a obligatorio y `origen` sobra, porque todos vienen de n8n. Efectos: el dashboard queda solo con cometidos reales (el desglose por etapa venía del historial de ejemplo) y `seed.js` deja de sembrarlo. El mock de 3 cometidos del chatbot no depende de esta tabla.
4. **Sin nombre en la plantilla** (cambio del 2026-11-16, reemplaza la columna "Nombre" decidida el 2026-11-15): en RRHH basta el RUT para que aparezca el nombre del funcionario, y el nombre escrito a mano se reemplazaba igual por el de RRHH minutos después. Al subir: si el RUT existe se usa esa persona; si no, se crea solo con el RUT (`nombre` NULL) y la fila igual queda asociada a ella. Las pantallas muestran el RUT mientras no haya nombre.
5. **Nombre desde RRHH**: el nombre oficial es el de RRHH. El RPA lo lee (`#txtNombre`). Si la persona no tenía nombre o no coincide, se actualiza `persona.nombre` con el de RRHH y queda en `log_operaciones`. Hoy el RPA solo informa el nombre en las filas exitosas: una persona nueva cuya primera fila falla después de RRHH sigue sin nombre hasta su próximo cometido.
6. **Nombre histórico**: el cometido no guarda copia del nombre y muestra siempre el vigente de `persona`, también en los cometidos antiguos. No se guarda la ruta de la resolución PDF.
7. **API y frontend**: `GET /api/usuarios` sigue entregando `nombre` y `rut` (con un JOIN a `persona`), así el mantenedor no cambia. Igual para el chatbot y el dashboard.

Migración en dos pasos:
- **A** (`20261116120000_persona_y_cometidos_mer`): borrar el historial de ejemplo y los cometidos procesados contra legacy-mocks (anteriores al 2026-11-14 14:01 -03), crear `persona`, poblarla desde los cometidos de n8n agrupando por RUT (nombre de RRHH, el más reciente) y desde `usuarios` (salvo el superusuario), agregar y llenar `persona_id`, y marcar los `NOT NULL`. Las columnas antiguas siguen. Empieza con verificaciones: si hay un usuario sin RUT (aparte del superusuario), un cometido sin RUT o sin ningún nombre para su RUT, N° de Proceso SSD repetidos o estados fuera del enum, se detiene sin cambiar nada.
- **B** (`20261202120000_quitar_columnas_antiguas`, 2026-12-02): eliminar `usuarios.rut`, `usuarios.nombre`, `cometidos.rut`, `cometidos.solicitante`, `cometidos.origen` y `cometidos.porcentaje_cometido`. Verifica antes que ningún usuario con RUT haya quedado sin persona (`cometidos.persona_id` ya es `NOT NULL` desde la A).

Hacer un backup antes de A: borrar el historial de ejemplo no se puede deshacer.
