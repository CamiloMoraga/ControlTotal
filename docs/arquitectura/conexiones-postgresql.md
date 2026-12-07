# Conexiones PostgreSQL

**Estado:** 5.3.1 implementado y [validado localmente](../planificacion/roadmap.md#531--separación-de-conexiones-postgresql).
La topología remota y la matriz de permisos son criterios para 5.4, no
configuración aplicada ni autorización de despliegue. Se conserva el
esquema `public`; la aplicación accede a PostgreSQL mediante Prisma, no
por la Data API de Supabase. Supabase Auth sigue separado de este acceso.

## Variables y validación

| Variable | Consumidor | Destino y credencial |
| --- | --- | --- |
| `DATABASE_URL` | Aplicación Node.js y sus clientes de prueba | Endpoint del runtime; en remoto, rol dedicado de aplicación. |
| `DIRECT_URL` | CLI de Prisma, vía `prisma.config.ts` | Endpoint directo o, si se valida, el pooler de sesión. En remoto, secreto separado, disponible sólo al operador o job autorizado. |

No hay fallback en ninguna dirección. Ambas variables se configuran por
separado también [en local](../../README.md#postgresql-local); pueden apuntar
al mismo Docker `localhost:5434/controltotal_dev`. No usar prefijos
`NEXT_PUBLIC_`, copiar secretos a previews no autorizadas ni incorporar
credenciales a comandos, repositorio, informes o logs. El CLI puede mostrar
metadatos del destino; no imprimir, pegar ni registrar DSN completas, ni
habilitar trazas que puedan mostrarlas.

Las URLs deben usar `postgres:` o `postgresql:` con host, usuario,
contraseña y base explícitos. El puerto por defecto es `5432`; codificar
los caracteres reservados. Se rechazan fragmentos, parámetros repetidos y
claves fuera de la siguiente lista cerrada:

- Ambas: `schema=public` es opcional y se admite una sola vez.
- Runtime: `sslmode`, con los valores indicados en la tabla de TLS.
- CLI: `sslmode` y, en remoto, `sslaccept`, según la tabla de TLS.

No se admiten overrides como `host`, `port`, `user`, `database`, `options`
ni `pgbouncer=true` en la query. La validación no incluye el valor de la
URL ni de sus parámetros en los errores. Una variable vacía o de sólo
espacios se trata como ausente.

## TLS

| Destino | Runtime (`pg`) | CLI nativo (Prisma 7.10.1) |
| --- | --- | --- |
| `localhost`, `127.0.0.1` o `[::1]` | Sin TLS (`ssl: false`); `sslmode` omitido o `disable`. | `sslmode` omitido o `disable`; el config envía `sslmode=disable`. No admite `sslaccept`. |
| Fuera de loopback | Exige `sslmode=verify-full`. Usa opciones estructuradas con `ssl: { rejectUnauthorized: true }`: TLS con comprobación de certificado y nombre del servidor, según las CA confiables de Node en la plataforma. | Exige `sslmode=require&sslaccept=strict`: TLS obligatorio y validación estricta por el motor y su almacén de confianza nativo. No usar `verify-full` en este perfil del CLI. |

Los nombres de parámetros para una CA personalizada **no son
intercambiables**: `pg` interpreta `sslrootcert` en una cadena de conexión
(con configuración estructurada, se usaría `ssl.ca`); el motor nativo del
CLI usa `sslcert` para un archivo PEM de CA raíz. **Ninguno de esos
parámetros está admitido por la lista actual.** Si el endpoint exige una
CA específica, validar en 5.4 el mecanismo de confianza de cada driver
sin desactivar la verificación ni permitir plaintext remoto. El QA local
sólo comprobó la política con entradas sintéticas, no los certificados reales.

## Comandos y despliegue

| Comando | Contrato |
| --- | --- |
| `npm run prisma:generate`, `npm run prisma:validate`, `npm run build` | Funcionan sin ninguna URL ni acceso a PostgreSQL. El build no migra ni ejecuta el seed. |
| `npm run prisma:migrate:dev` | Requiere `DIRECT_URL`. Sólo para una base local de desarrollo. |
| `npm run prisma:migrate:status` | Requiere `DIRECT_URL`. Comprueba el estado en la base autorizada sin aplicar migraciones. |
| `npm run prisma:seed` | Requiere `DIRECT_URL`; reservado al flujo local autorizado. No forma parte del despliegue. |
| `npm exec -- prisma db pull --print` | Introspección del destino autorizado mediante `DIRECT_URL`, sin sobrescribir `schema.prisma`. No hay wrapper npm de introspección. |

**Futuro `prisma migrate deploy`:** sólo desde un job separado y autorizado,
con la credencial del migrador en `DIRECT_URL`. Antes de aplicar, confirmar
proyecto y entorno objetivo, endpoint y modo de conexión, TLS, base,
identidad y permisos del rol, estado de migraciones y revisión del lote.
Comprobar respaldo y plan de recuperación; serializar el job y abortar si
el preflight no coincide con lo aprobado. No ejecutar en build, arranque,
peticiones, previews ni como nuevo script npm de despliegue remoto. No
ejecutar `migrate dev` o seed como sustitutos en remoto.

## Pool y endpoints

El cliente de aplicación es un singleton de módulo en servidor Node.js; en
desarrollo se conserva además en `globalThis` entre recargas. Importar el
módulo no abre conexiones: el primer acceso a datos resuelve `DATABASE_URL`
y crea el adaptador. Los scripts y pruebas con un cliente propio deben
cerrarlo con `$disconnect()`.

El adaptador recibe `host`, `port`, `user`, `password` y `database` como
campos estructurados de `pg`, no como `connectionString` ni con valores
suplidos por `PG*`. Se rechazan `PGOPTIONS` y `PGREPLICATION` para impedir
cambios de sesión por esa vía. Prisma fija `schema: "public"`; para SQL
crudo sin nombres calificados, validar el `search_path` efectivo del rol
en 5.4. No se ejecuta `SET` por conexión o petición.

El límite inicial por pool es `max=2`, `connectionTimeoutMillis=5000` e
`idleTimeoutMillis=5000`. No es un presupuesto de producción: estimar
**instancias simultáneas × `max` + margen** para despliegues superpuestos,
jobs, administración y otros consumidores; contrastar por separado con
los límites de clientes del pooler y de conexiones backend de PostgreSQL.
[`attachDatabasePool`](https://vercel.com/kb/guide/connection-pooling-with-functions)
es una opción de Vercel para gestionar conexiones ociosas antes de la
suspensión; no está implementada y no hay una dependencia de Vercel.

| Endpoint de Supabase | Red | Uso previsto, pendiente de verificar |
| --- | --- | --- |
| Directo, `5432` | IPv6 por defecto; IPv4 con add-on (no dual-stack) | Preferido para el CLI y migraciones. |
| Supavisor de sesión, `5432` | IPv4 | Alternativa para el CLI si no alcanza el endpoint directo, previa validación; conserva el estado de sesión. |
| Supavisor de transacción, `6543` | IPv4 | Candidato a runtime Vercel con `pg`: sin sentencias preparadas nombradas ni dependencia de estado de sesión entre transacciones. No para migraciones. |

Obtener el endpoint exacto desde **Connect** en Supabase, sin deducirlo del
puerto o la región. No copiar opciones de otras versiones o drivers, como
`pgbouncer=true`: la lista actual no las acepta. Confirmar en 5.4 la
compatibilidad efectiva y el presupuesto de conexiones.

## Permisos mínimos propuestos

Matriz del **rol runtime**, derivada del uso actual de los 20 modelos, no
autorización para aplicar permisos. `S` = `SELECT`, `I` = `INSERT`,
`U` = `UPDATE`, `D` = `DELETE`. Todas las tablas listadas están en `public`.

| Modelo Prisma | Tabla | Permisos |
| --- | --- | --- |
| `Piscicultura` | `piscicultura` | S/I/U |
| `BitacoraDiaria` | `bitacora_diaria` | S/I/U |
| `Parametro` | `parametro` | S/I/U |
| `JornadaParametros` | `jornada_parametros` | S/I/U |
| `MuestraParametro` | `muestra_parametro` | S/I/U/D |
| `MedicionParametro` | `medicion_parametro` | S/I/U/D |
| `Camara` | `camara` | S/I/U |
| `IncidenciaCamara` | `incidencia_camara` | S/I/U |
| `ReporteDiario` | `reporte_diario` | Sin acceso |
| `ReporteDiarioPiscicultura` | `reporte_diario_piscicultura` | Sin acceso |
| `ReporteUnificado` | `reporte_unificado` | S/I/U |
| `ReporteUnificadoPiscicultura` | `reporte_unificado_piscicultura` | S/I/U |
| `EventoOperacional` | `evento_operacional` | S/I/U/D |
| `EventoEstanque` | `evento_estanque` | S/I/D |
| `CategoriaEvento` | `categoria_evento` | S/I/U |
| `CondicionEvento` | `condicion_evento` | S/I/U |
| `AreaOperacional` | `area_operacional` | S/I/U |
| `MotivoEvento` | `motivo_evento` | S/I/U |
| `SubmotivoEvento` | `submotivo_evento` | S/I/U |
| `Auditoria` | `auditoria` | S/I |

Totales: 18 tablas con `SELECT`, 18 con `INSERT`, 16 con `UPDATE` y 4
con `DELETE`. `FOR SHARE` y `FOR UPDATE` requieren además `UPDATE` en al
menos una columna de cada tabla bloqueada; `RETURNING` requiere `SELECT`
sobre las columnas devueltas. Las cascadas de FK no justifican por sí
mismas conceder `DELETE` sobre las tablas hijas; conservarlo sólo donde la
aplicación efectúa borrados explícitos.

- **Runtime:** `CONNECT` en la base y `USAGE` en `public`, sin ownership
  de objetos, `BYPASSRLS`, DDL ni permisos sobre secuencias o
  `_prisma_migrations`. Revisar también permisos efectivos heredados.
- **Migrador:** rol y secreto separados, limitados al job autorizado, con
  el ownership o la pertenencia al rol propietario que requieran los
  objetos gestionados y acceso a `_prisma_migrations`. Revisar las ACL de
  objetos existentes y los privilegios por defecto **de cada rol creador**:
  cambiar los defaults no corrige las ACL existentes ni cubre objetos
  creados por otro rol.
- **Exposición:** si no hay consumidores, mantener la Data API desactivada.
  Los roles `anon`, `authenticated`, `service_role` y el pseudo-rol `PUBLIC`
  no deben tener acceso a las tablas operacionales, ni por grants directos
  ni heredados. No cambiar `public` en 5.3.1. Evaluar RLS sólo si hay una
  justificación y políticas explícitas: una sesión SQL de Prisma no recibe
  automáticamente el JWT de Supabase Auth ni una identidad en `auth.uid()`.

### Referencias oficiales

- [Supabase: conexiones PostgreSQL, modos e IP](https://supabase.com/docs/guides/database/connecting-to-postgres#endpoints-and-ip-versions)
  y [limitaciones del modo transacción](https://supabase.com/docs/guides/database/connecting-to-postgres#transaction-mode-limitations).
- [Prisma 7: PostgreSQL y configuración del driver](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)
  y [node-postgres: SSL](https://node-postgres.com/features/ssl).
- [PostgreSQL 18: privilegios](https://www.postgresql.org/docs/18/ddl-priv.html)
  y [privilegios por defecto](https://www.postgresql.org/docs/18/sql-alterdefaultprivileges.html).
