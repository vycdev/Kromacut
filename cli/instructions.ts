/** Print instructions in English, the same text as the app's Copy button with English selected. */
import { readFileSync } from 'node:fs';
import { buildStatePrintInstructionsText } from '../src/lib/headlessBuild.ts';
import type { PrintInstructionsTranslator } from '../src/lib/swapPlan.ts';
import type { FillerSummary, ThreeDControlsStateShape } from '../src/types/index.ts';
import { toJson } from './context.ts';
import type { BuildDescription } from './pipeline.ts';

let printingMessages: Record<string, unknown> | undefined;

function englishPrinting(): Record<string, unknown> {
    printingMessages ??= JSON.parse(
        readFileSync(new URL('../src/locales/en/printing.json', import.meta.url), 'utf8')
    ) as Record<string, unknown>;
    return printingMessages;
}

export const ENGLISH_PRINTING: PrintInstructionsTranslator = {
    t(key, values) {
        const found = key
            .replace(/^printing:/, '')
            .split('.')
            .reduce<unknown>(
                (node, part) =>
                    node && typeof node === 'object'
                        ? (node as Record<string, unknown>)[part]
                        : undefined,
                englishPrinting()
            );
        const text = typeof found === 'string' ? found : key;
        return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
            values && name in values ? String(values[name]) : match
        );
    },
    translate: (message) => message,
};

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
