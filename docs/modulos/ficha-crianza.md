# Ficha de Crianza

**Estado:** derivación y consulta implementadas en el backend de 4.4.1; QA de cierre pendiente. La interfaz de la ficha corresponde a 4.4.3. Exportación y comparación entre semanas se evaluarán posteriormente.

## Origen y alcance

La ficha es una vista derivada de la [toma rutinaria de Santa Juana](parametros.md). No hay tabla ni una segunda fuente de datos. No se consultan incidencias, auditorías ni registros de otros centros; el histórico sigue disponible si Santa Juana está inactiva.

`getFichaCrianzaSemanal(db, fecha?)` toma una fecha civil o usa hoy en `America/Santiago`. Devuelve la semana civil de lunes a domingo, con los siete días incluso sin jornada, y fechas de navegación a los lunes desplazados ±7 días (`null` si no son representables como `YYYY-MM-DD`). La lectura usa una única transacción `RepeatableRead`. El núcleo `queryFichaCrianzaSemanal` acepta un lector inyectado para probarlo dentro de una transacción existente; las rutas que lo consuman deben autorizar primero.

## Promedios y cobertura

1. **Horario:** oxígeno de puntos múltiples es la media aritmética de sus lecturas presentes en la familia válida del sistema, incluidas las de puntos retirados. No se usan otros horarios ni otros sistemas para completar faltantes, excepto la [derivación explícita de `ONGROWING` desde `FRY`](parametros.md).
2. **Diario:** media de los horarios no nulos, con igual peso para cada horario independientemente de cuántos puntos aportaron. Se devuelve la cobertura de los seis horarios programados, su desglose y el número de lecturas presentes por horario.
3. **Semanal:** media de los días no nulos, con igual peso por día independientemente de cuántos horarios contribuyeron. Se devuelve la cobertura de los siete días y su desglose diario y horario, separado por sistema y parámetro.

El cero es una lectura presente. Una media sin datos es `null`. El cálculo conserva fracciones exactas sin redondeos intermedios; cada promedio tiene el número calculado (`valor`) y su representación (`formato`) con un decimal y punto, redondeando los empates en magnitud hacia afuera (`half-up`, p. ej. `-1.25 → -1.3`). Los faltantes no se muestran como cero.
