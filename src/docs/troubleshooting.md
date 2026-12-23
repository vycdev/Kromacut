---
title: Troubleshooting
slug: troubleshooting
order: 90
description: Common issues and what to try first.
---

# Troubleshooting

Start here when a result looks wrong or a control is disabled.

## Auto-paint is slow on a small photo

A small unquantized photo can contain thousands of distinct colors, each scored for many candidate stacks. Use **2D → Reduce colors → Apply** (start with 16–32), turn repeats off, or choose **Fast / Compact**. At 1,024 or more target colors, Enhanced matching shows guidance and waits for **Run Auto-paint**. Use **Cancel Auto-paint** during the search to stop it; restart with **Run Auto-paint** or change settings. The percentage is not a time estimate. **Keep shading** groups similar colors and starts without waiting. See [Auto-paint](auto-paint).

## An image will not open

**Couldn't open image** means the file could not be read in full, usually because it is damaged or only partly downloaded. Your current image is kept. Kromacut refuses a damaged PNG in every browser and in the desktop app, even if another viewer shows part of it or a blank image. Download or export the file again, then import the new copy. See [Loading images](loading-images). HEIC photos from iPhones, TIFF, PSD and similar formats open only where the browser can decode them; otherwise the error names the format, so save the file as PNG or JPEG. Projects, filament profiles and palettes open with their own **Open project** and **Import** buttons.

## An image is too large to open

Resize the file in an image editor before importing it again. The error shows the image dimensions and a conservative resize target for your device. Your current image and undo history are kept. A long, thin image can fit when the browser supports its dimensions; total pixel count matters too. See [Loading images](loading-images).

## a link shows page not found

The address may contain a typo or point to a page that no longer exists. Use **Open Kromacut** to reach the tool, **Go to homepage** to visit the landing page, or **Browse documentation** to find the current guide. An unknown documentation address is not automatically replaced with another guide.

## Build 3D model does not update the preview

3D settings are not applied until you click **Build 3D model**. Change the settings you want, then build again.

## Swap instructions are disabled

In Manual mode, images with more than 64 colors disable swap instructions. Go back to **2D**, use **Reduce colors**, and reduce the image to 64 colors or fewer. Flat Paint intentionally has no manual swap sequence because each printed layer can contain several filaments.

## The model is too tall

Try these in order:

1. In Auto-paint, set **Max height** lower and watch for compressed transition zones.
2. In Manual mode, check the image color count. Many colors create many stacked slices, so the model naturally becomes taller.
3. Reduce colors in **2D** if you do not need every color as a separate printed layer.
4. In Manual mode, reduce one or more color slice heights.
5. Confirm **Layer height** and **First layer** match your actual slicer settings.

## The model is too large in X or Y

Lower **Pixel size** to make the model smaller. Crop the image first if there is unused border or background.

## The image has speckles or tiny islands

Use **Dedither** after reducing colors. If the image still has too many isolated pixels, try fewer colors or a different quantization algorithm.

## Auto-paint looks inaccurate

Common causes:

- Filament hiding distances are estimates instead of calibrated values.
- The filament set does not cover the image colors well.
- **Max height** is compressing transition zones too much.
- The optimizer needs **Enhanced color matching** enabled.
- The important subject is in the center or edges but **Region priority** is set to **Uniform**.
- The important subject covers little of the image. [Mark it](loading-images#mark-the-important-area) so its colors count more.

Calibrate your filaments and open **Results** for clues: the **Colors** list shows which colors miss, and **Next step** says what to print or add.

Check the **Appearance model** row separately. A high summary score does not guarantee physical accuracy. **Estimated only** or zero active matrix recipes means the current result has no applicable matrix measurements. Saving a calibrated profile does not make its evidence compatible with every layer height or changed filament set. See [Calibration workflows](calibration-workflows).

## a toggle turned another toggle off

**Flat Paint** and **Multi-head mode** turn each other off, as do **Multi-head mode** and **Per-region stacks**. Turning off **Enhanced color matching** also hides **Detail**; turning it back on before you reload brings your choice back. **Smooth meshing** and **Flat Paint** can be used together; rebuild after changing either setting. See [Flat Paint](flat-paint) and [Auto-paint](auto-paint).

## Color separation cannot find a result

The **Unique-match limit** is a hard predicted color-error limit. With **Require a unique match for every color** enabled, one unmatched color rejects the result. Consider reducing the 2D palette, adding a useful filament, allowing more transition height or repeats, or relaxing the limit. Turn strict matching off only if dropping distinct colors and merging their regions is acceptable. A previously built preview can remain on screen after rejection; it is not a successful build of the rejected settings.

## My adjustments disappear in 3D or in a download

Click **Apply** in Adjustments to bake the live look into the source image before quantizing, building or downloading. The adjustment preview and the source are separate. See [Image adjustments](image-adjustments).

## Merging a color did not remove its pixels

**Merge into…** moves a color's pixels to another color. It is not an eraser unless the target is the transparent swatch. For a cutout, merge into the transparent swatch, set the color's transparency to zero with **Recolor…**, or use the Eraser tool. Quantizing can make partly transparent pixels opaque, so inspect the silhouette again afterward.

## Collect an Auto-paint diagnostic trace

For a result that needs deeper investigation in the desktop app, enable **Record Auto-paint diagnostics** in **Settings**, run a new Auto-paint calculation, and use **Open folder** to locate the resulting `.jsonl` trace. Enable recording before the calculation starts. Building a mesh from an already-computed result does not record that earlier calculation. See [Desktop Auto-paint diagnostics](settings-and-controls#desktop-auto-paint-diagnostics) before sharing a trace.

## The 3D build is slow

Large images, many colors, many layers, and smooth meshing all increase build time. Try:

- Cropping the image.
- Reducing color count.
- Selecting **None** for **Smooth meshing**.
- Downsampling the image with **Resize image**. Merely lowering Pixel size makes the same mesh smaller, not simpler.
- Simplifying Auto-paint options.

## Exported file opens with unexpected colors

For 3MF, review material or filament assignments in your slicer. Kromacut preserves color information where possible, but slicers can map colors to extruders differently.

For STL, no filament color assignments are carried in the file. Use the **Print instructions** for filament swaps.

Auto-paint's **Blended colors** view shows estimated blends; slicers normally show physical filament colors. Toggle Kromacut to **Filament colors** for the assignment check, then inspect the actual spool mapping. Neither view is proof of the final printed color.

## The slicer does not open

**Open in slicer** is only available in the desktop app. In a browser, use **Download 3MF** and open the file in your slicer.

If Kromacut reports that it could not open the 3MF, use **Download 3MF** to save the file and open it from your slicer. On Linux and Windows, the same error appears when a chosen slicer closes with an error right after starting, for example a Flatpak slicer that cannot start; start the slicer on its own to see why. If the file opens in a 3D viewer or another app, it was probably opened with **System default**. Use **Change** in **Settings** to select your slicer itself; once a choice is saved, **Choose slicer** in the download menu can change it too. If a saved slicer was moved or uninstalled, Kromacut asks you to choose again. See [Saving and cancelling](generating-exporting-output#saving-and-cancelling).

## Multi-head built a single-head model

A notice saying that a normal single-head model was built means that multi-head analysis did not finish or found no layout that improves the normal stack enough. **Print instructions** then show the normal start color and swap plan instead of a Head schedule, and the exported file has no head assignments or pauses, so set up the color swaps in your slicer as for any single-head print. Try different filaments, a different head count, or another search depth, then click **Build 3D model** again. If analysis did not finish, try fewer heads first. See [Multi-head printing](multi-head-printing#fallback-and-rebuilding).

## Crop or image edits went too far

Use **Undo**. Redo is available if you undo too far. Undo does not go back past loading a new image or the sample, because that starts a new project; to get earlier work back, open the `.kproj` project you saved.

## The app crashed or reloaded

If Kromacut shows **Something went wrong**, click **Reload**. If a build or export says **Not enough memory**, close other tabs, or resize the image or reduce its colors, then try again. Open Kromacut again in the same browser or desktop app. The last working image comes back with up to 30 Undo and 30 Redo steps, its project's name and its adjustments; an opened project also keeps its settings. Crop selections, text drafts, results kept to compare and 3D builds do not come back, so build the model again. Nothing is restored after **Remove image**, in a private window that discards site data, or after clearing app or browser data. See [Undo, download, and clear](loading-images#undo-download-and-clear).

Next: [FAQ](faq).
