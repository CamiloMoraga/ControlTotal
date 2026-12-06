# Documentación de Control Total v2

Este índice separa **requisitos confirmados por el proyecto**, **hechos comprobados en el repositorio** y **decisiones pendientes**. El [esquema Prisma](../prisma/schema.prisma) es la fuente técnica de verdad para modelos y relaciones. El [sistema legacy](../legacy/README.md) es una referencia funcional, no una especificación definitiva.

## Arquitectura y decisiones

- [Modelo de datos](arquitectura/modelo-datos.md): relaciones Prisma y diagramas.
- [0001 — Separación de flujos operacionales](decisiones/0001-separacion-flujos-operacionales.md).

## Módulos

- [Toma de Parámetros](modulos/parametros.md).
- [Ficha de Crianza](modulos/ficha-crianza.md).
- [Eventos operacionales](modulos/eventos.md).
- [Cámaras](modulos/camaras.md): catálogo y monitor; interfaz y exportación PNG pendientes.
- [Reportes](modulos/reportes.md): requisitos sujetos a revisión antes de implementar.
- [Bitácora](modulos/bitacora.md): bloque futuro pendiente, previsto en el grupo Reportes.
- [Dashboard Operacional](modulos/dashboard.md): diseño aprobado; implementación pendiente.
- [Histórico operacional](modulos/historico.md): backend de solo lectura completado técnicamente; interfaz pendiente.

## Planificación y documentación previa

- [Roadmap](planificacion/roadmap.md).
- [Catálogos de Eventos: integridad y despliegue](event-catalogs.md): notas técnicas existentes sobre la migración y las validaciones de catálogos.
