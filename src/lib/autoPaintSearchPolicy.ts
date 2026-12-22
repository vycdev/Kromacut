/**
 * Measured with tests/benchmark/highTargetSearch.ts (seed 12345).
 * See tests/benchmark/high-target-search.md for the threshold evidence.
 */
export const HIGH_AUTO_PAINT_TARGET_COUNT = 1024;

export function needsAutoPaintSearchGuidance(
    targetCount: number,
    enhancedColorMatch: boolean,
    /** Keep shading searches at most `MAX_SHADING_GROUPS` grouped colors, so it stays quick. */
    keepShading: boolean
): boolean {
    return enhancedColorMatch && !keepShading && targetCount >= HIGH_AUTO_PAINT_TARGET_COUNT;
}
