---
title: Generating and exporting output
slug: generating-exporting-output
order: 70
description: Build the model, inspect it, export files, and copy print instructions.
---

# Generating and exporting output

The export workflow starts after your 2D image and 3D controls are ready.

![Prepare the image and settings, build a snapshot, inspect it, then export the complete stack. Changing a setting requires another build; trimming the preview does not trim the export.](40_build_export_snapshot.svg)

## Before you export

Check these items:

1. In 2D mode, reduce the image to a practical number of colors.
2. In **3D print settings**, choose the physical dimensions with **Pixel size**. Match **Layer height** and **First layer** to your slicer, and **Line width** to the planned extrusion width for Auto-paint's printable-detail checks and height dithering.
3. Choose **Manual** or **Auto-paint**.
4. Click **Build 3D model**.
5. Inspect the model and the **Layer preview**.

If Kromacut shows a **Performance warning**, the build may be slow because of image size, pixel count, layer count, or similar workload. You can continue with **Build anyway** or cancel and simplify the job.

## Build 3D model

Click **Build 3D model** whenever you want the preview and export geometry to reflect current 3D settings.

While building, Kromacut shows progress such as reading image color layers, mapping image colors, or building color layers. Export controls become useful again once the overlay disappears and the updated model is ready to inspect. **Cancel** on the progress card stops the build and brings the previous model back, unless it was too large to keep in memory. The browser tab shows the percentage too, and says **Ready** if you were in another window when the build finished.

Auto-paint calculating a new stack is not the same as building a new mesh. Export uses the last built model, and Print instructions stays tied to that build. After editing the image, changing a profile, saving calibration, or changing print settings, wait for the current calculation and build again before exporting. A previous preview can remain visible while new settings are being computed or rejected; its presence does not prove that the new settings succeeded.

## Choose STL or 3MF

Open the 3D download menu and choose:

| Format | Use it when                                                                                |
| ------ | ------------------------------------------------------------------------------------------ |
| STL    | You want a widely supported single-geometry model and will handle filament swaps manually. |
| 3MF    | You want color-aware output for slicers that can preserve multiple colored objects.        |

3MF export preserves physical filament colors in Auto-paint where possible. Still review slicer assignments before printing.

An Auto-paint preview may show dozens of blended colors made from only a few real spools. The 3MF assigns those real filaments to the physical layers, not one material per predicted blend. A slicer's ordinary filament-color view can therefore look different from Kromacut's **Blended colors** view without the material assignments being wrong. Compare against **Filament colors** when checking assignments.

STL does not carry filament colors or automatic spool assignments. Use the copied swap plan with the slicer's color-change controls. A 3MF is still a model, not ready-to-run G-code: choose your own printer, nozzle, filament profiles, temperatures and speeds, then slice it. A very detailed model, such as a large photo with many colors, can be too detailed for STL; download 3MF instead.

For **Flat Paint** models the download menu offers only 3MF: the model contains one object per physical filament and, in the default face-down layout, a transparent carrier object. The optional face-up layout omits that carrier. An uncolored single-geometry STL of either flat slab would be useless. Both orientations support every **Smooth meshing** strength. Rebuild after changing the strength to apply it to the preview and exported geometry.

Successful **Multi-head** builds also offer only 3MF, because STL can't carry their head assignments. A build that falls back to a normal single-head model still offers STL.

**Per-region stacks** relief builds also offer only 3MF, because each color has its own stack and the model contains one object per filament. A relief build that fell back to the shared filament sequence still offers STL.

When you export an image as a 3MF, Kromacut tries to save the edited 2D image with its reduced colors as a full-size lossless PNG at `Metadata/kromacut-source.png`. If the image cannot be read or embedded, you can still export the model without the PNG. A 3MF is a ZIP archive: open it with an archive tool, or copy it and rename the copy to end in `.zip`, to take the image out. A smaller copy of the image is the file's preview, so file browsers that show 3MF thumbnails and slicers such as Bambu Studio and Orca-based slicers can show the artwork instead of a blank model. A slicer that saves the project again may replace that preview with its own render and leave the PNG out, so keep the 3MF that Kromacut exported if you want the image.

## Print instructions

The **Print instructions** panel gives you:

- Recommended wall loops, infill, layer height, and first-layer height.
- **Start with color**.
- **Color swap plan** with layer numbers and approximate heights. After a build, tick each swap off as you print; the ticks clear when the plan changes. Click a swap to see the model up to that layer.
- A **Copy** button for the full plain-text plan.
- A **Base layer** box naming the base filament, when Auto-paint uses a [base layer](auto-paint#base-layer).
- A **Filler** box naming the filler filament, when Auto-paint uses a [filler](auto-paint#filler-for-hidden-material). In Flat Paint and Per-region stacks its 3MF object is named Filler, or it shares an object with a visible filament of the same kind. With the shared swap sequence there is no box: the swap plan includes the filler.
- A **Filament estimate** after a build: grams and meters per filament at 100% infill, for 1.75 mm PLA. Purging, filament changes and supports are not included.

Use the copied plan beside your slicer preview. The layer numbers depend on **Layer height** and **First layer**, so keep those values consistent. After a 3MF download, a short note lists the first steps, and **See instructions** opens this panel.

![A 0.10 mm first layer followed by 0.04 mm layers. A change before layer 4 sits at a 0.18 mm material boundary, while the new layer ends at 0.22 mm.](41_swap_layers.svg)

**Swap at layer N** means the new filament prints layer N. For example, with a 0.10 mm first layer and 0.04 mm regular layers, layers 1, 2 and 3 finish at 0.10, 0.14 and 0.18 mm. To start the next filament at layer 4, change it after layer 3, before extruding layer 4. That new layer finishes at 0.22 mm.

The approximate height in the plan needs care: the Manual path shows the new layer's top Z, while Auto-paint shows the material-change boundary. Use the layer number and inspect the actual sliced material transition, not just a matching-looking Z number. Slicers can label the selected layer and the insertion point differently.

In Flat Paint mode there is no manual swap plan. The panel instead summarizes the selected multi-material workflow: assign each 3MF object to its filament, then either use clear filament and flip the default face-down print or print the carrier-free layout face-up. Neither layout should be mirrored in the slicer.

A **Per-region stacks** relief has no swap plan either: export 3MF, assign each object to its filament (AMS or toolchanger required), and print it face-up without mirroring. Per-region stacks in Flat Paint follow the Flat Paint instructions above.

With **Multi-head mode**, a successful build shows a **Head schedule** instead of the start color and swap plan: load the listed filaments into their numbered heads before printing, leave **EMPTY** heads unused, and reload only the marked heads at each layer checkpoint. If the build fell back to a single-head model, the normal start color and swap plan appear instead. See [Multi-head printing](multi-head-printing#head-schedule-and-export).

## Pauses for swaps by hand

If your printer has one nozzle and no AMS or toolchanger, set **Filament swaps** in **3D print settings** to **By hand**. The 3MF then pauses at every swap listed in **Print instructions**, so you don't add pauses in the slicer. This covers Manual and normal Auto-paint models. Flat Paint, Per-region stacks and Multi-head models keep **Automatic**. STL files have no pauses.

1. Download the 3MF and open it as a project. If PrusaSlicer asks, keep **Open as project**.
2. Choose your own printer and filament. Bambu Studio and Orca-based slicers use that printer's pause command. PrusaSlicer uses its color change command, usually `M600`.
3. Set the first layer height from **Print instructions**. The regular layer height is saved with the model.
4. Slice, then check the stops on the layer slider in the preview.

Load the starting filament before printing, then the listed filament at each stop. The file has one filament, so the slicer can show the whole model in one color. If no stops appear, the printer profile has no pause command: add the one your printer supports, such as `M600` or `M25`.

## Recommended slicer setup

Kromacut recommends:

- Wall loops: `1`
- Infill: `100%`
- Layer height: the value shown in **Print instructions**
- First layer height: the value shown in **Print instructions**

A [print profile](3d-mode#print-profiles) writes your own values and your slicer's own presets into the 3MF.

Always inspect the slicer preview before printing. Heights are approximate, and slicers can display layer changes differently depending on first-layer settings.

Keep the export at **100% Z scale** and use a constant layer height matching the model. Changing Z scale or enabling variable layer height moves the physical transitions and invalidates the copied plan. If you need a different layer height, set it in Kromacut and rebuild. Changing XY scale also changes printable detail relative to the nozzle; set the intended size in Kromacut so its line-width check uses that size.

Review small islands, text, disconnected transparent cutouts, foundations and the purge/prime arrangement in the slicer. Smoothing contours cannot make every narrow stroke printable. The app does not calibrate your printer's flow, retraction, temperature or mechanical setup.

## Saving and cancelling

Desktop file exports open a **Save As** dialog. In a browser they use the browser's download settings, so whether you see a location prompt depends on the browser. Cancelling a file dialog does not send anything to the printer. During export, geometry writing and archive compression can take time; wait for saving to finish before closing the app.

In the desktop app, **Open in slicer** in the 3D download menu builds the same 3MF as **Download 3MF** and opens it in your slicer instead of showing **Save As**. The first time, Kromacut asks which app to use. It lists Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer, and UltiMaker Cura when they are installed in their usual locations, plus **System default**, your system's default app for `.3mf` files. Use **Browse** to choose a slicer that is installed somewhere else or is not listed. Turn on **Always use this slicer** to skip the question next time: the menu item then shows the slicer's name, and **Choose slicer** in the same menu changes or forgets it. **Settings** shows the saved slicer as well, even before a model is built: **Change** saves a different one without opening anything, and **Forget** makes Kromacut ask again. If the saved slicer has been moved or uninstalled, Kromacut asks again. With **System default**, make your slicer the default app for `.3mf` files first; otherwise the file may open in a 3D viewer. If the slicer cannot be started, or on Linux and Windows a chosen slicer closes with an error right after starting, Kromacut shows an error; use **Download 3MF** and open the saved file manually. Kromacut keeps this copy in its cache folder and may remove it after a day, so save the project in your slicer to keep it. In a browser, use **Download 3MF** and open the downloaded file in your slicer.

## Export tips

- Build the model after changing 3D settings.
- Do not rely only on the visible layer preview trim; export includes the full model.
- If the mesh is too heavy to build or slice, crop or downsample the source in 2D and reduce unnecessary color regions. Increasing **Pixel size** enlarges the same pixels; it does not reduce their number or simplify the mesh.
- If swap instructions are disabled because there are too many colors, return to [Reducing colors](reducing-colors#image-colors).

Next: [Settings and controls](settings-and-controls).
