---
title: Cargar imágenes
slug: loading-images
order: 30
description: Importa, recorta, redimensiona y retoca los píxeles antes de que se conviertan en zonas impresas.
---

# Cargar imágenes

En modo **2D**, preparas la imagen que usará el modelo 3D. Los cambios de color afectan a los objetivos; las ediciones de píxeles afectan a formas y detalles de la impresión.

## Elegir un original

Sin ninguna imagen cargada, la vista 2D muestra una zona para soltar: arrastra una imagen sobre ella o haz clic en **Elegir imagen**. Con una imagen ya cargada, haz clic en **Elegir archivo** en la barra de la vista previa o arrastra otra imagen a la vista 2D. Solo se carga el primer archivo del grupo. Usa un formato que pueda decodificar tu navegador o la vista web de escritorio; PNG resulta útil cuando importa la transparencia. Revela primero los RAW de cámara y expórtalos a un formato de imagen normal. Si un archivo no se puede leer como imagen, por ejemplo porque está dañado o se descargó a medias, Kromacut muestra un error y conserva la imagen actual. Kromacut usa límites conservadores de importación de 268 millones de píxeles (16384×16384) y 65535 píxeles por lado. En iPhone y iPad, incluido el modo de navegación de escritorio, el límite de píxeles es de 16 millones (4096×4096) para mantener la compatibilidad con versiones antiguas de Safari. El navegador puede imponer un límite menor de ancho o alto. Si se rechaza una imagen, se conserva la actual; reduce el archivo en un editor de imágenes al tamaño indicado en el error y vuelve a intentarlo.

También puedes pegar una imagen con **Ctrl+V** (**⌘V** en Mac) mientras no uses un campo de texto ni haya un diálogo abierto. Puedes soltar archivos en cualquier parte de la ventana, en 2D y 3D: una imagen se abre en 2D, un proyecto `.kproj` pregunta antes de reemplazar tu trabajo y un perfil de filamentos `.kfil` se añade a Pintura automática. Los archivos se rechazan durante una edición, una generación o una exportación.

Kromacut empieza sin imagen y las herramientas de imagen aparecen al cargar una. **Probar un ejemplo** carga el logotipo de Kromacut para experimentar. El ejemplo en sí nunca se guarda, así que al recargar con el ejemplo sin editar vuelve a aparecer la zona para soltar; en cuanto lo editas, la imagen editada se guarda como cualquier otra. Tras un cierre inesperado o una recarga, Kromacut vuelve a abrir tu imagen anterior si su copia guardada aún se puede leer y, si no, muestra la zona para soltar. Cargar otra imagen, o el ejemplo, inicia un proyecto nuevo: sustituye la imagen de trabajo y empieza un historial de deshacer nuevo. Si la imagen o su historial de deshacer cambiaron desde la última vez que guardaste o abriste un proyecto, Kromacut pregunta primero si quieres **Guardar proyecto…**, **No guardar** o **Cancelar**. Cargar una imagen no la publica ni descarga un original desde un enlace web pegado.

## Inspeccionar sin cambiar la imagen

| Control | Efecto |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Rueda del ratón | Amplía alrededor del puntero. Solo cambia la vista, no la resolución ni el tamaño de impresión. Los botones de la esquina también cambian el zoom, y **Ajustar la imagen a la vista** vuelve a mostrar la imagen completa. En pantallas táctiles, pellizca para hacer zoom. |
| Arrastre izquierdo | Desplaza cuando no hay una herramienta de retoque activa. |
| Arrastre central, o arrastrar con **Espacio** pulsado | Desplaza incluso con una herramienta activa. |
| Fondo | Elige qué se ve detrás de la imagen: cuadriculado, blanco, negro o liso. No forma parte de la imagen ni de la impresión. Las imágenes con partes transparentes reciben el cuadriculado por sí solas. |
| Histograma | Muestra cómo se reparten el rojo, el verde y el azul de la imagen, de oscuro a la izquierda a claro a la derecha, con una línea blanca para el brillo. Sigue los ajustes y omite los píxeles transparentes. |
| Insignia de tamaño | Muestra las dimensiones en píxeles y el tamaño de impresión de la zona visible con el **Tamaño de píxel** actual. Al apuntar a la imagen con el ratón, también se ven el color y la posición de ese píxel. |
| Original | Haz clic para mostrar un separador que puedes arrastrar: a la izquierda la imagen que abriste, a la derecha tus ediciones. Vuelve a hacer clic o pulsa Escape para cerrarlo. Mantén pulsado para ver la imagen que abriste en lugar de tus ediciones. Aparece tras la primera edición y no cambia nada. |
| Porcentaje de zoom | Abre un menú con valores del 50 % al 400 %, **Ajustar** y **Cuadrícula de píxeles**, que dibuja líneas entre los píxeles desde el 800 % de zoom. |
| Vista general | Con el zoom ampliado, muestra la imagen completa con un marco alrededor de la parte visible. Arrastra el marco o pulsa las teclas de flecha para desplazar la vista. |
| Pantalla completa | Oculta los ajustes para que el lienzo ocupe toda la ventana. Pulsa de nuevo el botón o Escape para recuperarlos. |
| Más herramientas | En pantallas estrechas, reúne las herramientas que no caben en la barra. |

La vista mantiene bordes de píxel nítidos en lugar de suavizarlos. Amplía para encontrar píxeles aislados y detalles estrechos.

## ¿Recortar, redimensionar o cambiar el tamaño de impresión?

![Recortar elimina parte de la imagen, redimensionar reduce la resolución y Tamaño de píxel cambia la escala física de cada píxel.](30_crop_resize_scale.svg)

_Las dimensiones esquemáticas ilustran la relación, no un tamaño recomendado de impresión._

### Recortar

Haz clic en **Recortar**, elige una forma (**Libre**, **1:1**, **4:3**, **16:9** o **3:4**) y arrastra la selección o sus controles de esquina y borde. El tamaño junto a la selección es el que obtendrás. Escribe ahí un ancho o un alto para un tamaño exacto en píxeles, y usa las teclas de flecha para mover la selección un píxel, o diez con **Mayús**. Después elige **Aplicar recorte**. **Cancelar** o **Escape** deja la imagen intacta. El recorte conserva el rectángulo seleccionado a la resolución de píxeles de la imagen. **Ajustar** aparece cuando la imagen tiene bordes transparentes. Ajusta la selección a los píxeles visibles.

Recorta márgenes innecesarios antes de reducir colores para que no compitan con el sujeto por la paleta. El recorte es rectangular; usa transparencia para un fondo irregular.

**Girar o voltear**, junto a **Recortar**, gira la imagen un cuarto de vuelta a la izquierda o a la derecha, o la refleja. Ningún píxel se mezcla y cada giro es un paso de deshacer. El menú queda abierto, así que haz clic dos veces para media vuelta.

### Cambiar tamaño de imagen

La **Escala** va del **1 % al 100 %** y empieza en el **100 %**, que no cambia nada. Los botones de al lado pasan directamente al **25 %**, **50 %** o **75 %**. También puedes escribir un **Ancho** o un **Alto** en píxeles; el otro lado se ajusta solo. Las líneas sobre **Aplicar** muestran el tamaño antes y después, y lo grande que será la impresión con el **Tamaño de píxel** actual. Haz clic en **Aplicar** para reducir. La flecha vuelve al 100 %; no restaura la imagen.

**Boquilla** elige el tamaño en el que un píxel es tan ancho como una línea impresa, el **Ancho de línea** de los [ajustes de impresión 3D](3d-mode#effective-line-width). La boquilla no puede imprimir píxeles más finos, así que se pierde poco detalle visible y el modelo pesa menos. La impresión se encoge con los píxeles: después de **Aplicar**, pon **Tamaño de píxel** en 3D al valor indicado para conservar su tamaño.

Elige cómo se combinan los píxeles. **Suave**, el predeterminado, mezcla píxeles vecinos. Va bien con fotos, pero puede introducir colores mezclados de borde y transparencia parcial, así que redimensiona antes de cuantizar o vuelve a reducir colores después. **Nítido** da a cada píxel nuevo el color exacto más frecuente del área que cubre, así que nunca añade un color. Úsalo en imágenes con los colores ya reducidos; las fotos quedan más dentadas. Kromacut recuerda la elección en este dispositivo, y ambos funcionan igual en cualquier navegador. Las aplicaciones repetidas reducen la imagen ya reducida: dos aplicaciones al 50 % dejan el 25 % de la anchura y altura originales. Usa Deshacer para recuperar detalle en vez de intentar ampliarlo aquí.

### Tamaño físico en 3D

**Tamaño de píxel** expresa milímetros por píxel, no resolución. Una imagen completamente opaca de 1000 píxeles de ancho a 0,1 mm/píxel mide 100 mm. Reducirla a 500 píxeles con el mismo ajuste da 50 mm. Cambiar a 0,2 mm/píxel recupera los 100 mm, pero no el detalle descartado. Los márgenes exteriores totalmente transparentes se excluyen de la superficie del modelo.

Reducir dimensiones en píxeles disminuye el procesamiento y la geometría. Cambiar solo Tamaño de píxel no elimina píxeles. Consulta [Modo 3D](3d-mode) para los controles de escala física.

## Retocar píxeles

**Pincel**, **Goma**, **Relleno**, **Texto** y **Tomar color de la imagen** usan píxeles de borde duro sin suavizado. Un color personalizado aún puede añadir un color a la paleta; los bordes duros evitan mezclas accidentales en los contornos.

![El pincel añade píxeles de color exacto, la goma los elimina con transparencia, el relleno cambia una región conectada y el texto se convierte en píxeles de borde duro.](31_pixel_tools.svg)

| Herramienta o campo | Funcionamiento | Efecto en la impresión |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pincel | Arrastra para pintar píxeles opacos. El tamaño es un diámetro de 1 a 64 píxeles, con 4 por defecto. Escribe el tamaño o pulsa **[** y **]** para cambiarlo. Mantén **Mayús** y haz clic para trazar una línea recta desde el final del último trazo, también con Borrador. | Repara contornos, une regiones o engrosa detalles. El cursor muestra su superficie. |
| Goma | Usa el mismo tamaño, pero escribe píxeles completamente transparentes. | Quita material de la forma y puede crear agujeros o separar piezas. |
| Relleno | Sustituye la región pulsada que coincida exactamente en RGB y alfa. **Colores similares** incluye también los cercanos: 0 solo el color exacto, 50 el rango más amplio. Las conexiones son por bordes, no diagonales. | Recolorea una región conectada, no todas las apariciones del color. Sube **Colores similares** en fotos y sombreados. |
| Tomar color de la imagen | Muestrea un píxel original no transparente y cambia al pincel. | Reutiliza un color de la imagen subyacente, no el efecto de un ajuste sin aplicar. |
| Medir | Arrastra sobre la imagen para leer una distancia en milímetros con el **Tamaño de píxel** actual, y en píxeles. Mantén Mayús para una línea recta o diagonal. | Ninguno; solo mide. |
| Color de herramienta | Elige de Colores de la imagen, usa el cuentagotas o escribe seis dígitos hexadecimales. Cerrar el cuadro confirma la selección. Los colores más usados de la imagen están al lado para elegirlos con un clic. | Define el color opaco del pincel, relleno o texto. |
| Tamaño de texto | Tamaño de fuente de 6 a 128 píxeles, con 24 por defecto. | Un texto mayor deja detalles mayores a una escala física fija; no es un valor en milímetros. |
| Fuente | Sans, Serif, Mono u Oxanium, con o sin negrita. Sans es la fuente estándar de tu dispositivo. | Los trazos en negrita se imprimen mejor. El texto colocado son píxeles, así que al deshacer y en los proyectos guardados se ve igual en cualquier dispositivo. |

Cada selector de color muestra también, en **Recientes**, los últimos ocho colores que has usado.

### Colocar texto

Selecciona Texto, haz clic en la imagen y escribe. Intro añade una línea. Arrastra el control superior del cuadro para moverlo o el del borde derecho para ajustar el salto de línea. El tamaño y color actualizan el borrador.

Pulsa la marca de verificación o **Ctrl+Intro** (**Comando+Intro** en macOS) para aplicar. Hacer clic en otro punto, cambiar de herramienta o abrir **Modelo 3D** también lo confirma. X o **Escape** descarta el borrador abierto; otro Escape sale de la herramienta. El texto aplicado se convierte en píxeles, no en un objeto de texto editable.

Cada trazo modificado, relleno o colocación de texto constituye un paso del historial. Un trazo de un píxel a 0,1 mm/píxel solo tiene 0,1 mm de ancho, por grande que parezca ampliado. Inspecciona las letras finas en el laminador.

## Marcar la zona importante

Elige el botón del marcador, después de las herramientas de recorte y contorno, o pulsa **M**, y arrastra sobre lo que deba coincidir mejor, como una cara o un texto. La [pintura automática](auto-paint#important-area) se esfuerza entonces más con los colores de esa zona. **Borrar** borra marcas y **Quitar** las elimina todas. El tamaño va de 1 a 256 píxeles de imagen, 32 de forma predeterminada.

Las marcas están encima de la imagen y nunca cambian sus píxeles. Solo se ven mientras la herramienta está abierta. Cada marca es un paso que se puede deshacer. Las marcas siguen los recortes, los contornos, los cambios de tamaño, los giros y los volteos, y se guardan en el proyecto.

## Añadir un contorno

**Contorno**, junto a **Recortar** en la barra de herramientas de la vista previa, dibuja un contorno de un solo color a lo largo del borde de la forma: allí donde un píxel con color toca uno totalmente transparente. Sigue siluetas irregulares y las siluetas de los huecos. Todo lo que queda fuera de la imagen cuenta como transparente, así que una imagen sin transparencia recibe un marco.

Mientras Contorno está abierto, la imagen muestra una vista previa del resultado y todavía no cambia nada. **Aplicar** aplica el contorno como un único paso de deshacer y cierra la herramienta; **Cancelar** o **Escape** la cierra sin cambios. Contorno, Recortar y las herramientas de retoque se usan de una en una.

| Ajuste | Cómo funciona | Efecto en la impresión |
| --- | --- | --- |
| Grosor | De 1 a 64 píxeles de imagen; 4 por defecto. | A 0,1 mm/píxel, el contorno por defecto mide 0,4 mm, más o menos una línea de extrusión. Revisa los contornos más finos en el laminador. |
| Color | Empieza con el más oscuro de los colores más usados de la imagen. Elige una muestra, toma un color de la imagen con el cuentagotas o usa **Otro color**. | Un color de la imagen no añade colores a la paleta. Un color que aún no está en la imagen muestra un aviso, porque añade uno. |
| Posición | **Exterior** crece hacia la zona transparente, **Interior** cubre los píxeles del borde de la propia forma y **Centrado** reparte el grosor; si el grosor es impar, el píxel sobrante va por fuera. | Exterior agranda la forma. Interior mantiene su tamaño pero cubre detalles del borde. |
| Esquinas | **Redondas** redondea todas las esquinas del contorno, por dentro y por fuera, como un marco redondeado: el borde interior se curva con un radio igual al grosor y el exterior lo rodea. Con **Interior**, la silueta propia de la forma conserva sus esquinas. Las partes demasiado finas para esa curva, como líneas finas, puentes cortos, huecos pequeños y picos agudos, conservan su forma. **Cuadradas** mantiene esquinas vivas. | Redondas cubre con el color del contorno los píxeles de la imagen en las esquinas y en los pequeños salientes, incluso con **Exterior**. |
| Contornear también los huecos | Activado por defecto. Desactívalo para dejar intactas las siluetas de los huecos. | Un hueco es una zona transparente que no llega al borde de la imagen. |

Cuando un contorno Exterior o Centrado llega al límite de la imagen, el lienzo crece por ese lado, solo lo que el contorno necesita. El panel muestra el nuevo tamaño antes de aplicar. El grosor, la posición, las esquinas y el ajuste de huecos se recuerdan en este dispositivo. El color no se guarda entre sesiones; empieza con el más oscuro de los colores más usados de la imagen.

Contorno trabaja sobre la imagen subyacente, no sobre ajustes sin aplicar, y trata los píxeles parcialmente transparentes como parte de la forma. Aplica antes los ajustes si deben afectar a los píxeles bajo el contorno.
## Redondear los bordes

**Redondear bordes**, en la barra de herramientas de la vista previa después de **Contorno**, redondea las esquinas y los escalones a lo largo del borde de la forma: allí donde un píxel de color toca uno totalmente transparente. Todo lo que queda fuera de la imagen cuenta como transparente, así que a una imagen sin transparencia se le redondean las cuatro esquinas, y una forma que toca el borde de la imagen se redondea donde se encuentra con él. El lienzo nunca crece.

Mientras Redondear bordes está abierto, la imagen muestra una vista previa del resultado y todavía no cambia nada. **Aplicar** lo aplica como un solo paso de Deshacer y cierra la herramienta; **Cancelar** o **Escape** la cierran sin cambios. Redondear bordes, Contorno, Recortar y las herramientas de retoque se usan de una en una.

| Ajuste | Cómo funciona | Efecto en la impresión |
| --- | --- | --- |
| Radio de las esquinas | De 1 a 64 píxeles de imagen; 4 por defecto. | A 0,1 mm/píxel, un radio de 4 píxeles mide 0,4 mm. |
| Rellenar esquinas interiores | Activado por defecto: las esquinas interiores se rellenan mientras se recortan las exteriores. Un píxel rellenado copia el color más cercano de la forma. | Desactívalo para solo quitar píxeles. |
| Redondear también los huecos | Activado por defecto. Desactívalo para dejar intactos los contornos de los huecos; un hueco justo en una esquina recortada aún puede abrirse. | Un hueco es una zona transparente que no llega al borde de la imagen. |
| Proteger partes finas | Activado por defecto. Las líneas, los puntos y las separaciones más finos que el doble del radio conservan su ancho, y sus extremos se redondean a su medida. Los ángulos rectos y más abiertos se redondean por completo; las puntas agudas cuentan como partes finas y conservan su punta. Un hueco cerca de una esquina conserva su pared, así que esa esquina se redondea menos. | Desactivado, el radio borra las partes finas y cierra las separaciones estrechas. |

Los píxeles quitados quedan totalmente transparentes y los rellenados copian un píxel cercano de la forma, así que no aparecen colores mezclados. El radio y los interruptores se recuerdan en este dispositivo. Redondear bordes trabaja sobre la imagen subyacente, no sobre ajustes sin aplicar, y trata los píxeles parcialmente transparentes como parte de la forma.

## Quitar un fondo

No hay selección automática de sujeto ni eliminación de fondo por IA. Para un fondo liso, haz clic en su muestra en Colores de la imagen, elige **Recolorear…**, hazla totalmente transparente y aplica. Esto elimina todas las coincidencias exactas, incluidos píxeles del sujeto. Usa Goma para una eliminación local y el cuadriculado para revisar el contorno.

**Fusionar con…** mueve los píxeles a otro color en vez de volverlos transparentes, salvo que los fusiones con píxeles transparentes que ya estén en la imagen. Consulta [Colores de la imagen](reducing-colors#image-colors).

## Deshacer, descargar y borrar

**Deshacer** y **Rehacer** recorren cambios confirmados como recorte, redimensionamiento, aplicación de ajustes, cuantización, eliminación de tramado, ediciones de muestras y retoques. No son un historial de cada ajuste o movimiento de deslizador. Una nueva edición borra la ruta de rehacer, y una imagen nueva inicia un historial nuevo. Kromacut también guarda en este dispositivo una copia de recuperación de la imagen de trabajo y de hasta sus últimos 30 pasos de Deshacer y 30 de Rehacer, que vuelven tras un cierre inesperado o una recarga. Las imágenes muy grandes guardan menos pasos, y las ventanas privadas solo la imagen actual. La copia no es una copia de seguridad y se pierde al borrar los datos de la aplicación o del navegador; descarga la imagen si quieres conservarla. El botón **Historial** de la barra de herramientas 2D muestra cada paso por su nombre; elige uno para volver o avanzar hasta él.

**Descargar imagen** guarda la imagen de trabajo subyacente como PNG a su resolución de píxeles. Excluye zoom, cuadriculado, controles de recorte y borradores de texto. Confirma el texto y **Aplica los ajustes** antes para incluirlos. En escritorio se abre un diálogo de guardado; en navegador depende de los ajustes de descarga. **Copiar imagen**, en el mismo menú, pone la misma imagen en el portapapeles para pegarla en otra aplicación.

**Quitar imagen** vacía el espacio de trabajo, no los ajustes, y vuelve a mostrar la zona para soltar. Después, un aviso ofrece **Deshacer**, que devuelve la imagen con sus pasos de deshacer. Al cerrar el aviso o cargar otra imagen, la quitada se pierde. Descarga una copia antes si necesitas conservarla. Quitar la imagen también borra la copia de recuperación, así que no vuelve a aparecer al abrir Kromacut de nuevo.

## Guardar y abrir proyectos

El nombre del proyecto está en la parte superior de la ventana o, en teléfonos, encima de los controles. Haz clic en él para guardar, abrir o cambiar el nombre del proyecto. Un punto azul indica cambios en la imagen que aún no están en un archivo de proyecto. **Guardar proyecto** reúne la imagen, los ajustes, la cuantización, las paletas marcadas, los parámetros de impresión y los filamentos de trabajo en un archivo `.kproj`. Confirma **Abrir proyecto** para sustituir la sesión. Si falta una paleta personalizada, se crea una copia. Se conservan los ajustes de impresión guardados. Los resultados que conservas para [comparar](auto-paint#compare-results) también se guardan; las versiones anteriores de Kromacut abren el proyecto sin ellos.

**Proyecto nuevo**, en el mismo menú, empieza de cero sin imagen ni pasos de deshacer; tus filamentos y ajustes de impresión se mantienen. El punto azul también marca los cambios en ajustes de imagen, filamentos, ajustes de impresión y resultados conservados. Kromacut pregunta por los cambios sin guardar antes de iniciar un proyecto nuevo.

Elige una **Carpeta de proyectos** en **Ajustes** para que **Guardar proyecto** ponga allí cada proyecto, un archivo cada uno. Un proyecto nuevo usa su nombre como nombre de archivo, con un número si ya está ocupado. Al cambiar el nombre de un proyecto, su archivo cambia de nombre al guardar de nuevo. Si otro programa ha modificado el archivo, Kromacut pregunta si quieres reemplazarlo o guardar una copia. **Guardar como…** sigue guardando donde quieras. Funciona en la aplicación de escritorio y en Chrome, Edge y otros navegadores Chromium, que pueden volver a pedir acceso a la carpeta. Firefox y Safari descargan el archivo. Cambiar u olvidar la carpeta nunca mueve ni elimina proyectos.

**Proyectos**, en el mismo menú o en la pantalla de inicio, muestra todos los proyectos de la carpeta de proyectos con su vista previa, nombre y último cambio. Haz clic en un proyecto para abrirlo; Kromacut pregunta antes por los cambios sin guardar. Puedes buscar, ordenar por fecha o nombre y usar el menú **⋯** de una tarjeta para cambiar el nombre, duplicar o eliminar un proyecto. La aplicación de escritorio también muestra los archivos en su carpeta y mueve los proyectos eliminados a la papelera. En un navegador se eliminan definitivamente. Sin carpeta de proyectos, la página muestra copias de los últimos proyectos guardados. El navegador puede borrarlas, por ejemplo Safari tras siete días sin visitas, así que conserva los archivos descargados.

Los proyectos también guardan el historial de deshacer 2D: hasta los últimos 30 pasos de Deshacer y 30 de Rehacer. La mayoría de las ediciones se guardan como la edición y sus ajustes en vez de como una copia de la imagen, así que apenas aumentan el archivo. El paso más antiguo conservado se guarda como imagen, y los retoques solo guardan los píxeles que cambiaron. Tras abrir, **Deshacer** y **Rehacer** reconstruyen cada paso repitiendo su edición. El primer Deshacer tras abrir repite todos los pasos anteriores, lo que puede tardar en imágenes grandes; los siguientes son inmediatos.

Cada paso guardado lleva una suma de verificación. Si un paso reconstruido no coincide, por ejemplo porque otra versión de Kromacut cambió una edición, el paso se conserva y un aviso indica la versión que guardó el proyecto; ábrelo en esa versión para ver los pasos exactos. Los pasos que esta versión no puede leer, o que no se pueden reconstruir, se omiten, con un aviso. Los proyectos sin historial de deshacer se abren con un historial nuevo, y las versiones anteriores de Kromacut abren los proyectos más recientes sin el suyo. Vuelve a generar el modelo 3D tras abrir. Las ediciones de cortes por color y los modelos generados no se guardan. Límite de 16 megapíxeles y 128 MiB. Los pasos de deshacer de más de 16 megapíxeles, como una foto grande antes de redimensionarla, no se guardan, y si los pasos no caben, se omiten los más lejanos. Mientras un proyecto está abierto, sus ajustes de impresión y filamentos de trabajo no sustituyen tus valores predeterminados guardados. Cuando cargas otra imagen o quitas la imagen, los ajustes en uso vuelven a guardarse como predeterminados.

Siguiente: [Ajustes de imagen](image-adjustments).
