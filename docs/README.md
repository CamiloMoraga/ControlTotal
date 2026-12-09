# Documentación de Control Total v2

Este índice separa **requisitos confirmados por el proyecto**, **hechos comprobados en el repositorio** y **decisiones pendientes**. El [esquema Prisma](../prisma/schema.prisma) es la fuente técnica de verdad para modelos y relaciones. El [sistema legacy](../legacy/README.md) es una referencia funcional, no una especificación definitiva.

La [Fase 4 está cerrada](planificacion/roadmap.md#cierre-de-la-fase-4): el usuario confirmó una validación manual satisfactoria de los bloques 4.1–4.10 y de Auditoría. Las guías se conservan para regresión. En la Fase 5, [5.3.1](planificacion/roadmap.md#531--separación-de-conexiones-postgresql) registra la validación local de conexiones y [5.3.2 está cerrado en alcance local](planificacion/roadmap.md#532--autenticación-sesiones-y-exposición-local), con la publicación de PostgreSQL en loopback aplicada y verificada según el usuario. H04, H06 y H08 siguen pendientes de verificación remota; 5.3.3 no se ha iniciado.

## Arquitectura y decisiones

- [Modelo de datos](arquitectura/modelo-datos.md): relaciones Prisma y diagramas.
- [Conexiones PostgreSQL](arquitectura/conexiones-postgresql.md): runtime y CLI, TLS, pool y permisos propuestos para la validación remota.
- [Autenticación y seguridad](arquitectura/autenticacion-seguridad.md): identidad, entornos, cookies, caché, logs y exposición local.
- [0001 — Separación de flujos operacionales](decisiones/0001-separacion-flujos-operacionales.md).

## Módulos

- Configuración (`/configuracion`): gestión de Pisciculturas, Parámetros, [Catálogos de Eventos](event-catalogs.md) y Cámaras.
- [Eventos operacionales](modulos/eventos.md): registro y consulta de incidencias.
- [Toma de Parámetros](modulos/parametros.md) y [Ficha de Crianza](modulos/ficha-crianza.md): registro rutinario de Santa Juana y ficha semanal derivada.
- [Reporte](modulos/reportes.md): consolidación por fecha de cierre, con exportaciones PNG y PDF.
- [Cámaras](modulos/camaras.md): catálogo, monitor y exportación PNG.
- [Bitácora](modulos/bitacora.md): registro por piscicultura y fecha, en el grupo Reportes.
- [Dashboard Operacional](modulos/dashboard.md): indicadores y gráficos de solo lectura en `/estadisticas`.
- [Histórico operacional](modulos/historico.md): consulta de registros persistidos, no de su historial de cambios.
- [Inicio operacional](planificacion/roadmap.md#validación-manual-de-inicio-410): portada privada de solo lectura.
- Auditoría (`/auditoria`): consulta transversal de cambios auditados.

## Planificación y documentación previa

- [Roadmap](planificacion/roadmap.md).
- [Catálogos de Eventos: integridad y despliegue](event-catalogs.md): notas técnicas existentes sobre la migración y las validaciones de catálogos.
