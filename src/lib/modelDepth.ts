import { faceDownBaseExtraThickness } from './flatPaint.ts';

/** How tall a build prints, in mm, from its color stack. */
export function modelDepth({
    colorOrder,
    colorSliceHeights,
    layerHeight,
    slicerFirstLayerHeight,
    flatPaint,
    flatPaintFaceUp,
    hasBaseLayer,
}: {
    colorOrder: readonly number[];
    colorSliceHeights: readonly number[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    /** Auto-paint prints a flat slab. */
    flatPaint: boolean;
    flatPaintFaceUp: boolean;
    /** The Auto-paint stack starts on a fixed base layer. */
    hasBaseLayer: boolean;
}): number {
    const firstLayer = Math.max(slicerFirstLayerHeight, layerHeight);
    if (!flatPaint) {
        return colorOrder.reduce((total, swatchIndex, position) => {
            const height = colorSliceHeights[swatchIndex] ?? 0;
            return total + (position === 0 ? Math.max(height, slicerFirstLayerHeight) : height);
        }, 0);
    }
    const layers = colorOrder.filter((index) => (colorSliceHeights[index] ?? 0) > 0).length;
    if (flatPaintFaceUp) return layers > 0 ? firstLayer + (layers - 1) * layerHeight : 0;
    // Face-down, a clear carrier takes the first layer.
    return (
        firstLayer +
        layers * layerHeight +
        (hasBaseLayer ? faceDownBaseExtraThickness(firstLayer, layerHeight) : 0)
    );
}
