import { useState } from 'react';
import type { AutoPaintResult } from '../lib/autoPaint';
import { swatchPixelCounts, summarizeAutoPaintResult } from '../lib/autoPaintResultSummary';
import { nextResultTrend, type ResultTrend } from '../lib/resultTrend';

/** The average ΔE of the previous result for the same image colors, or null. */
export function usePreviousAverageDeltaE(
    result: AutoPaintResult | undefined,
    imageSwatches: ReadonlyArray<{ hex: string; count?: number }>
): number | null {
    const [seen, setSeen] = useState<{ result: AutoPaintResult; trend: ResultTrend } | null>(null);
    // The result is cleared while Auto-paint runs, so a new one always arrives with its swatches.
    if (!result || result === seen?.result) return seen?.trend.previousAverage ?? null;
    const pixelCounts = swatchPixelCounts(imageSwatches);
    const trend = nextResultTrend(seen?.trend ?? null, {
        imageKey: JSON.stringify([...pixelCounts].sort()),
        fingerprint: result.finalStack.fingerprint,
        average: summarizeAutoPaintResult(result, { pixelCounts }).error.average,
    });
    setSeen({ result, trend });
    return trend.previousAverage;
}
