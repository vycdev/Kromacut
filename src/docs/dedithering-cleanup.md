---
title: Dedithering And Cleanup
slug: dedithering-cleanup
order: 50
description: Exact-color neighborhood cleanup, with its effects on speckles, edges, transparency, and printable islands.
---

# Dedithering And Cleanup

**Dedither** replaces locally unsupported pixels with neighboring colors. It is a separate image-cleanup pass, not a quantization algorithm or a simulation of what your nozzle can print.

Use it on repeated-color dither patterns or a reduced image with isolated speckles. It can work before quantization when the source already contains such patterns, or afterward on reduced regions. It is not a photographic noise-reduction filter: neighboring photo pixels often have slightly different exact colors.

## How A Pixel Is Chosen

![Eight surrounding pixels vote by exact color. Weight sets the matching neighbors needed to keep the center; repeated passes use each preceding result.](36_dedither_neighbors.svg)

Each pixel checks its eight immediate neighbors, including diagonals. If enough match its **exact RGB and alpha**, it stays. Otherwise, it adopts the most frequent different neighboring color. Ties are broken by a fixed pattern based on each pixel's position, so the same image and settings always produce the same result.

Only existing neighboring colors, including transparent pixels, are used. They are not averaged into a new shade.

## Weight

**Weight** is the matching-neighbor count needed to keep the original pixel. Range **1 to 9**; default **4**.

| Example                              | Result                                                       |
| ------------------------------------ | ------------------------------------------------------------ |
| No matching neighbors                | Changes if another neighbor color exists, even at Weight 1.  |
| Three matching neighbors             | Stays at Weight 3; eligible for replacement at Weight 4.     |
| Center and all eight neighbors match | Stays even at Weight 9 because no different neighbor exists. |

Lower values tend to preserve details; higher values make more pixels eligible for replacement. With only eight neighbors, Weight 9 cannot meet the keep threshold. It is an aggressive boundary setting, not a larger radius. Border pixels also have fewer neighbors available.

## Passes

**Passes** repeats cleanup from **1 to 10** times, default **1**. Each pass reads the complete preceding result. Extra passes may remove stubborn speckles, but also move edges, break narrow connections, or remove small text.

Per-field reset arrows restore Weight 4 or Passes 1. The panel reset restores both. None restores the earlier image; use Undo for that.

## Apply And Inspect

1. **Apply** any active adjustments first. Dedither reads the adjusted view, and baking first avoids leaving live adjustments active over the cleaned result.
2. Start with one pass. Weight defaults to 4; try lower values when fine features matter.
3. Click **Apply**, then inspect outlines, lettering, and transparent edges at high zoom.
4. Undo before comparing another setting on the same starting image.

Repeated Apply clicks continue cleaning the already-cleaned image. They are not independent comparisons with the original.

## Clean Up Colors

The **Image colors** card has a **Clean up colors** row under the swatches. Both actions work on the current reduced image, so use them after **Quantization Settings** → **Apply**. They need 256 colors or fewer, and each one is a single **Undo** step. Unlike Dedither, they run after quantization.

- **Clean edges** snaps blur and anti-aliasing tones to the region or line they belong to, so an outline becomes one continuous tone instead of a ramp of in-between colors. It only uses colors that are already in the image, and the same image always gives the same result. The note under the buttons shows how many colors are left, split into region colors and line colors.
- **Merge small colors…** opens a helper that merges every color covering less than the chosen share of the image (default **0.5%**) into its closest remaining color. Before you merge, it shows how many colors are under the threshold and how many will be left. The share counts only opaque pixels; transparent areas don't count.

With **Keep thin lines** on (the default), colors that form thin lines stay even when they are small, so outlines and strands survive. A small color with nothing similar in the image, such as a small eye or highlight, stays too. Turn Keep thin lines off to merge line tones as well.

Check outlines at high zoom afterward. Clean edges moves each blended pixel to one side of its edge, so thick outlines can get slightly bolder and tiny details between two colors can change. Use Undo to compare.

## Effect On The Print

Removing isolated off-color pixels can eliminate tiny color islands, but also remove wanted details. Alpha participates in the vote, so Dedither can expand or shrink the silhouette and open or close holes.

It works in **image pixels**, not millimeters. A three-pixel detail at 0.1 mm/pixel spans 0.3 mm before later meshing or slicer decisions. Dedither has no nozzle-diameter input. Use the [3D printable-detail controls](3d-mode) and slicer preview to check physical features.

## Dedither Versus Height Dithering

| Tool             | Where            | What changes                                                                     |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Dedither         | 2D               | Exact-color regions and potentially the transparent outline of the source image. |
| Height dithering | Auto-paint in 3D | The generated surface-height pattern used to approximate target colors.          |

Using one does not enable the other. Leave Dedither unapplied when preserving intentional pixel art or stippling.

Next: [3D mode](3d-mode).
