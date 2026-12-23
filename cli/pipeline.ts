/**
 * The build both `autopaint` and `export` run: load the source, resolve settings, then plan the
 * manual or Auto-paint stack exactly as the 3D panel's Apply does.
 */
import * as THREE from 'three';
import type { AutoPaintProfile } from '../src/lib/profileManager.ts';
import {
    buildStateHeadSchedule,
    buildStateSwapPlan,
    manualBuildState,
    manualColorStack,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
    type AutoPaintPlan,
    type HeadlessAutoPaintSettings,
    type HeadlessPrintSettings,
} from '../src/lib/headlessBuild.ts';
import {
    buildModelMeshes,
    modelStlUnavailable,
    opaqueBounds,
    type ModelBuildBounds,
    type ModelBuildResult,
} from '../src/lib/modelBuild.ts';
import { KROMACUT_BUILD_EXPORT_MESHES, KROMACUT_SOURCE_IMAGE } from '../src/lib/export3mf.ts';
import { describePrintProfile } from '../src/lib/printProfile.ts';
import { expandShortHex } from '../src/lib/colorUtils.ts';
import { summarizeAutoPaintResult } from '../src/lib/autoPaintResultSummary.ts';
import { printLayerStartingAt, printableFirstLayerHeight } from '../src/lib/colorSliceHeight.ts';
import type { Swatch, ThreeDControlsStateShape } from '../src/types/index.ts';
import type { OptionSpec, ParsedOptions } from './args.ts';
import type { CommandContext } from './context.ts';
import { CliError, usage } from './errors.ts';
import {
    loadImportantArea,
    loadPrintProfile,
    loadProfile,
    loadSource,
    opaqueSwatches,
    resolveAutoPaintSettings,
    resolvePrintSettings,
    selectFilaments,
    type AutoPaintMode,
    type LoadedSource,
} from './inputs.ts';

export const MANUAL_OPTIONS: OptionSpec[] = [
    {
        name: 'paint',
        type: 'choice',
        value: '<manual|autopaint>',
        choices: ['manual', 'autopaint'],
        description:
            'Paint mode (default: autopaint with --profile or a project with filaments, else manual)',
    },
    {
        name: 'order',
        type: 'list',
        value: '<i|#hex,...>',
        description:
            'Manual: bottom-to-top color order as swatch indices or hex colors (default: darkest first, as the app orders a new image)',
    },
    {
        name: 'heights',
        type: 'list',
        value: '<mm,...|i=mm|#hex=mm>',
        description:
            'Manual: color heights, one per swatch index or as index=mm / #hex=mm pairs (snapped to the layer grid)',
    },
    {
        name: 'max-colors',
        type: 'integer',
        value: '<n>',
        min: 1,
        max: 16384,
        description:
            'Refuse images with more opaque colors than this (default 64 manual, 256 Auto-paint); quantize first',
    },
];

export interface PreparedBuild {
    source: LoadedSource;
    print: HeadlessPrintSettings;
    paintMode: 'manual' | 'autopaint';
    filtered: Swatch[];
    state: ThreeDControlsStateShape;
    /** The pixels the model is built from (Auto-paint uses the printable-detail pixels). */
    buildPixels: Uint8ClampedArray;
    bounds: ModelBuildBounds;
    autoPaint?: {
        plan: AutoPaintPlan;
        settings: HeadlessAutoPaintSettings;
        mode: AutoPaintMode;
        profile: { name: string; id: string; source: 'community' | 'file' | 'project' };
    };
}

function resolveManualOrder(
    tokens: string[] | undefined,
    filtered: Swatch[]
): number[] | undefined {
    if (!tokens?.length) return undefined;
    const seen = new Set<number>();
    return tokens.map((token) => {
        const index = indexForToken(token, filtered);
        if (index === undefined) {
            throw usage(
                `--order: "${token}" is not a swatch index (0–${filtered.length - 1}) or image color`
            );
        }
        if (seen.has(index)) {
            throw usage(`--order: color ${index} ("${token}") is listed more than once`);
        }
        seen.add(index);
        return index;
    });
}

function indexForToken(token: string, filtered: Swatch[]): number | undefined {
    if (/^\d+$/.test(token)) {
        const index = Number(token);
        return index < filtered.length ? index : undefined;
    }
    const hex = (token.startsWith('#') ? token : `#${token}`).toLowerCase();
    const index = filtered.findIndex((swatch) => swatch.hex.toLowerCase() === hex);
    return index >= 0 ? index : undefined;
}

function resolveManualHeights(
    tokens: string[] | undefined,
    filtered: Swatch[]
): number[] | undefined {
    if (!tokens?.length) return undefined;
    const heights: number[] = [];
    const keyed = tokens.some((token) => token.includes('='));
    tokens.forEach((token, position) => {
        let index: number | undefined = position;
        let raw = token;
        if (keyed) {
            const [key, value] = token.split('=');
            index = value === undefined ? undefined : indexForToken(key, filtered);
            raw = value ?? '';
        }
        const height = Number(raw);
        if (index === undefined || index >= filtered.length) {
            throw usage(
                `--heights: "${token}" does not name one of the ${filtered.length} image colors`
            );
        }
        if (!Number.isFinite(height) || height <= 0) {
            throw usage(`--heights: "${token}" needs a positive height in mm`);
        }
        heights[index] = height;
    });
    return heights;
}

/** Decide the paint mode: explicit flag, then --profile, then a project's own mode. */
function resolvePaintMode(options: ParsedOptions, source: LoadedSource): 'manual' | 'autopaint' {
    if (options.paint) return options.paint as 'manual' | 'autopaint';
    if (options.profile) return 'autopaint';
    const working = source.project?.working3D;
    if (working?.paintMode === 'autopaint' && working.filaments?.length) return 'autopaint';
    return 'manual';
}

async function resolveFilaments(
    context: CommandContext,
    options: ParsedOptions,
    source: LoadedSource
): Promise<{ profile: AutoPaintProfile; source: 'community' | 'file' | 'project' }> {
    if (typeof options.profile === 'string') {
        const loaded = await loadProfile(
            context,
            options.profile,
            options['profile-name'] as string | undefined
        );
        return { profile: loaded.profile, source: loaded.source };
    }
    const filaments = source.project?.working3D.filaments;
    if (filaments?.length) {
        return {
            source: 'project',
            profile: {
                id: 'project',
                name: `${source.project?.name || 'Project'} filaments`,
                version: 3,
                filaments,
                createdAt: 0,
                updatedAt: 0,
            },
        };
    }
    throw usage('Auto-paint needs filaments: pass --profile <file|community-profile-id>');
}

export async function prepareBuild(
    context: CommandContext,
    sourcePath: string,
    options: ParsedOptions,
    forcedMode?: 'autopaint'
): Promise<PreparedBuild> {
    const source = await loadSource(context, sourcePath);
    const printProfile = await loadPrintProfile(context, options);
    const print = resolvePrintSettings(options, source.project, printProfile);
    if (
        print.layerHeight >
        printableFirstLayerHeight(print.layerHeight, print.slicerFirstLayerHeight) + 1e-9
    ) {
        throw usage('Layer height must not exceed the first layer height');
    }
    const filtered = opaqueSwatches(source.image);
    if (filtered.length === 0) {
        throw new CliError('INVALID_INPUT', `${sourcePath}: the image has no opaque pixels`);
    }
    const paintMode = forcedMode ?? resolvePaintMode(options, source);
    const maxColors =
        (options['max-colors'] as number | undefined) ?? (paintMode === 'manual' ? 64 : 256);
    if (filtered.length > maxColors) {
        throw new CliError(
            'INVALID_INPUT',
            `${sourcePath} has ${filtered.length} colors; ${paintMode === 'manual' ? 'manual mode prints one layer group per color' : 'Auto-paint targets every color'}. ` +
                `Reduce it first (e.g. \`kromacut process ${sourcePath} --colors 8 -o reduced.png\`) or raise --max-colors.`,
            { colorCount: filtered.length, maxColors }
        );
    }

    if (paintMode === 'manual') {
        if (options['important-area'] || options['important-strength']) {
            throw usage('--important-area and --important-strength apply to Auto-paint only');
        }
        const stack = manualColorStack(filtered, print, {
            colorOrder: resolveManualOrder(options.order as string[] | undefined, filtered),
            colorSliceHeights: resolveManualHeights(
                options.heights as string[] | undefined,
                filtered
            ),
        });
        const state = manualBuildState(filtered, print, stack);
        return {
            source,
            print,
            paintMode,
            filtered,
            state,
            buildPixels: source.image.data,
            bounds: opaqueBounds(source.image),
        };
    }

    if (options.order || options.heights) {
        throw usage('--order and --heights apply to manual mode only');
    }
    const { profile, source: profileSource } = await resolveFilaments(context, options, source);
    const filaments = selectFilaments(profile, options.filaments as string[] | undefined);
    const { settings, mode } = resolveAutoPaintSettings(options, source.project, printProfile);
    context.log(
        `Auto-paint: ${filtered.length} image colors, ${filaments.length} filaments, ${mode} layout`
    );
    const importantArea =
        typeof options['important-area'] === 'string'
            ? await loadImportantArea(context, options['important-area'], source.image)
            : source.importantArea;
    let plan: AutoPaintPlan;
    try {
        plan = planAutoPaintBuild({
            image: source.image,
            filtered,
            filaments,
            appearance: profile.appearance,
            print,
            autoPaint: settings,
            importantArea,
            onOptimizerProgress: (iteration, total) =>
                context.progress('Optimizing filament stack', total > 0 ? iteration / total : 0),
        });
    } catch (error) {
        if (error instanceof CliError) throw error;
        throw new CliError(
            'FAILED',
            `Auto-paint failed: ${error instanceof Error ? error.message : String(error)}`
        );
    }
    for (const notice of plan.notices) context.warn(notice);
    if (importantArea && !plan.simulation.colorStats.some((color) => color.markedCount)) {
        context.warn('The important area covers no pixels that print');
    } else if (importantArea && !plan.result.importantArea && mode !== 'multi-head') {
        // Multi-head has its own notice, and may find a layout at another strength.
        context.warn('The important area changes nothing without --enhanced-match');
    } else if (!importantArea && options['important-strength']) {
        context.warn('--important-strength changes nothing without an important area');
    }
    const buildImage = {
        data: plan.simulation.data,
        width: plan.simulation.width,
        height: plan.simulation.height,
    };
    return {
        source,
        print,
        paintMode,
        filtered,
        state: plan.state,
        buildPixels: plan.simulation.data,
        bounds: opaqueBounds(buildImage),
        autoPaint: {
            plan,
            settings,
            mode,
            profile: { name: profile.name, id: profile.id, source: profileSource },
        },
    };
}

/** Mesh a prepared build as the 3D view does, without yielding. */
export async function buildModel(
    context: CommandContext,
    build: PreparedBuild
): Promise<{ root: THREE.Group; result: ModelBuildResult; stlUnavailable: boolean }> {
    const settings = modelBuildSettingsFromState(build.state);
    const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
    let result: ModelBuildResult | null;
    try {
        result = await buildModelMeshes(
            {
                data: build.buildPixels,
                width: build.source.image.width,
                height: build.source.image.height,
            },
            build.bounds,
            settings,
            {
                yieldFrame: async () => undefined,
                meshYield: noYield,
                exportYield: noYield,
                onProgress: (fraction) => context.progress('Building model', fraction),
            }
        );
    } catch (error) {
        throw new CliError(
            'FAILED',
            `Model build failed: ${error instanceof Error ? error.message : String(error)}`
        );
    }
    if (!result || result.meshes.length === 0) {
        throw new CliError('FAILED', 'The model build produced no geometry');
    }
    const root = new THREE.Group();
    for (const mesh of result.meshes) root.add(mesh);
    if (result.buildExportMeshes)
        root.userData[KROMACUT_BUILD_EXPORT_MESHES] = result.buildExportMeshes;
    const stlUnavailable = modelStlUnavailable(settings);
    root.userData.kromacutStlUnavailable = stlUnavailable;
    // The 3MF stores the processed image, as the app's export stores its 2D canvas, and makes
    // its thumbnails from it.
    root.userData[KROMACUT_SOURCE_IMAGE] = build.source.image;
    return { root, result, stlUnavailable };
}

const hex = (value: string) => expandShortHex(value.slice(0, 7)).toUpperCase();

/** Machine-readable description of a build: stack, swaps, colors and Auto-paint quality. */
export function describeBuild(build: PreparedBuild) {
    const { state, print } = build;
    const firstLayer = printableFirstLayerHeight(print.layerHeight, print.slicerFirstLayerHeight);
    const swapPlan = buildStateSwapPlan(state).map((entry) =>
        entry.type === 'start'
            ? { type: 'start' as const, color: hex(entry.swatch.hex), layer: 1, height: 0 }
            : {
                  type: 'swap' as const,
                  color: hex(entry.swatch.hex),
                  layer: entry.layer,
                  height: entry.height,
              }
    );
    const base = {
        paintMode: build.paintMode,
        image: {
            width: build.source.image.width,
            height: build.source.image.height,
            colors: build.filtered.length,
            modelWidthMm: build.bounds.boxW * print.pixelSize,
            modelDepthMm: build.bounds.boxH * print.pixelSize,
        },
        print: {
            ...print,
            ...(print.printProfile
                ? { printProfile: describePrintProfile(print.printProfile) }
                : {}),
            printableFirstLayerHeight: firstLayer,
        },
        swapPlan,
    };
    if (build.paintMode === 'manual') {
        let top = 0;
        const layers = state.colorOrder.map((swatchIndex, position) => {
            const thickness =
                position === 0
                    ? Math.max(state.colorSliceHeights[swatchIndex], firstLayer)
                    : state.colorSliceHeights[swatchIndex];
            const startHeight = top;
            top += thickness;
            return {
                swatchIndex,
                color: hex(state.filteredSwatches[swatchIndex].hex),
                pixels: state.filteredSwatches[swatchIndex].count ?? 0,
                startHeight,
                endHeight: top,
                thickness,
                startLayer:
                    position === 0
                        ? 1
                        : printLayerStartingAt(startHeight, print.layerHeight, firstLayer),
            };
        });
        return { ...base, paintMode: 'manual' as const, totalHeight: top, layers };
    }
    const auto = build.autoPaint!;
    const { plan } = auto;
    const { result } = plan;
    const pixelCounts = new Map<string, number>();
    for (const swatch of plan.printableSwatches) {
        const key = swatch.hex.slice(0, 7).toLowerCase();
        pixelCounts.set(key, (pixelCounts.get(key) ?? 0) + (swatch.count ?? 0));
    }
    const summary = summarizeAutoPaintResult(result, { pixelCounts });
    const filamentById = new Map(state.filaments.map((filament) => [filament.id, filament]));
    const describeFilament = (id: string, color: string) => ({
        filamentId: id,
        name: filamentById.get(id)?.name ?? null,
        color: hex(color),
    });
    const diagnostics = plan.simulation.diagnostics;
    // Without a marked area, its strength and match say nothing.
    const { importantAreaStrength, ...settings } = auto.settings;
    return {
        ...base,
        paintMode: 'autopaint' as const,
        mode: auto.mode,
        profile: { ...auto.profile, filamentCount: state.filaments.length },
        autoPaint: {
            ...settings,
            ...(result.importantArea && { importantAreaStrength }),
            maxHeight: auto.settings.maxHeight ?? null,
            optimizerSeed: auto.settings.optimizerSeed ?? null,
        },
        totalHeight: result.totalHeight,
        idealHeight: result.idealHeight,
        autoHeight: result.autoHeight,
        compressionRatio: result.compressionRatio,
        printableLayerCount: result.finalStack.layers.length,
        stack: result.layers.map((layer) => ({
            ...describeFilament(layer.filamentId, layer.filamentColor),
            startHeight: layer.startHeight,
            endHeight: layer.endHeight,
            startLayer:
                layer.startHeight <= 0
                    ? 1
                    : printLayerStartingAt(layer.startHeight, print.layerHeight, firstLayer),
        })),
        colors: summary.colors.map((color) => {
            const mapping = result.finalStack.targetMappings.find(
                (m) => m.targetColor.hex.toLowerCase() === color.targetHex.toLowerCase()
            );
            return {
                target: hex(color.targetHex),
                predicted: hex(color.predictedHex),
                deltaE00: color.deltaE,
                share: color.share,
                height: mapping?.projectedHeight ?? null,
                predictionMethod: color.method,
                predictionConfidence: color.predictionConfidence,
            };
        }),
        unmappedColors: summary.unmappedColors.map((c) => ({ color: hex(c.hex), share: c.share })),
        deltaE00: {
            average: summary.error.average,
            median: summary.error.median,
            p95: summary.error.p95,
            worst: summary.error.worst
                ? {
                      target: hex(summary.error.worst.targetHex),
                      predicted: hex(summary.error.worst.predictedHex),
                      deltaE00: summary.error.worst.deltaE,
                  }
                : null,
        },
        ...(result.importantArea && { importantArea: result.importantArea }),
        quality: {
            confidence: result.confidence,
            label: summary.qualityLabel,
            factors: result.confidenceFactors,
            certainty: summary.certainty,
            certaintyBand: summary.certaintyBand,
            nextStep: summary.nextStep.kind,
        },
        optimizer: result.optimizerMetadata ?? null,
        colorSeparation: result.colorSeparation ?? null,
        printableDetail: {
            sourceColorCount: diagnostics.sourceColorCount,
            printableColorCount: diagnostics.printableColorCount,
            lostColorCount: diagnostics.lostColorCount,
            changedPixelCount: diagnostics.changedPixelCount,
            omittedPixelCount: diagnostics.omittedPixelCount,
            affectedFraction: diagnostics.affectedFraction,
        },
        multiHead: state.multiHeadMode
            ? {
                  heads: state.multiHeadCount,
                  headSchedule: (buildStateHeadSchedule(state) ?? []).map((event) => ({
                      startLayer: event.startLayer,
                      prePrint: !!event.isPrePrint,
                      swapCount: event.swapCount,
                      heads: event.nozzles.map((nozzle) => ({
                          head: nozzle.nozzle,
                          filamentId: nozzle.filamentId,
                          name: nozzle.filamentName,
                          color: hex(nozzle.filamentHex),
                          changed: nozzle.changed,
                          empty: !!nozzle.empty,
                      })),
                  })),
              }
            : null,
        regionStacks: plan.regionStackPlan
            ? {
                  layerCount: plan.regionStackPlan.layerCount,
                  stacks: plan.regionStackPlan.stacks.map((stack) => ({
                      target: hex(stack.targetHex),
                      predicted: hex(stack.predictedHex),
                      deltaE00: stack.deltaE,
                      runs: stack.runs.map((run) => ({
                          ...describeFilament(run.filamentId, run.filamentColor),
                          layers: run.layerCount,
                      })),
                  })),
              }
            : null,
        notices: plan.notices,
    };
}

export type BuildDescription = ReturnType<typeof describeBuild>;
