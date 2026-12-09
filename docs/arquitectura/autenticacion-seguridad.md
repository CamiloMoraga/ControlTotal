# Autenticación y seguridad

**Estado:** [5.3.2 cerrado en alcance local](../planificacion/roadmap.md#532--autenticación-sesiones-y-exposición-local).
H04 quedó parcialmente preparado, H06 se validó localmente y el usuario
confirmó la aplicación y verificación de la publicación en loopback de H08.
Las verificaciones remotas de H04, H06 y H08 siguen pendientes. Este
documento no autoriza cambios en Supabase o Vercel, recrear contenedores
ni salir a producción.

## Identidad y autorización

- Supabase Auth autentica. El login usa `signInWithPassword()` y la decisión
  de acceso usa `getUser()` en servidor. Se compara el correo devuelto por
  Auth con `CONTROL_USER_EMAIL`, quitando espacios de los extremos e ignorando
  mayúsculas, sin resolver alias. No se confía en el correo del formulario.
  Se devuelve sólo el ID de Supabase y el correo verificado; el ID no es un
  criterio de acceso en esta versión. No se crean usuarios, sesiones ni
  roles de aplicación en PostgreSQL.
- Proxy usa `getClaims()` para verificar y renovar la sesión; los claims no
  autorizan acceso a datos. Cada Server Action privada autoriza por sí misma
  antes de acceder a los datos; el CSV hace lo mismo. Un layout protegido no
  sustituye esos controles. La deduplicación de `getUser()` se limita al
  mismo render.
- Si el correo permitido falta o no tiene un formato válido, se bloquea
  antes de inicializar el cliente de Auth. Una sesión ausente, una cuenta
  distinta o una verificación fallida no conceden acceso.

| Opción H04 | Decisión |
| --- | --- |
| **A — Correo normalizado** | Vigente en 5.3.2. Es suficiente para mantener el contrato local de una sola cuenta, pero el correo puede cambiar o reasignarse. |
| **B — UUID individual de Supabase Auth** | Recomendación futura para una sola cuenta. El UUID distingue cuentas con el mismo correo en distintos momentos, pero debe corresponder al proyecto y a la identidad autorizados. No está implementado. |
| **C — UUID y correo (AND)** | Exige que coincidan ambos para reducir el riesgo de reasignación del correo. Requiere mantener dos valores: un cambio de correo bloquea el acceso hasta actualizar su provisión, y una configuración incompleta deniega. Puede usarse como transición o como regla permanente si se aprueba. No está implementada. |

Para pasar de A a B, confirmar por un canal autorizado el proyecto de cada
ambiente y el UUID de la cuenta en ese proyecto. Validar primero la
coincidencia de **correo y UUID** obtenidos de `getUser()` (AND): si falta
un valor o no coincide, denegar. No usar `OR` ni fallback a correo. El
retiro posterior del requisito de correo requiere una decisión y validación
explícitas; no degradar a A automáticamente ante una configuración
incompleta o una recreación de la cuenta.

No hay registro público ni recuperación de contraseña en V2. Antes de
producción, verificar en el proyecto Supabase correcto la política de altas,
la recuperación operada por un responsable, el retiro de acceso, la
revocación y las cuentas autorizadas. No crear cuentas ni cambiar políticas
como parte de este bloque.

## Entornos y despliegues

`VERCEL_ENV === "preview"` bloquea el acceso a Supabase en Proxy y en el
cliente servidor antes de cualquier llamada, incluidos login y logout; la
limpieza local de logout no necesita red si se puede identificar el proyecto.
La autorización central también deniega: las rutas privadas no llegan a
Prisma y el CSV responde `503` sin redirigir. No se interpreta `NODE_ENV`
como ambiente de despliegue: un Preview también puede ejecutar un build de
producción. Si falta la metadata o el valor no es `preview`, no se activa
esta regla específica. No es una frontera de aislamiento independiente ni
introduce nueva infraestructura.

| Ambiente | Auth y configuración de acceso | PostgreSQL y protección |
| --- | --- | --- |
| Development | Entorno local no versionado, con la URL y la clave publicable del proyecto autorizado y `CONTROL_USER_EMAIL` sólo en servidor. Usar una cuenta de prueba autorizada. Para HTTP local, aplicar sólo la excepción de cookies indicada más abajo. | PostgreSQL Docker local. `DATABASE_URL` para la app y `DIRECT_URL` sólo para el CLI autorizado. No reutilizar secretos de producción. |
| Preview | Sin configuración ni credenciales de Auth por defecto; ningún acceso a la cuenta o al proyecto de producción. Mantener el bloqueo en código como segunda barrera. | Sin `DATABASE_URL` ni `DIRECT_URL`. Verificar que no hereda variables de Production y restringir el acceso al despliegue con la protección aprobada de Vercel. No se habilita un entorno de datos para Preview en este bloque. |
| Production | Pendiente de validar y autorizar: proyecto y cuenta correctos, HTTPS y configuración scoped sólo a Production. Confirmar accesos del proyecto de Vercel, ambientes y URLs objetivo. | Sólo `DATABASE_URL` del rol de runtime en la app. `DIRECT_URL` no se carga en la app ni en los ambientes de Vercel; se reserva al CLI del operador o job separado y autorizado. Véase [Conexiones PostgreSQL](conexiones-postgresql.md#comandos-y-despliegue). |

`NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` no son
secretos: Next puede incorporarlas al artefacto del build. Revisar el destino
de build y sus variables antes de publicar o promover; editar variables no
corrige artefactos o despliegues anteriores. No usar claves secretas o de
servicio en V2 ni exponer credenciales de base de datos o configuración
privada con `NEXT_PUBLIC_`. No incorporar secretos a código, artefactos,
logs ni reportes.

Antes de cualquier despliegue, inventariar dominios, aliases y URLs directas,
incluidas las de despliegues históricos. Confirmar quién puede acceder a cada
destino y que la protección cubre las URLs relevantes, no sólo el alias
principal. Si un despliegue previo quedó fuera de protección o recibió
variables incorrectas, restringirlo o retirarlo sólo mediante el procedimiento
autorizado; no asumir que el bloqueo nuevo es retroactivo.

## Cookies, sesión y logout

- Servidor y Proxy aplican `HttpOnly`, `SameSite=Lax`, `Path=/`, alcance de
  host (sin `Domain`) y `Secure` por defecto. La única excepción es
  `CONTROL_AUTH_LOCAL_HTTP=1`, para `next dev` en HTTP local de loopback,
  sin metadata de Vercel. No se deduce de `Host` ni de cabeceras de proxy:
  quien habilita la excepción debe servir sólo en loopback. Con HTTPS,
  dejarla desactivada; `next start` no habilita cookies sin `Secure`.
- No se cambia la vigencia normal ni el fraccionamiento de cookies de
  `@supabase/ssr`. Proxy sincroniza la renovación de request a response,
  preservando los chunks y las cabeceras aplicables. Se retiró el wrapper
  del navegador porque no tenía consumidores. Sesiones anteriores pueden
  requerir un nuevo login con una cuenta de prueba aprobada.
- Logout usa `signOut({ scope: "local" })` e intenta expirar sólo la cookie
  base y los chunks numéricos del proyecto, con la misma política, sin
  borrar cookies ajenas. Invalida la caché de navegación. `logout-local`
  indica que no se pudo confirmar el cierre remoto; `logout-failed` indica
  que no se pudo confirmar la limpieza local y permite reintentar. Las
  razones de `/login` se limitan a una lista permitida: la query no prueba
  que el cierre haya tenido éxito.
- La limpieza local sólo retira las cookies de ese navegador. El cierre
  remoto confirmado de la sesión apunta a revocar su **refresh token**;
  un **access token** ya emitido por el proveedor puede seguir vigente
  hasta expirar. No asumir revocación inmediata de cada JWT, ni cierre
  de otras sesiones, ni revocación remota cuando sólo hubo limpieza local.

## CSRF, caché y logs

- Se mantiene la protección de origen de Next.js para Server Actions:
  las mutaciones usan `POST` y Next comprueba `Origin` frente a `Host` o
  `X-Forwarded-Host`. No se amplían los orígenes permitidos. Validar el
  forwarding de esos encabezados en el despliegue aprobado. `SameSite=Lax`
  complementa este control; no sustituye la autorización de cada acción.
- Proxy aplica `Cache-Control: private, no-store, max-age=0, must-revalidate`,
  `Pragma: no-cache` y `Expires: 0` a las respuestas privadas y redirecciones
  que gestiona. Los `GET` y `HEAD` del CSV preservan el contrato exacto
  `Cache-Control: no-store` del handler y sus respuestas HTTP sin redirigir.
  Los recursos estáticos públicos excluidos del matcher no reciben esa
  política; no colocar información privada en ellos. Falta validar el
  resultado observable detrás de HTTPS/CDN.
- `next.config.ts` desactiva en desarrollo los logs de argumentos de
  Server Functions y de solicitudes entrantes (incluidas sus URLs), y el
  reenvío de la consola del navegador al terminal. Los filtros actuales
  siguen usando la query; no añadir datos sensibles a las URLs ni capturar
  payloads, argumentos, cookies, tokens o credenciales para depurar. No se
  garantiza la sanitización de logs de dependencias, navegador, proxy/CDN
  o plataforma, ni se reescriben logs históricos.

## PostgreSQL local

`compose.yaml` declara `127.0.0.1:${POSTGRES_PORT:-5434}:5432` y
`[::1]:${POSTGRES_PORT:-5434}:5432`, sin cambiar credenciales, volumen ni
esquema. El QA previo comprobó el YAML renderizado con variables sintéticas,
no la publicación en ejecución. Después, el usuario confirmó que
`controltotal-postgres` fue recreado, está `healthy` y publica sólo en
`127.0.0.1:5434` y `[::1]:5434`, con el volumen `controltotal_postgres_data`
conservado en `/var/lib/postgresql`. No queda pendiente recrear este
contenedor por H08. El [registro de verificación del usuario](../planificacion/roadmap.md#verificación-local-confirmada-por-el-usuario)
también recoge la comprobación de PostgreSQL y la configuración de la
excepción de cookies HTTP local.

Para una futura recreación del servicio local, pedir autorización y
coordinar una ventana. Confirmar contexto Docker, proyecto, contenedor,
puerto, versión de Engine y volumen existente. Revisar sólo
la configuración de puertos sin imprimir variables o credenciales.
Recrear el servicio autorizado conservando el volumen y verificar que
las publicaciones activas queden sólo en loopback y que la conexión local
siga funcionando. No usar `down -v`, reset ni migraciones para este cambio.
Si no es viable el loopback IPv6, ajustar explícitamente a `127.0.0.1`
con aprobación y configurar el cliente local para IPv4; jamás omitir la IP
del bind como alternativa.

[Docker advierte](https://docs.docker.com/engine/network/port-publishing/#publishing-ports)
que, en versiones de Engine anteriores a 28.0.0, hosts del mismo segmento L2
pueden alcanzar puertos publicados en localhost. Verificar **Engine**, no
sólo Compose, antes de confiar en el bind; no usar el servicio en redes
no confiables.

## Revisión acotada del repositorio

La revisión por patrones de Security no encontró secretos en el HEAD
vigente dentro del alcance revisado. Identificó configuración cliente
histórica de Firebase en tres archivos de `ef3628ac`, sustituida en
`6bca6bc`. No forma parte de lo publicado por V2. No se reproducen sus
valores ni se verificó su vigencia o si hubo compromiso; el historial se
retuvo sin reescritura.

## Referencias oficiales

- [Supabase Auth: sesiones](https://supabase.com/docs/guides/auth/sessions)
  y [`signOut`](https://supabase.com/docs/reference/javascript/auth-signout).
- [Vercel: variables de sistema](https://vercel.com/docs/environment-variables/system-environment-variables)
  y [protección de despliegues](https://vercel.com/docs/deployment-protection).
- [Next.js: seguridad de datos](https://nextjs.org/docs/app/guides/data-security)
  y [opciones de logging](https://nextjs.org/docs/app/api-reference/config/next-config-js/logging).
