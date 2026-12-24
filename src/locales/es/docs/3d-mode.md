---
title: Modo 3D
slug: 3d-mode
order: 60
description: Dimensiones físicas, apilamientos manuales de color, mallas y controles de vista previa.
---

# Modo 3D

El modo 3D convierte colores de imagen en capas físicas. Prepara la imagen en 2D, elige dimensiones y método de impresión y pulsa **Generar modelo 3D**. Cambiar un ajuste no regenera automáticamente el modelo mostrado.

Usa **Pintura automática** para predecir mezclas de filamentos reales y encontrar un apilamiento. Usa **Manual** para elegir orden y grosor de colores. Al empezar desde cero, 3D se abre en **Pintura automática**; después, Kromacut recuerda el último que usaste. Ningún método maneja la impresora: exporta y comprueba el modelo en el laminador.

## Ajustes de impresión 3D

La tarjeta muestra **Tamaño de píxel** y **Ancho de línea**, y debajo **Altura de capa** y **Primera capa**, en una cuadrícula de dos por dos con cada unidad dentro de su campo. En una barra lateral estrecha, los campos se apilan en una sola columna. Pasa el puntero o toca la ⓘ junto a **Malla suavizada** para ver una breve explicación de lo que hace.

| Control | Efecto en el modelo | Qué comprobar |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Tamaño de píxel** | Milímetros por píxel en ambas direcciones horizontales. | La línea **Modelo** bajo los campos estima anchura, altura y profundidad físicas antes de generar. |
| **Altura de capa** | Paso vertical normal usado para alturas y cambios. | Debe coincidir con el laminador. Capas menores ofrecen alturas más finas, no líneas de extrusión más estrechas. |
| **Primera capa** | Primer paso sobre la placa. | Hazla coincidir por separado. El primer color debe tener al menos la mayor de las alturas normal y primera. |
| **Ancho de línea** | Ancho de extrusión para comprobar detalles imprimibles y tramado de altura. | Usa el ancho previsto del laminador, no diámetro de boquilla ni Tamaño de píxel. No cambia el perfil de impresora. |
| **Malla suavizada** | Cambia límites escalonados por contornos conectados suavizados. | Cambia geometría exportada, no solo iluminación. No añade detalle ni alisa físicamente la superficie. |
| **Cambios de filamento** | Indica cómo cambia de filamento la impresora. Con **A mano**, el 3MF hace una pausa en cada cambio. | Cambia el 3MF, no el modelo, así que no hace falta reconstruir. Consulta [Pausas para cambios a mano](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Restablecer** | Recupera 0,1 mm/píxel, capas normales de 0,12 mm, primera de 0,2 mm, ancho de línea de 0,42 mm y suavizado desactivado. | También devuelve grosores manuales al mínimo, manteniendo el orden actual. Los cambios de filamento vuelven a **Automático**. |

### El tamaño de píxel no es el de la boquilla

Una imagen de 1000 píxeles de ancho a **0,1 mm/píxel** produce un modelo de unos **100 mm**. A **0,2 mm/píxel**, pasa a unos **200 mm** con exactamente los mismos píxeles. Los márgenes exteriores transparentes se excluyen de las dimensiones.

![La misma cuadrícula crece físicamente al aumentar el tamaño de píxel; redimensionar la imagen cambia, en cambio, el número de píxeles.](10_physical_size.svg)

_Esquema. Tamaño XY, resolución y ancho de extrusión son controles independientes._

Para conservar 100 mm con 2000 píxeles, usa **0,05 mm/píxel**. Más píxeles describen bordes más finos, pero la impresora sigue limitada por su ancho de extrusión. Define **Ancho de línea** en **Ajustes de impresión 3D** y usa la [vista de detalles imprimibles](auto-paint#printable-detail) para inspeccionar esa limitación.

Aumentar el tamaño de píxel no reduce su número ni abarata inherentemente la generación de malla. Para aligerarla, redimensiona o recorta en [2D](loading-images), o simplifica la paleta.

### Ancho de línea efectivo

Copia el ancho previsto del laminador en **Ancho de línea**. Admite de 0,1 a 2 mm. Restablecer **Ajustes de impresión 3D** recupera 0,42 mm junto a los otros valores predeterminados. Editar este campo no cambia el perfil de impresora.

La pintura automática lo usa para avisos de anchura, limpieza opcional de motas y tamaño de bloques de tramado de altura. Los controles para revisar avisos u omitir motas siguen en [Pintura automática](auto-paint#printable-detail). Un aviso no significa que se vaya a quitar un detalle o que no pueda imprimirse.

### Alturas de capa y límites válidos

Con **primera capa de 0,20 mm** y **capas normales de 0,08 mm**, los topes de capa están a 0,20, 0,28, 0,36 y 0,44 mm, no a 0,08, 0,16, 0,24 y 0,32 mm. Kromacut ajusta los grosores de color a esta cuadrícula.

Si la **Primera capa** es más fina que la **Altura de capa**, Kromacut usa en su lugar una capa normal como primera capa, y una nota bajo los campos lo indica. Con una primera capa de 0,10 mm y capas normales de 0,30 mm, las caras superiores de las capas quedan en 0,30, 0,60 y 0,90 mm. El modelo, las instrucciones de impresión y los ajustes del laminador en el 3MF usan esta primera capa, así que cada cambio de color empieza en una capa del laminador. Con un STL, pon la primera capa del laminador en el mismo valor.

Cambiar **Altura de capa** restablece los grosores manuales al nuevo paso y aplica el mínimo del primer color. Cambiar **Primera capa** devuelve el primer color a su nuevo mínimo. Defínelas antes de afinar deslizadores y revisa el plan si cambian.

Los campos aceptan intervalos amplios: 0,01–10 mm/píxel para Tamaño de píxel, 0,01–10 mm para Altura de capa y 0–10 mm para Primera capa. Son límites de entrada, no recomendaciones; el primer color sigue ajustándose a su mínimo físico. Usa valores compatibles con boquilla, material y laminador. Una altura menor cambia las recetas disponibles; no hace compatible automáticamente una calibración existente.

### Perfiles de impresión

Un **perfil de impresión** guarda una vez los ajustes de tu laminador y los escribe en cada 3MF. Sin él, el laminador abre el archivo con una impresora **Kromacut** genérica y valores de fábrica en lugar de tus ajustes habituales.

1. En tu laminador, prepara cualquier proyecto con tu impresora y proceso habituales y guárdalo como 3MF.
2. En **Ajustes de impresión 3D**, haz clic en **Guardar** junto a **Sin perfil de impresión**.
3. Haz clic en **Leer de un proyecto del laminador** y elige ese archivo. Ponle nombre al perfil y guárdalo.

El 3MF se abre entonces con tus propios perfiles de impresora y proceso, y solo cambian los ajustes que rellenes aquí. Todos los ajustes son opcionales: uno vacío muestra **Del laminador** y conserva el valor de tu perfil. Los perfiles nuevos empiezan con 1 perímetro y 100 % de relleno, para que las capas de color queden macizas. Los filamentos sin perfil propio usan el del primer filamento de ese proyecto.

Funciona en Bambu Studio, OrcaSlicer y Snapmaker Orca, si los perfiles están instalados en el laminador que abre el archivo. Bambu Studio ignora un perfil de impresión que no nombra perfiles del laminador. Los archivos STL, las impresiones de calibración y PrusaSlicer no usan perfiles de impresión.

Al elegir un perfil también se ajustan **Altura de capa**, **Primera capa** y **Ancho de línea** si el perfil los incluye. Puedes seguir editándolos; **Guardar** conserva el cambio en el perfil. El menú **⋯** edita, duplica y elimina perfiles, y los comparte como archivos `.kprint`. Un proyecto conserva el perfil con el que se guardó.

Un perfil también puede incluir tu **Cama**, leída del mismo archivo o escrita a mano. La vista previa 3D la dibuja alrededor de la impresión y avisa cuando la impresión no cabe, ni siquiera girada 90°. Las descargas no cambian.

## Modo Manual

**Alturas de las franjas de color** enumera los **Colores de la imagen** no transparentes. Cada fila tiene un control de arrastre, muestra, deslizador de grosor y el grosor en capas y milímetros. El valor es el grosor de la secuencia de color, no su altura superior absoluta. Una secuencia puede abarcar varias capas del laminador.

![Tres secuencias manuales forman alturas acumuladas; aumentar una inferior eleva todas las superficies posteriores.](11_manual_layers.svg)

_Sección esquemática. La superficie de un color posterior contiene las secuencias anteriores debajo._

Por ejemplo, define negro **0,20 mm**, rojo **0,16 mm** y blanco **0,08 mm**, con capas normales de 0,08 mm. El negro termina a 0,20 mm, el rojo a 0,36 mm y el blanco a 0,44 mm. El rojo empieza en la capa 2 del laminador y el blanco en la 4. Confirma instrucciones e interpretación del laminador antes de imprimir.

### Reordenar colores

Arrastra filas de arriba abajo en orden de impresión. La primera empieza en la placa. Las posteriores se imprimen sobre las anteriores solo donde la imagen las necesita, formando relieve. Mover un color cambia su respaldo, altura superficial y secuencia de cambios. Una fila movida al principio sube al mínimo de primera capa cuando hace falta. El botón de ordenar coloca todos los colores de oscuro a claro, de claro a oscuro o por uso, y conserva el número de capas de cada uno.

La vista y exportación manuales usan colores de imagen, no el modelo HD. Una capa roja fina sobre negro puede imprimirse más oscura que la muestra aunque la vista manual parezca roja. Elige materiales y grosores en consecuencia.

### Ajustar y restablecer grosores

Arrastra y suelta un deslizador para confirmar. O haz clic en la altura y escríbela: se ajusta a capas enteras. Las secuencias posteriores avanzan por **Altura de capa**. La primera empieza en su mínimo y añade pasos normales. Aumentar una inferior eleva todas las superficies siguientes y mueve sus cambios, no solo las regiones donde sigue visible ese color. **Capas por color**, arriba, da a todos los colores el mismo número de capas.

Restablecer **Alturas de las franjas de color** ordena de oscuro a claro por luminancia y asigna mínimos. Es distinto de restablecer **Ajustes de impresión 3D**, que también cambia parámetros físicos pero conserva el orden.

Los controles manuales e instrucciones admiten **64 colores**. Reduce paletas mayores en 2D. Los píxeles totalmente transparentes no crean material, no un respaldo blanco. Las islas opacas desconectadas siguen siendo piezas independientes salvo que la imagen las conecte.

## Malla suavizada

Sin suavizado, los contornos siguen la cuadrícula de píxeles. Con él, las fronteras conectadas se suavizan en geometría soldada. La diferencia se exporta; no es un filtro visual.

Suaviza los contornos del modelo en la vista previa y las exportaciones. Medio conserva el suavizado original. Reconstruye para aplicar.

| Intensidad | Uso |
| --- | --- |
| **Ninguno** | Pixel art, bordes exactos de cuadrícula o generación más rápida. |
| **Mínimo** | Limpieza ligera de esquinas dentadas. |
| **Medio** | El resultado habitual del ajuste activado anterior. |
| **Intenso** | Suavizado más intenso de los contornos y los escalones restantes, con el mismo límite de desplazamiento que Medio. |

El desplazamiento se mantiene por debajo de medio píxel. Reconstruye el modelo y revisa la vista previa del laminador. Los ajustes antiguos activado/desactivado pasan a Medio/Ninguno.

![Comparación de contornos diagonales escalonados y suavizados sobre la misma cuadrícula original.](12_smooth_boundaries.svg)

_Comparación esquemática de contornos, no simulación del laminador._

Úsala para curvas o diagonales demasiado escalonadas. Déjala desactivada para arte de píxeles intencional o bordes exactos de cuadrícula. Ninguna opción repara detalles demasiado pequeños ni inventa resolución ausente.

Malla suavizada también funciona con [Pintura plana](flat-paint). Ambas orientaciones mantienen una placa plana y límites compartidos entre colores; elige una intensidad y reconstruye para aplicarla.

## Pintura automática

Acepta colores reales y **Distancia de ocultación (HD)**, predice mezclas y asigna colores a alturas imprimibles. Lee [Controles de pintura automática](auto-paint) para todos los controles de filamento, correspondencia, detalle y confianza.

La tarjeta agrupa sus ajustes en **Filamentos**, **Tamaño**, **Correspondencia de colores**, **Método de impresión** y **Optimizador**. **Capa base** y **Material oculto** aparecen juntos encima de **Optimizador**. Pasa el cursor por encima del ⓘ junto a un ajuste o tócalo para ver una breve explicación. En ella, **Más información** abre la sección correspondiente de la guía.

## Calibrar la distancia de ocultación del filamento

**Calibrar**, bajo la lista, abre **Distancia de ocultación**, **Prueba de paleta** y **Matriz de apilamientos**. Sigue [Flujos de calibración](calibration-workflows) para imprimir y registrar resultados o [Teoría de calibración](calibration-theory) para el modelo óptico.

## Perfiles de filamentos

Los perfiles guardan conjuntos nombrados y evidencia compatible. Las ediciones sin guardar no se escriben automáticamente en el seleccionado. Consulta [Filamentos y perfiles](auto-paint#filament-profiles) y [Archivos de perfil](settings-and-controls#filament-profile-files).

### Perfiles de la comunidad

**Importar → Perfiles de la comunidad…** descarga perfiles de filamento compartidos por otros usuarios, como **Snapmaker U1 · SnapSpeed PLA** con pilas medidas a 0,08 mm. Consulta [Perfiles de la comunidad](auto-paint#community-profiles).

## Altura máxima

El límite acorta las transiciones en fronteras válidas, pero no puede quitar la fundación opaca salvo que se establezca una **Capa base**. Lee [Altura máxima](auto-paint#max-height), incluida la advertencia sobre el soporte de pintura plana.

## Detalles imprimibles

Define **Ancho de línea** en **Ajustes de impresión 3D** y usa **Vista previa** para inspeccionar regiones finas. **Omitir motas de color aisladas** sustituye opcionalmente colores usados solo en motas diminutas encerradas, manteniendo líneas y conexiones. Los avisos y píxeles realmente omitidos aparecen por separado. Consulta [Detalles imprimibles](auto-paint#printable-detail).

## Correspondencia de colores mejorada

Busca órdenes de material con repeticiones y elige en **Detalle** cómo se trata el sombreado: **Conservar sombreado**, **Colores más cercanos**, **Tramado** o **Separación de colores**. Consulta [Correspondencia de colores mejorada](auto-paint#enhanced-color-matching).

## Pintura plana

Crea una placa multimaterial en lugar de relieve, boca abajo con soporte transparente o boca arriba sin él. Lee [Pintura plana](flat-paint) antes de exportar porque importan la cara de observación y las asignaciones.

## Ajustes del optimizador

**Algoritmo**, **Prioridad de zonas**, **Zona importante**, **Detalle de las transiciones** y **Semilla** ajustan la correspondencia, no la velocidad de impresión. Consulta [Ajustes del optimizador](auto-paint#optimizer-settings).

## Zonas de transición y confianza

Cuando la Pintura automática termina el cálculo, alterna el panel derecho entre **Modelo 3D** y **Resultados**. Una pequeña etiqueta **Desactualizado** marca un modelo que ya no coincide con los ajustes e indica qué ha cambiado; nunca bloquea el modelo. Las zonas describen secuencias físicas; la confianza describe evidencia y limitaciones del modelo, no exactitud medida. Consulta [Vista de resultados](auto-paint#results-view) y [Leer el resultado](auto-paint#transition-zones-and-confidence).

## Prueba de paleta

Compara una probeta impresa con colores elegidos de la imagen y registra qué candidatos coinciden. Consulta [Flujos de calibración](calibration-workflows#palette-proof-compare-artwork-colors).

## Matriz de apilamientos

Fotografía una placa guardada de recetas, verifica su alineación y guarda colores medidos para apilamientos compatibles. Consulta [Flujos de calibración](calibration-workflows#stack-matrix-photograph-known-recipes).

## Controles de vista previa

Arrastra con el botón principal para orbitar, usa la rueda para ampliar y el secundario para desplazar. La cámara nunca cambia dimensiones físicas. La cuadrícula bajo el modelo tiene cuadros de 10 mm en impresiones de hasta 400 mm. Junto al modelo hay una imagen pequeña de tu imagen 2D; ciérrala con la **✕** y recupérala en la misma esquina. Deja el ratón sobre la impresión para ver la capa, la altura y el filamento en ese punto.

**Inclinada**, **Superior**, **Frontal** e **Inferior** saltan a una vista. **Inferior** muestra el motivo de una impresión de pintura plana boca abajo. Al arrastrar hacia los lados, la impresión gira sobre su cama. **Ajustar el modelo a la vista** ajusta la última vista elegida. El ancho y la profundidad aparecen junto a los bordes de la impresión. **Pantalla completa** oculta los ajustes; pulsa Escape para recuperarlos. Haz clic en la imagen pequeña para ver la imagen 2D en grande sobre el modelo. Haz doble clic en un punto del modelo para centrarlo y acercarte; haz doble clic junto al modelo para volver a ajustarlo.

La cámara permanece justo fuera del modelo en ambas proyecciones. El zoom ortográfico está limitado para que la cámara también permanezca fuera al cambiar a Perspectiva.

| Control | Uso | Efecto en la impresión |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Color fiel** | Comparar muestras sin iluminación de escena ni mapeo tonal cinematográfico. | Solo vista. Sigue dependiendo del modelo y pantalla; no valida calibración. |
| **Sombreado** | Inspeccionar relieve iluminado y forma. | Solo vista; la luz cambia la apariencia del color. |
| **Transparente** | Ver capas superpuestas. | Solo vista; no vuelve transparente el filamento. |
| **Alámbrico** | Examinar aristas coloreadas por capa. | Solo vista; no son trayectorias de extrusión. |
| **Altura** | Ver mejor un relieve bajo, en el menú de vista. | Solo vista previa. Las exportaciones conservan la altura real. |
| **Colores de vista previa** | Elegir entre los **Colores mezclados** simulados y los **Colores de filamento** físicos. | Solo vista. Las exportaciones conservan asignaciones reales. |
| **Cambiar cámara** | Perspectiva con profundidad u ortográfica sin acortamiento. | Solo vista. El ángulo de vista y la ampliación se conservan al cambiar de modo. |
| **Deshacer / Rehacer** | Recorrer historial compartido de imagen. | No deshace campos 3D ni filamentos. Regenera tras cambiar la imagen. |
| **Guardar una imagen** | Descargar el modelo tal como lo ves en un PNG con fondo transparente, recortado a su tamaño. Puedes conservar el fondo, añadir la cama y las medidas o duplicar la resolución. | Ninguno. |
| **Descargar** | Exportar STL o 3MF generado. | Usa el último modelo, no ajustes laterales sin aplicar. |

Se recuerdan el modo de vista y la elección **Colores mezclados** / **Colores de filamento**. **Colores de vista previa** solo aparece para un modelo generado de pintura automática.

## Vista previa de capas

Arrastra los controles inferior y superior de la barra inferior para aislar un intervalo de altura. Se ajustan a la cuadrícula de capas. Pasa el puntero por segmentos de material para información de inicio o cambio. **Reproducir capas** apila la impresión capa a capa, y la barra indica la capa actual y su filamento. Los números bajo la barra son las capas donde cambia el filamento. Las flechas junto a la reproducción avanzan o retroceden una capa. El número junto a ellas es la velocidad de reproducción: 1×, 2× o 4×. **Mostrar una sola capa**, al final de la barra, oculta todas las demás; la reproducción, las flechas y los controles las recorren entonces.

Enfoca un control y usa las flechas para moverlo una capa impresa cada vez. Mayús+flecha o Re Pág/Av Pág mueve diez capas; Inicio/Fin lleva a un límite del intervalo. Los controles no pueden cruzarse.

![Los límites ocultan capas para inspección, pero la exportación sigue incluyendo el modelo completo.](19_preview_only.svg)

_Esquema. Ocultar una capa en pantalla nunca la elimina de la exportación._

Pintura plana tiene una pista lisa porque varios materiales pueden ocupar una capa. Orbita por debajo de la disposición boca abajo para ver su ilustración.

Un cálculo fallido puede dejar visible la última generación correcta. No lo tomes como prueba de que los nuevos ajustes funcionaron. Las instrucciones usan la instantánea generada cuando existe. Resuelve el error, vuelve a generar y después inspecciona y exporta.

Siguiente: [Controles de pintura automática](auto-paint), [Pintura plana](flat-paint) o [Generación y exportación](generating-exporting-output).
