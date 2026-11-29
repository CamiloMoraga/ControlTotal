# Dashboard Operacional

**Estado:** diseño funcional y visual aprobado para un bloque futuro. **No implementado.** La primera etapa es de consulta y no requiere cambios en el esquema ni migraciones.

## Alcance y fuente de datos

El Dashboard resume los [Eventos operacionales](eventos.md) de todas las pisciculturas, incluida Santa Juana. No crea, edita, cierra ni duplica eventos. Las métricas se calculan mediante consultas agregadas de solo lectura en PostgreSQL, sobre `EventoOperacional` y sus referencias existentes. `EventoEstanque` aporta las etiquetas de estanques al detalle, no filas adicionales para los agregados. No se requieren tablas derivadas ni copias persistidas; la unidad de cálculo es el ID del evento.

El diseño podrá incorporar vistas de Cámaras y [Parámetros](parametros.md) en etapas futuras, sin mezclar sus datos ni indicadores en esta primera etapa. El parámetro de un evento es una referencia de clasificación, no una medición rutinaria, conforme a la [ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md). El Dashboard no altera el alcance ni las reglas de Reportes.

## Filtros e intervalo

- Períodos disponibles: **7 días**, **15 días**, **Este mes** y **Personalizado**. El calendario y los límites de fecha se interpretan en `America/Santiago`. Para fechas seleccionadas por día, el inicio es inclusivo y el límite superior es el comienzo del día siguiente al último seleccionado, exclusivo.
- El período se combina con filtros de **piscicultura**, **área**, **parámetro**, **motivo**, **submotivo** y **tipo** (`Falla`, `Alarma`, `Incidencia`). Las dimensiones aplicadas se cruzan entre sí; si se indican motivo y submotivo, se valida su pertenencia. El histórico conserva las referencias inactivas.
- Los filtros se representan en la URL para poder compartir la selección y conservarla al recargar. El servidor valida el intervalo y las referencias antes de consultar; la lectura de datos y la futura exportación deben comprobar el acceso con `requireAuthorizedUser()`.
- El histórico selecciona eventos que se solapan con la ventana `[desde, hasta)`: `inicio < hasta` y (`fin IS NULL` o `fin > desde`). Un evento iniciado antes del rango puede aparecer si sigue dentro de él; uno que termina exactamente en `desde` o empieza exactamente en `hasta` queda fuera.

## Indicadores y reglas de cálculo

| Indicador | Cálculo |
| --- | --- |
| Total de eventos | Cantidad de IDs de evento distintos que coinciden con los filtros. |
| Total de ocurrencias | Suma de `ocurrencias` de esos eventos, una vez por ID. El registro no contiene un instante para cada ocurrencia: el recorte temporal afecta las horas, no prorratea `ocurrencias`. |
| Horas de impacto | Suma de la duración de cada evento dentro del intervalo. Para cada uno, calcular `máx(0, mín(hasta, fin efectivo) − máx(desde, inicio))` sobre instantes y convertir a horas. El fin efectivo es `fin` si existe y, si el evento está abierto, un único «ahora» para la consulta. Así, un abierto en una ventana pasada solo suma hasta el límite de esa ventana. No multiplicar las horas por ocurrencias ni por estanques. |
| En curso | Entre los eventos filtrados, contar los abiertos (`fin = null`) que ya iniciaron al momento de la consulta. Mostrar el desglose por tipo y la cantidad de pisciculturas distintas afectadas. No confundir este indicador actual con los eventos que estaban abiertos en una fecha pasada. |

Mostrar los KPI con formato `es-CL` (por ejemplo, `1.234,5` horas), sin convertir los valores de cálculo ni exportación en cadenas localizadas. Sumar antes de redondear para presentación. Los históricos sin tipo se mantienen en el total y se distinguen como **Sin tipo**, sin atribuirlos a una de las tres clasificaciones.

## Jerarquía visual y análisis

Seguir la jerarquía de [`/eventos`](<../../src/app/(app)/eventos/page.tsx>): encabezado, controles de consulta y contenido. Después de la barra de filtros, mostrar los KPI y una vista compacta **EN CURSO**, con piscicultura, tipo, inicio y contexto del evento según disponibilidad. La vista permite ir al detalle en `/eventos`, que sigue a cargo de la gestión del registro.

Debajo del resumen, presentar visualizaciones que respondan al mismo conjunto de filtros:

| Vista | Representación |
| --- | --- |
| Eventos por piscicultura | Barras verticales con el total de eventos por centro. |
| Horas por motivo | Barras horizontales con la suma de horas de impacto por motivo. |
| Distribución por tipo | Total de eventos por tipo: Falla en rojo, Alarma en ámbar e Incidencia en turquesa. Identificar cada tipo también por su etiqueta, no solo por el color. |
| Ranking de parámetros | Orden por cantidad de eventos o por horas de impacto asociados al parámetro. No atribuir eventos sin referencia a un parámetro. |
| Análisis configurable | Elegir agrupación por **motivo**, **submotivo**, **parámetro**, **área** o **piscicultura**, y métrica de **frecuencia** (suma de ocurrencias) o **impacto** (suma de horas recortadas). |

## Excel histórico

El archivo Excel debe contener los registros del histórico que coincidan con los filtros, no solo una página ni el resumen de los gráficos. Cada evento ocupa una fila; si se incluyen sus estanques, se listan dentro de esa misma fila. Las ocurrencias y las horas recortadas se exportan en celdas numéricas, no como texto con coma decimal ni con la unidad añadida. La exportación utiliza las mismas definiciones de intervalo y duración que la vista.

## Decisiones pendientes antes de implementar

1. **Ruta definitiva:** elegir entre [`/estadisticas`](<../../src/app/(app)/estadisticas/page.tsx>), que hoy muestra un estado vacío de Estadísticas en el grupo Análisis, y [`/`](<../../src/app/(app)/page.tsx>), que hoy muestra Inicio con accesos a módulos y tarjetas «Sin datos». Ambos son privados; ninguno implementa este Dashboard.
2. **Librería de visualización:** evaluar compatibilidad con React 19 y Next.js 16. Este documento no elige una librería.
3. **Política de exportación en servidor:** definir límites y tratamiento de solicitudes voluminosas antes de implementar la descarga. No se define una ruta de exportación en este bloque documental.
