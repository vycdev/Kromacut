# Kromacut command line

`kromacut` runs Kromacut without the GUI. It is meant for AI agents, scripts and batch jobs: inspect an
image, reduce its colors, plan Auto-paint filament stacks, and export printable 3MF or STL files with
print instructions.

The command line runs the app's own `src/lib` code in Node, the same code the web and desktop app use.
For the same image and settings it produces the same color stacks, layer snapping, swap plans, meshes
and 3MF/STL output as the app.

## Running it

Use Node.js 22.18 or later and install the dependencies (`npm ci`) in a Kromacut checkout. Then use
any of these:

```bash
npm run cli -- <command> [options]          # from the repository
node cli/kromacut.mjs <command> [options]   # same, without npm
npm link && kromacut <command> [options]    # puts `kromacut` on your PATH
```

The command line has no separate build step. Node runs the TypeScript directly with type stripping.
`cli/kromacut.mjs` starts Node with `--experimental-strip-types`, forwards Ctrl+C and termination
signals to it, and passes the exit code through.

Run `npm run build:wasm` once if you export or reduce large images; the README lists what it needs.
`export` to 3MF and `process` with `--colors` or `--palette` then use the app's WebAssembly kernels
and finish sooner. The models and images are the same without them.

Run `kromacut --help`, `kromacut <command> --help` or `kromacut schema --json` to see every option.

## Conventions for agents

- **`--json`** prints exactly one JSON document on stdout, and nothing else:

    ```json
    { "ok": true, "command": "export", "version": "4.6.0", "result": { ... }, "warnings": [] }
    { "ok": false, "command": "export", "version": "4.6.0",
      "error": { "code": "INVALID_INPUT", "message": "...", "exitCode": 4, "details": null },
      "warnings": [] }
    ```

    Numbers are rounded to 6 decimals and colors are uppercase `#RRGGBB`.

- **stderr** carries progress, warnings and diagnostics. `--quiet`/`-q` silences it.
- Without `--json`, the result is printed as readable text.
- **Exit codes** are stable:

    | Code | Name          | Meaning                                                                                                                                                                               |
    | ---- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | 0    | OK            | Success                                                                                                                                                                               |
    | 1    | INTERNAL      | Unexpected error (a bug; the stack trace is on stderr)                                                                                                                                |
    | 2    | USAGE         | Unknown command or option, missing argument, value out of range                                                                                                                       |
    | 3    | IO            | A file could not be read or written                                                                                                                                                   |
    | 4    | INVALID_INPUT | The file was read but cannot be used: invalid content (`INVALID_INPUT`), unsupported format (`UNSUPPORTED_FORMAT`) or an unknown community profile, palette or filament (`NOT_FOUND`) |
    | 5    | FAILED        | Valid inputs that could not produce a result, such as an Auto-paint failure or an export that fails its topology check                                                                |

- **Determinism.** Quantization, dedithering and Auto-paint are deterministic. The Auto-paint optimizer
  seed defaults to a hash of the inputs. Pass `--seed <n>` to choose another one, and it is reported
  back under `result.autoPaint.optimizerSeed`. Exported 3MF files are structurally deterministic:
  the same inputs give the same objects, vertices, triangles, materials and slicer settings. They are
  not byte-identical, because every object, component and build item carries a fresh random 3MF
  `p:UUID` and the ZIP entries carry the time of export, as in the app. Compare exports with `kromacut inspect --json`, not with a file hash. STL
  exports are byte-identical.
- **`kromacut schema --json`** describes every command, option (type, choices, default, range), exit
  code and JSON result shape. `result.jsonSchemaVersion` changes when a result changes in an
  incompatible way.
- Paths are relative to the working directory. Output folders are created as needed.

## Commands

### `inspect <file>`

Describes a file. The type is detected from its content and extension, or set with `--type`.

| Input                             | Result                                                                                                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.png`, `.jpg`                    | size, alpha (transparent and partly transparent pixels), opaque bounds, exact distinct color count, and the `--top <n>` most used swatches (`index`, `color`, `alpha`, `count`, `share`)                                                                            |
| `.kproj`                          | project name, saved print settings, quantization settings, 3D settings, filaments, and whether the project has unbaked adjustments; plus the image description above                                                                                                |
| `.kfil`, `.kapp`, `.json`, `.csv` | profiles with each filament's color, Hiding Distance (`hidingDistance`, mm), and calibration state                                                                                                                                                                  |
| `.kpal`                           | palette colors, enabled colors and color names                                                                                                                                                                                                                      |
| `.3mf`                            | objects with color, extruder, triangle count and topology (`boundaryEdges`, `nonManifoldEdges`, `inconsistentWindingEdges`, `degenerateTriangles`, `duplicateTriangles`, `watertight`, `bounds`), materials, layer and first-layer height, extruders, pause heights |
| `.stl`                            | binary or ASCII, triangle count, welded vertices, the same topology fields                                                                                                                                                                                          |

A swatch `index` is the color's position in the Swatches panel order. Pass it to
`export --order/--heights`. Swatches that differ only in alpha, and soft edge
shades of a more solid color, print as one color and share an index.

### `process <input> -o <out.png>`

Runs the 2D steps and writes a PNG. Steps run in this order, each one only when its flags are given:

1. **Resize:** `--resize <percent>` (1–100, as in the Resize dialog) or `--max-size <px>` for the longer
   side. Only shrinks. `--resize-mode smooth|sharp` picks the Resize dialog's method (default
   `smooth`); both give the same pixels as the app.
2. **Style:** `--style black-and-white|high-contrast|sepia|warm|cool|two-colors`, the style presets of
   the Adjustments panel. `--style-strength <1-100>` (default 100) sets the strength, and
   `--style-colors <#dark,#light>` the colors of `two-colors`. Quote the colors, or leave out the `#`.
3. **Dedither:** `--dedither`, with `--dedither-weight <1-9>` (default 4) and
   `--dedither-passes <1-10>` (default 1).
4. **Quantize:**
    - `--colors <n>` with `--algorithm kmeans|wu|median-cut|octree|posterize|none` (default `kmeans`)
      reduces to an Auto palette.
    - `--palette <id|file.kpal,...>` maps colors to those palettes instead. Add `--keep-detail` to keep
      touching colors distinct where the palette allows.
5. **Clean edges:** `--clean-edges`.
6. **Merge small colors:** `--merge-small <percent>` (the app's default is 0.5). Add
   `--no-keep-thin-lines` to merge thin lines too.

Clean edges and merge small colors need an image with 256 colors or fewer, so reduce it first.
`--summary <file.json>` also saves the result. The result lists each step's details and describes
the final image.

### `autopaint <input>`

Plans filament stacks for an image or project, as the 3D panel's Apply does.

- **Filaments:** pass `--profile/-p` with a community profile id (`kromacut profiles`) or a `.kfil`/`.kapp`/
  `.json`/`.csv` file. A `.kproj` saved with filaments needs no `--profile`.
    - `--profile-name` picks one profile in a file that holds several.
    - `--filaments id,name,#hex,...` uses only some of the filaments. Supply the original calibrated profile with `-p` to keep compatible Stack Matrix measurements. For example, `--filaments White,Yellow,Red` excludes every recipe with a black backing or layer. Palette proofs require the full profile.
- **Layout:** `--mode relief|flat-paint|per-region|per-region-flat|multi-head`. Related options:
    - `--face-up` for Flat Paint.
    - `--heads`, `--head-search` and `--head-color-mode` for multi-head.
    - `--max-filaments-per-layer` for per-region stacks.
- **Optimizer:**
    - Enhanced color matching, which runs the optimizer, is on by default. `--no-enhanced-match` turns
      it off. `--optimizer fast|balanced|thorough|deep|exact` sets how hard it searches.
    - `--seed` sets the optimizer seed.
    - `--repeats` lets the optimizer add repeated filament occurrences.
    - `--max-height` caps the stack height.
    - `--transition-opacity` sets the target opacity for each color transition.
- **Important area:** `--important-area mask.png` matches the colors in part of the picture better,
  and with `--keep-shading` also strengthens the shading there.
  The mask has the size of the image, white where it matters and black or transparent elsewhere.
  `--important-strength 10`–`90` sets how much it counts (50 by default). A project's own marks are
  used without the flag. Without enhanced color matching, only the per-region and multi-head layouts
  use it.
- **Detail:** one of the four choices in the panel. A flag replaces the project's choice:
    - `--keep-shading`, the default, keeps image colors that touch apart, and turns on enhanced color
      matching. `--no-keep-shading` turns it off. With none of the three on, every color gets
      its closest match.
    - `--height-dithering`.
    - `--preserve-separation`, with `--separation-max-de` and `--allow-separation-merge`.
- **Printable detail:** `--line-width`, `--omit-at-risk-pixels` and `--weighting`.
- **Print:** `--layer-height`, `--first-layer-height`, `--pixel-size` and `--smoothing`.
    - `--filament-swaps by-hand` is for a printer with one nozzle and no AMS or toolchanger: the 3MF
      has one filament and pauses at every swap in the print instructions. It changes nothing in
      Flat Paint, per-region and multi-head files.
- **Print profile:** `--print-profile <file.kprint|file.3mf|none>` writes a print profile into the 3MF. A
  3MF your slicer saved gives its printer and process presets, nozzle and layer heights, with 1 wall loop
  and 100% infill. `--print-profile-name` picks one profile in a file that holds several, and `none`
  leaves out a project's own profile.

Settings are applied in this order: the app defaults, then the project's saved settings, then the print
profile's layer heights and line width, then flags.
A project saved before `--keep-shading` existed builds without it, and one saved without enhanced
matching builds without that too. `--enhanced-match` alone does not turn on `--keep-shading` for it.
A project saved with a Filler filament prints hidden material in it, as the app does. A project
saved with a Base layer filament plans the stack over that base and prints it as the first band of
`stack`, as the app does. There are no flags for them; save a project in the app to use a Filler or
Base layer from the command line.

The result contains:

- `stack`: bands from bottom to top with filament, color, heights and starting layer.
- `colors`: target and predicted color, ΔE00, share and height for each image color.
- `deltaE00`: average, median, p95 and the worst color.
- `quality`, `optimizer`, `colorSeparation` and `printableDetail`.
- `importantArea`: ΔE in the marked area and in the rest, before and after the marks, when an area is
  used.
- `swapPlan`, plus `multiHead.headSchedule` or `regionStacks` for those layouts.
- `notices`: requested modes that fell back.
- `instructions`: the print instructions text.

`--save-plan <file.json>` writes the result. `--instructions <file.txt|file.json>` writes the
instructions.

### `export <input> -o <out.3mf|out.stl>`

Builds the model and writes it. The extension picks the format.

- **Manual mode** (the default without filaments) prints one band per image color.
    - `--order 2,0,#FF0000` sets the bottom-to-top order using swatch indices or hex colors. Without
      it, colors stack darkest first, as the app orders a new image.
    - `--heights 0.44,0.24` or `--heights 1=0.36,#FF0000=0.6` sets band heights. Heights snap to the
      layer grid as they do in the app.
- **Auto-paint mode** (`--profile`, `--paint autopaint`, or a project saved in Auto-paint) takes every
  `autopaint` option.
- `--instructions <file.txt|file.json>` writes the print instructions as well.
- Image exports normally include the processed PNG and thumbnails in the 3MF. If the image cannot
  be embedded, the model can still be exported without it.
- After writing, the file is read back. Every object must be closed, manifold and consistently wound,
  or the command fails with exit code 5. `--no-check` skips the check.
- STL contains one body without colors. It cannot hold Flat Paint, per-region or multi-head layouts,
  so use 3MF for those.

Images with more colors than `--max-colors` are refused. The default is 64 in manual mode and 256 in
Auto-paint. Reduce them with `process --colors <n>` first.

### `profiles [community-id|file]` and `palettes [id|file]`

These list the community filament profiles (`brand/line/name`), the community supplier palettes
(`sup_…`) and the built-in reference palettes, or show one of them. The app downloads the community
catalog from GitHub; the command line reads the same files from the checkout's `community/`
folder. The ids of the former built-in templates (`tpl_bambu-pla-basic`,
`tpl_snapmaker-u1-snapspeed-pla`) still work.

### `schema [command]`

Prints the machine-readable description of the command line.

## Example workflows

Reduce a photo and print it with a community filament set:

```bash
kromacut inspect photo.jpg --json
kromacut process photo.jpg --max-size 800 --dedither --colors 8 -o work/reduced.png --json
kromacut profiles --json                                   # pick a profile id
kromacut autopaint work/reduced.png -p bambu-lab/pla-basic/chart-estimated --json > work/plan.json
kromacut export work/reduced.png -p bambu-lab/pla-basic/chart-estimated -o work/print.3mf \
    --instructions work/print.txt --json
```

Compare layouts and keep the one with the lowest average ΔE00:

```bash
for mode in relief per-region flat-paint; do
  kromacut autopaint art.png -p my-filaments.kfil --mode $mode --json -q \
    | jq -r --arg m $mode '"\($m) \(.result.deltaE00.average)"'
done
```

A manual stack with your own order and heights:

```bash
kromacut inspect logo.png --json | jq '.result.swatches'
kromacut export logo.png --order 2,0,1 --heights 0.44,0.24,0.6 -o logo.stl
```

Batch-export saved projects:

```bash
for p in projects/*.kproj; do kromacut export "$p" -o "out/$(basename "$p" .kproj).3mf" -q || echo "failed: $p"; done
```

## Differences from the app

- **Image decoding.** PNG and JPEG are supported, and JPEG EXIF orientation is applied. Embedded ICC
  color profiles are not converted, while browsers convert them to sRGB. Images with a wide-gamut
  profile (for example Display P3) can therefore have slightly different colors. JPEGs with
  subsampled color (4:2:0 or 4:2:2, the default for most cameras and editors) are upsampled with a
  simpler filter than browsers use, so pixels along sharp color edges can differ by a few levels per
  channel, and a reduced palette can come out slightly different. Use PNG, or a JPEG saved with 4:4:4
  chroma, for identical pixels. PNGs are checked strictly: a chunk with a bad checksum, an illegal bit
  depth for its color type, or image data that inflates past the size its header declares is rejected
  as `INVALID_INPUT`. WebP, GIF and BMP are not supported; convert them to PNG first.
- **Projects.** The CLI uses the saved project image. Unbaked image adjustments are ignored, with a
  warning; bake them in the app first. Projects do not store per-color slice edits, so manual exports
  stack colors darkest first, as the app does for a new image, with one-layer bands unless you pass
  `--order`/`--heights`.
- **Instructions** are always in English.
- The experimental WebAssembly kernels are not used. They give the same pixels as JavaScript, and
  the same model in a 3MF, which the app may compress to a different file size.

## Desktop app (Tauri) idea

The CLI needs only Node and this repository, and it does not change the desktop build. A desktop
integration could later ship it as a Tauri sidecar, either a Node single-executable application
built from `cli/run.ts` or a `kromacut cli …` subcommand that starts that sidecar. That would let the
installed desktop app offer the same commands without a separate checkout. This is not implemented.
