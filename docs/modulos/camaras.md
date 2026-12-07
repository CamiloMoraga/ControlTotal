# Cámaras

El monitoreo de cámaras es independiente de Eventos, Reportes y la toma rutinaria de parámetros.

**Estado:** bloque 4.6 cerrado. La validación manual satisfactoria confirmada
por el usuario pertenece al cierre de Fase 4. La auditoría 5.1 añadió evidencia
automatizada focalizada, no una nueva validación manual.

## 4.6.1 — Documentación y backend

- **Configuración → Cámaras** (`/configuracion?seccion=camaras`): catálogo para crear, editar, activar o desactivar cámaras, sin borrado físico. Cada cámara pertenece a una piscicultura; el centro no se puede cambiar al editar. El nombre es único dentro del centro incluso entre cámaras inactivas, sin distinguir mayúsculas, diacríticos ni espacios repetidos. Solo se puede crear o reactivar una cámara en un centro activo.
- **Operación → Cámaras** (`/camaras`): monitor de estados y notas. Incluye todas las pisciculturas activas, aunque no tengan cámaras, y únicamente sus cámaras activas. Las notas de cámara, de piscicultura (`notaCamaras`) y la observación de una incidencia son campos distintos. El monitor requiere que el recurso y su centro estén activos para escribir (solo el centro en su propia nota).
- Centros y cámaras se ordenan por `orden` ascendente y luego por `nombre` ascendente, con desempate por ID. Nombre de 1 a 120 caracteres tras recortar y colapsar espacios; orden entero de 0 a 2.147.483.647, por defecto 0. Las notas y observaciones se recortan y admiten hasta 500 caracteres; un valor vacío o `null` las limpia donde corresponda.

### Estados e incidencias

| Transición | Efecto |
| --- | --- |
| `OK` → `INTERMITENTE` o `FALLA` | Abre una incidencia del tipo elegido, con inicio actual y observación opcional. |
| `INTERMITENTE` ↔ `FALLA` | Cierra la incidencia previa y abre otra en el mismo instante de cierre. La observación nueva no se hereda. |
| `INTERMITENTE` o `FALLA` → `OK` | Cierra la incidencia sin guardar una observación nueva. |
| Mismo estado | Sin cambios, salvo que se envíe una observación distinta para una incidencia abierta. En ese caso se actualiza la misma incidencia sin reiniciar su duración. Si se omite la observación, se conserva. |
| Desactivar cámara | Cierra cualquier incidencia abierta en la misma transacción. Reactivar la cámara no reabre incidencias. |

Sin incidencia abierta el estado es `OK`. El cierre se fija al mayor valor entre el instante actual y el inicio más 1 ms, para que el intervalo cerrado siempre tenga duración positiva. El índice parcial y el `CHECK` existentes protegen la incidencia única abierta y el orden del intervalo. El historial se conserva en PostgreSQL; este bloque no define una presentación histórica.

Cada centro calcula `totalActivas`, `ok`, `intermitentes`, `fallas`, `afectadas` (`intermitentes + fallas`) y `porcentajeAfectacion`. El porcentaje es `0` sin cámaras activas y, si las hay, `Math.round(afectadas / totalActivas * 100)`. Los totales globales suman los conteos de todos los centros antes de calcular el porcentaje; no promedian porcentajes. La duración es el tiempo transcurrido desde el inicio hasta el instante consultado, redondeado hacia abajo a minutos enteros y nunca negativo: `Xh Ym` o `Xd Xh Ym` si alcanza un día.

### Contrato interno para QA e interfaz

Las Server Actions reciben **un objeto serializable** (no `FormData`). Todas esperan `requireAuthorizedUser()` antes de validar o acceder a Prisma. Los IDs deben ser UUID.

| Archivo | Server Action | Entrada |
| --- | --- | --- |
| `configuracion/camaras-actions.ts` | `crearCamaraAction(input)` | `{ pisciculturaId, nombre, orden?, nota? }` |
| `configuracion/camaras-actions.ts` | `editarCamaraAction(input)` | `{ camaraId, nombre, orden?, nota? }` |
| `configuracion/camaras-actions.ts` | `cambiarEstadoActivoCamaraAction(input)` | `{ camaraId, activa: boolean }` |
| `camaras/actions.ts` | `cambiarEstadoCamaraAction(input)` | `{ camaraId, estado: "OK" \| "INTERMITENTE" \| "FALLA", observacion? }` |
| `camaras/actions.ts` | `actualizarNotaCamaraAction(input)` | `{ camaraId, nota? }` |
| `camaras/actions.ts` | `actualizarNotaCentroCamarasAction(input)` | `{ pisciculturaId, notaCamaras? }` |

Al crear, omitir la nota la deja en `null`; al editar o actualizar notas, omitirla conserva el valor existente. El orden se envía como número. El éxito devuelve `{ ok: true, changed, id }` (ID de cámara o del centro cuya nota se actualiza). Un fallo devuelve `{ ok: false, code, message, field? }`: `INVALID_INPUT`, `NOT_FOUND`, `INACTIVE_CENTER`, `INACTIVE_CAMERA`, `DUPLICATE`, `CONFLICT` o `UNAVAILABLE`. Si falla la revalidación después de una escritura confirmada, el éxito incluye `advertencia: { code: "REVALIDATION_FAILED", rutas }`; no se debe repetir la escritura por esa advertencia.

- `listCamarasConfiguracion(db, filtros?)` acepta `{ pisciculturaId?, estado?: "todas" | "activas" | "inactivas" }`, con `"todas"` por defecto. Devuelve filas `{ id, pisciculturaId, nombre, orden, activa, nota, piscicultura: { id, nombre, activa, orden }, tieneIncidenciaAbierta }`; el filtro de actividad es de la cámara, no del centro. Validar filtros de cliente con `filtrosCamarasSchema` en la frontera.
- `getMonitorCamaras(db)` devuelve `{ pisciculturas, totales }`. Cada centro contiene `{ id, nombre, orden, activa, notaCamaras, resumen, camaras }`. Cada cámara contiene `{ id, pisciculturaId, nombre, orden, activa, nota, estado, incidenciaActiva }`; la incidencia es `null` o `{ id, tipo, inicio, observacion }`, con `inicio` en ISO UTC.
- Ambas consultas son servicios internos para fronteras privadas autorizadas y leen secuencialmente bajo `RepeatableRead`.
- `writes.ts` expone `createCamara`, `updateCamara`, `toggleCamaraActiva`, `cambiarEstadoCamara`, `actualizarNotaCamara` y `actualizarNotaCentroCamaras`, todas con firma `(db, input, actor)`; `input` es la salida validada del esquema correspondiente en `validation.ts` y `actor` aporta `email`. Las escrituras toman locks en orden centro → cámara y guardan los cambios y sus snapshots de auditoría en la misma transacción. Si no hay cambios, no actualizan ni auditan.
- El catálogo revalida `/configuracion` y `/camaras`. El monitor revalida `/camaras` y `/configuracion` para cambios de notas y de estado; el estado puede cambiar la insignia **Incidencia abierta** del catálogo. Solo se intenta revalidar tras un cambio efectivo, y se intenta cada ruta por separado.

## 4.6.2 — Interfaz y PNG

- **Configuración → Cámaras:** cuarta pestaña, con filtros visuales por piscicultura y actividad, y alta, edición y cambio de actividad. El alta ofrece únicamente centros activos; el centro queda fijo al editar. Al desactivar se confirma el cierre automático de cualquier incidencia abierta. Los errores de validación conservan el formulario.
- **Monitor:** muestra el snapshot autorizado con las métricas globales y por centro. El selector de centro, el modo solo afectadas y la búsqueda por nombre cambian únicamente la vista. Las duraciones se actualizan localmente cada minuto; los estados, incidencias y notas siguen dependiendo del snapshot del servidor. Una advertencia de revalidación indica que el cambio se guardó y ofrece actualizar la vista, sin reenviar la escritura.
- **PNG:** el general incluye todos los centros activos, incluso sin cámaras; el individual incluye un solo centro. Ambos incluyen solo filas en `FALLA` o `INTERMITENTE`, además de las métricas completas y las notas correspondientes. El inicio, el corte y la fecha del nombre de archivo se presentan en `America/Santiago`. Se mide el contenido antes de crear el PNG a 2×; si excede los límites del lienzo se informa el error en vez de recortar. Si no se puede copiar al portapapeles, se intenta descargar la misma imagen.

### QA automatizado y regresión

Resultado focal de 5.1 sobre la línea base `c2c82b6`. Comandos desde la raíz,
con la versión de Node indicada en `.nvmrc`:

| Cobertura | Comando | Resultado |
| --- | --- | --- |
| [Dominio y autorización](../../tests/auth/camaras-dominio.test.cjs) | `node --test tests/auth/camaras-dominio.test.cjs` | 16/16 aprobadas. |
| [Interfaz y PNG](../../tests/auth/camaras-interfaz.test.cjs) | `node --test tests/auth/camaras-interfaz.test.cjs` | 10/10 aprobadas. |
| [PostgreSQL local](../../tests/db/camaras.test.mjs) | `node --import tsx --test --test-concurrency=1 tests/db/camaras.test.mjs` | 7/7 aprobadas; 20/20 conteos de tablas intactos tras el rollback. |

Dominio e interfaz usan dobles y no sustituyen un navegador real. PostgreSQL
se limita a la base local `controltotal_dev` en loopback, puerto `5434`; las
escrituras de prueba y sus fixtures se revierten sin confirmar cambios. Esta
evidencia no acredita una nueva validación manual ni una regresión con los
cambios de 5.2.

### Guía de regresión en navegador

1. Verificar que las tres pestañas previas de Configuración siguen funcionando y que la de Cámaras solo consulta sus datos al abrirla. Probar alta, edición con duplicado, filtros, desactivación de una cámara afectada (cancelar y confirmar), y reactivación.
2. En el monitor, probar las tres transiciones, dos filas activas, notas de cámara y centro (guardar, limpiar, cancelar), filtros combinados y la diferencia entre ausencia de cámaras y ausencia de coincidencias. Verificar con teclado el foco y los mensajes; dejar correr un minuto y comprobar la duración sin recargar.
3. Comparar PNG general e individual con la vista filtrada y sin filtrar: comprobar que la exportación no cambia, salvo el corte. Revisar notas largas y estados vacíos, una fecha cercana a medianoche en Santiago, copia permitida y denegada, y descarga directa en los navegadores de operación.
