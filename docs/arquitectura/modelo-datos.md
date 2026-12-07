# Modelo de datos relevante

**Fuente técnica:** [esquema Prisma](../../prisma/schema.prisma) y [migraciones](../../prisma/migrations/). Al cierre de Fase 4, el repositorio contiene 20 modelos, tres enums y siete migraciones versionadas. Los diagramas muestran relaciones existentes, no una propuesta de nuevos modelos. `||` indica el lado único, `o|` una referencia opcional y `o{` una colección que puede estar vacía.

## Parámetros

```mermaid
erDiagram
    Piscicultura ||--o{ JornadaParametros : tiene
    JornadaParametros ||--o{ MuestraParametro : contiene
    MuestraParametro ||--o{ MedicionParametro : contiene
    Parametro ||--o{ MedicionParametro : identifica
```

`JornadaParametros` es única por piscicultura y fecha. `MuestraParametro` es única por jornada, sistema y hora. `MedicionParametro` es única por muestra, parámetro y punto; su `valor` decimal es obligatorio. Una ausencia no se guarda como cero para el cálculo de promedios. La jornada dispone de `configuracion` JSON opcional, sin mediciones.

El servicio de [Toma de Parámetros](../modulos/parametros.md) restringe la operación a Santa Juana; el esquema no impone ese centro en la FK. La [Ficha de Crianza](../modulos/ficha-crianza.md) se deriva de esas mediciones y no se persiste como una tabla aparte.

## Eventos y catálogos

```mermaid
erDiagram
    Piscicultura ||--o{ EventoOperacional : registra
    EventoOperacional ||--o{ EventoEstanque : asocia
    Parametro o|--o{ EventoOperacional : referencia
    CategoriaEvento o|--o{ EventoOperacional : clasifica
    CondicionEvento o|--o{ EventoOperacional : clasifica
    AreaOperacional o|--o{ EventoOperacional : clasifica
    MotivoEvento o|--o{ EventoOperacional : clasifica
    MotivoEvento ||--o{ SubmotivoEvento : contiene
    SubmotivoEvento o|--o{ EventoOperacional : clasifica
```

Las referencias de `EventoOperacional` a parámetros y catálogos son opcionales. `EventoEstanque` usa clave compuesta `eventoId` y `estanque`. La FK de motivo es individual y la de submotivo usa `(submotivoId, motivoId)` para garantizar la pertenencia; un `CHECK` exige motivo si hay submotivo. La actividad de las nuevas referencias se comprueba en el servicio; véase [Eventos](../modulos/eventos.md).

## Reportes

```mermaid
erDiagram
    ReporteDiario ||--o{ ReporteDiarioPiscicultura : contiene
    Piscicultura ||--o{ ReporteDiarioPiscicultura : corresponde
    ReporteUnificado ||--o{ ReporteUnificadoPiscicultura : contiene
    Piscicultura ||--o{ ReporteUnificadoPiscicultura : corresponde
    ReporteUnificado o|--o{ EventoOperacional : origen_opcional
```

`ReporteDiarioPiscicultura` y `ReporteUnificadoPiscicultura` son únicos por reporte y piscicultura. `ReporteDiario` es único por fecha y turno; `ReporteUnificado` es único por fecha de emisión. El [módulo único Reporte](../modulos/reportes.md) utiliza `ReporteUnificado` y `ReporteUnificadoPiscicultura`; los dos modelos `ReporteDiario*` permanecen en el esquema, fuera de ese flujo. Las rutas `/reportes/diario` y `/reportes/unificado` redirigen a `/reportes`, conservando una fecha válida si se proporciona.

`EventoOperacional.reporteOrigenId` es opcional y apunta a `ReporteUnificado`. **No existe una relación Prisma entre `EventoOperacional` y `ReporteDiario`**, ni una tabla que duplique eventos por cada reporte que los muestre. La aparición de un evento en una ventana es una consulta temporal, no una nueva relación persistida.

## Cámaras y Bitácora

```mermaid
erDiagram
    Piscicultura ||--o{ Camara : tiene
    Camara ||--o{ IncidenciaCamara : registra
    Piscicultura ||--o{ BitacoraDiaria : registra
```

En [Cámaras](../modulos/camaras.md), un índice parcial permite como máximo una incidencia abierta por cámara y un `CHECK` exige que el fin sea posterior al inicio cuando existe. El estado actual se deriva de la incidencia abierta.

[Bitácora](../modulos/bitacora.md) guarda un registro por piscicultura y fecha civil en `BitacoraDiaria`. No depende de Reportes, Eventos ni de la toma de Parámetros.

## Consultas y auditoría

Inicio, [Dashboard Operacional](../modulos/dashboard.md) e [Histórico operacional](../modulos/historico.md) consultan fuentes existentes y no crean tablas propias. `Auditoria` guarda actor, módulo, acción, entidad y los snapshots que correspondan; la vista `/auditoria` consulta estos cambios y no sustituye el Histórico operacional.
