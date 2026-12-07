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
| Bloque 4.6: Cámaras (4.6.1–4.6.2) | **Cerrado** | Catálogo, monitor, notas e incidencias auditadas, y PNG general e individual de cámaras afectadas con copia y descarga. Hay pruebas en el repositorio; queda por documentar el [QA automatizado focalizado](../modulos/camaras.md#qa-automatizado-y-regresión) en la auditoría previa a producción. |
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

Es la siguiente etapa y no se inicia con este cierre. Su planificación detallada se realizará después de la auditoría previa a producción.
