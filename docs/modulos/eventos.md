# Eventos operacionales

**Estado:** el Bloque 4.3.1 incorpora el backend de registro y consulta. `/eventos` todavía muestra un estado vacío; el formulario y la validación manual de su interfaz quedan pendientes. El Bloque 4.2 de administración de catálogos está completado.

## Requisitos confirmados

- Los eventos corresponden a **todas las pisciculturas**, incluida Santa Juana. Pueden representar fallas, alarmas y otras incidencias.
- Un evento puede relacionarse con un parámetro como oxígeno o temperatura. Su valor asociado **no se convierte automáticamente en una medición rutinaria**; véase [separación de flujos](../decisiones/0001-separacion-flujos-operacionales.md).
- Los eventos tienen inicio, fin opcional, personal, ocurrencias y clasificaciones. Pueden permanecer abiertos durante más de un turno.
- Cada evento debe conservarse independientemente de las ventanas de los reportes: puede aparecer en más de una sin duplicarse.

## Correspondencia con Prisma

El [esquema](../../prisma/schema.prisma) define `EventoOperacional` con `pisciculturaId`, `inicio`, `fin?`, `personal?`, `observacion?`, `ocurrencias`, `tipo?`, referencias opcionales a catálogos, `parametroId?`, `valor?` y `reporteOrigenId?`. `EventoEstanque` guarda las etiquetas de estanque. `fin = null` representa un evento abierto; si existe, debe ser posterior al inicio. `reporteOrigenId` no se modifica desde Eventos ni determina la vida del evento o sus ventanas de aparición.

## Contrato del backend

- Crear y editar reciben el formulario completo. Requieren `pisciculturaId`, `inicio` y `tipo` (`Alarma`, `Falla` o `Incidencia`); los históricos pueden tener `tipo = null`. `ocurrencias` admite enteros de `1` a `2147483647` y vale `1` si se omite. Las referencias usan UUID.
- Las fechas se reciben como `AAAA-MM-DDTHH:mm`, con segundos y hasta tres decimales opcionales. Sin offset se interpretan en `America/Santiago`; las horas inexistentes o ambiguas se rechazan y se pide offset explícito. También se acepta `Z` o un offset `±HH:mm`. El fin vacío en el formulario de alta o edición significa que el evento queda abierto. Cerrar exige un fin e impide cerrar un evento ya cerrado; reabrir impide reabrir un evento abierto.
- `personal`, `observacion` y `valor` se recortan, quedan en `null` si están vacíos y admiten hasta 200, 2000 y 120 unidades UTF-16, respectivamente. Un valor no vacío requiere un parámetro y no crea una medición rutinaria. Se reciben hasta 50 entradas `estanques`, cada una de hasta 80 unidades UTF-16 tras normalizar. Se ignoran las vacías y se deduplican sin distinguir mayúsculas, con orden estable. En edición, las etiquetas históricas que conservan la misma identidad normalizada mantienen su texto exacto.
- Solo las referencias nuevas deben estar activas. Si cambia el motivo o el submotivo y queda un submotivo, se valida su pertenencia al motivo. Un motivo inactivo ya asociado puede conservarse al elegir otro submotivo activo que le pertenezca, sin reactivarlo.
- Las consultas históricas incluyen nombres de referencias inactivas. La ventana es semiabierta: `inicio < hasta AND (fin IS NULL OR fin > desde)`; al omitir un extremo no se aplica su condición. El listado admite filtros por piscicultura y `estado`: `todos` por omisión, `abierto` si `fin` es nulo y `finalizado` si no lo es. El estado se combina con la ventana. El orden es `inicio DESC, id DESC`, con páginas de hasta 100 filas (25 por defecto, páginas 1 a 10000). Los catálogos activos para la captura se consultan aparte.
- `CREATE`, `UPDATE`, `CLOSE` y `REOPEN` registran actor y snapshots en la misma transacción del cambio. Una edición sin cambios no se escribe ni se audita.

**Riesgo para 4.3.2:** las escrituras del mismo evento se serializan, pero 4.3.1 no detecta formularios obsoletos. La última edición válida puede sobrescribir datos más recientes.

## Catálogos

`CategoriaEvento`, `CondicionEvento`, `AreaOperacional`, `MotivoEvento` y `SubmotivoEvento` clasifican eventos. `SubmotivoEvento` pertenece a un `MotivoEvento`. El Bloque 4.2 completó su administración en Configuración. Véanse las [notas técnicas existentes](../event-catalogs.md) y el [roadmap](../planificacion/roadmap.md).

El servicio valida la pertenencia y la migración `20261128120000_evento_operacional_integridad` la refuerza con una clave foránea compuesta y un `CHECK` que exige motivo si hay submotivo.
