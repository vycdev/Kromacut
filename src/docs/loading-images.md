---
title: Loading images
slug: loading-images
order: 30
description: Import, crop, resize, and touch up image pixels before they become printed regions.
---

# Loading images

In **2D** mode, you prepare the image that the 3D model will use. Color changes affect the target colors; pixel edits affect the shapes and details in the print.

## Choose a source

With no image loaded, the 2D preview shows a drop zone: drag an image onto it, or click **Choose image**. Once an image is loaded, click **Choose file** in the preview toolbar or drag another image into the 2D preview. Only the first file in a drop is loaded. Use an image format your browser or desktop webview can decode; PNG is useful when transparency matters. Develop camera RAW files and export an ordinary image format first. If a file cannot be read as an image, for example because it is damaged or only partly downloaded, Kromacut shows an error and keeps the current image. Kromacut uses a conservative import budget of 268 million pixels (16384×16384) and 65535 pixels per side. On iPhone and iPad, including desktop browsing mode, the pixel budget is 16 million (4096×4096) for compatibility with older Safari versions. The browser may impose a lower dimension limit. If an image is refused, the current image is kept; resize the file in an image editor using the size suggested in the error, then try again.

You can also paste an image with **Ctrl+V** (**⌘V** on a Mac) while no text field or dialog is in use. Dropping works anywhere in the window, in 2D and 3D: an image opens in 2D, a `.kproj` project asks before it replaces your work, and a `.kfil` filament profile is added to Auto-paint. Files are refused while an edit, build or export is running.

Kromacut starts without an image, and image tools appear once one is loaded. **Try a sample** loads the Kromacut logo to experiment with. The sample itself is never saved, so a reload with the unedited sample shows the drop zone again; once you edit it, the edited image is saved like any other. After a crash or reload, Kromacut reopens your previous image when its saved copy can still be read, and otherwise shows the drop zone. Loading another image, or the sample, starts a new project: it replaces the working image and starts a fresh undo history. If the image or its undo history changed since you last saved or opened a project, Kromacut first asks whether to **Save project…**, **Don't save**, or **Cancel**. Loading an image does not publish it or download a source from a pasted web link.

## Inspect without changing the image

| Control             | Effect                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Mouse wheel         | Zooms around the pointer. This changes only the view, not image resolution or print size. The buttons in the corner also zoom, and **Fit image in view** shows the whole image again. On touch screens, pinch to zoom. |
| Left-drag           | Pans when no touch-up tool is active.                                                     |
| Middle-drag, or hold **Space** and drag | Pans even while a tool is active. |
| Background | Sets what shows behind the image: a checkerboard, white, black or plain. It is not part of the image or print. Images with transparent parts get the checkerboard by themselves. |
| Histogram | Shows how the image's red, green and blue are spread from dark on the left to bright on the right, with a white line for the brightness. It follows the adjustments and skips transparent pixels. |
| Image size badge    | Shows pixel dimensions and the print size of the visible area at the current **Pixel size**. Point at the image with a mouse to also see that pixel's color and position. |
| Original | Click for a divider you can drag, with the image you opened on its left and your edits on its right. Click again or press Escape to close it. Hold to see the image you opened in place of your edits. Appears after the first edit and changes nothing. |
| Zoom percentage | Opens a menu with 50% to 400%, **Fit** and **Pixel grid**, which draws lines between pixels from 800% zoom. |
| Overview | Shows the whole image, with a frame around the part in view, while you are zoomed in. Drag the frame, or press the arrow keys, to move the view. |
| Full screen | Hides the settings, so the canvas gets the whole window. Press the button again or Escape to bring them back. |
| More tools | On narrow screens, holds the tools that do not fit in the toolbar. |

The preview uses sharp pixel edges rather than smoothing them. Zoom in to find isolated pixels and narrow details.

## Crop, resize, or change print size?

![Crop removes part of the image, resize reduces pixel resolution, and Pixel size changes the physical scale of each pixel.](30_crop_resize_scale.svg)

_Schematic dimensions illustrate the relationship, not a recommended print size._

### Crop

Click **Crop**, choose a shape (**Free**, **1:1**, **4:3**, **16:9** or **3:4**), and drag the selection or its corner and edge handles. The size next to the selection is what you will get. Type a width or height there for an exact size in pixels, and use the arrow keys to move the selection by one pixel, or by ten with **Shift**. Then choose **Apply crop**. **Cancel** or **Escape** leaves the image unchanged. The crop keeps the selected rectangle at image-pixel resolution. **Trim** appears when the image has transparent edges. It fits the selection to the visible pixels.

Crop out unwanted margins before reducing colors so they do not compete with the subject for the palette. Crop is rectangular; use transparency for an irregular background.

**Rotate or flip**, next to **Crop**, turns the image a quarter turn left or right, or mirrors it. No pixel is blended, and each turn is one Undo step. The menu stays open, so click twice for a half turn.

### Resize image

**Scale** runs from **1% to 100%** and starts at **100%**, which changes nothing. The buttons beside it jump to **25%**, **50%** or **75%**. You can also type a **Width** or **Height** in pixels; the other side follows. The lines above **Apply** show the size before and after, and how big the print becomes at the current **Pixel size**. Click **Apply** to downscale. The reset arrow returns to 100%; it does not restore the image.

**Nozzle** picks the size where one pixel is as wide as one printed line, the **Line width** in [3D print settings](3d-mode#effective-line-width). The nozzle cannot print finer pixels, so little visible detail is lost and the model gets lighter. The print shrinks with the pixels: after **Apply**, set **Pixel size** in 3D to the value shown to keep its size.

Choose how pixels are combined. **Smooth**, the default, blends neighboring pixels. It suits photos, but it can introduce blended edge colors and partial transparency, so resize before quantization or reduce colors again afterward. **Sharp** gives each new pixel the most common exact color in the area it covers, so it never adds a color. Use it on images whose colors are already reduced; photos come out more jagged. Kromacut remembers the choice on this device, and both work the same way in every browser. Repeated applications resize the already-resized image: two 50% applications leave 25% of the original width and height. Use Undo to restore detail rather than trying to enlarge it here.

### Physical size in 3D

**Pixel size** is millimeters per image pixel, not image resolution. A fully opaque 1000-pixel-wide image at 0.1 mm/pixel is 100 mm wide. Resizing to 500 pixels at the same setting gives 50 mm. Changing to 0.2 mm/pixel restores the 100 mm width, but not the discarded detail. Fully transparent outer margins are excluded from the model footprint.

Reducing pixel dimensions reduces processing and geometry workload. Changing Pixel size alone does not remove pixels. See [3D mode](3d-mode) for physical-scale controls.

## Touch up pixels

**Brush**, **Eraser**, **Fill**, **Text**, and **Pick color from image** use hard-edged pixels without antialiasing. A custom color can still add a palette color; hard edges prevent unintended blended edge colors.

![Brush adds exact-color pixels, eraser removes pixels through transparency, fill changes a connected region, and text becomes hard-edged image pixels.](31_pixel_tools.svg)

| Tool or field         | How it works                                                                                                 | Effect on the print                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Brush                 | Drag to paint opaque pixels. Size is a diameter from 1 to 64 image pixels, default 4. Type the size, or press **[** and **]** to change it. Hold **Shift** and click to draw a straight line from the end of the last stroke, with Eraser too. | Repairs outlines, joins regions, or thickens details. The cursor shows its footprint.                               |
| Eraser                | Uses the same size control but writes fully transparent pixels.                                              | Removes material from the shape, potentially creating holes or disconnecting pieces.                                |
| Fill                  | Replaces the clicked region matching its exact RGB and alpha. **Similar colors** also takes colors close to it: 0 takes only the exact color, 50 the widest range. Connections are edge-to-edge, not diagonal.    | Recolors one connected region, not every occurrence of the color. Raise **Similar colors** for photos and shading. |
| Pick color from image | Samples a nontransparent source pixel and switches to Brush.                                                 | Reuses a color from the underlying image, not an unbaked adjustment effect.                                         |
| Measure | Drag over the image to read a distance in millimeters at the current **Pixel size**, and in image pixels. Hold Shift for a straight or diagonal line. | None; it only measures. |
| Tool color            | Choose from Image colors, use the picker, or enter six-digit hex. Closing the popover commits the selection. The image's most used colors sit next to it as quick picks. | Sets the opaque Brush, Fill, or Text color.                                                                         |
| Text size             | Font size from 6 to 128 image pixels, default 24.                                                            | Larger text leaves larger features at a fixed physical scale; this is not a millimeter value.                       |
| Font                  | Sans, Serif, Mono, or Oxanium, with or without bold. Sans is the standard font of your device.               | Bold strokes print more reliably. Placed text is pixels, so undo and saved projects keep its look on any device.     |

Every color picker also lists the last eight colors you used, under **Recent**.

### Place text

Select Text, click the image, and type. Enter adds a line. Drag the move handle above the box to reposition it, or its right-edge handle to adjust word wrapping. Size and color update the draft.

Click the check button or press **Ctrl+Enter** (**Command+Enter** on macOS) to apply. Clicking another image location, switching tools or opening the **3D model** also commits it. X or **Escape** discards an open draft; another Escape exits the tool. Applied text becomes pixels, not an editable text object.

Each changed stroke, fill, or text placement is one image-history step. A 1-pixel stroke at 0.1 mm/pixel is only 0.1 mm wide, however large it looks when zoomed in. Inspect narrow lettering in the slicer.

## Mark the important area

Choose the marker button after the crop and border tools, or press **M**, and drag over what should match best, such as a face or lettering. [Auto-paint](auto-paint#important-area) then works harder on the colors there. **Erase** removes marks and **Clear** removes them all. The size goes from 1 to 256 image pixels, default 32.

Marks lie over the picture and never change its pixels. They show only while the tool is open. Each mark is one undo step. Marks follow crops, borders, resizing, rotating and flipping, and are saved in the project.

## Add a border

**Border**, next to **Crop** in the preview toolbar, draws a one-color border along the edge of the shape: wherever a colored pixel meets a fully transparent one. It follows irregular outlines and the outlines of holes. Everything beyond the image counts as transparent, so an image without transparency gets a frame.

While Border is open, the image previews the result and nothing changes yet. **Apply** saves the border as one Undo step and closes the tool; **Cancel** or **Escape** closes it without changes. Border, Crop, and the touch-up tools are used one at a time.

| Setting          | How it works                                                                                                                                                                                                                                                                                                                                                                                   | Effect on the print                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Width            | 1 to 64 image pixels, default 4.                                                                                                                                                                                                                                                                                                                                                               | At 0.1 mm/pixel, the default border is 0.4 mm wide, about one extrusion line. Check thinner borders in the slicer. |
| Color            | Starts with the darkest of the most used image colors. Choose a color chip, pick from the image with the eyedropper, or use **Other color**.                                                                                                                                                                                                                                                   | An image color adds no new color to the palette. A color not yet in the image shows a note, because it adds one.   |
| Position         | **Outside** grows into the transparent area, **Inside** covers the shape's own edge pixels, and **Centered** splits the width, with the extra pixel of an odd width outside.                                                                                                                                                                                                                   | Outside makes the shape bigger. Inside keeps its size but covers edge detail.                                      |
| Corners          | **Round** rounds every corner of the border, inside and out, like a rounded frame: the inner edge curves with a radius equal to the width, and the outer edge curves around it. With **Inside**, the shape's own outline keeps its corners. Parts too thin for that curve, such as thin lines, short bridges, small holes, and sharp spikes, keep their shape. **Square** keeps sharp corners. | Round covers the image's pixels at corners and on small bumps with the border color, even with **Outside**.        |
| Border holes too | On by default. Turn it off to leave the outlines of holes alone.                                                                                                                                                                                                                                                                                                                               | A hole is a transparent area that does not reach the image edge.                                                   |

When an Outside or Centered border reaches the image edge, the canvas grows on that side, only as much as the border needs. The panel shows the new size before you apply. The width, position, corner, and hole settings are remembered on this device. The color is not saved between sessions; it starts as the darkest of the image's most used colors.

Border works on the underlying image, not on unbaked adjustments, and treats partly transparent pixels as part of the shape. Apply adjustments first if they should affect the pixels under the border.

## Round the edges

**Round edges**, in the preview toolbar after **Border**, rounds the corners and jagged steps along the edge of the shape: wherever a colored pixel meets a fully transparent one. Everything beyond the image counts as transparent, so an image without transparency gets its four corners rounded, and a shape that touches the image edge rounds where it meets it. The canvas never grows.

While Round edges is open, the image previews the result and nothing changes yet. **Apply** saves it as one Undo step and closes the tool; **Cancel** or **Escape** closes it without changes. Round edges, Border, Crop, and the touch-up tools are used one at a time.

| Setting            | How it works                                                                                                                                                                                                                                                                               | Effect on the print                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Corner radius      | 1 to 64 image pixels, default 4.                                                                                                                                                                                                                                                           | At 0.1 mm/pixel, a 4-pixel radius is 0.4 mm.                     |
| Fill inner corners | On by default: inner corners are filled as outer corners are trimmed. A filled pixel copies the nearest color of the shape.                                                                                                                                                                | Turn it off to only remove pixels.                               |
| Round holes too    | On by default. Turn it off to leave the outlines of holes alone; a hole right at a trimmed corner can still open up.                                                                                                                                                                       | A hole is a transparent area that does not reach the image edge. |
| Protect thin parts | On by default. Lines, dots, and gaps thinner than twice the radius keep their width, and their ends round to fit. Right angles and wider corners round fully; sharp spikes count as thin parts and keep their points. A hole close to a corner keeps its wall, so that corner rounds less. | Turned off, the radius erases thin parts and closes narrow gaps. |

Removed pixels become fully transparent, and filled pixels copy a nearby pixel of the shape, so no blended colors appear. The radius and switches are remembered on this device. Round edges works on the underlying image, not on unbaked adjustments, and treats partly transparent pixels as part of the shape.

## Remove a background

There is no automatic subject-selection or AI background-removal control. For a flat background, click its swatch in Image colors, choose **Recolor…**, make it fully transparent, and Apply. This removes every exact match, including matching subject pixels. Use Eraser for local removal and checkerboard to inspect the outline.

**Merge into…** moves the pixels to another color instead of making them transparent, unless you merge into transparent pixels already in the image. See [Image colors](reducing-colors#image-colors).

## Undo, download, and clear

**Undo** and **Redo** step through committed image changes such as cropping, resizing, baking adjustments, quantization, dedithering, swatch edits, and touch-ups. They are not a history of every setting or slider movement. A new image edit clears the redo path, and a new image starts a fresh history. Kromacut also keeps a recovery copy of the working image and up to its latest 30 Undo and 30 Redo steps on this device, so they come back after a crash or reload. Very large images keep fewer steps, and private windows keep only the current image. The copy is not a backup and is lost when app or browser data is cleared; download the image if you need to keep it. The **History** button in the 2D toolbar lists every step by name; choose one to go back or forward to it.

**Download image** saves the underlying working image as PNG at image-pixel resolution. It excludes zoom, checkerboard, crop handles, and text drafts. Apply text and **Apply adjustments** first to include them. Desktop uses a file-save dialog; browser placement follows browser download settings. **Copy image** in the same menu puts the same picture on the clipboard, ready to paste into another app.

**Remove image** clears the workspace, not the settings, and shows the drop zone again. A note then offers **Undo**, which brings the image back with its undo steps. Once you close the note or load another image, the removed one is gone, so download a copy first if you need to keep it. Removing the image also deletes the recovery copy, so it does not reappear when Kromacut opens again.

## Save and open projects

The project's name is at the top of the window, or above the controls on phones. Click it to save, open or rename the project. A blue dot marks image edits that are not in a project file yet. Use **Save project** to pack the current image, adjustments, quantization settings, checked palettes, print settings, and working filaments into a `.kproj` file. Choose **Open project** and confirm to replace the current workspace. If a required custom palette is missing, the app adds a copy to your library. Built-in palettes are referenced by ID, and existing palettes and saved print defaults keep their values. Results you keep to [compare](auto-paint#compare-results) are saved too; earlier Kromacut versions open the project without them.

**New project** in the same menu starts over without an image or undo steps; your filaments and print settings stay. The blue dot also marks changed adjustments, filaments, print settings and kept results. Kromacut asks about unsaved changes before a new project starts.

Choose a **Projects folder** in **Settings** to have **Save project** put every project there, one file each. A new project uses its name as the file name, with a number when the name is taken. Renaming a project renames its file at the next save. If another program changed the file, Kromacut asks whether to replace it or save a copy. **Save as…** still saves anywhere. This works in the desktop app and in Chrome, Edge and other Chromium browsers, which may ask for access to the folder again. Firefox and Safari download the file. Changing or forgetting the folder never moves or deletes projects.

**Projects** in the same menu, or on the start screen, shows every project in the projects folder with its picture, name and last change. Click one to open it; Kromacut asks about unsaved changes first. You can search, sort by date or name, and use a card's **⋯** menu to rename, duplicate or delete a project. The desktop app can also show files in their folder, and moves deleted projects to the trash. In a browser they are deleted for good. Without a projects folder, the page shows copies of the last projects you saved. The browser may clear them, as Safari does after seven days without a visit, so keep the downloaded files.

Projects also keep the 2D undo history: up to the latest 30 Undo and 30 Redo steps. Most edits are saved as the edit and its settings rather than as a copy of the image, so they add little to the file. The oldest kept step is saved as an image, and touch-ups save only the pixels they changed. After opening, **Undo** and **Redo** rebuild each step by repeating its edit. The first Undo after opening repeats every earlier step, which can take a while on large images; later ones are immediate.

Each saved step carries a checksum. If a rebuilt step does not match it, for example because another Kromacut version changed an edit, the step is kept and a notice names the version that saved the project; open it in that version to see the steps exactly. Steps this version cannot read, or that cannot be rebuilt, are left out, with a notice. Projects without undo history open with a fresh history, and earlier Kromacut versions open newer projects without theirs. Rebuild the 3D model after opening. Per-color slice edits and generated models are not saved. Project images are capped at 16 megapixels and archives at 128 MiB. Undo steps over 16 megapixels, such as a large photo before it was resized, are not saved, and when the steps do not fit, the farthest are left out. While a project is open, its print settings and working filaments don't replace your saved defaults. When you load another image or remove the image, the settings in use become your defaults again.

Next: [Image adjustments](image-adjustments).
