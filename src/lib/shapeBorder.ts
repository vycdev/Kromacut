/**
 * Border: draws a one-color border along the edge of the image's shape.
 *
 * The shape is every pixel with alpha > 0; its edge is where a shape pixel meets a fully
 * transparent one. Everything beyond the image bounds counts as transparent, so an image with no
 * transparency gets a frame. Transparent areas reachable from the bounds (4-connected) are the
 * outside; the rest are holes, which get a border only when `holes` is on.
 *
 * - Outside grows the border into the transparent area. Where it would cross the image bounds,
 *   the canvas grows on that side by exactly what the border needs.
 * - Inside paints over the shape's own pixels next to the edge; the size never changes.
 * - Centered splits the width: the larger half outside, the rest inside.
 *
 * Round corners measure true (Euclidean) distance, and a pixel counts when its distance is below
 * width + 0.5, so 1 px borders still fill diagonal corners. Every corner of a Round border is
 * round on both edges of the band, like a rounded frame (see roundBorderPaint). Square corners
 * measure the larger of the two axis distances.
 *
 * Deterministic and React-free; the border tool runs it in a worker.
 */
import { STORAGE_KEYS } from './storageKeys.ts';

export type BorderPosition = 'outside' | 'inside' | 'center';
export type BorderCorners = 'round' | 'square';

export interface ShapeBorderOptions {
    /** Border width in pixels; 0 changes nothing. */
    width: number;
    position: BorderPosition;
    corners: BorderCorners;
    /** Also border the outlines of holes inside the shape. */
    holes: boolean;
    /** Opaque border color. */
    color: readonly [number, number, number];
}

export interface BorderPadding {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export interface ShapeBorderResult {
    /** RGBA bytes of the bordered image, `width × height`. */
    pixels: Uint8ClampedArray;
    width: number;
    height: number;
    /** Rows and columns added on each side; the source image sits at (left, top). */
    padding: BorderPadding;
    /** Pixels whose color changed, added canvas included only where the border reaches. */
    changedPixels: number;
}

export const BORDER_WIDTH_MIN = 1;
export const BORDER_WIDTH_MAX = 64;
/** 4 px is 0.4 mm at the default 0.1 mm/pixel, about one extrusion line wide. */
export const BORDER_WIDTH_DEFAULT = 4;

/** Width that grows outward and width that covers the shape, for one position. */
export function splitBorderWidth(
    width: number,
    position: BorderPosition
): { outer: number; inner: number } {
    const w = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;
    if (position === 'outside') return { outer: w, inner: 0 };
    if (position === 'inside') return { outer: 0, inner: w };
    const inner = Math.floor(w / 2);
    return { outer: w - inner, inner };
}

/** Largest squared distance inside a round border of width k: d < k + 0.5, d² integer. */
const roundLimit = (k: number) => k * k + k;

/**
 * Marks every cell within distance k of a source cell (sources included).
 *
 * Round uses a squared Euclidean distance transform (Felzenszwalb & Huttenlocher), capped just
 * above the limit so the grid stays small integers (at most 64² + 65 for the widest border).
 * Square is a separable box dilation. Both are linear in the cell count.
 */
export function dilate(
    sources: Uint8Array,
    width: number,
    height: number,
    k: number,
    corners: BorderCorners,
    onProgress?: (fraction: number) => void,
    /** Round only: buffers to write the result and the distances into, instead of new ones. */
    into?: Uint8Array,
    grid?: Uint16Array
): Uint8Array {
    const n = width * height;
    const out = into ?? new Uint8Array(n);
    // Reports every 64 columns or rows: each pass is half of the work.
    const step = (done: number, total: number, base: number) => {
        if (onProgress && (done & 63) === 0) onProgress(base + (0.5 * done) / total);
    };
    if (k <= 0) {
        out.set(sources);
        return out;
    }
    if (corners === 'square') {
        // Vertical pass: distance to the nearest source in the column, then a horizontal pass.
        // Distances are capped at k + 1: one byte each for any width the tool offers.
        const far = k + 1;
        const col = far <= 0xff ? new Uint8Array(n) : new Int32Array(n);
        for (let x = 0; x < width; x++) {
            step(x, width, 0);
            let d = far;
            for (let y = 0; y < height; y++) {
                const i = y * width + x;
                d = sources[i] ? 0 : Math.min(far, d + 1);
                col[i] = d;
            }
            d = far;
            for (let y = height - 1; y >= 0; y--) {
                const i = y * width + x;
                d = sources[i] ? 0 : Math.min(far, d + 1);
                if (d < col[i]) col[i] = d;
            }
        }
        onProgress?.(0.5);
        for (let y = 0; y < height; y++) {
            step(y, height, 0.5);
            const row = y * width;
            // Distance along the row to the nearest column within reach.
            let d = far;
            for (let x = 0; x < width; x++) {
                d = col[row + x] <= k ? 0 : Math.min(far, d + 1);
                if (d <= k) out[row + x] = 1;
            }
            d = far;
            for (let x = width - 1; x >= 0; x--) {
                d = col[row + x] <= k ? 0 : Math.min(far, d + 1);
                if (d <= k) out[row + x] = 1;
            }
        }
        onProgress?.(1);
        return out;
    }

    const limit = roundLimit(k);
    const dist = squaredDistance(sources, width, height, limit + 1, onProgress, grid);
    for (let i = 0; i < n; i++) out[i] = dist[i] <= limit ? 1 : 0;
    return out;
}

/**
 * Squared Euclidean distance from every cell to the nearest source cell, capped at `cap`
 * (Felzenszwalb & Huttenlocher, linear in the cell count). Cells beyond the grid are never
 * sources. The cap keeps the grid in 16 bits: up to 255² for the widest distance asked for.
 */
function squaredDistance(
    sources: Uint8Array,
    width: number,
    height: number,
    cap: number,
    onProgress?: (fraction: number) => void,
    into?: Uint16Array
): Uint16Array {
    if (cap > 0xffff) throw new Error('border width too large');
    const n = width * height;
    // Column pass, row by row: vertical distance to the nearest source, capped at `far` (whose
    // square reaches the cap).
    const far = Math.ceil(Math.sqrt(cap));
    const grid = into ?? new Uint16Array(n);
    for (let x = 0; x < width; x++) grid[x] = sources[x] ? 0 : far;
    for (let i = width; i < n; i++) {
        const above = grid[i - width] + 1;
        grid[i] = sources[i] ? 0 : above < far ? above : far;
    }
    for (let i = n - width - 1; i >= 0; i--) {
        const below = grid[i + width] + 1;
        if (below < grid[i]) grid[i] = below;
    }
    onProgress?.(0.3);
    const f = new Int32Array(width);
    const v = new Int32Array(width);
    const z = new Float64Array(width + 1);
    // Row pass: the lower envelope of the squared column distances (one 1D transform), run only
    // over spans within `far` of a column distance below it, since nothing else drops below the
    // cap.
    let row = 0;
    const transform = (a: number, b: number) => {
        let j = 0;
        v[0] = a;
        z[0] = -Infinity;
        z[1] = Infinity;
        for (let q = a + 1; q < b; q++) {
            // Inside a run of sources only the run's ends shape the envelope.
            if (f[q] === 0 && f[q - 1] === 0 && q + 1 < b && f[q + 1] === 0) continue;
            const fq = f[q] + q * q;
            let s = (fq - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            while (s <= z[j]) {
                j--;
                s = (fq - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            }
            j++;
            v[j] = q;
            z[j] = s;
            z[j + 1] = Infinity;
        }
        j = 0;
        for (let q = a; q < b; q++) {
            while (z[j + 1] < q) j++;
            if (f[q] === 0) {
                grid[row + q] = 0;
                continue;
            }
            const dq = q - v[j];
            const value = dq * dq + f[v[j]];
            grid[row + q] = value < cap ? value : cap;
        }
    };
    for (let y = 0; y < height; y++) {
        if (onProgress && (y & 63) === 0) onProgress(0.3 + (0.7 * y) / height);
        row = y * width;
        let start = -1;
        let end = -1;
        for (let x = 0; x < width; x++) {
            const c = grid[row + x];
            if (c >= far) {
                f[x] = cap;
                grid[row + x] = cap;
                continue;
            }
            const square = c * c;
            f[x] = square < cap ? square : cap;
            const a = x > far ? x - far : 0;
            if (a > end) {
                if (end > start) transform(start, end);
                start = a;
            }
            end = x + far + 1 < width ? x + far + 1 : width;
        }
        if (end > start) transform(start, end);
    }
    onProgress?.(1);
    return grid;
}

/** Rows and columns the outward part of the border needs beyond each side of the image. */
export function borderPadding(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    outer: number
): BorderPadding {
    const none = { left: 0, top: 0, right: 0, bottom: 0 };
    if (outer <= 0) return none;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            if (data[(row + x) * 4 + 3] === 0) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    if (maxX < 0) return none;
    // Both corner styles reach at most `outer` cells straight out from a shape pixel; Square
    // always reaches that far, and Round trims what its paint doesn't reach afterwards.
    return {
        left: Math.max(0, outer - minX),
        top: Math.max(0, outer - minY),
        right: Math.max(0, outer - (width - 1 - maxX)),
        bottom: Math.max(0, outer - (height - 1 - maxY)),
    };
}

/** Adds the border. The source buffer is not modified. */
export function addShapeBorder(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: ShapeBorderOptions,
    onProgress?: (fraction: number) => void
): ShapeBorderResult {
    if (data.length !== width * height * 4) throw new Error('pixel buffer size mismatch');
    const { outer, inner } = splitBorderWidth(options.width, options.position);
    const padding = borderPadding(data, width, height, outer);
    const W = width + padding.left + padding.right;
    const H = height + padding.top + padding.bottom;
    const pixels = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < height; y++) {
        const from = y * width * 4;
        pixels.set(
            data.subarray(from, from + width * 4),
            ((y + padding.top) * W + padding.left) * 4
        );
    }
    if (outer === 0 && inner === 0) {
        onProgress?.(1);
        return { pixels, width: W, height: H, padding, changedPixels: 0 };
    }

    // A transparent margin around the grown image stands for everything beyond it: one cell,
    // or for a Round border with an outside part, wide enough that rounding the open space sees
    // open space past the bounds.
    const round = options.corners === 'round';
    const M = round && outer > 0 ? 2 * (outer + inner) + 2 : 1;
    const GW = W + 2 * M;
    const GH = H + 2 * M;
    const n = GW * GH;
    const shape = new Uint8Array(n);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (pixels[(y * W + x) * 4 + 3] !== 0) shape[(y + M) * GW + x + M] = 1;
        }
    }
    // Outside: transparent cells 4-connected to the margin. With holes on, every transparent
    // cell is an edge cell, so the flood fill is skipped.
    const edge = new Uint8Array(n);
    if (options.holes) {
        for (let i = 0; i < n; i++) edge[i] = shape[i] ? 0 : 1;
    } else {
        const stack = new Int32Array(n);
        let top = 0;
        edge[0] = 1;
        stack[top++] = 0;
        // Each cell is pushed at most once, when it is first marked.
        while (top > 0) {
            const i = stack[--top];
            const x = i % GW;
            let j = i - 1;
            if (x > 0 && !edge[j] && !shape[j]) {
                edge[j] = 1;
                stack[top++] = j;
            }
            j = i + 1;
            if (x < GW - 1 && !edge[j] && !shape[j]) {
                edge[j] = 1;
                stack[top++] = j;
            }
            j = i - GW;
            if (j >= 0 && !edge[j] && !shape[j]) {
                edge[j] = 1;
                stack[top++] = j;
            }
            j = i + GW;
            if (j < n && !edge[j] && !shape[j]) {
                edge[j] = 1;
                stack[top++] = j;
            }
        }
    }
    onProgress?.(0.15);
    const stageProgress = (stages: number) => {
        let done = 0;
        return {
            report: (fraction: number) => onProgress?.(0.15 + (0.8 * (done + fraction)) / stages),
            next: () => {
                done++;
            },
        };
    };

    let paint: Uint8Array;
    if (round) {
        paint = roundBorderPaint(
            shape,
            edge,
            GW,
            GH,
            outer,
            inner,
            onProgress && ((f) => onProgress(0.15 + 0.8 * f))
        );
    } else {
        paint = new Uint8Array(n);
        const progress = stageProgress((outer > 0 ? 1 : 0) + (inner > 0 ? 1 : 0));
        if (outer > 0) {
            const near = dilate(shape, GW, GH, outer, 'square', progress.report);
            for (let i = 0; i < n; i++) if (near[i] && edge[i]) paint[i] = 1;
            progress.next();
        }
        if (inner > 0) {
            const near = dilate(edge, GW, GH, inner, 'square', progress.report);
            for (let i = 0; i < n; i++) if (near[i] && shape[i]) paint[i] = 1;
            progress.next();
        }
    }

    const [r, g, b] = options.color;
    let changedPixels = 0;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (!paint[(y + M) * GW + x + M]) continue;
            const o = (y * W + x) * 4;
            if (
                pixels[o] !== r ||
                pixels[o + 1] !== g ||
                pixels[o + 2] !== b ||
                pixels[o + 3] !== 255
            ) {
                pixels[o] = r;
                pixels[o + 1] = g;
                pixels[o + 2] = b;
                pixels[o + 3] = 255;
                changedPixels++;
            }
        }
    }
    onProgress?.(1);
    if (!round) return { pixels, width: W, height: H, padding, changedPixels };
    return trimUnusedPadding(pixels, W, H, width, height, padding, changedPixels);
}

/**
 * Round corners can leave part of the added canvas unpainted (a bump the rounding absorbs
 * needs no border beyond it), so the canvas keeps only the rows and columns paint reaches.
 */
function trimUnusedPadding(
    pixels: Uint8ClampedArray,
    W: number,
    H: number,
    width: number,
    height: number,
    padding: BorderPadding,
    changedPixels: number
): ShapeBorderResult {
    if (W === width && H === height) return { pixels, width: W, height: H, padding, changedPixels };
    const right = padding.left + width - 1;
    const bottom = padding.top + height - 1;
    let minX = padding.left;
    let minY = padding.top;
    let maxX = right;
    let maxY = bottom;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const added = x < padding.left || y < padding.top || x > right || y > bottom;
            if (!added || pixels[(y * W + x) * 4 + 3] === 0) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    const trimmed: BorderPadding = {
        left: padding.left - minX,
        top: padding.top - minY,
        right: maxX - right,
        bottom: maxY - bottom,
    };
    const w2 = maxX - minX + 1;
    const h2 = maxY - minY + 1;
    if (w2 === W && h2 === H) return { pixels, width: W, height: H, padding, changedPixels };
    const out = new Uint8ClampedArray(w2 * h2 * 4);
    for (let y = 0; y < h2; y++) {
        const from = ((y + minY) * W + minX) * 4;
        out.set(pixels.subarray(from, from + w2 * 4), y * w2 * 4);
    }
    return { pixels: out, width: w2, height: h2, padding: trimmed, changedPixels };
}

/**
 * Which cells a Round border paints, on a grid with a transparent margin.
 *
 * The band runs between two contours, and every corner of both is round:
 * - The inner contour (facing the shape) is the shape eroded by the inside part of the width,
 *   with its convex corners rounded to radius `width`. Shape pixels cut off at a corner take the
 *   border color and stay opaque.
 * - The outer contour is the shape with its convex corners rounded to radius `width`, grown by
 *   the outside part, so it is rounded to `width + outer` and encloses the shape. Its concave
 *   corners (notches where the shape bends inward, and around holes) are rounded to `width`.
 *   With no outside part the outer contour is the shape's own edge, left as it is.
 *
 * Rounding never removes a whole feature: parts too thin for the radius, such as strokes, small
 * gaps and holes, keep their shape, and get the largest halved radius that fits instead.
 */
function roundBorderPaint(
    shape: Uint8Array,
    edge: Uint8Array,
    w: number,
    h: number,
    outer: number,
    inner: number,
    onProgress?: (fraction: number) => void
): Uint8Array {
    const n = w * h;
    const width = outer + inner;
    const stages = 1 + (outer > 0 ? 4 : 0) + (inner > 0 ? 1 : 0);
    let done = 0;
    const stage = (fraction: number) => onProgress?.((done + fraction) / stages);
    const next = () => {
        done++;
        onProgress?.(done / stages);
    };
    // Squared distance to the nearest edge cell: the shape (unbordered holes filled) is every
    // cell above 0, and eroding it by k keeps the cells above roundLimit(k).
    const depth = squaredDistance(edge, w, h, roundLimit(inner + width) + 1, stage);
    next();
    const filled = new Uint8Array(n);
    for (let i = 0; i < n; i++) filled[i] = edge[i] ? 0 : 1;
    const scratch = roundScratch(n);
    let interior = filled;
    if (inner > 0) {
        const limit = roundLimit(inner);
        const core = new Uint8Array(n);
        for (let i = 0; i < n; i++) core[i] = depth[i] > limit ? 1 : 0;
        interior = roundConvexCorners(core, depth, inner, width, w, h, scratch, stage);
        next();
    }
    let region = filled;
    if (outer > 0) {
        // The outer contour grows from the shape with its corners rounded; with no inside part
        // that is also the interior.
        const rounded = roundConvexCorners(filled, depth, 0, width, w, h, scratch, stage);
        if (inner === 0) interior = rounded;
        next();
        const grown = dilate(rounded, w, h, outer, 'round', stage, undefined, scratch.grid);
        next();
        // Rounding the open space's convex corners rounds the band's concave ones. Its distance
        // field reuses the shape's, which is no longer needed.
        for (let i = 0; i < n; i++) grown[i] = grown[i] || filled[i] ? 1 : 0;
        const room = squaredDistance(grown, w, h, roundLimit(width) + 1, stage, depth);
        next();
        for (let i = 0; i < n; i++) grown[i] = grown[i] ? 0 : 1;
        const space = roundConvexCorners(grown, room, 0, width, w, h, scratch, stage);
        next();
        region = new Uint8Array(n);
        for (let i = 0; i < n; i++) region[i] = space[i] ? 0 : 1;
    }
    // The paint reuses the region's buffer, which is either the outer region or, for Inside,
    // the shape itself, no longer needed.
    for (let i = 0; i < n; i++) {
        region[i] = region[i] && !interior[i] && (shape[i] || edge[i]) ? 1 : 0;
    }
    return region;
}

/**
 * Rounds the convex corners of a cell set to radius `radius`: a morphological opening with a
 * round disk, except that only corner cut-offs go. The opening at radius r keeps the cells of the
 * set within r of a core cell, one whose `depth` (squared distance to the nearest cell outside
 * the set it was measured from) is above roundLimit(offset + r); `offset` is how far the set lies
 * inside that one. A part the opening would remove is a corner cut-off when it touches what the
 * opening keeps in exactly one place and is not a thin part. A thin part reaches farther than
 * r / 2 + 1 steps from what is kept and is either wide (half as wide as the disk or more, or
 * from a radius of 8 up, at least 0.6·r² + r cells: a tab or lobe) or long (clearly longer than
 * wide: a stroke, a gap or a deep knob). This is the test Round edges uses, with a stricter
 * "long" and the added area test. A corner of angle α leaves a cut-off about r·(1 − sin α/2)
 * wide, 0.29·r at 90° and 0.43·r at 70°, so from a width of about 8, corners from about 70° up
 * round fully in almost any direction. Along an exact 45° pixel diagonal, the stair tips the
 * opening shaves off an eroded edge join the corner's cut-off, so an Inside or Centered corner
 * there can round with half the radius. Bumps and short stubs up to about r deep can be rounded
 * away, most of all at small radii. Thin parts, parts touching what is kept in two or more
 * places (a bridge between two parts) and parts touching nothing (a dot, a small hole) keep their
 * cells and are tried again at half the radius, down to 2. Returns the kept cells.
 */
function roundConvexCorners(
    cells: Uint8Array,
    depth: Uint16Array,
    offset: number,
    radius: number,
    w: number,
    h: number,
    scratch: RoundScratch,
    onProgress?: (fraction: number) => void
): Uint8Array {
    const n = w * h;
    const keep = cells.slice();
    if (radius < 2) {
        onProgress?.(1);
        return keep;
    }
    const { core, opened, grid, pending } = scratch;
    let levels = 0;
    for (let r = radius; r >= 2; r = Math.floor(r / 2)) levels++;
    // The cells still to decide. The first level's candidates are the most there will be; each
    // later level filters the list in place, and the work queue never needs more room.
    let list: Int32Array | null = null;
    let queue = new Int32Array(0);
    let left = 0;
    let level = 0;
    for (let r = radius; r >= 2; r = Math.floor(r / 2), level++) {
        const report = (fraction: number) => onProgress?.((level + fraction) / levels);
        report(0);
        const limit = roundLimit(offset + r);
        let cores = 0;
        for (let i = 0; i < n; i++) {
            const c = depth[i] > limit ? 1 : 0;
            core[i] = c;
            cores += c;
        }
        if (cores > 0) dilate(core, w, h, r, 'round', (f) => report(0.7 * f), opened, grid);
        else opened.fill(0);
        // The opening keeps only cells of the set.
        if (offset > 0) for (let i = 0; i < n; i++) opened[i] &= cells[i];
        // This level's candidates: cells the opening removes, among those still to decide.
        let count = 0;
        if (list === null) {
            for (let i = 0; i < n; i++) if (cells[i] && !opened[i]) count++;
            list = new Int32Array(count);
            queue = new Int32Array(count);
            count = 0;
            for (let i = 0; i < n; i++) if (cells[i] && !opened[i]) list[count++] = i;
        } else {
            for (let k = 0; k < left; k++) {
                const i = list[k];
                pending[i] = 0;
                if (!opened[i]) list[count++] = i;
            }
        }
        left = 0;
        report(0.75);
        if (count === 0) break;
        if (cores === 0) {
            // Nothing is kept, so every part touches nothing: all of them stay to decide.
            for (let k = 0; k < count; k++) pending[list[k]] = 1;
            left = count;
            continue;
        }
        const candidates = list.subarray(0, count);
        thinParts(candidates, depth, offset, r, w, h, scratch, queue, (f) =>
            report(0.75 + 0.25 * f)
        );
        // Corner cut-offs go; thin parts move to the front of the list for the next level.
        for (let k = 0; k < count; k++) {
            const i = candidates[k];
            if (pending[i]) list[left++] = i;
            else keep[i] = 0;
        }
        if (left === 0) break;
    }
    if (list !== null) for (let k = 0; k < left; k++) pending[list[k]] = 0;
    onProgress?.(1);
    return keep;
}

/** Work buffers for rounding, reused across calls and radii; the 0/1 ones are left all 0. */
interface RoundScratch {
    core: Uint8Array;
    opened: Uint8Array;
    grid: Uint16Array;
    steps: Uint8Array;
    marks: Uint8Array;
    pending: Uint8Array;
}

function roundScratch(n: number): RoundScratch {
    return {
        core: new Uint8Array(n),
        opened: new Uint8Array(n),
        grid: new Uint16Array(n),
        steps: new Uint8Array(n),
        marks: new Uint8Array(n),
        pending: new Uint8Array(n),
    };
}

const CANDIDATE = 1;
const SEED = 2;
const SEED_SEEN = 4;
const SEED_ROOT = 8;
const PART_SEEN = 16;
/** A part at least this share of the radius (plus a cell) in half-width is wide. */
const WIDE = 0.45;
/**
 * From a radius of 8 up, a part of at least this many squared radii (plus r) is wide too: a
 * square tab as wide as the disk has about 0.85 r², a 70° corner's cut-off about 0.47 r² in
 * theory but close to this threshold in pixels at r = 8, where such a corner can fall back to
 * half the radius in a few directions.
 */
const BIG = 0.6;
/** A part whose area over its width exceeds this many half-widths (plus one) is long. */
const LONG = 1.7;

/**
 * Sorts the 8-connected parts of the `candidates` (the cells the opening at radius r removed;
 * `scratch.opened` holds what it keeps) into corner cut-offs and thin parts, as described for
 * roundConvexCorners, and marks the thin parts' cells in `scratch.pending`. `queue` has room
 * for every candidate.
 */
function thinParts(
    candidates: Int32Array,
    depth: Uint16Array,
    offset: number,
    r: number,
    w: number,
    h: number,
    scratch: RoundScratch,
    queue: Int32Array,
    onProgress?: (fraction: number) => void
): void {
    const n = w * h;
    const { steps, marks, opened, pending } = scratch;
    const maxSteps = Math.floor(r / 2) + 1;
    for (const i of candidates) marks[i] = CANDIDATE;
    // Calls visit(j) for each 8-neighbor j of cell i inside the grid.
    const around = (i: number, visit: (j: number) => void) => {
        const x = i % w;
        const x0 = x > 0 ? -1 : 0;
        const x1 = x < w - 1 ? 1 : 0;
        for (let dy = -w; dy <= w; dy += w) {
            const row = i + dy;
            if (row < 0 || row >= n) continue;
            for (let dx = x0; dx <= x1; dx++) {
                const j = row + dx;
                if (j !== i) visit(j);
            }
        }
    };
    // Seeds: candidates touching a kept cell. They start the step count at 1.
    let head = 0;
    let tail = 0;
    for (const i of candidates) {
        let touches = false;
        around(i, (j) => {
            if (opened[j]) touches = true;
        });
        if (touches) {
            marks[i] |= SEED;
            steps[i] = 1;
            queue[tail++] = i;
        }
    }
    while (head < tail) {
        const i = queue[head++];
        const s = steps[i];
        if (s >= maxSteps) continue;
        around(i, (j) => {
            if (!(marks[j] & CANDIDATE) || steps[j]) return;
            steps[j] = s + 1;
            queue[tail++] = j;
        });
    }
    onProgress?.(0.4);
    // Each 8-connected group of seeds is one place where a part touches the kept cells; the
    // group's first cell is its root.
    for (const i of candidates) {
        if (!(marks[i] & SEED) || marks[i] & SEED_SEEN) continue;
        marks[i] |= SEED_SEEN | SEED_ROOT;
        head = 0;
        tail = 0;
        queue[tail++] = i;
        while (head < tail) {
            around(queue[head++], (j) => {
                if (!(marks[j] & SEED) || marks[j] & SEED_SEEN) return;
                marks[j] |= SEED_SEEN;
                queue[tail++] = j;
            });
        }
    }
    onProgress?.(0.6);
    for (const i of candidates) {
        if (marks[i] & PART_SEEN) continue;
        marks[i] |= PART_SEEN;
        head = 0;
        tail = 0;
        queue[tail++] = i;
        let roots = 0;
        let far = false;
        let widest = 0;
        while (head < tail) {
            const c = queue[head++];
            if (marks[c] & SEED_ROOT) roots++;
            if (!steps[c]) far = true;
            if (depth[c] > widest) widest = depth[c];
            around(c, (j) => {
                if (!(marks[j] & CANDIDATE) || marks[j] & PART_SEEN) return;
                marks[j] |= PART_SEEN;
                queue[tail++] = j;
            });
        }
        // Wide: half as wide as the disk or more (by half-width or by area). Long: clearly longer
        // than wide, judged by its area over its width. Wide scales with the radius, long doesn't;
        // neither depends on how the part is turned.
        const halfWidth = Math.max(0.5, Math.sqrt(widest) - offset);
        const wide = halfWidth >= WIDE * r + 1 || (r >= 8 && tail >= BIG * r * r + r);
        const long = tail / (2 * halfWidth) > LONG * halfWidth + 1;
        if (roots !== 1 || (far && (wide || long))) {
            for (let k = 0; k < tail; k++) pending[queue[k]] = 1;
        }
    }
    for (const i of candidates) {
        marks[i] = 0;
        steps[i] = 0;
    }
    onProgress?.(1);
}

/** The Border tool's remembered settings; the color belongs to the image, so it isn't kept. */
export interface BorderToolPrefs {
    width: number;
    position: BorderPosition;
    corners: BorderCorners;
    holes: boolean;
}

export const BORDER_PREFS_STORAGE_KEY = STORAGE_KEYS.borderTool;
export const DEFAULT_BORDER_PREFS: BorderToolPrefs = {
    width: BORDER_WIDTH_DEFAULT,
    position: 'outside',
    corners: 'round',
    holes: true,
};

export function clampBorderWidth(value: number): number {
    if (!Number.isFinite(value)) return BORDER_WIDTH_DEFAULT;
    return Math.min(BORDER_WIDTH_MAX, Math.max(BORDER_WIDTH_MIN, Math.round(value)));
}

/** Reads the saved settings; anything missing or invalid falls back to its default. */
export function parseBorderPrefs(raw: string | null): BorderToolPrefs {
    const defaults = { ...DEFAULT_BORDER_PREFS };
    if (!raw) return defaults;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return defaults;
        const { width, position, corners, holes } = parsed as Record<string, unknown>;
        return {
            width: typeof width === 'number' ? clampBorderWidth(width) : defaults.width,
            position:
                position === 'outside' || position === 'inside' || position === 'center'
                    ? position
                    : defaults.position,
            corners: corners === 'round' || corners === 'square' ? corners : defaults.corners,
            holes: typeof holes === 'boolean' ? holes : defaults.holes,
        };
    } catch {
        return defaults;
    }
}

export function loadBorderPrefs(): BorderToolPrefs {
    try {
        return parseBorderPrefs(localStorage.getItem(BORDER_PREFS_STORAGE_KEY));
    } catch {
        return { ...DEFAULT_BORDER_PREFS };
    }
}

export function saveBorderPrefs(prefs: BorderToolPrefs): void {
    try {
        localStorage.setItem(
            BORDER_PREFS_STORAGE_KEY,
            JSON.stringify({
                width: prefs.width,
                position: prefs.position,
                corners: prefs.corners,
                holes: prefs.holes,
            })
        );
    } catch {
        // Storage unavailable; the tool keeps the settings for this session.
    }
}
