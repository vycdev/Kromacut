import type { FrontlitCalibrationRead } from './calibration.ts';

/** One wedge the user reads back: a filament printed over one base. */
export interface WedgeReadTarget {
    key: string;
    baseColor: string;
}

export interface WedgeReadSummary {
    /** Reads for the fit, or null while one is missing or impossible. */
    reads: FrontlitCalibrationRead[] | null;
    /** Bases with a usable match read. */
    filled: number;
    /** Something was typed, usable or not. Only an untouched filament is skipped silently. */
    touched: boolean;
    /** Something was typed that is not a patch on this wedge. */
    outOfRange: boolean;
}

/** The patch number a field holds, or null when the printed wedge has no such patch. */
export function wedgePatchNumber(text: string | undefined, maxLayers: number): number | null {
    const trimmed = (text ?? '').trim();
    const value = Number(trimmed);
    return trimmed !== '' && Number.isInteger(value) && value >= 1 && value <= maxLayers
        ? value
        : null;
}

/** Turns what was typed for one filament into calibration reads, as the preview and save use them. */
export function summarizeWedgeReads(
    targets: readonly WedgeReadTarget[],
    matchTexts: Readonly<Record<string, string>>,
    mergeTexts: Readonly<Record<string, string>>,
    maxLayers: number
): WedgeReadSummary {
    const reads: FrontlitCalibrationRead[] = [];
    let touched = false;
    let outOfRange = false;
    const parse = (text: string | undefined) => {
        const layers = wedgePatchNumber(text, maxLayers);
        if ((text ?? '').trim() !== '') {
            touched = true;
            if (layers === null) outOfRange = true;
        }
        return layers;
    };
    for (const { key, baseColor } of targets) {
        const opacityLayers = parse(matchTexts[key]);
        const mergeLayers = parse(mergeTexts[key]);
        if (opacityLayers === null) continue;
        reads.push({
            baseColor,
            opacityLayers,
            ...(mergeLayers === null ? {} : { mergeLayers }),
        });
    }
    const complete = targets.length > 0 && reads.length === targets.length && !outOfRange;
    return { reads: complete ? reads : null, filled: reads.length, touched, outOfRange };
}
