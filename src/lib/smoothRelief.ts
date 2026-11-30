import type { SmoothMeshingStrength } from '../types/index.ts';
import type { MeshData, MeshYieldOptions } from './meshing.ts';
import { createFlatPaintSolidMesher } from './flatPaintMeshing.ts';

/**
 * Smoothed relief STL: every color layer covers its own pixels and every later layer's, so the
 * layers' masks are nested. Written one after another, the closed layer slabs would leave a pair
 * of opposite caps on every interface. The STL is instead one stepped solid over a shared XY
 * tessellation whose labels are the number of layers covering each pixel, with caps only on the
 * outside and walls split wherever another face meets them (#111).
 */

/**
 * How many of the nested layers cover each pixel. `masks` are in print order, bottom first.
 * Returns null when a mask covers a pixel that an earlier mask does not.
 */
export function reliefLevelCounts(
    masks: readonly ArrayLike<number>[],
    pixelCount: number
): Uint16Array | null {
    if (masks.length > 0xffff) return null;
    const counts = new Uint16Array(pixelCount);
    for (let layer = 0; layer < masks.length; layer++) {
        const mask = masks[layer];
        for (let i = 0; i < pixelCount; i++) {
            if (!mask[i]) continue;
            if (counts[i] !== layer) return null;
            counts[i] = layer + 1;
        }
    }
    return counts;
}

/**
 * Raise pixels so no two diagonal pixels stand above both others at a grid corner: there the
 * solid would touch itself along an edge or at a point, which an STL cannot keep apart. The
 * higher of the two lower pixels is raised to the lower diagonal, as the unsmoothed STL does,
 * and as the per-layer smoothing fills a pixel at each diagonal contact. Works in place and
 * returns whether anything changed.
 */
export function repairReliefCornerContacts(counts: Uint16Array, width: number, height: number) {
    let repaired = false;
    let changed = true;
    // Each raise only lifts a pixel to a count already present, so this ends.
    while (changed) {
        changed = false;
        for (let y = 1; y < height; y++) {
            for (let x = 1; x < width; x++) {
                const nw = (y - 1) * width + x - 1;
                const ne = nw + 1;
                const sw = nw + width;
                const se = sw + 1;
                let diagonal = Math.min(counts[nw], counts[se]);
                if (diagonal > Math.max(counts[ne], counts[sw])) {
                    counts[counts[ne] >= counts[sw] ? ne : sw] = diagonal;
                    changed = repaired = true;
                }
                diagonal = Math.min(counts[ne], counts[sw]);
                if (diagonal > Math.max(counts[nw], counts[se])) {
                    counts[counts[nw] >= counts[se] ? nw : se] = diagonal;
                    changed = repaired = true;
                }
            }
        }
    }
    return repaired;
}

/**
 * The whole relief as one closed solid: `levels` are the Z values of the layer boundaries in
 * output units, bottom first, so a pixel covered by `n` layers spans `levels[0]` to `levels[n]`.
 */
export async function buildSmoothReliefSolid(
    levelCounts: Uint16Array,
    levels: readonly number[],
    width: number,
    height: number,
    pixelSize: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions = {}
): Promise<MeshData> {
    const counts = Uint16Array.from(levelCounts);
    repairReliefCornerContacts(counts, width, height);
    const profiles = new Int32Array(counts.length);
    for (let i = 0; i < counts.length; i++) {
        if (counts[i] >= levels.length) {
            throw new Error('Smoothed relief column is taller than its levels');
        }
        profiles[i] = counts[i] - 1;
    }
    const runs = Array.from({ length: levels.length - 1 }, (_, profile) => [0, profile + 1]);
    // The tessellation takes the first fifth of the progress, the solid the rest.
    const phase = (start: number, span: number): MeshYieldOptions => ({
        ...options,
        onProgress:
            options.onProgress &&
            ((progress) =>
                options.onProgress!({ ...progress, progress: start + progress.progress * span })),
    });
    const meshSolid = await createFlatPaintSolidMesher(
        counts,
        width,
        height,
        pixelSize,
        strength,
        phase(0, 0.2)
    );
    return meshSolid({ levels, profiles, runs }, phase(0.2, 0.8));
}
