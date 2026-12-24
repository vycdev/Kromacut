---
title: Generación y exportación
slug: generating-exporting-output
order: 70
description: Genera el modelo, revísalo, exporta los archivos y copia las instrucciones de impresión.
---

# Generación y exportación

El flujo de exportación empieza cuando la imagen 2D y los controles 3D están listos.

![Prepara imagen y ajustes, genera una instantánea, revísala y exporta todo el apilamiento. Cambiar un ajuste exige otra generación; limitar la vista no limita la exportación.](40_build_export_snapshot.svg)

## Antes de exportar

Comprueba lo siguiente:

1. En 2D, reduce la imagen a un número práctico de colores.
2. En **Ajustes de impresión 3D**, elige las dimensiones con **Tamaño de píxel**. Haz coincidir **Altura de capa** y **Primera capa** con el laminador, y **Ancho de línea** con la extrusión prevista para los controles de detalles imprimibles y el tramado de altura.
3. Elige **Manual** o **Pintura automática**.
4. Haz clic en **Generar modelo 3D**.
5. Inspecciona el modelo y la **Vista previa de capas**.

Si aparece un **Aviso de rendimiento**, la generación puede ser lenta por tamaño de imagen, número de píxeles, capas u otra carga similar. Puedes **Crear de todos modos** o cancelar y simplificar el trabajo.

## Generar modelo 3D

Haz clic en **Generar modelo 3D** cuando quieras que la vista y la geometría exportada reflejen los ajustes 3D actuales.

Durante la generación, Kromacut muestra avances como lectura de capas de color, asignación de colores o construcción de capas. Los controles de exportación vuelven a ser útiles cuando desaparece la superposición y el modelo actualizado está listo. **Cancelar**, en la tarjeta de progreso, detiene la generación y recupera el modelo anterior, salvo que fuera demasiado grande para mantenerlo en memoria. La pestaña del navegador también muestra el porcentaje y dice **Listo** si estabas en otra ventana cuando terminó.

Calcular un nuevo apilamiento de pintura automática no equivale a generar una nueva malla. La exportación usa el último modelo generado y las instrucciones siguen vinculadas a él. Después de editar la imagen, cambiar de perfil, guardar una calibración o modificar ajustes de impresión, espera al cálculo actual y vuelve a generar antes de exportar. Una vista anterior puede permanecer visible mientras se calculan o rechazan nuevos ajustes; su presencia no demuestra que estos hayan funcionado.

## Elegir STL o 3MF

Abre el menú de descarga 3D y elige:

| Formato | Cuándo usarlo |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Quieres un modelo de geometría única ampliamente compatible y gestionarás los cambios manualmente. |
| 3MF | Quieres salida con colores para laminadores que conservan varios objetos coloreados. |

La exportación 3MF conserva los colores físicos de los filamentos en pintura automática siempre que sea posible. Revisa igualmente las asignaciones antes de imprimir.

Una vista automática puede mostrar docenas de mezclas hechas con pocas bobinas reales. El 3MF asigna esos filamentos reales a las capas físicas, no un material por mezcla prevista. Por eso, la vista habitual de colores del laminador puede diferir de la vista **Colores mezclados** de Kromacut sin que las asignaciones estén mal. Compara con **Colores de filamento** al comprobarlas.

STL no contiene colores de filamento ni asignaciones automáticas de bobinas. Usa el plan copiado con los controles de cambio de color del laminador. Un 3MF sigue siendo un modelo, no G-code listo para ejecutar: elige impresora, boquilla, perfiles, temperaturas y velocidades, y después lamina. Un modelo con mucho detalle, como una foto grande con muchos colores, puede tener demasiado detalle para STL; descarga 3MF en su lugar.

Para **Pintura plana**, el menú solo ofrece 3MF: contiene un objeto por filamento físico y, en la disposición predeterminada boca abajo, un soporte transparente. La disposición opcional boca arriba omite ese soporte. Un STL sin colores de una sola geometría de cualquiera de las placas no sería útil. Ambas orientaciones admiten todas las intensidades de **Malla suavizada**. Reconstruye el modelo después de cambiar la intensidad para aplicarla a la vista previa y a la geometría exportada.

Los modelos **multicabezal** creados correctamente también ofrecen solo 3MF, porque STL no puede conservar sus asignaciones de cabezales. Si se crea en su lugar un modelo normal de un solo cabezal, STL sigue disponible.

Los modelos en relieve creados con **Pilas por región** también ofrecen solo 3MF, porque cada color tiene su propia pila y el modelo contiene un objeto por filamento. Si una creación en relieve recurrió a la secuencia de filamentos compartida, STL sigue disponible.

Al exportar una imagen como 3MF, Kromacut intenta guardar la imagen 2D editada con los colores reducidos como un PNG sin pérdida a tamaño completo en `Metadata/kromacut-source.png`. Si no se puede leer o incluir la imagen, aún puedes exportar el modelo sin el PNG. Un 3MF es un archivo ZIP: ábrelo con un programa de archivos comprimidos, o cópialo y cambia el nombre de la copia para que termine en `.zip`, para sacar la imagen. Una copia reducida de la imagen sirve de vista previa del archivo, así que los exploradores de archivos que muestran miniaturas 3MF y laminadores como Bambu Studio y los basados en Orca pueden mostrar la imagen en lugar de un modelo vacío. Un laminador que vuelva a guardar el proyecto puede sustituir esa vista previa por su propio render y omitir el PNG, así que conserva el 3MF que exportó Kromacut si quieres la imagen.

## Instrucciones de impresión

El panel **Instrucciones de impresión** proporciona:

- Perímetros, relleno, altura de capa y primera capa recomendados.
- **Empezar con el color**.
- **Plan de cambios de color** con números de capa y alturas aproximadas. Tras generar el modelo, marca cada cambio mientras imprimes; las marcas se borran cuando cambia el plan. Haz clic en un cambio para ver el modelo hasta esa capa.
- Un botón **Copiar** para el plan completo en texto sin formato.
- Un recuadro **Capa base** que indica el filamento de la base, cuando la pintura automática usa una [capa base](auto-paint#base-layer).
- Un recuadro **Filamento oculto** que indica el filamento oculto, cuando la pintura automática usa un [filamento oculto](auto-paint#filler-for-hidden-material). En pintura plana y con pilas por región su objeto 3MF se llama Filler, o comparte objeto con un filamento visible del mismo tipo. Con la secuencia de cambios compartida no hay recuadro: el plan de cambios incluye el filamento oculto.
- Una **Estimación de filamento** tras crear el modelo: gramos y metros por filamento con un relleno del 100 %, para PLA de 1,75 mm. No incluye la purga, los cambios de filamento ni los soportes.

Usa el plan copiado junto a la vista del laminador. Los números dependen de **Altura de capa** y **Primera capa**, así que mantén esos valores coherentes. Tras descargar un 3MF, una nota breve enumera los primeros pasos y **Ver instrucciones** abre este panel.

![Una primera capa de 0,10 mm seguida de capas de 0,04 mm. El cambio antes de la capa 4 está en la frontera de 0,18 mm, mientras la nueva capa termina a 0,22 mm.](41_swap_layers.svg)

**Cambiar en la capa N** significa que el nuevo filamento imprime la capa N. Por ejemplo, con primera capa de 0,10 mm y capas normales de 0,04 mm, las capas 1, 2 y 3 terminan a 0,10, 0,14 y 0,18 mm. Para empezar el siguiente filamento en la capa 4, cámbialo después de la 3 y antes de extruir la 4. Esa nueva capa termina a 0,22 mm.

Hay que interpretar con cuidado la altura aproximada: Manual muestra la Z superior de la nueva capa, mientras Pintura automática muestra la frontera del cambio de material. Usa el número de capa y comprueba la transición real laminada, no solo una Z que parezca coincidir. Los laminadores pueden etiquetar de forma distinta la capa seleccionada y el punto de inserción.

En pintura plana no hay plan manual de cambios. El panel resume el flujo multimaterial elegido: asigna cada objeto 3MF a su filamento y usa transparente y voltea la impresión predeterminada boca abajo, o imprime boca arriba sin soporte. Ninguna disposición debe reflejarse en el laminador.

Un relieve con **Pilas por región** tampoco tiene plan de cambios: exporta como 3MF, asigna cada objeto a su filamento (se necesita un AMS o un cambiador de herramientas) e imprímelo boca arriba sin reflejarlo. Las pilas por región en pintura plana siguen las instrucciones de pintura plana anteriores.

Con el **Modo multicabezal**, una generación correcta muestra un **Programa de cabezales** en lugar del color inicial y el plan de cambios: antes de imprimir, carga los filamentos indicados en sus cabezales numerados, deja sin usar los cabezales marcados como **VACÍO** y recarga solo los cabezales marcados en cada punto de control de capa. Si la generación recurrió a un modelo de un solo cabezal, aparecen en su lugar el color inicial y el plan de cambios normales. Consulta [Impresión multicabezal](multi-head-printing#head-schedule-and-export).

## Pausas para cambios a mano

Si tu impresora tiene una sola boquilla y no tiene AMS ni cambiador de herramientas, pon **Cambios de filamento** en **A mano** en **Ajustes de impresión 3D**. El 3MF hará una pausa en cada cambio de las **Instrucciones de impresión**, sin que añadas pausas en el laminador. Sirve para modelos manuales y para la pintura automática normal. La pintura plana, las pilas por región y los modelos multicabezal siguen en **Automático**. Los archivos STL no tienen pausas.

1. Descarga el 3MF y ábrelo como proyecto. Si PrusaSlicer pregunta, deja **Open as project**.
2. Elige tu impresora y tu filamento. Bambu Studio y los laminadores basados en Orca usan el comando de pausa de esa impresora. PrusaSlicer usa su comando de cambio de color, normalmente `M600`.
3. Pon la altura de la primera capa que indican las **Instrucciones de impresión**. La altura de capa normal se guarda con el modelo.
4. Lamina y comprueba las paradas en el control de capas de la vista previa.

Carga el filamento inicial antes de imprimir y, en cada parada, el filamento indicado. El archivo tiene un solo filamento, así que el laminador puede mostrar todo el modelo de un color. Si no aparecen paradas, el perfil de la impresora no tiene comando de pausa: añade el que admita tu impresora, por ejemplo `M600` o `M25`.

## Configuración recomendada del laminador

Kromacut recomienda:

- Perímetros: `1`
- Relleno: `100%`
- Altura de capa: el valor de **Instrucciones de impresión**
- Altura de primera capa: el valor de **Instrucciones de impresión**

Un [perfil de impresión](3d-mode#print-profiles) escribe tus propios valores y los perfiles de tu laminador en el 3MF.

Inspecciona siempre la vista del laminador antes de imprimir. Las alturas son aproximadas y los cambios pueden mostrarse de forma distinta según la primera capa.

Mantén la exportación al **100 % de escala Z** y una altura constante igual a la del modelo. Cambiar la escala Z o activar capas variables desplaza las transiciones físicas e invalida el plan. Si necesitas otra altura, defínela en Kromacut y regenera. Cambiar la escala XY también altera los detalles respecto a la boquilla; define el tamaño previsto en Kromacut para que su comprobación use ese tamaño.

Revisa islas pequeñas, texto, recortes transparentes desconectados, fundaciones y disposición de purga/cebado en el laminador. Suavizar contornos no hace imprimible cualquier trazo estrecho. La aplicación no calibra caudal, retracción, temperatura ni mecánica de la impresora.

## Guardar y cancelar

Las exportaciones de escritorio abren **Guardar como**. En navegador siguen sus ajustes de descarga, así que la solicitud de ubicación depende de este. Cancelar un diálogo no envía nada a la impresora. Escribir geometría y comprimir el archivo puede tardar; espera a que termine el guardado antes de cerrar la aplicación.

En la aplicación de escritorio, **Abrir en el laminador** del menú de descarga 3D genera el mismo 3MF que **Descargar 3MF** y lo abre en tu laminador, sin mostrar **Guardar como**. La primera vez, Kromacut pregunta qué aplicación usar. Muestra Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer y UltiMaker Cura si están instalados en sus ubicaciones habituales, además de **Predeterminada del sistema**, la aplicación predeterminada del sistema para archivos `.3mf`. Usa **Examinar** para elegir un laminador instalado en otro lugar o que no aparezca en la lista. Activa **Usar siempre este laminador** para que no vuelva a preguntar: el elemento del menú muestra entonces el nombre del laminador, y **Elegir laminador** en el mismo menú lo cambia o lo olvida. **Ajustes** también muestra el laminador guardado, incluso antes de generar un modelo: **Cambiar** guarda otro sin abrir nada y **Olvidar** hace que Kromacut vuelva a preguntar. Si el laminador guardado se ha movido o desinstalado, Kromacut vuelve a preguntar. Con **Predeterminada del sistema**, configura antes tu laminador como la aplicación predeterminada para archivos `.3mf`; si no, el archivo puede abrirse en un visor 3D. Si no se puede iniciar el laminador, Kromacut muestra un error; usa **Descargar 3MF** y abre manualmente el archivo guardado. Kromacut guarda esta copia en su carpeta de caché y puede eliminarla al cabo de un día, así que guarda el proyecto en el laminador si quieres conservarlo. En navegador, usa **Descargar 3MF** y abre el archivo descargado en tu laminador.

## Consejos de exportación

- Genera el modelo después de cambiar ajustes 3D.
- No te bases solo en el recorte visible de capas: se exporta el modelo completo.
- Si la malla pesa demasiado para generarla o laminarla, recorta o reduce la resolución en 2D y elimina regiones de color innecesarias. Aumentar **Tamaño de píxel** agranda los mismos píxeles; no reduce su número ni simplifica la malla.
- Si las instrucciones de cambios están desactivadas por demasiados colores, vuelve a [Reducir colores](reducing-colors#image-colors).

Siguiente: [Ajustes y controles](settings-and-controls).
