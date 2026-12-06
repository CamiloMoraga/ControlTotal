# Histórico operacional

**Estado:** el bloque **4.9.1 — backend** está completado técnicamente, con QA automatizado aprobado. El bloque **4.9.2 — interfaz** está implementado en la ruta privada `/historico` y cuenta con pruebas focalizadas aprobadas. El cierre formal queda pendiente únicamente de validación en navegador.

Histórico permite buscar registros operacionales persistidos sin modificar sus fuentes: [Eventos](eventos.md), [Cámaras](camaras.md), [Bitácora](bitacora.md) y [Reportes](reportes.md). No es un historial de cambios: Auditoría registra quién hizo qué, cuándo y los snapshots que correspondan; Histórico consulta el estado persistido de los registros operacionales. No reconstruye versiones anteriores ni registros eliminados. La toma rutinaria de parámetros y la Ficha de Crianza no son pestañas de Histórico; un parámetro asociado a un evento sigue siendo una referencia del evento, no una medición rutinaria ([ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md)).

## Contrato del backend (4.9.1)

### Filtros y ventana

| Entrada | Validación y aplicación |
| --- | --- |
| `tab` | `eventos` (predeterminada), `camaras`, `bitacora` o `reportes`. |
| `periodo` | `7d`, `30d` (predeterminado), `90d` o `personalizado`. Los presets terminan hoy en `America/Santiago` e incluyen el día de hoy. |
| `desde`, `hasta` | Para `personalizado` se exigen ambas fechas civiles `YYYY-MM-DD` válidas, en orden y con un máximo de 366 días inclusivos. En un preset, si llegan se valida su formato, pero no cambian el cálculo. |
| `pisciculturaId` | UUID opcional. Un UUID válido que no existe devuelve cero coincidencias. |
| `estado` | `todos` (predeterminado), `abierto` o `finalizado`. Solo se aplica a Eventos y Cámaras. |
| `tipo` | `FALLA`, `ALARMA` o `INCIDENCIA`. Solo se aplica a Eventos; corresponde a `Falla`, `Alarma` o `Incidencia` en la BD. Sin filtro se conserva el tipo histórico tal como está persistido, incluido `null`. |
| `tipoCamara` | `INTERMITENTE` o `FALLA`. Solo se aplica a Cámaras. |
| `q` | Subcadena opcional. Se recortan los extremos, se colapsan espacios consecutivos y se admiten hasta 120 unidades UTF-16; si queda vacía, se normaliza a `null`. |
| `page`, `pageSize` | Enteros decimales de `1` a `10000` y de `1` a `100`, con valores predeterminados `1` y `25`, respectivamente. |

Los campos reconocidos deben llegar como un solo valor de texto: no se aceptan valores repetidos. Los filtros se validan aun cuando no se apliquen a la pestaña solicitada.

- `ventana.desdeCivil` y `ventana.hastaCivil` son cadenas `YYYY-MM-DD`, ambos días incluidos.
- `desdeInstante` y `hastaInstante` son `Date` correspondientes al primer instante del día inicial y al primer instante del día siguiente al final en Santiago, calculados con `eventoDiaWindow`. No se asume que el día dure 24 horas: se respetan los días de 23 o 25 horas por DST. Para Eventos y Cámaras se exige `inicio < hastaInstante AND (fin IS NULL OR fin > desdeInstante)`. Un inicio igual al extremo superior o un fin igual al inferior queda fuera. Un registro abierto tiene `fin = null`.
- `desdeDate` y `hastaDate` son `Date` a medianoche UTC que representan límites inclusivos de columnas PostgreSQL `DATE`, no conversiones del horario chileno. Bitácora filtra `fecha`; Reportes filtra `fechaEmision`, el día civil de emisión, no el inicio o el solapamiento de la ventana operacional del reporte.

### Fuentes, búsqueda y enlaces

`q` compara subcadenas sin distinguir mayúsculas y minúsculas, pero distingue tildes. `%`, `_` y `\` se buscan literalmente, no como comodines. Una coincidencia en cualquiera de los campos indicados basta y se combina con los demás filtros aplicables.

| Pestaña | Campos que consulta `q` | Datos y destino (`href`) |
| --- | --- | --- |
| Eventos | `personal`, `observacion`, `valor`, `tipo`, nombre de piscicultura, motivo, submotivo, parámetro o área y cada etiqueta de estanque. | Devuelve los datos del evento, referencias a los catálogos (incluidas las inactivas) y `estanques: string[]`. Enlaza al detalle de `/eventos` con `detalle=<id>`, centro, día de inicio en Santiago y `#evento-detalle`. |
| Cámaras | `observacion` de la incidencia, `camara.nombre`, `camara.nota` y nombre de la piscicultura de la cámara. | Incluye incidencias de cámaras o centros inactivos; devuelve `camara`, `piscicultura`, `camaraActiva` y `pisciculturaActiva`. El destino es `/camaras#centro-<id>` si el centro está activo y `/camaras` si está inactivo. |
| Bitácora | `cabana`, `tarde`, `noche`, `contenido` y nombre de piscicultura. | Solo filas persistidas de `BitacoraDiaria`, sin generar días ni centros vacíos. Devuelve los cuatro textos, `piscicultura` y `fecha` como `YYYY-MM-DD`. El destino es `/bitacora?fecha=YYYY-MM-DD`. |
| Reportes | `cabana`, `tarde`, `noche`, `novedades` y nombre de piscicultura en el detalle; también los nombres en `responsables` de la cabecera. | Solo cabeceras persistidas de `ReporteUnificado`. Devuelve `fechaEmision` como `YYYY-MM-DD`, `horaInicio` y `horaFin` como horas civiles `HH:mm` (o `HH:mm:ss` si hay segundos históricos), `responsables: string[]` y `centros`. El destino es `/reportes?fecha=YYYY-MM-DD`. |

En Eventos y Cámaras, `inicio` y `fin` se devuelven como `Date` (`fin` admite `null`). `duracionMs` se calcula desde el inicio hasta `fin` o hasta el instante de la consulta si sigue abierto, con mínimo cero y sin recortarla a la ventana.

En Reportes, un centro seleccionado exige que exista su detalle persistido. Si se busca texto o nombre de centro, ese **mismo detalle** debe coincidir: el texto de otro centro del mismo reporte no cuenta. Una coincidencia en un responsable de cabecera sí cuenta, siempre que el reporte tenga el detalle exigido. El servicio compara cada elemento de `responsables` por separado mediante `unnest` e `ILIKE` en SQL parametrizado. Aplica los límites de fecha y centro; la fecha de emisión única limita los IDs resultantes a 366. Los elementos de `centros` tienen `id` del centro, `nombre`, `activa`, `orden`, `detalleId` y los textos persistidos `cabana`, `tarde`, `noche` y `novedades` (cada uno admite `null`). Sin filtro se devuelven todos los detalles persistidos de cada cabecera de la página; con filtro, solo el del centro elegido.

### Servicio, paginación y autorización

- [`parseHistoricoSearch(raw, now?)`](../../src/lib/historico/search.ts) devuelve `{ ok: true, data: { tab, filtros, ventana } }` o `{ ok: false, errors }`. `historicoHref(data)` genera la URL canónica de filtros para `/historico`, conserva los filtros válidos y solo escribe `desde` y `hasta` si el período es personalizado.
- [`getHistorico(db, rawSearch, now?)`](../../src/lib/historico/queries.ts) valida antes de consultar la BD. Devuelve `{ ok: true, tab, filtros, ventana, pisciculturas, paginacion, items }`, discriminado por `tab`. Los errores de entrada se devuelven en `{ ok: false, errors }` por campo o en `errors.form`; un fallo de lectura devuelve `{ ok: false, code: "UNAVAILABLE", errors: { form } }` sin exponer SQL ni detalles de infraestructura.
- El selector `pisciculturas` contiene los centros activos y también el centro inactivo seleccionado, si existe. Devuelve `{ id, nombre, activa, orden }` y ordena por `orden`, `nombre` e `id` ascendentes. Esto no excluye resultados que referencian centros inactivos cuando se consulta sin filtro.
- En una sola transacción `RepeatableRead` se lee el selector, se cuenta y se pagina solo la pestaña elegida con los mismos predicados y se resuelven las relaciones en lotes secuenciales, solo para los registros de la página. El orden es `inicio DESC, id DESC` en Eventos y Cámaras, `fecha DESC, id DESC` en Bitácora y `fechaEmision DESC, id DESC` en Reportes.
- `paginacion` contiene `{ page, pageSize, total, totalPages, truncated }`. El total es exacto. `totalPages` es como mínimo 1 y como máximo 10 000; `truncated` indica que las coincidencias requerirían más de 10 000 páginas con ese tamaño. La página solicitada no se reajusta si ya no tiene filas.
- El servicio es interno y de solo lectura: no escribe datos ni auditorías y no incorpora migraciones. Toda frontera privada de servidor debe invocar `requireAuthorizedUser()` **antes** de consultar el servicio, sin confiar solo en el layout ni exponer Prisma al cliente. La página de Histórico aplica esta regla. No se crean roles ni permisos nuevos.

### Límites y QA del backend

El rango de fechas y el tamaño de página acotan la lectura, pero el conteo exacto, las búsquedas por subcadena sobre campos relacionados y las páginas con desplazamientos altos pueden resultar costosos en historiales grandes. El bloque no incorpora índices nuevos ni promete tiempos de respuesta a escala; si se alcanza el límite navegable, se deben afinar los filtros.

Los seis comandos de la matriz de cierre finalizaron con código 0, en este orden: lint y TypeScript sin diagnósticos; suite de autenticación/dominio **298/298**; suite de PostgreSQL local **60/60**; `npm run build` con Webpack en entorno sintético aislado, **17/17** páginas generadas y solo un aviso de caché ausente; y estado de migraciones con las **7** al día, sin aplicar ninguna durante el QA.

Histórico aportó **7/7** pruebas de dominio y **5/5** de BD (una prueba principal y cuatro subpruebas). Tanto en la suite global de BD como en la comprobación del módulo, quedaron **20/20** conteos de tablas intactos y hubo **0** avisos de `pg` por consultas solapadas. Se confirmaron **40/40** solicitudes de aislamiento `RepeatableRead`. El harness de BD usó savepoints para observar la opción de aislamiento; esto no prueba un snapshot concurrente entre conexiones.

## Interfaz (4.9.2)

### Ruta privada, carga y recuperación

- [`/historico`](../../src/app/(app)/historico/page.tsx) renderiza los resultados en el servidor. Espera `requireAuthorizedUser()` **antes** de leer `searchParams` o importar Prisma; si se rechaza el acceso, no llega a los filtros ni a la consulta. Los filtros inválidos tampoco inicializan Prisma.
- Durante la carga se muestra un esqueleto con indicación accesible de espera. Los errores de entrada se muestran por campo con un enlace **Últimos 30 días** que vuelve a la vista predeterminada. Un fallo de inicialización o consulta muestra un mensaje genérico y **Reintentar** conserva la pestaña, página y filtros aplicables. No se muestran detalles de infraestructura.
- Cada fuente tiene su propio mensaje sin coincidencias. La vista no incorpora altas, ediciones, eliminaciones ni exportaciones. Los enlaces al origen permiten continuar la consulta en cada módulo; no modifican nada desde Histórico.

### Filtros, fechas y navegación

- El formulario **Aplicar** usa GET y refleja los filtros en la URL. Incluye los períodos de 7, 30 y 90 días, **Personalizado** con los campos **Desde** y **Hasta**, piscicultura y texto libre. Eventos y Cámaras agregan sus propios selectores de tipo y estado. Los campos opcionales vacíos no se envían.
- Aplicar filtros vuelve a la primera página. Cambiar de pestaña conserva período, fechas personalizadas, piscicultura, texto y tamaño de página, reinicia la página y elimina los filtros específicos de la fuente anterior. **Limpiar** conserva solo la pestaña y recupera los valores predeterminados.
- El rango aplicado y las fechas civiles visibles se muestran como `DD/MM/YYYY`; los instantes de Eventos y Cámaras, como `DD/MM/YYYY HH:mm` en hora de Santiago, sin mostrar el nombre de la ciudad, la zona ni el desfase. Reportes muestra su ventana como hora civil `HH:mm`, del día anterior al de emisión, sin convertirla de zona.
- La vista muestra el total exacto y, cuando hay filas, el tramo visible. **Anterior** y **Siguiente** conservan los filtros aplicados y se deshabilitan en los límites. Una página fuera del rango con coincidencias existentes muestra un aviso y **Volver a la primera página** sin perder filtros. Si se alcanza el límite navegable, se informa y se pide afinar la búsqueda.

### Resultados y enlaces al origen

| Pestaña | Presentación y enlace |
| --- | --- |
| Eventos | Tabla con centro, tipo, estado, intervalo, duración, clasificación, personal y observación. **Ver en Eventos** abre el detalle original. |
| Cámaras | Tabla con cámara y centro (distinguiendo si cada uno está inactivo), tipo, estado, intervalo, duración y observación. **Ir al monitor** apunta al ancla del centro activo o al monitor general si está inactivo. |
| Bitácora | Tabla con fecha, centro, permanencia, turnos y extracto de actividades como texto plano. **Abrir Bitácora** lleva a la fecha del registro. |
| Reportes | Tarjetas con emisión, ventana horaria, responsables y turnos/novedades por centro persistido. Si hay un centro filtrado, se muestra destacado. **Abrir Reporte** lleva a la fecha de emisión. |

### QA focalizado de la interfaz

Con Node **24.19.0** y npm **11.17.0**, el comando `node --test tests/auth/historico-dominio.test.cjs tests/auth/historico-ui.test.cjs` aprobó **20/20** pruebas: **7** de dominio y **13** de interfaz. Las pruebas cubren, entre otros, el orden de autorización, la recuperación ante errores, el formulario GET, la presentación de las cuatro fuentes y la paginación. Esta evidencia no sustituye la validación en navegador.

### Validación pendiente en navegador

1. Entrar a `/historico` con una sesión autorizada. Abrir las cuatro pestañas y verificar que se distingue la fuente actual, que los registros corresponden a cada módulo y que una búsqueda sin coincidencias muestra el mensaje de esa fuente.
2. Probar selecciones de 7, 30 y 90 días, además de un personalizado de un solo día y otro que cruce un cambio de hora. Comprobar el rango aplicado y las fechas visibles sin zona ni ciudad. Si se introduce un rango inválido o un parámetro repetido en la URL, verificar el aviso y la recuperación con **Últimos 30 días**.
3. Buscar por texto, cambiar mayúsculas y probar tildes y `%`, `_` o `\` literales. Combinar con piscicultura, tipo y estado en Eventos y Cámaras. Recargar, usar Atrás y Adelante, cambiar de pestaña y pulsar **Limpiar** para comprobar qué filtros se conservan en la URL.
4. Con suficientes resultados, recorrer la paginación y verificar que conserva filtros. Probar una página mayor que la última, pero dentro del límite admitido: debe ofrecer volver a la primera sin borrar filtros.
5. Abrir los enlaces al detalle de Eventos, a ambos destinos del monitor de Cámaras y a las fechas de Bitácora y Reportes. Comprobar que regresar a Histórico no altera los registros de origen.
6. Abrir una URL filtrada sin sesión y verificar la redirección al inicio de sesión y que no se muestran datos. Con una sesión autorizada, recorrer pestañas, períodos, formulario, contenedores de tablas, paginación y enlaces usando solo teclado; verificar foco visible y activación sin ratón.
