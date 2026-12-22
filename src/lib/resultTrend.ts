/** The average ΔE of the current Auto-paint result and of the one before it. */
export interface ResultTrend {
    /** The colors and pixel counts both averages describe. */
    imageKey: string;
    fingerprint: string;
    average: number;
    /** Null until something changes for the same image colors. */
    previousAverage: number | null;
}

/**
 * Adds a result to the trend. Averages only compare for the same image colors, so a new image or
 * palette starts over. Running the same stack again keeps the earlier comparison.
 */
export function nextResultTrend(
    trend: ResultTrend | null,
    result: Omit<ResultTrend, 'previousAverage'>
): ResultTrend {
    if (trend?.imageKey !== result.imageKey) return { ...result, previousAverage: null };
    return {
        ...result,
        previousAverage:
            trend.fingerprint === result.fingerprint ? trend.previousAverage : trend.average,
    };
}
