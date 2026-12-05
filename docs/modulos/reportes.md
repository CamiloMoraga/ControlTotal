# Reporte

El bloque 4.5 define un solo módulo, **Reporte**, en `/reportes`. Consolida la jornada de las seis pisciculturas elegibles que se indican abajo. La cabecera y el detalle se almacenan en `ReporteUnificado` y `ReporteUnificadoPiscicultura` del [esquema Prisma](../../prisma/schema.prisma). Las tablas `reporte_diario` y `reporte_diario_piscicultura` se conservan y no se usan en este flujo. El 4.5.1 cubre contrato y backend; el 4.5.2, interfaz y exportaciones; el 4.5.3, alcance de la lectura consolidada y ajustes de presentación.

## Ventana del reporte

- `fechaEmision` identifica el **día civil de cierre**, `YYYY-MM-DD`. Antes de las 07:30 se propone hoy; desde las 07:30, mañana. Ambos se calculan en `America/Santiago`.
- Por defecto, comienza a las 07:30 del día anterior y termina a las 07:30 del día de emisión. Ambos horarios se pueden editar con precisión de minuto (`HH:mm`) sin cambiar las fechas de los extremos.
- Se rechazan fechas inválidas, horas ambiguas o inexistentes por cambios de hora y ventanas cuyo fin no sea posterior al inicio. No se pide ni admite un offset explícito en estos horarios. `DATE` y `TIME` almacenan la fecha y las horas civiles; los instantes de consulta se calculan en Santiago.

## Responsables y cobertura

- Tres posiciones opcionales, en este orden: **Resp. 1: tarde**, **Resp. 2: noche**, **Resp. 3: encargado**. Nómina de selección, en orden: Camilo Moraga, Jairo Rain, Paola Jara L., Luciano Gonzales, Nicolás Carvajal Guzmán.
- Los huecos no desplazan responsables. Se envían tres cadenas (cadena vacía para huecos); el servidor recorta cada nombre y rechaza los nombres que no pertenezcan a la nómina. Se guardan tres posiciones canónicas o `[]` si todas están vacías. En lectura, los arreglos históricos de cero a tres elementos se completan con cadenas vacías sin mover ni recortar los nombres históricos. Repetir una selección igual a la histórica una vez recortada no reescribe el arreglo.
- La lectura consolidada solo admite **Santa Juana, Rahue, PCC, Trafún, Liquiñe y Los Cipreses**. Excluye los centros de solo Cámaras (**Collín, Licán y Río Pescado**) y cualquier otro centro ajeno a esos seis; el alcance del módulo Eventos no cambia.
- El servidor identifica cada centro por su código de catálogo. Si no existe un registro con ese código, admite un único registro sin código cuyo nombre oficial coincida ignorando mayúsculas, tildes y espacios. Si hay varios candidatos equivalentes sin código, no elige uno arbitrariamente. Conserva el orden de catálogo (`orden ASC, nombre ASC, id ASC` para desempate). Web, PNG y PDF usan la misma lista del servidor, sin otro filtro de centros.
- Entre los centros elegibles se incluyen los activos y los inactivos con detalle propio o algún evento intersectante. Un centro inactivo sin detalle se puede consultar si tiene eventos, pero no se le puede crear un detalle nuevo; si ya tiene detalle, se puede editar.
- Cada centro puede guardar `cabana` (**Permanencia**), `tarde` y `noche`, hasta 120 caracteres cada uno, y `novedades`, hasta 4000. Son campos de texto plano; se recortan los extremos, se rechazan caracteres de control y se conservan los saltos interiores en `novedades`. `**negrita**` y líneas con `- ` son convenciones de presentación, no HTML ni campos derivados.

## Eventos operacionales (solo lectura)

Se incluyen todos los [eventos](eventos.md) de los centros elegibles que satisfagan `inicio < periodoFin AND (fin IS NULL OR fin > periodoInicio)`, sin paginación ni filtros adicionales. Se muestran por `inicio DESC, id DESC`, con sus datos y relaciones, incluidas las referencias inactivas. Una incidencia puede aparecer en varias ventanas sin generar copias, ocultarse manualmente ni cambiar `reporteOrigenId`.

La duración al corte parte del inicio original, incluso si es anterior a la ventana. Usa el fin original si es anterior al corte; en eventos abiertos o con fin en el corte o más tarde, usa el menor valor entre el instante de consulta y el corte. Se entregan minutos enteros hacia abajo, con mínimo cero.

## Contrato del backend (4.5.1)

- Lectura: `getReporteDiarioConsolidado(db, fechaEmision?)` devuelve `{ cabecera, pisciculturas }` en una sola transacción `RepeatableRead`. En la cabecera, `ventana` contiene `fechaInicioStr`, `periodoInicio` y `periodoFin`; los instantes y `updatedAt` se devuelven como cadenas ISO UTC. Sin fila persistida, la cabecera tiene `id: null`, `updatedAt: null`, `existeEnBd: false` y los valores por defecto. En cada piscicultura, `id` es el ID del detalle (`null` si no existe) y `pisciculturaId` es el ID del centro.
- Guardado: `guardarReporteCabeceraAction({ fechaEmision, expectedUpdatedAt, patch })` y `guardarReportePisciculturaAction({ fechaEmision, expectedUpdatedAt, pisciculturaId, patch })` comprueban autorización antes de validar y cargar Prisma. Delegan en `upsertReporteCabecera` y `upsertReportePiscicultura`, respectivamente. `patch` debe indicar al menos un campo: cabecera admite `horaInicio`, `horaFin` y `responsables` (tupla de tres cadenas, `""` por posición vacía); detalle admite `cabana`, `tarde`, `noche` y `novedades`. En el detalle, un `null` o vacío explícito guarda `NULL`, incluso si el valor histórico era `""` o solo espacios. Un valor ya en `NULL` no cambia, y lo omitido no se modifica.
- `expectedUpdatedAt` es la revisión global de la cabecera: `null` solo mientras no exista, o ISO UTC con milisegundos canónico (`.sssZ`). Se compara bajo bloqueo antes de decidir si hay cambios. La persistencia revalida la ventana combinando los horarios editados y los vigentes. La primera edición intencional crea las filas aunque los valores coincidan con los predeterminados o estén vacíos. Cada cambio efectivo incrementa la revisión; ante `CONFLICT` no hay reintento automático.
- El alta implícita de cabecera y el detalle se guardan con sus auditorías en la misma transacción. No se auditan revisiones técnicas de cabecera causadas por detalles ni se escribe, audita o revalida un no-op. Los guardados devuelven `ok`, `changed`, `updatedAt` y la `cabecera` o el `detalle` guardados. Un fallo previo a confirmar devuelve `ok: false` con `code`, `message` y, cuando corresponde, `field`. Las acciones invocan `revalidatePath` solo para `/reportes` tras confirmar un cambio. Si el fallo se puede capturar en esa invocación, devuelven `ok: true` con `advertencia: { code: "REVALIDATION_FAILED", rutas: ["/reportes"], message }`, sin repetir la escritura. Next.js puede encolar la revalidación y ejecutarla fuera de la acción durante el renderizado; un fallo en esa etapa puede dejar la escritura confirmada sin que la interfaz reciba el resultado.

## Interfaz y exportación (4.5.2)

- **Reporte** comparte el grupo de navegación con **Eventos**. `/reportes` selecciona el cierre vigente en Santiago y fija el día editado en `?fecha=YYYY-MM-DD` para que una recarga no cambie de destino al cruzar las 07:30. Si se recibe una fecha inválida o repetida, abre ese mismo cierre con un aviso discreto y un enlace a la fecha válida. Las antiguas rutas `/reportes/diario` y `/reportes/unificado` redirigen tras autorizar; conservan una fecha válida si se proporciona.
- **Reporte Control Total — Novedades, Fallas y Alarmas** permite elegir fecha, avanzar o retroceder un día y volver al cierre vigente; muestra el rango confirmado en horario de Santiago. La barra compartida de negrita y viñetas actúa sobre las novedades del centro seleccionado, con atajos `Alt+Mayús+B` y `Alt+Mayús+L`. Los eventos se muestran en tarjetas compactas con estado, duración, ubicación, parámetro, valor y observación completa. **Editar en Eventos** abre la incidencia con su piscicultura y el día de su **inicio en Santiago**, aunque sea anterior al reporte.
- Las horas y los textos son borradores hasta perder el foco; los responsables se ponen en cola al cambiar. Una hora vacía no se guarda y se debe corregir antes de continuar. Salir mediante enlaces de la aplicación, cambiar de fecha o exportar vacía la cola. Los destinos se consolidan por cabecera o piscicultura y se guardan uno por uno con la última revisión confirmada. El cierre o recarga completa del navegador advierte si quedan borradores; estos no sobreviven a una recarga completa.
- Un conflicto bloquea la cola y exige una nueva lectura de servidor, incluso si su revisión acaba siendo igual. Si el resultado fue incierto, primero se verifica el estado vigente: los valores ya reflejados no se reenvían y los borradores que requieren revisión no se aplican sobre una revisión ajena sin confirmación explícita. `REVALIDATION_FAILED` se trata como guardado confirmado: solo se recarga la consulta. Después de guardar cambios de horario, la exportación espera la lectura completa de centros y eventos del período.
- Ambos PNG se generan con Canvas nativo a 2×. Se puede descargar directamente o copiar al portapapeles cuando el navegador y sus permisos lo permiten; si falla la copia, se inicia la descarga. Imágenes que excedan los límites del navegador no se recortan: se puede intentar por centro o usar PDF. El PDF usa la impresión del navegador y no incluye navegación, acciones ni enlaces.

## Presentación y exportaciones (4.5.3)

- En la primera fila se agrupan fecha de cierre, navegación diaria, cierre vigente y la píldora en negrita `Rango confirmado: DD/MM/YYYY HH:mm a DD/MM/YYYY HH:mm`. En la segunda van horas y responsables. La barra compartida agrupa formato y estado de guardado a la izquierda, y exportaciones generales a la derecha; los avisos se mantienen visibles.
- Las tarjetas de centro tienen cabecera verde con el nombre en blanco, sin código de catálogo. En pantalla, los botones de PNG son blancos; los centros inactivos conservan su distintivo. Los turnos se muestran en bloques suaves, y el editor y la vista previa de novedades conservan sus atajos y formato.
- Las tarjetas de evento muestran tipo y estado, borde izquierdo semántico (rojo para falla, ámbar para alarma y verde azulado para incidencia), y duración al corte a la derecha. Destacan título, área y valor con unidad si corresponde. El comentario se muestra completo, junto con los datos disponibles del evento. En pantalla, **Editar en Eventos** abre el registro original.
- Ambos PNG y el PDF comparten el título **Reporte Control Total — Novedades, Fallas y Alarmas**, `Fecha de Emisión: DD/MM/YYYY`, el mismo `Rango confirmado` y un recuadro **Responsables** en el orden de sus tres posiciones. El PNG general conserva dos columnas compactas de centros. El individual muestra un centro a ancho completo y, para cada evento, un comentario de ancho completo y una grilla limpia de dos columnas con los detalles disponibles en etiquetas mayúsculas y valores en negrita. El PDF conserva la jerarquía, sin controles ni enlaces.

## Validación del bloque 4.5

### Evidencia del cierre técnico de 4.5.1 y 4.5.2

Los bloques 4.5.1 y 4.5.2 están implementados técnicamente. Su validación manual en navegador sigue pendiente.

- **QA técnico:** lint y TypeScript terminaron con código 0; aprobaron 209/209 pruebas de autenticación y 34/34 de base de datos. Los conteos de las 19 tablas quedaron intactos y las 6 migraciones están al día.
- **Build oficial:** terminó con código 0 en un entorno aislado con `DATABASE_URL` ficticia, sin credenciales ni destino real de base de datos y sin Auth/Supabase real. Este resultado verifica la compilación, no la configuración en tiempo de ejecución.

### Cierre técnico de 4.5.3

**Implementado y con QA aprobado.** Los seis comandos de verificación terminaron con código 0:

- **Lint y TypeScript:** sin errores.
- **Autenticación:** 214/214 pruebas aprobadas, incluidas 34 de Reporte.
- **Base de datos:** 36/36 pruebas aprobadas; los conteos de las 19 tablas y las 9 filas del seed quedaron intactos.
- **Build:** 16/16 páginas estáticas generadas en un entorno aislado con `DATABASE_URL` ficticia y sin credenciales. Verifica la compilación, no la configuración en tiempo de ejecución.
- **Estado de migraciones:** las 6 migraciones están al día.

Queda pendiente la validación en navegador real de ambos PNG con Clipboard (permiso concedido y denegado, incluida la descarga de respaldo) y del PDF multipágina.

### Comprobaciones manuales pendientes

1. Abrir el mismo día en dos pestañas. Guardar en la primera y, sin recargar la segunda, editar otro campo. Comprobar que la segunda conserva el borrador, detiene la cola y no sobrescribe la revisión guardada. Pulsar **Recargar reporte**, comparar ambos valores y verificar que solo se reenvía tras confirmar **Aplicar mis borradores**.
2. Editar un texto y seleccionar otro día. Comprobar que se guarda antes de navegar y que reaparece al reseleccionar la fecha original. Probar **Día anterior**, **Día siguiente**, **Cierre vigente** y una fecha inválida; confirmar que el aviso apunta a la fecha válida. Cambiar una hora y verificar que el rango y los eventos se actualizan antes de exportar.
3. Probar la copia de ambos PNG con permiso de portapapeles, repetir con acceso denegado y comprobar que se inicia la descarga del archivo correspondiente. Verificar también la descarga directa y que los comentarios largos no se truncen.
4. Generar un PDF de varias páginas con suficientes centros, eventos y comentarios largos. Verificar que mantiene los colores y los textos completos, evita partir tarjetas cuando caben en una página y no incluye navegación, botones ni enlaces.
5. Comprobar que web, PNG y PDF mantienen el mismo universo de centros (sin códigos en las tarjetas), que los dos PNG y el PDF muestran la misma cabecera y que los turnos, los estados de evento y los datos largos siguen siendo legibles.
