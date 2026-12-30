# Changelog

All notable changes to Kromacut are documented in this file.

## Unreleased

### Changed

- **3MF files of detailed models save sooner and are smaller.** Saving takes a quarter to half less time: in Chrome, 8 s instead of 17 s for an 11-megapixel picture. The file of a photo is about an eighth smaller, while files of small, simple models stay about the same size. The model inside is the same, and saving it needs less memory.
- **Faster guide search in other languages.** The first search no longer downloads and draws every guide's diagrams: 0.8 s instead of 4.6 s in Japanese on a slow phone connection.
- **Quicker to open.** On a repeat visit the app is there in about 0.05 s instead of 0.33 s. The first time you open the guides or the action search (Ctrl+K, ⌘K) on a visit takes about 0.03 s instead of 0.31 s. They no longer wait out a fixed delay once they have loaded.
- **Much smaller desktop downloads.** The macOS installer is about a fifth of its old size. It no longer packs pictures and pages that only the website shows. The guides still work offline in every language.
- **Translated guide pages on the website load less.** Every diagram carried its own copy of the fonts it uses. Now a page loads each font once, and the diagrams show right away. The Chinese Auto-paint guide loads 2.6 MB instead of 6.6 MB, and slow connections open it up to twice as fast.
- The Projects page shows its pictures at once when you open it again. Without a projects folder, as always in Firefox and Safari, it loaded every project whole again for its picture, and it made new pictures for projects from before v4.6.0 every time. The first visit after you start Kromacut takes as long as before. Searching hundreds of projects is quicker too.
- **Long jobs in a background tab.** Work keeps going when you switch to another tab. Resizing an 11 MP photo takes about 4 seconds there, where it could still be waiting after 20 minutes, and a 3MF with 5.4 million triangles about 12 seconds instead of 30.
- **Accurate calibration no longer freezes the page.** After you typed or changed a reading, the Hiding Distance results froze for 4 to 7 seconds with 10 or more filaments. The page now keeps responding, and you can save about 1 second after a change instead of 5 to 8. The results are the same.
- **Suggest next filament answers in seconds on photos.** With four filaments, a photo with 38,000 colors takes about 5 seconds instead of about 17 minutes, and an image with 4,000 colors less than a second instead of about 8. The suggestions and their numbers are the same.
- **Faster wireframe view.** **Wireframe** opens four to five times faster on detailed photo models: about 5 seconds instead of 26 for one with 19 million triangles. Switching between **Blended colors** and **Filament colors** there is instant instead of taking as long again, and builds finish sooner while the view is on. The lines are the same.
- **Faster Auto-paint plans for pictures with many colors.** Planning a photo you have not reduced to fewer colors takes about half as long: 0.5 instead of 1 second for an 11-megapixel photo, and 1.6 instead of 3 seconds for a picture with 137,000 colors. It also needs less memory, so a picture with 1.4 million colors gets a plan instead of stopping with **Not enough memory**. The plans stay the same.
- **Another pixel size or line width keeps the Auto-paint plan.** **Build 3D model** stays ready instead of waiting for the same plan again, up to several seconds with a large photo. The first plan of a photo is also ready sooner. Only **Omit isolated color specks** still needs a new plan for another size.
- **Auto-paint remembers its last two plans.** Put a setting back, change the pixel size, or switch between Manual and Auto-paint, and the finished plan returns instead of being searched for again: 0.3 seconds instead of 7.4 for putting back a setting with an 11-megapixel photo and 12 filaments.
- **Reduce colors with the None algorithm is much faster on photos.** With Auto colors, an 11-megapixel photo with 38,000 colors took 15 seconds and now takes just over one, and a picture with 70,000 colors went from 38 seconds to half a second. The None preview in **Compare algorithms** appears sooner too. The result is the same, pixel for pixel.
- **Typing in 3D print settings is quicker for images with many colors.** With Auto-paint on and 256 colors, each key typed in **Layer height** kept the app busy for about 0.1 seconds, or half a second on a slow computer. It now takes about 0.015 and 0.05 seconds. Photos you haven't reduced are about four times quicker.
- **Large photos stay smooth while you edit.** In Chrome, Edge and the Windows app, every brush stroke, Undo and Redo on an 11-megapixel photo froze the page for up to 0.15 s at a time, about 0.5 s in all. Those pauses are gone, apart from a very short one after a stroke. On a computer four times slower, Undo freezes the page for 0.4 s in all instead of 2.3 s, and the colors are listed after 1.8 s instead of 3.1 s. Undo also no longer leaves hundreds of megabytes of old pictures in memory. Safari, Firefox and the macOS and Linux apps pause less too.
- **Auto-paint finds its plan sooner.** With the default settings and 8 filaments, the search takes about a third less time. With **Closest colors** it takes less than half the time with 8 filaments and about a quarter with 16. An **Exact** search with 10 filaments no longer uses more and more memory while it runs. The plans are exactly the same as before.
- **Exact and very large searches are about ten times faster.** An **Exact** search with 8 filaments that took 7 to 10 seconds now takes under a second, and **Balanced** with 64 filaments takes 4 seconds instead of 40. Auto-paint skips filament orders that are certain to lose, so the plans are exactly the same as before. **Color separation** and tight height limits gain little.
- **Multi-head models with many heads build much faster.** A model with 6 heads and 200 colors builds about 5 times faster. The more heads and colors, the bigger the difference; small models build as fast as before. The printed layers are exactly the same.
- **Auto-paint models build up to 5 times faster.** Many printed layers of an Auto-paint model have exactly the same outline as the layer below, and each was worked out from scratch. Now each outline is worked out once. A 1-megapixel photo with 8 calibrated filaments at 0.08 mm layers went from 3.7 to 1.1 seconds, a 4-megapixel one with 4 colors from 17.7 to 3.3, and the page used about a third less memory afterwards. Plans with few layers gain less. The model and its STL and 3MF files are unchanged.
- **Large Flat Paint models no longer run the app out of memory.** An 11-megapixel photo built as Flat Paint could close the page, and its 3MF failed to save; now it builds, and the web app saves it. Flat Paint and per-region models take about half to a third of the memory they did, so a finished model is also less likely to be lost when the Mac app stays in the background.
- **STL files of Standard models are ready 2 to 4 times faster.** Finding the flat faces of the solid now takes a fraction of the time and a third of the memory. In Chrome, an 11-megapixel photo in 16 colors went from about 35 seconds to 9, and a 1000-pixel image from 1.5 seconds to 0.5. The files are unchanged.
- **Stepping through and playing the layers of a large Flat Paint print no longer stutters.** On a 1600 × 1200 picture with 16 colors, each step held up the app for about 0.1 seconds; now it takes about 0.005. The 3D view also needs about 200 MB less memory for that print.
- **3D models of large photos build 3 to 5 times faster.** Working out the shape of each printed layer now takes a fraction of the time and less memory. An 11-megapixel photo in 16 colors went from about 22 to 4 seconds from **Build** to the model, and in Auto-paint with 4 colors from 13 to 2.5. A 1000-pixel image in 16 colors takes about 0.9 seconds instead of 1.6. The model and its STL and 3MF files are unchanged.
- **Adjusting photos is much faster.** On an 11-megapixel photo in Chrome, each adjustment slider step shows in about 0.15 s instead of 5.5 s, and **Apply adjustments** takes 0.8 s instead of 5.7 s. Styles, **Color thresholds**, merging narrow regions and opening **Nozzle size preview** gain too, also in Safari's browser engine. In Firefox, **Nozzle size preview** opens in about 0.4 s instead of 3.5 s. The pictures are unchanged.
- **Saving the same model again is instant.** Download 3MF, STL and **Open in slicer** reuse the last file, up to 256 MB, while the model and its settings are unchanged, also after a canceled save. A 168 MB Flat Paint 3MF took about 20 seconds every time; from the second time on it now takes about half a second.
- **Kromacut opens sooner on slow connections.** The start screen no longer waits for the code of the 3D tab, which now downloads right after it. The first visit, and the first one after an update, takes about 4 seconds instead of 5.6 on fast 3G and 14 instead of 20 on slow 3G.

### Fixed

- **One missed download no longer slows image edits until you reload.** If the small WebAssembly file did not arrive the first time, Reduce colors ran up to 16 times slower from then on. On a connection that hangs, Dedither and the color cleanup tools also waited three seconds on every use. Kromacut now fetches the file again in the background and uses it once it is there.
- Renaming a project on the Projects page could lose the keyboard focus instead of returning it to the project's menu.
- A link to the Projects page could show the workspace instead when the app was still starting.
- **The 3D view no longer works while nothing moves.** It redrew the model on every frame, even with nobody touching it. That kept the graphics card busy, or most of the processor on computers without one. It now draws only when something changes.
- **Large files in the Mac app.** Saving a file over about 100 MB, such as an STL or 3MF of a detailed photo, stopped with "export failed" in the Mac desktop app. **Open in slicer** failed for the same models, and a good project over 100 MB was called damaged. All three work now; a 350 MB file takes about a second to write.
- Auto-paint and the CLI now keep compatible Stack Matrix measurements when you remove filaments from a calibrated profile. Only recipes whose backing and layers use the remaining filaments contribute to color predictions.
- **Long Auto-paint searches in the Mac app.** A search goes on while the window is minimized. macOS could stop it after about four minutes, until you came back.
- Multi-head models of photos that were not reduced to fewer colors build and save as 3MF instead of running out of memory.
- **Very large models can be downloaded.** With photos of about 12 megapixels and some large Multi-head models, a 3MF or STL download could fail with "Not enough memory" in Chrome or crash the page in Safari.

## v4.6.0 - 2026-12-24

Keep the shading in faces and skies, mark the parts of a picture that matter most, and see how a plan looks with the filaments you own. Keep your filaments, projects and slicer settings in one place, and open finished models in your slicer again.

### Upgrade notes

- **On macOS and Linux, save your project before you update the desktop app.** The automatic copy that brings your image back after a restart could be damaged in v4.4.0 and v4.5.0, also in Safari. Saved projects are not affected. v4.6.0 makes good copies from now on.
- **Open in slicer works again.** In v4.5.0, and probably since v4.3.0, the button failed for every model in the desktop app on Windows and macOS, and probably on Linux. Until you update, choose **Download 3MF** and open the file in your slicer yourself.
- **The same image can now give a different plan.** New setups start with **Enhanced color matching** and the new **Keep shading** on. Your saved settings and projects keep the choices they had. To try the new default there, turn on **Enhanced color matching** and choose **Keep shading** in the **Detail** list below it. Fixes can still change a plan when **Max height** is too low for every filament, or when the picture has half-transparent edges. The command line uses the new default too, except for older projects. Add `--no-enhanced-match` to scripts that need the plans v4.5.0 made without `--enhanced-match`, and `--no-keep-shading` to those that use it.
- **Some switches moved.** **Preserve color separation** and **Height dithering** are now **Color separation** and **Dithering** in the **Detail** list. **Quantization settings** is now **Reduce colors**, and **Simulated** and **Physical** colors are now **Blended colors** and **Filament colors**. Dedither's **Weight** is now **Strength**, and the unfinished **Multi-plate mode** switch is gone.
- **Check the first print.** Keep shading has only been checked with predicted colors, not on a printed piece, and filament swaps by hand have not been tried on a real printer. The multi-head reload pauses (M600) have not been tried on a real Snapmaker U1. Select your printer in the slicer, set the first layer height from **Print instructions**, check that the preview shows every stop listed there, and start with a small print.
- **Going back to v4.5.0.** It opens projects saved in v4.6.0, but saving there drops what it doesn't know: slicer settings, the chosen print profile, filament swaps by hand, Keep shading, important areas, styles you haven't applied, kept results and some undo steps. Keep a copy of your projects and exported profiles if you want to switch between versions.
- **Command line.** The launcher moved from `bin/kromacut.mjs` to `cli/kromacut.mjs`. `npm run cli` works as before. If you used `npm link`, run it again.

### Added

- **Keep shading (#449).** Auto-paint can keep colors that touch in the image apart, so faces and skies keep their shading instead of printing as one flat area. It is one of four choices in the new **Detail** list, beside **Closest colors**, **Dithering** and **Color separation**. It groups similar colors for the search, so photos start building without a prompt.
- **Important area (#451).** Mark a face or lettering on the 2D image with the marker tool (**M**), and Auto-paint favors the colors there. A slider sets how much the marks count, and Results shows the match in the marked area and in the rest. Marks never change the picture, follow crops, borders, resizing and turns, and are saved in projects. Standard builds and Flat Paint need Enhanced color matching for it.
- **Filament library (#53).** All your filaments in one place, shared by every Auto-paint profile. Edit a name, brand or color once for every profile that uses it. Each profile keeps its own hiding distances and calibration. Your existing profiles fill the library by themselves, and it imports filaments, including HueForge spool lists, and exports them as a `.kfil` file.
- **Use your own filaments (#452).** **Use one of mine…** in a filament's status menu suggests the closest filaments in your library. Auto-paint plans the print again and shows both pictures side by side with their average ΔE, height and swaps. Nothing changes until you accept. After you open a project with filaments you don't have, a note offers the same.
- **Compare plans (#453).** **Keep this one** sets a build aside. After the next build, **Compare** shows both: the predicted picture, average ΔE, height, swaps, filaments and the settings that differ. **Use this one** brings its settings back. Keep up to four results; projects save them.
- **Projects page and folder (#328, #329).** **Projects** shows your saved work with pictures. Search, sort, open, rename, duplicate or delete it. Choose a **Projects folder** in Settings and every save goes there, in the desktop app and in Chromium browsers such as Chrome and Edge. Firefox and Safari download projects as before, and the page shows copies of the last ones you saved.
- **Print profiles (#330).** Get your own slicer settings in every 3MF. A profile can use the printer and process presets from any 3MF your slicer saved, so Bambu Studio, OrcaSlicer and Snapmaker Orca open Kromacut files with them. It can also set the nozzle, layer heights, line width, wall loops, infill, brim, prime tower and your print bed, with a warning when the print is too big. Choose one in **3D print settings** or share it as a `.kprint` file. Without one, exports are unchanged.
- **Slicer settings per filament (#331).** A filament in the library can name a filament preset from your slicer, or carry its own temperatures, flow, pressure advance, retraction and fan limits. OrcaSlicer and Snapmaker Orca read them from the 3MF. Bambu Studio does too, together with a print profile or filament swaps by hand.
- **Filament swaps by hand (#450).** For printers with one nozzle and no filament changer, set **Filament swaps** to **By hand** in 3D print settings. The 3MF then pauses at every swap in Print instructions, in Bambu Studio, Orca-based slicers and PrusaSlicer. This works for Manual and normal Auto-paint models.
- **Snapmaker Orca in Open in slicer.** The desktop app finds it by itself on macOS, Windows and Linux, next to Bambu Studio, Orca Slicer, PrusaSlicer and UltiMaker Cura. Portable versions and AppImages still need **Browse**.
- **Styles (#454).** One click in Adjustments repaints the image in black and white, high contrast, sepia, warm, cool or two colors of your choice, previewed on your own image. A slider sets the strength.
- **More 2D tools.** **Rotate or flip**, **Measure** and **Histogram** are new. Crop has common shapes, typed sizes and **Trim** for transparent edges. **Fill** can include **Similar colors**, and **Text** has fonts and **Bold**. Shift+click draws a straight line, and holding Space moves the image. A **History** list names every edit and jumps to any of them. **Original** shows the opened image beside your edits. Zoom with buttons, by pinching or with **+**, **-** and **1**.
- **Colors and palettes.** **Compare algorithms** shows the image reduced by every algorithm side by side. Merge several colors at once, see names such as Olive beside hex codes, and paste a list of hex codes or a coolors.co link into a palette. Color pickers remember recent colors.
- **Resize and Dedither.** **Nozzle** makes one pixel as wide as one printed line, and Resize image shows the size of the print. Dedither shows a zoomed before and after sample.
- **A 3D view like in a slicer.** The model lies on a bed with a 10 mm grid and its size along the edges. Drag to turn it, or jump to **Tilted**, **Top**, **Front** or **Bottom**. **Play layers** builds the print up, and resting the mouse on it shows the layer, height and filament. **Height** shows low reliefs 3 or 5 times taller without changing exports. **Save a picture** downloads the view as a PNG, and a small 2D image sits beside the model.
- **From build to print.** Print instructions estimate the grams and meters of each filament at 100% infill, and swaps can be ticked off. A note after a 3MF download says what to do next. A running build can be canceled, which brings the previous model back.
- **Results at a glance.** Results opens with your image and the predicted print in one frame. Click a color to see where it is, or copy the color table for a spreadsheet.
- **Manual heights.** Type a color's height, give every color the same number of layers, or sort the colors.
- **Find your way.** Paste an image with Ctrl+V (⌘V on a Mac), or drop an image, project or filament profile anywhere in the window. Ctrl+K (⌘K) finds tools, settings and guides. The guides have a search, and controls show their name and shortcut in a tip. **Undo** brings a removed image back.
- **Your data.** Settings shows what Kromacut stores on this device and can delete all of it.
- **Command line.** New options are `--keep-shading`, `--important-area`, `--important-strength`, `--print-profile`, `--filament-swaps by-hand`, `--style`, `--style-strength` and `--style-colors`. See the [CLI guide](https://github.com/vycdev/Kromacut/blob/v4.6.0/docs/CLI.md).

### Changed

- **Project title.** The project's name sits in the header with a menu to save, open and rename it. Ctrl+S and Ctrl+O (⌘S and ⌘O on a Mac) save and open. A blue dot marks unsaved changes, now also to filaments, print settings and adjustments.
- **Simpler 2D sidebar.** Adjustments are grouped, can be typed, and **Auto** sets exposure and contrast from the image. Icons above the sidebar jump to each card. Nozzle size preview and Color thresholds share one **Tools** card. On small screens, tools that don't fit are in **More tools**.
- **Simpler 3D settings.** Filament profiles have **Save** and a **⋯** menu, and filaments without a name show a color name. **Download 3MF** becomes the main button once a model is built. The note on an outdated model names what changed.
- **Results and Print instructions.** Results starts with how well the colors match and explains its numbers in plain words. Swaps name each filament, such as "Swap to Olive".
- **Calibration.** Each method says what it is for and how big its print is, and Hiding distance shows its four steps.
- **Clearer look.** Both themes set images and models off from the background. Dialogs slide up from the bottom on phones, and Settings shows one section at a time on large screens.
- **Website and guides.** The homepage has a new 3D preview, opens an image you drop on it, and picks the right download for your computer. The overview guide shows the workflow as pictures.
- **Faster on large images (#68).** On an 11-megapixel photo, the Round edges preview takes 1.8 s instead of 3.3 s and Merge narrow regions 1.7 s instead of 3.2 s. WebAssembly is now on unless you turned it off, and with it Clean edges takes 1.4 s instead of 2.5 s. JavaScript takes over where WebAssembly cannot run.
- **Faster models and downloads (#68).** Preparing Flat Paint and per-region models takes less than half the time and much less memory, and Multi-head and Auto-paint models take 15–35% less time. Writing a 3MF takes a third to half of the time, and files from photos are about a tenth smaller. The models inside are the same. The desktop app also saves large files faster.
- **Development.** Configs, images and tool settings moved out of the repository root. Pull request checks wait less for macOS runners and cached packages, and an on-demand test compares WebAssembly and JavaScript results in the built Windows app.

### Fixed

- **Desktop app (#475).** Open in slicer opens your model again. On Macs, links to other websites now open in your browser.
- **3MFs slice in Snapmaker Orca (#501).** Without slicer presets from a print profile, a 3MF could not be sliced until you picked a printer, and picking the Snapmaker U1 switched to its 0.2 mm nozzle and its own layer height, which could leave out a thin color. Models up to about 180 mm now slice as they are, and every 3MF keeps its nozzle and layer height, also for Multi-head and calibration. Still select your printer before printing, and always set the first layer height from **Print instructions**: it comes from your printer, and a wrong one can skip a color or move a pause, most easily with thin layers.
- **Your image comes back.** On macOS, on Linux and in Safari, the start screen could show after a restart instead of your image, or Undo could stop working. **Remove image** and deleting your data also left hidden copies of pictures there. Copies left by earlier versions may stay.
- **Work is kept when you reload or close.** An opened project keeps its name, filaments, print settings, adjustments and undo steps after a crash or reload. An edit made just before closing is stored almost at once. Recovery also works when Kromacut is opened from another device over plain http.
- **Projects save again.** Saving no longer fails when one undo step is damaged or the original picture was moved or renamed. A project file picked while a save is running opens once it is done.
- **Same plan after opening a project.** Projects saved filament colors in capitals, which could change the Auto-paint plan. They now keep each color as you wrote it.
- **Strokes and text are kept.** A stroke could be lost when you pressed Undo, **3D model**, **Reduce colors** or **Dedither**, or started another edit, while it was still being saved. Text not yet placed was lost when you opened 3D, or landed on the next image. An edit started right after **Resize image** or **Crop** could replace it.
- **2D edits.** Dedither no longer applies adjustments twice. Merge narrow regions finishes when you switch to 3D. Reduce colors no longer keeps a copy of the image in memory after every Apply. Edits that cannot be saved now say so. Recolor fills transparent pixels when you type a color.
- **Pictures with soft edges.** A logo with half-transparent edge pixels counted every edge shade as its own color. In Manual, a one-color badge became 18 colors with swaps that don't exist, and Auto-paint could raise edge pixels above their shape. Soft edges now print in the color they were drawn in. Other pictures are unchanged.
- **Swaps in Print instructions.** They no longer list swaps above the top of the print. Two filaments of the same color are told apart by name, and a swap between them next to a filler is no longer missing. Names such as `White <1>` show in full.
- **Low Max height.** Auto-paint could ask to swap to the filament already loaded, and predicted calibrated colors over a filament that was not printed. Color separation could stop with a height error although another filament order fits.
- **Closed models along zigzags.** A long zigzag of pixels touching only at their corners could leave an edge that slicers report as non-manifold. Other models are unchanged.
- **Short color codes (#468).** Imported filament colors such as `#f00` work like `#ff0000`. Swap pauses, per-region, calibration and multi-head 3MFs no longer show them as gray or white, and their calibrations are kept after a reload. Colors written as `hsl(…)` are no longer planned as black.
- **Stack Matrix photos.** A sideways, upside-down or cut-off board was accepted and saved the wrong colors. Kromacut now asks you to check the alignment. Boards with many small cells are read in the right place, and photos with transparent cells are refused.
- **Hiding distance.** Patch numbers the wedge doesn't have are refused, and the confidence shown matches the one saved. Typing a value outside the limits no longer drops the calibration of a filament measured at the limit.
- **Several tabs.** Palettes, profiles, Stack Matrix photos and proofs saved in one tab are no longer lost when another tab saves. Starting over in one tab keeps the recovery copy of the other.
- **Stored settings and profiles.** A note says when the browser cannot save your settings. Saving a profile keeps stored profiles this version cannot read.
- **Imports and community lists.** File names keep letters of every alphabet. A palette without readable colors is reported. A community list that never answers offers **Try again** after 30 seconds, and downloads work over plain http.
- **3D view.** The model stays sharp when you move the window to a denser screen or change the page zoom. Builds, edits and downloads go on in a background tab. Messages about a failed preview are no longer covered. A model is also marked outdated after changing Pixel size, Smooth meshing, Flat Paint or another setting outside the Auto-paint plan.
- **Phones and touch.** Pinching with **Brush** or another tool on only zooms, and scrolling past a slider no longer changes it. Long labels stay on small screens. A quick slide on a color height in Manual now also reaches the model.
- **Firefox and Safari.** In Firefox, Color thresholds previews and Palette Proof picks use the image's exact colors. In Safari, **Reload** on the error screen loads the app again.
- **Command line.** A write that fails part way, such as on a full disk, keeps the existing file.
- **Security updates.** The build tools and the desktop app's cookie, TLS and data libraries are updated.
- **Guides.** They use the same names as the app in all twelve languages.

See the [detailed development notes and measurements](https://github.com/vycdev/Kromacut/blob/b9531b28c60d9333b518d122f3567ca9a5d825cf/CHANGELOG.md#unreleased).

## v4.5.0 - 2026-12-19

Check which details will survive your nozzle width, choose the filament for the base and hidden layers, and calibrate several print heads together. Save a project and pick up your 2D edits on another device.

### Upgrade notes

- **Download the profiles and palettes you use.** The Snapmaker U1 · SnapSpeed PLA and Bambu Lab PLA Basic templates have moved to **Import → Community profiles…** in Auto-paint. Your working filaments stay in place. For the measured U1 stacks, set **Layer height** to 0.08 mm and **First layer height** to 0.2 mm. The Bambu profile is estimated.
- **Older projects and saved selections keep their supplier palettes.** If a palette is missing on this device, you can still save the project offline. Before reducing colors, download the missing lines from **Community palettes…** in the Palette card or uncheck them. Downloading restores their colors and keeps the rest of your selection. Downloaded palettes work offline.
- **Save before switching images.** Loading another image or the sample starts a new project and clears the previous Undo history. Kromacut offers to save when the image or its history has changed. Older projects open with a fresh history. Rebuild the 3D model after opening any project.
- **Check the sliced print.** A 3MF includes a generic printer profile. Select your printer, such as **Snapmaker U1** in Snapmaker Orca, before slicing. Check placement, both layer heights, the head assignments and every reload pause against **Print instructions**. Confirm that your firmware handles M600 before relying on a pause.
- **Check what you share.** An image 3MF now normally includes the full-resolution edited image. A project can contain earlier edits and pixels you removed.

### Added

- **Nozzle size preview and Merge narrow regions (#286, #291, #311).** Compare two line widths at the same print size, starting at 0.42 and 0.21 mm. Highlight details that may disappear and preview merging them into a nearby or similar color. Merges respect transparent gaps. Large previews are sampled. Apply works at full resolution up to 16,777,216 pixels, including transparent margins, as one Undo step.
- **Color thresholds (#282).** Map brightness to 2–64 color bands, adjust boundaries with the mouse, keyboard or numeric fields, and preview your colors live. Apply keeps transparency and bakes in adjustments.
- **Community profiles and palettes (#307).** Browse measurement details and calibration prints, download local copies, or [contribute a profile or palette](https://github.com/vycdev/Kromacut/blob/v4.5.0/community/README.md). The catalog comes from GitHub when opened. Edited copies are kept. New projects preserve supplier information with the selected colors.
- **Closest filaments (#285).** Pick an opaque image color to compare up to ten matches from enabled supplier swatches. Filter by brand or material, preview replacements, then recolor or save a palette. Chart colors can differ from a print.
- **Base layer and Filler (#292, #283).** Give an Auto-paint model a solid first layer and use a different filament for material hidden above it. The base counts toward maximum height and color prediction. Filler keeps predicted changes within ΔE 1 and respects available heads. Review its effect on swaps before printing. Both choices are saved in projects.
- **Multi-head calibration (#295).** Hiding distance wedges come in batches with head loads and reload instructions. Palette Proof includes a head schedule. Both 3MF exports mark reloads with M600. Stack Matrix uses one filament per head without pauses.
- **Undo and Redo in project files (#294).** A `.kproj` can carry up to 30 steps each way. The first Undo can take time while edits replay. Kromacut flags differences and skipped steps. The 16-megapixel image and 128 MiB archive limits can shorten history. Earlier versions open the current image without the history.
- **Image previews in 3MF (#284, #304).** File browsers and slicers can show the artwork. Kromacut reads the edited image in small groups of rows. When embedding succeeds, you can recover the full-size PNG from `Metadata/kromacut-source.png` in the original archive. A failed image read still leaves a printable model.
- **Command line (#287).** With Node.js 22.18 or newer, inspect files, process images, plan stacks and export STL or 3MF from a checkout. Exports check mesh topology by default. See the [CLI guide](https://github.com/vycdev/Kromacut/blob/v4.5.0/docs/CLI.md) for examples and JSON output.
- **Community showcase (#279).** Four U1 prints pair finished results with artwork or previews. These examples already appeared on the website after v4.4.0.
- **Image import checks (#290, #299).** On-demand tests cover Chromium, Firefox, WebKit and the Windows desktop WebView2 runtime.

### Changed

- **Resize and Crop (#294).** Smooth blends neighboring colors. Sharp keeps existing colors. Crops align to whole pixels so edits can be replayed.
- **Workspace and guides (#301, #305, #314–#321).** Phones keep the preview above the controls, with scrollable tools and more room for calibration and results. The first build can open Community profiles directly. Number formatting follows the app language. The guides and controls use consistent names across all twelve languages.
- **Responsiveness (#281, #302).** Model building, export and color reduction can run in workers. Guides and language-specific fonts load on demand. Auto-paint, Wu quantization and smooth meshing reuse more calculations.
- **Experimental WebAssembly (#288, #306).** The optional accelerator now handles K-means and Median Cut color selection. On a 1024 × 768 photo with 465,000 colors, the recorded 64-color K-means time fell from 2.2 s to 0.5 s and Median Cut from 256 ms to 36 ms. Larger color sets can fall back to JavaScript.
- **Saved settings and imports (#302, #313).** Invalid settings fall back individually. Profile imports skip unusable filaments and reject profiles over 256 filaments. Palette imports skip sets over 4,096 colors. Existing saved collections remain readable.
- **Pull request checks (#300, #303, #308).** Browser suites run in balanced groups, parallel unit tests use the same files as the serial suite with up to eight workers, and macOS Rust jobs can retry when a runner never starts.

### Fixed

- **Snapmaker Orca and U1 (#302, #312).** Image and calibration 3MFs sit away from the plate origin. Near the U1’s 270 mm limit, the margins shrink to keep both edges on the plate. They use an infill pattern compatible with 100% density and omit nozzle settings that triggered import warnings. Single-nozzle calibration files list each filament diameter.
- **Desktop downloads.** Publication stops if the matching draft or any required installer or AppImage update file is missing or incomplete. The Debian install command uses the exact package filename.
- **Large images (#281, #313).** Compact STL uses typed arrays. In the recorded 12 MP photo test, memory use fell from about 8.5 GB to 2 GB. If a model is too detailed for STL, try 3MF. Worker memory failures no longer retry the same work on the page. Rebuilding releases the previous preview's graphics resources.
- **Imports and recovery (#299, #313).** Damaged PNGs leave the current image untouched. Unsupported files, failed edits, missing 3D previews and oversized projects give clearer recovery steps. Opening a project waits for an active export.
- **Calibration and predictions (#281, #302, #314).** Leaving a hiding distance field without editing it preserves its precision and calibration. Suggest next filament uses the fitted optical model. Calibration changes warn if another tab changed the active profile.
- **Saved data (#302, #309, #313).** A damaged palette no longer hides the rest. Newer profile, palette and print setting data is better preserved when read and saved again. Older `.kapp` and current `.kfil` profiles still import.
- **Controls and translations (#302, #305, #315–#321).** Labels and actions fit narrow panes, Escape cancels Crop, and more sliders have screen reader labels. Build failures and calibration instructions use the selected language.

Thanks to JohnSt99 for live brightness thresholds. See the [detailed development notes and measurements](https://github.com/vycdev/Kromacut/blob/faf9ecb89822a758253f1de62b366273e5cfaa29/CHANGELOG.md#unreleased).

## v4.4.0 - 2026-12-12

Save a design as a project, clean up its colors and outlines in 2D, and give each color its own filament stack in Auto-paint. Kromacut also uses less memory when exporting large 3MF files.

### Upgrade notes

- **Set layer heights before tuning individual colors.** Changing **Layer height** resets manual color thicknesses. Changing **First layer** resets the first color to its minimum. If the first layer is thinner than a regular layer, the model, swap plan, instructions and 3MF all use one regular layer for the first layer. Match that value in your slicer when using STL. Check the layer preview and color changes before printing (#179, #180, #182, #195).
- **Recheck older designs when rebuilding.** Reducing the same source image can now produce different colors. Auto-paint also honors uncalibrated Hiding Distances down to 0.01 mm, so a stack using an opaque filament can be shorter. Calibrated filaments keep their existing fit limits.
- **Filament profiles migrate automatically.** Kromacut copies saved profiles and calibration data to IndexedDB to make room for larger collections. It verifies the copy before removing the old one and falls back to localStorage if needed. The `.kapp` and `.kfil` formats are unchanged (#228).

### Added

- **Project files (#25).** Use **Save project** to keep an image, adjustments, quantization settings, selected palettes, working filaments and print settings in one portable `.kproj` file. **Open project** checks the file before replacing your workspace and adds missing custom palettes. Rebuild the 3D model after opening. Undo history, individual color slice edits and generated models stay out of the file. The limits are 16 megapixels per image and 128 MiB per archive.
- **In-app announcements.** The web and desktop editors show each scheduled Kromacut announcement once per browser profile or desktop installation. Messages support Markdown links, images, bold, italics, lists and line breaks. Expired notices disappear automatically. Turn off **In-app announcements** in Settings to stop checking for them.
- **Local recovery (#228).** After a reload, closed tab or crash, Kromacut can restore the working image and up to 30 Undo and 30 Redo steps on the same device. The 256 MB history budget and available storage can limit recovery. Unapplied changes and 3D builds are excluded. **Remove image** clears the recovery copy.
- **Border and Round edges (#267, #268).** Outline an irregular shape or frame a photo, then round the corners. Both tools treat everything outside the image as transparent, preview changes live and apply in one Undo step. Border supports inside, outside and centered placement, rounded or square corners and optional borders around holes. Only Border can grow the canvas. Round edges can fill inner corners, round holes and protect thin details.
- **Combine palettes (#166, #167, #218).** Check multiple built-in, supplier or custom palettes to use their colors together. New reference palettes cover Polymaker Panchroma Basic PLA, Prusament PLA and PETG, SUNLU PLA Classic and ELEGOO PLA. The color reduction guide includes sources and credits. These swatches are reference colors for 2D work.
- **Keep detail.** When matching a fixed palette, try to preserve edges between similar colors. This can trade some color accuracy for detail. A notice identifies missing tones when a large part of the image has no close match.
- **Find and merge colors.** Image colors lists the most used colors first, with a choice of grid or list view. Hover over a swatch to find its pixels, or pick a pixel to find its swatch. **Merge into…** previews a replacement using a touching color, a close match or a color picked from the image. **Recolor…** still opens the color picker.
- **Clean up colors.** On images with up to 256 colors, **Clean edges** removes stray shades along outlines. **Merge small colors** combines little-used shades with nearby colors and can protect thin lines. Undo either action in one step.
- **Per-region stacks (#151).** Auto-paint can give each image color a separate stack in relief or either Flat Paint orientation. Set **Max filaments per layer** to suit your printer. This option needs multi-material printing, exports 3MF only and turns off Multi-head. The instructions explain how to assign each filament. If the planner needs to fall back to a shared sequence, the app tells you.
- **Snapmaker U1 · SnapSpeed PLA.** Select this Auto-paint template to load white, black, yellow and red PLA with 4,096 stack measurements. Use a 0.08 mm layer height to apply the measurements. The four boards were printed with a 0.2 mm first layer. Saving or exporting the unchanged template preserves the calibration.
- **Experimental WebAssembly acceleration (#68).** An optional switch in Settings speeds up Dedither and the pixel counting and recoloring steps of color reduction. It defaults to off and falls back to JavaScript when needed.
- **Ctrl+Y on Windows and Linux (#192).** Redo a 2D edit with Ctrl+Y or Ctrl+Shift+Z.
- **One-time GitHub star invitation.** After your first successful export or Open in Slicer, you can star the project or dismiss the card permanently.

### Changed

- **Getting started.** Drop an image, choose a file or try a sample. A recovered session opens directly. New users start 3D in Auto-paint and can load a supplier template. Returning users keep their last paint mode.
- **Auto-paint results (#122).** Switch between the 3D model and a full results pane with predicted colors, confidence, color differences and a suggested next step. **Details** takes you to the color breakdown without shifting the app. A visible reminder tells you when to rebuild.
- **3D controls.** Help is available from the info buttons. Open a filament's status menu to calibrate it, estimate HD or convert from TD. The four print settings now share a compact grid.
- **More responsive editing (#165).** Large image adjustments render in tiles in the background. Dedither also runs in a worker and now resolves ties consistently. On a 3888×2916 test photo in Chromium, one pass took about 1.5 seconds, down from 5.3 seconds.
- **Color reduction.** Kromacut chooses Algorithm Weight automatically. K-means gives repeatable results. Auto considers both color distance and pixel count when merging shades, helping outlines and large areas stay distinct. Results vary by image and algorithm.
- **Smaller Standard exports.** Simpler flat faces preserve the layer outlines in the preview, 3MF and Greedy STL. On the logo and photo fixtures, Greedy 3MF files were 11–21% smaller and Smooth 3MF files were 11–15% smaller. Complex regions can still use the previous mesher.
- **Faster Multi-head builds (#191).** Meshing visits each region's own pixels, which reduces work on photos with many colors. The resulting mesh stays the same.

### Fixed

- **Workspace scrolling.** Scrolling a long sidebar or Auto-paint report keeps the app header in place and no longer reveals empty space below the workspace.
- **Large 3MF files (#228).** Exports compress the model as it is written, show progress while building solids and use Zip64 for very large entries. On a 736×1313, 30-color per-region relief, peak page memory in headless Chromium fell from 7.6 GB to 3.3 GB. Large models can still need several gigabytes.
- **Flat Paint and per-region seams.** Adjacent regions using the same filament at the same height now share one solid, removing internal walls that slicers could trace through a single color.
- **Smoothed relief STL (#111).** Multilayer reliefs now export as one closed stepped solid without internal layer caps. Smoothed edges and diagonal bridges can differ slightly from the preview, and the STL can be larger. A fallback also handles thin regions that previously failed during smoothed cap triangulation.
- **Multi-head 3MF names (#201).** Part names now match the print layer, head and filament in the Head Schedule, making assignments easier to check in a slicer.
- **Color heights (#181).** Heights at the 10 mm limit now stop on the last printable layer boundary at or below the limit.
- **2D edits (#190, #199).** Wu color reduction no longer collapses photos to one color. Cancelling a crop during a save discards it. Editing after Undo releases unused images from memory.
- **Desktop saves and slicers (#194, #196, #230).** Rapid saves no longer reuse temporary names. The chooser drops expired Browse entries. Windows and Linux report a slicer that fails immediately after launch.
- **Export feedback (#193).** Keyboard focus returns after export, and starting another export immediately keeps its progress visible.

Thanks to JohnSt99 and Asish Kumar for their contributions. See the [detailed development notes and test results](https://github.com/vycdev/Kromacut/blob/06d3331bad6bddd33b1de39a42a8c53cc345f9a9/CHANGELOG.md#unreleased) for the full measurements, limitations and regression coverage.

## v4.3.0 - 2026-11-22

### Upgrade notes

- **Check the first color's height when rebuilding older work.** When First Layer Height is not a multiple of Layer Height, 4.2.0 could lower the first color by one layer after resizing or Undo/Redo. 4.3.0 keeps the height you set, so a rebuilt model can have a taller first color than an earlier export. Check the color heights and the slicer preview before printing.
- **Existing profiles and palettes remain compatible.** Check new prints in your slicer as usual.

### Added

- **2D history shortcuts (#163)** - Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z redoes image edits in 2D. The shortcuts are ignored in editable fields, dialogs, popovers, menus and open select lists, in 3D mode, while cropping, and during processing, and they follow the physical Z key on non-Latin keyboard layouts. Documented in the image adjustments guide, with Playwright regressions for keyboard behavior.
- **Auto-paint search guidance and cancellation (#103)** - Enhanced matching pauses before searching 1,024 or more distinct target colors, with guidance to quantize photos to 16–32 colors in 2D, disable repeats, or use a Fast / Compact shortcut. The advisory threshold comes from fixed-seed Balanced / Detailed measurements with repeats rather than image dimensions; deeper searches and more filaments can still be slow below it. Running filament searches now have **Cancel Auto-paint**, which terminates the worker and stays stopped until restarted or settings change; debounced requests and late worker messages cannot restart cancelled work. Changing settings invalidates previous Run/Cancel choices, including when returning to earlier values. All 12 languages include the controls, Auto-paint guide, and troubleshooting advice. Regression coverage checks the threshold, worker cancellation and restart, settings round-trips, and exact baseline final stacks and scores for existing image/profile fixtures with seed 12345.
- **Open in Slicer (desktop)** - The 3D download menu in the desktop app adds **Open in Slicer**, which builds the same 3MF as **Download 3MF** and opens it in a slicer without a Save As dialog. It first asks which app should open the model: **System default** (the system's `.3mf` app), or Bambu Studio, Orca Slicer, PrusaSlicer, and UltiMaker Cura when they are installed in their usual locations: `/Applications` or `~/Applications` on macOS; Program Files or `%LOCALAPPDATA%\Programs` on Windows, including the newest versioned Cura folder (a saved older Cura stays usable after a newer version is installed next to it, #200); and `PATH` commands or Flatpak installs on Linux. **Browse** picks any other app with the native file dialog; only app bundles, `.exe` files, or executables are accepted, and Kromacut remembers up to 16 picked apps, always keeping the saved slicer among them. With **System default**, make your slicer the default app for `.3mf` files first. **Always use this slicer** saves the choice under `kromacut:desktop-slicer`, so later clicks open the model straight away, and the menu shows the saved slicer's name when it is a specific app. When you choose a specific app, Kromacut only launches it if it was detected or picked with **Browse**, never a program named by the web view. **Choose Slicer** in the menu changes or forgets the saved slicer, and so does the **Open in Slicer** row in the desktop Settings dialog, which shows the saved choice (**Ask every time**, **System default**, or the slicer's name and path), works without an image or model, and saves a new choice without exporting or opening anything. Settings and the download menu share one saved choice, so a change in either shows up in the other straight away. Changing or forgetting the saved slicer while Open in Slicer is still checking the previous one does not let that check clear the new choice or open the model in the previous slicer, and a rebuild that finishes during the check is exported with its own head count, pause schedule, and layer heights instead of those of the build shown when **Open in Slicer** was clicked. A slicer chooser opened during the check, for example from **Settings → Change**, is also left alone: the late result does not turn that chooser's **Save** into **Open**, open the model over it, or forget the saved slicer. A saved slicer that was moved or uninstalled is forgotten and the chooser explains why. Closing the chooser returns keyboard focus to the download button or the Settings button. Each model is written to a new file in Kromacut's cache folder, so a slicer that still has an earlier copy open is never overwritten, and copies older than a day are removed on the next handoff. Flatpak slicers receive the model through Flatpak file forwarding, so their sandbox can read it. Failures to write or launch the file, including a missing default app, show a localized error that points to **Download 3MF**; Kromacut does not wait for the slicer to close. Like the rest of the download menu, **Open in Slicer** is disabled while Kromacut rebuilds the 3D preview. The browser version is unchanged. The chooser, menu, Settings row, and export guides are localized into all 12 languages. Added native tests for file naming, collisions, invalid data, cache cleanup, per-platform slicer detection, newest-version selection, a saved older Cura staying launchable after an upgrade, launchable-app validation, the detected-or-picked launch rule, picked-app storage, launch commands, and launcher failures; unit tests for the saved preference, including a slow saved-slicer check that finishes after Settings saves or forgets a slicer, a chooser opens or closes, or a new build finishes; and browser regressions for the desktop handoff, choosing, remembering, changing, browsing, and forgetting a slicer from the menu and Settings, a missing saved slicer, a found, missing, or failed check that finishes while the Settings chooser is open, the browser build without the Settings row, and focus after closing the chooser.
- **Pull request CI and `test:e2e:all`** - Pull requests into `develop` and `main`, and pushes to them, now run lint, the build, unit tests, the desktop app's Rust tests (`cargo test` on Linux, macOS, and Windows, where the test binary embeds the app's Windows manifest so it can start), and every Playwright e2e suite in parallel jobs, with cached npm packages, Chromium, and cargo builds. The other Linux jobs run on Ubuntu 24.04 rather than `ubuntu-latest` (Ubuntu 26.04), where Playwright cannot install Chromium, and the Chromium cache is keyed by runner image. One `CI passed` check summarizes the result. Fork pull requests get a read-only token and no secrets. `npm run test:e2e:all` runs the same suites locally one after another: the `@smoke` tests, then the docs, landing, privacy, terms, 404, i18n, and i18n build suites, each on a fresh server. It fails if any suite fails, if a Playwright config isn't in the suite list, or if a test isn't run by any suite; the long `@full` export matrix stays on demand. Area specs now refuse to run under the wrong Playwright config and name the script to use. Palette Proof, the Settings legal links, and the adaptive Stack Matrix round trip were not in any suite and now run with `@smoke`.
- **Multi-head printing guide** - New in-app documentation page explaining Multi-head printing: prerequisites, how layers become color runs and windows, the Head Schedule, the combination search space, Color grouping, and what Fast, Balanced, and Thorough search depth change, with four explanatory diagrams. The guide, navigation metadata, and diagrams are available in all 12 languages, with measured translated labels and reciprocal Auto-paint links. Covers routed preview colors, 3MF head assignments and M600 checkpoints, single-head fallback, and cancellation when the image changes. Regression checks require matching guide metadata and complete diagram catalogs and label bounds; browser coverage loads the guide and all four illustrations in every language.
- **Multi-head printing** - Auto-paint can analyze per-pixel filament orders across 2–8 heads in a background worker. Successful builds route every color region through its per-layer filament path and scheduled physical head; the preview shows each region’s predicted blend, corrected by the same calibration evidence as single-head builds, and can display its physical filament instead. All smoothing strengths share conforming region boundaries and closed layer geometry, with chunked generation to keep builds responsive. Multi-head 3MFs retain that geometry and physical filament colors, use the selected head count and head assignments, and insert M600 pause markers at exactly the Head Schedule’s swap checkpoints. The download menu offers only 3MF for multi-head builds, as it does for Flat Paint, because STL can't carry head routing; single-head fallback builds still offer STL. Multi-head export progress has no idle stretch reserved for unused work. The Head Schedule takes filament requirements from each region's final path on the layers that region can print, including zero-weight visible regions, so abandoned filaments and unprinted layers above a region do not cause reloads, while useful preloads and idle-head carryover are still allowed; height dithering is resolved on the preview's cropped block grid so the schedule matches the printed surfaces. Selected heads beyond the filament count remain EMPTY, and filaments are assigned to heads so the Head Schedule needs as few swaps as possible. Center/Edge priorities use the same weighted targets as normal Auto-paint; colors with zero regional weight retain printable surfaces through palette matching and finite routing groups without changing weighted centroids. Fast/Balanced/Thorough controls search effort with bounded deterministic sampling. A **Color grouping** control chooses the search targets: Layer-based merges colors sharing a printer layer; Color-based keeps hues separate within a bounded group budget while preserving every member’s original print layer. At least one group is retained per occupied layer, including visible regions with zero regional weight, so capped palettes keep every printable color assigned without changing scoring weights. Color-based can produce more printed colors, but does not guarantee lower color error. Fast fitted-optics simulation nominates a bounded shortlist; windows and final region paths are scored with the full appearance model and usage-weighted CIEDE2000 on the original grouped colors. Fully scored assignments are reused when their physical context is unchanged, avoiding repeated broad searches during reconciliation. The current order remains available during reconciliation, and calibrated preview colors and the 0.25 minimum predicted gain gate are retained. Head count, search depth, color grouping, and the mode toggle persist through fallback builds and retain edits made during analysis; Multi-head and Flat Paint are mutually exclusive. Worker errors, unusable or non-improving plans, and plans whose predicted usage-weighted mean CIEDE2000 gain over the normal stack is below 0.25 retain the normal single-head model, with a notice and its original start color and swaps. Instructions follow the built snapshot, and before the first multi-head build **Copy** gives the same build prompt the panel shows, not single-head swaps; fallback builds copy their single-head plan. Image changes cancel pending analysis and discard obsolete builds. Controls, notices, schedules, copied text, and usage guides are localized into all 12 languages. Added region/filament routing, head/extruder, pause, smoothing/topology, fallback, predicted gain, async lifecycle, worker failure, browser settings-persistence, and 3MF-only download menu regression coverage. Color-group regressions cover capped palettes crossing physical layer boundaries, and calibrated image measurements use final-stack surfaces with CIEDE2000. Added full-model shortlist, proof-anchor, weighted reconciliation, seeded corrected multi-window routing, and bounded-evaluation regressions plus reproducible measured-profile cats/Rocco benchmarks. Head Schedule regressions cover unused loads, active-layer head coverage, shared-block dithering, cropped-pixel scheduling, swap counts, copied instructions, and physical 3MF output.
- **Awards page and Snapmaker Innovation Fund winner badge** - A new Awards page shows Kromacut's Snapmaker Innovation Fund Winner medal, linked to the Snapmaker Innovation Fund page. It is available in all 12 languages, prerendered for search engines, and listed in the sitemap. The website footer and the Settings links open it; the desktop app opens it in the system browser. The website and the README each gain an Awards section near the bottom. The badges embed Snapmaker's official logo files unaltered. Pages show PNG renders of the badges so Safari and other WebKit views draw the lettering at the right weight. Added route, static-page, Settings-link, and landing browser coverage. Privacy and Terms browser tests cover all eight footer links, and the Privacy suite checks keyboard focus through Awards.

### Changed

- **Auto-paint scoring (#103)** - Reuse the winning CIEDE2000 error and precompute unchanged chroma, uncertainty, and segment values while preserving all target colors, arithmetic, tie breaking, and final stacks. The fixed-seed benchmark records a modest 6.1% reduction in median scoring time at 142,066 targets, with mixed results on smaller palettes; large repeated searches remain expensive. No target approximation or HD/TD storage or rounding change is involved.
- **Image decoding (#140, #141, #153)** - Imported images are decoded once: the decode that checks an import also supplies the 2D preview, image colors, and build-warning dimensions, and Stack Matrix draws the validated photo with its existing color sampling instead of decoding it again. Edits and Undo/Redo share one decoded snapshot instead of loading the same image separately for each consumer, and Manual 3D geometry, Auto-paint analysis, and Palette Proof image targets read those same pixels. Imported color-profiled images, including translucent and 8-/16-bit Display P3 files, keep their pixel values, swatches, and chosen color order through Undo/Redo, and closely spaced profiled colors stay consistent with the layers that are built and exported. Decoded bitmaps are released once their pixels are copied. While an image is still loading after Undo/Redo, Build waits for it and edits and downloads cannot use the previous image; image panels keep their size and show updating feedback. Large images show their size before color scanning finishes, and a localized checking indicator appears only when checking takes longer than 150 ms. Added browser regressions for one-decode imports, shared edit and history decodes, obsolete loads, bitmap cleanup, delayed import feedback, Display P3 import/history fidelity, chosen layer-order preservation, profiled 3D layers and watertight 3MF regions, shared Auto-paint and Palette Proof pixels without additional decodes, builds disabled during pending history loads, and EXIF-rotated Stack Matrix photos.

### Fixed

- **Exporting during a rebuild** - Downloading an STL or 3MF, or using **Open in Slicer**, in the moment after **Build** is clicked could export the previous build's mesh with the new build's settings. For example, a routed multi-head model rebuilt as single-head could export the old head assignments without their swap pause. The old model is no longer offered for export once a new build starts. The 3D download menu stays disabled until the build finishes, and the preview actions behind the build overlay can no longer be reached by keyboard or screen reader. Added a browser regression that holds a multi-head to single-head rebuild open and checks that the keyboard cannot reach the export controls, and that the finished export matches the new build.
- **Concurrent 2D edits (#163)** - Quantize and dedither now block competing image edits, imports and undo/redo until they finish, and stale asynchronous results (resize, crop, bake, swatch apply, imports) are discarded once the image or processing state changes. An open text draft is kept if processing produces no output. Brush, eraser and text edits not yet saved to history when processing starts are rolled back instead of staying on the canvas without an undo step, and a pending slider adjustment (from the keyboard or a just-released drag) is committed as soon as focus moves to another control instead of being refused by processing that starts on the same click. Playwright regressions cover each race.
- **Touch-up history (#153)** - Cropping right after a brush, eraser, or text touch-up keeps the visible edit instead of cropping the image from before it. Undo restores each of several rapid touch-ups even when their saves finish before the preview redraws. A touch-up that cannot be saved to history returns the preview to the latest saved edit, cancels later unsaved strokes, and lets new strokes be saved. Added browser regressions for cropping live touch-ups, batched saves, and failed saves.
- **First color height stability** - Preserve the first-layer offset when image changes recompute swatches, so valid color heights do not drift by a layer when the first-layer height is not a multiple of the normal layer height. Keep user-selected color order and heights when resizing adds or removes colors, keep the order chosen by the height reset, apply a First Layer Height change made without an image when the image returns, and keep other colors on normal layer increments. Added repeated-reconciliation, swap-plan and browser history, reset and no-image regression tests.
- **Oversized image imports** - Choosing or dropping an image beyond a conservative canvas budget now shows a localized error that names the image size and keeps the current image, undo history, and swatches. iPhone and iPad, including desktop browsing mode, use a lower pixel budget for compatibility with older Safari versions; the resize advice follows that budget. Thin panoramas beyond 32767 pixels still load when the browser supports their dimensions. Browsers with lower dimension limits are checked without allocating a full-size test canvas. Images remain importable when browser fingerprinting protection adds small amounts of canvas noise. The Loading Images and Troubleshooting guides explain recovery. Added unit coverage for dimension and area budgets, plus browser regressions for file-picker and drag-drop area rejection, iPhone/iPad limits, silent and throwing canvas failures, privacy noise on working and blank canvases, and valid panoramas.
- **Unreadable image imports** - Choosing or dropping a file that cannot be decoded as an image, including a truncated or partly damaged one, now shows a localized error in the 2D preview instead of failing silently or loading only part of the image. Truncated PNG, JPEG, and WebP files are detected from their file structure, so the macOS and Linux desktop apps, whose WebView otherwise decodes them partially, catch them too. The current image, its undo history, and its swatches are kept; previously the broken file replaced the current image in history. Image files that the platform reports without a file type are recognized by their extension. Non-image files use the same dismissible notice instead of a browser alert, and it closes when the image changes, including the next successful import, undo, edits, or removing the image. New imports are refused while quantize or dedither is running, so a finishing result cannot silently discard a newly chosen file. Stack Matrix photos go through the same check: a truncated or unreadable photo now reports that it could not be opened and keeps the photo already loaded, instead of loading only part of it. The Loading Images and Calibration Workflows guides describe this behavior. Added browser regression coverage for corrupt, truncated, and non-image files, for imports with no current image or no file type, for the notice closing after undo and redo, for drops during quantize, and for truncated and corrupt Stack Matrix photos, plus unit coverage for truncation detection and image file validation.
- **3D camera inside the model** - The 3D preview camera now stops at the model's surface instead of moving inside it, where the view went empty or clipped. Zooming in Perspective, panning in either projection, and zooming in Orthographic before switching back to Perspective all keep the camera just outside the model's bounding box, so flat prints can still be inspected up close. Close-ups also reduce an enlarged near clipping plane after an Orthographic zoom-out and projection switch, keeping nearby surfaces visible. Rebuilding a model now frames it the same way in Perspective and Orthographic view; Orthographic previously framed it about 15% tighter. The 3D guide describes the camera limits. Added framing, keep-out, orthographic-panning, near-clipping, and projection-switch regression coverage.
- **3D camera zoom when switching projections** - Returning from Orthographic to Perspective now keeps the zoom level set in Orthographic view, instead of jumping back to the distance the camera had before the switch. The camera keeps its viewing direction and target, and the visible depth range moves with it so zooming out does not clip the model or make stacked layers flicker. Rebuilding while in Orthographic view now frames the new model even after zooming. Added projection round-trip regression coverage.
- **Relief layer keyboard controls** - Arrow keys now move each Layer Preview handle by one physical print layer, including the first-layer boundary, without adding a rounding sliver at the top of taller models. Home/End and larger keyboard steps respect the selected range. Pointer positioning remains proportional to height. Added physical-boundary regression coverage and browser coverage for both handles, exact ten-layer moves, and rebuild recovery.
- **Reloading image files** - Choosing the same source image again reloads its original pixels after crop, resize, or other edits, instead of silently retaining the edited image. Added a browser regression for same-path reloads after resizing.
- **Desktop palette exports** - Save `.kpal` palettes through the native Save As dialog instead of WebView browser downloads, preserving browser downloads and surfacing write failures without changing saved palettes. Retry partial writes and treat stalled writes as failures with localized feedback; this applies to every desktop export saved through **Save As**, including images, models, profiles, and calibration files. Desktop saves write to a temporary file beside the chosen one and replace it only after the whole file is written, so a failed overwrite of an existing palette, profile, image, or model leaves the old file intact and removes the temporary file. Added cancellation, error, partial-write, overwrite-failure, and export-content regressions plus native replace/discard tests; recovery checks exclude automatic feedback dismissal.
- **Diagnostics folder (desktop)** - **Open folder** for Auto-paint diagnostics in Settings now shows its error when the system cannot open the folder, instead of counting as success as soon as the launcher started.
- **Cats Exact benchmark reproducibility** - The calibrated cats Exact benchmark from v4.2.0 passes again: an audit traced its stale replay expectation to intended prediction changes before refreshing it, and its fixture check now passes on fresh checkouts on every platform.

## v4.2.0 - 2026-10-19

### Upgrade notes

- **Saved smoothing settings carry over.** Smooth Meshing that was on becomes **Medium**, which builds the same geometry as before; Smooth Meshing that was off becomes **None**. Choose another strength and rebuild to change the result.
- **Rebuild Height dithering and Flat Paint models before printing.** Height dithering now produces neighboring-layer patterns when enabled, and Flat Paint resolves diagonal color contacts differently, so rebuilt previews and exports can differ from 4.1.0 results. Check the new model in your slicer.
- **Opening files from the desktop needs an installed app.** Desktop packages register `.kfil`, legacy `.kapp`, and `.kpal` files with Kromacut; portable Linux AppImages open them only after desktop integration. Existing profiles and palettes remain compatible.

### Added

- **Legal pages in Settings** - Privacy & local data and Terms & conditions are accessible from Settings in both the web and desktop apps. Links follow the selected language and open in a new browser tab or the desktop system browser, keeping the workspace open.
- **Smooth Meshing with Flat Paint** - All smoothing strengths now work with face-down and face-up Flat Paint. Shared color boundaries, carrier, and backing stay joined while the slab remains flat. Small shared joins resolve diagonal corner contacts without overlapping color regions. Boundary preparation and cap generation yield to keep dense images and long slabs responsive. Ordinary smooth meshing retains its previous geometry. Updated localized usage and export guides. Print instructions and 3MF metadata record the built strength; added topology, responsiveness, export, and workflow regressions.
- **Smooth Meshing strengths** - Choose None, Minimal, Medium, or Aggressive for preview and exported geometry. Medium preserves the previous enabled result; saved on/off settings migrate to Medium/None. Aggressive smooths remaining diagonal stair steps with a stable finishing pass inside the existing movement limit, while avoiding redundant boundary-map copies between passes. Print instructions and 3MF metadata record the built strength. Added topology and export regression coverage for every preset, strength-ordering checks across diagonal orientations, and a repeatable comparison benchmark.
- **Desktop file associations** - Desktop packages register `.kfil` and legacy `.kapp` filament profiles and `.kpal` palettes with Kromacut file icons. Opening a file launches Kromacut or delivers it to the existing window, imports through the normal validation/migration and calibration-preservation rules, and selects the resulting saved item, including existing content duplicates. External imports wait until an open palette editor, calibration dialog, profile Rename/Save New form, or filament-row edit is finished or cancelled, preserving drafts and the profile being edited. Name/HD inputs, color and TD-conversion popovers, and pending debounced color updates hold both profile and palette imports; committed changes then use the normal unsaved-edit confirmation. Overlapping manual and desktop imports merge with the latest saved list, preserving files imported while a manual read is pending. Late Palette Proof saves merge into the original profile's latest data without removing newer imports, and cannot recreate a deleted profile or attach old evidence after its filaments change. Multi-profile batches load the final saved version after duplicate handling and later updates. Profile opening protects unsaved filament edits, including newly applied calibration measurements, with a confirmation dialog; unreadable, invalid, oversized, or unpersistable imports report an error. Linux packages include MIME definitions, file-forwarding launchers, document icons, and cache refresh scripts; portable AppImages require desktop integration. Added native queue, import, packaging, and browser regression coverage, including overlapping manual/desktop imports, late proof saves after closing or changing their owner, batch selection, imports queued during editing, saving/cancelling profile forms, and retrying after a profile save failure.
- **README video guides** - Linked the Kromacut tutorial and project introduction in side-by-side video cards with thumbnail previews.

### Changed

- **README organization** - Reworked the README into a concise product overview with a two-column grid of six finished prints, shorter feature descriptions, and direct documentation and download links. Kept community badges in the header, removed the obsolete TD test-image example, and separated desktop downloads from development setup.

### Fixed

- **Flat Paint preview and layer inspection** - Unsmoothed color regions now share diagonal-contact repairs instead of expanding independently and overlapping on the flat artwork face. Precision-sensitive corner repairs now triangulate as smaller pieces with the same footprint, fixing aborted face-up builds that left only dark backing and no layer slider. Failed builds clear incomplete geometry and show an error. Layer Preview cuts through merged backing and color parts one physical layer at a time, including keyboard stepping and wireframe inspection, while exports retain the complete model. Explicit builds regenerate unchanged inputs and restore the full preview and camera instead of leaving a cached mesh or cut on screen. Build progress explicitly counts mesh parts; the Model badge shows physical print layers, including the clear carrier when present. Added shared-boundary, precision, layer-cut, export-preservation, and browser recovery regressions.
- **Desktop development startup on Windows** - Vite no longer watches native sources or Cargo build output, preventing intermittent `EBUSY` crashes when F5 starts the frontend while Rust executables are being linked. Dependency scanning starts from the app entry page instead of generated HTML. Tauri continues to watch native source changes.
- **Height dithering in 3D Auto-paint** - Restored fractional height targets before error diffusion, so enabling Height Dithering can produce neighboring-layer patterns in both preview and exports. Dithering stays local to the selected printable layer, preserves exact calibrated matches and protected boundaries, and leaves ordinary matching unchanged when disabled. Added regression coverage for fractional targets, calibration safeguards, effective line width, and rebuilt STL/3MF geometry.
- **Landing showcase artwork credits** - Original artwork credits such as NASA/JPL link to their sources again in every language; the translated credit used a tag name that rendered an empty link beside plain text. A translation check now rejects tags that cannot hold linked text; landing browser tests now cover every linked credit and the footer language selector before the sticky mobile launch button.

## v4.1.0 - 2026-09-26

### Upgrade notes

- **Existing profiles and calibration records remain compatible.** Saved Stack Matrices retain their original dimensions and recipes; the one-layer foundation and grouped layout apply to newly generated matrices. Back up important profiles as usual.
- **Printable-detail cleanup is now more conservative.** The saved omission preference remains enabled if you previously enabled it, but now removes only eligible isolated color specks. Rebuild and check the slicer preview to see the updated result.
- **Language changes do not change print data.** Select a language in Settings or on public pages; artwork, filament profiles, physical dimensions, and generated geometry remain unchanged.
- **Linux delta updates start with this AppImage.** Older AppImages without embedded update information need a one-time manual download. Compatible external update tools can then use the matching `.zsync` asset; the in-app update notice still opens the release page. AnyLinux packaging is not part of this release.

### Added

- **Release consistency checks** - Builds validate app, native, lockfile, and update-feed versions together with dated changelog entries and translated release notes. Native release jobs reject mismatched tags and branch dispatches before building. Website deployment waits for the matching published desktop release, then uses the release commit so update notices do not advertise unavailable installers. Regression coverage checks version drift, incomplete metadata, and deployment gating.
- **Linux AppImage delta updates** - Release builds embed stable-channel update information and publish a matching `.AppImage.zsync` asset for compatible tools such as AppImageUpdate. Release checks validate the embedded location, target filename/URL, size, checksum, and sidecar structure before publication. Older AppImages without update information require a one-time manual download; the in-app update notification remains download-page based. Other package formats and Linux compatibility targets are unchanged.
- **Twelve-language interface and guides** - Added i18next language selection using the existing shared Select controls in Settings and on public pages for English, French, German, Italian, Romanian, Spanish, Japanese, Simplified Chinese, Hindi, European Portuguese, Ukrainian, and Bengali. Compact public-page selectors match footer-link styling, with the landing selector aligned within the responsive footer navigation. The choice is saved locally, can follow the system language, and updates without resetting artwork, profiles, print settings, or built geometry. App controls, accessibility labels, errors, print instructions, all fifteen guides and their diagrams, landing pages, Privacy, and Terms have localized resources. Language-prefixed public links preserve stable document anchors and provide translated static HTML, metadata, sitemap entries, and language alternatives. Browser install descriptions keep the same installed app identity, and the desktop update feed carries translated release notes while retaining compatibility with older clients. Locally bundled script-appropriate fonts also travel inside full-size translated SVGs. Coverage checks reject missing resources, altered guide structure, stale diagram measurements, and untranslated UI literals; browser, native, and export regressions check language switching, mobile layouts, desktop save dialogs, and unchanged physical output. Unknown diagnostic text is preserved rather than reinterpreted through generic UI templates.
- **Terms and conditions page** - Added `/terms` with landing-footer navigation, reciprocal Privacy links, canonical metadata, a sitemap entry, and readable static HTML. The terms explain AGPL software rights, artwork and export responsibilities, print checks, local backups, Reddit/Discord help, optional Patreon support, and legally bounded warranty wording. Shared legal-page presentation preserves accessible email reveal/copy controls and mobile layouts, with route and browser regression coverage.
- **Privacy and local-data page** - Added `/privacy` and a landing-page footer link to normal builds, including readable static HTML, page metadata, a sitemap entry, and section navigation. The notice explains local storage, hosting and email providers, international processing, six-month manual correspondence reviews, privacy rights, and complaint routes. Click-to-reveal public email replaces its button and hint with the focused address link and Copy action; the literal address stays out of initial HTML and built JavaScript. Mobile, keyboard, clipboard, static-page, and route checks cover the page. Internal legal review notes stay separate from the public notice; email obfuscation is not bot-proof protection.
- **Locally hosted fonts** - Bundled the existing Oxanium, Source Code Pro, and Source Serif 4 fonts with their licenses so the website and desktop app retain their typography without contacting Google Fonts.
- **Sticky mobile launch button** - The landing page keeps an Open Kromacut action at the bottom of phone-sized screens after the header button scrolls away. It hides again at the top and stays off desktop layouts, the editor, and documentation. Safe-area spacing keeps footer links reachable, with browser coverage for scrolling, resizing, keyboard access, themes, and navigation.
- **Custom 404 page** - Broken links now show a responsive, light/dark error page with a custom layered-color 404 illustration and colored two-arm corner accents floating above the lettering, directly over the build plate's corners, a split desktop layout, compact mobile composition, and clear app, homepage, and documentation recovery links. Unknown documentation pages no longer silently show the first guide. GitHub Pages receives the same design in a standalone, search-index-excluded `404.html` that works without JavaScript. Regression coverage checks direct-link status, recovery links, desktop/mobile layouts, decorative-art accessibility, and in-app documentation navigation.
- **Illustrated feature guides** - Expanded the 3D and 2D documentation with control-by-control explanations, physical layer and color examples, calibration workflows, and full-size vector illustrations. The HD guide includes a real eight-filament wedge photograph, its recorded layer settings, and guidance to read physical patches rather than photo colors. The guides distinguish preview-only controls from image and geometry edits, describe settings that interact, and explain what must match the slicer. Mobile navigation collapses to leave room for reading. Documentation checks cover navigation, image assets, and responsive rendering.

### Changed

- **Effective line width in print settings** - Moved the existing control into **3D Print Settings**, retaining its saved value and including it in the section reset and modified-state indicator. Removed the separate reset button and helper description.
- **Adaptive Stack Matrix calibration** - New boards use a maximum color-stack thickness instead of a fixed 3–6-layer recipe depth, with up to 64 regular layers. The foundation is only the effective first print layer, without opacity-based thickening; shorter recipes use backing padding inside the color region to preserve a flat photographic surface. The UI shows foundation + color-region height, total height, and print-layer count, with a reminder that thin backing is not guaranteed opaque. Selection uses compatible completed measurements to seek new color, thickness, and filament-transition coverage, while retaining exploratory and reference patches. Similar recipes are grouped to reduce fragmented same-color toolpaths without claiming fewer swaps or a measured time saving. A material-change budget constrains planning without claiming a slicer time guarantee. Existing boards remain readable and re-export with their original foundation, cell positions, and recipes. Regression coverage checks adaptive selection, grouped layout, one-layer foundations, saved-data compatibility, padded recipe predictions, flat manifold exports, and the browser save workflow.

### Fixed

- **Desktop Hiding Distance downloads** - Restored calibration STL/3MF downloads in the desktop app using Save As. Wedge exports show a busy state, report write failures, and retain the previous downloaded plan when saving is cancelled or fails. Regression coverage checks both formats and browser downloads.
- **Over-aggressive printable-detail cleanup** - Width checks now account for pixel boundaries and preserve connected regions with a wide core, avoiding whole-pixel rounding and diagonal false positives. Auto-paint's At-risk/Result preview distinguishes warnings from actual removals. The renamed **Omit isolated color specks** option only replaces colors used exclusively in tiny compact specks enclosed by one wider color; thin linework, connected detail, and ambiguous regions stay intact. Matching, preview, and export share the same cleanup without editing the 2D source. Regression coverage checks detail conservation, saved line-width settings, and browser behavior. This remains an image-only estimate, not a model of physical material layers or slicer toolpaths.

## v4.0.0 - 2026-09-10

### Upgrade notes

- **Back up important filament profiles before upgrading.** Legacy photo-based opacity-calibration records are no longer used and are removed on load; affected filaments should be recalibrated with the new wedge workflow. This does not refer to the new Stack Matrix photo measurements.
- **Regenerate Auto-paint results before printing.** The updated optical model and layer planning can change predicted colors, stack heights, and swap plans. Check the new instructions against your slicer settings.
- **TD is now frontlit Hiding Distance (HD).** Older uncalibrated values are converted once on load or import. Conventional backlit/lithophane TD remains an accepted input and is converted to HD; do not manually rescale already-migrated profiles.
- **Preview colors remain predictions, not guaranteed print matches.** Calibration evidence and confidence help identify better-supported estimates, but results still depend on the filament, printing conditions, and lighting.

### Added

- **Stack Matrix calibration** - Print many fixed-depth filament recipes on one board, then photograph and align the result to measure their colors. Choose 2–8 filaments, recipe depth, capacity, and backing; Kromacut prints every combination that fits or selects a color-diverse subset using the HD model. The photo tools include orientation markers, rotation, precision alignment, a projected grid, and corrected previews, with explicit review for uncertain alignment and optional reference-marker correction.
  Compatible matrices supply measured colors and bounded estimates for nearby recipes. Broader optical fitting must improve held-out measurements; unsupported combinations retain conservative estimates. Derived fitting leaves saved HD values, raw measurements, and physical export colors unchanged. Same-ID legacy imports cannot erase newer appearance evidence.
  Saved boards remain attached to their owning profile and retain their recipes, regular and first-layer heights, and measurements. New boards follow the current 3D print settings. Plans survive restarts and can be re-downloaded; completed boards can be rephotographed or deleted. Desktop exports use Save As, and cancelled or failed saves do not register a new plan. Calibration 3MFs sanitize invalid characters in filament names.
- **Palette Proofs** - Export a job-specific 3MF of reachable candidate stacks for selected image colors. Record the closest patch, ties, or **None**, with **Best available**, **Close**, or **Dead on** match quality. Draft results persist across restarts. **Continue targets** tests nearby untried challengers; **New targets** explores other colors, without padding exhausted rows with unrelated candidates. Proofs retain their original settings and can be reopened, re-downloaded while compatible, or deleted. Judgments provide bounded appearance corrections without changing HD calibration or physical filament assignments; broader fits require held-out improvement.
- **Preserve color separation** - Enhanced matching can assign distinct image colors to distinct printable colors within a hard predicted ΔE limit. Strict mode rejects incomplete results; otherwise unmatched colors merge into valid surviving matches. Results distinguish **Exact optimum**, **Best found**, and **Partial palette**, report preserved colors and repeats, and block printing when no valid mapping exists. The search removes unnecessary filament repetitions. This option and Height dithering are mutually exclusive.
- **Prediction confidence** - Printable colors report whether they come from exact recipe measurements, interpolation, fitting, or simulation. Matching considers evidence strength alongside predicted color error without weakening the separation limit or overriding Dead-on anchors.
- **Printable feature-size preview** - Inspect detail at the selected effective extrusion width. The At-risk/Printable preview shows narrow regions and likely neighboring-color takeover. Optional **Omit at-risk colors from matching** applies that substitution throughout matching, preview, and export; isolated regions without a defensible replacement retain their original color. The same line-width setting controls height-dither block size. This is a printability estimate, not a substitute for checking the slicer.
- **2D touch-up tools** - Added palette-safe Brush, Eraser, Fill, Text, and color picking. Text can be moved, resized, and wrapped; edits support undo while image adjustments remain non-destructive.
- **3D inspection and color modes** - Added Color accurate, Shaded, Transparent, and Wireframe views, plus a Simulated/Physical filament-color toggle. Color accurate displays the selected swatches without lighting or tone-mapping changes; it does not guarantee a physical color match. These remembered display options never change exported geometry or materials.
- **Carrier-free Flat Paint** - The experimental Flat Paint workflow now supports face-up prints without a clear carrier layer. Normal color-stack order is retained over backing, with visible blends aligned at the flat top surface and no artwork mirroring. Preview, exports, and instructions follow the selected orientation.
- **Landing page and web routing** - Added a responsive landing page at `/` and moved the browser tool to `/app`, preserving same-origin saved data and `/docs/...` links. Includes returning-user launch preferences, themes, desktop downloads, search metadata, and direct-route support. Settings provides a direct link to documentation.
- **Community showcase** - Six responsive project cards combine sixteen preview, slicer, and finished-print images: King of Hearts, Hobbits and Dragons, HOPE, Titan, Batmanga, and Naruto. Captions distinguish predictions from physical results and include creator credits, available source links, and full-size views.
- **Collapsible controls** - Settings groups in 2D and 3D can collapse while retaining important status and quick actions. Their state is remembered.
- **Filament templates and palette tools** - Added unofficial Bambu Lab PLA Basic supplier palettes and read-only filament templates with estimated HD values. Templates can be saved as editable profiles. Built-in, supplier, and custom palettes can be cloned; custom colors support names and persistent enable/disable flags. Older palette files remain compatible, and migration to the expanded built-in catalog retains custom palette and profile selections.
- **HueForge spool import** - Import CSV or TSV spool libraries with flexible columns, quoted fields, multiline values, and a UTF-8 BOM. Names, brands, colors, and spool UUIDs are retained, with duplicate UUIDs made independently editable.
- **Calibration documentation and community links** - Added an illustrated guide to HD, wedge calibration, Palette Proofs, and Stack Matrices, plus Reddit links in Settings and the README.
- **Experimental multi-plate switch** - Added a remembered preview toggle and animation. It is explicitly unfinished and does **not** split images or change generated prints.
- **Developer diagnostics and validation** - Optional desktop recording captures Auto-paint settings, evidence, progress, and final stacks without the source image or changes to optimizer selection. It is off by default. Offline tools create frozen diagnostic print bundles, replay predictions against preserved recipes, and evaluate withheld recipes, filament pairs, and boards. Reports distinguish model estimates from photographed evidence and disclose shared-photo limitations; these tools do not modify saved calibration.
- **Regression and performance coverage** - Added deterministic stack fixtures, printable-layer and export checks, prediction-consistency and held-out-validation tests, reproducible optimizer benchmarks, and browser coverage for calibration, persistence, exports, and the landing page. Color-quality tests assess predicted colors at printable layer heights, not independently measured print accuracy.

### Changed

- **Frontlit wedge calibration and HD** - Replaced the legacy photo-based opacity workflow with camera-free printed wedges and adjacent opaque reference rails. Quick reads measure scalar HD; additional bases refine a constrained channel estimate. Partial sessions save only completed filaments, and editing a calibrated swatch temporarily disables its calibration without deleting it. STL and multi-material 3MF exports retain the settings used to print the wedge. HD storage semantics were introduced in profile schema v2 and are retained in v3, which also preserves validated appearance evidence.
- **Auto-paint optical model** - Blending now uses linear-light sRGB and substrate-aware HD estimates. Wedge refinements remain local to tested bases; compatible Stack Matrix evidence can support richer fits within measured thickness ranges. Interpolation and measured-prefix corrections fade outside their support, with conservative estimates used beyond it.
- **Auto-paint matching and search** - Scoring, preview, and export now share the final layer-snapped, height-limited stack. Only results matching the current layer settings are used for slicing. Matching evaluates predicted CIEDE2000 color error at printable heights, considers poorly matched colors and prediction confidence, and reuses the selected layers in the preview. New Fast, Balanced, Thorough, Deep, and Exact effort tiers replace older algorithm choices, with repeat limits, transition detail, stable seeds, deterministic beam-search tie-breaking, and search progress. Saved algorithm selections migrate to the nearest tier.
- **Performance** - Reduced startup, 3D-tab, calibration, and optimizer overhead through worker offload, deferred preparation, bounded caches, and lower-allocation processing. Completed work is reused when inputs are unchanged, while deterministic stack and export results are preserved.
- **Results display** - Transition Zones includes a proportional stack bar and compact height rows. Calibration confidence and optimizer status are easier to scan.
- **Height dithering** - Replaced Floyd-Steinberg with an error-conserving Stucki kernel while retaining block sizing and edge protection.
- **Dependency security updates** - Updated Tauri to 2.11.1 to address a Windows IPC origin-confusion issue, alongside Rust dependency and development-tooling updates. The production npm audit is clear; remaining npm findings are confined to development tooling.

### Fixed

- **Desktop file exports** - Filament-profile `.kfil` exports use Save As, handle cancellation without reporting success, and surface write errors. Large 3MF exports stream XML in bounded chunks to avoid desktop WebView read and string-size failures.
- **Profile and palette persistence** - Failed storage writes no longer report success or replace working state. Imports validate hiding distances and duplicate filament IDs; legacy stored ID collisions are repaired without dropping filament rows, while ambiguous appearance evidence is discarded.
- **Remembered print settings** - Saved Auto-paint settings load before persistence can replace them with defaults. Unsaved filament edits remain authoritative, Max Height and wedge layer height are remembered, and Reset Print Settings also resets Smooth Meshing.
- **Max Height and foundation opacity** - Height caps round down to printable boundaries; compression and trimming preserve the foundation's opacity minimum, and impossible foundations are rejected.
- **Auto-paint edge cases** - Center and Edge priority use actual image regions. Blank seeds, cache inputs, zero-HD limits, and the 500-layer ceiling behave consistently.
- **Crop controls** - Crop overlays no longer block Save, Cancel, or the image-size controls.
- **Smooth 3MF integrity** - Validate and, where needed, retriangulate smoothed faces at export precision to prevent pinhole open or non-manifold edges in large exports. STL exports were unaffected.

## v3.1.0 - 2026-06-18

### Added

- **Orthographic camera toggle** - Added a camera toggle button to the 3D preview toolbar that switches between perspective and orthographic projection. The button shows the current mode and preserves the camera position and depth range when toggling. The selected mode persists across page refreshes.
- **Flat Paint mode (experimental)** - Added a Flat Paint option to Auto-paint that builds a uniform, face-down slab: each pixel column's layer order is reversed so the artwork sits flat against the build plate (pre-mirrored for face-down printing) under a transparent carrier layer, the back is filled with the foundation filament so every layer has the full footprint, and 3MF export merges the parts into one object per physical filament for AMS/toolchanger printers. Includes flat-mode print instructions, a performance warning for tall stacks, mutual exclusion with Smooth Meshing, and regression tests covering the layout, meshing, STL compaction, and 3MF grouping.
- **Desktop update settings** - Added desktop-only settings to manually check for updates and control whether update notices run on startup.
- **Next-best-color suggestion** — "Suggest next filament" button in the Auto-paint panel recommends the single filament addition that would most reduce the average color error (ΔE) across the image. The result card shows the suggested hex color, a recommended starting TD, an estimated ΔE improvement, the proportion of image pixels that benefit, and an isolation score. Clicking "Add to filaments" inserts the suggestion directly into the filament list with a `Kromacut-Suggestion-NN` name. This is an inventory-planning heuristic — re-run auto-paint after adding the suggestion to see the actual result.

### Changed

- **Header settings dialog** - Replaced the standalone theme toggle with a centered settings dialog that contains compact System, Dark, and Light theme options plus the current app version.
- **SEO-friendly docs URLs** - Documentation now uses real `/docs/...` URLs with per-page metadata, generated static HTML pages, a sitemap, and robots.txt output.

### Fixed

## v3.0.0 - 2026-06-01

### Added

- **In-app user documentation** - Added a bundled Markdown Docs view with a conventional guide table of contents, per-page tables of contents, stable heading links, header brand navigation back to the app, cross-document navigation, and end-user guides for the image-to-3D-print workflow
- **2D image resolution resize** - Added a 2D Resize Image tool for downscaling the current image by percentage before color reduction or 3D model generation
- **Filament profile renaming** - Added a rename action for saved Auto-paint filament profiles
- **Pre-build model size estimate** - Added an estimated 3D model size to the Pixel Size setting, shown as a blue input-height estimate beside the input when space allows so users can preview footprint and stack height before building the model

### Changed

- **Project license** - Kromacut is now licensed under `AGPL-3.0-only` instead of MIT so redistributed or hosted modified versions must stay open under the same copyleft terms
- **Web metadata** - Improved the page title, search description, canonical URL, social preview tags, and web app manifest metadata for hosted Kromacut pages
- **Filament profile extension** - Auto-paint filament profile exports now use `.kfil` by default while continuing to import legacy `.kapp` files
- **Smooth meshing performance** - Smooth mesh generation now uses one fast welded-grid algorithm with deterministic boundary-chain smoothing in a bounded sub-pixel envelope and fan-triangulated caps instead of contour tracing and cap cleanup, avoiding hangs and browser memory blowups on complex image layers

### Fixed

- **Desktop update notices** - Fixed the Tauri desktop update checker so it runs without requiring the disabled global Tauri API, reports when the release endpoint differs from the installed app, uses a solid notification surface, and opens the GitHub releases page from the download button
- **Windows desktop image drop** - Disabled Tauri's native webview file-drop interception so dragging image files onto the 2D canvas can reach the app's HTML drop handler on Windows
- **Smooth meshing layer coverage** - Smooth meshing now applies to every generated layer without mesher substitution state
- **Smooth STL export** - STL export now preserves smooth layer geometry instead of compacting smooth builds back into square-pixel heightfields
- **Manual 3D build trigger** - 3D print settings, including the smooth meshing toggle, no longer start or cancel preview mesh generation unless the user clicks **Build 3D Model**

## v2.6.0 - 2026-05-17

### Added

- **Meshing integrity tests** - Added unit coverage for greedy and smooth mesh generation, including the default logo image, manifold edge checks, winding/orientation checks, degenerate triangle checks, and multiple layer settings
- **Image fixture meshing coverage** - Added dedicated test fixtures for the 1024px logo source and a large GitHub issue JPEG, covering meshing and 3MF export topology with real image-derived masks
- **3MF layer-count export tests** - Added fixture-backed regression tests using saved `.kapp` filament profiles to verify generated layers, 3MF mesh objects, assembly references, build items, and slicer metadata parts stay in sync
- **3MF filament color export tests** - Added regression coverage that verifies exported base materials, project filament settings, mesh material indices, and slicer extruder metadata match the physical filament colors without missing colors or color-count explosions
- **Final export manifold tests** - Added 3MF and STL topology checks across both image fixtures, all saved filament profiles, both greedy and smooth meshers, and an 8-color auto-paint logo regression to catch boundary edges, non-manifold edges, and inverted normals after export serialization
- **Progress regression tests** - Added coverage for quantize, dedither, 3D model build, large-mesh 3MF/STL export, and image algorithm progress callbacks so progress percentages advance through their real work stages without going backwards
- **Browser export flow tests** - Added Playwright coverage for the normal image-to-print flow across quantization, dedither, auto-paint profiles, 3D mesh builds, STL downloads, 3MF downloads, export timing, browser memory samples, STL triangle counts, compact heightfield quad breakdowns, strict preview port handling, and auto-paint worker settling
- **Layer preview filament bar** - Added physical filament color segments, swap hover details, and a lower trim handle to the 3D layer preview bar

### Changed

- **3D preview lighting** - Reworked the 3D view shading to use flat face normals with balanced directional fill lighting, reducing fake shadow bands on flat meshed surfaces while keeping model depth and saturated filament colors readable
- **Export memory shape** - STL export now writes chunked binary parts instead of one huge contiguous buffer, and 3MF export now uses flat coordinate storage, typed triangle chunks, and chunked XML joins to reduce peak browser memory during large exports
- **STL export size** - Browser-generated STL exports now reuse Kromacut layer-mask metadata to write an exact fused heightfield surface where possible, avoiding internal layer faces while preserving a manifold printable shell
- **3MF package size** - 3MF exports now use DEFLATE compression to reduce generated archive size
- **Progress overlays** - Long-running progress cards now show elapsed time, estimated time remaining, current step labels, and step counts in a more polished layout
- **Agent guidance** - Refocused `AGENTS.md` on Kromacut-specific domain rules, topology/export caveats, persistence boundaries, testing guidance, and when agents should update the changelog

### Fixed

- **Slicer-safe 3MF and meshing topology** - 3MF export now preserves shared vertex connectivity for non-indexed preview geometry while keeping separate colored layer objects, and greedy/smooth meshing now avoids degenerate cap triangles and inverted hole wall winding that could trigger non-manifold or missing-layer slicer warnings
- **Auto-paint smooth 3MF topology** - 3MF export now welds raw Kromacut export vertices at serialized precision, smooth meshing rejects cap triangles that collapse during 3MF coordinate rounding, and diagonal-only pixel contacts are bridged during meshing, preventing non-manifold edges in the 8-color logo regression
- **Desktop large-file saves** - Native STL/3MF/PNG saves now stream blob data to disk in chunks instead of sending one huge array through Tauri IPC, avoiding large-export `RangeError: Invalid array length` failures on Windows
- **Smooth meshing footprint safety** - Smooth corner cuts and simplification shortcuts now stay inside the source pixel footprint without running support-repair or clipping passes during smooth layer generation
- **3MF smooth layer packaging** - Smooth layers now export as one manifold mesh object per non-empty color layer, and auto-paint exports use the intended physical filament colors instead of the preview's virtual blend colors
- **Smooth mesh build progress** - 3D build progress now stays monotonic while smooth layers are generated
- **3MF export progress** - 3MF export progress now reports explicit geometry collection, vertex writing, triangle writing, and zip compression phases instead of reusing an earlier percentage range
- **2D processing progress** - Quantize and dedither progress bars now display their staged producer progress directly instead of masking backwards updates in the app shell
- **Auto-paint worker cancellation** - Auto-paint now cancels stale worker requests, surfaces worker errors, and prevents accidental exhaustive optimization above its safe filament count instead of leaving the 3D build button stuck on `Computing...`
- **Progress bar fill accuracy** - Determinate progress bars now update without width-transition lag, keeping the blue fill aligned with the displayed percentage during dedither, export, and mesh generation
- **Print setting decimal inputs** - Pixel size, layer height, and first-layer height fields now allow partial decimal edits like `0` and `0.` before committing or clamping to valid print settings
- **Progress step feedback** - Long-running overlays now show separate overall and current-step progress bars across quantization, dedither passes, mesh generation, STL export, and 3MF export; exports also give the browser a frame to render the overlay before heavy work starts and keep very fast exports visible briefly
- **Compact STL topology** - Fused heightfield STL exports now triangulate conforming surface boundaries and repair diagonal corner contacts, preventing non-manifold edges in large 4-color image stacks
- **Layer preview exports** - STL and 3MF exports now include every generated physical layer regardless of the 3D preview trim range, preserving complete models and correct filament color mapping

## v2.5.0 - 2026-05-03

### Added

- **Calibration test patches STL** — Download button in the TD calibration wizard's print step generates a ready-to-print STL of all test patches (2, 4, 6, 8, 10 layers) as a single connected model, sized to the current layer height setting
- **White-reference TD calibration** - The calibration wizard can now capture a measured backlight white reference so TD fitting normalizes against the real light source instead of assuming pure `255,255,255`
- **Calibration image sampler** - Upload a photo or screenshot and click directly on it to sample RGB values into either the white reference or the current measurement fields
- **3D smooth meshing** - Optional smooth meshing mode that softens voxel stair-steps into smoother edge contours for cleaner 3D print geometry
- **Desktop Save As exports** - Tauri builds now use native Save As dialogs for PNG, STL, and 3MF exports, then confirm the saved path after writing the file

### Changed

- **Calibration wizard Step 2 UI** - The measurement popup is now wider and less cramped, with clearer sampler targeting, live RGB previews, cleaner measurement cards, and improved status callouts
- **Windows installer packaging** - Windows releases now ship NSIS setup installers only, with a normal online installer and a larger offline WebView2 installer variant
- **Release notes automation** - The native app release pipeline now reads the matching version entry from `CHANGELOG.md` and publishes it in the GitHub release body

### Fixed

- **Calibration persistence and refresh** - White reference data is preserved with filament calibrations and profile/worker refresh logic now picks up calibration metadata changes even when the final TD value stays the same
- **Smooth meshing with height dithering** - Height-dithered layers now keep their top and bottom caps when smooth meshing is enabled, preventing walls-only/non-manifold-looking layer artifacts

## v2.4.0 - 2026-04-05

### Fixed

- **Linux binary name** — Tauri Cargo package renamed from `app` to `kromacut`, fixing the installed binary being `/usr/bin/app` on Debian instead of `/usr/bin/kromacut`
- **3D settings lost on mode switch** — Enhanced color matching, repeated swaps, height dithering, and dither line width are now preserved when switching between 2D and 3D modes; settings are also restored across page reloads via localStorage

### Added

- **DevTools in release builds** — Right-click → Inspect is now available in packaged Tauri builds via the `devtools` feature flag
- **Filament names** — Each filament in the auto-paint list now has an optional name field; defaults to `Filament #<hex>` and updates live with color changes until a custom name is set; names are saved in filament profiles and backward-compatible with old profiles ([#21](https://github.com/vycdev/Kromacut/issues/21))

### Changed

- `.claude/` directory removed from git tracking
- Removed deprecated `baseUrl` from `tsconfig.app.json` (redundant with `paths` in bundler mode)

## v2.3.2 - 2026-03-13

### Added

- **Native desktop app** — Tauri-based builds for macOS (Apple Silicon + Intel), Windows, and Linux
- **Filament calibration wizard** — Measure accurate TD values from physical test prints with confidence scoring
- **Advanced optimizer** — Simulated annealing and genetic algorithms for finding optimal filament ordering
- **Region weighting** — Prioritize accuracy in center or edge regions during auto-paint optimization
- **Auto-paint Web Worker** — Optimizer runs off the main thread with debounced dispatch and cancellation
- **Update checker** — Desktop app checks `kromacut.com/version.json` for new versions
- **Theme persistence** — Dark/light mode choice saved to localStorage
- **Sticky Build 3D Model button** — Stays visible when scrolling through settings
- GitHub Actions release workflow for automated multi-platform builds
- GitHub Actions deploy workflow triggers on version tags

### Changed

- `filamentCoverage` confidence metric now uses deltaE-based color matching instead of filament-count heuristic
- Calibration quality metric uses actual filament calibration data instead of hardcoded value
- Region weights integrated into optimizer scoring via `applyRegionWeightHeuristic`
- CSP properly configured for Tauri (whitelists `kromacut.com` and Google Fonts)
- Vite base path set to `/` for custom domain deployment
- Docs (`TAURI.md`, `UPDATE_CHECKER.md`) moved to `docs/` folder
- README updated for multi-platform support with correct release links

### Fixed

- `package-lock.json` version synced to match `package.json`
- Google Fonts blocked in Tauri production builds due to missing CSP directives
- `useAutoPaintWorker` firing excessively due to unstable object references
- Build 3D Model button had transparent gap at top of scroll container

## v2.2.0 - 2026-02-15

### Added

- **Auto-paint mode** — Define filaments with color and Transmission Distance, automatic Beer-Lambert optical blending computes optimal layer stacks
- **Enhanced color matching** — Optimizer evaluates filament orderings for best color reproduction
- **Repeated filament swaps** — Allow filaments to appear multiple times in the stack for intermediate blended colors
- **Height dithering** — Floyd-Steinberg error diffusion for smoother tonal transitions
- **Filament profiles** — Save, load, import/export (`.kapp` files) auto-paint configurations
- **Transition zones** — Automatic calculation of vertical zones where filament colors blend
- **Processing overlay** — Unified progress indicator for quantization and dedithering
- **Build warning dialog** — Warns before building 3D geometry when layer count or pixel count is high
- **Resizable splitter** — Draggable two-pane layout with percentage-based sizing
- Print settings persistence to localStorage
- Auto-paint state persistence to localStorage

### Changed

- Refactored hooks architecture — business logic extracted into custom hooks (`useSwatches`, `useQuantize`, `useThreeScene`, `useAppHandlers`, `useImageHistory`, `useFilaments`, `useProfileManager`, `useColorSlicing`, `useSwapPlan`, `useProcessingState`, `useBuildWarning`)
- Greedy meshing algorithm made async with periodic yielding for UI responsiveness
- 3MF export enriched with layer height, first layer height, and filament colors

## v2.0.0 - 2025-12-01

### Added

- **3MF export** — Multi-material export with per-color objects and slicer metadata
- **Layer-by-layer preview slider** — Interactive height slider to visualize print buildup
- Greedy meshing with separate wall generation to prevent T-junctions
- Slicer first layer height setting
- Model dimension display in 3D view

### Changed

- Complete 3D engine rewrite with BufferGeometry per-face triangles
- Wall generation based on pixel occupancy to reduce banding
- Texture uses `NearestFilter` with disabled mipmaps for crisp pixel mapping

### Fixed

- Non-manifold edge prevention
- Color swap instruction accuracy
- Inverted normals in mesh generation

## v1.0.0 - 2025-10-01

### Added

- Image upload with drag-and-drop support
- Color quantization (posterize, median-cut, K-means, octree, Wu algorithms)
- Dedithering (median-filter smoothing pass)
- Inline color pickers for palette tweaking
- Per-color slice heights with drag-and-drop reordering
- Live 2D canvas preview and 3D stacked preview (Three.js)
- Binary STL export
- Plain-text print instructions with copy-to-clipboard
- Image adjustments (exposure, contrast, saturation, etc.)
- Undo/redo history for image operations
- Dark/light theme toggle
- Predefined color palettes
