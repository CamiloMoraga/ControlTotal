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
| Bloque 4.4: Toma de Parámetros y Ficha de Crianza (4.4.1–4.4.3) | **Completado** | Backend, registro diario con correcciones 4.4.2b, consulta semanal y exportaciones. El usuario confirmó la validación en navegador, la apertura del CSV en Excel y el PDF detallado horizontal. Véanse [Toma de Parámetros](../modulos/parametros.md) y [Ficha de Crianza](../modulos/ficha-crianza.md). |
| Bloque 4.5.1: Reporte — contrato y backend | Implementado técnicamente; solo falta la validación manual en navegador | Ventana en Santiago, lectura consolidada y guardado parcial con revisión global y auditoría. Véase [Reporte](../modulos/reportes.md#contrato-del-backend-451). |
| Bloque 4.5.2: Reporte — interfaz y exportación | Implementado técnicamente; solo falta la validación manual en navegador | Módulo único `/reportes`, respaldo de fecha, barra de formato compartida, autoguardado secuencial y diseños diferenciados de PNG general e individual, además de PDF. Véase [Interfaz y exportación](../modulos/reportes.md#interfaz-y-exportación-452) y [validación del bloque](../modulos/reportes.md#validación-del-bloque-45). |
| Bloque 4.6.1: Cámaras — documentación y backend | Implementado técnicamente; QA pendiente | Catálogo, monitor, notas e incidencias auditadas. Véase el [contrato de Cámaras](../modulos/camaras.md#461--documentación-y-backend). |
| Bloque 4.6.2: Cámaras — interfaz y PNG | Implementado técnicamente; QA y validación manual en navegador pendientes | Configuración, monitor y PNG general e individual de cámaras afectadas, con copia y descarga. Véase la [validación de Cámaras](../modulos/camaras.md#validación-pendiente-en-navegador). |
| Bloque 4.7.1: Bitácora — esquema y backend | **Implementado técnicamente**, con QA automatizado aprobado | Registro por piscicultura y fecha civil, guardado parcial con revisión y auditoría transaccional. Véase la [validación del 4.7.1](../modulos/bitacora.md#validación-del-471). |
| Bloque 4.7.2: Bitácora — interfaz | **Implementado técnicamente**, con QA automatizado aprobado | Vista `/bitacora` en Reportes, campos autoexpandibles, formato de Actividades, autoguardado y copia. Véase el [QA del 4.7.2](../modulos/bitacora.md#qa-automatizado-del-472). |
| Cierre formal del bloque 4.7: Bitácora | Pendiente de validación en navegador | Ejecutar la [guía de validación manual](../modulos/bitacora.md#validación-pendiente-en-navegador) antes de cerrar el bloque. |
| Bloque 4.8.1: Dashboard Operacional — backend | **Implementado técnicamente**, con QA automatizado aprobado | Consulta de eventos de solo lectura y agregación temporal en Santiago, sin migraciones. Véase el [contrato del backend](../modulos/dashboard.md#contrato-del-backend-481). |
| Bloque 4.8.2: Dashboard Operacional — interfaz | **Implementado técnicamente**, con QA automatizado aprobado | Vista privada `/estadisticas` con filtros, indicadores y gráficos nativos. Exportación postergada, sin ruta asignada. Véase el [QA automatizado](../modulos/dashboard.md#qa-automatizado-del-bloque-48). |
| Cierre formal del bloque 4.8: Dashboard Operacional | Pendiente únicamente de validación manual en navegador | Ejecutar la [guía de validación manual](../modulos/dashboard.md#validación-manual-pendiente-en-navegador). |

No se asignan números de bloque a las funcionalidades cuyo orden aún no está definido. La [documentación de módulos](../README.md#módulos) distingue requisitos confirmados y decisiones pendientes.
