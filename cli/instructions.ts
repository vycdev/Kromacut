/** Print instructions in English, the same text as the app's Copy button with English selected. */
import { englishT } from '../src/lib/i18n.ts';
import { buildStatePrintInstructionsText } from '../src/lib/headlessBuild.ts';
import type { PrintInstructionsTranslator } from '../src/lib/swapPlan.ts';
import type { FillerSummary, ThreeDControlsStateShape } from '../src/types/index.ts';
import { toJson } from './context.ts';
import type { BuildDescription } from './pipeline.ts';

/** The app's English catalog, so the text matches the app with English selected word for word. */
export const ENGLISH_PRINTING: PrintInstructionsTranslator = { t: englishT };

/** `fillerSummary` is what the model build reported the filler does, when a model was built. */
export function printInstructionsText(
    state: ThreeDControlsStateShape,
    fillerSummary?: FillerSummary | null
): string {
    return buildStatePrintInstructionsText(state, ENGLISH_PRINTING, fillerSummary);
}

/** The instructions file: `.json` gets the build description and the text, anything else the text. */
export function instructionsFile(
    path: string,
    state: ThreeDControlsStateShape,
    description: BuildDescription,
    fillerSummary?: FillerSummary | null
): string {
    const text = printInstructionsText(state, fillerSummary);
    if (path.toLowerCase().endsWith('.json')) {
        return `${toJson({ instructions: text, build: description })}\n`;
    }
    return `${text}\n`;
}
