# Dashboard Operacional

**Estado:** backend de solo lectura (**4.8.1**) e interfaz privada en `/estadisticas` (**4.8.2**) implementados, ambos con QA automatizado aprobado. Para el cierre formal del bloque **4.8** solo resta la validación manual en navegador. Sin cambios de esquema ni migraciones.

## Alcance

El Dashboard resume los [Eventos operacionales](eventos.md) de todas las pisciculturas, incluida Santa Juana. La unidad de cálculo es el ID del evento. No crea, edita, cierra ni duplica registros; tampoco persiste tablas derivadas. Las etiquetas de `EventoEstanque` se leen solo para el detalle de eventos en curso, nunca como filas adicionales de los agregados.

El parámetro asociado a un evento no es una medición rutinaria, conforme a la [ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md). No se mezclan datos de Parámetros, Cámaras o Bitácora, ni se alteran las reglas de Reportes.

## Filtros e intervalo

- `periodo=7d` (por defecto) incluye hoy y los seis días civiles anteriores; `15d`, hoy y los catorce anteriores; `mes`, desde el primer día del mes hasta hoy. `personalizado` requiere `desde` y `hasta` en `AAAA-MM-DD`, ambos inclusivos, en orden y con un máximo de 366 días. Los límites personalizados no se aplican a los períodos predefinidos.
- Las fechas se interpretan en `America/Santiago`. El intervalo de instantes es `[desde, hasta)`: desde el primer instante del primer día hasta el primer instante del día siguiente al último seleccionado. No se presume que todos los días tienen 24 horas.
- Los filtros opcionales `pisciculturaId`, `areaId`, `parametroId`, `motivoId`, `submotivoId` y `tipo` se combinan mediante AND. Cada filtro conocido admite un solo valor en la URL; se rechazan repeticiones. Los identificadores deben ser UUID existentes; si se seleccionan ambos, el submotivo debe pertenecer al motivo. Se ofrecen catálogos activos más la referencia histórica inactiva seleccionada de cada catálogo. Otras referencias inactivas siguen contándose y conservan su nombre cuando un resultado las utiliza.
- `tipo` admite `FALLA`, `ALARMA` e `INCIDENCIA`; se traducen de forma exacta a `Falla`, `Alarma` e `Incidencia` en PostgreSQL. Sin filtro, los tipos nulos o textos históricos desconocidos conservan su lugar en el total como **Sin tipo** (`SIN_TIPO`), sin reclasificarlos. El detalle conserva el texto original.
- El histórico selecciona `inicio < hasta` y (`fin IS NULL` o `fin > desde`). Incluye eventos iniciados antes que aún intersectan la ventana; excluye los que terminan exactamente en `desde` o empiezan exactamente en `hasta`.

## Indicadores y visualizaciones (4.8.2)

| Vista | Regla |
| --- | --- |
| KPI | Total de IDs, suma de ocurrencias, horas de impacto, total en curso y centros distintos afectados en **todo** el universo filtrado. Las ocurrencias no se prorratean. |
| En curso | Eventos filtrados con `fin = null` e `inicio <= ahora`, ordenados por inicio e ID descendentes; desglose por tipo y centros en curso por separado. Detalle con piscicultura, inicio, tipo, motivo/submotivo, área, parámetro/valor, estanques, personal, observación y horas transcurridas y en el período. |
| Evolución | Gráfico nativo de línea con puntos que permite alternar entre eventos intersectados, iniciados y horas. La serie conserva un punto por fecha civil (`DD/MM`), incluso en días sin eventos, y reduce las etiquetas del eje en períodos largos. Un abierto conserva el solapamiento hasta el límite de consulta; uno cuyo inicio aún es futuro puede contar como intersectado, pero no suma horas ni está en curso. |
| Eventos por piscicultura | Barras verticales agrupadas por centro con eventos: Falla en rojo, Alarma en ámbar, Incidencia en turquesa y dato histórico **Sin tipo** claramente etiquetado en la leyenda. Usa los nombres de las pisciculturas, sin etiquetas de ciudad; admite desplazamiento horizontal. Orden por total descendente, orden de catálogo y nombre. |
| Ocurrencias por motivo | Dona por motivo (o **Sin motivo**): cantidad de ocurrencias como valor principal, eventos y porcentaje del total de ocurrencias. Orden por ocurrencias descendentes, eventos descendentes y nombre. La dona y su leyenda muestran los seis primeros y un **Otros (agrupados)** si hay más, distinto de cualquier motivo llamado «Otros». La tabla de desglose muestra cada motivo por separado, sin agruparlo. |
| Ranking de parámetros | Tabla de eventos con parámetro asociado, incluso inactivo. Incluye nombre, unidad, estado, eventos, ocurrencias y horas; orden por eventos y horas descendentes, luego nombre. La barra dentro de la celda de eventos sirve de apoyo visual al número; no es un gráfico adicional. |

No hay un gráfico independiente de barras horizontales ni una vista configurable en este bloque. Para cada evento, las horas de impacto provienen de `máx(0, mín(hasta, fin efectivo) − máx(desde, inicio))`, donde el fin efectivo es `fin` o un único «ahora» para toda la lectura. Se suman milisegundos antes de convertir a horas sin redondear las cifras de cálculo. La presentación usa formato `es-CL` con hasta dos decimales, sin ceros decimales forzados.

## Contrato del backend (4.8.1)

`getEstadisticasOperacionales(db, rawSearch, now?)` valida la URL antes de acceder a Prisma. Devuelve `{ ok: false, errors }` para errores de filtro (incluidas referencias inexistentes o incompatibles), o `{ ok: true, search, asOf, catalogos, resumen }`. `search.ventana` contiene los dos límites `Date` y todos los días civiles en orden. La lectura usa una única transacción `RepeatableRead` con consultas secuenciales, sin paginar eventos ni multiplicarlos por relaciones. Las referencias históricas faltantes en los catálogos de filtro y los estanques se cargan en lotes acotados. El cálculo puro se ejecuta fuera de la transacción usando la misma instantánea y el mismo reloj.

El Server Component de `/estadisticas` llama a `requireAuthorizedUser()` antes de consultar y mantiene Prisma en el servidor. La página muestra errores de filtros por campo y un mensaje genérico para fallos de infraestructura, sin exponer detalles internos. No se añadió un endpoint. `estadisticasHref` conserva los filtros de Estadísticas; `estadisticasEventosHref` genera los enlaces de **En curso** al detalle en `/eventos` y solo transfiere, como filtros, la piscicultura seleccionada y ambos límites en el formato que acepta Eventos.

## QA automatizado del bloque 4.8

El cierre técnico reportó lint y TypeScript sin diagnósticos; **291/291** pruebas de autenticación (incluidas **12 de interfaz**) y **55/55** de base de datos, con **20/20** conteos de tablas intactos y **0** `DeprecationWarning` de `pg` por consultas solapadas. El build aislado con configuración sintética completó **17/17** y las **7 migraciones** estaban al día. Las pruebas de interfaz usan HTML estático y dobles: no comprueban interacción real en navegador.

## Validación manual pendiente en navegador

1. Abrir `/estadisticas` y aplicar **Últimos 7 días**, **Últimos 15 días**, **Este mes** y **Personalizado**. Confirmar el rango aplicado en `DD/MM/YYYY` sin etiqueta de zona horaria y comprobar los límites al aplicar fechas personalizadas.
2. Combinar filtros y abrir por URL una referencia histórica inactiva para comprobar que se mantiene seleccionada y etiquetada. Verificar que al cambiar el motivo se limpia el submotivo y solo se ofrecen los correspondientes. Probar una URL inválida y volver con **Últimos 7 días**; comprobar que **Atrás** y **Adelante** restauran los filtros y resultados aplicados.
3. Alternar las tres métricas de la línea y probar un rango personalizado de 366 días: confirmar que las marcas de fecha son legibles sin perder los puntos diarios. En las barras, comprobar los grupos, el desplazamiento horizontal y la leyenda, incluido **Sin tipo** cuando haya datos.
4. Con más de seis motivos, verificar que solo la dona y su leyenda agrupan el resto, y que la tabla conserva cada motivo. Pasar el puntero y enfocar con el teclado un sector o una fila de la leyenda; comprobar que **Escape** cierra el detalle. En el ranking, revisar el orden, los valores y la barra de apoyo.
5. Desde **En curso**, abrir **Ver en Eventos** y confirmar que `/eventos` abre el detalle y conserva ambos límites. Revisar que la consola del navegador no muestre errores ni avisos durante el recorrido.

## Exportación

La exportación histórica queda postergada y no tiene ruta asignada. Antes de implementarla se deben definir límites y tratamiento de solicitudes voluminosas; deberá aplicar las mismas reglas de autorización, filtro y cálculo.
