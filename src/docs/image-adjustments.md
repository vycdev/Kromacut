---
title: Image adjustments
slug: image-adjustments
order: 35
description: Every tone and color slider, its effect on target colors, and when to bake the preview into the image.
---

# Image adjustments

Adjustments change the target image before color reduction. They do not calibrate filament, change hiding distance, or guarantee that a displayed color is physically printable.

Move a slider to preview its effect; the preview updates when you finish the interaction. All start at zero. The reset arrow beside a slider, or a double-click on its name, restores that slider; panel reset restores all sliders and turns the style off. Click a value to type it; Enter confirms and Escape cancels. **Auto** sets Exposure and Contrast from the image, so its tones spread further between black and white; the other sliders stay as they are. An image that already uses the full range gets zero for both.

## Styles

The pictures under **Style** show six looks on your own image. Click one to preview it, and click it again to turn it off. **Strength** mixes the look with the image, from 1% to 100%.

| Style           | Result                                               | Filaments to try            |
| --------------- | ---------------------------------------------------- | --------------------------- |
| Black and white | Shades of gray.                                      | Black, gray, white          |
| High contrast   | Mostly black and white, with few grays between them. | Black, white                |
| Sepia           | Dark brown to cream.                                 | Black, brown, beige         |
| Warm            | Dark brown through orange to pale yellow.            | Black, brown, orange, beige |
| Cool            | Navy through blue to pale blue.                      | Blue, cyan, white           |
| Two colors      | From a dark color to a light color of your choice.   | The two colors you picked   |

A style colors every pixel by its brightness alone, so areas that differ only in color can merge. It runs after the sliders: use **Exposure**, **Contrast** and the other tone sliders to choose what turns dark or light. **Two colors** adds buttons to pick the **Dark** and **Light** color and to swap them. The last pair is remembered on this device.

A style changes only the image. Transparent areas stay transparent, and your filaments, palettes and print settings stay as they are. It does not reduce colors either: click **Apply**, then reduce colors as usual.

## Tone and color controls

![Illustrative negative, neutral, and positive examples for all twelve adjustment controls.](32_adjustment_controls.svg)

_These are schematic directions, not calibrated print predictions. Effects depend on the source and other active adjustments._

### Tone

| Slider     | Range                     | Negative values                                                                 | Positive values                                         | Print-preparation consequence                                                                     |
| ---------- | ------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Exposure   | −3 to +3 stops, step 0.01 | Darken RGB values.                                                              | Brighten them; +1 doubles channel values until clipped. | Shifts broad target tones. This rendered-image adjustment cannot recover clipped RAW information. |
| Contrast   | −100% to +100%            | Pull tones toward middle gray. −100% becomes mid-gray before other adjustments. | Push tones away from mid-gray, clipping at black/white. | Separates major regions but can flatten subtle shadows/highlights.                                |
| Highlights | −100% to +100%            | Darken bright regions.                                                          | Brighten bright regions.                                | Changes bright tones competing for the palette; cannot recover absent detail.                     |
| Shadows    | −100% to +100%            | Darken shadow regions.                                                          | Brighten shadow regions.                                | Can expose existing dark differences before reduction.                                            |
| Whites     | −100% to +100%            | Darken the brightest region.                                                    | Brighten the brightest region.                          | Separates or combines near-white targets. Not a white-balance setting.                            |
| Blacks     | −100% to +100%            | Darken the darkest region.                                                      | Brighten the darkest region.                            | Changes near-black targets; pure black stays black because values are scaled.                     |

Highlights/Shadows cover broader ranges than Whites/Blacks. Ranges overlap: a very dark pixel can respond to both Blacks and Shadows. Tone ranges are evaluated after Exposure, Contrast, Temperature/Tint, and the HSL adjustments, so controls can interact.

### Color and local detail

| Slider      | Range          | Negative values                                          | Positive values                                            | Print-preparation consequence                                                                        |
| ----------- | -------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Saturation  | −100% to +100% | Reduce intensity; −100% desaturates.                     | Increase intensity.                                        | Changes image-color differences, not the physical filament gamut.                                    |
| Vibrance    | −100% to +100% | Reduce saturation more in relatively unsaturated colors. | Increase saturation more in relatively unsaturated colors. | Less uniform than Saturation, but not skin-tone-aware. Pure gray remains gray.                       |
| Hue         | −180° to +180° | Rotate hues one way.                                     | Rotate them the other way.                                 | Recolors the entire image; use a swatch edit for one exact color.                                    |
| Temperature | −100 to +100   | Cooler: less red, more blue.                             | Warmer: more red, less blue.                               | An approximate color-cast adjustment, **not Kelvin**.                                                |
| Tint        | −100 to +100   | Add green.                                               | Add magenta, increasing red/blue and reducing green.       | Corrects or introduces a cast; not a measured camera profile.                                        |
| Clarity     | −100 to +100   | Soften local contrast.                                   | Emphasize local contrast and edges.                        | Can create edge colors/halos needing quantization. Does not recover detail or make thin lines wider. |

Except Exposure, which moves in 0.01 steps, sliders use whole-number steps. Alpha remains unchanged. Quantization has different alpha behavior: it makes partially transparent pixels fully opaque.

## Preview versus apply

![A live preview branches from the source. Apply bakes that appearance and resets sliders; quantization, PNG export, and 3D then use the baked pixels.](33_adjustment_bake.svg)

**Apply** bakes the current appearance into the underlying image, resets sliders to zero, turns the style off, and creates an image-history step. It does not reduce colors, build the model, or change print settings. It stays disabled until you choose a style or move a slider.

Adjustment previews and Apply run in the background where supported. While Apply runs, the adjustment controls wait for it. If a preview fails, **Retry preview** renders the current settings again. A failed Apply keeps the current image and slider values so you can retry.

The distinction matters:

- **Quantization, Resize image, Download image, and 3D generation use the underlying working image**, not unbaked preview adjustments.
- **Image colors** describes underlying pixels, so its swatches do not track live adjustments.
- Touch-up tools edit the underlying image; active adjustments reapply on top.
- Dedither reads the adjusted image. Bake first to avoid leaving adjustments active over its processed result.
- **Apply thresholds** and **Merge narrow regions** also read the adjusted image, then bake the adjustments in and reset the sliders, as **Apply** does.

The reliable sequence is **preview adjustments → Apply adjustments → quantize → inspect/clean up → build 3D**. Crop and resize before these steps when possible.

## Reset and undo are different

Reset removes a live adjustment, not an already-baked image edit. After Apply, zero-valued sliders are expected because their previous effect is now in the image. Use **Undo** to restore the earlier image.

Repeated Apply operations work on the already-edited image, so clipping and lost tonal detail can accumulate. Undo first when comparing alternatives.

## 2D history shortcuts

Use **Ctrl+Z** (**Cmd+Z** on macOS) to undo an image edit, and **Ctrl+Shift+Z** (**Cmd+Shift+Z**) to redo it. On Windows and Linux, **Ctrl+Y** also redoes. These shortcuts work in 2D mode, outside text fields, number inputs, dialogs and open menus or lists. They are paused while cropping or processing; they do not change the image from the 3D tab.

Wait for quantize or dedither to finish before importing or editing another image. If an older edit finishes after its image has changed or another processing operation has started, its result is discarded.

Next: [Reducing colors](reducing-colors).
