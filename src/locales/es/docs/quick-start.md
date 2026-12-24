---
title: Inicio rápido
slug: quick-start
order: 20
description: Un primer recorrido práctico de la imagen a la exportación.
---

# Inicio rápido

Esta guía recorre un proyecto habitual desde la carga de la imagen hasta su exportación.

## Cargar o importar una imagen

Sin ninguna imagen cargada, la vista 2D muestra una zona para soltar. Arrastra una imagen sobre ella o haz clic en **Elegir imagen**. Para explorar primero, haz clic en **Probar un ejemplo** y se cargará el logotipo de Kromacut. Más adelante, el botón **Elegir archivo** de la barra de herramientas de la vista previa inicia un proyecto nuevo con otra imagen. Si la imagen actual o su historial de deshacer tienen cambios sin guardar, Kromacut pregunta primero si quieres **Guardar proyecto…**, **No guardar** o **Cancelar**.

Después de cargarla, usa la rueda del ratón para ampliar y arrastra la vista para desplazarla. Si la imagen tiene transparencia, detrás aparece un cuadriculado. El botón de fondo lo cambia a blanco, negro o liso.

## Ajustar la imagen

En **2D**, usa **Ajustes** antes de reducir colores. Exposición, contraste, altas luces, sombras, blancos, negros, saturación, intensidad, matiz, temperatura, tinte y claridad pueden cambiar los colores que encuentran las herramientas de paleta. Un **Estilo** de la parte superior, como **Sepia**, recolorea toda la imagen con un clic.

Haz clic en **Aplicar** en el panel Ajustes para incorporar los ajustes actuales a la imagen antes de reducir colores, generar geometría 3D o descargarla. Los ajustes en directo son solo una vista previa, no una imagen original actualizada. Consulta [Ajustes de imagen](image-adjustments) para ver ejemplos antes/después y el funcionamiento del restablecimiento.

## Redimensionar si hace falta

Si la imagen es mucho mayor que el detalle que quieres imprimir, usa **Cambiar tamaño de imagen** para reducirla por porcentaje antes de reducir colores. Esto disminuye las dimensiones reales en píxeles, lo que puede acelerar la generación 3D y facilitar la elección del tamaño físico. Usa el método predeterminado **Suave** para fotos antes de reducir colores; **Nítido** nunca añade un color, así que conviene para una imagen cuyos colores ya están reducidos.

## Reducir colores

En **Reducir colores**:

1. Deja **Paleta** en **Auto**, salvo que ya tengas una paleta concreta en mente.
2. Empieza con **Número de colores** en **16**. Bájalo para tener menos regiones de color originales o súbelo si falta detalle. En pintura automática, este número no es el de bobinas ni el de cambios.
3. Deja **Algoritmo** en la opción predeterminada **K-means**. Es el punto de partida recomendado para la mayoría de las imágenes.
4. Haz clic en **Aplicar**.

Usa el panel **Colores de la imagen** para revisar el resultado. Pasa el puntero sobre una muestra para ver dónde se usa su color, o haz clic en una para fusionarla con un color vecino o parecido, como un tono suelto de desenfoque con el contorno. **Recolorear…** la cambia a cualquier color; usa la goma o pon el alfa a cero (totalmente transparente) para quitar píxeles de la silueta.

## Eliminar tramado o limpiar

Si la reducción deja motas aisladas, usa **Eliminar tramado** como pasada de limpieza. Es especialmente útil porque los píxeles aislados de la imagen 2D pueden convertirse en pequeños elementos geométricos individuales del modelo 3D.

Empieza con la **Intensidad** y las **Pasadas** predeterminadas y haz clic en **Aplicar**. Aumenta las pasadas solo si una deja todavía demasiados píxeles aislados.

Para comprobar si las líneas finas y las zonas pequeñas son lo bastante anchas para imprimirse, abre la **Vista previa según el tamaño de boquilla**. Allí, **Fusionar zonas estrechas** asigna un color vecino a las zonas demasiado estrechas para el ancho de línea. Consulta [Vista previa según el tamaño de boquilla](dedithering-cleanup#nozzle-size-preview).

## Activar el modo 3D

Haz clic en **Modelo 3D**. Ajusta primero los parámetros básicos:

- **Tamaño de píxel** controla la anchura y profundidad físicas de cada píxel.
- **Altura de capa** debe coincidir con la que vayas a usar en el laminador.
- **Primera capa** debe coincidir con ese ajuste del laminador.
- **Malla suavizada** puede suavizar los límites conectados entre colores para obtener una geometría más lisa.

## Elegir Pintura automática o Manual

Al empezar desde cero, 3D se abre en **Pintura automática**. Kromacut recuerda si usaste por última vez **Pintura automática** o **Manual**. Las versiones anteriores guardaban **Manual** nada más abrirse, así que, si ya has usado Kromacut, 3D puede abrirse en **Manual** hasta que elijas **Pintura automática** una vez.

Usa **Pintura automática** para que Kromacut planifique el apilamiento físico. Parte de tus filamentos reales en vez de las muestras de la imagen reducida y utiliza el color y la **Distancia de ocultación (HD)** de cada filamento —la profundidad a la que oculta lo que hay debajo— para estimar cómo se verán las capas apiladas.

Usa **Manual** para controlar directamente los colores de la imagen reducida. El modo Manual usa las muestras de **Colores de la imagen**: arrástralas al orden de impresión deseado y usa el deslizador de cada fila para decidir cuánto grosor aporta ese color. Es una buena opción si ya conoces el orden de capas o trabajas con una paleta pequeña y sencilla.

Para una primera prueba de pintura automática:

1. Añade los filamentos que realmente vayas a usar. Si la lista está vacía, puedes descargar desde ella un perfil de la comunidad y luego quitar los colores que no tengas. **Añade filamentos para generar**, arriba en la barra lateral, abre la misma lista. Consulta [Perfiles de la comunidad](auto-paint#community-profiles).
2. Define cada color de filamento con la mayor precisión posible.
3. Define su **HD**. Haz clic en el chip de estado del filamento: **Estimar HD a partir del color** sirve para experimentar, y **Convertir desde TD…** convierte un valor TD convencional (≈10 veces la HD); las distancias calibradas suelen dar los mejores resultados.
4. Deja **Altura máxima** en **Auto** al principio.
5. Deja **Correspondencia de colores mejorada** activada con **Detalle** en **Conservar sombreado**. Prueba **Colores más cercanos** si los colores exactos importan más que el sombreado, o **Separación de colores** para logotipos y letras.

Tras calcular el apilamiento, revisa las zonas de transición y los detalles de confianza antes de exportar. Una confianza baja suele indicar que falta un color útil en el conjunto de filamentos, que las distancias necesitan calibración o que la altura máxima es demasiado restrictiva.

## Generar y exportar

Haz clic en **Generar modelo 3D**. Cuando aparezca el modelo, usa el deslizador **Vista previa de capas** para inspeccionar cómo se construye de abajo arriba.

Después de generar el modelo, **Descargar 3MF** ocupa el lugar de **Generar modelo 3D** hasta que cambies un ajuste. Para un STL, abre el menú de descarga de la barra de vista previa y elige **Descargar STL**. Después copia las **Instrucciones de impresión** para conservar el color inicial, las capas de cambio y los ajustes recomendados del laminador.

En la aplicación de escritorio, **Abrir en el laminador**, en el mismo menú, exporta el 3MF y lo abre directamente en tu laminador. Si guardas un laminador concreto en lugar de **Predeterminada del sistema**, la opción del menú muestra su nombre, por ejemplo **Abrir en Bambu Studio**. Consulta [Guardar y cancelar](generating-exporting-output#saving-and-cancelling).

Siguiente: [Modo 3D](3d-mode), [Pintura automática](auto-paint) o [Generación y exportación](generating-exporting-output#before-you-export).
