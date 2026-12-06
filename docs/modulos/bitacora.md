# Bitácora

**Estado:** 4.7.1 (esquema y backend) y 4.7.2 (interfaz) implementados técnicamente, con QA automatizado aprobado. El cierre formal del bloque 4.7 queda pendiente de validación en navegador.

## Requisitos confirmados

- La vista `/bitacora` está en el grupo **Reportes** de la barra lateral. La página y el enlace se incorporaron en el 4.7.2.
- La bitácora es diaria por piscicultura y se limita a **Rahue** (`RAHUE`), **PCC** (`PCC`) y **Santa Juana** (`SANTA_JUANA`), por código exacto, sin respaldo por nombre.
- El registro usa texto libre para cabaña/permanencia, turno tarde, turno noche y contenido de actividades: rutinas, tratamientos, vacunaciones, muestreos, fotoperiodo, ajustes operativos y observaciones generales.
- En una emergencia, la prioridad es poder consultar el personal asignado al **turno tarde**, al **turno noche** y a **cabaña / permanencia nocturna** para saber a quién contactar.
- De acuerdo con el [ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md), el registro de actividades diarias y del personal de turno no sustituye el registro de fallas, alarmas e incidencias en [`EventoOperacional`](eventos.md) ni la [toma rutinaria de parámetros de Santa Juana](parametros.md).

## 4.7.1 — Esquema y backend

- `BitacoraDiaria` es una fuente independiente de Reportes, Eventos y Parámetros. La [migración `20261206055252_add_bitacora_diaria`](../../prisma/migrations/20261206055252_add_bitacora_diaria/migration.sql) crea la tabla con clave única `(pisciculturaId, fecha)`, FK a `Piscicultura` con eliminación restringida e índice por fecha.
- La fecha es civil gregoriana (`YYYY-MM-DD`, años 0001–9999, incluidas las reglas de año bisiesto). El día predeterminado se calcula en `America/Santiago` al cambiar la medianoche local, sin corte de las 07:30. Para Prisma el `DATE` se representa a medianoche UTC, sin reinterpretarlo como hora local. El formato de presentación es `DD/MM/YYYY`.
- `getBitacoraDia(db, fecha?)` devuelve `{ fecha, hoySantiago, esHoy, centros }` en `RepeatableRead`. Ordena por `orden` y `nombre` ascendentes. Una piscicultura inactiva del alcance solo aparece si ya tiene registro para la fecha; se puede consultar, no editar.
- Cada centro (también `registro` en la respuesta de guardado) incluye `{ pisciculturaId, codigo, nombre, activa, id, cabana, tarde, noche, contenido, updatedAt, existeEnBd }`. Si no hay fila, `id`, los cuatro textos y `updatedAt` son `null`, y `existeEnBd` es `false`.

### Guardado parcial y revisión

`guardarBitacoraCentroAction(input)` autoriza con `requireAuthorizedUser()` antes de validar o cargar Prisma. El servicio `upsertBitacoraCentro(db, input, actorEmail)` vuelve a validar. La entrada estricta es `{ pisciculturaId, fecha, expectedUpdatedAt, patch }`:

- `pisciculturaId` es un UUID; `fecha` usa el calendario civil. `expectedUpdatedAt` debe ser `null` para una fila inexistente o la revisión exacta devuelta por el servidor, en ISO UTC con milisegundos (`.sssZ`).
- `patch` admite únicamente `cabana`, `tarde`, `noche` y `contenido`; requiere al menos uno distinto de `undefined`. Omitir un campo lo conserva; enviar `null` o texto vacío después de normalizar lo limpia. El texto convierte CRLF a LF, recorta los bordes y conserva los saltos internos. Rechaza controles distintos de LF y sustitutos Unicode aislados. Límites tras normalizar: 500 por campo de turno y 10 000 para contenido (longitud de cadena de JavaScript).
- La escritura en `ReadCommitted` estabiliza código y actividad del centro con `FOR SHARE` y bloquea la fila existente mediante `FOR UPDATE`. Comprueba la revisión antes de decidir si hubo cambios. Un alta vacía no crea fila; un guardado sin cambios no escribe, no avanza la revisión y no audita. Una edición efectiva avanza `updatedAt` al menos 1 ms respecto de la revisión anterior. No se reintenta un conflicto con una revisión no vista por el usuario.
- Cada alta o cambio efectivo guarda, en la misma transacción, una fila `Auditoria` del módulo `bitacora`, entidad `bitacora_diaria` e ID de la fila, con el correo de la sesión como actor. Un `CREATE` deja `antes` en `NULL` SQL; un `UPDATE` registra ambos snapshots. Los snapshots incluyen fecha civil, cuatro textos, ID del registro, ID de centro y revisión. Si la auditoría falla, tampoco se confirma la escritura.

El éxito devuelve `{ ok: true, changed, updatedAt, registro }`. Los fallos devuelven `{ ok: false, code, message, field? }`: `INVALID_INPUT`, `NOT_FOUND`, `FORBIDDEN_SCOPE`, `INACTIVE_CENTER`, `CONFLICT` o `UNAVAILABLE`. El conflicto abarca una revisión obsoleta y la colisión de dos altas. La acción solo revalida `/bitacora` después de un cambio confirmado; si la llamada a revalidación arroja un error capturable, agrega `advertencia: { code: "REVALIDATION_FAILED", rutas: ["/bitacora"], message }` sin perder el éxito ni pedir repetir el guardado.

### Validación del 4.7.1

- Matriz de QA con código de salida 0: lint, `tsc`, autenticación **253/253** (7 de Bitácora), base de datos **49/49** (5 de Bitácora), build aislado **16/16** y estado de migraciones con las **7 migraciones locales al día**.
- Base de datos: **20/20 conteos intactos**; ningún aviso de `pg` en Bitácora y dos fuera del módulo (Eventos y Rutina).
- No se probó una carrera real entre conexiones ni se realizó validación en navegador.

## 4.7.2 — Interfaz

- **Centros y campos.** La vista usa la lista y el orden del servidor, limitada a Rahue, PCC y Santa Juana. Un centro inactivo solo aparece si tiene registro para el día y todos sus campos son de solo lectura. Cada tarjeta pone el personal de emergencia antes de Actividades. Los campos de personal parten de una fila y Actividades de siete; crecen con el texto multilínea.
- **Fecha y navegación.** La vista muestra el día de la semana, `DD/MM/YYYY` y la etiqueta **Hoy** o **Histórico**. Se puede elegir una fecha, avanzar o retroceder un día dentro del rango civil o volver a **Hoy** en Santiago. Sin `fecha` o con `fecha` vacía se abre el día actual; una fecha inválida o repetida muestra un aviso y un enlace a **Hoy**. Antes de editar o refrescar, la vista fija el día en la URL para no cambiar el destino al cruzar la medianoche.
- **Formato.** La barra actúa solo sobre **Actividades**: Negrita (`**`), Viñeta (`- `) y Rojo (`[rojo]…[/rojo]`). Al enfocar el editor, los botones quedan a continuación en el orden de Tab; también se puede usar `Alt+F10`. Se conserva la selección al pasar a la barra. La vista previa admite marcas válidas anidadas, listas y saltos de línea. Las marcas inválidas se muestran como texto literal y no se interpreta HTML.
- **Copia.** **Copiar día** y **Copiar** en cada tarjeta toman el texto visible, incluidos los borradores sin guardar. La copia omite campos y centros sin contenido, quita las marcas válidas de negrita y rojo, y conserva las viñetas y los saltos. Cada centro comienza con `BITÁCORA — <Nombre> (<DD/MM/YYYY>)`; los campos de personal llevan el valor en la misma línea y Actividades comienza debajo de su rótulo. Los centros se separan con una línea `---` y una línea en blanco a cada lado. Solo se confirma la copia si el portapapeles la acepta; también se avisa si no hay contenido o si la copia falla. El bloque no incluye exportación a archivos ni una vista de historial de cambios.
- **Autoguardado y revisión.** Los cambios se guardan tras unos 800 ms sin editar el campo o al salir del editor (incluida su barra de formato). Los envíos son parciales y se serializan por centro con la última revisión confirmada; las ediciones hechas durante un envío se conservan. La navegación por fecha intenta guardar los pendientes y se detiene con un aviso en caso de fallo. Los errores permiten **Reintentar** de forma explícita; un conflicto pausa solo ese centro. **Recargar día** confirma el descarte, bloquea la edición del centro afectado y solo reemplaza el borrador tras una lectura nueva aceptada. Ante `REVALIDATION_FAILED`, el guardado ya confirmado no se reenvía: solo se actualiza la lectura, sin aplicar una revisión nueva a un borrador ni a una fila en edición.
- **Borradores e historial.** La vista conserva en memoria las colas, borradores y envíos en curso por fecha mientras se navega dentro de Bitácora; no usa almacenamiento persistente del navegador. Si quedan cambios, se advierte al recargar o cerrar el documento. Un salto de historial SPA hacia fuera de Bitácora que el navegador no permita interceptar puede perder los pendientes.

### QA automatizado del 4.7.2

- Todos los comandos finalizaron con **código de salida 0**: lint, `tsc`, autenticación **270/270** (16 pruebas nuevas de UI más una de página común), base de datos **49/49**, build aislado **17/17** y estado de migraciones con **7 aplicadas** y el esquema al día.
- Base de datos: **20/20 snapshots intactos**. Hubo dos avisos de `pg`, en Eventos y Rutina, y ninguno en Bitácora. El build aislado avisó que no había caché.
- No se realizó validación en navegador.

### Validación pendiente en navegador

1. Abrir `/bitacora` desde **Reportes**. Verificar Rahue, PCC y Santa Juana con datos de prueba y comprobar que los campos se autoexpanden al cargar y al escribir varias líneas.
2. En **Actividades**, seleccionar texto y aplicar **Negrita**, **Viñeta** y **Rojo** con puntero y teclado. Con Tab, comprobar que se puede entrar a la barra, aplicar formato sin perder la selección y seguir navegando.
3. Editar un campo, esperar unos 800 ms y comprobar el guardado. Editar de nuevo y mover el foco fuera del editor para verificar el guardado inmediato; comprobar que las ediciones rápidas se conservan.
4. Probar anterior, siguiente, selector de fecha y **Hoy**. Verificar el aviso y enlace de recuperación con una fecha inválida y con `fecha` repetida.
5. Abrir el mismo centro y día en dos pestañas. Guardar en la primera y editar en la segunda sin refrescar. Comprobar que el conflicto conserva el borrador; cancelar **Recargar día** para verificar que no se pierde y luego confirmar para cargar lo vigente.
6. Copiar un centro y el día con borradores visibles; pegar el resultado para verificar rótulos, viñetas, saltos y separador. Probar también un día vacío y la denegación del permiso del portapapeles.
7. Abrir `/auditoria` y filtrar por módulo `bitacora` y entidad `bitacora_diaria`. Verificar `CREATE` al crear un registro y `UPDATE` al modificarlo.
