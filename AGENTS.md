# AGENTS.md

Repository guidance for coding agents working on Kromacut.

## Product Context

Kromacut turns a 2D image into a stacked, color-layered 3D print. The app reduces an uploaded
image to a small palette, lets users tune color order and per-color layer heights, previews the
result in Three.js, and exports printable STL or 3MF files.

The important mental model is "image colors become physical layers." UI changes often affect
geometry, slicer behavior, and print instructions at the same time.

## Domain Notes

- **Hiding Distance (HD):** Used by auto-paint to model light through thin filament layers with
  Beer-Lambert-style optical simulation. `filament.td` stores the frontlit hiding distance in mm
  (introduced in profile schema v2; v3 adds appearance evidence); the field keeps its historical
  `td` name for data compatibility. Conventional
  backlit/lithophane Transmission Distance values are an *input format* only — converted ×0.1
  (`FRONTLIT_TD_SCALE`) at entry or during the one-time v1→v2 migration, never stored. HD is not
  just a display value; changing how it is stored or rounded can change generated layer stacks.
- **Auto-paint layers:** Auto-paint chooses physical filament stacks for target image colors. The
  worker path exists so the optimizer tiers (Fast, Balanced, Thorough, Deep, Exact) do not freeze
  the UI. Older stored values such as `genetic` are mapped to tiers in `src/lib/optimizer.ts`.
- **Layer snapping:** Per-color heights and swap plans must stay aligned with layer height and
  first-layer height. Preserve the reconciliation logic in `useColorSlicing` and `useSwapPlan`
  when touching print settings.
- **Greedy/smooth meshing:** Mesh code is judged by slicer-safe topology, not just visual output.
  Avoid T-junctions, open boundaries, inverted winding, duplicate triangles, and non-manifold
  edges. The regression tests inspect these properties directly.
- **3MF exports:** The 3MF path preserves one printable object per physical layer where possible
  and uses physical filament colors instead of creating a new material for every preview color.
- **Dedithering:** This is a pre-quantization smoothing pass for isolated dithered pixels. Keep it
  separate from the quantizers unless the user asks for a combined workflow.
- **Filament profiles:** Auto-paint filament configurations persist to IndexedDB (with a
  localStorage fallback, see `src/lib/profileStorage.ts`) and are imported/exported as `.kfil`
  JSON; older `.kapp` files still import. Treat file shape and storage migration code as user data
  compatibility boundaries.

## Architecture To Preserve

- `App.tsx` owns the main workflow state and passes it down. Components should stay presentational
  or orchestration-focused; reusable behavior belongs in hooks.
- The build and Auto-paint settings live in one store, `useBuildSettings` (defaults, reducer and
  validation in `src/lib/buildSettings.ts`). Components read and change them through its context
  instead of props.
- `src/lib/*` is intended to stay React-free. Put algorithmic work there and keep browser/UI
  concerns in hooks/components. A few `src/lib` modules wrap browser APIs such as storage.
- The headless CLI in `cli/` (`npm run cli`, `cli/kromacut.mjs`, documented in `docs/CLI.md`) runs
  `src/lib` code directly in Node, so lib modules it reaches must import and run without a DOM.
  Options that change the physical model should reach the CLI and project files too.
- Shared domain types live in `src/types/` (`index.ts` plus domain files) to avoid circular imports
  between hooks, components, workers, and lib modules.
- The image pipeline uses separate original and processed canvases for non-destructive edits.
  Baking adjustments intentionally bumps `adjustmentsEpoch` so adjustment controls reset.
- Long-running work should keep the UI responsive. Existing patterns include the workers in
  `src/workers/` (auto-paint, multi-head, region stacks, dedither, image edits and others) and
  chunked/yielding mesh/export loops.
- The 3D preview uses crisp pixel textures (`NearestFilter`, no mipmaps) and layer geometry with
  per-face color/material semantics. A visually equivalent refactor can still break export
  topology, so verify both preview and exported model behavior.
- The desktop app's Content Security Policy in `src-tauri/tauri.conf.json` must keep `ipc:` and
  `http://ipc.localhost` in `connect-src`. Without them Tauri falls back to JSON for the rest of the
  session, and commands that send or return raw bytes get number arrays. The fake desktop in the
  browser tests cannot show this; `ipc-webview2.spec.ts` checks it in the real Windows app.
- The code of the 3D tab, with Three.js, loads after the start screen
  (`src/lib/loadThreeDWorkspace.ts`). `App.tsx` and what it imports may only take types from it; one
  other import puts 300 KB back into what every first visit waits for.
- Keep the repository root small. The TypeScript projects live in `config/` (the root
  `tsconfig.json` only references them), the Playwright configs in `tests/e2e/config/`, the
  Prettier and Knip settings in `package.json`, and the README, landing and badge images in
  `assets/`.
- `npx tsc -b` checks types with TypeScript 7, installed as `@typescript/native`. The `typescript`
  package is TypeScript 6, only for ESLint: typescript-eslint cannot use version 7 yet.

## Persistence And User Data

- Auto-paint UI state is stored under `kromacut.autopaint.v1` with legacy migration support
  (`src/lib/autoPaintStorage.ts`). Every storage key is listed in `src/lib/storageKeys.ts`.
- Print settings have their own storage helper; do not silently change units, defaults, or key
  names without a migration.
- Palette and filament profile import/export are user-facing data formats. Be conservative when
  renaming fields or changing validation.
- `.kproj` project files (`src/lib/projectFile.ts`) are a user data format too. They store the 2D
  undo history as replayable steps with checksums (`src/lib/historySteps.ts`), so a new 2D edit
  needs a history step type that can be replayed; otherwise only its changed pixels are saved.
- Local recovery keeps the working image and its undo history in IndexedDB
  (`src/lib/imageSession.ts`).

## Testing Guidance

While you work, run `npm run test:changed`. It runs only the unit test files that have not passed yet
with the current content of every file they read, and remembers passes for all worktrees of a clone
(`tests/helpers/testInputs.mjs`). CI never uses it.

The project uses a lightweight Node test runner with `node:test`. `npm test` runs every
`tests/**/*.test.ts`, covering meshing and 3MF topology, auto-paint, projects and history, the CLI,
i18n and the guides. Auto-paint, dedither and quantize golden files are refreshed with
`npm run test:autopaint:update`, `npm run test:dedither:update` and `npm run test:quantize:update`.
For a fast local loop, `npm run test:quick` runs the test files in parallel and skips the slow
golden and parity tests marked with `slowTest` (`tests/helpers/slowTest.ts`); `npm run test:parallel`
runs everything in parallel. `npm test` stays serial and runs everything.

CI runs every unit test, type check and e2e suite on the final commit of a pull request into
`develop` or `main`, except the on-demand suites below, and it must be green before a change lands. A
pull request into another branch gets no automatic run: start one with
`gh workflow run ci.yml --ref <branch>`. Don't repeat the full runs on your own machine: agents often
share one, and full runs side by side have pushed its load average past 100 and made tests time out.
Locally, run only the unit tests (`npm run test:changed`) and e2e specs your change affects. If you do need every unit
test on a shared machine, `npm test` uses the least CPU; the parallel commands only finish sooner.
Run one browser suite at a time, and stop the servers you start. Commit review fixes locally and push
them together: every push starts CI again and throws away the run before it.

Run the focused tests when touching:

- `src/lib/meshing.ts`
- `src/lib/export3mf.ts`
- code that changes layer counts, layer ordering, material colors, or generated geometry

For UI-only edits, lint/build is usually enough. For geometry, export, or auto-paint changes, prefer
adding a small regression test over relying on screenshots.

Browser tests use Playwright. `npm run test:e2e` runs only the `@smoke` tests against the production
build. Pages such as docs, landing, privacy, terms, 404, and i18n each have their own config in
`tests/e2e/config/` and `test:e2e:*` script, because they need a different server or port. Run an
area spec only through its own script; under another config it fails with a message naming the right
one. `npm run test:e2e:all` runs `@smoke` and then every area suite, always on fresh servers, and
fails if any suite fails or if any test is outside every suite. CI does this for you, so run it
locally only when you change the e2e runner or its configs. The
pull request workflow (`.github/workflows/ci.yml`) runs the same suites, spread over parallel jobs
by `scripts/run-e2e-suites.mjs --list`: `@smoke` is split by spec file over all the jobs, and two of
them also run the area suites, balanced by the CI seconds in `scripts/e2e-durations.json` (those
only balance the jobs; a missing file still runs). Each CI job runs two tests at once, also from the
same file, so a test must not depend on another one or on being alone; local runs keep one. A test much slower than the rest needs its own
spec file, or the job that gets it finishes last. On pull requests CI skips the Rust tests unless
`src-tauri`, `wasm`, `scripts/build-wasm.mjs`, `public/version.json`, `ci.yml` or an action the Rust
jobs use changed (keep that list in `ci.yml` in step with files the Rust code reads), and skips the
e2e suites when only root Markdown files, `.claude/CLAUDE.md`, `docs/` or `LICENSE` changed. It also
skips the e2e suites while a pull request is a draft and runs them when it is marked ready
(`gh pr ready`), so keep a pull request a draft while you still expect to push to it, such as during
review rounds. To run them on a draft anyway, start the CI workflow by hand on its branch. The
macOS Rust tests run only on pull requests into `main`, pushes to it and manual runs, because GitHub
is often short of macOS runners, so a macOS-only break shows up there and not on `develop`. A push
to `develop` skips the e2e suites, and the Rust tests if the branch did not need them, when it
merges a branch that already had all of `develop` and
whose CI ran those suites and passed. CI runs unit tests with `npm run test:parallel`: the same
files as `npm test`, each in its own process. `test:e2e:all` and CI's e2e jobs build the app once, then
serve that build to every suite; a suite run through its own script builds it first. Locally both keep
`dist/` when it already holds a build of the current sources (`scripts/build-for-e2e.mjs`). CI's e2e jobs set
`KROMACUT_E2E_BUNDLE_ONLY` to run `npm run build:bundle` instead of `npm run build`, skipping the type
and translation checks that the checks job already runs. The `@full` export matrix in `kromacut-flow.spec.ts` is too
slow for every change (its large-image cases allow 90 minutes each), so it is excluded; run it with
`test:e2e:matrix`, `test:e2e:stress`, or `test:e2e:full` when changing the main export flow. A new
e2e test must be tagged `@smoke` or matched by an area config, and a new area config must be added
to `scripts/run-e2e-suites.mjs`. `npm run test:e2e:firefox` compares image imports in Chromium,
Firefox and WebKit, checks there that an opened project's undo steps rebuild exactly, and checks in
WebKit that the recovered image survives a restart; on Windows
`npm run test:e2e:webview2` runs the same cases in a built desktop app's WebView2, and checks there
that every WebAssembly kernel runs and gives JavaScript's result (`KROMACUT_E2E_LARGE_IMAGE=1` adds
an 11-megapixel photo). Both are listed as on-demand suites there, so CI does not run them; run them
when changing image import, decode or recovery code, and the WebView2 one also when changing the
kernels or how they load.

## Changelog Guidance

Update `CHANGELOG.md` under the current unreleased version for most completed changes. In general,
add an entry for user-visible features, bug fixes, behavior changes, export/geometry changes,
persistence or data-format changes, performance work, release/build changes, and meaningful new test
coverage or fixtures. Skip changelog entries for purely internal cleanup, typo-only edits, temporary
debugging, or mechanical refactors that do not change behavior or coverage.

Classify changelog entries relative to the last released version, not relative to earlier commits in
the same unreleased section. If a feature, test suite, or workflow was added during the current
unreleased version, later refinements to that same new work should usually stay under `Added` or be
folded into the original bullet, not listed as `Changed` or `Fixed`.

## Documentation Guidance

Kromacut has user-facing in-app documentation in `src/docs`. When changing behavior that affects how
someone uses the app, check whether those docs need to move with the code. This especially applies
to workflow steps, settings, import/export formats, print instructions, auto-paint behavior,
dedithering, supported platforms, release/update behavior, and troubleshooting advice.

Docs updates should explain the practical user-facing behavior, not implementation details. Skip
docs changes for purely internal cleanup, visual polish that does not change usage, or temporary
debugging.

Every guide is fully translated in `src/locales/<language>/docs`, with titles and descriptions in
each `docsMeta.json`. Update all eleven translations with the English guide, keeping headings,
links, list items and table cells the same; `npm run check:i18n` (part of `npm run build`) fails
when they drift. See `docs/i18n.md`.

## Editing Heuristics

- Preserve printability over cosmetic simplification. If mesh/export code gets shorter but loses
  topology guarantees, it is probably wrong.
- Keep algorithm changes deterministic where possible. If randomness is involved, expose or reuse a
  seed so regressions can be reproduced.
- Be careful with "obvious" rounding. Color values, TD values, layer heights, and 3MF vertex
  coordinates each have different tolerance constraints.
- When adding UI controls, wire them through print instructions, persistence, project files, the
  CLI, export metadata, and preview rebuild triggers if they affect the physical model.
- Prefer existing Shadcn/Radix and hook patterns. New abstractions should reduce real duplication
  or isolate a domain rule, not just move code around.
