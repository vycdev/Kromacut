/**
 * Round edges: round the corners and jagged steps of the image's shape with a radius in pixels.
 *
 * The shape is every pixel with alpha > 0; its edge is where such a pixel meets a fully
 * transparent one. Everything beyond the image counts as fully transparent, so the image border
 * is an edge too: a fully opaque image gets its four corners rounded, and a shape that runs off
 * the canvas rounds where it meets the border. Nothing is ever added outside the image.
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
 *   part of the outside). Left alone, they
 *   count as shape in the outer pass and, while still enclosed, in the inner one, and are never
 *   filled; a hole right at a trimmed corner can still open up.
 *
 * The work is a few exact Euclidean distance transforms (Felzenszwalb–Huttenlocher), a weighted
 * one for the disks of thin parts, and a few connected-component passes, all linear in the pixel
 * count. Pure and deterministic: no randomness, and every tie resolves by scan order.
 */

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
export const ROUND_EDGES_DEFAULT_RADIUS = 4;

export interface RoundEdgesStats {
    /** Shape pixels that became transparent. */
    removed: number;
    /** Transparent pixels that were filled. */
    added: number;
}

export type RoundEdgesProgress = (fraction: number) => void;

const INF = 1 << 30;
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
 * Exact squared Euclidean distance from every pixel to the nearest site, and with `withFeature`
 * the index of that site. Sites are the pixels where `site[p]` is 1. Without any site, every
 * distance is INF and every feature is -1. Ties go to the site above, then to the left.
 */
export function distanceTransform(
    site: Uint8Array,
    width: number,
    height: number,
    withFeature = false
): { dist2: Int32Array; feature: Int32Array | null } {
    const w = width;
    const h = height;
    const n = w * h;
    // Column pass: vertical distance to the nearest site in the same column (-1: none), and its
    // row. The row pass then overwrites both arrays in place, one row at a time.
    const dist2 = new Int32Array(n);
    const feature = withFeature ? new Int32Array(n) : null;
    for (let x = 0; x < w; x++) {
        let last = -1;
        for (let y = 0; y < h; y++) {
            const p = y * w + x;
            if (site[p]) last = y;
            dist2[p] = last < 0 ? -1 : y - last;
            if (feature) feature[p] = last;
        }
        last = -1;
        for (let y = h - 1; y >= 0; y--) {
            const p = y * w + x;
            if (site[p]) last = y;
            if (last >= 0 && (dist2[p] < 0 || last - y < dist2[p])) {
                dist2[p] = last - y;
                if (feature) feature[p] = last;
            }
        }
    }
    // Row pass: lower envelope of parabolas over the columns that have a site.
    const v = new Int32Array(w);
    const z = new Float64Array(w + 1);
    const f = new Float64Array(w);
    const siteRow = feature ? new Int32Array(w) : null;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let k = -1;
        for (let q = 0; q < w; q++) {
            const d = dist2[row + q];
            if (d < 0) continue;
            f[q] = d * d;
            if (siteRow) siteRow[q] = feature![row + q];
            if (k < 0) {
                k = 0;
                v[0] = q;
                z[0] = -Infinity;
                z[1] = Infinity;
                continue;
            }
            // z[0] is -Infinity, so the loop stops at k = 0.
            let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
            while (s <= z[k]) {
                k--;
                s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
            }
            k++;
            v[k] = q;
            z[k] = s;
            z[k + 1] = Infinity;
        }
        if (k < 0) {
            dist2.fill(INF, row, row + w);
            feature?.fill(-1, row, row + w);
            continue;
        }
        let j = 0;
        for (let q = 0; q < w; q++) {
            while (z[j + 1] < q) j++;
            const r = v[j];
            const dx = q - r;
            dist2[row + q] = dx * dx + f[r];
            if (feature) feature[row + q] = siteRow![r] * w + r;
        }
    }
    return { dist2, feature };
}

/**
 * g(p) = min over pixels c of |p − c|² + f(c), with f = Infinity where nothing is centered.
 * Separable: a column pass, then a row pass, each a lower envelope of parabolas. Overwrites
 * and returns `f`.
 */
function lowerEnvelope2d(f: Float64Array, width: number, height: number): Float64Array {
    const size = Math.max(width, height);
    const v = new Int32Array(size);
    const z = new Float64Array(size + 1);
    const line = new Float64Array(size);
    const out = new Float64Array(size);
    const pass = (count: number, start: number, step: number) => {
        let k = -1;
        for (let q = 0; q < count; q++) {
            const fq = f[start + q * step];
            line[q] = fq;
            if (fq === Infinity) continue;
            if (k < 0) {
                k = 0;
                v[0] = q;
                z[0] = -Infinity;
                z[1] = Infinity;
                continue;
            }
            let s = (fq + q * q - (line[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
            while (s <= z[k]) {
                k--;
                s = (fq + q * q - (line[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
            }
            k++;
            v[k] = q;
            z[k] = s;
            z[k + 1] = Infinity;
        }
        if (k < 0) return;
        let j = 0;
        for (let q = 0; q < count; q++) {
            while (z[j + 1] < q) j++;
            const dq = q - v[j];
            out[q] = dq * dq + line[v[j]];
        }
        for (let q = 0; q < count; q++) f[start + q * step] = out[q];
    };
    for (let x = 0; x < width; x++) pass(height, x, width);
    for (let y = 0; y < height; y++) pass(width, y * width, 1);
    return f;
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

/**
 * Labels the connected components of the pixels where `mask` is 1 (8- or 4-connected), calling
 * `component` with the pixels of each in turn. `label` and `stack` are scratch arrays of the
 * grid's size; the members passed to `component` share `stack`'s memory.
 */
function forComponents(
    mask: Uint8Array,
    w: number,
    n: number,
    conn8: boolean,
    label: Uint8Array,
    stack: Int32Array,
    component: (members: Int32Array, count: number) => void
) {
    label.fill(0);
    for (let s = 0; s < n; s++) {
        if (label[s] || !mask[s]) continue;
        label[s] = 1;
        // The fill grows from the front of `stack` and the members from its back; together they
        // never hold more than n pixels.
        let top = 0;
        let tail = n;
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
        component(stack.subarray(tail), n - tail);
    }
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
    dist2: Int32Array,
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
        for (let p = 0; p < n; p++) if (solid[p] && dist2[p] > r2) center[p] = 1;
        const reach = distanceTransform(center, w, h).dist2;
        for (let p = 0; p < n; p++) if (solid[p] && reach[p] <= r2) opened[p] = 1;
    }
    if (!protectThin) return opened;
    const removedMask = new Uint8Array(n);
    for (let p = 0; p < n; p++) removedMask[p] = solid[p] & (1 - opened[p]);
    const removed = (q: number) => removedMask[q] === 1;

    // Ridge pixels: the distance to the edge grows by less than half a pixel per pixel towards
    // every neighbor. A square corner grows by 1/√2 along its diagonal, so it has none.
    // Candidates are within r + 1 of the edge, so a table of square roots covers most lookups.
    const roots = Float64Array.from({ length: (r + 3) * (r + 3) + 1 }, (_, k) => Math.sqrt(k));
    const dist = (p: number) => {
        if (!solid[p]) return 0;
        const d2 = dist2[p];
        return d2 < roots.length ? roots[d2] : Math.sqrt(d2);
    };
    const ridge = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            if (!solid[p] || dist2[p] > r2) continue;
            const d = dist(p);
            let isRidge = true;
            for (let dy = -1; dy <= 1 && isRidge; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= h) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    if ((dx === 0 && dy === 0) || xx < 0 || xx >= w) continue;
                    const step = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
                    if (dist(yy * w + xx) - d >= 0.5 * step) {
                        isRidge = false;
                        break;
                    }
                }
            }
            if (isRidge) ridge[p] = 1;
        }
    }

    const label = new Uint8Array(n);
    const stack = new Int32Array(n);
    // Removed regions in the pass's own connectivity, and whether each touches the opened shape
    // in it. A transparent region that meets the opened outside only at a diagonal (the counter
    // of a pixel-font O) is a separate hole, not part of the outside's corner.
    const removedRegion = new Int32Array(n).fill(-1);
    const touches: number[] = [];
    forComponents(removedMask, w, n, conn8, label, stack, (members, count) => {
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
        for (let p = 0; p < n; p++) {
            if (!opened[p]) continue;
            forNeighbors(p, w, n, true, (q, cost) => {
                if (removed(q) && touches[removedRegion[q]] && cost < depth[q]) {
                    depth[q] = cost;
                    buckets[cost].push(q);
                }
            });
        }
        for (let d = 0; d <= limit; d++) {
            for (const p of buckets[d]) {
                if (depth[p] !== d) continue;
                forNeighbors(p, w, n, true, (q, cost) => {
                    const next = d + cost;
                    if (
                        next <= limit &&
                        removed(q) &&
                        removedRegion[q] === removedRegion[p] &&
                        next < depth[q]
                    ) {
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
    const part = new Int32Array(n).fill(-1);
    {
        let id = 0;
        forComponents(opened, w, n, conn8, label, stack, (members, count) => {
            for (let k = 0; k < count; k++) part[members[k]] = id;
            id++;
        });
    }
    const other = new Uint8Array(n);
    for (let p = 0; p < n; p++) other[p] = 1 - solid[p];
    const otherArea = new Int32Array(n);
    const otherId = new Int32Array(n).fill(-1);
    {
        let id = 0;
        forComponents(other, w, n, !conn8, label, stack, (members, count) => {
            for (let k = 0; k < count; k++) {
                otherArea[members[k]] = count;
                otherId[members[k]] = id;
            }
            id++;
        });
    }
    const largeArea = smallArea(r);
    const border = new Uint8Array(n);
    const queue = new Int32Array(n);
    const bridges = (members: Int32Array, count: number) => {
        let found = 0;
        let firstPart = -1;
        let twoParts = false;
        for (let k = 0; k < count; k++) {
            forNeighbors(members[k], w, n, conn8, (q) => {
                if (!opened[q]) return;
                if (firstPart < 0) firstPart = part[q];
                else if (part[q] !== firstPart) twoParts = true;
                if (!border[q]) {
                    border[q] = 1;
                    queue[found++] = q;
                }
            });
        }
        let arcs = 0;
        for (let i = 0; i < found && arcs < 2 && !twoParts; i++) {
            const s = queue[i];
            if (border[s] !== 1) continue;
            arcs++;
            const stackStart = found;
            let top = stackStart;
            queue[top++] = s;
            border[s] = 2;
            while (top > stackStart) {
                const p = queue[--top];
                forNeighbors(p, w, n, true, (q) => {
                    if (border[q] === 1) {
                        border[q] = 2;
                        queue[top++] = q;
                    }
                });
            }
        }
        for (let i = 0; i < found; i++) border[queue[i]] = 0;
        if (twoParts) return true;
        if (arcs < 2) return false;
        // Two or more large areas of the other side next to the region.
        let firstArea = -1;
        let twoAreas = false;
        for (let k = 0; k < count && !twoAreas; k++) {
            forNeighbors(members[k], w, n, true, (q) => {
                if (!other[q] || otherArea[q] < largeArea) return;
                if (firstArea < 0) firstArea = otherId[q];
                else if (otherId[q] !== firstArea) twoAreas = true;
            });
        }
        return twoAreas;
    };
    // Thin parts.
    const thin = new Uint8Array(n);
    forComponents(removedMask, w, n, conn8, label, stack, (members, count) => {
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
    const centered = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (ridge[p] && thin[p]) centered[p] = 1;
    {
        const openedRidge = new Uint8Array(n);
        for (let p = 0; p < n; p++) openedRidge[p] = ridge[p] & opened[p];
        forComponents(openedRidge, w, n, true, label, stack, (members, count) => {
            if (count < RIDGE_RUN) return;
            for (let k = 0; k < count; k++) centered[members[k]] = 1;
        });
    }
    // Every pixel inside one of those disks: min over their centers c of |p − c|² − ρ(c)² ≤ 0,
    // one weighted distance transform instead of drawing each disk.
    let any = false;
    for (let p = 0; p < n && !any; p++) any = centered[p] === 1;
    if (any) {
        const disk = new Float64Array(n).fill(Infinity);
        for (let p = 0; p < n; p++) {
            if (!centered[p]) continue;
            const rho = dist(p) - 0.5;
            disk[p] = -rho * rho;
        }
        const cover = lowerEnvelope2d(disk, w, h);
        for (let p = 0; p < n; p++) if (solid[p] && cover[p] <= 1e-9) keep[p] = 1;
    }

    // Repair thin parts whose disks left gaps. A piece of a few pixels cut off from the rest is
    // a speck of a trimmed end and goes. If a larger piece is cut off (from the opened shape, or
    // in a part apart from it, from the part's main piece), the disks missed a stretch of an
    // irregular part: keep the whole part as it is rather than erase or split it.
    {
        const seen = new Uint8Array(n);
        const touchesOpened = (p: number) => {
            let touches = false;
            forNeighbors(p, w, n, conn8, (q) => {
                if (opened[q]) touches = true;
            });
            return touches;
        };
        forComponents(thin, w, n, conn8, label, stack, (members, count) => {
            const pieces: { start: number; size: number; touches: boolean }[] = [];
            const order = queue;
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
    const region = new Int32Array(n).fill(-1);
    const regionOpened: number[] = [];
    forComponents(solid, w, n, conn8, label, stack, (members, count) => {
        let has = 0;
        for (let k = 0; k < count && !has; k++) has = opened[members[k]];
        for (let k = 0; k < count; k++) region[members[k]] = regionOpened.length;
        regionOpened.push(has);
    });
    const largest = new Int32Array(regionOpened.length);
    forComponents(keep, w, n, conn8, label, stack, (members, count) => {
        const id = region[members[0]];
        if (count > largest[id]) largest[id] = count;
    });
    forComponents(keep, w, n, conn8, label, stack, (members, count) => {
        const id = region[members[0]];
        if (regionOpened[id]) {
            for (let k = 0; k < count; k++) if (opened[members[k]]) return;
        } else if (count === largest[id] || count > SPECK_SIZE) {
            return;
        }
        for (let k = 0; k < count; k++) keep[members[k]] = 0;
    });
    return keep;
}

/**
 * The pieces of `mask` on the padded grid smaller than `area` that stay inside it. A transparent
 * piece that reaches the grid's edge joins the transparent padding: it is the outside, not a
 * pinhole. 8- or 4-connected.
 */
function smallPieces(mask: Uint8Array, W: number, H: number, conn8: boolean, area: number) {
    const N = W * H;
    const small = new Uint8Array(N);
    forComponents(mask, W, N, conn8, new Uint8Array(N), new Int32Array(N), (members, count) => {
        if (count >= area) return;
        for (let k = 0; k < count; k++) {
            const p = members[k];
            const x = p % W;
            if (x === 0 || x === W - 1 || p < W || p >= N - W) return;
        }
        for (let k = 0; k < count; k++) small[members[k]] = 1;
    });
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
    const pinhole = smallPieces(
        shape.map((v) => 1 - v),
        W,
        H,
        false,
        smallArea(r)
    );
    {
        const solid = new Uint8Array(N);
        const sites = new Uint8Array(N);
        for (let q = 0; q < N; q++) {
            solid[q] = shape[q] || pinhole[q] || (hole && hole[q]) ? 1 : 0;
            sites[q] = 1 - solid[q];
        }
        const edge = distanceTransform(sites, W, H).dist2;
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
        const speck = smallPieces(shape, W, H, true, smallArea(r));
        const solid = new Uint8Array(N);
        // A pinhole the outer pass opened up is part of the outside now.
        const enclosed = smallPieces(
            shape.map((v) => 1 - v),
            W,
            H,
            false,
            smallArea(r)
        );
        // Likewise, with holes left alone, a hole the outer pass opened up no longer blocks the
        // inner pass, though it is still never filled.
        const holeNow = hole ? holeMask(shape, W, H, P) : null;
        for (let q = 0; q < N; q++)
            solid[q] =
                (shape[q] && !speck[q]) ||
                (pinhole[q] && enclosed[q]) ||
                (hole && hole[q] && holeNow![q])
                    ? 0
                    : 1;
        const edge = distanceTransform(
            solid.map((v) => 1 - v),
            W,
            H
        ).dist2;
        // The nearest pixel of the shape inside the image, not a speck, whose color a filled
        // pixel copies.
        const sites = new Uint8Array(N);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) sites[at(x, y)] = shape[at(x, y)] & (1 - speck[at(x, y)]);
        const nearest = distanceTransform(sites, W, H, true).feature!;
        onProgress?.(0.6);
        const keep = roundedKeep(solid, edge, W, H, r, protectThin, false);
        onProgress?.(0.95);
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
                const f = nearest[q];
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

    // The passes can leave a new pinhole (pixels only the outer pass cleared, enclosed by the
    // shape), a new island (pixels only the inner pass filled), or a speck of a few pixels cut
    // off a larger piece of the shape (a sliver of a hole's wall). Revert the first two and
    // clear the speck.
    {
        const now = new Uint8Array(n);
        const empty = new Uint8Array(n);
        for (let p = 0; p < n; p++) {
            now[p] = data[p * 4 + 3] > 0 ? 1 : 0;
            empty[p] = 1 - now[p];
        }
        const was = (p: number) => original[at(p % w, (p - (p % w)) / w)] === 1;
        const label = new Uint8Array(n);
        const stack = new Int32Array(n);
        // A cleared area at the image border opens onto the outside, so it is no pinhole.
        forComponents(empty, w, n, false, label, stack, (members, count) => {
            for (let k = 0; k < count; k++) {
                const p = members[k];
                const x = p % w;
                const y = (p - x) / w;
                if (!was(p) || x === 0 || y === 0 || x === w - 1 || y === h - 1) return;
            }
            for (let k = 0; k < count; k++) {
                const i = members[k] * 4;
                data.set(source.subarray(i, i + 4), i);
            }
        });
        // The size of the original piece of the shape each pixel belonged to.
        const pieceSize = new Int32Array(n);
        const before = new Uint8Array(n);
        for (let p = 0; p < n; p++) before[p] = was(p) ? 1 : 0;
        forComponents(before, w, n, true, label, stack, (members, count) => {
            for (let k = 0; k < count; k++) pieceSize[members[k]] = count;
        });
        forComponents(now, w, n, true, label, stack, (members, count) => {
            let filled = true;
            let cutOff = count <= SPECK_SIZE;
            for (let k = 0; k < count; k++) {
                const p = members[k];
                if (was(p)) filled = false;
                if (!was(p) || pieceSize[p] <= count) cutOff = false;
            }
            if (!filled && !cutOff) return;
            for (let k = 0; k < count; k++) data.fill(0, members[k] * 4, members[k] * 4 + 4);
        });
    }

    // Count against the original shape: a pixel trimmed and then filled again is neither.
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const was = original[at(x, y)];
            const now = data[(y * w + x) * 4 + 3] > 0;
            if (was && !now) stats.removed++;
            else if (!was && now) stats.added++;
        }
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

export const ROUND_EDGES_PREFS_STORAGE_KEY = 'kromacut.ui.roundEdgesTool.v1';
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
    try {
        return parseRoundEdgesPrefs(localStorage.getItem(ROUND_EDGES_PREFS_STORAGE_KEY));
    } catch {
        return { ...DEFAULT_ROUND_EDGES_PREFS };
    }
}

export function saveRoundEdgesPrefs(prefs: RoundEdgesPrefs): void {
    try {
        localStorage.setItem(
            ROUND_EDGES_PREFS_STORAGE_KEY,
            JSON.stringify({
                radius: prefs.radius,
                fillInner: prefs.fillInner,
                holes: prefs.holes,
                protectThin: prefs.protectThin,
            })
        );
    } catch {
        // Storage unavailable; the tool keeps the settings for this session.
    }
}
