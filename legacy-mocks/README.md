# legacy-mocks: sistemas simulados del ambiente QA

Copias simplificadas de RRHH, SSD y Firmador para correr la automatización **sin VPN y sin tocar los sistemas reales**. Se usan en el ambiente QA (workflow `Subir cometidos QA` de n8n): el script del RPA es **el mismo** de producción ([n8n-workflows/scripts/cometido-completo.js](../n8n-workflows/scripts/cometido-completo.js)), solo cambian `RRHH_URL`, `SSD_URL` y `FIRMADOR_URL`.

Volvieron el 2026-12-02 para la presentación (el MOP está en cierre de mes y no se pueden hacer cometidos reales). Los mocks anteriores (eliminados el 2026-11-14, PR #43) seguían otro recorrido del script y no se reaprovecharon.

## Rutas

| Sistema | URL interna | Páginas |
|---|---|---|
| RRHH | `http://legacy-mocks/rrhh` | login → `/Menu/Inicio` → `/Viatico/FormCreaViatico` → `/Viatico/ConsultaDatosFuncionario` |
| SSD | `http://legacy-mocks/ssd` | login → `frameset_op.asp` (`frmMenu` + `frmMain`) → `Salida_no_Respuesta.asp` y la ventana `seleccion_origenes_destinos.asp` |
| Firmador | `http://legacy-mocks/firmador` | login → `/Base/inicio` → `/Flujo/Creacion_Flujo` |

Solo se llega por la red interna de Docker (n8n y el Chromium del monitor) y por `127.0.0.1:8090` en el servidor. **No van en el Tunnel de Cloudflare.** No llevan logo ni marca del MOP (ver "Marca del MOP" en CLAUDE.md) y todas las páginas muestran la franja "AMBIENTE DE PRUEBAS".

## Qué imitan

Los mismos `id`, nombres de campo, modales (`.modal.show`), alertas nativas y popups que usa el script en los sistemas reales: si el script cambia un selector, hay que cambiarlo aquí también y probar (ver abajo).

- **RRHH**: cualquier RUT válido existe, con un nombre ficticio fijo calculado de sus dígitos. **11.111.111-1 no existe** (para mostrar una fila con excepción). Opciones de movilización, regiones, atribuciones y TD5 = las de la planilla. La línea presupuestaria se arma por mes, avisa si la suma de días supera el total y calcula el monto con un valor diario ficticio (66.751 al 100%). "Imprimir" descarga un PDF de una página marcado "DOCUMENTO DE PRUEBA".
- **SSD**: perfil Oficina de Partes, formulario de Crear Nuevos Documentos y ventana de selección de unidades (ficticias). Grabar responde con el `alert` "El Numero de Proceso es: N".
- **Firmador**: busca el documento SSD por N° de Proceso, cargador de archivos (solo muestra el nombre), buscador de responsables tipo selectize con personas ficticias (con nombres parecidos a propósito; cualquier otro nombre de dos o más palabras aparece tal cual, para las personas que se agreguen en Parámetros › Firmador (QA)) y popup "Creación de flujo Correcto, Expediente NRO. #N".

Usuarios y claves: cualquiera no vacío.

Los números (cometido, proceso, expediente) tienen 9 dígitos y salen de la hora, así no se repiten aunque se borre el navegador (`cometidos.numero_proceso_ssd` es UNIQUE). Los documentos de SSD y los expedientes de Firmador quedan en el `localStorage` del navegador; `http://legacy-mocks/` tiene un botón para borrarlos.

## Catálogo

`rrhh/catalogo.js` se genera desde `backend/data/catalogos.json`; no editarlo a mano:

```bash
node scripts/qa/generar-catalogo-mocks.js          # regenerar
node scripts/qa/generar-catalogo-mocks.js --check  # lo corre la CI
```

## Probar

```bash
docker compose up -d legacy-mocks     # http://localhost:8090
```

La prueba de punta a punta es subir una planilla con el switch en QA (ver [docs/e2e.md](../docs/e2e.md)).
