import type { SmoothMeshingStrength } from '../types/index.ts';
import type { MeshData, MeshYieldOptions } from './meshing.ts';
import { createFlatPaintSolidMesher } from './flatPaintMeshing.ts';
import { yieldToEventLoop } from './yield.ts';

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
 * and as the per-layer smoothing fills a pixel at each diagonal contact. A dither of tall pixels
 * over empty ones therefore fills in solid, as it does in the unsmoothed STL. Works in place and
 * returns whether anything changed.
 */
export function repairReliefCornerContacts(counts: Uint16Array, width: number, height: number) {
    const work = repairRows(counts, width, height);
    let step = work.next();
    while (!step.done) step = work.next();
    return step.value;
}

/** {@link repairReliefCornerContacts}, yielding to the UI between rows. */
async function repairReliefCornerContactsAsync(
    counts: Uint16Array,
    width: number,
    height: number,
    options: MeshYieldOptions
) {
    const interval = options.yieldIntervalMs ?? 8;
    const onYield = options.onYield ?? yieldToEventLoop;
    let lastYield = performance.now();
    const work = repairRows(counts, width, height);
    let step = work.next();
    while (!step.done) {
        if (performance.now() - lastYield >= interval) {
            await onYield();
            lastYield = performance.now();
        }
        step = work.next();
    }
    return step.value;
}

/** The repair, one row of corners per step. */
function* repairRows(counts: Uint16Array, width: number, height: number): Generator<void, boolean> {
    let repaired = false;
    // One pass over every corner, rechecking only the corners around each raised pixel, so a
    // bridge that spreads across the image costs its own length, not a pass per step.
    // Corners are named by their south-east pixel. Each raise lifts a pixel to a count already
    // present, so this ends.
    let queued: Uint8Array | undefined;
    const queue: number[] = [];
    const enqueue = (x: number, y: number) => {
        if (x < 1 || y < 1 || x >= width || y >= height) return;
        const corner = y * width + x;
        queued ??= new Uint8Array(width * height);
        if (queued[corner]) return;
        queued[corner] = 1;
        queue.push(corner);
    };
    const raise = (pixel: number, count: number) => {
        counts[pixel] = count;
        repaired = true;
        const x = pixel % width;
        const y = (pixel - x) / width;
        enqueue(x, y);
        enqueue(x + 1, y);
        enqueue(x, y + 1);
        enqueue(x + 1, y + 1);
    };
    const check = (se: number) => {
        const sw = se - 1;
        const nw = sw - width;
        const ne = nw + 1;
        let diagonal = Math.min(counts[nw], counts[se]);
        if (diagonal > Math.max(counts[ne], counts[sw])) {
            raise(counts[ne] >= counts[sw] ? ne : sw, diagonal);
        }
        diagonal = Math.min(counts[ne], counts[sw]);
        if (diagonal > Math.max(counts[nw], counts[se])) {
            raise(counts[nw] >= counts[se] ? nw : se, diagonal);
        }
    };
    // Settle what each row's raises disturbed before moving on, so only corners near the
    // current row wait in the queue, even where every corner of a dither needs a bridge.
    const settle = () => {
        while (queue.length > 0) {
            const corner = queue.pop()!;
            queued![corner] = 0;
            check(corner);
        }
    };
    for (let y = 1; y < height; y++) {
        for (let x = 1; x < width; x++) check(y * width + x);
        settle();
        yield;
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
    await repairReliefCornerContactsAsync(counts, width, height, options);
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
