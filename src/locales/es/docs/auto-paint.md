---
title: Controles de pintura automática
slug: auto-paint
order: 62
description: Filamentos, detalles imprimibles, correspondencia de colores, límites de altura y confianza.
---

# Controles de pintura automática

La pintura automática predice capas finas de filamento superpuestas y elige alturas imprimibles para la imagen preparada. Varios colores visibles pueden proceder de distintos grosores de un mismo filamento físico. Veinte colores de imagen no necesitan necesariamente veinte bobinas.

La pintura automática es la primera pestaña de 3D y es donde empiezan los usuarios nuevos. Kromacut recuerda si usaste por última vez **Pintura automática** o **Manual**. Define [tamaño físico, alturas de capa y ancho efectivo](3d-mode#3d-print-settings), añade filamentos que realmente puedas cargar, espera al cálculo y pulsa **Generar modelo 3D**. Las entradas recalculan automáticamente; la geometría mostrada solo cambia al generar.

Si aún no tienes filamentos, elige **Explorar perfiles de la comunidad** para descargar un [perfil de la comunidad](#community-profiles) o añade tus propias bobinas.

## Paletas grandes y cancelación

El tiempo de búsqueda depende de los colores de destino distintos, no solo de las dimensiones. A partir de 1024 colores, la coincidencia mejorada muestra consejos y espera a **Iniciar pintura automática**. Para fotos, prueba primero **2D → Reducir colores → Aplicar** con 16–32 colores. Desactivar el **Límite total de repeticiones** o elegir **Rápido** y **Compacto** también reduce el trabajo; estas opciones pueden cambiar el resultado. El acceso rápido configura las tres opciones y espera al inicio. No se reducen colores automáticamente. El umbral es un aviso basado en búsquedas Equilibrado con repeticiones medidas, no un límite de tiempo; las paletas más pequeñas también pueden ser lentas con búsquedas más profundas o más filamentos. Con **Conservar sombreado** en **Detalle**, el valor predeterminado de las configuraciones nuevas, los colores parecidos se agrupan para la búsqueda, así que empieza sola.

Durante la búsqueda de filamentos, **Cancelar pintura automática** detiene el proceso en segundo plano. La búsqueda queda detenida hasta **Iniciar pintura automática** o un cambio de ajustes. Cambiar los ajustes o pasar a 2D también cancela el trabajo activo. El progreso es aproximado, no una estimación de tiempo. La cancelación no crea un modelo nuevo; la vista anterior puede seguir visible. Tras el cálculo, elige **Generar modelo 3D**.

## Datos de filamentos

| Control | Qué introducir o hacer | Efecto |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Añadir filamento** | Abre la [biblioteca de filamentos](#filament-library) y marca un filamento, o crea uno nuevo. | Añade un material disponible, no una ranura física de impresora. |
| **Muestra / Hex** | Elige el color opaco o escribe hexadecimal. | Cambia mezclas y color exportado. Introduce el color real de la bobina, no el resultado deseado. |
| **Nombre** | Da una etiqueta útil a la bobina. | La identifica. Vacío recupera una etiqueta automática basada en el color. |
| **HD** | Distancia de ocultación frontal, de 0,01 a 2 mm. | Una HD menor oculta antes los colores inferiores. Una mayor requiere grosor y transmite más a igual espesor. |
| **Chip de estado** | Revisa **Estimación** (icono de varita mágica en móviles estrechos) o la confianza calibrada; pasa el puntero para ver canales RGB. Haz clic para abrir el menú de HD de la fila. | Describe evidencia HD de esa fila, no precisión de toda la imagen. |
| **Usar uno de los míos…** | En el menú del chip de estado, compara el plan con un filamento que tengas. | Solo sustituye el filamento cuando aceptas. Consulta [Usar uno de tus propios filamentos](#use-one-of-your-own-filaments). |
| **Calibrar este filamento…** | En el menú del chip de estado, abre **Calibrar** con este filamento ya seleccionado. | Registra evidencia física solo para esta bobina. |
| **Estimar HD a partir del color** | En el menú del chip de estado, estima la HD a partir del color de la muestra. | Suposición inicial, no medición. |
| **Convertir desde TD…** | En el menú del chip de estado, introduce una distancia convencional de litofanía/retroiluminación y pulsa **Convertir**. | Convierte aproximadamente TD × 0,1, redondeada a 0,01 mm y limitada al intervalo HD. No conviertas otra vez una HD. |
| **Quitar filamento** | En el menú del chip de estado, quita la fila. | El filamento deja de estar disponible. Los perfiles no cambian hasta guardarlos. |
| **Calibrar** | Abre Distancia de ocultación, Prueba de paleta o Matriz de apilamientos. | Registra evidencia física con [Flujos de calibración](calibration-workflows). |

Confirmar una HD, convertir TD o usar **Estimar HD a partir del color** borra la calibración HD de esa fila. Cambiar el color de un filamento calibrado desactiva su calibración y usa una estimación derivada del color. Volver al color medido puede reactivar la calibración conservada si no se borró o sustituyó entretanto. Cambiar un nombre no es medir. El nombre, la marca y el color se editan en la [biblioteca de filamentos](#filament-library); haz clic en el nombre del filamento.

El comportamiento medido por canal afecta tanto al color previsto como al grosor de transición. Si cambia material o proceso, no supongas que la vista anterior sigue verificada.

## Biblioteca de filamentos

La biblioteca muestra cada filamento una sola vez, para todos tus perfiles. Ábrela con **Añadir filamento**, desde el nombre de un filamento o con **Biblioteca de filamentos…** en el menú **⋯**. Los filamentos de perfiles guardados, importados y descargados se añaden automáticamente. Los filamentos de un proyecto abierto no se añaden hasta que pulsas su nombre o los guardas en un perfil. Los que tienen el mismo nombre, marca y color cuentan como el mismo filamento.

- **Marca** un filamento para usarlo en el perfil actual.
- **El nombre, la marca y el color** pertenecen al filamento. Un cambio se aplica a todos los perfiles guardados que lo usan. Un color nuevo desactiva las mediciones hechas con el color anterior.
- La **HD inicial** se copia al añadir el filamento a un perfil. Después, la HD y la calibración pertenecen al perfil: calibrar en uno nunca cambia otro.
- **Importar…** añade filamentos de un perfil o de una lista de bobinas de HueForge sin crear un perfil. **Exportar** guarda toda la biblioteca como archivo `.kfil`.
- **Eliminar** está disponible cuando ningún perfil usa el filamento.

### Ajustes del laminador

Un filamento puede llevar ajustes opcionales del laminador, que se escriben en el 3MF para ese filamento. Con **Por defecto** no se escribe nada.

- **Perfil del laminador** nombra un perfil de filamento que tu laminador ya tiene. El 3MF se abre con ese perfil y todos sus ajustes, así que es lo más parecido a tu configuración habitual. Escribe el nombre exactamente como aparece en el laminador.
- **Definir aquí** escribe solo los valores que introduces. Una temperatura vacía de primera capa sigue a las demás capas, y **Cama** se aplica a todos los tipos de placa.

Si el laminador no tiene el perfil indicado, usa sus valores genéricos. En una impresora multicabezal, cada cabezal recibe los ajustes del filamento con el que empieza. Con **Cambios de filamento** en **A mano**, toda la impresión usa los ajustes del primer filamento. Bambu Studio solo lee los ajustes de filamento junto con un [perfil de impresión](3d-mode#print-profiles) que nombre tu impresora, o con cambios **A mano**. Las impresiones de calibración no llevan estos ajustes. Comprueba siempre las temperaturas en el laminador antes de imprimir. Los filamentos que comparten color y ranura necesitan los mismos ajustes; si no, no se escribe ninguno.

## Usar uno de tus propios filamentos

Para imprimir con un filamento que tienes en lugar de uno de la lista, abre el menú de su chip de estado y elige **Usar uno de los míos…**. Al abrir un proyecto, una nota sobre la lista cuenta sus filamentos que no están en tu biblioteca. **Usar el mío…** empieza allí por el primero.

- Los filamentos más parecidos de tu biblioteca aparecen primero, según el color y la distancia de ocultación. **Parecido** significa un color similar y como máximo el doble o la mitad de HD. Una nota avisa cuando ninguno se parece. **En uso** marca un filamento que ya está en la lista; si lo eliges, queda un filamento menos.
- La pintura automática planifica capas nuevas para el filamento elegido. **Ahora** y **Con …** muestran la imagen que imprime cada plan, calculada igual que el modelo 3D, con su diferencia media de color respecto a la imagen (ΔE, menos es mejor), la altura y los cambios.
- Un filamento sin calibrar se marca como menos seguro. [Calíbralo](calibration-workflows) antes de fiarte de la imagen.
- Nada cambia hasta que pulsas **Usar …**. Entonces el filamento ocupa el lugar del anterior, también como capa base o relleno. Un perfil guardado sigue igual hasta que lo guardas. **Deshacer** recupera el filamento anterior y su plan, hasta que vuelvas a cambiar la lista.

Solo funciona con la pintura automática, porque el modo Manual imprime colores de la imagen y no tiene lista de filamentos. Si la imagen tiene muchísimos colores, pulsa **Iniciar pintura automática** para empezar a planificar.

## Perfiles de filamentos

Cargar un perfil sustituye el conjunto de trabajo. **Cambios sin guardar** significa que el conjunto actual difiere del perfil elegido. **Guardar** está junto al menú de perfiles; el botón **⋯** contiene las demás acciones.

| Acción | Resultado |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Guardar**                             | Sobrescribe el perfil seleccionado con el conjunto actual. Desactivado si no hay cambios. Sin perfil seleccionado, pide un nombre y guarda uno nuevo. |
| **Guardar como nuevo perfil** | Escribe un nombre no vacío para guardar el conjunto actual como perfil aparte. |
| **Renombrar perfil**              | Cambia su etiqueta sin cambiar filamentos. No disponible sin selección. |
| **Importar → Desde archivo…** | Lee `.kfil`, `.kapp` antiguo, JSON o CSV/TSV de bobinas HueForge compatibles. |
| **Importar → Perfiles de la comunidad…** | Descarga un perfil compartido por otros usuarios. Consulta [Perfiles de la comunidad](#community-profiles). |
| **Exportar como archivo .kfil**             | Exporta el conjunto actual. Escritorio abre Guardar como; navegador usa su descarga. Cancelar no cambia calibración. |
| **Eliminar perfil**              | Quita el perfil guardado. Exporta antes una copia si la necesitas. |

Si solo quitas filamentos del perfil seleccionado, la pintura automática conserva las mediciones de matriz compatibles para las recetas cuya base y capas usan los filamentos restantes. Los demás cambios sin guardar desactivan la evidencia de apariencia del perfil. Las pruebas de paleta requieren el perfil sin modificar. Exportar los cambios crea otro perfil nombrado sin evidencia incompatible del conjunto antiguo. La calibración HD activa por filamento es distinta de las pruebas y matrices del perfil. Consulta [Compatibilidad de perfiles e importación](settings-and-controls#filament-profile-files).

### Perfiles de la comunidad

**Importar → Perfiles de la comunidad…** muestra los perfiles de filamento compartidos a través del repositorio de GitHub de Kromacut. **Descargar** guarda uno como perfil propio y lo selecciona; después funciona sin conexión y se puede editar como cualquier otro perfil. Cada entrada muestra la impresora, la boquilla, las alturas de capa, el fondo y la iluminación con que se midió.

Las antiguas plantillas integradas también están ahí. **Snapmaker U1 · SnapSpeed PLA** incluye cuatro matrices medidas en una U1 con PLA blanco, negro, amarillo y rojo, con capas de 0,08 mm y una primera capa de 0,2 mm; usa las mismas alturas de capa para aprovecharlas. **Bambu Lab PLA Basic (estimated)** usa colores anunciados y valores HD estimados: quita los colores que no tengas y calibra tus bobinas.

Consulta [Perfiles y paletas de la comunidad](community-profiles) para saber qué significan los datos y cuándo calibrar los tuyos.

## Correspondencia estándar

Con **Correspondencia de colores mejorada desactivada**, Kromacut ordena los filamentos de oscuro a claro por luminancia y calcula transiciones. No sigue el orden de adición. El mapeo imagen-altura también usa luminancia: normaliza el brillo entre los píxeles no transparentes más oscuro y más claro, coloca ese intervalo entre la superficie de fundación y el tope y lo ajusta a capas imprimibles. Con una **Capa base**, los píxeles más oscuros van a la superficie prevista más oscura y no a la base al descubierto, que puede ser más clara. Dos matices distintos de igual brillo pueden recibir la misma altura, independientemente de su matiz. Repeticiones y optimizador están inactivos.

Usa esta base sencilla para relieves guiados por brillo. La correspondencia mejorada considera el color al elegir secuencia de materiales y asignaciones imprimibles, por lo que es adecuada cuando importan las diferencias de matiz.

## Altura máxima

Vacía **Altura máxima** o pulsa **Auto** para usar la altura calculada alineada a capas. Admite de 0,5 a 20 mm. Es un techo, no un objetivo; el resultado puede ser más corto.

Un límite entre fronteras válidas se redondea hacia abajo. Si las transiciones normales son demasiado altas, Kromacut las comprime y muestra la altura automática para comparar.

![Los apilamientos automáticos y limitados conservan la fundación opaca mientras las transiciones superiores se acortan.](15_transition_height.svg)

_Esquema. Las bandas identifican secuencias de material, no apariencia mezclada prevista._

Sin una **Capa base**, la fundación debe alcanzar aproximadamente un 95 % de opacidad en cada canal RGB modelado. Un límite insuficiente rechaza el apilamiento en vez de tratar un respaldo translúcido como opaco. Aumenta el límite o usa un filamento apto para fundación con HD menor. Con una base, el primer color puede quedarse fino y dejar que la base se transparente, y Altura máxima incluye la base.

Comprimir puede quitar colores intermedios útiles. No es escalar uniformemente una imagen idéntica. En **Pintura plana**, el soporte transparente es geometría adicional y su primera capa difiere del relieve. Comprueba dimensiones completas de **Modelo** y grosor del laminador; Altura máxima no incluye el soporte de la placa.

## Detalles imprimibles

Define [**Ancho de línea** en **Ajustes de impresión 3D**](3d-mode#effective-line-width) al ancho previsto por el laminador, no diámetro de boquilla ni Tamaño de píxel. Los avisos y la limpieza opcional usan el mismo ajuste; sus controles siguen aquí.

Piensa en una **franja morada de dos píxeles** sobre fondo azul. A **0,10 mm/píxel**, mide **0,20 mm**. Si la extrusión prevista mide **0,40 mm**, la franja es más estrecha. Kromacut puede marcarla **en riesgo**, pero la conserva incluso con limpieza. Una región visible fina puede pertenecer a una capa inferior mucho más ancha, y las trayectorias del laminador pueden conservar detalles señalados por este análisis solo de imagen.

![La franja morada de dos píxeles es más estrecha que la extrusión prevista. Ámbar es un aviso, no filamento. La limpieza conserva la franja y solo sustituye una mota rosa encerrada por azul.](13_printable_detail.svg)

_Es una estimación de anchura, no una trayectoria exacta. Las barras comparan anchuras; los cuadrados muestran la imagen de ejemplo._

**Omitir motas de color aisladas** ofrece dos opciones:

- **Desactivado:** conserva todos los píxeles originales en la entrada, incluidas todas las regiones señaladas.
- **Activado:** antes de la correspondencia y generación, sustituye solo colores usados exclusivamente en motas diminutas, compactas y encerradas por el color más ancho circundante. Toda la mota debe ser menor que el ancho efectivo y tener un único color circundante inequívoco con una región más amplia. Si ese color aparece también en una línea o región grande en cualquier parte, se conserva en todas partes.

Se conservan líneas finas, conexiones diagonales, ramas unidas a regiones mayores, detalles del borde y motas junto a transparencia o varios colores. La limpieza nunca convierte un píxel en agujero ni edita la imagen 2D. Es deliberadamente prudente y puede dejar motas indeseadas; usa la [limpieza 2D](dedithering-cleanup) para ediciones más amplias.

Usa **Vista previa** para revisar:

- **En riesgo:** ámbar señala regiones finas junto a colores más amplios; rosa, regiones finas sin vecino mayor. Los demás píxeles se atenúan. Son avisos, no predicciones de imposibilidad de impresión.
- **Resultado:** los píxeles que recibe pintura automática tras la limpieza opcional. No es vista del laminador ni garantía de imprimibilidad.
- **Demasiado finos / aptos / omitidos:** parte de la imagen que sigue siendo más estrecha que el ancho de línea en todos sus puntos, píxeles que cumplen las reglas y número realmente reemplazado. **Píxeles señalados conservados** cuenta explícitamente los avisos que no cambian la imagen.

Al omitir colores aptos, la imagen limpia se usa para contar objetivos y planificar el apilamiento. Quitar un color completo puede cambiar elecciones en otros lugares, así que revisa el resultado regenerado. Un porcentaje de aviso no nulo con **0 píxeles omitidos** significa que se ha conservado todo el detalle.

Tras cambiar la opción, deja terminar el cálculo y pulsa otra vez **Generar modelo 3D**. El análisis mide regiones conectadas de colores originales, no capas físicas, paredes, relleno ni extrusión de ancho variable. Revisa siempre las trayectorias. Si realmente pierden detalle, aumenta el tamaño XY, engrosa el detalle en 2D o elige un ancho menor compatible con impresora y laminador.

## Correspondencia de colores mejorada

Busca secuencias de materiales para la paleta 2D actual. Puede omitir filamentos sin cobertura útil. Ocho bobinas disponibles no tienen por qué producir ocho secuencias. En las configuraciones nuevas viene activada. Los ajustes y proyectos guardados antes conservan su elección.

El optimizador no reduce otra vez en secreto la paleta preparada. Más colores originales requieren más trabajo. Prepara la imagen en [Reducir colores](reducing-colors) y valora después la apariencia alcanzable en 3D.

Desactivar la mejora también desactiva **Detalle**. Los cálculos nuevos cancelan los anteriores; el progreso es aproximado. Un fallo no recurre a un apilamiento manual sin relación. Un modelo anterior puede seguir visible hasta generar un resultado nuevo válido.

### Límite total de repeticiones

Elige **Desactivado**, o hasta **2, 4, 6, 8 o 12 apariciones adicionales** para todo el apilamiento. No es un límite por filamento ni un número exacto de cambios. Negro → amarillo → negro usa una aparición adicional de negro. Volver a un material sobre otro sustrato crea otra posible ruta de mezcla.

![Presupuesto compartido de repeticiones y asignaciones distintas comparados con la fusión de colores descartados.](14_repeats_separation.svg)

_Secuencias y asignaciones conceptuales, no predicciones de materiales._

Más repeticiones permiten una búsqueda más amplia y posiblemente más cambios al imprimir. El presupuesto es un techo. Las secuencias innecesarias pueden omitirse.

### Detalle

**Detalle** decide qué ocurre cuando varios colores de la imagen se imprimirían igual.

| Opción | Qué hace |
| --- | --- |
| **Conservar sombreado** | El valor predeterminado de las configuraciones nuevas. Mantiene distintos los colores que se tocan, para que caras y cielos conserven su forma. Algunos colores coinciden un poco menos. |
| **Colores más cercanos** | Da a cada color de la imagen su color imprimible más cercano. Los tonos parecidos pueden imprimirse como una sola zona plana. |
| **Tramado** | Como **Colores más cercanos**, más pequeños bloques a alturas vecinas. Consulta [Tramado de altura](#height-dithering). |
| **Separación de colores** | Da a cada color de la imagen un color imprimible propio, dentro de un límite de error. Adecuada para logotipos y letras. |

Tus filamentos y el número de capas siguen limitando cuántos tonos se pueden imprimir. Con dos filamentos, **Conservar sombreado** normalmente imprime primero el más oscuro. Cuando un color exacto importe más que el sombreado, compáralo con **Colores más cercanos**.

### Conservar separación de colores

La correspondencia normal puede asignar colores distintos al mismo resultado. Elige **Separación de colores** en **Detalle** cuando importen esas distinciones, como letras contra fondo o tonos contiguos de una cara.

El **Límite de correspondencia única (ΔE)** es la diferencia máxima estricta para que un color posea un resultado imprimible distinto. Intervalo: 1 a 100; defecto: 6. Valores menores exigen coincidencias más cercanas y difíciles. Valores mayores permiten más error, no mejores filamentos físicos.

**Exigir una correspondencia única para cada color** está activado por defecto. Las asignaciones incompletas fallan. Desactívalo para una **paleta parcial**: los colores sin coincidencia pierden su salida propia y se fusionan con las asignaciones supervivientes. La imagen sigue llena, pero pierde diferencias. Si ningún color es apto, incluso el modo parcial falla porque no queda nada con lo que fusionar.

Tras un cálculo, una línea bajo estos ajustes muestra cuántos colores se conservaron y el peor ΔE conservado. **Detalles** abre el desglose completo en la vista **Resultados**.

El optimizador maximiza primero colores conservados y cobertura de la imagen. Después prefiere menos repeticiones, menos secuencias y menos capas físicas, antes que menor error dentro del límite. Las repeticiones se exploran progresivamente y la búsqueda puede detenerse cuando todos los colores se conservan. Una comprobación final elimina secuencias individuales que no mejoran esas prioridades.

Ante un fallo estricto, considera menos colores 2D, más altura o repeticiones, otro filamento adecuado, un límite ΔE mayor o fusión parcial. Elige el compromiso deseado en vez de subir un límite solo para descartar el error.

**Detalle** admite una sola opción a la vez, así que la separación de colores no se combina con **Conservar sombreado** ni con **Tramado**.

## Tramado de altura

Puede distribuir el error de redondeo en bloques pequeños a alturas imprimibles vecinas cuando la entrada contiene alturas entre fronteras disponibles. Esas diferencias pueden sugerir tonos intermedios a distancia. Requiere correspondencia mejorada y actúa sobre el mapa de alturas exportado, no la imagen 2D. Para usarlo, elige **Tramado** en **Detalle**.

![Mecanismo con alturas fraccionarias: ajuste directo frente a distribución del error entre alturas imprimibles cercanas.](16_height_dithering.svg)

_Mecanismo esquemático, no un antes/después garantizado. Distintos topes no significan más colores de bobina._

Con el tramado activado, la pintura automática busca una altura intermedia entre la capa seleccionada y una capa imprimible adyacente cuando su mezcla mejora la coincidencia prevista. Las coincidencias exactas y las de objetivos calibrados conservan la altura seleccionada; las regiones sin una mezcla vecina útil no cambian. Regenera el modelo después de modificar la opción y compara la vista previa con el resultado del laminador. Desactivar el tramado restaura la asignación discreta habitual.

El tamaño del punto sigue el **Ancho de línea** de **Ajustes de impresión 3D** respecto al **Tamaño de píxel**, redondeado a un bloque entero. Es aproximado, no una garantía exacta de anchura mínima. Los bordes evitan el mismo tratamiento para reducir artefactos. Revisa islas diminutas y desplazamientos extra en el laminador.

Cuando hay error fraccionario, redistribuirlo puede ayudar a tonos amplios y a la vez dar ruido a gráficos pequeños o hacer la geometría más pesada. No añade gama ausente ni valida calibración sin respaldo. Si crea muchas zonas pequeñas, combinarlo con Pintura plana puede ser especialmente costoso porque comparten cada capa de superficie completa.

## Ajustes del optimizador

![Prioridad uniforme, central y de bordes en la misma imagen, con detalle de transición creciente como más alturas posibles.](18_optimizer_choices.svg)

_Pesos y opciones esquemáticos, no colores medidos ni cantidades exactas de capas. Las zonas atenuadas reciben menos prioridad; no se eliminan._

| Control | Opciones y efecto |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algoritmo** | **Rápido:** búsqueda menor y más rápida. **Equilibrado:** predeterminado general. **Exhaustivo:** refinamiento más profundo con varios inicios. **Profundo:** búsqueda más amplia y costosa. **Orden base exacto:** enumera órdenes aplicables sin repetición. |
| **Prioridad de zonas** | **Uniforme:** igual peso por píxel. **Centro:** favorece colores centrales. **Bordes:** favorece colores periféricos. Cambia prioridades, no recorte ni extrusión. |
| **Zona importante** | **Marcar en 2D** abre la herramienta para marcar lo que debe coincidir mejor. El control deslizante fija cuánto cuentan las marcas, un 50 % de forma predeterminada. Consulta [Zona importante](#important-area). |
| **Detalle de las transiciones** | **Compacto (80 %)**, **Detallado (90 %, defecto)** y **Máximo (95 %)** fijan opacidades finales. Valores mayores permiten transiciones más altas y más colores intermedios, sujetos a convergencia anticipada y límite de altura. |
| **Semilla (opcional)** | **Automática** usa una semilla estable derivada de las entradas. Introduce un entero para comparar otra búsqueda determinista; vacía para recuperar automática. No es un deslizador de calidad. |

El detalle afecta a las transiciones superiores, no a la exigencia de fundación opaca. No aumenta resolución ni reduce ancho de línea. Los colores añadidos pueden no ayudar a esta imagen.

Con la misma semilla, los niveles heurísticos superiores conservan el mejor resultado del inferior, salvo con **Conservar sombreado**. Sigue siendo optimización de predicciones. El orden base exacto comprueba 109 600 órdenes no vacíos con ocho filamentos y 986 409 con nueve. Las repeticiones usan refinamiento separado, no una demostración exhaustiva de todos los apilamientos repetidos.

## Zona importante

Marca una cara o un texto [en 2D](loading-images#mark-the-important-area) y la pintura automática dará preferencia a los colores de esa zona. Los píxeles marcados se reparten el porcentaje del control deslizante y toda la imagen se reparte el resto, así que una marca pequeña cuenta tanto como una grande. Con más filamentos las marcas consiguen más; con solo dos rara vez cambian algo.

Con **Correspondencia de colores mejorada** activada, la pintura automática planifica una vez sin las marcas y otra con ellas. Solo usa el segundo plan si la zona marcada se acerca más. **Resultados** muestra ambos valores para la zona marcada y para el resto de la imagen, y así ves lo que pierde el resto. Las marcas cuentan por color: una pared del mismo color que una cara cambia con ella. Con **Conservar sombreado**, las marcas también refuerzan el sombreado de esa zona, y así una cara marcada queda menos plana.

- Los modelos normales y **Pintura plana** necesitan **Correspondencia de colores mejorada**. Sin ella, el brillo decide las capas y las marcas no cambian nada.
- **Pilas por región** y **Modo multicabezal** usan las marcas con ella o sin ella. Ahí se comparan los modelos terminados, así que **Resultados** muestra la zona marcada cuando creas el modelo.

## Vista de resultados

Cuando la Pintura automática termina el cálculo, el panel derecho muestra un selector **Modelo 3D** / **Resultados**. **Resultados** se abre la primera vez que aparecen resultados, y cada **Generar modelo 3D** vuelve a **Modelo 3D**. Volver a calcular mantiene la vista que elegiste. En el móvil, los **Resultados** ocupan toda la pantalla y solo se abren cuando los eliges. Empiezan con tu imagen y la impresión prevista; arrastra el divisor para compararlas.

| Sección | Qué muestra |
| ------- | ----------- |
| **Resumen** | Lo bien que coinciden los colores y si están calibrados, además del ΔE medio, la certeza y la altura de la pila. |
| **Zona importante** | Aparece cuando las marcas pueden cambiar el modelo: ΔE medio en la zona marcada y en el resto de la imagen, sin las marcas y con ellas. |
| **Siguiente paso** | Qué hacer a continuación: imprimir una Prueba de paleta para los colores simulados más grandes, completar una prueba de validación o probar otro filamento. **Sugerir el siguiente filamento** también está aquí. |
| **Colores** | Cada color de la imagen junto a su color de impresión previsto, su ΔE, el origen de la predicción y su proporción de la imagen. El peor color va marcado. Ordena la lista por **Mayor área** o **Peor coincidencia**. |
| **Típico** / **Percentil 95** / **Peor** | **Típico** es la mediana de ΔE por área de imagen. Como mucho, el 5 % del área de la imagen con predicción está peor que el **Percentil 95**. **Peor** es el peor color individual. |
| **Zonas de transición** y **Detalles** | Contraídos por defecto, aunque la barra de colores de la pila de filamentos siempre se ve. Detalles contiene el desglose de la separación de colores, los factores de la Confianza del resultado, el modelo de apariencia y las estadísticas del optimizador descritas más abajo. |

Haz clic en un color de la lista **Colores** para ver dónde está en la imagen.

ΔE compara un color objetivo con la predicción de Kromacut para él. Un ΔE pequeño solo significa que la predicción está cerca; una predicción simulada aún puede diferir de la impresión real. Con **Correspondencia de colores mejorada** desactivada, un modelo estándar fija las alturas según la luminancia y no según estas coincidencias, así que el informe indica que los colores listados son solo las coincidencias imprimibles más cercanas. Con **Modo multicabezal** o **Pilas por región**, la impresión puede usar pilas distintas de la secuencia compartida, así que el informe marca los colores listados y el ΔE como estimaciones.

Cuando un ajuste cambia después de generar el modelo y este ya no coincide, la pestaña **Modelo 3D** muestra un punto y la vista 3D muestra una pequeña etiqueta **Desactualizado**. El modelo anterior sigue visible y aún puedes girarlo, ampliarlo y exportarlo. Pulsa **Regenerar** en la etiqueta, o **Generar modelo 3D**, cuando quieras que el modelo coincida con los resultados.

**Copiar**, junto al título **Colores**, copia la lista al portapapeles como tabla, lista para pegar en una hoja de cálculo.

## Comparar resultados

Pulsa **Conservar este** en un modelo generado para apartarlo. Cambia los ajustes que quieras, genera el modelo de nuevo y abre **Comparar** para ver ambos uno al lado del otro: la imagen que imprime cada uno, su ΔE medio, altura, cambios de filamento y filamentos, y una lista de los ajustes que difieren. El verde marca el mejor número. La imagen y el ΔE usan los colores que el modelo imprime de verdad, así que pueden diferir de las coincidencias más cercanas de **Resultados**.

**Usar este** restaura todos los ajustes del resultado conservado, incluidos sus filamentos y la semilla, y lo genera de nuevo. **Deshacer**, junto al modelo, vuelve a los ajustes que tenías antes. No cambia la [zona importante](#important-area) de la imagen. Si mientras tanto cambió esta, la calibración o la versión de Kromacut, el plan puede ser distinto y un aviso lo indica.

Puedes conservar hasta cuatro modelos de Pintura automática; las imágenes pequeñas sobre las tarjetas eligen cuál comparar. Tras editar la imagen 2D, los resultados conservados se mantienen, pero marcados como hechos con otra versión. Se guardan en los [archivos de proyecto](loading-images#save-and-open-projects). Cargar otra imagen los borra, y también recargar la página si no guardaste un proyecto.

## Zonas de transición y confianza

Estos indicadores están en la vista de resultados: las zonas en **Zonas de transición** y el resto en **Detalles**.

| Indicador | Interpretación |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zonas de transición** | Secuencias físicas con inicio, final y grosor. Las insignias de compresión indican menos grosor del ideal. |
| **Altura total / capas físicas** | Dimensiones calculadas, no número de colores de imagen o bobinas. |
| **Estado de separación** | Colores conservados y fusionados, capacidad, peor ΔE conservado y repeticiones. Los objetivos fusionados no son coincidencias correctas fuera del límite. |
| **Modelo de apariencia** | Indica si la predicción se apoya en simulación, comportamiento ajustado, comparaciones locales o matriz. Un número de medidas no significa que cada resultado se haya medido. |
| **Confianza de predicción: media / mínima** | Respaldo de colores realmente asignados. La media ponderada puede ocultar una región débil que revela el mínimo. Los recuentos distinguen mediciones, interpolación, ajuste y simulación. |
| **Confianza del resultado** | Combina calibración HD, cobertura y compresión. No es un porcentaje medido de exactitud ni equivale a confianza de predicción. |
| **Calibración / Cobertura / Compresión** | Calidad de evidencia HD, cobertura de colores originales e impacto del límite de altura. Valores altos no certifican la impresión. |
| **Puntuación de calidad** | Comparación del optimizador, no medición. En separación no estricta incompleta pasa a **Paleta parcial**. |
| **Iteraciones / Acierto de caché** | Trabajo de búsqueda y reutilización. Más iteraciones no prueban mejor color. |
| **Óptimo exacto / Mejor encontrado** | Comparación exhaustiva aplicable sin repetición frente a refinamiento heurístico o repetido. Ninguno demuestra exactitud física. |
| **Ninguna secuencia eliminable** | No se puede quitar una sola secuencia conservando las prioridades. Otro reordenamiento de varias podría ser mejor. |

La evidencia se debilita lejos de mediciones, si observaciones cercanas discrepan o si las predicciones de validación fallan. La correspondencia normal puede incluir un coste acotado de incertidumbre. La separación usa ΔE bruto para admisibilidad, así que la incertidumbre no valida un color fuera del límite.

Tras cambiar proceso o altura de capa, revisa este resumen. Una puntuación general alta no significa que toda receta nueva esté respaldada. Consulta [Flujos de calibración](calibration-workflows).

## Sugerir el siguiente filamento

**Sugerir el siguiente filamento** está en la sección **Siguiente paso** de la vista de resultados. Busca un color hipotético que mejore la cobertura. No es un anuncio de producto ni una bobina ya cargada.

| Campo o acción | Significado |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Muestra hexadecimal** | Color opaco sugerido. |
| **ΔE estimado +… %** | Reducción estimada del error medio de imagen considerando mezclas si se añade. Mayor es mejor; no es confianza. |
| **HD** | Estimación inicial tomada del filamento existente perceptualmente más cercano. No está medida para un producto. |
| **Captura** | Porcentaje de píxeles cuyo error estimado mejora. |
| **Aislamiento** | Distinción respecto a filamentos actuales de 0 a 1. Mayor indica un hueco de cobertura más separado. |
| **Añadir a filamentos** | Añade una fila de trabajo llamada `Kromacut-Suggestion-…` y recalcula. |

Busca una bobina real si la sugerencia sirve y después introduce su color y calibración. No imprimas suponiendo que la fila hipotética ya está disponible. Las sugerencias se restablecen si cambian colores o filamentos. Si no hay candidato, el conjunto actual ya cubre bien la imagen según esta prueba aproximada.

## Pilas por región

Activa **Pilas por región** para que cada color de la imagen tenga su propia pila de filamentos. Normalmente cada color imprime las primeras capas de una única secuencia de filamentos compartida, así que un color que necesita una pila poco habitual obliga a todos los colores que están por encima a imprimir también esas capas. Con esta opción, cada color parte de la base compartida y continúa con su propia pila corta de cualquiera de los filamentos cargados. Un color solo cambia cuando se prevé que su propia pila se vea igual o mejor. A menudo es simplemente la parte superior visible de su pila anterior, porque unas pocas capas más abajo las capas profundas ya no cambian el color.

- Varios filamentos comparten una misma capa impresa, por lo que se necesita una impresora multimaterial (AMS, CFS o cambiador de herramientas). Exporta en 3MF y asigna cada objeto de filamento en el laminador.
- **Máx. filamentos por capa** (2–16, 4 por defecto) limita cuántos filamentos puede contener una capa. En pintura plana todos los colores terminan en la misma capa de la cara, así que el límite nunca baja de lo que ya necesita la pintura plana normal.
- Las impresiones en relieve necesitan más cambios de herramienta que la secuencia compartida. Las placas de pintura plana suelen ser más delgadas, con aproximadamente el mismo número de cambios de herramienta.
- El tramado de altura no se aplica, y las pilas por región no se pueden combinar con el modo multicabezal. Con la separación de colores activada, los colores que mantiene separados siguen separados también en sus propias pilas, dentro de su límite. Se planifican hasta 128 colores de la imagen, menos en imágenes muy grandes; con más, el modelo usa la secuencia compartida, así que reduce antes las paletas grandes en 2D. **Conservar sombreado** solo da forma a la secuencia compartida; la pila propia de una región busca su color más cercano.

## Capa base

**Capa base** añade una primera capa de un filamento de tu perfil bajo todo el modelo, por ejemplo un reverso negro o blanco uniforme. La base tiene el grosor de una primera capa, con la altura de **Primera capa** con la que se crea el modelo; en Pintura plana boca abajo se redondea hacia arriba a capas normales completas. La pintura automática planifica sus propios colores encima: su primer color ya no tiene que ser una base opaca, así que la base puede transparentarse a través de capas finas, y los colores previstos lo tienen en cuenta. **Ninguna** no añade base, como antes. Si eliminas el filamento de la base del perfil, la elección vuelve a Ninguna.

- Elegir el filamento con el que la pintura automática empezaría de todos modos no cambia nada, porque ese filamento ya es la base opaca.
- La base funciona con todos los métodos de impresión de la pintura automática. Con la secuencia de cambios compartida, la impresión empieza con el filamento de la base. En Pintura plana boca arriba es la capa inferior, y en Pintura plana boca abajo es el reverso de la placa, que se imprime al final. Las pilas por región y el modo multicabezal la mantienen como primera capa de cada color.
- El filamento oculto nunca sustituye a la base. Solo imprime capas ocultas por encima de ella.
- **Altura máxima** incluye la base.

Cambiar la base vuelve a ejecutar la pintura automática, así que los resultados se actualizan y el modelo se marca como desactualizado. Las instrucciones de impresión añaden un recuadro **Capa base** que indica el filamento de la base.

## Filamento para el material oculto

En el interior de una impresión, las capas superiores pueden ocultar el material por completo. **Material oculto** imprime ese material con otro filamento de tu perfil, por ejemplo uno barato o abundante. Kromacut solo considera oculto el material si ese filamento no mueve ningún color previsto más de ΔE 1, así que una base oscura fina sobre un filamento oculto claro se queda como está. **Auto** mantiene la base y el fondo como antes, igual que elegir el filamento de la base.

- En Pintura plana y con pilas por región, el filamento oculto imprime las capas inferiores ocultas de cada color y el fondo bajo las columnas más cortas. Es un objeto de filamento más, llamado Filler, salvo que el mismo filamento imprima también capas visibles.
- Con la secuencia de cambios compartida solo pueden cambiar las capas ocultas bajo todos los colores, así que normalmente no hay nada oculto. Si lo hay, la impresión empieza con el filamento oculto, tras la capa base si se ha establecido una, y cambia después a la base.
- En el modo multicabezal, el filamento oculto va en un cabezal libre. Si no hay ninguno, va en un cabezal cuyo filamento ya no necesitan esas capas, y el programa de cabezales añade un punto de cambio tras esas capas. Si no queda ningún cabezal libre, esas capas mantienen su propio filamento, y la línea bajo la opción lo indica.
- La línea bajo la opción muestra qué parte del modelo imprime el filamento oculto y cuántos cambios o cambios de herramienta añade o ahorra. También avisa cuando una capa tiene más filamentos que **Máx. filamentos por capa**.

Cambiar el filamento oculto marca el modelo como desactualizado sin volver a ejecutar la pintura automática, así que vuelve a generarlo para aplicarlo. La vista previa 3D muestra esas partes en su color, y el rango de capas las muestra dentro del modelo. Las instrucciones de impresión añaden un recuadro **Filamento oculto** que indica qué cargar, salvo con la secuencia de cambios compartida, donde el plan de cambios incluye el filamento oculto.

## Impresión multicabezal

Activa el modo multicabezal en la pintura automática y elige 2–8 cabezales y una profundidad de búsqueda. Al crear el modelo se analiza el orden de los filamentos en segundo plano y se asigna a cada región de la imagen su propio filamento en cada capa. La vista previa muestra la mezcla simulada; **Colores de filamento** muestra el filamento real. El modo multicabezal y la pintura plana se excluyen mutuamente.

Activar **Modo multicabezal** desactiva **Pintura plana** y **Pilas por región**, y activar cualquiera de estas dos opciones desactiva **Modo multicabezal**. Una nota breve junto al interruptor indica qué modo se desactivó.

Tras crear el modelo correctamente, sigue el programa de cabezales en las instrucciones de impresión: carga los filamentos indicados antes de imprimir, deja sin usar los cabezales marcados como VACÍO y recarga solo los señalados en cada punto de control. Exporta como 3MF para conservar las asignaciones físicas de cabezales, los colores de los filamentos y los marcadores de pausa M600 en las mismas capas de cambio. Usa una impresora multicabezal compatible y comprueba las asignaciones, las alturas de capa y las pausas en tu laminador.

Si el análisis falla o no encuentra una disposición utilizable que mejore el resultado, se crea el modelo normal de un solo cabezal y se muestran su color inicial, sus instrucciones de cambio de color y un aviso. Cambiar la imagen cancela el análisis pendiente; vuelve a crear el modelo para la nueva imagen.

Las impresiones de calibración usan el mismo número de cabezales mientras el modo multicabezal está activado; consulta [Flujos de calibración](calibration-workflows). Para conocer los tramos, las ventanas, la profundidad de búsqueda y el flujo completo, consulta [Impresión multicabezal](multi-head-printing).

Siguiente: [Pintura plana](flat-paint), [Flujos de calibración](calibration-workflows) o [Generación y exportación](generating-exporting-output).
