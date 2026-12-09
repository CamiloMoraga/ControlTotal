# Roadmap

Este registro distingue la implementación, el QA histórico y la validación manual confirmada por el usuario.

## Cierre de la Fase 4

**Fase 4 cerrada formalmente.** El usuario confirmó que la validación manual de los bloques 4.1 a 4.10 y de Auditoría transversal fue satisfactoria. La confirmación es por bloque: no documenta una fecha, un entorno ni resultados por escenario. Las guías se conservan para regresión; los resultados técnicos citados corresponden a verificaciones anteriores, no reejecutadas en este cierre documental.

| Hito | Estado | Evidencia o siguiente paso |
| --- | --- | --- |
| Bloques 0–3.2 | Completados según el historial del proyecto | El repositorio conserva esquema, migraciones, autenticación y pruebas; no se infiere de ello validación manual completa. |
| Bloque 4.1: Gestión de Pisciculturas y Parámetros | **Cerrado** | Administración en `/configuracion`; no es la toma rutinaria. |
| Bloque M.1: actualización de dependencias y seguridad | Completado según el historial del proyecto | Actualización reflejada en commits previos. |
| Bloque M.2: actualización de Next.js | Completado | `next` y `eslint-config-next` en `16.4.6` en el manifiesto y el lockfile. |
| Bloque 4.2: Catálogos de Eventos | **Completado**, incluida la validación manual de la interfaz confirmada por el usuario | Cinco [catálogos](../event-catalogs.md) implementados; 61/61 pruebas de autenticación y 11/11 de base de datos aprobadas, con build, TypeScript, lint y migraciones al día según el cierre del bloque. |
| Bloque 4.3: Eventos operacionales (4.3.1–4.3.4) | **Completado**, con validación manual en navegador confirmada por el usuario | Registro y consulta, interfaz `/eventos`, control de revisión y eliminación física auditada. El cierre de 4.3.4 reportó 116/116 pruebas aprobadas. Véase la [validación del cierre](../modulos/eventos.md#validación-del-cierre). |
| Bloque 4.4: Toma de Parámetros y Ficha de Crianza (4.4.1–4.4.3) | **Completado** | Backend, registro diario con correcciones 4.4.2b, consulta semanal y exportaciones CSV, PDF y PNG. La validación histórica incluyó la apertura del CSV en Excel y el PDF detallado horizontal; la confirmación de cierre incluye también la captura PNG. Véanse [Toma de Parámetros](../modulos/parametros.md) y [Ficha de Crianza](../modulos/ficha-crianza.md). |
| Bloque 4.5: Reporte (4.5.1–4.5.3) | **Cerrado** | Contrato y backend (ventana en Santiago, lectura consolidada, guardado parcial con revisión global y auditoría), interfaz única `/reportes` con respaldo de fecha, formato y autoguardado secuencial, y ajustes de cobertura y presentación, con PNG general e individual y PDF. Véanse el [QA histórico y la guía de regresión](../modulos/reportes.md#validación-del-bloque-45). |
| Bloque 4.6: Cámaras (4.6.1–4.6.2) | **Cerrado** | Catálogo, monitor, notas e incidencias auditadas, y PNG general e individual de cámaras afectadas con copia y descarga. El [QA automatizado focalizado](../modulos/camaras.md#qa-automatizado-y-regresión) se registró después, en 5.1. |
| Bloque 4.7: Bitácora (4.7.1–4.7.2) | **Cerrado** | Registro por piscicultura y fecha civil con guardado parcial, revisión y auditoría transaccional; vista `/bitacora` en Reportes con campos autoexpandibles, formato de Actividades, autoguardado y copia. Se conserva el QA histórico del [backend](../modulos/bitacora.md#validación-del-471) y de la [interfaz](../modulos/bitacora.md#qa-automatizado-del-472). |
| Bloque 4.8: Dashboard Operacional (4.8.1–4.8.2) | **Cerrado** | Consulta de eventos de solo lectura, agregación en Santiago y vista privada `/estadisticas` con filtros, indicadores y gráficos nativos. [QA histórico](../modulos/dashboard.md#qa-automatizado-del-bloque-48); exportación postergada, sin ruta asignada. |
| Bloque 4.9: Histórico operacional (4.9.1–4.9.2) | **Cerrado** | Consulta de solo lectura de Eventos, Cámaras, Bitácora y Reportes. Vista privada `/historico` con autorización en servidor, filtros GET, paginación y enlaces al origen. Se conservan el [QA del backend](../modulos/historico.md#límites-y-qa-del-backend) y las [pruebas focalizadas de interfaz](../modulos/historico.md#qa-focalizado-de-la-interfaz). |
| Bloque 4.10: Inicio operacional | **Cerrado** | Portada privada con 4 indicadores y 5 paneles de solo lectura. QA histórico: 319/319 pruebas de autenticación e interfaz, 66/66 de PostgreSQL local, 20/20 conteos de tablas intactos tras cada rollback, lint, TypeScript y build (17/17) aprobados; 7 migraciones al día, ninguna nueva. Véase la [guía breve](#validación-manual-de-inicio-410). |
| Auditoría transversal | **Cerrada** | Consulta de cambios en `/auditoria`, con filtros y detalle; no equivale al Histórico operacional. |

La verificación automatizada que siga pendiente se reserva para la auditoría previa a producción. El cierre de Fase 4 no certifica por sí solo la preparación para producción ni incorpora [mejoras fuera de alcance](../README.md#módulos).

## Validación manual de Inicio (4.10)

Guía de regresión; no es un registro de escenarios ejecutados en el cierre.

1. Abrir `/` con una sesión autorizada en escritorio y móvil. Revisar la distribución de los cuatro indicadores y cinco paneles sin recortes ni desplazamiento horizontal; la fecha debe verse como `DD/MM/YYYY`, sin etiquetas de ciudad ni de zona horaria.
2. Recorrer los accesos con Tab, comprobar el foco visible y activarlos con Enter. Abrir un evento reciente y confirmar que `/eventos` muestra su detalle en `#evento-detalle`; comprobar también el listado de abiertos, los demás módulos y los accesos rápidos.
3. Contrastar los estados con datos operacionales de un entorno de validación: eventos en curso, cámaras afectadas, cierre vigente, personal de Bitácora y avance de Parámetros en Santa Juana. Revisar también los estados vacíos. Si se puede simular una indisponibilidad sin afectar a usuarios ni datos, comprobar el mensaje genérico y «Recargar Inicio».

## Fase 5 — Preparación y puesta en producción de Control Total v2

### 5.1 — Línea base de la auditoría previa a producción

Resultado sobre `main` en `c2c82b6`, anterior a las correcciones 5.2.
Esta línea base es independiente del QA histórico y del cierre manual de Fase 4.

| Verificación | Resultado de línea base |
| --- | --- |
| `npm run test:auth` | 319/319 aprobadas. |
| `npm run test:db` | 66/66 aprobadas en PostgreSQL local. |
| `npm run prisma:migrate:status` | 7 migraciones al día. |
| `npm run build` | Aprobado (17/17). |
| `npm audit` | 1 crítica, 3 altas y 1 baja. |
| [Cámaras: QA focalizado](../modulos/camaras.md#qa-automatizado-y-regresión) | 16/16 dominio, 10/10 interfaz y 7/7 PostgreSQL local; rollback con 20/20 conteos intactos. Sin nueva validación manual. |

### 5.2 — Correcciones de seguridad y compilación

**Completado y validado localmente.** No es una autorización de salida a
producción; la validación en Vercel sigue pendiente.

| Hallazgo | Estado y evidencia |
| --- | --- |
| **H01 — Dependencias** | **Cerrado en alcance local.** `npm ls` confirmó `cross-spawn` `7.1.2`, `minimatch` `11.0.10` y `3.1.5`, y `effect` `3.22.6` bajo el override acotado a `@prisma/config@7.10.1`. Prisma, su cliente y adaptador permanecen en `7.10.1`; Next.js permanece en `16.4.6`. Las auditorías completa y sin dev no reportaron vulnerabilidades. |
| **H02 — Build sin PostgreSQL** | **Corregido y validado localmente; Vercel pendiente.** `npm run build` genera Prisma antes de Next; `generate` y `validate` no requieren URL. El adaptador exige una URL PostgreSQL válida con host al acceder a datos, no al cargar el módulo. Instalar o compilar no ejecuta migraciones ni seed. |
| **H03–H10** | No abordados en 5.2. El avance local de H03 se registra en 5.3.1. |

El override de `effect` es temporal: la compatibilidad con `@prisma/config`
se comprobó en los flujos locales de Prisma cubiertos por el QA, no como
garantía general. Retirarlo cuando una versión oficial de Prisma incorpore la
corrección y volver a validar el lockfile y esos flujos.

#### QA local de 5.2

Node `24.19.0` y npm `11.17.0`. QA utilizó dos copias temporales del árbol de
trabajo sobre `c2c82b6`, con los nueve cambios verificados por hash. Ambas se
crearon dentro de `coverage/` (ignorado por Git) y se eliminaron al terminar.

| Verificación | Resultado |
| --- | --- |
| `npm ci --no-audit --no-fund` | Salida 0; 529 paquetes instalados. El lockfile quedó intacto: SHA-256 `d6511405626f417d9d933e7f18cc72fe21a92c258568d7ea566b8863e473bebe`. |
| `npm run build` (dos ejecuciones) | Ambas con salida 0 en la segunda copia recién instalada, sin generación manual previa, sin `DATABASE_URL` ni credenciales y con red deshabilitada mediante `bwrap`. Cada build informó 4/4 prerenderizados y confirmó 13 páginas privadas dinámicas. El segundo conservó los nueve archivos de caché comprobados y reemplazó el marcador del cliente generado. |
| `npm run prisma:validate` y `npm run prisma:generate` | Ambos aprobados por separado, sin URL. |
| `npm run lint` y `tsc --noEmit --incremental false` | Ambos con salida 0. |
| `npm run test:auth` y `npm run test:db` | 319/319 y 66/66 aprobadas; PostgreSQL local y 20/20 conteos intactos tras rollback. |
| `npm run prisma:migrate:status` | Salida 0; 7/7 migraciones al día en PostgreSQL local. |
| `npm audit --json` y `npm audit --omit=dev --json` | Ambas con salida 0 y 0 vulnerabilidades; confirman las auditorías focalizadas previas del lockfile. |
| Guarda de URL y singleton | 5/5 y 1/1, respectivamente; doble de `server-only` y sin conexión para las entradas inválidas. |

El primer intento diagnóstico del sandbox falló porque no tenía acceso a
`/etc/os-release`; QA expuso ese archivo y mantuvo la red deshabilitada.
Los 4/4 prerenderizados de 5.2 y los 17/17 de 5.1 se registraron bajo
configuraciones distintas de renderizado: no son un inventario de rutas ni
indican pérdida de rutas.

En los controles focalizados previos, `migrate status` y el seed fallaron
antes de conectar al no recibir una URL efectiva. Una URL de sólo espacios
se trata como ausente; en runtime también se rechazan URLs inválidas, de
otros protocolos o sin host.

### 5.3.1 — Separación de conexiones PostgreSQL

**H03: parte local implementada y validada.** La aplicación usa sólo
`DATABASE_URL` y el CLI de Prisma sólo `DIRECT_URL`, sin fallback. Se conserva
el cliente diferido y se fija un pool de 2 conexiones por instancia, con 5 s
de espera de conexión y 5 s de inactividad. El
[contrato de conexiones](../arquitectura/conexiones-postgresql.md) distingue la
configuración vigente de las propuestas para Supabase y Vercel.

#### QA local de 5.3.1

Base `d4dbddf1` con el diff de 5.3.1, Node `24.19.0` y npm `11.17.0`.

| Verificación | Resultado informado por QA |
| --- | --- |
| `npm ci` limpio | 529 paquetes instalados; lockfile intacto. |
| `npm run build` (dos ejecuciones) | Ambas con salida 0, sin red ni URLs de base de datos. Cada una informó 4/4 prerenderizados y 13 rutas privadas dinámicas. |
| `npm run prisma:validate`, `npm run prisma:generate`, `npm run lint` y TypeScript (`tsc`) | Todos con salida 0; `validate` y `generate` sin URLs. |
| `npm run test:auth` | 340/340 aprobadas (21 nuevas). Incluye validación de URLs, separación runtime/CLI, TLS sintético, singleton y configuración del pool. |
| `npm run test:db` | 67/67 aprobadas en PostgreSQL local (1 nueva). Ocho `SELECT` concurrieron sobre dos sesiones con solapamiento y reutilización de ambas; 20/20 conteos de tablas preservados. |
| `npm run prisma:migrate:status` | 7/7 al día usando sólo la `DIRECT_URL` local ya configurada. Sólo con una `DATABASE_URL` sintética y sin red, falló por falta de datasource, como se esperaba, sin exponer credenciales. |
| `npm audit` con y sin dependencias de desarrollo | 0 vulnerabilidades en ambas auditorías. |

Los casos TLS son sintéticos: no verificaron certificados ni conexiones remotas.
La prueba de pool observó concurrencia y reutilización local, no midió el
vencimiento de los timeouts. **H03 no se cierra en remoto:** la conectividad,
TLS, roles, `search_path`, Supabase y el comportamiento en Vercel quedan para
5.4. Al cierre de 5.3.1 no se habían iniciado 5.3.2 ni 5.4 ni se habían
aplicado cambios globales o remotos.

### 5.3.2 — Autenticación, sesiones y exposición local

**5.3.2 cerrado formalmente en alcance local.** El cierre incorpora la
[verificación posterior confirmada por el usuario](#verificación-local-confirmada-por-el-usuario),
separada del QA previo.

| Hallazgo | Estado y límite |
| --- | --- |
| **H04 — Autenticación y entornos** | **Preparado parcialmente.** Se mantiene `getUser()` y la autorización por correo normalizado, sin selección por UUID. Preview conocido y correo no configurado correctamente bloquean Auth. No se verificaron identidades ni políticas del proyecto remoto, recuperación/altas ni controles de despliegue en Vercel. |
| **H06 — Sesiones y manejo de información sensible** | **Validado localmente.** Cookies SSR, logout, caché de rutas privadas y CSV, y configuración de logs de desarrollo. No se verificó la sesión HTTPS real ni el comportamiento en CDN. |
| **H08 — Exposición local e historial** | **Publicación en loopback aplicada y verificada según el usuario.** No queda pendiente recrear este contenedor para aplicar el cambio. La revisión previa por patrones no encontró secretos en el árbol revisado dentro de su alcance. Se retuvo el historial con configuración cliente histórica de Firebase sin comprobar su vigencia ni si hubo compromiso. |

La [política de autenticación y seguridad](../arquitectura/autenticacion-seguridad.md)
distingue los controles locales de los pendientes de operación. H04, H06
y H08 siguen pendientes de verificación remota, incluida la exposición de
despliegues vigentes e históricos para H08. H07, H09 y H10 siguen pendientes.
5.3.3 y 5.4 no se han iniciado; este cierre no aplica cambios remotos ni
autoriza una salida a producción.

#### QA local previo de 5.3.2

Node `24.19.0`, npm `11.17.0`, Next `16.4.6` y Docker Compose `5.8.1`.
Resultados de QA sobre el conjunto de cambios de 5.3.2:

| Verificación | Resultado |
| --- | --- |
| Pruebas focalizadas de Auth | 67/67 aprobadas (subconjunto de la suite); 17 casos nuevos en el bloque. Se comprobó que 22 Server Actions privadas deniegan antes de usar datos. |
| `npm run test:auth` | 357/357 aprobadas en la ejecución final limpia, sin variables globales de prueba, tras corregir un fixture sintético. |
| `npm run test:db` y `npm run prisma:migrate:status` | 67/67 aprobadas en PostgreSQL local, con 20/20 conteos de tablas iguales antes y después; 7/7 migraciones al día. Sin migraciones nuevas. |
| Lint, TypeScript, `prisma:validate` y `prisma:generate` | Los cuatro salieron con código 0. |
| `npm ci` limpio | 529 paquetes instalados; lockfile intacto. |
| `npm run build` (dos ejecuciones) | Ambas aprobadas sin red ni credenciales; cada una informó 4/4 prerenderizados y 13 rutas privadas dinámicas. |
| `npm audit` con y sin dependencias de desarrollo | 0 vulnerabilidades en ambas auditorías. |
| Docker Compose | Configuración estática: bind dual de loopback comprobado con el puerto predeterminado (`5434`) y con `5544`; no se recreó el contenedor. |

Las pruebas de Auth usaron dobles; no contactaron el servicio real. `HEAD`
del CSV se comprobó en el proxy, no de extremo a extremo en Next.js. Este
QA no valida TLS real, caché en CDN, aislamiento en Vercel ni controles de
cuentas en Supabase.

#### Verificación local confirmada por el usuario

La comprobación posterior a la recreación fue realizada y comunicada por
el usuario; no corresponde al QA previo ni se reejecutó durante el cierre
documental.

| Verificación | Resultado confirmado por el usuario |
| --- | --- |
| Contenedor y publicación | `controltotal-postgres` recreado, en estado `healthy`, con publicaciones activas sólo en `127.0.0.1:5434` y `[::1]:5434`. |
| Persistencia | Volumen `controltotal_postgres_data` conservado en `/var/lib/postgresql`. |
| Estado de migraciones | 7/7 al día. |
| Suite local de PostgreSQL | 67/67 aprobadas; 0 fallidas, 0 omitidas y 0 canceladas. Tras el rollback, 20/20 conteos de tablas se mantuvieron intactos. |
| Excepción de cookies HTTP local | El usuario configuró `CONTROL_AUTH_LOCAL_HTTP=1` en su `.env` local. Esto confirma la configuración, no una prueba de inicio de sesión en navegador ni de sesión remota. |
