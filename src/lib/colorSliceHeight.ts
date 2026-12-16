/** Tallest height a single color can be given, in mm. */
export const MAX_COLOR_SLICE_HEIGHT = 10;

/**
 * The first layer Kromacut builds, plans and exports: the First Layer Height, but never thinner
 * than one regular layer. Every color boundary then sits on the grid `first + n × layerHeight`,
 * and a 3MF carries this value as the slicer's first layer so the slicer's grid matches (#195).
 */
export function printableFirstLayerHeight(layerHeight: number, firstLayerHeight: number): number {
    return Math.max(layerHeight, firstLayerHeight);
}

/**
 * The 1-based slicer layer that starts at `height`, a color boundary on the printable grid: layer
 * 1 is the printable first layer and each later layer adds `layerHeight`.
 */
export function printLayerStartingAt(
    height: number,
    layerHeight: number,
    firstLayerHeight: number
): number {
    if (!(height > 0) || !(layerHeight > 0)) return 1;
    const first = printableFirstLayerHeight(layerHeight, firstLayerHeight);
    return 2 + Math.round(Math.max(0, height - first) / layerHeight);
}

export interface PrintableGridSnapOptions {
    /** Lowest result. A result below it is raised to it; it wins if it crosses `max`. */
    min?: number;
    /** Highest result. */
    max?: number;
    /**
     * Round the result to 8 decimals, dropping float noise such as 0.44000000000000006, as color
     * heights do. On by default. Height maps turn it off: their values become Float32 vertices
     * directly, and for a layer height with more than 8 decimals the rounding could move a value
     * across a Float32 step and change exported geometry.
     */
    roundTo8Decimals?: boolean;
    /** Read the height as Float32 and return Float32, as the height-map quantizer stores them. */
    float32?: boolean;
}

/**
 * Snap `height` to the nearest boundary of the printable grid `origin + n × layerHeight`
 * (n ≥ 0); heights below `origin` snap to it. `origin` is the grid's first boundary, normally
 * `printableFirstLayerHeight(...)`, and `layerHeight` must be positive. The result is clamped to
 * `min`/`max` and then rounded per the options.
 */
export function snapToPrintableGrid(
    height: number,
    layerHeight: number,
    origin: number,
    options: PrintableGridSnapOptions = {}
): number {
    const input = options.float32 ? Math.fround(height) : height;
    const snapped = snapToPrintableGridRaw(
        input,
        layerHeight,
        origin,
        options.min ?? -Infinity,
        options.max ?? Infinity
    );
    const rounded = options.roundTo8Decimals === false ? snapped : Number(snapped.toFixed(8));
    return options.float32 ? Math.fround(rounded) : rounded;
}

/**
 * `snapToPrintableGrid` with `roundTo8Decimals: false`, taking plain arguments so per-pixel
 * height-map loops run as fast as the inline arithmetic they replace. Pass `-Infinity` or
 * `Infinity` for an unused bound.
 */
export function snapToPrintableGridRaw(
    height: number,
    layerHeight: number,
    origin: number,
    min: number,
    max: number
): number {
    const steps = Math.round(Math.max(0, height - origin) / layerHeight);
    return Math.max(min, Math.min(max, origin + steps * layerHeight));
}

/**
 * Snap a color height onto its layer grid. Later colors use whole layers; the first color uses
 * the first-layer height plus whole layers. The result stays between the grid's minimum and its
 * last step at or below MAX_COLOR_SLICE_HEIGHT, so a capped height is still a printable layer
 * boundary. `layerHeight` must be positive.
 */
export function snapColorSliceHeight(
    height: number,
    layerHeight: number,
    firstLayerHeight: number,
    isFirst: boolean
): number {
    const minimum = isFirst
        ? printableFirstLayerHeight(layerHeight, firstLayerHeight)
        : layerHeight;
    const origin = isFirst ? minimum : 0;
    const minSteps = isFirst ? 0 : 1;
    // The epsilon keeps an exact 10 mm step, such as 125 × 0.08 mm, despite float division.
    const maxSteps = Math.max(
        minSteps,
        Math.floor((MAX_COLOR_SLICE_HEIGHT - origin) / layerHeight + 1e-9)
    );
    return snapToPrintableGrid(height, layerHeight, origin, {
        min: origin + minSteps * layerHeight,
        max: origin + maxSteps * layerHeight,
    });
}

/** Preserve the first color's first-layer offset when reconciling image swatches. */
export function reconcileColorSliceHeight(
    previous: number | undefined,
    layerHeight: number,
    firstLayerHeight: number,
    isFirst: boolean
): number {
    const valid = typeof previous === 'number' && Number.isFinite(previous) && previous >= 0;
    const base = valid ? previous : layerHeight;
    if (!Number.isFinite(layerHeight) || layerHeight <= 0) return valid ? base : 0.2;
    const clamped = Math.max(layerHeight, Math.min(MAX_COLOR_SLICE_HEIGHT, base));
    return snapColorSliceHeight(clamped, layerHeight, firstLayerHeight, isFirst);
}
