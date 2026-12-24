---
title: Quick start
slug: quick-start
order: 20
description: A practical first run from image to export.
---

# Quick start

This guide walks through a typical project from image loading to export.

## Load or import an image

When no image is loaded, the 2D preview shows a drop zone. Drag an image onto it or click **Choose image**. To explore first, click **Try a sample** to load the Kromacut logo. Later, the **Choose file** button in the preview toolbar starts a new project with another image. If the current image or its undo history has unsaved changes, Kromacut first asks whether to **Save project…**, **Don't save**, or **Cancel**.

After loading, use the mouse wheel to zoom and drag the preview to pan. If the image has transparency, a checker pattern shows behind it. The background button changes it to white, black or plain.

## Adjust the image

In **2D**, use **Adjustments** before reducing colors. Exposure, contrast, highlights, shadows, whites, blacks, saturation, vibrance, hue, temperature, tint, and clarity can all change which colors the palette tools find. A **Style** at the top, such as **Sepia**, repaints the whole image in one click.

Click **Apply** in the Adjustments panel to bake the current adjustments into the image before reducing colors, building 3D geometry, or downloading it. Live adjustments alone are a preview, not an updated source image. See [Image adjustments](image-adjustments) for before/after examples and reset behavior.

## Resize if needed

If the image is much larger than the detail you want to print, use **Resize image** to downscale it by percentage before reducing colors. This reduces the actual pixel dimensions, which can make the later 3D model faster to build and easier to size physically. Use the default **Smooth** method for photos before reducing colors; **Sharp** never adds a color, so it suits an image whose colors are already reduced.

## Reduce colors

In **Reduce colors**:

1. Leave **Palette** on **Auto** unless you already have a specific palette in mind.
2. Start with **Number of colors** set to **16**. Lower it for fewer source color regions, or raise it if the preview needs more detail. In Auto-paint, this count is not the number of spools or swaps.
3. Leave **Algorithm** on the default **K-means** option. It is the recommended starting algorithm for most images.
4. Click **Apply**.

Use the **Image colors** panel to inspect the result. Hover over a swatch to see where its color is used, or click one to merge it into a neighboring or similar color, such as a stray blur tone into the outline. **Recolor…** changes it to any color; use the Eraser or set alpha to zero (fully transparent) to remove pixels from the silhouette.

## Dedither or clean up

If color reduction leaves isolated speckles, use **Dedither** as a denoising pass. It is especially useful because individual stray pixels in the 2D image can become individual bits of geometry in the 3D model.

Start with the default **Strength** and **Passes**, then click **Apply**. Increase passes only when the image still has too many isolated pixels after one pass.

To check whether thin lines and small regions are wide enough to print, open the **Nozzle size preview**. **Merge narrow regions** there gives regions too narrow for the line width a neighboring color. See [Nozzle size preview](dedithering-cleanup#nozzle-size-preview).

## Enable 3D mode

Click **3D model**. Set the print basics first:

- **Pixel size** controls the physical width and depth of each image pixel.
- **Layer height** should match the slicer layer height you plan to use.
- **First layer** should match your slicer first-layer setting.
- **Smooth meshing** offers None, Minimal, Medium, and Aggressive strengths for model outlines; Medium preserves the original smoothing.

## Choose Auto-paint or Manual

On a fresh start, 3D opens on **Auto-paint**. Kromacut remembers whether you last used **Auto-paint** or **Manual**. Earlier versions saved **Manual** as soon as they opened, so if you have used Kromacut before, 3D may open on **Manual** until you choose **Auto-paint** once.

Use **Auto-paint** when you want Kromacut to plan the physical filament stack for you. Auto-paint starts from your real filaments instead of the reduced image swatches, then uses each filament's color and **Hiding distance (HD)** — the depth at which it hides what's beneath — to estimate how stacked layers will look.

Use **Manual** when you want direct control over the reduced image colors. Manual mode uses the swatches from **Image colors**: drag colors into the print order you want, then use each row slider to decide how much height that color contributes. This is a good choice when you already know the layer order you want or you are matching a small, simple palette.

For a first Auto-paint run:

1. Add the filaments you actually plan to print with. If the list is empty, you can download a community profile from it instead, then remove the colors you don't own. **Add filaments to build** at the top of the sidebar opens the same list. See [Community profiles](auto-paint#community-profiles).
2. Set each filament color as accurately as you can.
3. Set each filament's **HD**. Click the filament's status chip: **Estimate HD from color** is fine for experimenting, and **Convert from TD…** converts a conventional TD value (≈10× the HD); calibrated hiding distances usually give the best results.
4. Leave **Max height** on **Auto** at first.
5. Leave **Enhanced color matching** on with **Detail** set to **Keep shading**. Try **Closest colors** if exact colors matter more than shading, or **Color separation** for logos and lettering.

After Auto-paint computes a stack, check the transition zones and confidence details before exporting. Low confidence usually means the filament set is missing a useful color, the hiding distances need calibration, or the max height is too restrictive.

## Generate and export

Click **Build 3D model**. When the model appears, use the **Layer preview** slider to inspect how the print builds from bottom to top.

After a build, **Download 3MF** takes the place of **Build 3D model** until you change a setting. For an STL, open the download menu in the preview toolbar and choose **Download STL**. Then copy the **Print instructions** so you have the start color, swap layers, and recommended slicer settings.

In the desktop app, **Open in slicer** in the same menu exports the 3MF and opens it directly in your slicer. If you save a specific slicer rather than **System default**, the menu item shows its name, such as **Open in Bambu Studio**. See [Saving and cancelling](generating-exporting-output#saving-and-cancelling).

Next: [3D mode](3d-mode), [Auto-paint](auto-paint), or [Generating and exporting output](generating-exporting-output#before-you-export).
