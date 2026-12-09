# Control Total V2

Nueva aplicación operacional para Control y Monitoreo de pisciculturas.

**Estado:** Fase 4 cerrada formalmente. El usuario confirmó que la validación
manual de los bloques 4.1–4.10 y de Auditoría fue satisfactoria. El
[registro de cierre](docs/planificacion/roadmap.md#cierre-de-la-fase-4) separa
esa confirmación del QA histórico. En la
[Fase 5](docs/planificacion/roadmap.md#fase-5--preparación-y-puesta-en-producción-de-control-total-v2)
se registró la línea base 5.1 y se validaron localmente 5.2 y la separación
de conexiones de 5.3.1 (parte local de H03).
[5.3.2 está cerrado en alcance local](docs/planificacion/roadmap.md#532--autenticación-sesiones-y-exposición-local):
H04 quedó parcialmente preparado, H06 se validó en local y el usuario
confirmó la aplicación y verificación de la publicación en loopback de H08.
Las verificaciones remotas de H04, H06 y H08 siguen pendientes; 5.3.3 no
se ha iniciado y no hay autorización de salida a producción.

## Stack actual

- Node.js 24 LTS y npm
- Next.js 16.4.6 con App Router y React 19.3.0
- TypeScript 5.9.3 y Tailwind CSS 4.3.3
- PostgreSQL 18 local con Docker Compose
- Prisma 7.10.1 con migraciones versionadas, `@prisma/adapter-pg` 7.10.1 y `pg` 8.23.1
- Supabase Auth con sesiones SSR en cookies (`@supabase/ssr` 0.12.7 y `@supabase/supabase-js` 2.118.0)

Las versiones de las dependencias npm se toman de `package-lock.json`.
Por seguridad, el lock fija `cross-spawn` en `7.1.2` y actualiza la rama 11 de
`minimatch` a `11.0.10` sin cambiar `3.1.5`. El override temporal de `effect`
a `3.22.6` se limita a `@prisma/config@7.10.1`, que todavía fija `3.20.0`.
Retirar el override cuando una versión oficial de Prisma incorpore la corrección
y se vuelva a validar el lockfile.

## Estructura del repositorio

- `src/app/(app)/`: páginas, layout y Server Actions de las secciones privadas.
- `src/app/(auth)/`: inicio de sesión; `src/app/api/`: Route Handler de exportación CSV. Los grupos `(app)` y `(auth)` no forman parte de las URL.
- `src/components/` y `src/lib/`: interfaz y lógica de servidor de V2.
- `prisma/`: esquema, migraciones y datos maestros de PostgreSQL.
- `tests/auth/` y `tests/db/`: pruebas de V2.
- `legacy/`: código y documentación históricos de V1, aislados de Next.js.

El HTML, CSS, JavaScript y launcher de V1 no forman parte de la aplicación V2.
La copia operativa independiente de V1 se mantiene fuera de este repositorio.

## Documentación funcional y técnica

Consultar el [índice de documentación](docs/README.md) para las [especificaciones de módulos](docs/modulos/), las [decisiones arquitectónicas](docs/decisiones/) y el [modelo de datos](docs/arquitectura/modelo-datos.md). El [roadmap](docs/planificacion/roadmap.md) distingue lo implementado de lo pendiente.

| Navegación | Módulos y rutas |
| --- | --- |
| Operación | Inicio (`/`), Parámetros (`/parametros`), Ficha de Crianza (`/parametros/ficha-crianza`), Cámaras (`/camaras`). |
| Reportes | Reporte (`/reportes`), Eventos (`/eventos`), Bitácora (`/bitacora`). |
| Análisis | Histórico (`/historico`) y Estadísticas —Dashboard Operacional— (`/estadisticas`). |
| Sistema | Configuración (`/configuracion`): Pisciculturas, Parámetros, Catálogos de Eventos y Cámaras. Auditoría (`/auditoria`). |

Fuera del menú, `/login` ofrece el inicio de sesión y `/api/parametros/ficha-crianza/csv` sirve el CSV autorizado. Las rutas `/reportes/diario` y `/reportes/unificado` redirigen al módulo único `/reportes` después de autorizar y conservan una fecha válida si se indica.

## Desarrollo local

Usar Node.js 24 LTS (indicado en `.nvmrc`) y npm. Con nvm disponible:

```bash
nvm use
npm ci
npm run prisma:generate
```

Configurar PostgreSQL local y [Supabase Auth](#supabase-auth-e-inicio-de-sesión-local)
como se indica abajo, incluida la excepción de cookies si se usa HTTP.
Después, ejecutar `npm run dev -- --hostname localhost` y abrir
[http://localhost:3000](http://localhost:3000).
El acceso requiere iniciar sesión con la cuenta autorizada en Supabase Auth.
La aplicación usa PostgreSQL mediante Prisma para los datos operacionales.
Configuración, Eventos, Parámetros, Reporte, Cámaras y Bitácora tienen
operaciones de escritura según sus respectivos contratos. Ficha de Crianza,
Inicio, Dashboard, Histórico y la interfaz de Auditoría ofrecen consultas.

## PostgreSQL local

Control Total utiliza PostgreSQL 18 en Docker durante desarrollo. Se requiere
Docker con Docker Compose. Crear `.env` a partir de `.env.example` si no existe y
configurar `POSTGRES_PASSWORD` con una contraseña exclusiva de desarrollo.
Configurar ambas variables de forma explícita, aunque apunten al mismo Docker
local sin TLS:

```env
DATABASE_URL=postgresql://controltotal:<contraseña-local-codificada>@localhost:5434/controltotal_dev?schema=public
DIRECT_URL=postgresql://controltotal:<contraseña-local-codificada>@localhost:5434/controltotal_dev?schema=public
```

Codificar los caracteres reservados de la contraseña. Conservar el `.env`
existente y no versionarlo; si falta `DIRECT_URL`, configurarla explícitamente
en el entorno local antes de usar comandos de datos del CLI. `DATABASE_URL`
es sólo para la aplicación y sus pruebas; `DIRECT_URL` es sólo para el CLI
y nunca actúa como respaldo del runtime. En entornos remotos deben tener
credenciales separadas. No mostrar ni registrar las URLs completas.
Configurar también Supabase Auth según la sección siguiente.

```bash
npm run db:up
npm run db:ps
```

Para consultar logs o detener el servicio, respectivamente:

```bash
npm run db:logs
npm run db:down
```

Datos de conexión para la extensión PostgreSQL de VS Code:

- Host: `localhost`
- Puerto: `5434`
- Base: `controltotal_dev`
- Usuario: `controltotal`
- SSL: deshabilitado (local)
- Contraseña: consultar `.env`

Compose declara el puerto `5434` por defecto (`POSTGRES_PORT`) solo en
`127.0.0.1` y `[::1]`. El usuario confirmó que `controltotal-postgres` ya
fue recreado y está operativo con ambas publicaciones en loopback; no
queda pendiente recrear ese contenedor para este cambio. Consultar el
[registro local y la guía para futuras recreaciones](docs/arquitectura/autenticacion-seguridad.md#postgresql-local).
Usar el servicio solo para desarrollo local.

El contenedor `controltotal-postgres` utiliza el volumen persistente exclusivo
`controltotal_postgres_data`, montado en `/var/lib/postgresql` según la convención
de PostgreSQL 18. Es independiente de PISDATA. `db:down` conserva el volumen;
no utilizar `docker compose down -v`, ya que elimina los datos locales.

En una base local nueva, aplicar las migraciones antes de cargar el seed:

```bash
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:dev
npm run prisma:migrate:status
npm run prisma:seed
```

El CLI lee sólo `DIRECT_URL` mediante `prisma.config.ts`. `migrate dev`,
`migrate status`, `db seed` y `db pull` (introspección; sin script npm propio)
requieren esa URL. `migrate dev` y el seed se reservan para desarrollo local;
para inspeccionar el esquema sin sobrescribirlo, usar `npm exec -- prisma db pull --print`
sólo contra el destino autorizado. `npm run prisma:validate` y
`npm run prisma:generate` funcionan sin ninguna URL ni conexión. El cliente
generado se guarda en `src/generated/prisma` y está ignorado por Git. El esquema
incluye 20 modelos y tres enums. La migración inicial
`20261008181019_init_control_total` crea las tablas, relaciones, índices y
restricciones locales; tres migraciones normalizan nombres de pisciculturas
y parámetros, otra agrega unicidad normalizada a los catálogos de eventos,
otra protege la integridad entre motivo y submotivo en Eventos y otra agrega
`BitacoraDiaria`: siete migraciones versionadas en total.
`npm run prisma:migrate:status` informa cuáles están aplicadas en la base
configurada. El seed se puede repetir sin duplicar datos y contiene sólo
datos maestros; sus catálogos de eventos se limitan a los valores predeterminados
confirmados en el código legacy. Motivos, submotivos y opciones adicionales
configuradas en Firestore siguen pendientes de confirmar.

El servicio Supabase usado actualmente es Auth, para autenticación, sesiones e
identidad. Los datos operacionales locales permanecen en PostgreSQL Docker y
se acceden mediante Prisma, no mediante la Data API. No se crean tablas de
usuarios o sesiones locales.

### Cliente Prisma y pruebas relacionales

`src/lib/prisma.ts` exporta el cliente para código de servidor Node.js. Usa el
cliente generado, `@prisma/adapter-pg` 7.10.1 y `pg`. La aplicación exige
`DATABASE_URL` al primer intento de conexión y no muestra el valor si es
inválido. El cliente `server-only` se comparte a nivel de módulo y se guarda
en `globalThis` durante desarrollo para reutilizar el pool entre recargas de
Next.js. El pool tiene hasta 2 conexiones, 5 s de espera de conexión y 5 s de
inactividad. Las operaciones privadas verifican autorización antes de acceder
a datos. El layout privado declara el runtime Node.js; no se debe importar
este módulo en Client Components ni en Proxy. Véase el
[contrato de conexiones PostgreSQL](docs/arquitectura/conexiones-postgresql.md)
para TLS, roles y presupuesto del pool.

Los scripts y pruebas crean un cliente independiente mediante
`createPrismaClient()` de `src/lib/prisma-client.ts` y siempre esperan
`$disconnect()` en `finally`. Para comprobar conexión, catálogos y relaciones:

```bash
npm run db:up
npm run prisma:migrate:status
npm run test:db
```

`test:db` requiere Node 24, dependencias instaladas, `.env` local y PostgreSQL
con el seed inicial. Antes de escribir, solo admite los hosts de loopback
`localhost`, `127.0.0.1` y `[::1]`, en el puerto `5434` y con la base
`controltotal_dev`. El único parámetro de conexión opcional es `schema=public`.
La prueba de integración ejecuta `SELECT 1`, lee cantidades de maestros y
compara los conteos de las 20 tablas antes y después. No usa Supabase ni
muestra contraseñas.
Las pruebas lógicas se pueden ejecutar por separado sin PostgreSQL con
`node --test tests/db/window.test.mjs`.

Cada escenario de escritura corre en una transacción interactiva que lanza una
excepción de control para forzar `ROLLBACK`; cualquier error inesperado también
revierte la transacción. Los errores de restricciones se aíslan con
`SAVEPOINT`/`ROLLBACK TO SAVEPOINT` dentro de ella. PostgreSQL revierte una
transacción abierta si el proceso pierde la conexión. Las pruebas lógicas de
ventanas usan `America/Santiago` y el runner nativo de Node; no requieren `tsx`
ni la base en la invocación aislada de arriba. Ningún fixture se confirma y
se conservan los registros preexistentes. No usar `prisma migrate reset` ni
eliminar el volumen Docker.

La migración `20261128120000_evento_operacional_integridad` protege la combinación
`motivoId`/`submotivoId` con una clave foránea compuesta hacia
`submotivo_evento(id, motivo_id)` y un `CHECK` que exige motivo si hay submotivo.
La actividad de las referencias nuevas se valida en el servicio; las referencias
inactivas históricas siguen visibles y se pueden conservar.

## Supabase Auth e inicio de sesión local

Conservar el `.env` existente. Para una instalación nueva, copiar `.env.example`
y configurar estas variables sin versionar credenciales:

```env
NEXT_PUBLIC_SUPABASE_URL=<URL del proyecto Supabase>
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<clave publicable del proyecto>
CONTROL_USER_EMAIL=<correo de la cuenta autorizada>
```

Se utiliza exclusivamente la clave publicable; no configurar claves de servicio
ni claves secretas en el cliente. Mantener `DATABASE_URL` y `DIRECT_URL`
apuntando a PostgreSQL Docker en `localhost:5434` para desarrollo local.

El proyecto Supabase remoto debe estar activo y accesible para permitir el
inicio de sesión local y verificar sesiones existentes. La cuenta debe existir
previamente en Supabase Auth. La aplicación no ofrece registro público ni
recuperación de contraseña. Es recomendable deshabilitar nuevos registros en la
configuración de Auth del proyecto si sólo se utilizará la cuenta existente.

Para usar HTTP en loopback con `next dev`, activar explícitamente
`CONTROL_AUTH_LOCAL_HTTP=1` en el entorno local y abrir
[localhost:3000](http://localhost:3000) tras ejecutar `npm run dev -- --hostname localhost`.
No usar esa excepción en interfaces de red; con HTTPS, dejarla desactivada.
Al ingresar correo y contraseña en `/login`, el servidor llama `signInWithPassword` y después
`getUser()` para comprobar la identidad y su correo contra `CONTROL_USER_EMAIL`.
La comparación elimina espacios en los extremos y no distingue mayúsculas;
no acepta alias ni direcciones alternativas. Una configuración vacía, otra
cuenta o una verificación fallida deniegan el acceso. Si se creó una sesión
para una cuenta no autorizada, se intenta cerrarla y limpiar sus cookies.

`@supabase/ssr` administra las cookies en servidor. Son `HttpOnly`,
`SameSite=Lax`, de host y ruta `/`, con `Secure` por defecto. Una sesión de
la versión anterior puede requerir un nuevo inicio de sesión aprobado.
`src/proxy.ts` llama
`getClaims()` para verificar/renovar tokens, sincroniza cookies de request y
response y aplica cabeceras para impedir caché compartida. El layout y cada
página privada llaman `requireAuthorizedUser()`, que comprueba el estado actual
mediante `getUser()`. El resultado sólo se deduplica durante el mismo render.
Un usuario autorizado en `/login` vuelve a `/`; los demás ven el formulario.
Si el proxy no pudo verificar el token por una indisponibilidad de Auth,
`/login?reason=unavailable` muestra el aviso sin regresar a la ruta que falló,
incluso si la consulta de usuario responde durante una caída parcial del servicio.

El botón **Cerrar sesión** usa una Server Action y `signOut({ scope: "local" })`;
intenta limpiar las cookies del proyecto, invalida la caché de navegación y
redirige a `/login`. Si el cierre remoto no se confirma, se intenta igualmente
la limpieza local; si esta falla, el aviso pide reintentar sin afirmar que la
sesión se cerró.

Cada Server Action que lea o modifique información privada debe comprobar
autorización con `requireAuthorizedUser()` antes de usar Prisma. Los Route
Handlers también deben autorizar por sí mismos; el CSV de Ficha de Crianza
usa `getAuthorization()` para responder con códigos HTTP en vez de redirigir.
Pasar por el layout o por el proxy no autoriza esas operaciones.

La [política de autenticación y seguridad](docs/arquitectura/autenticacion-seguridad.md)
detalla el bloqueo en Preview conocido, los límites de la protección y la
validación pendiente por ambiente.

### Pruebas de autenticación, dominio e interfaz

```bash
npm run test:auth
```

Las pruebas usan el runner nativo de Node y TypeScript ya instalado, con dobles
de Supabase y Next.js. No utilizan credenciales ni modifican cuentas reales.
Cubren autorización, formularios, redirecciones, logout, páginas privadas y
renovación/expiración simuladas con sincronización de cookies. La suite
también contiene pruebas de dominio e interfaz; sus dobles y renderizados
estáticos no sustituyen la comprobación en un navegador real.

Verificación manual con la cuenta de pruebas existente (contraseña sólo en el
navegador, nunca en scripts ni en el repositorio):

1. Abrir una ventana privada y entrar a `http://localhost:3000`: debe ir a `/login`.
2. Probar una contraseña incorrecta: debe mostrar un error genérico.
3. Ingresar con la cuenta autorizada: debe redirigir a `/` y mostrar su correo.
4. Navegar por todos los módulos, recargar y visitar `/login`: debe volver a `/`.
5. Cerrar sesión, usar Atrás, abrir una ruta privada y recargar: debe exigir login.
6. Si ya existe otra cuenta de pruebas, intentar ingresar: debe denegar acceso y
   limpiar su sesión local. No crear ni modificar cuentas para esta prueba.
7. Para observar renovación real, mantener abierta la sesión hasta el vencimiento
   normal del access token y navegar/recargar. Revisar que siga autenticada y que
   se actualicen cookies sin copiar sus valores. Si vence también la sesión o se
   eliminan sus cookies en DevTools, una ruta privada debe volver a `/login`.
8. Comprobar que una caída de Supabase no permita acceder a páginas privadas.

## Validación y ejecución de producción

```bash
nvm use
npm ci
npm run lint
npm run build
npm run start
```

`npm ci` instala según el lockfile. `npm run build` ejecuta explícitamente
`npm run prisma:generate && next build --webpack`; no requiere `DATABASE_URL`,
`DIRECT_URL` ni acceso al PostgreSQL operacional. Ni la instalación ni el build
ejecutan migraciones o seed. Un futuro `prisma migrate deploy` se ejecutará
sólo en un [job autorizado con preflight](docs/arquitectura/conexiones-postgresql.md#comandos-y-despliegue),
no desde el build ni desde un script npm remoto nuevo. Configurar PostgreSQL y
Supabase Auth para usar la aplicación.
`npm run start` sirve la compilación de producción en el puerto 3000.
Los scripts de desarrollo y compilación utilizan Webpack.

## Legacy

El sistema anterior basado en Firebase se conserva en `legacy/` solamente como
referencia funcional y técnica. Incluye una instantánea de su código, pruebas
históricas y notas de auditoría; no se integra con V2 ni se usa como aplicación
operativa desde este repositorio. Sus configuraciones de acceso fueron saneadas.

No se migrarán datos históricos desde Firebase hacia PostgreSQL. La nueva base
comenzará desde cero a partir de la puesta en marcha de Control Total v2.

Las instrucciones y notas anteriores se conservaron en
[legacy/README-aplicacion-anterior.md](legacy/README-aplicacion-anterior.md).
Describen exclusivamente el sistema histórico. Consultar también
[legacy/README.md](legacy/README.md) y el
[inventario de limpieza](legacy/INVENTARIO-LIMPIEZA.md).
