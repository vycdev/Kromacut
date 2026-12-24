---
title: 3D mode
slug: 3d-mode
order: 60
description: Physical dimensions, manual color stacks, meshing, and preview controls.
---

# 3D mode

3D mode turns image colors into physical layers. Prepare the image in 2D, choose dimensions and a print method, then click **Build 3D model**. Changing a setting does not rebuild the displayed model automatically.

Use **Auto-paint** to predict blends from your real filaments and find a stack for the image. Use **Manual** to choose color order and thickness yourself. On a fresh start 3D opens on **Auto-paint**; after that, Kromacut remembers whichever you last used. Neither method operates the printer: export the model and check it in your slicer.

## 3D print settings

The card shows **Pixel size** and **Line width**, then **Layer height** and **First layer**, in a two-by-two grid with each unit inside its field. In a narrow sidebar the fields stack in one column. Hover or tap the ⓘ next to **Smooth meshing** for a short explanation of what it does.

| Control                  | Effect on the model                                                                                                 | What to check                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Pixel size**     | Millimetres per image pixel in both horizontal directions.                                                | The **Model** line below the fields estimates physical width, height, and depth before building.                    |
| **Layer height**   | The regular vertical step used for heights and swaps.                                                     | Match the slicer. Smaller layers give finer height choices, not narrower extrusion lines.                           |
| **First layer**    | The first step above the plate.                                                                           | Match this separately. The first color must be at least the greater of regular and first-layer heights.             |
| **Line width**     | The extrusion width used for Auto-paint's printable-detail checks and height dithering.                   | Match your slicer's intended line width, not nozzle diameter or Pixel size. It does not change the printer profile. |
| **Smooth meshing**       | Changes pixel-stepped boundaries to smoothed connected contours.                                                    | Changes exported geometry, not just lighting. It does not add image detail or iron the surface.                     |
| **Filament swaps** | How the printer changes filament. **By hand** makes the 3MF pause at every swap. | Changes the 3MF, not the model, so no rebuild is needed. See [Pauses for swaps by hand](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Reset**          | Restores 0.1 mm/pixel, 0.12 mm regular layers, 0.2 mm first layer, 0.42 mm line width, and smoothing off. | Also resets manual thicknesses to minimums, preserving current color order. Filament swaps returns to **Automatic**. |

### Pixel size is not nozzle size

A 1,000-pixel-wide image at **0.1 mm/pixel** produces a model about **100 mm** wide. At **0.2 mm/pixel**, it becomes about **200 mm** wide with exactly the same image pixels. Transparent outer margins are excluded from model bounds.

![The same image grid becomes physically larger when pixel size increases; image resizing instead changes pixel count.](10_physical_size.svg)

_Schematic. XY size, image resolution, and extrusion width are separate controls._

To keep a 100 mm width with 2,000 image pixels, use **0.05 mm/pixel**. More pixels can describe finer edges, but the printer still has an extrusion-width limit. Set **Line width** in **3D print settings**, then use Auto-paint's [printable-detail preview](auto-paint#printable-detail) to inspect that limitation.

Increasing pixel size does not reduce pixel count or make the mesh inherently cheaper to generate. For a lighter build, resize or crop in [2D mode](loading-images), or simplify its palette.

### Effective line width

Copy the slicer's intended extrusion width into **Line width**. It accepts 0.1 to 2 mm. Resetting **3D print settings** restores it to 0.42 mm along with the section's other defaults. Editing this field does not change the printer profile.

Auto-paint uses this width for its width-warning preview, optional isolated-color-speck cleanup, and height-dither block size. The controls for inspecting warnings or omitting isolated specks remain in [Auto-paint](auto-paint#printable-detail). Warnings do not mean that a feature will be removed or cannot print.

### Layer heights and valid boundaries

With a **0.20 mm first layer** and **0.08 mm regular layers**, layer tops are at 0.20, 0.28, 0.36, and 0.44 mm. They are not 0.08, 0.16, 0.24, and 0.32 mm. Kromacut reconciles color thicknesses to this grid.

If **First layer** is thinner than **Layer height**, Kromacut uses one regular layer as the first layer instead, and a note under the fields says so. With a 0.10 mm first layer and 0.30 mm regular layers, layer tops are at 0.30, 0.60, and 0.90 mm. The model, the print instructions, and the slicer settings in the 3MF all use this first layer, so every color change starts on a slicer layer. For an STL, set your slicer's first layer to the same value.

Changing **Layer height** resets manual thicknesses to the new regular step, then applies the first-color minimum. Changing **First layer** resets the first color to its new minimum. Set these before tuning sliders and recheck the plan if they change.

The fields accept broad application ranges: 0.01–10 mm/pixel for Pixel size, 0.01–10 mm for Layer height, and 0–10 mm for First layer. These are input limits, not recommended printer settings; the first color is still reconciled to its physical minimum. Use values your nozzle, material, and slicer support. A finer height changes Auto-paint's available recipes; it does not automatically make existing calibration compatible.

### Print profiles

A **print profile** saves your slicer settings once and writes them into every 3MF. Without one, the slicer opens the file with a generic **Kromacut** printer and factory defaults instead of your usual settings.

1. In your slicer, set up any project with your usual printer and process, and save it as a 3MF.
2. In **3D print settings**, click **Save** beside **No print profile**.
3. Click **Read from slicer project** and choose that file. Name the profile and save it.

The 3MF then opens with your own printer and process presets, and only the settings filled in here change. Every setting is optional: an empty one shows **From slicer** and keeps your preset's value. New profiles start with 1 wall loop and 100% infill, which keep color layers solid. Filaments without a slicer preset of their own use the first filament's preset from that project.

This works in Bambu Studio, OrcaSlicer and Snapmaker Orca, when the presets are installed in the slicer that opens the file. Bambu Studio skips a profile that names no presets. STL files, calibration prints and PrusaSlicer don't use print profiles.

Choosing a profile also sets **Layer height**, **First layer** and **Line width** where the profile has them. You can still edit them; **Save** keeps the change in the profile. The **⋯** menu edits, duplicates and deletes profiles, and shares them as `.kprint` files. A project keeps the profile it was saved with.

A profile can also have your **Print bed**, read from the same file or typed in. The 3D preview draws it around the print and says when the print is too big for it, even turned by 90°. Downloads don't change.

## Manual mode

**Color slice heights** lists nontransparent **Image colors**. Each row has a drag handle, color swatch, thickness slider, and the thickness in layers and millimetres. That value is the color run's thickness, not its absolute top height. One run can span several slicer layers.

![Three manual runs form cumulative heights; increasing a lower run raises every later surface.](11_manual_layers.svg)

_Schematic cross-section. A later-color surface contains earlier runs beneath it._

For example, set black to **0.20 mm**, red to **0.16 mm**, and white to **0.08 mm**, with 0.08 mm regular layers. Black regions stop at 0.20 mm, red at 0.36 mm, and white at 0.44 mm. Red begins on slicer layer 2; white begins on layer 4. Confirm the generated instructions and the slicer's interpretation before printing.

### Reorder colors

Drag rows top to bottom in printing order. The top row starts on the plate. Later rows print on earlier ones only where the image needs them, forming stepped relief. Moving a color changes its backing material, surface height, and swap sequence. A row moved into first place is raised to the first-layer minimum when needed. The sort button puts all colors dark to light, light to dark, or most used first, and keeps each color's number of layers.

Manual preview and export use image colors, not the Auto-paint HD model. Thin red over black can print darker than its swatch even when the manual preview looks red. Choose materials and thicknesses accordingly.

### Adjust and reset thicknesses

Drag a slider and release to commit. Or click the height and type one: it snaps to whole layers. Later runs step by **Layer height**. The first starts at its minimum and adds regular steps. Increasing a lower run raises all later surfaces and moves their swaps, not just regions where the lower color remains visible. **Layers per color** at the top gives every color the same number of layers.

The **Color slice heights** reset sorts dark to light by luminance and assigns minimum thicknesses. It differs from resetting **3D print settings**, which also changes physical print parameters but preserves order.

Manual controls and swap instructions support **64 colors**. Reduce larger palettes in 2D. Fully transparent pixels create no material, not white backing. Disconnected opaque islands remain separate pieces unless the image connects them.

## Smooth meshing

Choose a smoothing strength for the physical model. The selected strength applies to the 3D preview, STL, and 3MF when you click **Build 3D model**.

| Strength | Use it for |
| --- | --- |
| **None** | Pixel art, exact square-grid edges, or the fastest generation. Matches the previous disabled setting. |
| **Minimal** | A light cleanup of jagged corners while retaining more pixel detail. |
| **Medium** | The familiar result from the previous enabled setting. |
| **Aggressive** | Stronger smoothing along curved or diagonal outlines, including remaining stair steps. Keeps the same bounded movement as Medium. |

All smoothing presets keep boundary movement below half a source pixel and preserve welded caps and walls. Smoothing changes exported geometry; it does not add image detail or repair unprintably small features. Rebuild and inspect the slicer preview after changing the strength. Existing saved on/off settings load as Medium/None.

![Pixel-stepped and smoothed diagonal contours compared against the same source grid.](12_smooth_boundaries.svg)

_Schematic contour comparison, not a slicer simulation._

Use it for curved or diagonal outlines that look too stair-stepped. Leave it off for deliberate pixel art or exact grid edges. Neither choice repairs unprintably small details or invents missing source resolution.

Smooth meshing also works with [Flat Paint](flat-paint). Both orientations keep a flat slab and shared color boundaries; choose a strength and rebuild to apply it.

## Auto-paint

Auto-paint accepts real filament colors and **Hiding distance (HD)**, predicts blends, and maps image colors onto printable heights. Read [Auto-paint controls](auto-paint) for every filament, matching, detail, and confidence control.

The card groups its settings under **Filaments**, **Size**, **Color matching**, **Print method**, and **Optimizer**. **Base layer** and **Hidden material** sit together above **Optimizer**. Hover over or tap the ⓘ next to a setting for a short explanation. **Learn more** in it opens the matching guide section.

## Calibrating filament hiding distance

**Calibrate** below the filament list opens **Hiding distance**, **Palette Proof**, and **Stack Matrix**. Follow [Calibration workflows](calibration-workflows) for printing and recording results, or [Calibration theory](calibration-theory) for the optical model.

## Filament profiles

Profiles store named filament sets and compatible evidence. Unsaved edits are not automatically written back to the selected profile. See [Filaments and profiles](auto-paint#filament-profiles) and [profile files](settings-and-controls#filament-profile-files).

### Community profiles

**Import → Community profiles…** downloads filament profiles shared by other users, such as **Snapmaker U1 · SnapSpeed PLA** with measured stacks at 0.08 mm. See [Community profiles](auto-paint#community-profiles).

## Max height

The cap shortens Auto-paint transitions on valid layer boundaries but cannot remove the opaque foundation unless a **Base layer** is set. Read [Max height](auto-paint#max-height), including the Flat Paint carrier caveat.

## Printable detail

Set **Line width** in **3D print settings**, then use **Preview** in Auto-paint to inspect thin source-color regions. **Omit isolated color specks** optionally replaces colors used only in tiny enclosed specks, while preserving thin lines and connected detail. Warnings and actual omitted-pixel counts are shown separately. See [Printable detail](auto-paint#printable-detail).

## Enhanced color matching

Search material orders with repeats, and choose under **Detail** how shading is handled: **Keep shading**, **Closest colors**, **Dithering**, or **Color separation**. See [Enhanced color matching](auto-paint#enhanced-color-matching).

## Flat Paint

Make a multi-material slab instead of stepped relief, either face-down with a clear carrier or carrier-free face-up. Read [Flat Paint](flat-paint) before exporting because viewing direction and object assignments matter.

## Optimizer settings

**Algorithm**, **Region priority**, **Important area**, **Transition detail**, and **Seed** tune matching, not printer speed. See [Optimizer settings](auto-paint#optimizer-settings).

## Transition zones and confidence

After Auto-paint computes, switch the right pane between **3D model** and **Results**. A small **Outdated** chip marks a model that no longer matches the settings and names what changed; it never blocks the model. Zones describe physical runs; confidence describes evidence and modeling limitations, not measured print accuracy. See [Results view](auto-paint#results-view) and [Reading the result](auto-paint#transition-zones-and-confidence).

## Palette Proof

Compare a printed coupon against selected image colors and record which candidates match. See [Calibration workflows](calibration-workflows#palette-proof-compare-artwork-colors).

## Stack Matrix

Photograph a saved recipe board, verify alignment, and save measured colors for compatible stacks. See [Calibration workflows](calibration-workflows#stack-matrix-photograph-known-recipes).

## Preview controls

Drag with the primary mouse button to orbit, use the wheel to zoom, and drag with the secondary button to pan. Camera movement never changes physical dimensions. The grid under the model has 10 mm squares for prints up to 400 mm. A small picture of your 2D image sits beside the model; close it with its **✕**, and bring it back from the same corner. Rest the mouse on the print to see the layer, height and filament there.

**Tilted**, **Top**, **Front** and **Bottom** jump to a view. **Bottom** shows the artwork of a face-down Flat Paint print. Dragging sideways turns the print on its bed. **Fit model in view** fits the view you chose last. The width and depth are written along the print’s edges. **Full screen** hides the settings; press Escape to bring them back. Click the small picture to see the 2D image large over the model. Double-click a spot on the model to center it and move closer; double-click beside the model to fit it again.

The camera stays just outside the model in both projections. Orthographic zoom is limited so switching to Perspective also keeps the camera outside.

| Toolbar control    | Use it for                                                               | Effect on the print                                                               |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Color accurate** | Compare selected swatches without scene lighting or filmic tone mapping. | Preview only. Still depends on the model and display; not calibration validation. |
| **Shaded**         | Inspect lit relief and shape.                                            | Preview only; lighting changes apparent color.                                    |
| **Transparent**    | See overlapping layers.                                                  | Preview only; does not make filament transparent.                                 |
| **Wireframe**      | Inspect layer-colored feature edges.                                     | Preview only; not extrusion toolpaths.                                            |
| **Height**         | See a low relief more clearly, in the view menu.                         | Preview only. Exports keep the true height.                                       |
| **Preview colors** | Switch between Auto-paint’s simulated **Blended colors** and the physical **Filament colors**. | Preview only. Exports keep real material assignments.                             |
| **Camera toggle**  | Perspective depth versus orthographic alignment without foreshortening.  | Preview only. Viewing angle and zoom carry over between modes.                    |
| **Undo / Redo**    | Step through shared image-edit history.                                  | Not an undo stack for 3D fields or filament edits. Rebuild after an image change. |
| **Save a picture** | Download the model as you see it as a PNG with a transparent background, cut to its size. You can keep the background, add the bed and the sizes, or double the resolution. | None. |
| **Download**       | Export the built STL or 3MF.                                             | Uses the last built model, not unapplied sidebar settings.                        |

View mode and the **Blended colors** / **Filament colors** choice are remembered. **Preview colors** appears only for a built Auto-paint model.

## Layer preview

Drag the bottom bar's lower and upper handles to isolate a height range. Positions snap to the layer grid. Hover over material segments for start or swap information. **Play layers** stacks the print one layer at a time, and the bar names the current layer and its filament. The numbers under the bar are the layers where the filament changes. The arrows beside Play move one layer. The number after them is the play speed: 1×, 2× or 4×. **Show one layer at a time**, at the end of the bar, hides every other layer; Play, the arrows and the handles then move through them.

Focus either handle and use the arrow keys to move one printed layer at a time. Shift+arrow or Page Up/Down moves ten layers; Home/End moves to a range limit. The handles cannot cross.

![Cutoff handles hide layers for inspection but the export still contains the complete model.](19_preview_only.svg)

_Schematic. Hiding a layer on screen never deletes it from the export._

Flat Paint has a plain track because several materials can occupy one printed layer. Orbit underneath the default face-down layout to see its artwork.

A failed Auto-paint calculation can leave the previous successful build visible. Do not treat it as proof the new settings worked. Print instructions use the built snapshot when one exists. Resolve the error, build again, then inspect and export.

Next: [Auto-paint controls](auto-paint), [Flat Paint](flat-paint), or [Generating and exporting output](generating-exporting-output).
