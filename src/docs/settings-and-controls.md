---
title: Settings and controls
slug: settings-and-controls
order: 80
description: Header actions, themes, persistence, palettes, profiles, and workspace controls.
---

# Settings and controls

This page collects controls that affect the whole app or are easy to miss.

## Header controls

| Control       | What it does                                                                   |
| ------------- | ------------------------------------------------------------------------------ |
| Kromacut logo | Returns to the app while documentation is open; otherwise opens the home page. |
| Back to app   | Shown while documentation is open; returns to the app.                         |
| Guides        | Opens these guides. **Back to app** returns to your work.                      |
| Settings      | Opens the settings dialog, including language, theme, resource, and update controls. |

On larger screens, Settings lists its sections on the left: **General**, **Advanced**, **About**, and in the desktop app **Updates**. Phones show everything on one page.

The theme selector offers **System**, **Dark**, and **Light**. **System** follows the operating system or browser color-scheme preference and updates when that preference changes. The theme choice is saved for later sessions.

The **Language** selector changes the interface, documentation, diagrams, and public pages. Choose **System language** to follow a supported browser or operating-system language, or select English, French, German, Italian, Romanian, Spanish, Japanese, Simplified Chinese, Hindi, European Portuguese, Ukrainian, or Bengali. Your choice is saved locally and does not change your artwork, filament profiles, print settings, or generated geometry. Translation resources and fonts are bundled with the desktop app; no online translation service receives your work.

Public pages also offer a language selector. Translated documentation uses shareable language-prefixed links, such as `/ro/docs/overview`. Page names and section anchors remain stable across languages. File extensions, numeric model data, user-entered names, and original community artwork titles are not translated.

The settings dialog includes links to the documentation, Discord, Reddit, GitHub, and Patreon, and shows the current Kromacut version. **Privacy & local data**, **Terms & conditions**, and **Awards** are also available here and open in your browser in the selected language.

In the desktop app, Settings also has an **Open in slicer** row showing the slicer that **Open in slicer** uses: **Ask every time**, **System default**, or the saved slicer's name and location. **Change** opens the slicer chooser and saves the slicer you pick without opening a file. **Forget** appears when a choice is saved and makes Kromacut ask again. See [Saving and cancelling](generating-exporting-output#saving-and-cancelling).

The web and desktop editors check GitHub for announcements on opening and every 15 minutes while visible. This is on by default. GitHub receives normal connection information. The IDs of announcements already shown stay on your device. Turn off **In-app announcements** in Settings to stop these requests.

Each announcement appears once in this browser profile or desktop app and disappears when it expires. Dismiss it with the × button. Turning off announcements leaves desktop update checks unchanged.

Announcements can include formatted text, links and images. Loading an image shares normal connection information with the image host. Links open in a new tab or in your system browser.

## Workspace modes

Use **2D image** and **3D model** to switch between image preparation and model generation. Phones shorten them to **2D** and **3D**. On phones, drag the handle under the picture to make it taller or shorter. Double-tap it to go back.

The vertical splitter between the controls panel and preview can be dragged. Make the left panel wider when working with detailed settings, or make the preview wider when inspecting the image or model.

Documentation pages use shareable `/docs/...` links. Opening one of those links takes you directly to the matching guide.

Press **Ctrl+K** (**Cmd+K** on macOS), or the magnifying glass in the header, to search for any tool, view, card, setting or guide by name. The arrow keys choose a result and **Enter** opens it. A setting is shown, never changed. A tool or view that is already on turns off again.

On smaller screens, expand **Contents** to choose a guide or **On this page** to jump to a section. Both close after selection to leave room for reading. Illustrations can be opened at full size by clicking them or focusing their link and pressing Enter.

Most sidebar sections can be collapsed by their headings. Collapsing hides controls, not their effects: active adjustments, print settings and optimizer options still apply. Collapsed summaries and status dots help you spot active changes. Section open/closed state is remembered. Expanding a section does not reset it.

**Undo / Redo** shares the image-editing history between 2D and 3D. It is not an undo stack for filament edits, calibration, layer heights or optimizer settings. Use each panel's own reset control where available, and rebuild after restoring an image state.

In 2D, **Ctrl+Z** (**Cmd+Z** on macOS) undoes and **Ctrl+Shift+Z** (**Cmd+Shift+Z**) redoes an image edit. On Windows and Linux, **Ctrl+Y** also redoes. The shortcuts are ignored in editable fields, dialogs, popovers, menus and open lists, while cropping, during processing, and in 3D. See [2D history shortcuts](image-adjustments#2d-history-shortcuts).

Single keys work in 2D too: **B** for Brush, **E** for Eraser, **G** for Fill, **T** for Text, **I** to pick a color, **R** to measure, **C** for Crop, **M** to mark the important area, **[** and **]** for the tool size, **+** and **-** to zoom, **1** for 100%, and **0** to fit the image. Press **?**, or the question mark button in the header, for a list of all shortcuts. Hold **Space** and drag to move the image while a tool is active.

In 3D, **Space** plays the layers, **←** and **→** move one layer, **F** fits the model, and **1**, **2**, **3** and **4** show it tilted, from the top, from the front and from below.

## Experimental WebAssembly acceleration

The **WebAssembly acceleration** switch in Settings runs **Dedither**, and the color reduction behind **Apply** in **Reduce colors**, with faster WebAssembly versions of the same steps. It also runs **Clean edges** and **Merge small colors** on images of about 512 × 512 pixels and up. **Download 3MF** writes and compresses the model faster too, and the file holds the same model. Color reduction gains the most on large photos. The switch is on by default. The result is identical pixel for pixel, so you can switch it on or off at any time. If the WebAssembly version cannot load or run, the standard version takes over and the step still finishes. Other tools are not affected yet.

## Saved print settings

Kromacut remembers print settings such as **Pixel size**, **Layer height**, **First layer**, **Line width**, and **Smooth meshing** in the browser.

Use the reset button in **3D print settings** if you want to return to the section's defaults, including 0.42 mm for effective line width.

Remembered settings are local to the current browser/site or desktop app. They are not a backup of the artwork or a complete saved project, and separate browsers or the desktop app need not share them. Export important palettes and filament profiles before clearing app/browser data. Loading a profile restores its filaments and evidence, not an image or a ready-built mesh.

Filament profiles, with their calibration and appearance evidence, are kept in the browser's larger IndexedDB storage rather than the few megabytes of ordinary site storage. Profiles saved by earlier versions move there automatically the first time this version opens, unchanged. If IndexedDB is unavailable, as in some private windows, profiles stay in ordinary site storage, where very large calibration sets can fail to save. The recovery copy of the working image is kept in IndexedDB too; see [Undo, download, and clear](loading-images#undo-download-and-clear). The [filament library](auto-paint#filament-library) is stored with them.

**Your data** in Settings shows about how much Kromacut stores in this browser or desktop app. **Delete…** removes all of it: the open image with its undo steps, the filament library, filament profiles with their calibration, custom palettes, print profiles, the browser's copies of saved projects, the current filaments, and every setting. You can save the project, the library, both kinds of profiles, and palettes to files first, and import them again later. Close other Kromacut tabs before you delete, because an open tab can save its work again. Files you saved or exported stay, and so do the desktop app's slicer choice and diagnostics files.

The website also keeps a copy of its own files in the browser, so Kromacut opens faster the next time and works without a connection. The copy holds none of your data and is not counted in the size shown here. **Delete…** removes it too, and opening Kromacut makes a new one. After an update, a slow connection can open the previous version once more while the new one downloads.

## Saved Auto-paint state

Auto-paint settings are preserved across sessions, including:

- Filaments.
- Paint mode.
- Max height and the calibration wedge's layer height.
- Enhanced color matching and its **Detail** choice.
- The unique-match ΔE limit for color separation, and whether every color requires a unique match.
- Total repeat limit (shared extra filament appearances across the stack).
- Transition detail.
- Line width (edited in **3D print settings**) for width warnings, isolated-speck cleanup, and height dithering, plus the saved **Omit isolated color specks** preference. The cleanup preference does not remove every width warning or control height dithering.
- Flat Paint and its face-up, no-clear-layer preference.
- Multi-head mode, head count, search depth, and color grouping.
- Per-region stacks and Max filaments per layer.
- Base layer and Filler. A deleted base filament falls back to None, and a deleted filler to Auto.
- Optimizer algorithm and seed.
- Region priority.
- Important area strength. The marks themselves belong to the image and its project.

Profiles are separate from this remembered state. Use profiles when you want named filament sets that can be loaded, imported, or exported.

## Palette files

Custom palettes are for 2D color reduction. Palette files use `.kpal`. Desktop palette export opens **Save As**; choose a writable location or cancel to keep working. Browser exports use the normal download flow.

Palette format version 2 adds two optional fields: `disabledColors` (colors kept in the palette but excluded from quantization) and `colorNames` (optional per-color display names). Both round-trip through export and import. Version 1 files load unchanged with every color enabled and unnamed, and a v2 file opened by an older Kromacut simply treats all colors as enabled.

Use custom palettes when you want the reduced image to match a known filament set or a fixed color collection.

## Filament profile files

Auto-paint filament profiles are named sets of filaments that can be saved, loaded, imported, and exported. They use `.kfil` and store filament colors, names, hiding distance values, calibration data, saved Palette Proof records and judgments, and bounded Stack Matrix plans and measured colors when available. Older `.kapp` profile files can still be imported. Profiles saved by older versions stored uncalibrated values on the conventional TD scale; they are converted automatically (×0.1) when loaded or imported. Each file holds complete copies of its filaments, so it works without your filament library.

Open the **⋯** menu beside the Auto-paint profile and choose **From file…** to import a file, or **Community profiles…** to [download a shared profile](community-profiles). An older same-ID file without appearance data is imported as a separate renamed copy instead of erasing newer calibration evidence, and a storage failure leaves the existing profile list unchanged with an error message. Use **Export as .kfil file** in the same menu to export the current filament set. Exported files default to `.kfil`. When the loaded profile has unsaved filament edits, the export is a new “unsaved edits” profile without appearance evidence tied to the old filament identities.

### Supported import formats

| Format                  | Extension      | Notes                                                                          |
| ----------------------- | -------------- | ------------------------------------------------------------------------------ |
| Kromacut profile        | `.kfil`        | Native format. Supports single profiles and arrays of profiles in one file.    |
| Legacy Kromacut profile | `.kapp`        | Older native format, still fully supported on import.                          |
| Raw JSON                | `.json`        | Accepted if the file contains a profile object or an array of profile objects. |
| HueForge spool CSV/TSV  | `.csv`, `.tsv` | See below.                                                                     |

### Duplicate handling

When importing, Kromacut checks each incoming profile against what you already have:

- **Same ID:** normally overwrites the existing profile. If that would replace saved appearance evidence with a file containing no usable evidence, it imports a separate copy instead.
- **Same content, different ID:** skipped only when both the filament data and appearance evidence match an existing profile.
- **Same name, different content:** imported with a numeric suffix added to the name (e.g. `My Spools (2)`).

A short summary of how many profiles were imported, overwritten, skipped, or renamed is shown after each import.

### Importing from HueForge

HueForge spool library exports (`.csv` or `.tsv`) can be imported directly. Use **Export Spools** in HueForge to save a CSV, then open the **⋯** menu beside the Auto-paint profile, choose **From file…** and select the file. The delimiter (comma or tab) is detected automatically from the header row. Each spool becomes a filament entry named `<Brand>-<Color Name>-<Hex>`, for example `Inland Basic-Light Brown-#BF9C81`. HueForge UUIDs are preserved as filament IDs so re-importing the same library does not create duplicates. HueForge TD values are treated as conventional backlit/lithophane TD inputs and converted to frontlit hiding distances during import.

## Desktop update notices

In the desktop app, Kromacut can show an update notice when a newer version is available. The notice lets you open the download page or dismiss the reminder.

Open **Settings** to check for updates manually. The desktop settings also include **Check on startup**, which controls whether Kromacut checks for updates when the app opens. This is enabled by default, and manual checks still work when it is off.

On Linux, AppImages with embedded update information can be updated with compatible tools such as AppImageUpdate. These tools use the release's `.AppImage.zsync` file to download changed parts. Older AppImages without update information need a one-time manual download of a supporting release. The `.zsync` file is not an installer, and Kromacut's update notice does not install updates automatically.

## Desktop Auto-paint diagnostics

The desktop app can record structured information about new Auto-paint calculations. Open **Settings** and enable **Record Auto-paint diagnostics** before starting a calculation. The setting does not restart or record a result that was already computed.

Each calculation creates a separate `.jsonl` file in Kromacut's Auto-paint diagnostics folder. Use **Open folder** beside the setting to find the files. Every line is a complete JSON event, so progress, errors, and cancellations remain readable even when a calculation does not finish.

A completed trace includes basic runtime information, the active filament and calibration snapshot, build and optimizer settings, bounded progress samples, appearance-fit status, progressive repeat-tier decisions, final physical layers, every final printable color candidate, target-to-candidate Delta E comparisons, prediction confidence, and the measurements that contributed to interpolated or locally fitted colors. It records processed palette colors and weights, not the uploaded source image. Calibration and profile data can still be sensitive, so review a trace before sharing it publicly.

Recording is intended for investigations and may create large files. Leave it disabled for ordinary printing when you do not need a trace.

## Opening files from your desktop

Desktop installations associate `.kfil` and legacy `.kapp` files with filament profiles, and `.kpal` files with palettes. Double-click a file to import and select it in Kromacut. If the app is already running, the file opens in its existing window. Normal validation, migration, duplicate handling, and calibration-preservation rules apply.

Files opened from your desktop wait while a palette editor, calibration dialog, or profile Rename or Save new form is open. Finish or cancel that session to continue the queued imports; typed names and the profile being edited stay unchanged until then.

Imports also wait while you edit a filament name or HD field, or while its color picker or **Convert from TD** popover is open. Leave the field or close the picker or popover to resume the queued imports; unsaved filament changes still require your choice before another profile replaces them.

Before replacing unsaved filament edits, Kromacut offers **Keep edits** or **Open profile**. Keep your edits to save them first; opening the profile discards those edits. Files opened this way must be smaller than 32 MiB. Generic JSON, images, and models retain their usual import workflows.

On Linux, portable AppImages require desktop integration for file associations. If your system has not selected Kromacut as the default, use **Open with** in your file manager.

Next: [Troubleshooting](troubleshooting).
