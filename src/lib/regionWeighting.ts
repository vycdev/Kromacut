/**
 * Spatial region-weighting helpers used by color matching and printable-detail analysis.
 */

const DEFAULT_CENTER_WEIGHT_STRENGTH = 0.5;
const MAX_CENTER_WEIGHT_STRENGTH = 0.999;

export interface CenterEdgeWeightPair {
    center: number;
    edge: number;
}

function normalizeCenterStrength(strength: number): number {
    if (!Number.isFinite(strength)) return DEFAULT_CENTER_WEIGHT_STRENGTH;
    return Math.min(MAX_CENTER_WEIGHT_STRENGTH, Math.max(0, strength));
}

/**
 * Build both spatial-priority weights for hot full-image scans. Computes
 * center and edge weights directly from the normalized squared radial distance
 * (`dx² + dy²` divided by `maxDistance²`), avoiding per-pixel `Math.hypot` and
 * `Math.sqrt` calls. `out` is caller-owned to avoid per-pixel allocations.
 */
export function createCenterEdgeWeight(
    width: number,
    height: number,
    strength: number = DEFAULT_CENTER_WEIGHT_STRENGTH
): (x: number, y: number, out: CenterEdgeWeightPair) => void {
    const resolvedStrength = normalizeCenterStrength(strength);
    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const maxDistSq = centerX * centerX + centerY * centerY;
    const invMaxDistSq = maxDistSq > 0 ? 1 / maxDistSq : 0;

    const nearestX = Math.floor(centerX) - centerX;
    const nearestY = Math.floor(centerY) - centerY;
    const nearestDistSqNorm = (nearestX * nearestX + nearestY * nearestY) * invMaxDistSq;

    const invCenterDenominator = 1 / (2 * (1 - resolvedStrength));
    const centerMin = Math.exp(-invCenterDenominator);
    const centerMax = Math.exp(-nearestDistSqNorm * invCenterDenominator);
    const centerRange = centerMax - centerMin;
    const invCenterRange = centerRange > 0 ? 1 / centerRange : 0;

    const edgeMin = nearestDistSqNorm ** 0.675;
    const edgeRange = 1 - edgeMin;
    const invEdgeRange = edgeRange > 0 ? 1 / edgeRange : 0;

    return (x, y, out) => {
        const dx = x - centerX;
        const dy = y - centerY;
        const distSqNorm = (dx * dx + dy * dy) * invMaxDistSq;
        const centerRaw = Math.exp(-distSqNorm * invCenterDenominator);
        const edgeRaw = distSqNorm ** 0.675;
        out.center = invCenterRange > 0 ? (centerRaw - centerMin) * invCenterRange : 1;
        out.edge = invEdgeRange > 0 ? (edgeRaw - edgeMin) * invEdgeRange : 1;
    };
}
