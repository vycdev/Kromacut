---
title: Perfiles y paletas de la comunidad
slug: community-profiles
order: 66
description: Descarga perfiles de filamento y paletas de fabricantes compartidos por otros usuarios, y aprende cuándo calibrar los tuyos.
---

# Perfiles y paletas de la comunidad

Los usuarios de Kromacut comparten perfiles de filamento medidos y cartas de colores de filamentos a través del repositorio de GitHub de Kromacut. Puedes descargarlos desde la aplicación en lugar de empezar con una lista vacía. Lo que descargas se convierte en un perfil o una paleta normal en tu dispositivo: puedes editarlo, renombrarlo, exportarlo o eliminarlo, y sigue funcionando sin conexión.

## Descargar un perfil

1. En la pintura automática, abre el menú **Importar** de la barra de filamentos y elige **Perfiles de la comunidad…**. Con la lista de filamentos vacía, **Explorar perfiles de la comunidad** abre la misma lista.
2. Busca un perfil por marca, línea de producto, color o impresora.
3. Elige **Descargar**. Kromacut lo guarda en tus perfiles y lo selecciona.

Si descargas un perfil que ya tienes, se selecciona tu copia guardada en lugar de añadir otra. Si editaste un perfil descargado, volver a descargarlo añade una copia aparte, así que tus cambios nunca se sobrescriben.

Cada entrada muestra su etiqueta y la impresora; abre **Detalles** para ver el resto:

| Dato                 | Qué te indica                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Medido**           | Los datos proceden de impresiones de calibración de Kromacut: probetas de distancia de ocultación, matriz de apilamientos o prueba de paleta. |
| **Estimado**         | Los colores proceden de la carta de una marca y las distancias de ocultación se estiman a partir del color. Calibra antes de imprimir. |
| Impresora, boquilla  | La máquina y el diámetro de boquilla con que se hicieron las impresiones de calibración.                                   |
| Capas                | La altura de capa y la altura de la primera capa de las impresiones de calibración.                                        |
| Fondo                | El color que había detrás de las impresiones al medirlas.                                                                  |
| Luz, cámara          | Cómo se iluminaron y fotografiaron las impresiones. Ambas cosas cambian los colores medidos.                               |

Las pilas medidas solo sirven para las alturas de capa con que se imprimieron. Un perfil medido con capas de 0,08 mm no predice nada para una impresión de 0,12 mm, así que ajusta la misma **Altura de capa** y **Primera capa** en los ajustes de impresión antes de confiar en él.

## Descargar una paleta de fabricante

Las paletas de fabricantes enumeran por nombre los colores de una línea de filamento, tomados de la carta de colores de la marca o de una base de datos comunitaria de filamentos. En la tarjeta **Paleta**, abre el menú **Importar**, elige **Paletas de la comunidad…** y usa **Descargar** en las líneas que tengas. Una paleta descargada aparece en **Paletas de fabricantes** dentro de la lista **Paleta** y se puede marcar como cualquier otra.

[Filamentos más cercanos](reducing-colors#closest-filaments) solo busca en las paletas de fabricantes que has descargado, así que descarga las marcas que puedas comprar. Desactivar un color en una paleta descargada también lo quita de las sugerencias.

Si falta una paleta de fabricante de un proyecto anterior o de una selección guardada, seguirá marcada aunque guardes el proyecto sin conexión. Antes de reducir los colores, descarga cada paleta que falte o desmárcala en la lista de paletas. La descarga recupera sus colores sin cambiar el resto de la selección.

## Cuándo calibrar los tuyos

Un perfil de la comunidad es un buen punto de partida, no una garantía. Calibra tus propias bobinas cuando:

- Tu impresora, boquilla, altura de capa o altura de la primera capa no coincida con las del perfil.
- Tu bobina sea de otro lote o su color se vea distinto de la muestra del perfil.
- El perfil sea **Estimado**.
- Una impresión haya salido notablemente más clara, más oscura o más translúcida que la vista previa.
- Los colores deban coincidir con precisión, por ejemplo en un logotipo o un tono de piel.

[Flujos de calibración](calibration-workflows) explica las impresiones. Guarda tus resultados como perfil y piensa en compartirlos.

## Compartir tus mediciones

Cualquiera puede añadir un perfil o una paleta. Exporta el perfil con el icono de descarga de la barra de filamentos y sigue la [guía para colaboradores](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): explica qué datos de medición anotar y cómo abrir una pull request. Si no puedes abrir una pull request, usa el formulario de incidencia **Community filament profile** en GitHub y adjunta allí el archivo.

Cada aportación se comprueba automáticamente antes de revisarla: que el archivo se pueda leer, que los datos de medición estén completos, que los valores sean plausibles y que no haya duplicados. En cuanto se fusiona, aparece en la aplicación sin necesidad de actualizarla.

## Conexión y privacidad

La lista y los archivos solo se descargan de GitHub cuando abres un diálogo de la comunidad o eliges **Descargar**. GitHub recibe los datos de conexión habituales, como con cualquier sitio web. No se envía nada sobre tus imágenes, perfiles ni proyectos. Sin conexión, el diálogo indica que no pudo cargar la lista, y los perfiles y paletas que ya descargaste siguen funcionando.
