import type { ModelBuildBounds, ModelBuildImage } from '../types/modelBuild.ts';

/** The bounding box of pixels with any alpha, or the whole image when none is opaque. */
export function opaqueBounds(image: ModelBuildImage): ModelBuildBounds {
    const { data, width: w, height: h } = image;
    let minX = w,
        minY = h,
        maxX = 0,
        maxY = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const a = data[(y * w + x) * 4 + 3];
            if (a > 0) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < minX || maxY < minY) {
        minX = 0;
        minY = 0;
        maxX = w - 1;
        maxY = h - 1;
    }
    return { minX, minY, boxW: maxX - minX + 1, boxH: maxY - minY + 1 };
}
