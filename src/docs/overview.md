---
title: Overview
slug: overview
order: 10
description: What Kromacut does and how the main workflows fit together.
---

# Overview

Kromacut turns a flat image into a stacked, color-layered 3D print. The central idea is simple: the colors in your image become physical layers, and the order and height of those layers become the print plan.

Use Kromacut when you want a HueForge-style print, a color lithophane-style relief, or a layered display piece where filament swaps create the final image.

## Main workflow

Most projects follow the same path:

1. ![Photo of Mount Fuji above a lake](workflow-load.webp) [Load an image](loading-images)
2. ![The photo reduced to eight flat colors](workflow-reduce.webp) [Reduce colors](reducing-colors)
3. ![Trees with stray pixels on the left and smooth areas on the right](workflow-clean.webp) [Clean up](dedithering-cleanup)
4. ![The 3D model built up to layer 9 of 14 on the print bed](workflow-preview.webp) [Preview in 3D](3d-mode)
5. ![Finished Mount Fuji print in black, grays and white](workflow-export.webp) [Export](generating-exporting-output)

## Two ways to paint

Kromacut has two printing workflows in 3D mode.

| Workflow   | Use it when                                            | What you control                                                                                |
| ---------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Manual     | You want direct control over each image color.         | Color order, per-color slice heights, print settings, and swaps.                                |
| Auto-paint | You want Kromacut to plan the physical filament stack. | Filament colors, hiding distance values, max height, base layer, filler, and optimizer options. |

Manual mode starts from the image colors shown in the **Image colors** panel. Auto-paint starts from your real filaments and their **hiding distance (HD)** values, then generates printable layers for the image.

## What you see in the app

Use 2D to prepare the artwork and 3D to plan the physical layers. The guides below follow that distinction.

## Illustrated guides

Start with the task you want to do. Each guide explains the controls, their interactions, and the consequence for the physical print. Diagrams are schematic examples, not calibrated color predictions. Click or keyboard-activate an illustration to open it at full size.

| Task                                                               | Guide                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------------------- |
| Set dimensions, layer heights and manual color order               | [3D mode](3d-mode)                                             |
| Choose filaments, optimize blends and inspect printable detail     | [Auto-paint](auto-paint)                                       |
| Make a flat face-up or face-down multi-material slab               | [Flat Paint](flat-paint)                                       |
| Print with several heads and follow a Head schedule                | [Multi-head printing](multi-head-printing)                     |
| Measure HD, compare Palette Proofs or photograph a Stack Matrix    | [Calibration workflows](calibration-workflows)                 |
| Prepare the silhouette and touch up pixels                         | [Loading images](loading-images)                               |
| Tune tones and colors, then bake the result                        | [Image adjustments](image-adjustments)                         |
| Reduce colors and manage palettes                                  | [Reducing colors](reducing-colors)                             |
| Remove speckles without confusing 2D cleanup with height dithering | [Dedithering and cleanup](dedithering-cleanup)                 |
| Check the finished stack and transfer it to a slicer               | [Generating and exporting output](generating-exporting-output) |

## Workspace layout

The workspace has three main areas:

- The header has the Kromacut logo, the project's name with its menu, and the **Guides** and **Settings** buttons. Settings holds the theme, language, community links, the slicer choice, and experimental options. See [Header controls](settings-and-controls#header-controls).
- The left panel contains the current mode controls. The icons at its top jump to each card.
    - In **2D**, it shows adjustments, resize, dedither, quantization with custom palettes, image colors, color thresholds, and the nozzle size preview.
    - In **3D**, it shows print settings, Manual controls, Auto-paint controls, and print instructions.
- The main preview shows the 2D image canvas or the 3D model.

> Tip: 3D settings do not automatically rebuild the model. After changing print settings, Manual slice heights, or Auto-paint options, click **Build 3D model**.

## Good first project

Start with a high-contrast image that has a clear subject and limited background detail. Reduce it to 4 to 16 colors, then use Manual mode if you already know your layer order or Auto-paint if you have calibrated filament hiding distances.

---

Next: [Quick start](quick-start).
