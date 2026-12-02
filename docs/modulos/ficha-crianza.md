# Ficha de Crianza

**Estado:** La consulta semanal (4.4.1), la interfaz y las exportaciones CSV y PDF (4.4.3) cuentan con validación manual previa confirmada por el usuario. La nueva captura PNG está pendiente de validación en navegador. No se incluye comparación lado a lado entre semanas.

## Origen y alcance

La ficha es una vista derivada de la [toma rutinaria de Santa Juana](parametros.md). No hay tabla ni una segunda fuente de datos. No se consultan incidencias, auditorías ni registros de otros centros; el histórico sigue disponible si Santa Juana está inactiva.

`getFichaCrianzaSemanal(db, fecha?)` toma una fecha civil o usa hoy en `America/Santiago`. Devuelve la semana civil de lunes a domingo, con los siete días incluso sin jornada, y fechas de navegación a los lunes desplazados ±7 días (`null` si no son representables como `YYYY-MM-DD`). La lectura usa una única transacción `RepeatableRead`. El núcleo `queryFichaCrianzaSemanal` acepta un lector inyectado para probarlo dentro de una transacción existente; las rutas que lo consuman deben autorizar primero.

## Promedios y cobertura

1. **Horario:** oxígeno de puntos múltiples es la media aritmética de sus lecturas presentes en la familia válida del sistema, incluidas las de puntos retirados. No se usan otros horarios ni otros sistemas para completar faltantes, excepto la [derivación explícita de `ONGROWING` desde `FRY`](parametros.md).
2. **Diario:** media de los horarios no nulos, con igual peso para cada horario independientemente de cuántos puntos aportaron. Se devuelve la cobertura de los seis horarios programados, su desglose y el número de lecturas presentes por horario.
3. **Semanal:** media de los días no nulos, con igual peso por día independientemente de cuántos horarios contribuyeron. Se devuelve la cobertura de los siete días y su desglose diario y horario, separado por sistema y parámetro.

El cero es una lectura presente. Una media sin datos es `null`. El cálculo conserva fracciones exactas sin redondeos intermedios; cada promedio tiene el número calculado (`valor`) y su representación (`formato`) con un decimal y punto, redondeando los empates en magnitud hacia afuera (`half-up`, p. ej. `-1.25 → -1.3`). Los faltantes no se muestran como cero.

## Consulta semanal y presentación

- Ruta protegida: `/parametros/ficha-crianza?fecha=YYYY-MM-DD`. La fecha (años 0001–9999) selecciona su semana civil, no solo el día. Si falta, se usa hoy en Santiago; si es inválida o repetida, se usa hoy y se ofrece corregir el enlace. La navegación permite ir a la semana anterior, actual o siguiente, o elegir una fecha. No se ofrece un enlace cuando la fecha de destino queda fuera del rango. Si la URL trae un `sistema` válido, se conserva al navegar y volver al registro; no filtra la ficha. Se omite si falta o es inválido.
- Resumen de **19 filas**: Hatchery muestra Temperatura, pH y Oxígeno; Fry, Ongrowing, Smolt 1 y Smolt 2 muestran Temperatura, pH, Salinidad y Oxígeno. CO₂ no se incluye. Se muestran lunes a domingo y el promedio semanal, con cobertura por día y semana. Las fechas válidas enlazan al registro diario. Se destaca hoy, si está en la semana. `—` significa sin dato; `0.0` es una lectura. La marca FA en Ongrowing indica cuántos horarios tuvieron flujo abierto.
- La vista muestra los controles de navegación y exportación, el resumen, la cobertura, el pie con responsables y la fecha/hora de emisión de Santiago. El anexo horario parte colapsado. Si hay días con una lectura efectiva o FA, el anexo está siempre en el HTML, aunque esté colapsado. Por día incluye responsable, los seis horarios, valores, puntos medidos, promedios diarios y, en Ongrowing, estado de flujo y origen Fry de los valores derivados. Una cabecera sin lecturas ni FA no crea un día de anexo.
- La vista, la impresión y el PNG comparten la paleta de grupos: Hatchery `#EEF6FF`/`#F5FAFF`, Fry `#ECFDF5`/`#F4FDF9`, Ongrowing `#FFFBEB`/`#FFFDF3` y Smolt `#F5F3FF`/`#F9F8FF`. Smolt 1 y Smolt 2 siguen separados. La tinta de las tablas es `#1e2b38`; Hoy y el promedio semanal se distinguen también por el borde y el peso de texto.
- Una semana sin mediciones mantiene el resumen y muestra un aviso, aunque sí haya flujo abierto. Si Santa Juana está inactiva, se conserva la consulta histórica. Se avisa si faltan códigos de catálogo; no se ocultan los datos disponibles. Ante un fallo de lectura se puede reintentar y no se ofrecen las exportaciones.

## Exportaciones

- **CSV:** `GET /api/parametros/ficha-crianza/csv?fecha=YYYY-MM-DD`. Si se omite la fecha, se usa hoy en Santiago. La ruta comprueba autorización antes de validar la fecha o leer datos. Devuelve un adjunto `ficha-crianza-santa-juana-<lunes>.csv` con `Cache-Control: no-store`, UTF-8 con BOM, `;` y finales CRLF. Incluye metadatos, las 19 filas del resumen y el detalle horario de lecturas o de horarios FA. Los ausentes quedan vacíos y el cero es `0.0`. Se escapan comillas, separadores y saltos de línea, y se neutralizan posibles fórmulas en texto libre sin alterar los decimales negativos. Errores seguros: `401` sin sesión, `403` sin autorización, `400` por fecha inválida o repetida, `404` si no existe el centro y `503` si la exportación no está disponible.
- **Copiar captura:** sustituye al modo captura manual. Genera localmente un PNG a 2×, de ancho fijo e independiente del tamaño o desplazamiento de la pantalla. Contiene título y período, las 19 filas en cinco grupos, los siete días y el promedio semanal. Reutiliza el formato de un decimal del resumen (`—` si falta; `0.0` si es cero). No incluye cobertura, FA, navegación ni anexo. El pie incluye los responsables indicados, sin repetirlos y con salto de línea sin truncar nombres largos, y la fecha/hora de generación en `America/Santiago`.
- Mientras se procesa aparece **Copiando…**. En el gesto de clic se llama a `clipboard.write` con un `ClipboardItem` `image/png` que recibe la promesa del Blob de Canvas, sin esperar la codificación, para conservar la activación en navegadores que la exigen. Se confirma temporalmente al copiar. Si la API no está disponible o rechaza la escritura, se intenta descargar automáticamente `ficha-crianza-santa-juana-<lunes>.png` y se informa; un error al generar el PNG se indica por separado.
- **Exportar PDF detallado:** abre el diálogo de impresión del navegador; no se genera un PDF en el servidor. La impresión horizontal pide conservar los colores (`print-color-adjust: exact`) y omite la navegación y los controles de pantalla. Incluye el resumen y, si hay datos o FA, el anexo en una página nueva aunque estuviera colapsado.

## Validación del cierre

La validación previa cubrió la vista semanal de lunes a domingo con 19 filas, el antiguo modo captura, la apertura del CSV en Excel y la exportación del PDF detallado en orientación horizontal. Para validar el PNG, copiar y pegar una semana desde un escritorio y una pantalla estrecha; comprobar el resumen completo, una lectura `0.0`, un dato ausente y un responsable largo. Denegar el permiso de portapapeles y comprobar el nombre del PNG descargado y el aviso de respaldo. Comprobar también la vista previa de impresión horizontal y el anexo con el detalle colapsado.
