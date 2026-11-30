# Roadmap

Este registro distingue el historial indicado por el proyecto de lo comprobable hoy en código. **Implementado técnicamente** no implica **validado manualmente** ni aprobación de reglas operacionales pendientes.

| Hito | Estado | Evidencia o siguiente paso |
| --- | --- | --- |
| Bloques 0–3.2 | Completados según el historial del proyecto | El repositorio conserva esquema, migraciones, autenticación y pruebas; no se infiere de ello validación manual completa. |
| Bloque 4.1: Gestión de Pisciculturas y Parámetros | Implementado técnicamente | Administración en Configuración; no es la toma rutinaria. |
| Módulo de Auditoría | Implementado técnicamente | Consulta en la ruta de Auditoría. |
| Bloque M.1: actualización de dependencias y seguridad | Completado según el historial del proyecto | Actualización reflejada en commits previos. |
| Bloque M.2: actualización de Next.js | Completado | `next` y `eslint-config-next` en `16.4.6` en el manifiesto y el lockfile. |
| Bloque 4.2: Catálogos de Eventos | **Completado**, incluida la validación manual de la interfaz confirmada por el usuario | Cinco catálogos implementados; 61/61 pruebas de autenticación y 11/11 de base de datos aprobadas, con build, TypeScript, lint y migraciones al día según el cierre del bloque. |
| Bloque 4.3: Eventos operacionales (4.3.1–4.3.4) | **Completado**, con validación manual en navegador confirmada por el usuario | Registro y consulta, interfaz `/eventos`, control de revisión y eliminación física auditada. El cierre de 4.3.4 reportó 116/116 pruebas aprobadas. Véase la [validación del cierre](../modulos/eventos.md#validación-del-cierre). |
| Bloque 4.4.1: backend de Parámetros y Ficha de Crianza | Implementado técnicamente; cierre pendiente | Validación, consultas, acciones, revisiones y cálculo en PostgreSQL/servidor según [Parámetros](../modulos/parametros.md) y [Ficha de Crianza](../modulos/ficha-crianza.md). Sin cambios de esquema. |
| Bloque 4.4.2: interfaz de Toma de Parámetros y corrección 4.4.2b | Implementados técnicamente; cierre pendiente | Registro diario y navegación en `/parametros`, con correcciones de guardado automático y toma de oxígeno. Véanse [Interfaz de 4.4.2](../modulos/parametros.md#interfaz-de-442) y [Configuración y correcciones de 4.4.2b](../modulos/parametros.md#configuración-y-correcciones-442b). |
| Bloque 4.4.3: interfaz de Ficha de Crianza | Implementado técnicamente; cierre pendiente | La ruta protegida `/parametros/ficha-crianza` ofrece navegación semanal, resumen, anexo horario, modo captura, CSV e impresión/PDF. Queda pendiente validar manualmente en navegador y Excel. Véase [Ficha de Crianza](../modulos/ficha-crianza.md). |
| Reportes | Requisitos pendientes de revisión | Revisar Reportes Diarios y Unificados antes de diseñar o implementar. |
| Dashboard Operacional | Pendiente | Bloque futuro; [diseño funcional y visual](../modulos/dashboard.md) aprobado, sin implementación. |

No se asignan números de bloque a las funcionalidades cuyo orden aún no está definido. La [documentación de módulos](../README.md#módulos) distingue requisitos confirmados y decisiones pendientes.
