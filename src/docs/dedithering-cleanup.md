---
title: Dedithering and cleanup
slug: dedithering-cleanup
order: 50
description: Dedither, color cleanup, and the nozzle size preview with narrow-region merging, and their effects on speckles, edges, transparency, and printable detail.
---

# Dedithering and cleanup

**Dedither** replaces locally unsupported pixels with neighboring colors. It is a separate image-cleanup pass, not a quantization algorithm or a simulation of what your nozzle can print.

Use it on repeated-color dither patterns or a reduced image with isolated speckles. It can work before quantization when the source already contains such patterns, or afterward on reduced regions. It is not a photographic noise-reduction filter: neighboring photo pixels often have slightly different exact colors.

## How a pixel is chosen

![Eight surrounding pixels vote by exact color. Strength sets the matching neighbors needed to keep the center; repeated passes use each preceding result.](36_dedither_neighbors.svg)

Each pixel checks its eight immediate neighbors, including diagonals. If enough match its **exact RGB and alpha**, it stays. Otherwise, it adopts the most frequent different neighboring color. Ties are broken by a fixed pattern based on each pixel's position, so the same image and settings always produce the same result.

Only existing neighboring colors, including transparent pixels, are used. They are not averaged into a new shade.

## Strength

**Strength** is the matching-neighbor count needed to keep the original pixel. Range **1 to 9**; default **4**.

| Example                              | Result                                                         |
| ------------------------------------ | -------------------------------------------------------------- |
| No matching neighbors                | Changes if another neighbor color exists, even at Strength 1.  |
| Three matching neighbors             | Stays at Strength 3; eligible for replacement at Strength 4.   |
| Center and all eight neighbors match | Stays even at Strength 9 because no different neighbor exists. |

Lower values tend to preserve details; higher values make more pixels eligible for replacement. With only eight neighbors, Strength 9 cannot meet the keep threshold. It is an aggressive boundary setting, not a larger radius. Border pixels also have fewer neighbors available.

## Passes

**Passes** repeats cleanup from **1 to 10** times, default **1**. Each pass reads the complete preceding result. Extra passes may remove stubborn speckles, but also move edges, break narrow connections, or remove small text.

Per-field reset arrows restore Strength 4 or Passes 1. The panel reset restores both. None restores the earlier image; use Undo for that.

## Apply and inspect

Dedither reads the adjusted image, then bakes any live adjustments in and resets their sliders, as **Apply** in Adjustments does.

1. Start with one pass. Strength defaults to 4; try lower values when fine features matter. The two pictures below the sliders show a zoomed piece of your image, before and after, and follow them.
2. Click **Apply**, then inspect outlines, lettering, and transparent edges at high zoom.
3. Undo before comparing another setting on the same starting image. Undo does not bring the sliders back, so click **Apply** in Adjustments first if you use any.

Repeated Apply clicks continue cleaning the already-cleaned image. They are not independent comparisons with the original.

## Clean up colors

The **Image colors** card has a **Clean up colors** row under the swatches. Both actions work on the current reduced image, so use them after **Reduce colors** → **Apply**. They need 256 colors or fewer, and each one is a single **Undo** step. Unlike Dedither, they run after quantization.

- **Clean edges** snaps blur and anti-aliasing tones to the region or line they belong to, so an outline becomes one continuous tone instead of a ramp of in-between colors. It only uses colors that are already in the image, and the same image always gives the same result. The note under the buttons shows how many colors are left, split into region colors and line colors.
- **Merge small colors…** opens a helper that merges every color covering less than the chosen share of the image (default **0.5%**) into its closest remaining color. Before you merge, it shows how many colors will be left, and the merge button how many merge. The ⓘ next to Keep thin lines says why a small color stays: nothing similar exists, it is a thin line, or it took in smaller colors and grew past the threshold. Escape closes the helper. The share counts only opaque pixels; transparent areas don't count.

With **Keep thin lines** on (the default), colors that form thin lines stay even when they are small, so outlines and strands survive. A small color with nothing similar in the image, such as a small eye or highlight, stays too. Turn Keep thin lines off to merge line tones as well.

Check outlines at high zoom afterward. Clean edges moves each blended pixel to one side of its edge, so thick outlines can get slightly bolder and tiny details between two colors can change. Use Undo to compare.

## Nozzle size preview

In 2D, open **Nozzle size preview** in the **Tools** card. It shows two previews of the image at its print size, side by side, starting with a **0.42 mm** and a **0.21 mm** line width. The starting size is the visible image width times **Pixel size** from [3D print settings](3d-mode). Previewing never changes the image, its Undo history or the print settings; only **Merge narrow regions** (below) edits the image. If the chosen [print profile](3d-mode#print-profiles) sets a line width, the first preview starts with that one.

It is a **geometric estimate**, not a sliced toolpath. It only looks at the image's color regions, the print size and the line width. Extrusion, walls, infill and color blending aren't modeled, so check the result in your slicer.

- **Estimated print** keeps the parts of each color region that are at least as wide as the line, then lets them grow back to fill the image. Regions narrower than the line take the color of a wider neighbor, and sharp corners round off. A color never jumps across a transparent gap, and narrow regions with no wider neighbor (pink in **Too narrow**) are shown faded. If nothing is wide enough, the preview says so instead of guessing.
- **Original** shows the image as it is now, for comparison.
- **Too narrow** dims everything that is wide enough and marks the rest. **Amber** regions sit next to a wider color that will likely take them over. **Pink** regions have no wider neighbor and may print thin, broken or not at all. The percentages count visible pixels, not the chance of a failed print.
- **Merged** shows the image as **Merge narrow regions** would leave it, with the chosen **Merge rule**.

Both previews share one print **Width** and **Height**, one view and one merge rule; width and height keep the image's aspect ratio. Each preview has its own **Line width**. **Use 3D print size** restores the starting size.

The size is measured from the visible part of the image. Transparent margins are left out, but faint semi-transparent edge pixels count. Large images are previewed at about one million square pixels so the preview stays responsive; lines thinner than a preview pixel are kept one preview pixel wide, so they still show up as too narrow. When a preview pixel is at least half as wide as the line, a note warns that the finest details may be missing.

### Merging narrow regions

**Merge narrow regions** edits the image so that regions too narrow for the line take a neighboring color. A region is a connected area of one exact color. It is too narrow when no spot inside it has room for the whole line, the same test as **Too narrow**. Click the preview whose line width you want to use, check its **Merged** view, then click **Merge narrow regions (… mm)** at the bottom of the dialog.

Pick a **Merge rule**:

- **Nearest color**: each narrow pixel takes the closest wider color it touches, measured through the narrow region. A thin line between two colors splits between them, much like **Estimated print**.
- **Most similar color**: each narrow region takes, as a whole, the touching wider color that looks most like it. On a tie, the color sharing the longest edge wins.

Only amber regions change. Pink regions touch no wider color and are left alone. Colors never cross a transparent gap, and transparency itself never changes. The merge runs once: a narrow region that only touches other narrow regions stays, even if its neighbor was merged, so running it again can merge a little more. The same image and settings always give the same result.

The merge works on every pixel of the image, with any live adjustments baked in, as **Apply** in the adjustments panel does. It is a single **Undo** step, and it waits until Quantize, Dedither or another image edit has finished. Large images are previewed at a reduced size, so the result can differ slightly from the **Merged** view. Images over 16.8 megapixels (4096 × 4096), transparent margins included, can't be merged: make them smaller with **Resize image** first, using the **Sharp** method if the colors are already reduced.

## Effect on the print

Removing isolated off-color pixels can eliminate tiny color islands, but also remove wanted details. Alpha participates in the vote, so Dedither can expand or shrink the silhouette and open or close holes.

It works in **image pixels**, not millimeters. A three-pixel detail at 0.1 mm/pixel spans 0.3 mm before later meshing or slicer decisions. Dedither has no nozzle-diameter input. Use the [Nozzle size preview](#nozzle-size-preview), the [3D printable-detail controls](3d-mode#printable-detail), and your slicer preview to check physical features.

## Dedither versus height dithering

| Tool             | Where            | What changes                                                                     |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Dedither         | 2D               | Exact-color regions and potentially the transparent outline of the source image. |
| Height dithering | Auto-paint in 3D | The generated surface-height pattern used to approximate target colors.          |

Using one does not enable the other. Leave Dedither unapplied when preserving intentional pixel art or stippling.

Next: [3D mode](3d-mode).
