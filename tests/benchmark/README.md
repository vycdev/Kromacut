# Auto-paint benchmark

For issue #103's distinct-target threshold, fixed-seed before/after timings,
result-equivalence evidence, and a reproducible high-color workload, see
[High-target Auto-paint search](high-target-search.md).

For diagnostics-only, training-isolated Matrix prediction checks, see
[Offline Matrix end-to-end validation](appearance-validation.md). Run `npm run benchmark:appearance -- --help`
for profile/desktop-trace inputs and reporting options. Unlike optimizer quality scores below, it
compares predictions with withheld photographed measurements, not image targets.

To prepare physical checks with full-profile predictions frozen before printing, see
[Frozen diagnostic print strips](diagnostic-print.md). The separate `diagnostics:print` command
exports numbered 3MF specimens, complete recipes, provenance and source snapshots without
changing calibration or running the optimizer.

To compare current-code predictions with an existing bundle, use the separate
[post-print replay](diagnostic-print.md#replay-predictions-after-a-model-change) workflow.

Run `npm run benchmark:autopaint > benchmark.json` to create a local JSON report. It is deliberately outside normal tests: it measures quality and cost across the saved profiles and image fixtures.

Run `npm run benchmark:hotpaths` for a short, deterministic comparison of the transition mapper, preserve-separation mapper, six-filament Exact search, full-image spatial weighting, and large-palette order reconciliation. Treat its checksums, optimizer score/order, layer count, and final-stack fingerprint as correctness gates: timing improvements are acceptable only when those values remain identical.

For measured-profile multi-head gains, fallback frequency, and Balanced runtime
across 2–8 heads in both grouping modes, see
[Full-appearance multi-head search](multi-head-appearance.md). The separate
`benchmark:multi-head` command replays identical saved stacks for baseline and
full-appearance shortlist comparisons, with per-color path hashes.

For the independent fresh Exact cats replay, historical fingerprint investigation,
complete saved results, and warmed repeated 2–8-head measurements, see
[Cats Exact reproducibility](cats-exact-reproducibility.md). Calibrated benchmarks
save complete evidence under `.profiles/calibrated` before checking goldens; use
`--output` to choose a path and `--warmups 1 --runs 3` for same-process samples.

Run `npm run benchmark:calibrated` for the slower real-world eight-filament Exact K-logo case, `npm run benchmark:calibrated -- cats` for the 128-color Exact cats case, `npm run benchmark:calibrated -- desk-landscape` for the 128-color Thorough landscape case, or `npm run benchmark:calibrated -- prismatic-portrait` for the 128-color Thorough portrait case. They load the dated profile under `tests/assets/performance`, fit all saved Palette Proof and Stack Matrix evidence through the production path, then assert the case-specific optimizer result. Use these benchmarks when changing calibrated appearance lookup, preserve-separation scoring, optimizer traversal, optimizer memory behavior, or complex model-build performance. The legacy `benchmark:calibrated-exact` command remains an alias.

Run `npm run profile:calibrated -- cats` to capture a compact V8 sampling profile without Chrome's Performance trace buffer. The command writes `optimizer.cpuprofile`, a readable Markdown hot-function summary, and machine-readable summary JSON under `.profiles/<timestamp>-<case>`. The raw profile can also be loaded into Chrome DevTools. Other calibrated case names are accepted in place of `cats`.

Run `npm run profile:compare` after collecting multiple profiles to write `.profiles/comparison.md` and `.profiles/comparison.json`. The comparison includes only enriched runs when they are available, so older hotspot-only captures do not accidentally receive equal weight.

Run `npm run benchmark:calibrated-series -- cats thorough 3` for sequential, unprofiled repetitions of a calibrated workload. It rejects output that differs from the checked-in known-good result as well as nondeterministic output, then reports median timing, peak memory, and heap retained after an explicit GC under `.profiles/series`. Recorded non-baseline goldens currently cover `cats/separation-off`, `cats/repeats-0`, `cats/thorough`, and `k-logo/delta-e-40`; other case/variant pairs are rejected until an explicit golden is added.

The main number is `realizedError.weightedMean`. It replays the preview's Lab-space color-to-height projection and compares the virtual color at that printable height with the target color. Lower is better.

For a controlled comparison between revisions, override the captured automatic seed with the same explicit value and bypass the revision-specific golden assertions:

```sh
npm run benchmark:calibrated -- desk-landscape baseline --seed 1263681357 --report-only
```

The benchmark passes the fixture or override seed through to the production optimizer and reports weighted mean, p95, and coverage at Delta E 6. Use the same case, settings, and seed on both revisions; multiple fixed seeds are preferable for stochastic search tiers.

For Phase 3 and later, accept a change only when average realized error improves, no fixture regresses by more than 5%, and the 8-filament case stays within a 2-second budget on the comparison machine. Record the machine and the command when comparing reports.

## Smooth meshing presets

Run `npm run benchmark:meshing -- [baseline-ref]` for warmed, alternating-order median timings and mesh sizes on 256px/1024px logos and three 512px photo thresholds. Supply a Git ref before the strength presets (for example `cc577a7`) to compare the original smooth mesher in the same process and assert that Medium still prints the same outline, volume and bounds. None, Minimal, Medium, and Aggressive all report vertex and triangle counts; use several runs to distinguish timing noise from regressions.

## Mesh triangle budget

Run `npm run benchmark:mesh-budget -- [baseline-ref]` for the triangle count, vertex count, 3MF and STL size, and median meshing and export time of every Standard-mode mesher (Greedy and the three Smooth presets) on stacked logo and photo fixtures. With a Git ref, the ref's meshers and STL exporter run in the same process, every layer's volume, surface area and bounds are compared with theirs, and the run fails on any difference beyond float summation noise.

## Color reduction and WebAssembly

Run `npm run build:wasm` and then `npm run benchmark:quantize -- [--runs 3] [--only kmeans] [--image camera]` for the wall time of each color reduction step (K-means, Wu, Median Cut, Octree, the Auto merge and fixed-palette mapping) on the logo, Rocco, synthetic photo-like images and an 11-megapixel camera photo (`--image huge` adds a 16-megapixel image with more colors than any WebAssembly step takes; `--image split` adds three images whose colors show up only below a flat top or between long transparent runs, and `--image repeat` three with a few colors repeated over most of the image after 2^19 or 1.57M distinct ones), in JavaScript and with the experimental WebAssembly kernels. Each step is split into stages by its progress marks: counting colors, choosing the palette, recoloring pixels, and the final merge. The WebAssembly column includes every copy into and out of WebAssembly memory, and the header gives the binary size and instantiation time. Every case asserts that both backends produce the same pixels. To compare with an earlier build, run the same script in a worktree of that revision after building its kernels there.

## Image edits

Run `npm run benchmark:image-edits -- [--runs 3] [--only clean] [--image noise]` for the wall time of the 2D edits and checks that read every pixel (Clean edges, the Merge small colors statistics, Dedither, Merge narrow regions, printable detail, Round edges, Border, adjustments and Resize) at 11 megapixels: a reduced photo, a cutout, and flat, checkerboard, striped, noisy and ring images that are hard on one step or another. Edits with a WebAssembly kernel run both ways, copies included, and fail on any difference. The script also runs in a worktree of an earlier revision, to compare with it. Real waits also include reading the canvas and encoding the result as PNG, which the browser does.
