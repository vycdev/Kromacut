/**
 * What to do with a downloaded 3MF, in short: the note shown after the download. It is derived
 * like Print Instructions, so both describe the same print. React-free.
 */
import type { FillerSummary, ThreeDControlsStateShape } from '../types/index.ts';
import {
    instructionHeadSchedule,
    instructionSwapPlan,
    printInstructionSettingsFromState,
} from './printInstructionSettings.ts';

export type DownloadSteps =
    /** One nozzle: a starting filament and the 1-based layers to swap at. */
    | {
          kind: 'swaps';
          startColor: string | null;
          /** The starting Auto-paint filament. */
          startFilamentId?: string;
          swapLayers: number[];
      }
    /** Multi-head: load the heads, then swap at these layers, if any. */
    | { kind: 'heads'; swapLayers: number[] }
    /** Flat Paint and per-region stacks: the slicer assigns a filament to each part. */
    | { kind: 'assign' };

const unique = (layers: number[]) => [...new Set(layers)].sort((a, b) => a - b);

export function downloadSteps(
    state: ThreeDControlsStateShape,
    fillerSummary?: FillerSummary | null
): DownloadSteps {
    const settings = printInstructionSettingsFromState(state, fillerSummary);
    if (settings.flatPaint || settings.regionStacks) return { kind: 'assign' };
    const heads = instructionHeadSchedule(settings);
    if (heads) {
        const swaps = heads.filter((event) => !event.isPrePrint && event.swapCount > 0);
        return { kind: 'heads', swapLayers: unique(swaps.map((event) => event.startLayer)) };
    }
    const plan = instructionSwapPlan(settings);
    const start = plan[0]?.type === 'start' ? plan[0] : null;
    return {
        kind: 'swaps',
        startColor: start?.swatch.hex ?? null,
        ...(start?.filamentId === undefined ? {} : { startFilamentId: start.filamentId }),
        swapLayers: unique(plan.flatMap((entry) => (entry.type === 'swap' ? [entry.layer] : []))),
    };
}
