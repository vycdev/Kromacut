---
title: Reducing colors
slug: reducing-colors
order: 40
description: Understand the two-stage reduction pipeline, fixed palettes, and the difference between recoloring and transparency.
---

# Reducing colors

Quantization replaces many source colors with a smaller set, simplifying regions used by Manual and Auto-paint 3D workflows. A 2D palette contains target image colors, not an Auto-paint filament profile or measured print predictions.

Crop and resize first; use the **Smooth** resize method before quantizing, or **Sharp** to keep exact colors after it. If you changed [image adjustments](image-adjustments), click Apply in that panel before quantizing.

## The two-stage pipeline

![The first stage reduces to an intermediate palette sized for the algorithm; Number of colors or a selected fixed palette controls the second stage.](34_quantization_pipeline.svg)

The **Algorithm** first groups the source into an intermediate palette, and Kromacut chooses its size for you: K-means, Wu and Octree start from four times **Number of colors** but at least 64, Median-cut from four times the count but at least 128 (all up to 256), Posterize from at least 128, and a fixed palette from 64 (128 with Posterize). Auto then merges that result to at most Number of colors, or a fixed palette maps it to its colors. Auto first merges the colors that cost least to combine, judging both how similar two colors are and how many pixels they cover: rare in-between tones, such as anti-aliasing along an edge, join a neighbor first, while large areas and clearly different colors stay apart. A merged group keeps the color of its larger part, so Auto adds no new averaged colors.

| Field or action                        | Meaning                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Palette: Auto                          | Finds image-dependent colors, then limits their count.                                                                             |
| Palette: built-in, supplier, or custom | Maps the intermediate image to the enabled colors of every checked palette. Not every available color must appear.                 |
| Keep detail                            | Fixed palettes only; off by default. Keeps neighboring colors apart when the palette allows it, at a small cost in color accuracy. |
| Number of colors                       | Auto limits the final palette to 2–256 colors (16 by default). With fixed palettes, this field is hidden and the palette picker shows the enabled color count. |
| Algorithm                              | First-stage reduction method. Default: K-means.                                                                                    |
| Apply                                  | Processes the underlying image and creates an Undo step. Changing a setting alone does not recolor it.                             |
| Reset arrow                            | Restores Auto, 16 colors, K-means, and Keep detail off. It does not restore an earlier image.                                      |

Output can contain fewer colors than requested. Raising the target after reduction cannot recover discarded colors: **Undo** first to compare alternatives from the same source.

Quantization preserves fully transparent pixels but makes **all partially transparent pixels fully opaque**. A soft alpha edge is not a partially printed edge.

## Choose an algorithm

These methods group colors. None adds a spatial dither pattern or guarantees that a small feature will survive your nozzle's line width.

| Algorithm               | What changes                                                                                | Useful comparison                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| None (postprocess only) | Skips the first-stage quantizer. Final count reduction or fixed-palette mapping still runs. | Directly map clean artwork to a known palette. It is not a universal “leave image unchanged” switch.     |
| Posterize               | Divides RGB channels into discrete steps, then reduces the result to the target.            | Deliberately stepped graphics; available channel levels change in discrete jumps.                        |
| Median-cut              | Splits the color distribution into buckets represented by average colors.                   | Compare when another method loses an important tonal group.                                              |
| K-means                 | Finds pixel-count-weighted color clusters from a fixed starting point.                      | A starting point for photos and mixed artwork. The same source and settings always give the same result. |
| Wu                      | Uses color-distribution statistics to choose divisions with less within-group variation.    | Compare on gradients and photographs.                                                                    |
| Octree                  | Groups colors through RGB subdivisions and combines groups to fit the budget.               | Compare on artwork with many distinct regions.                                                           |

There is no universally best algorithm. Inspect the subject, small lettering, and important accents at the intended physical size.

The button next to the list, **Compare algorithms**, shows your image reduced by each of them side by side. Pick one and choose **Apply** to use it. The previews use a smaller copy of the image, so the colors can differ slightly from the final result.

## Fixed and supplier palettes

A fixed palette offers only its chosen colors. After any first-stage reduction, each nontransparent pixel maps to the nearest available color in Lab color space. This is image-color matching, not filament optical simulation.

You can check several palettes in the **Palette** list, for example the supplier palettes of the spools you own plus a custom palette of extras. Apply then maps to the enabled colors of all checked palettes together; a color in more than one of them counts once. The field shows how many palettes and colors are checked. Checking **Auto** unchecks the rest, and unchecking the last palette returns to Auto. Keep detail and the palette gap note below cover all checked palettes.

With **Keep detail** on, Kromacut picks the palette colors for all source colors together instead of one at a time. It weighs how close each color stays against the edges between colors that touch: when two neighboring colors would merge into one palette color, it can move one of them to another nearby palette color so the edge stays visible, and it penalizes swapping which side is lighter. Folds and outlines that nearest matching flattens can survive, for a slightly larger average color difference. On busy photos it can add specks of a nearby palette color, and next to a tone the palette lacks it can shade an edge the other way round, so compare the result with Undo. The same image and settings always give the same result. The switch lasts for the session, is saved in project files, and turns off with the Reset arrow. With Algorithm None (postprocess only) on a photo, only the 1,024 most common colors are chosen this way; the rest take their nearest palette color.

After Apply with a fixed palette, a note appears when at least a quarter of the image is more than ΔE 20 from every enabled palette color, for example: “32% of the image has no close color in this palette, mostly dark tones. Consider adding a dark filament.” No mapping can recover tones the palette lacks; adding or enabling a closer color can. The note only informs: it changes nothing, and it disappears after Undo, any other image edit, or a change to the checked palettes or their colors. The percentage counts only visible pixels, as they are after the Algorithm step.

**Supplier palettes** are unofficial reference sets of filament names and hex colors. They are not built in: open the **Import** menu in the **Palette** card, choose **Community palettes…** and download the lines you use. See [Community profiles and palettes](community-profiles#downloading-a-supplier-palette). The hex values come from the sources named here and can differ from the colors on manufacturers' pages. The palettes do not guarantee current product availability or printed-color accuracy. For example, Bambu reference colors use [Bambu Lab's filament hex chart](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut is not affiliated with or endorsed by manufacturers.

See the manufacturer listings for [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla), [Prusament PLA](https://prusament.com/materials/pla/), [Prusament PETG](https://prusament.com/materials/prusament-petg/), [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament), and [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg).

Color values for the Polymaker, Prusament, and SUNLU palettes come from the [Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). The ELEGOO PLA (RFID) values are [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Both sources are MIT-licensed.

Built-in palettes are read-only; clone one to customize it. A downloaded supplier palette is yours to edit. Use [filament calibration](calibration-theory) separately for actual spool and layer behavior.

## Custom palettes

| Control                 | What to do                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Create new palette      | Name it and add at least one enabled valid color. It becomes the only checked palette. **From image** adds the colors of an image with up to 256 colors, most used first. **Paste** adds the hex codes or the coolors.co link you copied. |
| Edit palette            | Changes a custom palette, not current image pixels. Apply quantization afterward.                                                              |
| Add                     | Adds a picker, hex field, and optional name. Valid entries use `#RGB` or `#RRGGBB`; invalid rows are omitted on Save.                          |
| Optional color name     | Labels a color, for example a spool name. It does not change matching.                                                                         |
| Eye toggle              | Disables a saved color without deleting it. At least one valid color must remain enabled.                                                      |
| Drag handle             | Moves the color up or down in the palette. With the keyboard, press Space, use the arrow keys, then press Space again.                         |
| Remove row              | Deletes the row; you cannot remove the last row.                                                                                               |
| Clone                   | Copies a non-Auto palette to an editable custom palette, preserving names and disabled flags.                                                  |
| Import                  | **From file…** reads a `.kpal` file and reports imported, overwritten, duplicate, or renamed entries. Checks only the first imported palette when applicable. **Community palettes…** downloads a supplier palette. |
| Export                  | Saves the selected custom palette as `.kpal`, including names and disabled colors. Clone built-ins first to export an editable copy.           |
| Delete palette          | Removes the saved palette and unchecks it; with nothing else checked, Palette returns to Auto. Does not erase image pixels.                    |
| Save / Cancel           | Commits or discards the editor draft.                                                                                                          |

Edit, Clone, Export and Delete act on one palette, so they are available while exactly one palette is checked. Edit, Export and Delete are in the **⋯** menu. A selector label such as **My Spools (5/8)** means five enabled colors out of eight saved entries. Only enabled colors participate. Palettes and which of them are checked are saved locally; export backups before clearing app/browser storage. They are separate from [filament profiles](settings-and-controls#filament-profile-files).

## Image colors

Image colors describes the underlying image, not live unbaked adjustments. Its badge excludes fully transparent pixels. Tooltips show hex, alpha, and pixel count. Different alpha values can create separate entries with the same RGB. Very colorful images have a bounded displayed list rather than every photographic color.

Colors are listed **Most used** first. The bar under each swatch compares its pixel count with the most used color on a square-root scale, so rarely used colors stay visible. Hovering over or focusing a swatch shows its hex, a plain color name such as Olive and its share of the image below the colors; the swatch's tooltip adds the pixel count. Transparent pixels don't count toward the share. **Hue** groups colors by hue instead. The list button shows a compact list with each color's hex, name, bar, and percentage; there, the bars are as long as the percentages say. Above 256 colors it leaves out the names. Both choices are remembered.

Hovering over, focusing, or opening a swatch dims every other color on the image, so you can see where that color is used. **Pick from image** turns the pointer into an eyedropper: click a pixel to open its color. Press Escape to stop picking.

Click a swatch to open **Merge into…** for that color, with its share of the image; point at the share for the pixel count. The button beside the hex copies it. It suggests where the pixels could go in one list, closest color first by ΔE (CIEDE2000, plus any difference in alpha). The two-circles mark, **Touching it in the image**, shows the colors that share an edge with it (for a blur tone, the regions it sits between). You can also click the image to pick any color as the target. While a target is chosen, the image previews the merge, with a small before/after close-up; nothing changes until you click **Merge into #…**, which is one Undo step. Escape or the close button discards it.

To merge several colors at once, choose **Merge several colors** and select them, or hold Ctrl (⌘ on a Mac) and click each one. Shift-click selects everything between two swatches. Then pick which of them to keep, and **Merge into #…** moves all the others there as one Undo step.

**Recolor…** opens **Edit color** for any new color. Use the RGBA picker or hex field, then Apply. Six-digit hex changes RGB while retaining the picker's current alpha; eight-digit hex explicitly includes alpha. Use the transparency control or an explicit alpha suffix when opacity matters.

![Opaque replacement recolors every exact match, alpha zero removes those pixels, and a merge moves one color's pixels into another without cutting holes.](35_swatch_operations.svg)

| Action                          | What changes                                                                                                                                                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apply an opaque color           | Replaces every exact RGB-and-alpha match throughout the image, including disconnected regions.                                                                                                                                                        |
| Apply fully transparent alpha   | Removes exact matching pixels from the visible image and printable silhouette. Matching subject pixels disappear too.                                                                                                                                 |
| Apply to the transparent swatch | Replaces all fully transparent pixels, potentially adding a background or filling holes.                                                                                                                                                              |
| Merge into another color        | Moves only that color's pixels to the target's exact color and alpha. Nothing is requantized, at any color count: other colors, including partly transparent ones, stay exactly as they were. Merging into the transparent swatch removes the pixels. |
| Close / Escape                  | Discards the uncommitted edit.                                                                                                                                                                                                                        |

Recolor and merge change every exact match in the whole image. Use [Fill or Eraser](loading-images#touch-up-pixels) for a local change.

Manual swap instructions are disabled above 64 nontransparent colors. A smaller palette can simplify the stack even below that limit, but fewer targets do not automatically mean fewer Auto-paint filament changes.

### Closest filaments

Click an opaque swatch and choose **Closest filaments…** to list the ten reference filaments nearest to that color by ΔE (CIEDE2000), closest first. Semi-transparent and transparent colors don't offer it. The **Brand** and **Material** menus narrow the list. The reference colors are the enabled colors of the supplier palettes you downloaded, so download the brands you can buy first.

Click a suggestion to choose it for that color, and click it again to clear it. You can choose filaments for several colors; **Chosen filaments** lists them, and the image previews all of them live. **Apply** replaces every fully opaque pixel of each chosen color with its filament color at full resolution, as one Undo step; semi-transparent pixels of the same RGB stay as they are. While a touch-up or edge tool is open, the preview is hidden and **Apply** waits until you close the tool. **Clear** discards the choices, and so does any other change to the image. **Save as palette** saves the chosen filament colors, with their brand and color names, as a custom palette; filaments with the same hex color are saved once. Your checked palettes and color count stay as they are, so check the new palette in the **Palette** list when you want to use it.

Reference colors are approximate sRGB swatches from brand color charts, not calibrated print predictions. The screen, layer thickness and the colors underneath all change how a printed filament looks. Use the suggestions to shortlist spools, then check a printed sample. For colors predicted from your own measured filaments, use [Auto-paint](auto-paint).

## Live brightness thresholds

In the **Tools** card below **Image colors**, open **Color thresholds** to map image brightness to 2–64 colors. When the image already has 8 or fewer colors, the editor starts with those colors from darkest to brightest. Images that are not reduced yet start with black, gray and white.

Drag the two-tone triangles, move a focused triangle with the arrow keys, or enter boundary values from 1 to 255. A pixel exactly on a boundary uses the brighter band. Set each color with its swatch or hex field, or choose a palette under **Saved / brand palettes** to use its colors from darkest to brightest. Raising **Number of colors** keeps your colors and blends new ones between them. Lowering it keeps the brightest color and drops colors from just below it. Changing the count, or choosing a palette with a different number of colors, spaces the boundaries evenly again. A typed count applies when you press Enter or leave the field; the field's arrows apply at once. **Space thresholds evenly** resets the boundaries, and each time the editor opens they start evenly spaced. The curve above the triangles shows how much of the image has each brightness. Click a dip in it to move the nearest triangle there.

The bounded preview updates while you move a triangle. **Show original** compares the adjusted source before band mapping. **Apply thresholds** commits the full-resolution result, keeps transparent and partially transparent pixels, and creates an undo step. It bakes in any live adjustments and resets their sliders, as **Apply** in the adjustments panel does. **Cancel** or Escape discards the draft and stops any pending Apply.

Next: [Dedithering and cleanup](dedithering-cleanup).
