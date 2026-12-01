# Bitácora

**Estado:** Pendiente (bloque futuro). La funcionalidad está registrada, pero sus requisitos, modelo de datos e implementación siguen pendientes.

## Ubicación confirmada

La única decisión confirmada es su ubicación futura en el grupo **Reportes** de la barra lateral, junto a **Reporte Diario**, **Reporte Unificado** y **Eventos**. Actualmente no existe una ruta ni un enlace activo de Bitácora.

## Decisiones pendientes

- Definir el objetivo y los tipos de entrada: novedades por turno, traspasos, observaciones u otros.
- Definir el alcance por piscicultura: si cubre todas las pisciculturas y si tendrá una vista global.
- Definir la relación con [Eventos](eventos.md), Reporte Diario y Reporte Unificado, sin duplicar las incidencias originales. Véanse [Reportes](reportes.md) y el [ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md).
- Diseñar el modelo relacional en PostgreSQL mediante Prisma, incluidas las relaciones y restricciones que requiera el alcance aprobado.
- Definir la ruta definitiva, los filtros, los permisos de edición y las reglas de auditoría, y evaluar posibles exportaciones.
