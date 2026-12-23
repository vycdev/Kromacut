---
title: Eliminación de tramado y limpieza
slug: dedithering-cleanup
order: 50
description: Eliminación de tramado, limpieza de colores y la vista previa según el tamaño de boquilla con fusión de zonas estrechas, y sus efectos sobre motas, bordes, transparencia y detalle imprimible.
---

# Eliminación de tramado y limpieza

**Eliminar tramado** sustituye los píxeles con poco apoyo local por colores vecinos. Es una pasada de limpieza independiente, no un algoritmo de cuantización ni una simulación de lo que puede imprimir la boquilla.

Úsala en patrones tramados de colores repetidos o imágenes reducidas con motas aisladas. Puede funcionar antes de cuantizar si el original ya contiene esos patrones, o después sobre regiones reducidas. No es un filtro de reducción de ruido fotográfico: los píxeles vecinos de una foto suelen tener colores exactos ligeramente distintos.

## Cómo se elige un píxel

![Los ocho píxeles vecinos votan por color exacto. La intensidad define cuántos vecinos iguales hacen falta para conservar el centro; cada pasada usa el resultado anterior.](36_dedither_neighbors.svg)

Cada píxel comprueba sus ocho vecinos inmediatos, incluidas las diagonales. Si suficientes coinciden exactamente en **RGB y alfa**, se conserva. Si no, adopta el color diferente más frecuente del vecindario. Los empates se resuelven con un patrón fijo basado en la posición de cada píxel, por lo que la misma imagen con los mismos ajustes siempre produce el mismo resultado.

Solo se usan colores vecinos existentes, incluidos píxeles transparentes. No se promedian para crear una nueva tonalidad.

## Intensidad

La **Intensidad** es el número de vecinos iguales necesario para conservar el píxel original. Intervalo: **1 a 9**; valor predeterminado: **4**.

| Ejemplo | Resultado |
| ------------------------------------ | ------------------------------------------------------------ |
| Ningún vecino igual | Cambia si existe otro color vecino, incluso con intensidad 1. |
| Tres vecinos iguales | Se conserva con intensidad 3; puede sustituirse con intensidad 4. |
| El centro y los ocho vecinos coinciden | Se conserva incluso con intensidad 9 porque no existe ningún vecino distinto. |

Los valores bajos tienden a conservar detalles; los altos permiten sustituir más píxeles. Con solo ocho vecinos, la intensidad 9 nunca alcanza el umbral de conservación. Es un ajuste agresivo de bordes, no un radio mayor. Los píxeles del borde también tienen menos vecinos disponibles.

## Pasadas

**Pasadas** repite la limpieza entre **1 y 10** veces, con **1** por defecto. Cada pasada lee el resultado anterior completo. Más pasadas pueden quitar motas persistentes, pero también mover bordes, romper conexiones estrechas o borrar texto pequeño.

Las flechas de restablecimiento de cada campo recuperan intensidad 4 o pasadas 1. El restablecimiento del panel recupera ambos. Ninguno restaura la imagen anterior; usa Deshacer para eso.

## Aplicar e inspeccionar

Eliminar tramado lee la imagen ajustada, y después incorpora los ajustes activos y restablece sus deslizadores, como hace **Aplicar** en Ajustes.

1. Empieza con una pasada. La intensidad predeterminada es 4; prueba valores menores si importan los detalles finos. Las dos miniaturas bajo los deslizadores muestran un trozo ampliado de tu imagen, antes y después, y siguen los ajustes.
2. Haz clic en **Aplicar** y examina contornos, letras y bordes transparentes con mucho aumento.
3. Deshaz antes de comparar otra configuración con la misma imagen inicial. Deshacer no recupera los deslizadores, así que, si usas ajustes, haz clic antes en **Aplicar** en Ajustes.

Pulsar Aplicar repetidamente sigue limpiando la imagen ya limpiada. No son comparaciones independientes con el original.

## Limpiar colores

La tarjeta **Colores de la imagen** tiene una fila **Limpiar colores** debajo de las muestras. Ambas acciones trabajan sobre la imagen reducida actual, así que úsalas después de **Reducir colores** → **Aplicar**. Necesitan 256 colores o menos, y cada una es un solo paso de **Deshacer**. A diferencia de eliminar el tramado, se ejecutan después de la cuantización.

- **Limpiar bordes** asigna los tonos de desenfoque y suavizado a la zona o línea a la que pertenecen, de modo que un contorno se convierte en un tono continuo en lugar de una rampa de colores intermedios. Solo usa colores que ya están en la imagen, y la misma imagen siempre da el mismo resultado. La nota bajo los botones muestra cuántos colores quedan, divididos en colores de zona y colores de línea.
- **Fusionar colores pequeños…** abre una ayuda que fusiona cada color que cubre menos de la proporción elegida de la imagen (por defecto **0,5 %**) con el color restante más cercano. Antes de fusionar, muestra cuántos colores quedarán, y el botón de fusionar cuántos se fusionan. El ⓘ junto a «Conservar líneas finas» indica por qué se queda un color pequeño: no hay nada parecido, es una línea fina o absorbió colores más pequeños y superó el umbral. Escape cierra la ayuda. La proporción solo cuenta los píxeles opacos; las zonas transparentes no cuentan.

Con **Conservar líneas finas** activado (por defecto), los colores que forman líneas finas se quedan aunque sean pequeños, así que los contornos y los mechones se conservan. También se queda un color pequeño sin nada parecido en la imagen, como un ojo pequeño o un brillo. Desactiva Conservar líneas finas para fusionar también los tonos de línea.

Revisa después los contornos con mucho zoom. Limpiar bordes lleva cada píxel mezclado a un lado de su borde, así que los contornos gruesos pueden quedar algo más marcados y los detalles diminutos entre dos colores pueden cambiar. Usa Deshacer para comparar.

## Vista previa según el tamaño de boquilla

En 2D, abre **Vista previa según el tamaño de boquilla** en la tarjeta **Herramientas**. Muestra dos vistas previas de la imagen a su tamaño de impresión, una junto a otra, empezando con un ancho de línea de **0,42 mm** y de **0,21 mm**. El tamaño inicial es el ancho visible de la imagen por el **Tamaño de píxel** de los [Ajustes de impresión 3D](3d-mode). La vista previa nunca cambia la imagen, su historial de deshacer ni los ajustes de impresión; solo **Fusionar zonas estrechas** (más abajo) edita la imagen. Si el [perfil de impresión](3d-mode#print-profiles) elegido define un ancho de línea, la primera vista previa empieza con ese valor.

Es una **estimación geométrica**, no una trayectoria laminada. Solo tiene en cuenta las zonas de color de la imagen, el tamaño de impresión y el ancho de línea. La extrusión, las paredes, el relleno y la mezcla de colores no se modelan, así que comprueba el resultado en tu laminador.

- **Impresión estimada** conserva las partes de cada zona de color que son al menos tan anchas como la línea y luego las deja crecer hasta llenar la imagen. Las zonas más estrechas que la línea toman el color de una vecina más ancha y las esquinas afiladas se redondean. Un color nunca salta un hueco transparente, y las zonas estrechas sin una vecina más ancha (rosa en **Demasiado estrecho**) se muestran atenuadas. Si nada es lo bastante ancho, la vista previa lo indica en lugar de adivinar.
- **Original** muestra la imagen tal como está ahora, para comparar.
- **Demasiado estrecho** atenúa todo lo que es lo bastante ancho y marca el resto. Las zonas **ámbar** están junto a un color más ancho que probablemente las absorberá. Las zonas **rosas** no tienen una vecina más ancha y pueden imprimirse finas, cortadas o no imprimirse. Los porcentajes cuentan píxeles visibles, no la probabilidad de que la impresión falle.
- **Fusionado** muestra la imagen tal como la dejaría **Fusionar zonas estrechas**, con la **Regla de fusión** elegida.

Ambas vistas previas comparten el mismo **Ancho** y **Alto** de impresión, la misma vista y la misma regla de fusión; el ancho y el alto mantienen la proporción de la imagen. Cada vista previa tiene su propio **Ancho de línea**. **Usar el tamaño de impresión 3D** restaura el tamaño inicial.

El tamaño se mide sobre la parte visible de la imagen. Los márgenes transparentes quedan fuera, pero los píxeles de borde levemente semitransparentes cuentan. Las imágenes grandes se previsualizan con alrededor de un millón de píxeles cuadrados para que la vista siga siendo fluida; las líneas más finas que un píxel de la vista previa se mantienen con un píxel de ancho, así que siguen apareciendo como demasiado estrechas. Cuando un píxel de la vista previa mide al menos media línea, una nota avisa de que pueden faltar los detalles más finos.

### Fusionar zonas estrechas

**Fusionar zonas estrechas** edita la imagen para que las zonas demasiado estrechas para la línea tomen un color vecino. Una zona es un área conectada de un único color exacto. Es demasiado estrecha cuando ningún punto de su interior tiene sitio para la línea entera, la misma prueba que usa **Demasiado estrecho**. Haz clic en la vista previa cuyo ancho de línea quieras usar, revisa su vista **Fusionado** y luego haz clic en **Fusionar zonas estrechas (… mm)**, en la parte inferior del diálogo.

Elige una **Regla de fusión**:

- **Color más cercano**: cada píxel estrecho toma el color más ancho más cercano que toca, medido a través de la zona estrecha. Una línea fina entre dos colores se reparte entre ambos, de forma parecida a **Impresión estimada**.
- **Color más parecido**: cada zona estrecha toma, entera, el color más ancho contiguo que más se le parece. En caso de empate, gana el color que comparte el borde más largo.

Solo cambian las zonas ámbar. Las zonas rosas no tocan ningún color más ancho y se quedan como están. Los colores nunca saltan un hueco transparente, y la transparencia en sí nunca cambia. La fusión se ejecuta una vez: una zona estrecha que solo toca otras zonas estrechas se mantiene, aunque su vecina se haya fusionado, así que volver a ejecutarla puede fusionar un poco más. La misma imagen con los mismos ajustes siempre da el mismo resultado.

La fusión trabaja sobre todos los píxeles de la imagen, con los ajustes en directo ya incorporados, como hace **Aplicar** en el panel de Ajustes. Es un solo paso de **Deshacer**, y espera a que terminen la cuantización, Eliminar tramado u otra edición de la imagen. Las imágenes grandes se previsualizan a un tamaño reducido, así que el resultado puede diferir ligeramente de la vista **Fusionado**. Las imágenes de más de 16,8 megapíxeles (4096 × 4096), márgenes transparentes incluidos, no se pueden fusionar: redúcelas primero con **Cambiar tamaño de imagen**, con el método **Nítido** si los colores ya están reducidos.

## Efecto en la impresión

Quitar píxeles aislados de otro color puede eliminar islas diminutas, pero también detalles deseados. El alfa participa en la votación, así que la limpieza puede ampliar o reducir la silueta y abrir o cerrar agujeros.

Trabaja en **píxeles de imagen**, no en milímetros. Un detalle de tres píxeles a 0,1 mm/píxel ocupa 0,3 mm antes de las decisiones posteriores de malla o laminado. Esta herramienta no tiene un parámetro de diámetro de boquilla. Usa la [Vista previa según el tamaño de boquilla](#nozzle-size-preview), los [controles 3D de detalles imprimibles](3d-mode#printable-detail) y la vista previa de tu laminador para comprobar los detalles físicos.

## Eliminar tramado frente a tramado de altura

| Herramienta | Dónde | Qué cambia |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Eliminar tramado | 2D | Las regiones de color exacto y, posiblemente, el contorno transparente de la imagen original. |
| Tramado de altura | Pintura automática en 3D | El patrón de alturas de superficie generado para aproximar colores objetivo. |

Usar una no activa la otra. No apliques la eliminación de tramado si quieres conservar arte de píxeles o punteado intencionado.

Siguiente: [Modo 3D](3d-mode).
