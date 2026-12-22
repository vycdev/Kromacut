---
title: Reducir colores
slug: reducing-colors
order: 40
description: Comprende la reducción en dos etapas, las paletas fijas y la diferencia entre recolorear y dar transparencia.
---

# Reducir colores

La cuantización sustituye muchos colores originales por un conjunto menor, simplificando las regiones usadas en los flujos 3D Manual y Pintura automática. Una paleta 2D contiene colores objetivo de imagen, no un perfil de filamentos ni predicciones medidas de impresión.

Recorta y redimensiona primero; usa el método de cambio de tamaño **Suave** antes de cuantizar, o **Nítido** para conservar los colores exactos después. Si has cambiado los [ajustes de imagen](image-adjustments), pulsa Aplicar en ese panel antes de cuantizar.

## El proceso de dos etapas

![La primera etapa reduce a una paleta intermedia dimensionada para el algoritmo; Número de colores o una paleta fija controla la segunda etapa.](34_quantization_pipeline.svg)

El **Algoritmo** agrupa primero el original en una paleta intermedia cuyo tamaño elige Kromacut: K-means, Wu y Octree parten del cuádruple de **Número de colores** pero al menos de 64, Corte mediano del cuádruple pero al menos de 128 (todos hasta 256), Posterizar de al menos 128 y una paleta fija de 64 (128 con Posterizar). Después, Auto fusiona ese resultado hasta un máximo de Número de colores, o una paleta fija lo asigna a sus colores. Auto fusiona primero los colores que menos cuesta unir, teniendo en cuenta tanto lo parecidos que son dos colores como cuántos píxeles cubren: los tonos intermedios poco frecuentes, como el antialiasing a lo largo de un borde, se unen primero a un color vecino, mientras que las zonas grandes y los colores claramente distintos se mantienen separados. Un grupo fusionado conserva el color de su parte más grande, así que Auto no añade nuevos colores promediados.

| Campo o acción | Significado |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paleta: Auto | Encuentra colores según la imagen y limita su número. |
| Paleta: integrada, proveedor o personalizada | Asigna la imagen intermedia a los colores activados de todas las paletas marcadas. No tienen que aparecer todos los disponibles. |
| Conservar detalles | Solo paletas fijas; desactivado por defecto. Mantiene separados los colores vecinos cuando la paleta lo permite, a costa de un poco de fidelidad de color. |
| Número de colores | En Auto, el límite final es de 2 a 256 colores (16 por defecto). Con paletas fijas, el campo se oculta y el selector de paletas muestra el número de colores activos. |
| Algoritmo | Método de reducción inicial. Predeterminado: K-means. |
| Aplicar | Procesa la imagen subyacente y crea un paso de Deshacer. Cambiar un ajuste no la recolorea por sí solo. |
| Flecha de restablecimiento | Recupera Auto, 16 colores y K-means, y desactiva Conservar detalles. No restaura una imagen anterior. |

El resultado puede tener menos colores que los solicitados. Subir el objetivo tras reducir no recupera colores descartados: **Deshaz** primero para comparar alternativas desde el mismo original.

La cuantización conserva los píxeles totalmente transparentes, pero vuelve **totalmente opacos todos los parcialmente transparentes**. Un borde de alfa suave no es un borde parcialmente impreso.

## Elegir un algoritmo

Estos métodos agrupan colores. Ninguno añade tramado espacial ni garantiza que un detalle pequeño sobreviva al ancho de línea de la boquilla.

| Algoritmo | Qué cambia | Comparación útil |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Ninguno (solo posprocesado) | Omite el cuantizador inicial. La reducción final o asignación a paleta fija sigue funcionando. | Asignar directamente una ilustración limpia a una paleta conocida. No es un interruptor universal para dejar todo intacto. |
| Posterizar | Divide los canales RGB en pasos discretos y después reduce el resultado al objetivo. | Gráficos deliberadamente escalonados; los niveles disponibles cambian por saltos. |
| Corte mediano | Divide la distribución de colores en grupos representados por promedios. | Comparar cuando otro método pierde un grupo tonal importante. |
| K-means | Encuentra grupos ponderados por número de píxeles desde un punto de partida fijo. | Punto de partida para fotos e ilustraciones mixtas. El mismo original con los mismos ajustes siempre da el mismo resultado. |
| Wu | Usa estadísticas de distribución para elegir divisiones con menor variación interna. | Comparar con degradados y fotografías. |
| Octree | Agrupa mediante subdivisiones RGB y combina grupos para ajustarse al presupuesto. | Comparar con ilustraciones de muchas regiones distintas. |

No existe un algoritmo universalmente mejor. Inspecciona el sujeto, letras pequeñas y acentos importantes al tamaño físico previsto.

El botón **Comparar algoritmos**, junto a la lista, muestra tu imagen reducida con cada uno, lado a lado. Elige uno y pulsa **Aplicar** para usarlo. Las vistas previas usan una copia más pequeña de la imagen, así que los colores pueden variar un poco respecto al resultado final.

## Paletas fijas y de proveedores

Una paleta fija solo ofrece sus colores elegidos. Después de cualquier reducción inicial, cada píxel no transparente se asigna al color disponible más cercano en el espacio Lab. Es correspondencia de colores de imagen, no simulación óptica del filamento.

Puedes marcar varias paletas en la lista **Paleta**, por ejemplo las paletas de proveedores de las bobinas que tienes más una paleta personalizada con colores extra. Aplicar asigna entonces la imagen a los colores activados de todas las paletas marcadas juntas; un color presente en varias de ellas cuenta una sola vez. El campo muestra cuántas paletas hay marcadas y cuántos colores suman. Marcar **Automático** desmarca las demás, y desmarcar la última paleta vuelve a Automático. Conservar detalles y la nota de colores sin cubrir descrita más abajo tienen en cuenta todas las paletas marcadas.

Con **Conservar detalles** activado, Kromacut elige los colores de la paleta para todos los colores de origen a la vez en lugar de uno por uno. Sopesa lo cerca que queda cada color frente a los bordes entre colores que se tocan: cuando dos colores vecinos se fundirían en un solo color de la paleta, puede mover uno a otro color cercano para que el borde siga visible, y penaliza invertir qué lado es más claro. Así pueden sobrevivir pliegues y contornos que la asignación al color más cercano aplana, con una diferencia de color media algo mayor. En fotos recargadas puede añadir motas de un color cercano de la paleta y, junto a un tono que falta en la paleta, puede sombrear un borde al revés, así que compara el resultado con Deshacer. La misma imagen con los mismos ajustes siempre da el mismo resultado. El interruptor dura toda la sesión, se guarda en los archivos de proyecto y se desactiva con la flecha de restablecimiento. Con el algoritmo Ninguno (solo posprocesado) en una foto, solo los 1024 colores más frecuentes se eligen así; el resto toma su color de paleta más cercano.

Tras Aplicar con una paleta fija aparece una nota cuando al menos una cuarta parte de la imagen está a más de ΔE 20 de todos los colores activados de la paleta, por ejemplo: «El 32 % de la imagen no tiene ningún color cercano en esta paleta, sobre todo tonos oscuros. Considera añadir un filamento oscuro.» Ninguna asignación puede recuperar tonos que faltan en la paleta; añadir o activar un color más cercano sí. La nota solo informa: no cambia nada y desaparece tras Deshacer, cualquier otra edición de la imagen o un cambio en las paletas marcadas o en sus colores. El porcentaje solo cuenta los píxeles visibles, tal como quedan tras el paso Algoritmo.

Las **Paletas de proveedores** son referencias no oficiales de nombres y colores hexadecimales de filamentos. No vienen integradas: abre el menú **Importar** de la tarjeta **Paleta**, elige **Paletas de la comunidad…** y descarga las líneas que uses. Consulta [Perfiles y paletas de la comunidad](community-profiles#downloading-a-supplier-palette). Los valores hexadecimales proceden de las fuentes citadas aquí y pueden diferir de los colores de las páginas de los fabricantes. Las paletas no garantizan disponibilidad actual ni exactitud del color impreso. Por ejemplo, los colores de referencia Bambu usan la [tabla hexadecimal de filamentos de Bambu Lab](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut no está afiliado ni respaldado por los fabricantes.

Consulta las fichas de producto de los fabricantes. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

Los valores de color de las paletas de Polymaker, Prusament y SUNLU proceden de la [Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). Los valores de ELEGOO PLA (RFID) proceden de [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Ambas fuentes tienen licencia MIT.

Las paletas integradas son de solo lectura; clona una para personalizarla. Una paleta de proveedor descargada es tuya y puedes editarla. Usa por separado la [calibración de filamentos](calibration-theory) para el comportamiento real de bobinas y capas.

## Paletas personalizadas

| Control | Qué hacer |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Crear paleta | Ponle nombre y añade al menos un color válido activado. Queda como la única paleta marcada. **De la imagen** añade los colores de una imagen de hasta 256 colores, primero los más usados. **Pegar** añade los códigos hexadecimales o el enlace de coolors.co que hayas copiado. |
| Editar paleta | Cambia una paleta personalizada, no los píxeles actuales. Aplica después la cuantización. |
| Añadir | Añade selector, campo hexadecimal y nombre opcional. Valores válidos: `#RGB` o `#RRGGBB`; las filas no válidas se omiten al guardar. |
| Nombre opcional del color | Etiqueta un color, por ejemplo con el nombre de la bobina. No cambia la correspondencia. |
| Icono de ojo | Desactiva un color guardado sin borrarlo. Debe quedar al menos uno válido activado. |
| Asa de arrastre | Sube o baja el color en la paleta. Con el teclado, pulsa Espacio, usa las flechas y vuelve a pulsar Espacio. |
| Quitar fila | Borra la fila; no puedes quitar la última. |
| Clonar | Copia una paleta distinta de Auto a una personalizada editable, conservando nombres y estados desactivados. |
| Importar | **Desde archivo…** lee un `.kpal` e informa de entradas importadas, sobrescritas, duplicadas o renombradas. Marca solo la primera importada cuando procede. **Paletas de la comunidad…** descarga una paleta de proveedor. |
| Exportar | Guarda la paleta personalizada seleccionada como `.kpal`, con nombres y colores desactivados. Clona las integradas antes de exportar una copia editable. |
| Eliminar paleta | Quita la paleta guardada y la desmarca; si no queda otra marcada, Paleta vuelve a Auto. No borra píxeles. |
| Guardar / Cancelar | Confirma o descarta el borrador del editor. |

Editar, Clonar, Exportar y Eliminar actúan sobre una sola paleta, así que están disponibles mientras haya exactamente una paleta marcada. Editar, Exportar y Eliminar están en el menú **⋯**. Una etiqueta como **Mis bobinas (5/8)** significa cinco colores activados de ocho guardados. Solo participan los activados. Las paletas y cuáles están marcadas se guardan localmente; exporta copias antes de borrar datos de la aplicación o navegador. Son independientes de los [perfiles de filamentos](settings-and-controls#filament-profile-files).

## Colores de la imagen

Colores de la imagen describe la imagen subyacente, no ajustes en directo sin aplicar. Su insignia excluye píxeles totalmente transparentes. Las ayudas muestran hexadecimal, alfa y número de píxeles. Distintos valores alfa pueden crear entradas separadas con el mismo RGB. Las imágenes muy coloridas muestran una lista limitada, no todos sus colores fotográficos.

Los colores se muestran con los **Más usados** primero. La barra bajo cada muestra compara su número de píxeles con el color más usado en escala de raíz cuadrada, para que los colores poco usados sigan viéndose. Al pasar el cursor o enfocar una muestra aparecen bajo los colores su hexadecimal, un nombre sencillo como Oliva y su porcentaje de la imagen; la información emergente de la muestra añade el número de píxeles. Los píxeles transparentes no cuentan en el porcentaje. **Tono** agrupa los colores por tono. El botón de lista muestra una lista compacta con el hexadecimal, el nombre, la barra y el porcentaje de cada color; ahí, la longitud de la barra es proporcional al porcentaje. Con más de 256 colores se omiten los nombres. Ambas opciones se recuerdan.

Al pasar el puntero sobre una muestra, enfocarla o abrirla, se atenúan los demás colores de la imagen para que veas dónde se usa ese color. **Elegir de la imagen** convierte el puntero en un cuentagotas: haz clic en un píxel para abrir su color. Pulsa Escape para dejar de elegir.

Haz clic en una muestra para abrir **Fusionar con…** para ese color, con su porcentaje de la imagen; pasa el cursor sobre el porcentaje para ver el número de píxeles. El botón junto al hexadecimal lo copia. Sugiere en una sola lista adónde podrían ir los píxeles, con el color más parecido por ΔE (CIEDE2000, más cualquier diferencia de alfa) primero. La marca de dos círculos, **Junto a él en la imagen**, señala los colores que comparten un borde con él (en un tono de desenfoque, las regiones entre las que se encuentra). También puedes hacer clic en la imagen para elegir cualquier color como destino. Mientras haya un destino elegido, la imagen previsualiza la fusión, con un pequeño primer plano de antes y después; nada cambia hasta que haces clic en **Fusionar con #…**, que es un solo paso de Deshacer. Escape o el botón de cerrar la descartan.

Para fusionar varios colores a la vez, elige **Fusionar varios colores** y selecciónalos, o mantén pulsado Ctrl (⌘ en Mac) y haz clic en cada uno. Mayús+clic selecciona todo lo que hay entre dos muestras. Después elige cuál se queda, y **Fusionar con #…** lleva allí todos los demás en un solo paso de Deshacer.

**Recolorear…** abre **Editar color** para cualquier color nuevo. Usa el selector RGBA o el campo hexadecimal y aplica. Seis dígitos cambian RGB conservando el alfa actual del selector; ocho incluyen el alfa explícitamente. Usa el control de transparencia o un sufijo alfa explícito cuando importe la opacidad.

![El reemplazo opaco recolorea cada coincidencia exacta, alfa cero quita esos píxeles y una fusión mueve los píxeles de un color a otro sin recortar agujeros.](35_swatch_operations.svg)

| Acción | Qué cambia |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Aplicar un color opaco | Sustituye cada coincidencia exacta de RGB y alfa en toda la imagen, incluidas regiones desconectadas. |
| Aplicar alfa totalmente transparente | Quita píxeles coincidentes de la imagen visible y la silueta imprimible. También desaparecen coincidencias del sujeto. |
| Aplicar a la muestra transparente | Sustituye todos los píxeles completamente transparentes, pudiendo añadir fondo o rellenar agujeros. |
| Fusionar con otro color | Mueve solo los píxeles de ese color al color y alfa exactos del destino. No se recuantiza nada, con ningún número de colores: los demás colores, incluidos los parcialmente transparentes, quedan exactamente como estaban. Fusionar con la muestra transparente quita los píxeles. |
| Cerrar / Escape | Descarta la edición no confirmada. |

Recolorear y fusionar cambian cada coincidencia exacta en toda la imagen. Usa [Relleno o Goma](loading-images#touch-up-pixels) para cambios locales.

Las instrucciones manuales de cambios se desactivan por encima de 64 colores no transparentes. Una paleta menor puede simplificar el apilamiento incluso por debajo del límite, pero menos objetivos no implica automáticamente menos cambios en pintura automática.

### Filamentos más cercanos

Haz clic en una muestra opaca y elige **Filamentos más cercanos…** para ver los diez filamentos de referencia más próximos a ese color según el ΔE (CIEDE2000), del más cercano al menos. Los colores semitransparentes y transparentes no lo ofrecen. Los menús **Marca** y **Material** acotan la lista. Los colores de referencia son los colores activados de las paletas de proveedores que has descargado, así que descarga primero las marcas que puedas comprar.

Haz clic en una sugerencia para elegirla para ese color y vuelve a hacer clic para quitarla. Puedes elegir filamentos para varios colores; **Filamentos elegidos** los enumera y la imagen los previsualiza todos en vivo. **Aplicar** sustituye cada píxel totalmente opaco de cada color elegido por el color de su filamento a resolución completa, en un solo paso de deshacer; los píxeles semitransparentes con el mismo RGB se quedan como están. Mientras una herramienta de retoque o de bordes está abierta, la vista previa se oculta y **Aplicar** espera a que la cierres. **Borrar** descarta las elecciones, igual que cualquier otro cambio en la imagen. **Guardar como paleta** guarda los colores de los filamentos elegidos, con sus nombres de marca y color, como paleta personalizada; los filamentos con el mismo color hexadecimal se guardan una sola vez. Tus paletas marcadas y el número de colores no cambian, así que marca la nueva paleta en la lista **Paleta** cuando quieras usarla.

Los colores de referencia son muestras sRGB aproximadas de las cartas de colores de las marcas, no predicciones de impresión calibradas. La pantalla, el grosor de capa y los colores de debajo cambian el aspecto de un filamento impreso. Usa las sugerencias para preseleccionar bobinas y luego comprueba una muestra impresa. Para colores predichos a partir de tus propios filamentos medidos, usa la [Pintura automática](auto-paint).

## Umbrales de brillo en directo

En la tarjeta **Herramientas**, bajo **Colores de la imagen**, abre **Umbrales de color** para asignar el brillo de la imagen a entre 2 y 64 colores. Si la imagen ya tiene 8 colores o menos, el editor empieza con esos colores, del más oscuro al más claro. Las imágenes que aún no se han reducido empiezan con negro, gris y blanco.

Arrastra los triángulos bicolores, mueve con las flechas del teclado el triángulo que tenga el foco o escribe valores de límite del 1 al 255. Un píxel justo en un límite pasa a la banda más clara. Define cada color con su muestra o su campo hexadecimal, o elige una paleta en **Paletas guardadas / de marca** para usar sus colores del más oscuro al más claro. Al subir el **Número de colores** se conservan tus colores y se mezclan otros nuevos entre ellos. Al bajarlo se conserva el color más claro y se quitan los colores que quedan justo por debajo de él. Cambiar el número, o elegir una paleta con otro número de colores, vuelve a espaciar los límites uniformemente. Un número escrito se aplica al pulsar Intro o al salir del campo; las flechas del campo lo aplican al instante. **Espaciar umbrales uniformemente** restablece los límites, y cada vez que se abre el editor empiezan espaciados uniformemente. La curva sobre los triángulos muestra qué parte de la imagen tiene cada brillo. Haz clic en un valle para llevar allí el triángulo más cercano.

La vista previa reducida se actualiza mientras mueves un triángulo. **Mostrar original** compara con la fuente ajustada antes de asignar las bandas. **Aplicar umbrales** guarda el resultado a resolución completa, conserva los píxeles transparentes y semitransparentes y crea un paso que se puede deshacer. Incorpora los ajustes en directo y restablece sus deslizadores, como hace **Aplicar** en el panel de Ajustes. **Cancelar** o Esc descarta el borrador y detiene una aplicación en curso.

Siguiente: [Eliminación de tramado y limpieza](dedithering-cleanup).
