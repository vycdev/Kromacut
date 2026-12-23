/**
 * What a set of Auto-paint settings would print, without applying them: the picture of the build
 * and the numbers a comparison shows. It plans the build with the code the 3D panel's Apply uses,
 * so the picture is the one the real build prints.
 */
import type { BuildSettings, RegionStackPlan, Swatch } from '../types/index.ts';
import type { AppearanceProfileV1 } from './appearanceProfile.ts';
import type { AutoPaintPlanRun } from './autoPaintInputs.ts';
import type { ImportantArea } from './importantArea.ts';
import { baseLayerCount } from './baseLayer.ts';
import {
    renderBuiltPicture,
    summarizeBuiltPicture,
    type BuiltPictureSummary,
} from './builtPicture.ts';
import {
    buildStateHeadSchedule,
    buildStateSwapPlan,
    headlessSettingsFromBuildSettings,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
} from './headlessBuild.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import type { FillerModel } from './fillerFilament.ts';
import type { ModelBuildImage } from './modelBuild.ts';
import { modelDepth } from './modelDepth.ts';

export interface PlanPreviewRequest {
    /** The 2D image. */
    image: ModelBuildImage;
    /** Its opaque swatches, in Swatches order. */
    filtered: Swatch[];
    settings: BuildSettings;
    /** The profile's appearance evidence, serialized. */
    appearanceJson?: string;
    /** The marked part of the image, if any. */
    importantArea?: ImportantArea | null;
    /** The Auto-paint search of these settings, when there is one; without it Auto-paint runs. */
    search?: AutoPaintPlanRun;
}

export interface PlanPreview {
    search: AutoPaintPlanRun;
    picture: ModelBuildImage;
    summary: BuiltPictureSummary;
    /** The plan's height in mm, as Results gives it; less prints when no color reaches the top. */
    height: number;
    /** Filament changes by hand, or null when layers mix filaments and no sequence exists. */
    swaps: number | null;
    /** Filaments the build prints with, in list order. */
    filamentIds: string[];
    /** The profile's color measurements shaped this prediction. */
    measured: boolean;
}

/** Whether the build has hidden material for its filler; often there is none. */
function fillerPrints(filler: FillerModel, plan?: RegionStackPlan, flatPaint?: boolean): boolean {
    const { startLayer = 0, sharedLayers, colorLayers, hiddenLayers } = filler;
    if (colorLayers) return Object.values(colorLayers).some((end) => end > startLayer);
    if (sharedLayers !== undefined) return sharedLayers > 0;
    // A Flat Paint slab also backs its shorter columns with the filler, so only a picture of one
    // height can do without it. That is not worth planning the slab for.
    if (flatPaint || !plan) return true;
    const firstLayer = printableFirstLayerHeight(plan.layerHeight, plan.firstLayerHeight);
    return plan.stacks.some(({ runs }) => {
        const layers = runs
            .flatMap(({ filamentId, layerCount }) => Array<string>(layerCount).fill(filamentId))
            .map((filamentId, layer) => ({
                filamentId,
                thickness: layer === 0 ? firstLayer : plan.layerHeight,
            }));
        return Math.min(layers.length - 1 - startLayer, hiddenLayers(layers)) > 0;
    });
}

export async function previewPlan(
    { image, filtered, settings, appearanceJson, importantArea, search }: PlanPreviewRequest,
    onProgress?: (iteration: number, total: number) => void
): Promise<PlanPreview> {
    const plan = planAutoPaintBuild({
        ...headlessSettingsFromBuildSettings(settings),
        image,
        filtered,
        appearance: appearanceJson
            ? (JSON.parse(appearanceJson) as AppearanceProfileV1)
            : undefined,
        importantArea,
        search,
        onOptimizerProgress: onProgress,
    });
    const { state, simulation, regionStackPlan } = plan;
    const { width, height, data } = simulation;
    const modelSettings = modelBuildSettingsFromState(state);
    const picture = await renderBuiltPicture({ width, height, data }, modelSettings);
    const { filler } = modelSettings;
    const finalStack = plan.result.finalStack;
    const schedule = state.multiHeadMode ? buildStateHeadSchedule(state) : null;
    // Region stacks and head loads print in place of the shared stack.
    const printed = regionStackPlan
        ? regionStackPlan.stacks.flatMap(({ runs }) => runs)
        : schedule
          ? schedule.flatMap(({ nozzles }) => nozzles.filter((nozzle) => !nozzle.empty))
          : finalStack.layers;
    const used = new Set([
        ...printed.map(({ filamentId }) => filamentId),
        ...(filler && fillerPrints(filler, regionStackPlan, state.flatPaint)
            ? [filler.filamentId]
            : []),
    ]);
    return {
        search: plan.search,
        picture,
        summary: summarizeBuiltPicture(image, picture),
        height: modelDepth({
            colorOrder: state.colorOrder,
            colorSliceHeights: state.colorSliceHeights,
            layerHeight: state.layerHeight,
            slicerFirstLayerHeight: state.slicerFirstLayerHeight,
            flatPaint: !!state.flatPaint,
            flatPaintFaceUp: !!state.flatPaintFaceUp,
            hasBaseLayer: baseLayerCount(finalStack) > 0,
        }),
        swaps: schedule
            ? schedule.reduce((sum, event) => sum + (event.isPrePrint ? 0 : event.swapCount), 0)
            : state.flatPaint || regionStackPlan
              ? null
              : buildStateSwapPlan(state).filter(({ type }) => type === 'swap').length,
        filamentIds: settings.filaments.map(({ id }) => id).filter((id) => used.has(id)),
        // Any part of the evidence counts: the ranking fit, Stack Matrix optics, or measured layers.
        measured:
            finalStack.appearanceModel.applied ||
            !!finalStack.appearanceModel.effectiveOptics?.applied ||
            finalStack.layers.some(
                ({ appearanceStatus }) =>
                    appearanceStatus !== 'estimated' && appearanceStatus !== 'compared'
            ),
    };
}
