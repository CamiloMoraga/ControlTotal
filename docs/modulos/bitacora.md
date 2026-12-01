# Bitácora

**Estado:** Pendiente (bloque futuro). La implementación y el modelo de datos siguen pendientes.

## Requisitos confirmados

- La Bitácora irá en el grupo **Reportes** de la barra lateral, junto a **Reporte Diario**, **Reporte Unificado** y **Eventos**. Aún no tiene ruta ni enlace activo.
- La bitácora será diaria por piscicultura y se limitará a **Rahue** (`RAHUE`), **PCC** (`PCC`) y **Santa Juana** (`SANTA_JUANA`).
- El registro será principalmente en texto libre porque las actividades varían de un día a otro. Incluye rutinas, tratamientos, vacunaciones, muestreos, fotoperiodo, ajustes operativos y observaciones generales.
- En una emergencia, la prioridad es poder consultar el personal asignado al **turno tarde**, al **turno noche** y a **cabaña / permanencia nocturna** para saber a quién contactar.
- De acuerdo con el [ADR 0001](../decisiones/0001-separacion-flujos-operacionales.md), el registro de actividades diarias y del personal de turno no sustituye el registro de fallas, alarmas e incidencias en [`EventoOperacional`](eventos.md) ni la [toma rutinaria de parámetros de Santa Juana](parametros.md).

## Decisiones pendientes

- Definir el formato de captura: un único campo de texto libre por piscicultura y día, o campos de texto opcionales para **Turno tarde**, **Turno noche** y **Cabaña / Permanencia**, más un campo de texto libre para las actividades.
- Evaluar, para las tres pisciculturas, si la Bitácora debe compartir o alimentar los campos existentes `cabana`, `tarde`, `noche` y `novedades` de `ReporteUnificadoPiscicultura` en [Reporte Unificado](reportes.md) para evitar la doble digitación, o si debe tener un modelo Prisma propio (`BitacoraDiaria` o similar). Ninguna opción está aprobada.
- Definir la ruta definitiva, la navegación por fecha y el acceso al historial.
- Decidir si se permitirá la edición retroactiva, si habrá guardado automático o explícito y si los cambios deberán registrarse en `Auditoria`.
- Decidir si se necesita una vista rápida y si se ofrecerán opciones para copiar o exportar el contenido.
