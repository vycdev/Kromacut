# Community profiles and palettes

This folder is Kromacut's shared library. The app downloads [`index.json`](index.json) from the
`develop` branch when someone opens **Import → Community profiles…** or **Community palettes…**,
and downloads a file when they choose **Download**. A merged contribution shows up in the app
without a release.

- `profiles/` holds measured filament profiles (`.kfil`) for Auto-paint.
- `palettes/` holds supplier color charts (`.kpal`) for the Palette list and Closest filaments.

Every file sits next to a `.meta.json` file with the details the app shows: who measured it, on
what, and how. The `.kfil` and `.kpal` files stay exactly as Kromacut exported them.

## Contributing a filament profile

### 1. Measure

Calibrate the filaments in Kromacut first. The in-app guide
[Calibration workflows](https://kromacut.com/docs/calibration-workflows) explains each print.

- **Hiding distance** wedges measure each filament's opacity. One wedge per filament is the minimum.
- **Stack Matrix** boards measure how real stacks of your filaments look together. They make the
  biggest difference to predictions, and they're the most work.
- **Palette Proof** checks predictions against a print and records what you saw.

Print everything at **one** layer height and first-layer height, and write down:

- the printer and nozzle diameter,
- the layer height and first-layer height,
- the color of the backing the prints sat on when you measured them,
- the light (daylight, an LED panel and its color temperature, …) and the camera or phone,
- the brand, product line and color name of each spool, and the batch or lot number if the spool
  label shows one.

### 2. Export

In Auto-paint, select the profile and choose **⋯ → Export as .kfil file**. Save one profile per
file. Give it a name that says what it is, such as `Snapmaker U1 · SnapSpeed PLA`.

Slicer settings from the filament library are included. Everyone who downloads the profile gets
them, so name only slicer profiles that come with the slicer, not your own.

Don't edit the `.kfil` by hand. If something is wrong, fix it in Kromacut and export again.

### 3. Add the files

Put the file in `community/profiles/<brand>/<line>/<name>.kfil`. Folder and file names are lower
case with hyphens: `community/profiles/snapmaker/snapspeed-pla/u1-four-color.kfil`. The `<brand>`
and `<line>` folders are the brand and line names from the meta file, written that way
(`Bambu Lab` becomes `bambu-lab`).

Next to it, create `<name>.meta.json` with the same name. Start from this template:

```json
{
    "schemaVersion": 1,
    "kind": "measured",
    "brand": "Snapmaker",
    "line": "SnapSpeed PLA",
    "material": "PLA",
    "filaments": [
        { "id": "p9c63ms", "color": "White", "batch": "LOT-2026-11" },
        { "id": "w8cncoa", "color": "Yellow" }
    ],
    "contributor": "your-github-username",
    "printer": "Snapmaker U1",
    "nozzleMm": 0.4,
    "layerHeightMm": 0.08,
    "firstLayerHeightMm": 0.2,
    "backingColor": "#000000",
    "lighting": "Daylight by a north window, no direct sun",
    "camera": "Pixel 8, fixed white balance",
    "calibrationPrints": ["hiding-distance", "stack-matrix"],
    "notes": "Optional. Anything that helps someone decide whether this matches their setup."
}
```

| Field                         | What to put                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `kind`                        | `measured`.                                                                                     |
| `brand`, `line`               | The brand and product line, as the brand writes them.                                           |
| `material`                    | `PLA` or `PETG`.                                                                                |
| `filaments`                   | One entry per filament in the `.kfil`: its `id` from the file, the brand's `color` name, and `batch` if you know it. |
| `contributor`                 | Your GitHub username, without `@`.                                                              |
| `printer`, `nozzleMm`         | The printer model and nozzle diameter in millimetres.                                          |
| `layerHeightMm`, `firstLayerHeightMm` | The heights the calibration prints used. They must match what Kromacut saved with the measurements. |
| `backingColor`                | `#RRGGBB` of the backing behind the prints when measured.                                       |
| `lighting`, `camera`          | A short description of each.                                                                    |
| `calibrationPrints`           | The prints you made: `hiding-distance`, `stack-matrix`, `palette-proof`. They must match what the file contains. |
| `notes`                       | Optional.                                                                                       |

The filament `id`s are in the `.kfil`: open it in a text editor and look for `"id"` inside
`"filaments"`. The validator lists any id you missed.

### 4. Check and open a pull request

If you can run Node.js 22 or newer:

```sh
npm ci
npm run community:index   # validates every file and rewrites community/index.json
npm test                  # optional: the full test suite
```

Commit the new files and the updated `index.json`, then open a pull request into `develop` using
the community template: add `?template=community-profile.md` to the pull request URL, or copy the
checklist from [.github/PULL_REQUEST_TEMPLATE/community-profile.md](../.github/PULL_REQUEST_TEMPLATE/community-profile.md).
Photos of your calibration prints help the review.

Can't run Node.js? Add the two files through GitHub's web editor and open the pull request anyway.
The checks will fail only because `index.json` is out of date; a maintainer will update it.

Can't open a pull request at all? Use the
[Community filament profile issue form](https://github.com/vycdev/Kromacut/issues/new?template=community-profile.yml)
and attach the `.kfil` there.

## Contributing a supplier palette

A supplier palette is a filament line's color chart: every color's name and hex value.

1. Make the palette in Kromacut (Palette → **+**), name it `<Brand> <Line>` and give every color
   the brand's name. Export it as `.kpal`.
2. Save it as `community/palettes/<brand>/<line>.kpal`. Set its `"id"` to `sup_` followed by the
   brand and line, for example `sup_bambu-pla-basic`. The id never changes after it is merged:
   saved projects refer to it.
3. Add `<line>.meta.json` next to it:

```json
{
    "schemaVersion": 1,
    "brand": "Bambu Lab",
    "line": "PLA Basic",
    "material": "PLA",
    "contributor": "your-github-username",
    "source": {
        "url": "https://link-to-the-chart-or-database",
        "kind": "manufacturer",
        "checkedOn": "2026-12-16",
        "redistribution": "What the source says about sharing the data, or its license"
    },
    "manufacturerUrl": "https://link-to-the-product-line"
}
```

`source.kind` is `manufacturer` for the brand's own chart, or `community` for a database such as
the Open Filament Database. Only submit colors you are allowed to share. `colorUrls` (one link per
color, `""` for none) is optional.

Then run `npm run community:index` and open a pull request as above.

## What the checks look at

`npm test` runs `tests/communityCatalog.test.ts`, which validates every file here on each pull
request:

- **File format:** the file reads as a Kromacut profile or palette, in a schema this repository
  supports, and isn't larger than 8 MB (1 MB for palettes).
- **Required details:** every field above is present and well formed, and every filament has its
  color name.
- **Plausible values:** nozzle 0.1–1.2 mm, layer heights in range and no thicker than the nozzle,
  hiding distances 0.005–2 mm (a backlit TD value is about ten times larger), and the heights in
  the meta file match the heights saved with the measurements.
- **Evidence:** `calibrationPrints` lists exactly the prints whose results are in the file.
- **Names and places:** lower-case hyphenated names, folders that match the brand and line, and no
  stray files.
- **Duplicates:** no file, set of measurements, profile name, palette id or palette repeats another.
- **Index:** `index.json` matches the folder.

Each problem names the file and says what to change.

## Estimated profiles

`kind: "estimated"` exists for profiles whose hiding distances were estimated from color, such as
the former built-in Bambu Lab template. They carry a `source` instead of measurement details, and
the app labels them. New contributions should be measured.

## For maintainers

- `npm run community:index` regenerates `index.json` after merging a pull request that couldn't.
- A community pull request should change only files under `community/`. If it touches anything
  else, such as a test or `package.json`, review that code before running anything from the
  branch: `npm ci`, `npm test` and `npm run community:index` all run code from the checkout.
- The app skips entries whose profile or palette schema is newer than it supports. Keep files at
  the oldest schema version that holds their data, so older app versions still list them.
