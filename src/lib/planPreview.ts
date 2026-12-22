/**
 * What a set of Auto-paint settings would print, without applying them: the picture of the build
 * and the numbers a comparison shows. It plans the build with the code the 3D panel's Apply uses,
 * so the picture is the one the real build prints.
 */
import type { BuildSettings, Swatch } from '../types/index.ts';
import type { AppearanceProfileV1 } from './appearanceProfile.ts';
import type { AutoPaintResult } from './autoPaint.ts';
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
    /** The Auto-paint result of these settings, when there is one; without it Auto-paint runs. */
    result?: AutoPaintResult;
}

export interface PlanPreview {
    result: AutoPaintResult;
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

export async function previewPlan(
    { image, filtered, settings, appearanceJson, result }: PlanPreviewRequest,
    onProgress?: (iteration: number, total: number) => void
): Promise<PlanPreview> {
    const plan = planAutoPaintBuild({
        ...headlessSettingsFromBuildSettings(settings),
        image,
        filtered,
        appearance: appearanceJson
            ? (JSON.parse(appearanceJson) as AppearanceProfileV1)
            : undefined,
        result,
        onOptimizerProgress: onProgress,
    });
    const { state, simulation, regionStackPlan } = plan;
    const { width, height, data } = simulation;
    const picture = await renderBuiltPicture(
        { width, height, data },
        modelBuildSettingsFromState(state)
    );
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
        ...(state.builtFiller ? [state.builtFiller.filamentId] : []),
    ]);
    return {
        result: plan.result,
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
