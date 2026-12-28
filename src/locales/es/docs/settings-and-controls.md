---
title: Ajustes y controles
slug: settings-and-controls
order: 80
description: Acciones de la cabecera, temas, persistencia, paletas, perfiles y controles del espacio de trabajo.
---

# Ajustes y controles

Esta página reúne controles que afectan a toda la aplicación o que es fácil pasar por alto.

## Controles de la cabecera

| Control | Función |
| ------------- | ------------------------------------------------------------------------------ |
| Logotipo de Kromacut | Vuelve a la aplicación si la documentación está abierta; si no, abre la página principal. |
| Volver a la aplicación | Aparece con la documentación abierta; vuelve a la aplicación. |
| Guías | Abre estas guías. **Volver a la aplicación** te devuelve a tu trabajo. |
| Ajustes | Abre el diálogo con controles de idioma, tema, recursos y actualizaciones. |

En pantallas grandes, los ajustes muestran sus secciones a la izquierda: **General**, **Avanzado**, **Acerca de** y, en la aplicación de escritorio, **Actualizaciones**. En el móvil, todo aparece en una sola página.

El selector de tema ofrece **Sistema**, **Oscuro** y **Claro**. **Sistema** sigue la preferencia de colores del sistema operativo o navegador y se actualiza si cambia. La elección se guarda para futuras sesiones.

El selector **Idioma** cambia interfaz, documentación, diagramas y páginas públicas. Elige **Idioma del sistema** para seguir un idioma compatible del navegador o sistema, o selecciona inglés, francés, alemán, italiano, rumano, español, japonés, chino simplificado, hindi, portugués europeo, ucraniano o bengalí. La elección se guarda localmente y no cambia ilustraciones, perfiles de filamentos, ajustes de impresión ni geometría generada. Las traducciones y fuentes se incluyen en la aplicación de escritorio; ningún servicio de traducción en línea recibe tu trabajo.

Las páginas públicas también ofrecen selector de idioma. La documentación traducida usa enlaces compartibles con prefijo de idioma, como `/ro/docs/overview`. Los nombres de página y anclas de sección permanecen estables entre idiomas. No se traducen extensiones, datos numéricos del modelo, nombres introducidos por el usuario ni títulos originales de obras comunitarias.

El diálogo incluye enlaces a documentación, Discord, Reddit, GitHub y Patreon, y muestra la versión actual de Kromacut. **Privacidad y datos locales**, **Términos y condiciones** y **Premios** también están disponibles aquí y se abren en el navegador en el idioma seleccionado.

En la aplicación de escritorio, Ajustes también tiene una fila **Abrir en el laminador** que muestra el laminador que usa **Abrir en el laminador**: **Preguntar siempre**, **Predeterminada del sistema** o el nombre y la ubicación del laminador guardado. **Cambiar** abre el selector de laminador y guarda el laminador que elijas sin abrir ningún archivo. **Olvidar** aparece cuando hay una elección guardada y hace que Kromacut vuelva a preguntar. Consulta [Guardar y cancelar](generating-exporting-output#saving-and-cancelling).

El editor web y el de escritorio buscan avisos en GitHub al abrirse y cada 15 minutos mientras están visibles. Esta opción está activada de forma predeterminada. GitHub recibe los datos de conexión habituales. Los identificadores de los avisos ya mostrados se guardan en tu dispositivo. Desactiva **Avisos en la aplicación** en los ajustes para detener estas solicitudes.

Cada anuncio aparece una sola vez en este perfil del navegador o en la aplicación de escritorio y desaparece al caducar. Ciérralo con ×. Desactivar los anuncios no afecta a la búsqueda de actualizaciones de escritorio.

Los avisos pueden incluir texto con formato, enlaces e imágenes. Al cargar una imagen, el servidor que la aloja recibe los datos de conexión habituales. Los enlaces se abren en una pestaña nueva o en el navegador predeterminado.

## Modos del espacio de trabajo

Usa **Imagen 2D** y **Modelo 3D** para alternar entre preparación de imagen y generación del modelo. En los teléfonos se abrevian como **2D** y **3D**. En los teléfonos, arrastra el tirador bajo la imagen para darle más o menos altura. Tócalo dos veces para volver a la altura inicial.

Puedes arrastrar el separador vertical entre controles y vista previa. Amplía el panel izquierdo para trabajar con ajustes detallados o la vista para inspeccionar imagen o modelo.

Las páginas de documentación usan enlaces compartibles `/docs/...`. Abrir uno lleva directamente a la guía correspondiente.

Pulsa **Ctrl+K** (**Cmd+K** en macOS), o la lupa de la cabecera, para buscar por nombre cualquier herramienta, vista, tarjeta, ajuste o guía. Las flechas eligen un resultado e **Intro** lo abre. Un ajuste se muestra, nunca se cambia. Una herramienta o vista que ya está activa se desactiva.

En pantallas pequeñas, despliega **Contenido** para elegir guía o **En esta página** para saltar a una sección. Ambos se cierran tras seleccionar para dejar espacio de lectura. Las ilustraciones se abren a tamaño completo al pulsarlas o enfocar su enlace y pulsar Intro.

La mayoría de las secciones laterales se pliegan desde sus títulos. Plegar oculta controles, no efectos: los ajustes activos, parámetros de impresión y opciones del optimizador siguen aplicándose. Los resúmenes y puntos de estado ayudan a detectar cambios activos. El estado abierto/cerrado se recuerda. Desplegar una sección no la restablece.

**Deshacer / Rehacer** comparte el historial de imagen entre 2D y 3D. No es un historial de cambios de filamentos, calibración, alturas u opciones del optimizador. Usa el restablecimiento propio de cada panel cuando exista y regenera después de restaurar una imagen.

En 2D, **Ctrl+Z** (**Cmd+Z** en macOS) deshace y **Ctrl+Mayús+Z** (**Cmd+Mayús+Z**) rehace una edición de imagen. En Windows y Linux, **Ctrl+Y** también rehace. Los atajos se ignoran en campos editables, cuadros de diálogo, paneles emergentes, menús y listas abiertas, al recortar, durante el procesamiento y en 3D. Consulta [Atajos del historial 2D](image-adjustments#2d-history-shortcuts).

En 2D también funcionan teclas sueltas: **B** para Pincel, **E** para Borrador, **G** para Relleno, **T** para Texto, **I** para tomar un color, **R** para medir, **C** para Recortar, **M** para marcar la zona importante, **[** y **]** para el tamaño de la herramienta, **+** y **-** para el zoom, **1** para el 100 % y **0** para ajustar la imagen. Pulsa **?**, o el botón con el signo de interrogación del encabezado, para ver la lista de todos los atajos. Mantén pulsado **Espacio** y arrastra para mover la imagen con una herramienta activa.

En 3D, **Espacio** reproduce las capas, **←** y **→** avanzan una capa, **F** ajusta el modelo a la vista, y **1**, **2**, **3** y **4** lo muestran inclinado, desde arriba, de frente y desde abajo.

## Aceleración WebAssembly experimental

La opción **Aceleración WebAssembly** de Ajustes ejecuta **Eliminar tramado** y la reducción de colores de **Aplicar** en **Reducir colores** con versiones WebAssembly más rápidas de los mismos pasos. También ejecuta **Limpiar bordes** y **Fusionar colores pequeños** en imágenes de unos 512 × 512 píxeles o más. **Descargar 3MF** también escribe y comprime el modelo más rápido, y el archivo contiene el mismo modelo. La reducción de colores es la que más gana con fotos grandes. Está activada por defecto. El resultado es idéntico píxel a píxel, así que puedes activarla o desactivarla en cualquier momento. Si la versión WebAssembly no se puede cargar o ejecutar, la versión estándar toma el relevo y el paso termina igualmente. Las demás herramientas aún no cambian.

## Ajustes de impresión guardados

Kromacut recuerda en el navegador ajustes como **Tamaño de píxel**, **Altura de capa**, **Primera capa**, **Ancho de línea** y **Malla suavizada**.

Usa el restablecimiento de **Ajustes de impresión 3D** para volver a los valores predeterminados, incluidos 0,42 mm de ancho de línea efectivo.

Los ajustes recordados son locales al navegador/sitio o aplicación de escritorio actual. No son una copia de la ilustración ni un proyecto completo, y otros navegadores o el escritorio no tienen por qué compartirlos. Exporta paletas y perfiles importantes antes de borrar datos. Cargar un perfil restaura filamentos y evidencia, no una imagen ni una malla ya generada.

Los perfiles de filamento, con sus datos de calibración y de apariencia, se guardan en el almacenamiento IndexedDB del navegador, mucho mayor que los pocos megabytes del almacenamiento normal del sitio. Los perfiles guardados por versiones anteriores se trasladan allí automáticamente, sin cambios, la primera vez que se abre esta versión. Si IndexedDB no está disponible, como en algunas ventanas privadas, los perfiles se quedan en el almacenamiento normal del sitio, donde los conjuntos de calibración muy grandes pueden no guardarse. La copia de recuperación de la imagen de trabajo también se guarda en IndexedDB; consulta [Deshacer, descargar y borrar](loading-images#undo-download-and-clear). La [biblioteca de filamentos](auto-paint#filament-library) se guarda junto con ellos.

**Tus datos**, en los ajustes, muestra aproximadamente cuánto guarda Kromacut en este navegador o en la aplicación de escritorio. **Eliminar…** lo borra todo: la imagen abierta con sus pasos de deshacer, la biblioteca de filamentos, los perfiles de filamentos con su calibración, las paletas personalizadas, los perfiles de impresión, las copias de proyectos del navegador, los filamentos actuales y todos los ajustes. Antes puedes guardar el proyecto, la biblioteca, todos los perfiles y las paletas en archivos e importarlos más tarde. Cierra las demás pestañas de Kromacut antes de eliminar, porque una pestaña abierta puede volver a guardar su trabajo. Los archivos guardados o exportados se conservan, igual que la elección de slicer y los archivos de diagnóstico de la aplicación de escritorio.

El sitio web también guarda en el navegador una copia de sus propios archivos, para que Kromacut se abra más rápido la próxima vez y funcione sin conexión. La copia no contiene datos tuyos y no se cuenta en el tamaño que se muestra aquí. **Eliminar…** también la borra, y al abrir Kromacut se crea una nueva. Tras una actualización, una conexión lenta puede abrir una vez más la versión anterior mientras se descarga la nueva.

## Estado guardado de pintura automática

Se conservan entre sesiones los siguientes ajustes:

- Filamentos.
- Modo de pintura.
- Altura máxima y altura de capa de la cuña de calibración.
- Correspondencia de colores mejorada y su opción de **Detalle**.
- El límite ΔE único de la separación de colores y la exigencia de correspondencia única para cada color.
- Límite total de repeticiones, compartido entre apariciones adicionales en todo el apilamiento.
- Detalle de las transiciones.
- Ancho de línea, editado en **Ajustes de impresión 3D**, para avisos, limpieza de motas y tramado de altura, junto con la preferencia **Omitir motas de color aisladas**. La limpieza no quita todos los avisos ni controla el tramado de altura.
- Pintura plana y la preferencia boca arriba sin capa transparente.
- Modo multicabezal, número de cabezales, profundidad de búsqueda y agrupación de colores.
- Pilas por región y Máx. filamentos por capa.
- Capa base y filamento oculto. Si se elimina el filamento de la base, la elección vuelve a Ninguna, y si se elimina el filamento oculto, vuelve a Auto.
- Algoritmo y semilla del optimizador.
- Prioridad de zonas.
- Intensidad de la zona importante. Las marcas pertenecen a la imagen y a su proyecto.

Los perfiles son independientes de este estado. Úsalos para conjuntos nombrados que puedas cargar, importar o exportar.

## Archivos de paleta

Las paletas personalizadas sirven para reducir colores 2D. Sus archivos usan `.kpal`. En la aplicación de escritorio, exportar una paleta abre **Guardar como**: elige una ubicación con permiso de escritura o cancela para seguir trabajando. En el navegador se usa la descarga habitual.

La versión 2 añade dos campos opcionales: `disabledColors` (colores conservados pero excluidos de cuantización) y `colorNames` (nombres opcionales por color). Ambos se conservan al exportar e importar. Los archivos v1 se cargan sin cambios, con todos los colores activados y sin nombre; un v2 abierto en un Kromacut antiguo simplemente considera todos los colores activados.

Usa paletas personalizadas para hacer coincidir la imagen reducida con filamentos conocidos o una colección fija de colores.

## Archivos de perfiles de filamentos

Los perfiles de pintura automática son conjuntos nombrados que puedes guardar, cargar, importar y exportar. Usan `.kfil` y almacenan colores, nombres, HD, calibración, registros y valoraciones de pruebas de paleta y, cuando existen, planes limitados de matrices y colores medidos. Los antiguos `.kapp` siguen siendo importables. Los perfiles de versiones anteriores guardaban valores no calibrados en escala TD convencional; se convierten automáticamente (×0,1) al cargar o importar. Cada archivo contiene copias completas de sus filamentos, así que funciona sin tu biblioteca de filamentos.

Abre el menú **⋯** junto al perfil y elige **Desde archivo…** para importar un archivo o **Perfiles de la comunidad…** para [descargar un perfil compartido](community-profiles). Un archivo antiguo con el mismo ID y sin apariencia se importa como copia renombrada separada en vez de borrar evidencia reciente; un error de almacenamiento deja intacta la lista existente y muestra un mensaje. Usa **Exportar como archivo .kfil** en el mismo menú para exportar el conjunto actual. Los archivos usan `.kfil` por defecto. Si el perfil cargado tiene ediciones sin guardar, la exportación crea un perfil nuevo de «ediciones sin guardar» sin evidencia de apariencia vinculada a las identidades anteriores.

### Formatos de importación compatibles

| Formato | Extensión | Notas |
| ----------------------- | -------------- | ------------------------------------------------------------------------------ |
| Perfil Kromacut | `.kfil` | Formato nativo. Admite un perfil o una matriz de perfiles en un archivo. |
| Perfil antiguo Kromacut | `.kapp` | Formato nativo anterior, aún totalmente compatible al importar. |
| JSON sin procesar | `.json` | Se acepta si contiene un objeto de perfil o una matriz de objetos. |
| CSV/TSV de bobinas HueForge | `.csv`, `.tsv` | Véase abajo. |

### Gestión de duplicados

Al importar, Kromacut compara cada perfil con los que ya tienes:

- **Mismo ID:** normalmente sobrescribe el existente. Si sustituiría evidencia guardada por un archivo sin evidencia útil, importa una copia aparte.
- **Mismo contenido, distinto ID:** se omite solo si coinciden tanto datos de filamentos como evidencia de apariencia.
- **Mismo nombre, distinto contenido:** se importa añadiendo un sufijo numérico (por ejemplo, `Mis bobinas (2)`).

Después de cada importación aparece un resumen de perfiles importados, sobrescritos, omitidos o renombrados.

### Importar desde HueForge

Las bibliotecas de bobinas HueForge (`.csv` o `.tsv`) se importan directamente. Usa **Export Spools** en HueForge para guardar un CSV y después abre el menú **⋯** junto al perfil y usa **Desde archivo…** para elegirlo. El separador (coma o tabulación) se detecta en la cabecera. Cada bobina se convierte en una entrada llamada `<Brand>-<Color Name>-<Hex>`, por ejemplo `Inland Basic-Light Brown-#BF9C81`. Los UUID de HueForge se conservan como ID de filamentos para que reimportar no duplique entradas. Las TD de HueForge se tratan como entradas convencionales de retroiluminación/litofanía y se convierten a HD frontal durante la importación.

## Avisos de actualización en escritorio

La aplicación de escritorio puede avisar cuando hay una versión nueva. El aviso permite abrir la página de descarga o descartar el recordatorio.

Abre **Ajustes** para buscar actualizaciones manualmente. En escritorio también aparece **Comprobar al iniciar**, que controla la búsqueda al abrir la aplicación. Está activada por defecto y las búsquedas manuales funcionan aunque se desactive.

En Linux, las AppImage con información de actualización integrada pueden actualizarse con herramientas compatibles como AppImageUpdate. Estas utilizan el archivo `.AppImage.zsync` de la versión para descargar las partes modificadas. Las AppImage antiguas sin esa información requieren una primera descarga manual de una versión compatible. El archivo `.zsync` no es un instalador y el aviso de actualización de Kromacut no instala actualizaciones automáticamente.

## Diagnósticos de pintura automática en escritorio

La aplicación de escritorio puede registrar información estructurada de nuevos cálculos. Abre **Ajustes** y activa **Registrar diagnósticos de pintura automática** antes de iniciar uno. El ajuste no reinicia ni registra un resultado ya calculado.

Cada cálculo crea un `.jsonl` separado en la carpeta de diagnósticos. Usa **Abrir carpeta** junto al ajuste para encontrarlos. Cada línea es un evento JSON completo, así que progreso, errores y cancelaciones siguen siendo legibles aunque el cálculo no termine.

Una traza completa incluye información básica de ejecución, instantánea de filamentos y calibración activos, ajustes de generación y optimizador, muestras limitadas de progreso, estado de ajuste de apariencia, decisiones progresivas de niveles de repetición, capas físicas finales, todos los candidatos imprimibles finales, comparaciones Delta E entre objetivos y candidatos, confianza y las mediciones que contribuyeron a colores interpolados o ajustados localmente. Registra colores de paleta procesados y pesos, no la imagen original cargada. Los datos de calibración y perfil pueden seguir siendo sensibles, así que revisa la traza antes de compartirla públicamente.

El registro está pensado para investigar y puede crear archivos grandes. Déjalo desactivado en impresión normal cuando no necesites una traza.

## Abrir archivos desde el escritorio

Las instalaciones de escritorio asocian los archivos `.kfil` y los antiguos `.kapp` con perfiles de filamentos, y los archivos `.kpal` con paletas. Haz doble clic en un archivo para importarlo y seleccionarlo en Kromacut. Si la aplicación ya está abierta, se utiliza su ventana existente. Se aplican las reglas habituales de validación, migración, duplicados y conservación de la calibración.

Los archivos abiertos desde el escritorio quedan en espera mientras esté abierto el editor de paletas, el cuadro de calibración o el formulario para renombrar o guardar un perfil nuevo. Termina o cancela esa sesión para continuar con las importaciones pendientes; los nombres escritos y el perfil que estás editando permanecen sin cambios hasta entonces.

Las importaciones también esperan mientras editas el nombre o el campo HD de un filamento, o mientras su selector de color o el panel **Convertir desde TD** está abierto. Sal del campo o cierra el selector o el panel para reanudar las importaciones pendientes; los cambios de filamentos sin guardar siguen requiriendo tu decisión antes de que otro perfil los sustituya.

Antes de reemplazar cambios de filamentos sin guardar, Kromacut ofrece **Conservar cambios** o **Abrir perfil**. Conserva los cambios para guardarlos primero; abrir el perfil los descarta. Los archivos abiertos así deben tener menos de 32 MiB. Los archivos JSON genéricos, imágenes y modelos mantienen sus flujos habituales de importación.

En Linux, las AppImage portátiles requieren integración con el escritorio para asociar archivos. Si Kromacut no es la aplicación predeterminada, utiliza **Abrir con** en el gestor de archivos.

Siguiente: [Solución de problemas](troubleshooting).
