---
title: Auto-paint controls
slug: auto-paint
order: 62
description: Filament inputs, printable detail, matching, height constraints, and confidence.
---

# Auto-paint controls

Auto-paint predicts thin filament layers over one another and chooses printable heights for the prepared image. Several visible colors can come from different thicknesses of one physical filament. Twenty image colors therefore do not necessarily need twenty spools.

Auto-paint is the first tab in 3D, and new users start on it. Kromacut remembers whether you last used **Auto-paint** or **Manual**. Set [physical size, layer heights, and effective line width](3d-mode#3d-print-settings), add filaments you can actually load, wait for calculation, then **Build 3D model**. Inputs recalculate automatically; displayed geometry updates only when you build.

With no filaments yet, choose **Browse community profiles** to download a [community profile](#community-profiles), or add your own spools.

## Large palettes and cancellation

Search time depends on distinct target colors, not just image dimensions. At 1,024 or more target colors, Enhanced matching waits for **Run Auto-paint** and shows guidance before searching. For photos, try **2D → Reduce colors → Apply** with 16–32 colors first. Turning **Total repeat limit** off or choosing **Fast** and **Compact** also reduces search work; these choices can change the result. The shortcut sets all three options but still waits for you to run the search. No colors are reduced automatically. The threshold is an advisory based on measured Balanced searches with repeats, not a time limit; smaller palettes can also be slow with deeper search or more filaments. With **Keep shading** under **Detail**, the default for new setups, similar colors are grouped for the search, so it starts by itself.

During the filament search, **Cancel Auto-paint** stops the background worker. A cancelled search stays stopped until you choose **Run Auto-paint** or change settings. Changing settings or switching to 2D also cancels active work. Progress is approximate, not a time estimate. Cancellation creates no new model; a previous built preview can remain visible. After calculation finishes, choose **Build 3D model**.

## Filament inputs

| Control                      | What to enter or do                                                                                                      | Effect                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Add filament**             | Open the [filament library](#filament-library) and tick a filament, or create a new one.                                 | Adds an available material, not a physical printer slot.                                                           |
| **Color swatch / Hex**       | Choose the filament's opaque color or enter hex.                                                                         | Changes blends and exported material color. Enter the actual spool color, not a desired output color.              |
| **Name**                     | Give the spool a useful label.                                                                                           | Identifies it. A blank name returns to an automatic color-based label.                                             |
| **HD**                       | Frontlit hiding distance, 0.01 to 2 mm.                                                                                  | Shorter HD hides lower colors faster. Longer HD needs more thickness and transmits more at the same thickness.     |
| **Status chip**              | Inspect **Estimate** (wand icon on narrow phones) or a calibrated confidence label; hover for RGB-channel values. Click it to open the row's HD menu. | Describes HD evidence for this row, not whole-image accuracy.                                                      |
| **Use one of mine…** | In the status chip menu, compare the plan with a filament you own. | Replaces the filament only when you accept. See [Use one of your own filaments](#use-one-of-your-own-filaments). |
| **Calibrate this filament…** | In the status chip menu, open **Calibrate** with this filament already selected.                                         | Record physical evidence for just this spool.                                                                      |
| **Estimate HD from color**   | In the status chip menu, estimate HD from the swatch color.                                                              | A starting guess, not a measurement.                                                                               |
| **Convert from TD…**         | In the status chip menu, enter conventional lithophane/backlit Transmission Distance and press **Convert**.              | Converts approximately TD × 0.1, rounded to 0.01 mm and bounded to the HD range. Do not convert an HD value again. |
| **Remove filament**          | In the status chip menu, remove the row.                                                                                 | That filament is no longer available. Saved profiles are unchanged until saved.                                    |
| **Calibrate**                | Open Hiding distance, Palette Proof, or Stack Matrix.                                                                    | Record physical evidence using [Calibration workflows](calibration-workflows).                                     |

Committing an HD value, converting TD, or using **Estimate HD from color** clears that row's stored HD calibration. Changing a calibrated filament's color makes its calibration inactive and uses a color-derived estimate. Reverting to the measured color can reactivate preserved calibration unless it was cleared or replaced meanwhile. A name change is not a measurement. Name, brand and color are edited in the [filament library](#filament-library); click the filament's name.

Measured channel behavior affects both predicted color and transition thickness. If material or process changes, do not assume the old preview remains verified.

## Filament library

The library lists every filament once, for all your profiles. Open it with **Add filament**, from a filament's name, or with **Filament library…** in the **⋯** menu. Filaments from saved, imported and downloaded profiles are added automatically. Filaments from an opened project stay out until you click their name or save them in a profile. The same name, brand and color count as the same filament.

- **Tick** a filament to use it in the current profile.
- **Name, brand and color** belong to the filament. A change applies to every saved profile that uses it. A new color makes measurements taken for the old one inactive.
- **Starting HD** is copied when you add the filament to a profile. After that, HD and calibration belong to the profile: calibrating in one profile never changes another.
- **Import…** adds the filaments of a profile or a HueForge spool list without creating a profile. **Export** saves the whole library as a `.kfil` file.
- **Delete** is available once no profile uses the filament.

### Slicer settings

A filament can carry optional slicer settings, written into the 3MF for that filament. With **Slicer default**, nothing is written.

- **Slicer profile** names a filament profile your slicer already has. The 3MF opens with that profile and all its settings, so it is the closest to your usual setup. Type the name exactly as the slicer lists it.
- **Set here** writes only the values you enter. An empty first-layer temperature follows the other layers, and **Bed** applies to every plate type.

If the slicer doesn't have the named profile, it uses its generic defaults. On a multi-head printer, each head gets the settings of the filament it starts with. With **Filament swaps** set to **By hand**, the whole print uses the starting filament's settings. Bambu Studio reads filament settings only together with a [print profile](3d-mode#print-profiles) that names your printer, or with **By hand** swaps. Calibration prints don't carry these settings. Always check the temperatures in the slicer before printing. Filaments that share a color and a slot need the same settings, or none are written.

## Use one of your own filaments

To print with a filament you own instead of one in the list, open its status chip menu and choose **Use one of mine…**. After you open a project, a note above the list counts its filaments that aren't in your library. **Use mine…** there starts with the first of them.

- The closest filaments in your library come first, by color and hiding distance. **Close** means a similar color and at most twice or half the HD. A note says when none is close. **In use** marks a filament that is already in the list; choosing it leaves one filament fewer.
- Auto-paint plans new layers for the filament you pick. **Now** and **With …** show the picture each plan prints, predicted the same way as the 3D model, with its average color difference from the image (ΔE, lower is better), height and swaps.
- A filament without calibration is marked as less certain. [Calibrate it](calibration-workflows) before you rely on the picture.
- Nothing changes until you press **Use …**. The filament then takes the old one's place, also as base layer or filler. A saved profile stays as it is until you save it. **Undo** brings the old filament and its plan back, until you change the list again.

This works in Auto-paint only, because Manual mode prints image colors and has no filament list. For an image with very many colors, press **Run Auto-paint** to start planning.

## Filament profiles

Loading a saved profile replaces the working filament set. **Unsaved changes** means the current set differs from the selected profile. **Save** sits beside the profile menu; the **⋯** button holds the other actions.

| Action                                     | Result                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Save**                                   | Overwrite the selected profile with the current set. Disabled when unchanged. With no profile selected, it asks for a name and saves a new one. |
| **Save as new profile**                    | Enter a nonempty name to save the current set as a separate profile.                                                             |
| **Rename profile**                         | Change its label without changing filaments. Unavailable without a selected profile.                                             |
| **Import → From file…**                    | Read native `.kfil`, legacy `.kapp`, JSON, or supported HueForge spool CSV/TSV.                                                  |
| **Import → Community profiles…**           | Download a profile shared by other users. See [Community profiles](#community-profiles).                                         |
| **Export as .kfil file**                   | Export the current set. Desktop opens Save As; browser uses its download flow. Cancelling does not change calibration.           |
| **Delete profile**                         | Remove the saved profile. Export a backup first if needed.                                                                       |

If you only remove filaments from a selected profile, Auto-paint keeps compatible matrix measurements for recipes whose backing and layers use the remaining filaments. Other unsaved changes disable the profile’s appearance evidence. Palette proofs require the unchanged profile. Exporting those edits creates a separately named profile without incompatible appearance evidence from the old set. Active per-filament HD calibration is separate from profile-level matrix and proof evidence. See [profile compatibility and import handling](settings-and-controls#filament-profile-files).

### Community profiles

**Import → Community profiles…** lists filament profiles shared through Kromacut's GitHub repository. **Download** saves one as your own profile and selects it; it then works offline and can be edited like any other profile. Each entry shows the printer, nozzle, layer heights, backing and lighting it was measured with.

The former built-in templates are there too. **Snapmaker U1 · SnapSpeed PLA** includes four matrices measured on a U1 with white, black, yellow and red PLA, using 0.08 mm layers and a 0.2 mm first layer; set the same layer heights to use them. **Bambu Lab PLA Basic (estimated)** uses advertised colors and estimated HD values: remove colors you don't own and calibrate your spools.

See [Community profiles and palettes](community-profiles) for what the details mean and when to calibrate your own.

## Standard matching

With **Enhanced color matching off**, Kromacut sorts filaments dark to light by luminance and calculates their transitions. It does not follow the row-addition order. The image-to-height mapping also uses luminance: it normalizes brightness between the darkest and lightest nontransparent image pixels, places that range between the foundation surface and the stack's top, then snaps to printable layers. With a **Base layer**, the darkest pixels go to the darkest predicted surface rather than to the bare base, which can be lighter. Two different hues with equal brightness can therefore receive the same height, regardless of their hue. Repeats and optimizer controls are inactive.

Use this simpler baseline for brightness-led relief. Enhanced matching considers image color when choosing both the material sequence and printable color assignments, so it is the appropriate mode when hue distinctions matter.

## Max height

Clear **Max height** or press **Auto** for the calculated, layer-aligned stack height. The field accepts 0.5 to 20 mm. A cap is a ceiling, not a target, so the result can be shorter.

A cap between valid layer boundaries rounds down. If the normal transitions are too tall, Kromacut compresses them and displays the automatic height for comparison.

![Automatic and height-capped stacks retain the opaque foundation while upper transitions become shorter.](15_transition_height.svg)

_Schematic. Colored bands identify material runs, not predicted blended appearance._

Without a **Base layer**, the foundation must still achieve about 95% opacity in every modeled RGB channel. An insufficient cap rejects the stack rather than treating translucent backing as opaque. Increase the cap or use a foundation-capable filament with shorter HD. With a base, the first color can stay thin and let the base show through, and Max height includes the base.

Compression can remove useful intermediate colors. It is not uniform scaling of an otherwise identical image. In **Flat Paint**, the clear carrier is additional geometry and its first-layer layout differs from relief. Check the full **Model** dimensions and slicer thickness; Max height is not the carrier-inclusive slab thickness.

## Printable detail

Set [**Line width** in **3D print settings**](3d-mode#effective-line-width) to the slicer's intended extrusion width, not nozzle diameter or Pixel size. Auto-paint's width-warning preview and optional isolated-speck cleanup use that same setting; their controls remain here.

Think of a **two-pixel purple stripe** on a blue background. At **0.10 mm/pixel**, the stripe is **0.20 mm wide**. If your planned extrusion line is **0.40 mm wide**, that stripe is narrower than the line. Kromacut can flag it as **at risk**, but keeps the stripe even with cleanup on. A thin visible image region can be part of a much wider underlying material layer, and slicer toolpaths can preserve detail that this image-only check flags.

![A two-pixel purple stripe is narrower than the planned extrusion width. Amber is a width warning, not a filament color. Isolated-speck cleanup keeps the stripe and only replaces a tiny enclosed pink speck with blue.](13_printable_detail.svg)

_This is a width estimate, not an exact slicer toolpath. The colored bars compare widths; the squares show the example image._

**Omit isolated color specks** gives you two choices:

- **Off:** keep all source pixels in Auto-paint's input, including every highlighted region.
- **On:** replace only colors used exclusively in tiny, compact, enclosed specks with their surrounding wider color before matching and model generation. A speck's full extent must be smaller than the effective line width, and it must have one unambiguous surrounding color with a wider region. If that source color is also used in a line or larger region anywhere in the image, it is kept everywhere.

Thin lines, diagonal connections, branches attached to wider regions, image-edge detail, and specks beside transparency or multiple colors are kept. Cleanup never turns a pixel into a hole or edits your original 2D image. It is deliberately cautious and may leave unwanted speckles; use [2D cleanup](dedithering-cleanup) for broader image editing.

Use **Preview** to inspect:

- **At risk:** amber marks thin source-color regions near wider colors; pink marks thin regions without a wider neighbor. Other pixels are dimmed. These are warnings, not a prediction that the detail cannot print.
- **Result:** the pixels Auto-paint receives after the optional cleanup. This is not a slicer preview or a printability guarantee.
- **Too thin / eligible / omitted:** the share of the image in areas nowhere as wide as the line width, after any cleanup, pixels meeting the isolated-speck rules, and the actual number replaced. **Flagged pixels kept** explicitly counts warnings that do not change the image.

When eligible speck colors are omitted, Auto-paint uses the cleaned image to count target colors and plan the stack. Removing an entire target color can change matching choices elsewhere, so inspect the rebuilt result. A nonzero warning percentage with **0 pixels omitted** means cleanup has kept all source detail.

After changing the toggle, let Auto-paint finish calculating and click **Build 3D model** again. The analysis measures connected source-color regions, not physical material layers, walls, infill, or variable-width extrusion. Always check the sliced toolpaths. If detail really is lost there, increase the model's XY size, widen it in 2D, or choose a finer extrusion width that your printer and slicer support.

## Enhanced color matching

Enhanced matching searches material sequences for the current 2D palette. It can omit filaments that add no useful coverage. Eight available spools need not produce eight runs. New setups start with it on. Settings and projects saved before keep their own choice.

The optimizer does not secretly reduce the prepared palette again. More source colors require more work. Prepare the image in [Reducing colors](reducing-colors), then judge its achievable appearance in 3D.

Turning enhanced matching off also turns off **Detail**. New calculations cancel older ones; progress is approximate. A failed calculation cannot fall back to an unrelated manual stack. An older built model may remain visible until you build a valid new result.

### Total repeat limit

Choose **Off**, or up to **2, 4, 6, 8, or 12 extra appearances** for the entire stack. This is neither a per-filament allowance nor an exact swap count. Black → yellow → black uses one extra appearance of black. Returning to a material over a new substrate creates another possible blend path.

![A shared repeat budget and distinct target assignments compared with dropped-color merging.](14_repeats_separation.svg)

_Conceptual sequences and assignments, not material predictions._

More repeats allow a wider search and potentially more print-time material changes. The budget is a ceiling. Unneeded runs can be omitted.

### Detail

**Detail** decides what happens when several image colors would print the same.

| Choice | What it does |
| --- | --- |
| **Keep shading** | The default for new setups. Keeps image colors that touch apart, so faces and skies keep their shape. Some colors match a little less closely. |
| **Closest colors** | Gives every image color its closest printable color. Similar shades can print as one flat area. |
| **Dithering** | Like **Closest colors**, plus small blocks at neighboring heights. See [Height dithering](#height-dithering). |
| **Color separation** | Gives every image color a printable color of its own, within an error limit. Suits logos and lettering. |

Your filaments and the number of layers still limit how many shades can print. With two filaments, **Keep shading** usually prints the darker one first. When one exact color matters more than shading, compare it with **Closest colors**.

### Preserve color separation

Ordinary matching may map different image colors to the same output. Choose **Color separation** under **Detail** when those distinctions matter, such as lettering against its background or adjacent face tones.

**Unique-match limit (ΔE)** is a hard maximum color difference for an image color to own a distinct printable output. Range: 1 to 100; default: 6. Lower values demand closer matches and are harder to satisfy. Higher values allow more error, not better physical filaments.

**Require a unique match for every color** is enabled by default. Incomplete assignments fail. Turn it off for a **partial palette**: unmatched colors lose their distinct outputs and merge into surviving mappings. The image stays filled but loses distinctions. If no color is eligible, even partial mode fails because nothing survives to merge into.

After a calculation, a one-line result under these settings shows how many colors were kept and the worst preserved ΔE. **Details** opens the full breakdown in the **Results** view.

The optimizer first maximizes preserved colors and source-image coverage. Then it prefers fewer repeated appearances, fewer material runs, and fewer physical layers, before lower in-limit error. Repeat allowances are explored progressively and search can stop once every color is preserved. A final deletion check removes individual runs that do not improve those priorities.

For strict failure, consider fewer 2D colors, more height or repeats, another suitable filament, a larger ΔE limit, or partial merging. Choose the tradeoff you actually want instead of raising a limit just to dismiss the error.

**Detail** holds one choice at a time, so color separation cannot be combined with **Keep shading** or **Dithering**.

## Height dithering

Height dithering can distribute rounding error across small blocks at neighboring printable heights when its input contains heights between the available layer boundaries. Those height differences can suggest intermediate tones from a viewing distance. It requires enhanced matching and acts on the exported height map, not the 2D source image. Choose **Dithering** under **Detail** to use it.

![The height-dithering mechanism when fractional heights exist: direct snapping compared with distributing rounding error among nearby printable heights.](16_height_dithering.svg)

_Schematic mechanism, not a guaranteed before-and-after result. Different top heights do not mean additional spool colors._

With dithering enabled, Auto-paint looks for an intermediate height between the selected layer and an adjacent printable layer when their blend improves the predicted match. Exact color matches and calibrated target matches stay at their selected heights; regions with no useful neighboring blend remain unchanged. Rebuild the model after changing the setting, then compare the preview and slicer output. Turning dithering off restores ordinary discrete matching.

Dot size follows **Line width** in **3D print settings** relative to **Pixel size**, rounded to a whole-pixel block size. This is approximate, not an exact minimum-width guarantee. Edge regions avoid the same dithering treatment to reduce boundary artifacts. Check the slicer for tiny islands and extra travel.

Where fractional-height error is available, redistribution can help broad tones while making tiny graphics noisy or geometry heavier. It cannot add missing gamut or validate unsupported calibration. When it creates many small regions, combining it with Flat Paint can be especially expensive because those regions share each full-footprint layer.

## Optimizer settings

![Uniform, center, and edge priority on the same image, with increasing transition detail shown as more potential height choices.](18_optimizer_choices.svg)

_Schematic weights and choices, not measured colors or exact layer counts. Dimmed regions receive less priority; they are not removed from the image._

| Control               | Choices and effect                                                                                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algorithm**         | **Fast:** narrower, quicker search. **Balanced:** general-purpose default. **Thorough:** deeper multi-start refinement. **Deep:** wider, more expensive search. **Exact base order:** enumerate applicable no-repeat orders.         |
| **Region priority**   | **Uniform:** equal pixel weight. **Center-weighted:** favor colors near the center. **Edge-weighted:** favor colors near image edges. It changes matching priorities, not the crop or extrusion.                                     |
| **Important area** | **Mark in 2D** opens the tool that marks what should match best. The slider sets how much the marks count, 50% by default. See [Important area](#important-area). |
| **Transition detail** | **Compact (80%)**, **Detailed (90%, default)**, **Maximum (95%)** set transition opacity endpoints. Higher values permit taller transitions and more printable intermediate colors, subject to early convergence and the height cap. |
| **Seed (optional)**   | **Automatic** uses a stable input-derived seed. Enter an integer to compare a different deterministic search; clear to restore automatic. Not a quality slider.                                                                      |

Transition detail affects upper material transitions, not the opaque-foundation requirement. It does not increase image resolution or narrow line width. Added transition colors may not help the current image.

For the same seed, higher heuristic tiers retain the best result from the lower tier, except with **Keep shading**. This is still optimization of predictions. Exact base order checks 109,600 nonempty orders at eight filaments and 986,409 at nine. Repeats use separate refinement, not exhaustive proof of every repeated stack.

## Important area

Mark a face or lettering [in 2D](loading-images#mark-the-important-area) and Auto-paint favors the colors there. The marked pixels share the percentage on the slider and the whole picture shares the rest, so a small mark counts as much as a large one. More filaments give marks more to work with; with only two, they rarely change anything.

With **Enhanced color matching** on, Auto-paint plans once without the marks and once with them. It uses the second plan only if the marked area gets closer. **Results** shows both values for the marked area and for the rest of the picture, so you can see what the rest pays. Marks count per color: a wall in the same color as a face changes with it. With **Keep shading**, marks also strengthen the shading there, so a marked face prints less flat.

- Standard builds and **Flat Paint** need **Enhanced color matching**. Without it, brightness sets the layers and marks change nothing.
- **Per-region stacks** and **Multi-head mode** use the marks with or without it. There the finished builds are compared, so **Results** shows the marked area once you build the model.

## Results view

After Auto-paint computes, the right pane shows a **3D model** / **Results** switch. **Results** opens the first time results appear, and each **Build 3D model** switches back to **3D model**. Recomputing keeps the view you chose. On phones, **Results** fill the screen and open only when you choose them. They start with your image and the predicted print; drag the divider to compare the two.

| Section                                       | What it shows                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Summary**                                   | How well the colors match and whether they are calibrated, plus average ΔE, certainty, and stack height. |
| **Important area** | Shown when marks can change the model: average ΔE in the marked area and in the rest of the picture, without and with the marks. |
| **Next step**                                 | What to do next: print a Palette Proof for the largest simulated colors, complete a validation proof, or try another filament. **Suggest next filament** is here too.  |
| **Colors**                                    | Each image color beside its predicted print color, its ΔE, where the prediction comes from, and its share of the image. The worst color is tagged. Sort the list by **Largest area** or **Worst match**. |
| **Typical** / **95th percentile** / **Worst** | **Typical** is the median ΔE by image area. At most 5% of the image area with a prediction is worse than the **95th percentile**. **Worst** is the single worst color. |
| **Transition zones** and **Details**          | Collapsed by default, but the colored bar of the filament stack always shows. Details holds the color separation breakdown, Result confidence factors, the appearance model, and optimizer statistics described below.         |

Click a color in the **Colors** list to see where it is in the image.

ΔE compares a target color with Kromacut's prediction for it. A small ΔE only means the prediction is close; a simulated prediction can still differ from the real print. With **Enhanced color matching** off, a standard build sets heights by brightness instead of by these matches, so the report says the listed colors are only the closest printable matches. With **Multi-head mode** or **Per-region stacks**, the print can use other stacks than the shared sequence, so the report marks the listed colors and ΔE as estimates.

When a setting changed after the model was built, so that it no longer matches, the **3D model** tab shows a dot and the viewport shows a small **Outdated** chip. The old model stays visible and you can still rotate, zoom, and export it. Click **Rebuild** in the chip, or **Build 3D model**, when you want the model to match the results.

**Copy** beside the **Colors** heading puts the list on the clipboard as a table, ready to paste into a spreadsheet.

## Compare results

Press **Keep this one** on a built model to set it aside. Change any settings, build again, and open **Compare** to see both side by side: the picture each one prints, its average ΔE, height, filament swaps and filaments, and a list of the settings that differ. Green marks the better number. The picture and ΔE use the colors the build really prints, so they can differ from the closest matches listed in **Results**.

**Use this one** puts back every setting of the kept result, including its filaments and seed, and builds it again. **Undo** beside the model returns to the settings you had before. It does not change the [important area](#important-area) on the image. If that, your calibration or the Kromacut version changed in the meantime, the plan can differ, and a note says so.

You can keep up to four Auto-paint builds; small pictures above the cards choose which one to compare. After an edit to the 2D image, kept results stay but are marked as made from another version. They are saved in [project files](loading-images#save-and-open-projects). Loading another image clears them, and so does a reload unless you saved a project.

## Transition zones and confidence

These readouts are in the Results view: zones under **Transition zones**, the rest under **Details**.

| Readout                                     | Interpretation                                                                                                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Transition zones**                        | Physical material runs with start, end, and thickness. Compressed badges indicate less than ideal thickness.                                                                                             |
| **Total height / physical layers**          | Calculated stack dimensions, not image-color or spool count.                                                                                                                                             |
| **Color separation status**                 | Preserved and merged colors, printable capacity, worst preserved ΔE, and repeats. Merged targets are not successful above-limit matches.                                                                 |
| **Appearance model**                        | Whether simulation, fitted behavior, local comparisons, or Stack Matrix evidence supports prediction. A measurement count does not mean every output was measured.                                       |
| **Prediction confidence: average / lowest** | Evidence strength of actual mapped colors. The weighted average can hide a weak region revealed by the lowest value. Counts distinguish measurements, interpolation, fitted predictions, and simulation. |
| **Result confidence**                       | Combined HD calibration, coverage, and compression indicators. Not a measured accuracy percentage and not identical to prediction confidence.                                                            |
| **Calibration / Coverage / Compression**    | HD evidence quality, filament coverage of source colors, and height-cap impact. High scores do not certify the print.                                                                                    |
| **Quality score**                           | Optimizer comparison, not measurement. In incomplete non-strict separation the label becomes **Partial palette**.                                                                                        |
| **Iterations / Cache hit**                  | Search work and result reuse. More iterations are not proof of better color.                                                                                                                             |
| **Exact optimum / Best found**              | Exhaustive applicable no-repeat comparison versus heuristic or repeated-stack refinement. Neither proves physical accuracy.                                                                              |
| **No removable run**                        | No one-run deletion preserves the selected priorities. A different multi-run rearrangement might still be better.                                                                                        |

Evidence weakens away from measurements, when nearby observations disagree, or when held-out predictions miss measured colors. Ordinary matching can include a bounded uncertainty cost. Separation still uses raw ΔE for eligibility, so uncertainty cannot make an out-of-limit color valid.

After changing process or layer height, inspect this evidence summary. A high general calibration score does not mean every new recipe is supported. See [Calibration workflows](calibration-workflows).

## Suggest next filament

**Suggest next filament** is in the **Next step** section of the Results view. It seeks a hypothetical color that could improve this image's coverage. It is not a product listing or a spool already loaded in the printer.

| Field or action      | Meaning                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Hex swatch**       | Suggested opaque filament color.                                                                                        |
| **Est. ΔE +…%**      | Estimated reduction in blend-aware average image error if added. Higher is better; not confidence.                      |
| **HD**               | Starting estimate borrowed from the nearest existing filament by perceptual color distance. Not measured for a product. |
| **Captures**         | Percentage of image pixels with improved estimated error.                                                               |
| **Isolation**        | Distinctness from current filaments on a 0 to 1 scale. Higher indicates a more separate coverage gap.                   |
| **Add to filaments** | Add a working row named `Kromacut-Suggestion-…` and recalculate with it.                                                |

Find a real spool if the suggestion is useful, then enter its real color and calibration. Do not print assuming the hypothetical row is already available. Suggestions reset when the image colors or filament set changes. A no-candidate result says the current set already covers the image well under this approximate test.

## Per-region stacks

Turn on **Per-region stacks** to give each image color its own filament stack. Normally every color prints the first layers of one shared filament sequence, so one color that needs an unusual stack makes every color above it print those layers too. With this option, each color starts on the shared foundation and continues with its own short stack of any loaded filaments. A color switches only when its own stack is predicted to look the same or better. Often that is just the visible top of its old stack, because a few layers down the deeper layers no longer change the color.

- Several filaments share a printed layer, so a multi-material printer (AMS, CFS, or toolchanger) is required. Export as 3MF and assign each filament object in the slicer.
- **Max filaments per layer** (2–16, default 4) limits how many filaments one layer may hold. In Flat Paint every color ends on the same face layer, so the limit never drops below what plain Flat Paint already needs.
- Relief prints need more tool changes than the shared sequence. Flat Paint slabs are usually thinner, with about the same number of tool changes.
- Height dithering does not apply, and Per-region stacks can't be combined with Multi-head. With **Color separation** chosen, colors it keeps apart also stay apart on their own stacks, within its limit. Up to 128 image colors are planned, fewer on very large images; with more, the build uses the shared sequence, so quantize large palettes in 2D first. **Keep shading** shapes only the shared sequence; a region's own stack aims for its closest color.

## Base layer

**Base layer** adds one first layer of a filament from your profile under the whole model, such as a solid black or white back. The base is one first layer thick, using the **First layer** height the model is built with; face-down Flat Paint rounds it up to whole regular layers. Auto-paint plans its own colors on top of it: its first color no longer has to be an opaque foundation, so thin layers can let the base show through, and the predicted colors include that. **None** adds no base, as before. If you delete the base filament from the profile, the choice goes back to None.

- Picking the filament Auto-paint would start with anyway changes nothing, because that filament is already the foundation.
- The base works with every Auto-paint print method. With the shared swap sequence, the print starts in the base filament. In face-up Flat Paint it is the bottom layer, and in face-down Flat Paint it is the back of the slab, printed last. Per-region stacks and Multi-head keep it as the first layer of every color.
- The Filler never replaces the base. It only prints hidden layers above it.
- **Max height** includes the base.

Changing the base runs Auto-paint again, so the results update and the model is marked outdated. Print instructions add a **Base layer** box that names the base filament.

## Filler for hidden material

Deep inside a print, the layers above can hide material completely. **Hidden material** prints that material in another filament from your profile, such as a cheap or plentiful one. Kromacut counts material as hidden only when the filler moves no predicted color by more than ΔE 1, so a thin dark foundation over a light filler stays as it is. **Auto** keeps the foundation and backing as before, and so does picking the foundation filament.

- In Flat Paint and with Per-region stacks, the filler prints the hidden bottom layers of each color and the backing under shorter columns. It is one more filament object, named Filler, unless the same filament also prints visible layers.
- With the shared swap sequence, only layers hidden under every color can change, so usually nothing is hidden. When something is, the print starts with the filler, after the base layer if one is set, and swaps to the foundation.
- In Multi-head mode, the filler goes on a spare head. Without one, it goes on a head whose filament those layers no longer need, and the Head schedule adds a swap checkpoint after the filler layers. When no head is free at all, those layers keep their own filament, and the line under the choice says so.
- The line under the choice shows how much of the model the filler prints and how many swaps or tool changes it adds or saves. It also says when a layer holds more filaments than **Max filaments per layer**.

Changing the filler marks the model outdated without running Auto-paint again, so rebuild to apply it. The 3D preview shows filler parts in the filler's color, and the layer range shows them inside the model. Print instructions add a **Filler** box that says what to load, except with the shared swap sequence, where the swap plan includes the filler.

## Multi-head printing

Enable Multi-head mode in Auto-paint and choose 2–8 heads and a search depth. Building analyzes filament orders in the background and assigns each image region its own filament on each layer. The preview shows the simulated blend; **Filament colors** shows the actual filament. Multi-head and Flat Paint are mutually exclusive.

Turning on **Multi-head mode** turns **Flat Paint** and **Per-region stacks** off, and turning either of those on turns **Multi-head mode** off. A short note next to the switch says which mode was turned off.

After a successful build, follow the Head schedule in Print instructions: load the listed filaments before printing, leave EMPTY heads unused, and replace only the flagged heads at each checkpoint. Export as 3MF to preserve physical head assignments, filament colors, and M600 pause markers at those same swap layers. Use a compatible multi-head printer and verify head mapping, layer heights, and pauses in your slicer.

If analysis fails or finds no usable improving layout, the build uses the normal single-head model and shows its start color and color swap instructions with a notice. Changing the image cancels pending analysis; build again for the new image.

Calibration prints use the same head count while Multi-head mode is on; see [Calibration workflows](calibration-workflows). For runs, windows, search depth, and the full workflow, see [Multi-head printing](multi-head-printing).

Next: [Flat Paint](flat-paint), [Calibration workflows](calibration-workflows), or [Generating and exporting output](generating-exporting-output).
