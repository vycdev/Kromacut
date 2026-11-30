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
 * Raise pixels so no two diagonal pixels stand above both others at a grid corner that the
 * shared tessellation leaves as a single point: there the solid would touch itself along an
 * edge, which an STL cannot keep apart. The tessellation
 * already joins diagonals of equal count, and diagonals over two empty pixels, with a small
 * diamond, so those corners are left alone. Elsewhere the higher of the two lower pixels is
 * raised to the lower diagonal, as the unsmoothed STL does.
 * Works in place and returns whether anything changed.
 */
export function repairReliefCornerContacts(counts: Uint16Array, width: number, height: number) {
    // The diamond rule of the shared tessellation (createTessellation in flatPaintMeshing).
    const diamondAt = (a: number, b: number, c: number, d: number) =>
        (a > 0 && d > 0 && ((a === d && a !== b && a !== c) || (!b && !c))) ||
        (b > 0 && c > 0 && ((b === c && b !== a && b !== d) || (!a && !d)));
    let repaired = false;
    let changed = true;
    while (changed) {
        changed = false;
        for (let y = 1; y < height; y++) {
            for (let x = 1; x < width; x++) {
                const nw = (y - 1) * width + x - 1;
                const ne = nw + 1;
                const sw = nw + width;
                const se = sw + 1;
                for (const [p, q, r, s] of [
                    [nw, se, ne, sw],
                    [ne, sw, nw, se],
                ]) {
                    if (diamondAt(counts[nw], counts[ne], counts[sw], counts[se])) break;
                    const diagonal = Math.min(counts[p], counts[q]);
                    if (diagonal <= Math.max(counts[r], counts[s])) continue;
                    counts[counts[r] >= counts[s] ? r : s] = diagonal;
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
    const meshSolid = await createFlatPaintSolidMesher(
        counts,
        width,
        height,
        pixelSize,
        strength,
        options
    );
    return meshSolid({ levels, profiles, runs }, options);
}
