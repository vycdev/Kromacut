---
title: Community profiles and palettes
slug: community-profiles
order: 66
description: Download filament profiles and supplier palettes shared by other users, and know when to calibrate your own.
---

# Community profiles and palettes

Kromacut users share measured filament profiles and filament color charts through Kromacut's GitHub repository. You can download them from inside the app instead of starting from an empty list. A download becomes an ordinary profile or palette on your device: you can edit, rename, export or delete it, and it keeps working offline.

## Downloading a profile

1. In Auto-paint, open the **Import** menu in the filament toolbar and choose **Community profiles…** to see the list. With an empty filament list, **Browse community profiles** opens the same list.
2. Find a profile by brand, product line, color or printer.
3. Choose **Download**. Kromacut saves it to your profiles and selects it.

Downloading a profile you already have selects your saved copy instead of adding another. If you edited a downloaded profile, downloading it again adds a separate copy, so your edits are never overwritten.

Each entry shows its badge and printer; open **Details** for the rest:

| Detail          | What it tells you                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| **Measured**    | The data comes from Kromacut calibration prints: hiding-distance wedges, Stack Matrix or Palette Proof.    |
| **Estimated**   | Colors come from a brand's chart and hiding distances are estimated from color. Calibrate before printing. |
| Printer, nozzle | The machine and nozzle diameter the calibration prints were made on.                                       |
| Layers          | The layer height and first-layer height of the calibration prints.                                         |
| Backing         | The color behind the prints when they were measured.                                                       |
| Light, camera   | How the prints were lit and photographed. These change the measured colors.                                |

Measured stacks only apply at the layer heights they were printed with. A profile measured at 0.08 mm layers predicts nothing for a 0.12 mm print, so set the same **Layer height** and **First layer height** under print settings before relying on it.

## Downloading a supplier palette

Supplier palettes list a filament line's colors by name, from the brand's color chart or a community filament database. In the **Palette** card, open the **Import** menu and choose **Community palettes…**, then **Download** the lines you own. A downloaded palette appears under **Supplier Palettes** in the **Palette** list and can be checked like any other palette.

[Closest filaments](reducing-colors#closest-filaments) searches only the supplier palettes you downloaded, so download the brands you can buy. Disabling a color in a downloaded palette also removes it from the suggestions.

If an older project or saved selection uses a missing supplier palette, it stays checked even when you save offline. Before applying color reduction, download each missing palette or uncheck it in the Palette list. Downloading restores its colors without changing your other selections.

## When to calibrate your own

A community profile is a good start, not a guarantee. Calibrate your own spools when:

- Your printer, nozzle, layer height or first-layer height differs from the profile's.
- Your spool is from a different batch, or its color looks different from the profile's swatch.
- The profile is **Estimated**.
- A print came out noticeably lighter, darker or more see-through than the preview.
- Colors must match closely, for example a logo or a skin tone.

[Calibration workflows](calibration-workflows) explains the prints. Save your results as a profile, then consider sharing them.

## Sharing your measurements

Anyone can add a profile or palette. Export the profile with the download icon in the filament toolbar, then follow the [contributor guide](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): it explains the measurement details to record and how to open a pull request. If you can't open a pull request, use the **Community filament profile** issue form on GitHub and attach the file there.

Every submission is checked automatically for a readable file, complete measurement details, plausible values and duplicates before it is reviewed. Once a submission is merged, it appears in the app without an app update.

## Connection and privacy

The list and the files are downloaded from GitHub only when you open a community dialog or choose **Download**. GitHub receives normal connection information, as for any website. Nothing about your images, profiles or projects is sent. Without a connection the dialog says it couldn't load the list, and profiles and palettes you already downloaded keep working.
