---
title: Solución de problemas
slug: troubleshooting
order: 90
description: Problemas habituales y qué probar primero.
---

# Solución de problemas

Empieza aquí cuando un resultado parezca incorrecto o un control esté desactivado.

## La pintura automática es lenta con una foto pequeña

Una foto pequeña sin cuantizar puede contener miles de colores distintos, evaluados para muchas pilas candidatas. Reduce colores en **2D → Reducir colores → Aplicar** (empieza con 16–32), desactiva las repeticiones o elige **Rápido / Compacto**. A partir de 1024 colores de destino, la coincidencia mejorada muestra consejos y espera a **Iniciar pintura automática**. Usa **Cancelar pintura automática** para detener la búsqueda; reiníciala o cambia los ajustes. El porcentaje no estima el tiempo restante. **Conservar sombreado** agrupa los colores parecidos y empieza sin esperar. Consulta [Pintura automática](auto-paint).

## Una Imagen No Se Abre

**No se pudo abrir la imagen** significa que el archivo no se pudo leer entero, normalmente porque está dañado o solo se descargó en parte. Se conserva la imagen actual. Kromacut rechaza un PNG dañado en todos los navegadores y en la aplicación de escritorio, aunque otro visor muestre una parte o una imagen en blanco. Vuelve a descargar o exportar el archivo y luego importa la nueva copia. Consulta [Cargar imágenes](loading-images). Las fotos HEIC del iPhone, los archivos TIFF, PSD y formatos similares solo se abren si el navegador puede decodificarlos; si no, el error indica el formato, así que guarda el archivo como PNG o JPEG. Los proyectos, perfiles de filamentos y paletas se abren con sus propios botones **Abrir proyecto** e **Importar**.

## Una Imagen Es Demasiado Grande Para Abrirla

Reduce el archivo en un editor de imágenes antes de volver a importarlo. El error muestra las dimensiones y un tamaño conservador para tu dispositivo. Se conservan la imagen actual y el historial de deshacer. Una imagen larga y estrecha puede caber si el navegador admite sus dimensiones; también cuenta el número total de píxeles. Consulta [Cargar imágenes](loading-images).

## Un enlace muestra «Página no encontrada»

La dirección puede tener una errata o apuntar a una página que ya no existe. Usa **Abrir Kromacut** para ir a la herramienta, **Ir al inicio** para visitar la página principal o **Explorar documentación** para encontrar la guía actual. Una dirección desconocida de documentación no se sustituye automáticamente por otra guía.

## Generar modelo 3D no actualiza la vista

Los ajustes 3D no se aplican hasta pulsar **Generar modelo 3D**. Cambia los ajustes deseados y vuelve a generar.

## Las instrucciones de cambios están desactivadas

En Manual, las imágenes de más de 64 colores desactivan estas instrucciones. Vuelve a **2D**, usa **Reducir colores** y reduce a 64 colores o menos. Pintura plana no tiene secuencia manual deliberadamente, porque cada capa puede contener varios filamentos.

## El modelo es demasiado alto

Prueba en este orden:

1. En pintura automática, reduce **Altura máxima** y observa la compresión de las transiciones.
2. En Manual, revisa el número de colores. Muchos colores crean muchos grosores apilados, de modo que el modelo crece naturalmente.
3. Reduce colores en **2D** si no necesitas cada uno como capa separada.
4. En Manual, reduce uno o varios grosores de color.
5. Confirma que **Altura de capa** y **Primera capa** coinciden con el laminador.

## El modelo es demasiado grande en X o Y

Reduce **Tamaño de píxel** para hacerlo menor. Recorta antes si hay bordes o fondo sin usar.

## La imagen tiene motas o islas diminutas

Usa **Eliminar tramado** después de reducir colores. Si quedan demasiados píxeles aislados, prueba menos colores u otro algoritmo de cuantización.

## La pintura automática parece inexacta

Causas habituales:

- Las distancias de ocultación son estimadas, no calibradas.
- El conjunto de filamentos no cubre bien los colores de la imagen.
- **Altura máxima** comprime demasiado las transiciones.
- El optimizador necesita **Correspondencia de colores mejorada**.
- El sujeto importante está en el centro o los bordes, pero **Prioridad de zonas** está en **Uniforme**.
- El motivo importante ocupa poco espacio en la imagen. [Márcalo](loading-images#mark-the-important-area) para que sus colores cuenten más.

Calibra los filamentos y abre **Resultados** para obtener pistas: la lista **Colores** muestra qué colores fallan y **Siguiente paso** indica qué imprimir o añadir.

Comprueba por separado **Modelo de apariencia**. Una puntuación global alta no garantiza exactitud física. **Solo estimaciones** o cero recetas de matriz activas significa que no hay mediciones de matriz aplicables. Guardar un perfil calibrado no hace compatible su evidencia con cualquier altura de capa o conjunto modificado. Consulta [Flujos de calibración](calibration-workflows).

## Una opción ha desactivado otra

**Pintura plana** y **Modo multicabezal** se desactivan entre sí, igual que **Modo multicabezal** y **Pilas por región**. Desactivar **Correspondencia de colores mejorada** también oculta **Detalle**; si vuelves a activarla antes de recargar, se recupera tu elección. **Malla suavizada** y **Pintura plana** pueden usarse juntas; reconstruye después de cambiar cualquiera de los ajustes. Consulta [Pintura plana](flat-paint) y [Pintura automática](auto-paint).

## La separación de colores no encuentra resultado

El **Límite de correspondencia única** es un máximo estricto de error de color previsto. Con **Exigir una correspondencia única para cada color**, un solo color sin correspondencia rechaza el resultado. Considera reducir la paleta 2D, añadir un filamento útil, permitir más altura de transición o repeticiones o relajar el límite. Desactiva la exigencia estricta solo si aceptas perder colores distintos y fusionar sus regiones. Un modelo anterior puede seguir visible tras el rechazo; no es una generación correcta de los ajustes rechazados.

## Mis ajustes desaparecen en 3D o al descargar

Pulsa **Aplicar** en Ajustes para incorporar el aspecto en directo a la imagen original antes de cuantizar, generar o descargar. La vista ajustada y el original son distintos. Consulta [Ajustes de imagen](image-adjustments).

## Fusionar un color no ha quitado sus píxeles

**Fusionar con…** mueve los píxeles de un color a otro color. No es una goma, salvo que el destino sea la muestra transparente. Para un recorte, fusiona con la muestra transparente, pon el alfa del color a cero con **Recolorear…** o usa Goma. Cuantizar puede volver opacos los píxeles parcialmente transparentes, así que revisa la silueta después.

## Recopilar una traza de diagnóstico de pintura automática

Para investigar a fondo un resultado en escritorio, activa **Registrar diagnósticos de pintura automática** en **Ajustes**, ejecuta un nuevo cálculo y usa **Abrir carpeta** para encontrar la traza `.jsonl`. Activa el registro antes de empezar el cálculo. Generar una malla de un resultado ya calculado no registra ese cálculo anterior. Consulta [Diagnósticos de pintura automática en escritorio](settings-and-controls#desktop-auto-paint-diagnostics) antes de compartir una traza.

## La generación 3D es lenta

Imágenes grandes, muchos colores, muchas capas y malla suavizada aumentan el tiempo. Prueba:

- Recortar la imagen.
- Reducir el número de colores.
- Desactivar **Malla suavizada**.
- Reducir la resolución con **Cambiar tamaño de imagen**. Bajar solo Tamaño de píxel hace la misma malla más pequeña, no más sencilla.
- Simplificar las opciones de pintura automática.

## El archivo exportado se abre con colores inesperados

En 3MF, revisa las asignaciones de materiales o filamentos del laminador. Kromacut conserva el color cuando puede, pero los laminadores pueden asignar colores a extrusores de otra forma.

STL no incluye asignaciones de color de filamento. Usa las **Instrucciones de impresión** para los cambios.

La vista **Colores mezclados** muestra mezclas estimadas; los laminadores suelen mostrar colores físicos. Cambia Kromacut a **Colores de filamento** para revisar las asignaciones y después comprueba las bobinas reales. Ninguna vista demuestra el color final impreso.

## El laminador no se abre

**Abrir en el laminador** solo está disponible en la aplicación de escritorio. En un navegador, usa **Descargar 3MF** y abre el archivo en tu laminador.

Si Kromacut indica que no pudo abrir el 3MF, usa **Descargar 3MF** para guardar el archivo y ábrelo desde tu laminador. Si el archivo se abre en un visor 3D u otra aplicación, probablemente se abrió con **Predeterminada del sistema**. Usa **Cambiar** en **Ajustes** para seleccionar el propio laminador; cuando hay una elección guardada, **Elegir laminador** en el menú de descarga también permite cambiarla. Si un laminador guardado se ha movido o desinstalado, Kromacut te pide que elijas de nuevo. Consulta [Guardar y cancelar](generating-exporting-output#saving-and-cancelling).

## El modo multicabezal creó un modelo de un solo cabezal

Un aviso de que se ha creado un modelo normal de un solo cabezal significa que el análisis multicabezal no terminó o no encontró una disposición que mejore lo suficiente la pila normal. Las **Instrucciones de impresión** muestran entonces el color inicial y el plan de cambios normales en lugar de un programa de cabezales, y el archivo exportado no tiene asignaciones de cabezales ni pausas, así que configura los cambios de color en tu laminador como en cualquier impresión de un solo cabezal. Prueba con otros filamentos, otro número de cabezales u otra profundidad de búsqueda y vuelve a pulsar **Generar modelo 3D**. Si el análisis no terminó, prueba primero con menos cabezales. Consulta [Impresión multicabezal](multi-head-printing#fallback-and-rebuilding).

## El recorte o las ediciones han ido demasiado lejos

Usa **Deshacer**. Rehacer está disponible si deshaces demasiado. Deshacer no retrocede más allá de cargar una imagen nueva o el ejemplo, porque eso inicia un proyecto nuevo; para recuperar el trabajo anterior, abre el proyecto `.kproj` que guardaste.

## La aplicación se ha cerrado inesperadamente o se ha recargado

Si Kromacut muestra **Algo salió mal**, haz clic en **Recargar**. Si una creación o exportación indica **No hay memoria suficiente**, cierra otras pestañas o cambia el tamaño de la imagen o reduce sus colores, y vuelve a intentarlo. Vuelve a abrir Kromacut en el mismo navegador o en la misma aplicación de escritorio. La última imagen de trabajo vuelve con hasta 30 pasos de Deshacer y 30 de Rehacer, el nombre del proyecto y sus ajustes de imagen; un proyecto abierto conserva también su configuración. Las selecciones de recorte, los borradores de texto, los resultados conservados para comparar y los modelos 3D generados no vuelven, así que genera el modelo de nuevo. No se restaura nada después de **Quitar imagen**, en una ventana privada que descarta los datos del sitio ni después de borrar los datos de la aplicación o del navegador. Consulta [Deshacer, descargar y borrar](loading-images#undo-download-and-clear).

Siguiente: [Preguntas frecuentes](faq).
