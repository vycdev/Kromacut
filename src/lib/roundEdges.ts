/**
 * Round edges: round the corners and jagged steps of the image's shape with a radius in pixels.
 *
 * The shape is every pixel with alpha > 0; its edge is where such a pixel meets a fully
 * transparent one. Everything beyond the image counts as fully transparent, so the image border
 * is an edge too: a fully opaque image gets its four corners rounded, and a shape that touches
 * the image border rounds where it meets it. Nothing is ever added outside the image.
 *
 * - Outer corners: a morphological opening with a disk of the radius. Shape pixels that no disk
 *   of the radius inside the shape covers become fully transparent.
 * - Inner corners (optional): then the same opening of the transparent area, so transparent
 *   pixels that no transparent disk covers are filled. A filled pixel copies the nearest shape
 *   pixel (all four channels), so no new colors and no new partial alpha appear. Running this
 *   on the result of the outer pass keeps a trimmed and a filled corner from leaving a 1-pixel
 *   sliver between them.
 * - Thin parts (optional protection): a plain opening erases every part narrower than about
 *   twice the radius. Protected, such a part keeps its width and its ends round with its own
 *   half-width, like a CSS border radius that shrinks to fit a small box. Corners of 80° or
 *   more round fully at any turn, spikes of 40° or less keep their points, and corners in
 *   between depend on the radius and the turn (r ≥ 3; smaller radii are rougher). Necks between
 *   parts are never cut, and the same protection keeps narrow gaps and small holes open when
 *   inner corners are filled. Pinholes and specks of a few pixels are looked past.
 * - Holes (optional): transparent areas that do not touch the image border (one that does is
 *   part of the outside). Left alone, they count as shape in the outer pass and, while still
 *   enclosed, in the inner one, and are never filled; a hole right at a trimmed corner can
 *   still open up.
 *
 * The work is a few exact Euclidean distance transforms, capped just above the radius, a few
 * connected-component passes and work on the pixels the passes remove, close to linear in the
 * pixel count. Pure and deterministic: no randomness, and every tie resolves by scan order.
 */

import { buildDistanceEnvelope, squaredDistance } from './distanceTransform.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { readStorage, writeJsonStorage } from './storedPreference.ts';

export interface RoundEdgesOptions {
    /**
     * Corner radius in pixels, 0..ROUND_EDGES_MAX_RADIUS; 0 changes nothing. The tool offers
     * ROUND_EDGES_MIN_RADIUS..ROUND_EDGES_MAX_RADIUS.
     */
    radius: number;
    /** Also fill inner (concave) corners with the nearest shape color. */
    fillInner?: boolean;
    /** Also round the outlines of holes (transparent areas that do not touch the border). */
    holes?: boolean;
    /** Keep parts thinner than twice the radius and round them with their own half-width. */
    protectThin?: boolean;
}

export const ROUND_EDGES_MIN_RADIUS = 1;
export const ROUND_EDGES_MAX_RADIUS = 64;
const ROUND_EDGES_DEFAULT_RADIUS = 4;

interface RoundEdgesStats {
    /** Shape pixels that became transparent. */
    removed: number;
    /** Transparent pixels that were filled. */
    added: number;
}

type RoundEdgesProgress = (fraction: number) => void;

/**
 * A removed region whose half-width reaches this share of the radius (plus half a pixel) is a
 * tab or lobe, not a corner chip. A corner of angle α leaves a chip of half-width at most
 * r·(1 − sin α/2): 0.29·r at 90°, 0.43·r at 70°, 0.5·r at 60°.
 */
const WIDE = 0.45;
/** Connected ridge pixels inside the opened shape that count as a channel's middle. */
const RIDGE_RUN = 6;
/** A kept piece this small beside a larger one in a region the opening misses is a speck. */
const SPECK_SIZE = 3;
/**
 * Pinholes and specks of fewer pixels than this ((r/2)², at most 16) are too small to round:
 * the rounding passes look past them, and their own pixels stay as they are. Any larger hole
 * or island counts as a real one, also for telling a pinch from a corner chip, so no size is
 * both too large to look past and too small to protect.
 */
const smallArea = (r: number) => Math.max(SPECK_SIZE + 1, Math.min((r * r) / 4, 16));

/**
 * Finds the nearest site of a pixel by exact Euclidean distance; sites are the pixels where
 * `site[p]` is 1. Ties go to the leftmost site, then to the one above. A lookup without any site
 * returns -1. The columns are prepared once, and each lookup searches the columns around the
 * pixel, which is quick while a site is close. Once the lookups of one row have searched as many
 * columns as it has, the whole row is solved at once, so a row looked up from end to end never
 * costs more than a few passes over it, however far its sites are.
 */
export function nearestSites(site: Uint8Array, w: number): (p: number) => number {
    const n = site.length;
    // The nearest site in the same column, or -1.
    const inColumn = new Int32Array(n);
    for (let p = 0; p < n; p++) inColumn[p] = site[p] ? p : p < w ? -1 : inColumn[p - w];
    for (let p = n - w - 1; p >= 0; p--) {
        const below = inColumn[p + w];
        const own = inColumn[p];
        if (below > p && (own < 0 || below - p < p - own)) inColumn[p] = below;
    }
    // The row being looked up, the columns searched for it, and its answers once it is solved.
    let row = -1;
    let searched = 0;
    let solved = false;
    const answers = new Int32Array(w);
    const squares = new Float64Array(w);
    const locations = new Int32Array(w);
    const intersections = new Float64Array(w + 1);
    const solveRow = () => {
        for (let c = 0; c < w; c++) {
            const s = inColumn[row + c];
            squares[c] = s < 0 ? Infinity : ((s - row - c) / w) ** 2;
        }
        solved = true;
        if (!buildDistanceEnvelope(squares, locations, intersections, w)) {
            answers.fill(-1);
            return;
        }
        for (let c = 0, j = 0; c < w; c++) {
            while (intersections[j + 1] < c) j++;
            answers[c] = inColumn[row + locations[j]];
        }
    };
    return (p) => {
        const x = p % w;
        if (p - x !== row) {
            row = p - x;
            searched = 0;
            solved = false;
        }
        let best = -1;
        let bestColumn = -1;
        let bestD2 = Infinity;
        const consider = (c: number, dx: number) => {
            const s = inColumn[row + c];
            if (s < 0) return;
            const dy = (s - row - c) / w;
            const d2 = dx * dx + dy * dy;
            if (d2 > bestD2 || (d2 === bestD2 && c > bestColumn)) return;
            best = s;
            bestColumn = c;
            bestD2 = d2;
        };
        for (let dx = 0; !solved && dx < w && dx * dx <= bestD2; dx++) {
            if (x >= dx) consider(x - dx, dx);
            if (dx > 0 && x + dx < w) consider(x + dx, dx);
            if (++searched > w) solveRow();
        }
        return solved ? answers[x] : best;
    };
}

/** Squared distances at or above this one are never told apart when rounding with radius r. */
const distanceCap = (r: number) => (r + 3) * (r + 3);

/**
 * Sets `keep` for every solid pixel inside a disk around one of the `centers`, of radius D − ½
 * where D² is the center's `dist2`. Each disk adds one span per row, as a step up and a step down
 * that are summed along the row afterwards.
 */
function coverDisks(
    centers: readonly number[],
    dist2: Uint16Array,
    roots: Float64Array,
    solid: Uint8Array,
    w: number,
    h: number,
    keep: Uint8Array
) {
    // A center can start or end a span at a given pixel only from up to 64 rows away and with one
    // of 65 half spans, so each count stays below 129 × 65 and fits 16 bits.
    const steps = new Int16Array(w * h);
    // Half the span of each row of the disk, from its middle row out, by D².
    const spans: (number[] | undefined)[] = [];
    for (const c of centers) {
        const d2 = dist2[c];
        let half = spans[d2];
        if (!half) {
            half = [];
            const rho = roots[d2] - 0.5;
            const inside = (dx: number, dy: number) => dx * dx + dy * dy - rho * rho <= 1e-9;
            for (let dy = 0; inside(0, dy); dy++) {
                let dx = 0;
                while (inside(dx + 1, dy)) dx++;
                half.push(dx);
            }
            spans[d2] = half;
        }
        const x = c % w;
        const y = (c - x) / w;
        for (let dy = 1 - half.length; dy < half.length; dy++) {
            if (y + dy < 0 || y + dy >= h) continue;
            const dx = half[dy < 0 ? -dy : dy];
            const row = (y + dy) * w;
            steps[row + (x > dx ? x - dx : 0)]++;
            if (x + dx + 1 < w) steps[row + x + dx + 1]--;
        }
    }
    for (let row = 0; row < steps.length; row += w) {
        let open = 0;
        for (let p = row; p < row + w; p++) {
            open += steps[p];
            if (open > 0 && solid[p]) keep[p] = 1;
        }
    }
}

/** Calls `visit` for each in-grid neighbor of p, with the 3-4 chamfer cost of the step. */
function forNeighbors(
    p: number,
    w: number,
    n: number,
    conn8: boolean,
    visit: (q: number, cost: number) => void
) {
    const x = p % w;
    for (let dy = -1; dy <= 1; dy++) {
        const row = p + dy * w;
        if (row < 0 || row >= n) continue;
        for (let dx = -1; dx <= 1; dx++) {
            if ((dx === 0 && dy === 0) || x + dx < 0 || x + dx >= w) continue;
            const diagonal = dx !== 0 && dy !== 0;
            if (diagonal && !conn8) continue;
            visit(row + dx, diagonal ? 4 : 3);
        }
    }
}

/** The indices of the pixels where `mask` is 1, in scan order. */
function pixelsOf(mask: Uint8Array): Int32Array {
    let count = 0;
    for (let p = 0; p < mask.length; p++) count += mask[p];
    const list = new Int32Array(count);
    count = 0;
    for (let p = 0; p < mask.length; p++) if (mask[p]) list[count++] = p;
    return list;
}

/**
 * Finds the connected components of the pixels where `mask` is 1 (8- or 4-connected), calling
 * `component` with the pixels of each in turn. `pixels` lists those pixels in scan order, so the
 * work depends on how many there are, not on the grid. `label` is a scratch array of the grid's
 * size, all 0 before and after; the members passed to `component` are only valid during the call.
 */
function forComponents(
    mask: Uint8Array,
    pixels: Int32Array,
    w: number,
    conn8: boolean,
    label: Uint8Array,
    component: (members: Int32Array, count: number) => void
) {
    const n = mask.length;
    const stack = new Int32Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
        const s = pixels[i];
        if (label[s]) continue;
        label[s] = 1;
        // The fill grows from the front of `stack` and the members from its back; together they
        // never hold more than all the pixels.
        let top = 0;
        let tail = stack.length;
        stack[top++] = s;
        while (top > 0) {
            const p = stack[--top];
            stack[--tail] = p;
            const x = p % w;
            const left = x > 0;
            const right = x < w - 1;
            const up = p >= w;
            const down = p < n - w;
            if (left && mask[p - 1] && !label[p - 1]) {
                label[p - 1] = 1;
                stack[top++] = p - 1;
            }
            if (right && mask[p + 1] && !label[p + 1]) {
                label[p + 1] = 1;
                stack[top++] = p + 1;
            }
            if (up && mask[p - w] && !label[p - w]) {
                label[p - w] = 1;
                stack[top++] = p - w;
            }
            if (down && mask[p + w] && !label[p + w]) {
                label[p + w] = 1;
                stack[top++] = p + w;
            }
            if (!conn8) continue;
            if (up && left && mask[p - w - 1] && !label[p - w - 1]) {
                label[p - w - 1] = 1;
                stack[top++] = p - w - 1;
            }
            if (up && right && mask[p - w + 1] && !label[p - w + 1]) {
                label[p - w + 1] = 1;
                stack[top++] = p - w + 1;
            }
            if (down && left && mask[p + w - 1] && !label[p + w - 1]) {
                label[p + w - 1] = 1;
                stack[top++] = p + w - 1;
            }
            if (down && right && mask[p + w + 1] && !label[p + w + 1]) {
                label[p + w + 1] = 1;
                stack[top++] = p + w + 1;
            }
        }
        component(stack.subarray(tail), stack.length - tail);
    }
    for (let i = 0; i < pixels.length; i++) label[pixels[i]] = 0;
}

/**
 * Labels the connected components of the pixels where `mask` equals `value` (8- or 4-connected):
 * a component number from 1 per pixel, 0 elsewhere, and the pixel count of each. Two passes over
 * the grid in scan order with a union-find, for masks that cover much of it.
 */
function labelComponents(
    mask: Uint8Array,
    value: number,
    w: number,
    conn8: boolean
): { label: Int32Array; size: Int32Array } {
    const n = mask.length;
    const label = new Int32Array(n);
    let parent = new Int32Array(1024);
    let count = 0;
    const find = (a: number) => {
        while (parent[a] !== a) a = parent[a] = parent[parent[a]];
        return a;
    };
    // The older label stays the root, so a root is never above its members.
    const union = (a: number, b: number) => {
        a = find(a);
        b = find(b);
        if (a < b) parent[b] = a;
        else parent[a] = b;
    };
    for (let row = 0; row < n; row += w) {
        let left = 0;
        for (let x = 0; x < w; x++) {
            const p = row + x;
            if (mask[p] !== value) {
                left = 0;
                continue;
            }
            const up = row > 0 ? label[p - w] : 0;
            let own = up;
            if (conn8 && !up && row > 0) {
                // The pixel above would connect these two; without it they may be separate.
                const upRight = x < w - 1 ? label[p - w + 1] : 0;
                const upLeft = left || (x > 0 ? label[p - w - 1] : 0);
                own = upRight || upLeft;
                if (upRight && upLeft && upRight !== upLeft) union(upRight, upLeft);
            } else if (!conn8 && left && up && left !== up && !label[p - w - 1]) {
                union(left, up);
            }
            own ||= left;
            if (!own) {
                own = ++count;
                if (own === parent.length) {
                    const grown = new Int32Array(parent.length * 2);
                    grown.set(parent);
                    parent = grown;
                }
                parent[own] = own;
            }
            label[p] = left = own;
        }
    }
    // Number the roots in order; a root comes before its members.
    let components = 0;
    for (let a = 1; a <= count; a++) {
        parent[a] = parent[a] === a ? ++components : parent[parent[a]];
    }
    const size = new Int32Array(components + 1);
    for (let p = 0; p < n; p++) {
        if (label[p]) size[(label[p] = parent[label[p]])]++;
    }
    return { label, size };
}

/**
 * The pixels of `solid` that survive rounding with radius r. `dist2` is the squared distance to
 * the nearest non-solid pixel; `conn8` is the connectivity of `solid` (8 for the shape, 4 for the
 * transparent area, so a hole is one 4-connected region).
 *
 * Without thin-part protection this is a plain opening: the pixels covered by a disk of radius r
 * that lies inside `solid`. With protection, the parts the opening would erase are told apart:
 * - A corner chip lies within about 0.41·r of the opened shape (√2·r − r at a square corner)
 *   and borders it along one arc. A removed region is a chip unless it is apart from the opened
 *   shape (a dot, a lone line, a small hole), borders it along two or more separate arcs (a neck
 *   or a pinch), or reaches deeper than r/2 + 1 and is either wide (half-width ≥ WIDE·r + ½: a
 *   tab or lobe) or long (much longer than wide: a line or pole). Chips are trimmed with the
 *   full radius; neither test depends on the radius's scale or on how the part is turned.
 * - Every other removed region is a thin part. It keeps its pixels near the opened shape, so its
 *   joint is not notched, and elsewhere the pixels its own disks cover: a disk of radius D − ½
 *   around each ridge pixel (where the distance to the edge, D, stops growing). Its ends round
 *   with its own half-width. Where the disks leave a gap in an irregular part, the whole part
 *   stays as it is rather than being cut.
 * - Finally, leftover specks go: a kept piece that does not touch the opened shape although its
 *   region does, or a piece of a few pixels beside a larger one in a region the opening misses.
 */
function roundedKeep(
    solid: Uint8Array,
    dist2: Uint16Array,
    w: number,
    h: number,
    r: number,
    protectThin: boolean,
    conn8: boolean
): Uint8Array {
    const n = w * h;
    const r2 = r * r;
    // Erosion: centers whose whole disk is solid. Then the dilation of the centers.
    const opened = new Uint8Array(n);
    {
        const center = new Uint8Array(n);
        for (let p = 0; p < n; p++) if (dist2[p] > r2) center[p] = 1;
        const reach = squaredDistance(center, w, h, r2 + 1);
        for (let p = 0; p < n; p++) if (solid[p] && reach[p] <= r2) opened[p] = 1;
    }
    if (!protectThin) return opened;
    const removedMask = new Uint8Array(n);
    for (let p = 0; p < n; p++) removedMask[p] = solid[p] & (1 - opened[p]);
    const removed = pixelsOf(removedMask);

    // Ridge pixels: the distance to the edge grows by less than half a pixel per pixel towards
    // every neighbor. A square corner grows by 1/√2 along its diagonal, so it has none.
    // Candidates are within r of the edge, so their neighbors are never capped.
    const roots = Float64Array.from({ length: distanceCap(r) + 1 }, (_, k) => Math.sqrt(k));
    const diagonal = 0.5 * Math.SQRT2;
    const ridge = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const d2 = dist2[p];
            if (d2 === 0 || d2 > r2) continue;
            const d = roots[d2];
            const left = x > 0;
            const right = x < w - 1;
            if (left && roots[dist2[p - 1]] - d >= 0.5) continue;
            if (right && roots[dist2[p + 1]] - d >= 0.5) continue;
            if (y > 0) {
                const q = p - w;
                if (roots[dist2[q]] - d >= 0.5) continue;
                if (left && roots[dist2[q - 1]] - d >= diagonal) continue;
                if (right && roots[dist2[q + 1]] - d >= diagonal) continue;
            }
            if (y < h - 1) {
                const q = p + w;
                if (roots[dist2[q]] - d >= 0.5) continue;
                if (left && roots[dist2[q - 1]] - d >= diagonal) continue;
                if (right && roots[dist2[q + 1]] - d >= diagonal) continue;
            }
            ridge[p] = 1;
        }
    }

    const label = new Uint8Array(n);
    // Removed regions in the pass's own connectivity, and whether each touches the opened shape
    // in it. A transparent region that meets the opened outside only at a diagonal (the counter
    // of a pixel-font O) is a separate hole, not part of the outside's corner. A region that
    // doesn't touch it is a whole part of `solid` that the opening misses.
    const removedRegion = new Int32Array(n).fill(-1);
    const touches: number[] = [];
    forComponents(removedMask, removed, w, conn8, label, (members, count) => {
        let touching = false;
        for (let k = 0; k < count; k++) {
            removedRegion[members[k]] = touches.length;
            if (!touching)
                forNeighbors(members[k], w, n, conn8, (q) => {
                    if (opened[q]) touching = true;
                });
        }
        touches.push(touching ? 1 : 0);
    });

    // Depth into each removed region from the opened shape, as a 3-4 chamfer distance (thirds of
    // a pixel), needed only up to the chip limit; deeper pixels stay at 255. The limit is at most
    // 3·(64/2 + 1) = 99. It stays inside one region, and only enters regions that touch the
    // opened shape.
    const limit = Math.ceil(3 * (0.5 * r + 1));
    const depth = new Uint8Array(n).fill(255);
    {
        const buckets: number[][] = Array.from({ length: limit + 1 }, () => []);
        for (let i = 0; i < removed.length; i++) {
            const p = removed[i];
            if (!touches[removedRegion[p]]) continue;
            let first = 255;
            forNeighbors(p, w, n, true, (q, cost) => {
                if (opened[q] && cost < first) first = cost;
            });
            if (first === 255) continue;
            depth[p] = first;
            buckets[first].push(p);
        }
        for (let d = 0; d <= limit; d++) {
            for (const p of buckets[d]) {
                if (depth[p] !== d) continue;
                forNeighbors(p, w, n, true, (q, cost) => {
                    const next = d + cost;
                    if (next <= limit && removedRegion[q] === removedRegion[p] && next < depth[q]) {
                        depth[q] = next;
                        buckets[next].push(q);
                    }
                });
            }
            buckets[d] = [];
        }
    }

    const keep = opened.slice();
    // A removed region is a neck or a pinch, not a corner chip, when:
    // - it borders two separate opened parts (a neck between them: trimming cuts the shape), or
    // - it borders one opened part along two or more separate arcs and lies between two large
    //   areas of the other side (a part nearly closing on itself around a hole or gap: trimming
    //   would join or close them). A pinhole or speck beside a corner splits its arc too, but is
    //   small, so the corner still rounds through it.
    // The components of the opened shape and of the other side are only labeled when a region
    // needs them: most are plain corner chips.
    let parts: Int32Array | null = null;
    let others: ReturnType<typeof labelComponents> | null = null;
    const largeArea = smallArea(r);
    const border = new Uint8Array(n);
    const bridges = (members: Int32Array, count: number) => {
        const found: number[] = [];
        for (let k = 0; k < count; k++) {
            forNeighbors(members[k], w, n, conn8, (q) => {
                if (!opened[q] || border[q]) return;
                border[q] = 1;
                found.push(q);
            });
        }
        let arcs = 0;
        const todo: number[] = [];
        for (let i = 0; i < found.length && arcs < 2; i++) {
            if (border[found[i]] !== 1) continue;
            arcs++;
            todo.push(found[i]);
            border[found[i]] = 2;
            while (todo.length > 0) {
                forNeighbors(todo.pop()!, w, n, true, (q) => {
                    if (border[q] === 1) {
                        border[q] = 2;
                        todo.push(q);
                    }
                });
            }
        }
        for (const q of found) border[q] = 0;
        // One 8-connected arc lies on one 8-connected part.
        if (arcs === 0 || (arcs === 1 && conn8)) return false;
        const part = (parts ??= labelComponents(opened, 1, w, conn8).label);
        if (found.some((q) => part[q] !== part[found[0]])) return true;
        if (arcs < 2) return false;
        // Two or more large areas of the other side next to the region.
        const other = (others ??= labelComponents(solid, 0, w, !conn8));
        let firstArea = 0;
        let twoAreas = false;
        for (let k = 0; k < count && !twoAreas; k++) {
            forNeighbors(members[k], w, n, true, (q) => {
                const area = other.label[q];
                if (area === 0 || other.size[area] < largeArea) return;
                if (firstArea === 0) firstArea = area;
                else if (area !== firstArea) twoAreas = true;
            });
        }
        return twoAreas;
    };
    // Thin parts.
    const thin = new Uint8Array(n);
    forComponents(removedMask, removed, w, conn8, label, (members, count) => {
        // A part apart from the opened shape (a dot, a lone line) is thin whatever its form.
        // Otherwise it needs a ridge, not just the single ridge pixel at the tip of a wedge.
        let joined = false;
        let deep = false;
        let widest = 0;
        for (let k = 0; k < count; k++) {
            const p = members[k];
            if (depth[p] <= limit) joined = true;
            else deep = true;
            if (dist2[p] > widest) widest = dist2[p];
        }
        // Wide: half as wide as the disk or more. Long: much longer than wide, judged by its
        // area over its width. Neither depends on the radius or on how the part is turned.
        const halfWidth = Math.sqrt(widest);
        const wide = halfWidth >= WIDE * r + 0.5;
        const long = count / (2 * halfWidth) > 2 * halfWidth + 1;
        if (joined && !(deep && (wide || long)) && !bridges(members, count)) return;
        for (let k = 0; k < count; k++) {
            const p = members[k];
            thin[p] = 1;
            if (depth[p] <= limit) keep[p] = 1;
        }
    });

    // Disks: around each ridge pixel of a thin part, and of a ridge run the opening keeps (the
    // middle of a narrow channel, whose disks keep the channel's sides from being filled).
    // Short ridge runs inside the opened shape are discretization noise near a corner, and
    // would bring the trimmed corner back, so they get none.
    const thinPixels = removed.filter((p) => thin[p] === 1);
    const centers: number[] = [];
    for (let i = 0; i < thinPixels.length; i++)
        if (ridge[thinPixels[i]]) centers.push(thinPixels[i]);
    {
        // Reuses the ridge mask, which nothing needs after this.
        const openedRidge = ridge;
        for (let p = 0; p < n; p++) openedRidge[p] &= opened[p];
        forComponents(openedRidge, pixelsOf(openedRidge), w, true, label, (members, count) => {
            if (count < RIDGE_RUN) return;
            for (let k = 0; k < count; k++) centers.push(members[k]);
        });
    }
    if (centers.length > 0) coverDisks(centers, dist2, roots, solid, w, h, keep);

    // Repair thin parts whose disks left gaps. A piece of a few pixels cut off from the rest is
    // a speck of a trimmed end and goes. If a larger piece is cut off (from the opened shape, or
    // in a part apart from it, from the part's main piece), the disks missed a stretch of an
    // irregular part: keep the whole part as it is rather than erase or split it.
    {
        const seen = new Uint8Array(n);
        const order = new Int32Array(thinPixels.length);
        const touchesOpened = (p: number) => {
            let touches = false;
            forNeighbors(p, w, n, conn8, (q) => {
                if (opened[q]) touches = true;
            });
            return touches;
        };
        forComponents(thin, thinPixels, w, conn8, label, (members, count) => {
            const pieces: { start: number; size: number; touches: boolean }[] = [];
            let filled = 0;
            for (let k = 0; k < count; k++) {
                const s = members[k];
                if (!keep[s] || seen[s]) continue;
                const start = filled;
                let touches = false;
                let read = filled;
                order[filled++] = s;
                seen[s] = 1;
                while (read < filled) {
                    const p = order[read++];
                    if (!touches && touchesOpened(p)) touches = true;
                    forNeighbors(p, w, n, conn8, (q) => {
                        if (!seen[q] && thin[q] && keep[q]) {
                            seen[q] = 1;
                            order[filled++] = q;
                        }
                    });
                }
                pieces.push({ start, size: filled - start, touches });
            }
            for (let k = 0; k < count; k++) seen[members[k]] = 0;
            const joined = pieces.some((piece) => piece.touches);
            let largest = 0;
            for (const piece of pieces) if (piece.size > largest) largest = piece.size;
            let broken = false;
            let mainSeen = false;
            for (const piece of pieces) {
                if (piece.touches) continue;
                if (!joined && piece.size === largest && !mainSeen) {
                    mainSeen = true;
                    continue;
                }
                if (piece.size <= SPECK_SIZE) {
                    for (let j = piece.start; j < piece.start + piece.size; j++) keep[order[j]] = 0;
                } else {
                    broken = true;
                }
            }
            if (broken) for (let k = 0; k < count; k++) keep[members[k]] = 1;
        });
    }

    // Leftover specks. In a region the opening reaches, a kept piece without an opened pixel is
    // a speck of a trimmed corner. In a region it does not reach (a dot, a lone thin line, a
    // small hole), the largest piece is the part itself; pieces of a few pixels beside it are
    // specks of its trimmed ends.
    const kept = new Uint8Array(n);
    for (let i = 0; i < removed.length; i++) kept[removed[i]] = keep[removed[i]];
    const keptPixels = removed.filter((p) => kept[p] === 1);
    // The kept pieces without an opened pixel; one that touches the opened shape has some.
    const apart = (visit: (members: Int32Array, count: number, region: number) => void) =>
        forComponents(kept, keptPixels, w, conn8, label, (members, count) => {
            const region = removedRegion[members[0]];
            if (touches[region]) {
                let joined = false;
                for (let k = 0; k < count && !joined; k++)
                    forNeighbors(members[k], w, n, conn8, (q) => {
                        if (opened[q]) joined = true;
                    });
                if (joined) return;
            }
            visit(members, count, region);
        });
    const largest = new Int32Array(touches.length);
    apart((_, count, region) => {
        if (count > largest[region]) largest[region] = count;
    });
    apart((members, count, region) => {
        if (!touches[region] && (count === largest[region] || count > SPECK_SIZE)) return;
        for (let k = 0; k < count; k++) keep[members[k]] = 0;
    });
    return keep;
}

/**
 * The pieces of the pixels where `mask` equals `value`, on the padded grid, that are smaller than
 * `area`, 8- or 4-connected. A transparent area that reaches the image border joins the
 * transparent padding, so it is the outside and always far larger than `area`, never a pinhole.
 */
function smallPieces(mask: Uint8Array, value: number, W: number, conn8: boolean, area: number) {
    const { label, size } = labelComponents(mask, value, W, conn8);
    const small = new Uint8Array(mask.length);
    for (let q = 0; q < small.length; q++) if (label[q] && size[label[q]] < area) small[q] = 1;
    return small;
}

/**
 * Transparent pixels that are not 4-connected to the image border: the holes. `shape` is the
 * padded mask; only the image area (inset by P) is searched.
 */
function holeMask(shape: Uint8Array, W: number, H: number, P: number): Uint8Array {
    const hole = new Uint8Array(W * H);
    const outside = new Uint8Array(W * H);
    const stack: number[] = [];
    const seed = (q: number) => {
        if (!outside[q] && !shape[q]) {
            outside[q] = 1;
            stack.push(q);
        }
    };
    for (let x = P; x < W - P; x++) {
        seed(P * W + x);
        seed((H - P - 1) * W + x);
    }
    for (let y = P; y < H - P; y++) {
        seed(y * W + P);
        seed(y * W + W - P - 1);
    }
    while (stack.length) {
        const q = stack.pop()!;
        const x = q % W;
        const y = (q - x) / W;
        if (x > P) seed(q - 1);
        if (x < W - P - 1) seed(q + 1);
        if (y > P) seed(q - W);
        if (y < H - P - 1) seed(q + W);
    }
    for (let y = P; y < H - P; y++) {
        for (let x = P; x < W - P; x++) {
            const q = y * W + x;
            if (!shape[q] && !outside[q]) hole[q] = 1;
        }
    }
    return hole;
}

/**
 * Round the edges of the shape in RGBA pixels, in place. Removed pixels become fully
 * transparent black; filled pixels copy the nearest shape pixel.
 */
export function roundEdges(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: RoundEdgesOptions,
    onProgress?: RoundEdgesProgress
): RoundEdgesStats {
    const r = options.radius;
    if (!Number.isInteger(r) || r < 0 || r > ROUND_EDGES_MAX_RADIUS)
        throw new RangeError(
            `Round edges radius must be an integer from 0 to ${ROUND_EDGES_MAX_RADIUS} (got ${r})`
        );
    const fillInner = options.fillInner ?? true;
    const holes = options.holes ?? true;
    const protectThin = options.protectThin ?? true;
    const w = width;
    const h = height;
    const n = w * h;
    if (data.length !== n * 4) throw new Error('pixel buffer size mismatch');
    const stats: RoundEdgesStats = { removed: 0, added: 0 };
    let shapeCount = 0;
    for (let p = 0; p < n; p++) if (data[p * 4 + 3] > 0) shapeCount++;
    // Radius 0, or a blank image without any edge. A fully covered image still has one: the
    // image border.
    if (r === 0 || shapeCount === 0) {
        onProgress?.(1);
        return stats;
    }

    // Work on a mask padded by r + 1 fully transparent pixels on every side: beyond the image is
    // outside, so the image border is an edge like any other. The padding is wide enough that
    // every padding pixel lies within r of one more than r from the image, so the inner pass's
    // opening covers all of it (the area beyond the grid counts as transparent there too, having
    // no shape pixels), and fills never reach past the image.
    const P = r + 1;
    const W = w + 2 * P;
    const H = h + 2 * P;
    const N = W * H;
    const at = (x: number, y: number) => (y + P) * W + x + P;
    const shape = new Uint8Array(N);
    const pad = () => {
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) shape[at(x, y)] = data[(y * w + x) * 4 + 3] > 0 ? 1 : 0;
    };
    pad();
    const original = shape.slice();
    const source = data.slice();
    // Holes of the original image; with holes left alone, both passes leave them as they are.
    const hole = holes ? null : holeMask(shape, W, H, P);
    onProgress?.(0.05);

    // Outer corners: open the shape. With holes left alone, holes count as shape here, so their
    // outlines neither change nor affect the rest. Removed pixels become transparent black.
    // Pinholes too small to round count as shape, so a corner rounds past them and they stay as
    // they are.
    const pinhole = smallPieces(shape, 0, W, false, smallArea(r));
    {
        const solid = new Uint8Array(N);
        const sites = new Uint8Array(N);
        for (let q = 0; q < N; q++) {
            solid[q] = shape[q] || pinhole[q] || (hole && hole[q]) ? 1 : 0;
            sites[q] = 1 - solid[q];
        }
        const edge = squaredDistance(sites, W, H, distanceCap(r));
        onProgress?.(0.2);
        const keep = roundedKeep(solid, edge, W, H, r, protectThin, true);
        onProgress?.(fillInner ? 0.45 : 0.95);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (!shape[at(x, y)] || keep[at(x, y)]) continue;
                const i = (y * w + x) * 4;
                data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
            }
        }
    }

    // Inner corners: open the transparent area of the opened shape, and fill what it loses with
    // a copy of the nearest remaining shape pixel. Run after the outer pass, not side by side
    // with it, so a trimmed corner and a filled one never leave a 1-pixel sliver between them.
    if (fillInner) {
        pad();
        // Specks too small to round count as transparent, so an inner corner fills past them
        // (the specks themselves stay, and no fill joins them to the shape). Pinholes still
        // enclosed count as shape; pinholes are never filled.
        const speck = smallPieces(shape, 1, W, true, smallArea(r));
        const solid = new Uint8Array(N);
        const sites = new Uint8Array(N);
        // A pinhole the outer pass opened up is part of the outside now.
        const enclosed = smallPieces(shape, 0, W, false, smallArea(r));
        // Likewise, with holes left alone, a hole the outer pass opened up no longer blocks the
        // inner pass, though it is still never filled.
        const holeNow = hole ? holeMask(shape, W, H, P) : null;
        for (let q = 0; q < N; q++) {
            solid[q] =
                (shape[q] && !speck[q]) ||
                (pinhole[q] && enclosed[q]) ||
                (hole && hole[q] && holeNow![q])
                    ? 0
                    : 1;
            sites[q] = 1 - solid[q];
        }
        const edge = squaredDistance(sites, W, H, distanceCap(r));
        onProgress?.(0.6);
        const keep = roundedKeep(solid, edge, W, H, r, protectThin, false);
        onProgress?.(0.95);
        // The nearest pixel of the shape inside the image, not a speck, whose color a filled
        // pixel copies.
        let nearest: ((q: number) => number) | null = null;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const q = at(x, y);
                if (!solid[q] || keep[q] || shape[q] || pinhole[q] || (hole && hole[q])) continue;
                // A pixel next to a speck stays transparent, so no fill joins the speck to the
                // shape.
                let besideSpeck = false;
                forNeighbors(q, W, N, true, (o) => {
                    if (speck[o]) besideSpeck = true;
                });
                if (besideSpeck) continue;
                if (!nearest) {
                    for (let k = 0; k < N; k++) sites[k] = shape[k] & (1 - speck[k]);
                    nearest = nearestSites(sites, W);
                }
                const f = nearest(q);
                const fx = (f % W) - P;
                const fy = (f - fx - P) / W - P;
                const i = (y * w + x) * 4;
                const j = (fy * w + fx) * 4;
                data[i] = data[j];
                data[i + 1] = data[j + 1];
                data[i + 2] = data[j + 2];
                data[i + 3] = data[j + 3];
            }
        }
    }

    // Count against the original shape: a pixel trimmed and then filled again is neither.
    const now = new Uint8Array(n);
    const cleared = new Uint8Array(n);
    const filled = new Uint8Array(n);
    for (let p = 0, y = 0; y < h; y++) {
        for (let q = at(0, y), end = q + w; q < end; q++, p++) {
            const visible = data[p * 4 + 3] > 0 ? 1 : 0;
            now[p] = visible;
            if (original[q] === visible) continue;
            if (visible) {
                filled[p] = 1;
                stats.added++;
            } else {
                cleared[p] = 1;
                stats.removed++;
            }
        }
    }

    // The passes can leave a new pinhole (pixels only the outer pass cleared, enclosed by the
    // shape), a new island (pixels only the inner pass filled), or a speck of a few pixels cut
    // off a larger piece of the shape (a sliver of a hole's wall). Revert the first two and
    // clear the speck.
    const label = new Uint8Array(n);
    const clearedPixels = pixelsOf(cleared);
    forComponents(cleared, clearedPixels, w, false, label, (members, count) => {
        for (let k = 0; k < count; k++) {
            const p = members[k];
            const x = p % w;
            // A cleared area at the image border opens onto the outside, so it is no pinhole.
            if (x === 0 || x === w - 1 || p < w || p >= n - w) return;
            // Nor is one next to a pixel that was transparent before.
            if (
                (!now[p - 1] && !cleared[p - 1]) ||
                (!now[p + 1] && !cleared[p + 1]) ||
                (!now[p - w] && !cleared[p - w]) ||
                (!now[p + w] && !cleared[p + w])
            )
                return;
        }
        for (let k = 0; k < count; k++) {
            const i = members[k] * 4;
            data.set(source.subarray(i, i + 4), i);
        }
        stats.removed -= count;
    });
    forComponents(filled, pixelsOf(filled), w, true, label, (members, count) => {
        let island = true;
        for (let k = 0; k < count && island; k++)
            forNeighbors(members[k], w, n, true, (q) => {
                if (now[q] && !filled[q]) island = false;
            });
        if (!island) return;
        for (let k = 0; k < count; k++) data.fill(0, members[k] * 4, members[k] * 4 + 4);
        stats.added -= count;
    });
    // A piece cut off by the outer pass lies next to a pixel it cleared. `label` marks the pixels
    // already looked at.
    for (let i = 0; i < clearedPixels.length; i++) {
        forNeighbors(clearedPixels[i], w, n, true, (s) => {
            if (!now[s] || label[s]) return;
            label[s] = 1;
            const piece = [s];
            let whole = true;
            for (let k = 0; k < piece.length && whole; k++)
                forNeighbors(piece[k], w, n, true, (q) => {
                    if (!now[q] || piece.includes(q)) return;
                    piece.push(q);
                    if (piece.length > SPECK_SIZE) whole = false;
                });
            if (!whole || piece.some((p) => filled[p])) return;
            for (const p of piece) {
                label[p] = 1;
                data.fill(0, p * 4, p * 4 + 4);
            }
            stats.removed += piece.length;
        });
    }
    onProgress?.(1);
    return stats;
}

/** The Round edges tool's remembered settings. */
export interface RoundEdgesPrefs {
    radius: number;
    fillInner: boolean;
    holes: boolean;
    protectThin: boolean;
}

export const ROUND_EDGES_PREFS_STORAGE_KEY = STORAGE_KEYS.roundEdgesTool;
export const DEFAULT_ROUND_EDGES_PREFS: RoundEdgesPrefs = {
    radius: ROUND_EDGES_DEFAULT_RADIUS,
    fillInner: true,
    holes: true,
    protectThin: true,
};

export function clampRoundEdgesRadius(value: number): number {
    if (!Number.isFinite(value)) return ROUND_EDGES_DEFAULT_RADIUS;
    return Math.min(ROUND_EDGES_MAX_RADIUS, Math.max(ROUND_EDGES_MIN_RADIUS, Math.round(value)));
}

/** Reads the saved settings; anything missing or invalid falls back to its default. */
export function parseRoundEdgesPrefs(raw: string | null): RoundEdgesPrefs {
    const defaults = { ...DEFAULT_ROUND_EDGES_PREFS };
    if (!raw) return defaults;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return defaults;
        const { radius, fillInner, holes, protectThin } = parsed as Record<string, unknown>;
        return {
            radius: typeof radius === 'number' ? clampRoundEdgesRadius(radius) : defaults.radius,
            fillInner: typeof fillInner === 'boolean' ? fillInner : defaults.fillInner,
            holes: typeof holes === 'boolean' ? holes : defaults.holes,
            protectThin: typeof protectThin === 'boolean' ? protectThin : defaults.protectThin,
        };
    } catch {
        return defaults;
    }
}

export function loadRoundEdgesPrefs(): RoundEdgesPrefs {
    return parseRoundEdgesPrefs(readStorage(ROUND_EDGES_PREFS_STORAGE_KEY));
}

export function saveRoundEdgesPrefs(prefs: RoundEdgesPrefs): void {
    // Storage unavailable: the tool keeps the settings for this session.
    writeJsonStorage(ROUND_EDGES_PREFS_STORAGE_KEY, {
        radius: prefs.radius,
        fillInner: prefs.fillInner,
        holes: prefs.holes,
        protectThin: prefs.protectThin,
    });
}
