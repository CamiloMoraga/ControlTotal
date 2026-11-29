# Eventos operacionales

**Estado:** Bloque 4.3 **completado**, con validación manual de `/eventos` en navegador confirmada por el usuario. El Bloque 4.2 de administración de catálogos también está completado.

## Requisitos confirmados

- Los eventos corresponden a **todas las pisciculturas**, incluida Santa Juana. Pueden representar fallas, alarmas y otras incidencias.
- Un evento puede relacionarse con un parámetro como oxígeno o temperatura. La combinación `parametroId` + `valor` se guarda en el evento y **no crea ni modifica** registros de `MedicionParametro`; véase [separación de flujos](../decisiones/0001-separacion-flujos-operacionales.md).
- Los eventos tienen inicio, fin opcional, personal, ocurrencias y clasificaciones. Pueden permanecer abiertos durante más de un turno.
- Cada evento debe conservarse independientemente de las ventanas de los reportes: puede aparecer en más de una sin duplicarse.

## Correspondencia con Prisma

El [esquema](../../prisma/schema.prisma) define `EventoOperacional` con `pisciculturaId`, `inicio`, `fin?`, `personal?`, `observacion?`, `ocurrencias`, `tipo?`, referencias opcionales a catálogos, `parametroId?`, `valor?` y `reporteOrigenId?`. `EventoEstanque` guarda las etiquetas de estanque. `fin = null` representa un evento abierto; si existe, debe ser posterior al inicio. `reporteOrigenId` no se modifica desde Eventos ni determina la vida del evento o sus ventanas de aparición.

La [migración `20261128120000_evento_operacional_integridad`](../../prisma/migrations/20261128120000_evento_operacional_integridad/migration.sql) refuerza la integridad en PostgreSQL:

- Agrega `observacion` como `TEXT` que admite `NULL` en `evento_operacional`.
- Agrega dos `CHECK`: `ocurrencias >= 1` y `submotivo_id IS NULL OR motivo_id IS NOT NULL`.
- Agrega `UNIQUE (id, motivo_id)` en `submotivo_evento` como destino de la FK compuesta. La FK individual de submotivo se reemplaza por `(submotivo_id, motivo_id) → submotivo_evento (id, motivo_id)` con `MATCH SIMPLE`, `ON DELETE RESTRICT` y `ON UPDATE RESTRICT`. Junto al segundo `CHECK`, impide asociar un submotivo sin motivo o con un motivo al que no pertenece, y reasignar un submotivo referenciado.

## Interfaz de Eventos

- `/eventos` ofrece filtros por piscicultura, estado y ventana temporal, con paginación en el servidor y detalle individual. Los filtros y la vista se conservan en la URL: `vista=tarjetas` o `vista=tabla`. Si se omite `vista`, se muestran tarjetas; los enlaces del módulo escriben la vista explícitamente.
- El modal de alta y edición organiza el formulario en cuatro secciones: **Identificación y tiempo**, **Parámetro y ubicación**, **Clasificación y registro** y **Observación**. El tipo se elige con un control segmentado (`Alarma`, `Falla`, `Incidencia`). El botón **Ahora** usa la hora de Santiago (`America/Santiago`); inicio y fin tienen controles de offset plegables. Los estanques se agregan o quitan como chips.
- El cierre solicita un fin; la reapertura pide confirmación y elimina el fin registrado. La eliminación tiene una confirmación propia que advierte que es permanente.

## Contrato del backend

- La ruta y cada Server Action comprueban el acceso con `requireAuthorizedUser()`.
- Crear y editar reciben el formulario completo. Requieren `pisciculturaId`, `inicio` y `tipo` (`Alarma`, `Falla` o `Incidencia`); los históricos pueden tener `tipo = null`. `ocurrencias` admite enteros de `1` a `2147483647` y vale `1` si se omite. Las referencias usan UUID.
- Las fechas se reciben como `AAAA-MM-DDTHH:mm`, con segundos y hasta tres decimales opcionales. Sin offset se interpretan en `America/Santiago`; las horas inexistentes o ambiguas se rechazan y se pide offset explícito. También se acepta `Z` o un offset `±HH:mm`. El fin vacío en el formulario de alta o edición significa que el evento queda abierto. Cerrar exige un fin e impide cerrar un evento ya cerrado; reabrir impide reabrir un evento abierto.
- `personal`, `observacion` y `valor` se recortan, quedan en `null` si están vacíos y admiten hasta 200, 2000 y 120 unidades UTF-16, respectivamente. Un valor no vacío requiere un parámetro y no crea una medición rutinaria. Se reciben hasta 50 entradas `estanques`, cada una de hasta 80 unidades UTF-16 tras normalizar. Se ignoran las vacías y se deduplican sin distinguir mayúsculas, con orden estable. En edición, las etiquetas históricas que conservan la misma identidad normalizada mantienen su texto exacto.
- Solo las referencias nuevas deben estar activas. Si cambia el motivo o el submotivo y queda un submotivo, se valida su pertenencia al motivo. Un motivo inactivo ya asociado puede conservarse al elegir otro submotivo activo que le pertenezca, sin reactivarlo.
- Las consultas históricas incluyen nombres de referencias inactivas. La ventana es semiabierta: `inicio < hasta AND (fin IS NULL OR fin > desde)`; al omitir un extremo no se aplica su condición. El listado admite filtros por piscicultura y `estado`: `todos` por omisión, `abierto` si `fin` es nulo y `finalizado` si no lo es. El estado se combina con la ventana. El orden es `inicio DESC, id DESC`, con páginas de hasta 100 filas (25 por defecto, páginas 1 a 10000). El total conserva todos los coincidentes; si se supera el límite de navegación, la interfaz pide afinar los filtros. El listado, el detalle solicitado y los catálogos necesarios se leen en una sola transacción con `RepeatableRead`.
- `CREATE`, `UPDATE`, `CLOSE`, `REOPEN` y `DELETE` registran actor y los snapshots que correspondan en `Auditoria`, en la misma transacción del cambio. Una edición sin cambios no se escribe ni se audita.

Editar, cerrar, reabrir y eliminar requieren la revisión `expectedUpdatedAt` en ISO UTC con milisegundos; el alta no la requiere. Se valida contra el evento bloqueado antes de modificarlo. Ante un conflicto se conserva el borrador, donde lo haya, y se debe consultar la versión actual y abrir un formulario o una confirmación nuevos. Actualizar la lectura no sustituye la revisión ni reenvía la acción. Una recarga completa del navegador inicia una sesión de edición nueva, sin restaurar el borrador anterior.

Al editar, inicio y fin sin cambios conservan el instante original, incluidas las horas repetidas de `America/Santiago` y los milisegundos. Si se cambia la hora, se puede indicar un offset explícito, sin arrastrar el anterior. Editar admite modificar el fin; las acciones dedicadas de cierre y reapertura registran `CLOSE` y `REOPEN`, respectivamente.

Eliminar requiere confirmación en `/eventos`, el ID y la revisión del evento. Si esa revisión cambió o el evento ya no existe, no se escribe. La eliminación física es irreversible desde la aplicación: PostgreSQL elimina en cascada solo los estanques asociados, sin eliminar el reporte de origen ni los catálogos referenciados. En la misma transacción se registra `DELETE` con el snapshot anterior, los estanques ordenados y `despues` en SQL `NULL`; si falla la auditoría, se revierten el borrado y la cascada. El snapshot deja constancia del cambio, pero no es un respaldo para restaurar el evento.

## Validación del cierre

- **Validación manual:** el usuario confirmó la validación de Eventos en navegador. Se registra su confirmación, no una ejecución manual de esta actualización documental.
- **QA técnico histórico del cierre 4.3.4:** se reportaron **116/116 pruebas aprobadas** (94/94 de autenticación y 22/22 de base de datos), con los mismos conteos en las 19 tablas tras el rollback. También se reportaron lint, `tsc --noEmit` y build Webpack exitosos, y 6 migraciones al día según `prisma:migrate:status`. Estas verificaciones no se reejecutaron para actualizar la documentación.
- **Antecedente de 4.3.2:** se reportaron 82/82 pruebas de autenticación y 19/19 de base de datos, lint y `tsc` con código 0, build Webpack en una copia temporal con autenticación sintética y 6 migraciones al día. En ese bloque el rechazo de revisiones obsoletas se verificó con operaciones secuenciales, no con una carrera entre dos conexiones.

## Catálogos

`CategoriaEvento`, `CondicionEvento`, `AreaOperacional`, `MotivoEvento` y `SubmotivoEvento` clasifican eventos. `SubmotivoEvento` pertenece a un `MotivoEvento`. El Bloque 4.2 completó su administración en Configuración. Véanse las [notas técnicas existentes](../event-catalogs.md) y el [roadmap](../planificacion/roadmap.md).

El servicio valida la pertenencia del submotivo al motivo; véanse también las restricciones en [Correspondencia con Prisma](#correspondencia-con-prisma).
