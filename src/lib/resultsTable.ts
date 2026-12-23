import type { AutoPaintResultSummary, ResultColorSummary } from './autoPaintResultSummary.ts';
import { localizeDecimal } from './numberFormat.ts';

export interface ResultsTableText {
    target: string;
    predicted: string;
    deltaE: string;
    share: string;
    source: string;
    noPrediction: string;
    method: (method: ResultColorSummary['method']) => string;
}

/**
 * The Colors list in Results as tab-separated text, which spreadsheets paste into cells. Numbers
 * use the decimal mark of `language` but always the digits 0-9, so they stay numbers there.
 */
export function resultsTable(
    colors: readonly ResultColorSummary[],
    unmappedColors: AutoPaintResultSummary['unmappedColors'],
    text: ResultsTableText,
    language?: string
): string {
    const number = (value: number) => localizeDecimal(value.toFixed(2), language);
    return [
        [text.target, text.predicted, text.deltaE, text.share, text.source],
        ...colors.map((color) => [
            color.targetHex,
            color.predictedHex,
            number(color.deltaE),
            number(color.share * 100),
            text.method(color.method),
        ]),
        ...unmappedColors.map((color) => [
            color.hex,
            '',
            '',
            number(color.share * 100),
            text.noPrediction,
        ]),
    ]
        .map((row) => row.join('\t'))
        .join('\n');
}
