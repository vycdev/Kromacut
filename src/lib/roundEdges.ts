/**
 * Round edges: round the corners and jagged steps of the image's shape with a radius in pixels.
 *
 * The shape is every pixel with alpha > 0; its edge is where such a pixel meets a fully
 * transparent one. The image border is not an edge, so a shape that runs off the canvas keeps
 * its straight cut there.
 *
 * - Outer corners: a morphological opening with a disk of the radius. Shape pixels that no disk
 *   of the radius inside the shape covers become transparent.
 * - Inner corners (optional): the same opening applied to the transparent area, so transparent
 *   pixels that no transparent disk covers are filled. A filled pixel copies the nearest shape
 *   pixel (all four channels), so no new colors appear.
 * - Thin parts (optional protection): a plain opening erases every part narrower than about
 *   twice the radius. Protected, such a part keeps its width and its ends round with its own
 *   half-width, like a CSS border radius that shrinks to fit a small box. The same protection
 *   keeps narrow gaps and small holes open when inner corners are filled.
 * - Holes (optional): transparent areas that do not touch the image border. When holes are left
 *   alone, no pixel next to a hole changes.
 *
 * The inner pass runs on the result of the outer pass (an opening, then a closing), so the two
 * never disagree about the same corner. The work is a few exact Euclidean distance transforms (Felzenszwalb–Huttenlocher), linear in the pixel count, plus a
 * disk per ridge pixel of a thin part. Pure and deterministic: no randomness, and every tie
 * resolves by scan order.
 */

export interface RoundEdgesOptions {
    /** Corner radius in pixels, 0..ROUND_EDGES_MAX_RADIUS. 0 changes nothing. */
    radius: number;
    /** Also fill inner (concave) corners with the nearest shape color. */
    fillInner?: boolean;
    /** Also round the outlines of holes (transparent areas that do not touch the border). */
    holes?: boolean;
    /** Keep parts thinner than the radius and round them with their own half-width. */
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

/**
 * The pixels of `solid` that survive rounding with radius r: covered by a disk of radius r that
 * lies inside `solid`, or (with thin parts protected) by the disk centered on a ridge pixel of a
 * part thinner than the radius. `edge` is the distance transform to the non-solid pixels.
 */
function roundedKeep(
    solid: Uint8Array,
    edge: { dist2: Int32Array },
    width: number,
    height: number,
    r: number,
    protectThin: boolean
): Uint8Array {
    const w = width;
    const h = height;
    const n = w * h;
    const r2 = r * r;
    const { dist2 } = edge;
    // Erosion: centers whose whole disk is solid.
    const center = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (solid[p] && dist2[p] > r2) center[p] = 1;
    // Dilation of the centers by the same disk.
    const reach = distanceTransform(center, w, h).dist2;
    const keep = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (solid[p] && reach[p] <= r2) keep[p] = 1;
    if (!protectThin) return keep;
    // What the opening removes is either a corner chip, which lies within about 0.41·r of what
    // it keeps (√2·r − r at a square corner), or a part too thin for the disk. A connected
    // removed region that reaches deeper than r/2 + 1 from the kept shape, measured inside the
    // shape, is a thin part: its pixels near the kept shape stay, so the joint is not notched,
    // and its deeper pixels stay where the part's own disk covers them (below).
    // Depth is a 3-4 chamfer distance (thirds of a pixel), only needed up to the chip limit.
    const limit = Math.ceil(3 * (0.5 * r + 1));
    // Depths past the limit stay at 255; the limit is at most 3·(64/2 + 1) = 99.
    const depth = new Uint8Array(n).fill(255);
    const buckets: number[][] = Array.from({ length: limit + 1 }, () => []);
    const removed = (q: number) => solid[q] && !keep[q];
    const neighbors = (p: number, visit: (q: number, cost: number) => void) => {
        const x = p % w;
        for (let dy = -1; dy <= 1; dy++) {
            const row = p + dy * w;
            if (row < 0 || row >= n) continue;
            for (let dx = -1; dx <= 1; dx++) {
                if ((dx === 0 && dy === 0) || x + dx < 0 || x + dx >= w) continue;
                visit(row + dx, dx !== 0 && dy !== 0 ? 4 : 3);
            }
        }
    };
    for (let p = 0; p < n; p++) {
        if (!keep[p]) continue;
        neighbors(p, (q, cost) => {
            if (removed(q) && cost < depth[q]) {
                depth[q] = cost;
                buckets[cost].push(q);
            }
        });
    }
    for (let d = 0; d <= limit; d++) {
        for (const p of buckets[d]) {
            if (depth[p] !== d) continue;
            neighbors(p, (q, cost) => {
                const next = d + cost;
                if (next <= limit && removed(q) && next < depth[q]) {
                    depth[q] = next;
                    buckets[next].push(q);
                }
            });
        }
        buckets[d] = [];
    }
    const label = new Uint8Array(n);
    const stack: number[] = [];
    const members: number[] = [];
    for (let s = 0; s < n; s++) {
        if (!removed(s) || label[s]) continue;
        label[s] = 1;
        stack.push(s);
        members.length = 0;
        let thin = false;
        while (stack.length) {
            const p = stack.pop()!;
            members.push(p);
            if (depth[p] > limit) thin = true;
            neighbors(p, (q) => {
                if (removed(q) && !label[q]) {
                    label[q] = 1;
                    stack.push(q);
                }
            });
        }
        if (!thin) continue;
        for (const p of members) if (depth[p] <= limit) label[p] = 2;
    }
    for (let p = 0; p < n; p++) if (label[p] === 2) keep[p] = 1;
    const disk = new Float64Array(n).fill(Infinity);
    let any = false;
    // Ridge pixels of thin parts: the distance to the edge grows by less than half a pixel per
    // pixel towards every neighbor. A square corner grows by 1/√2 along its diagonal, so it is
    // not a ridge and still rounds with the full radius.
    // Ridge candidates are within r of the edge and their neighbors within r + 2, so a table of
    // square roots covers nearly every lookup.
    const roots = Float64Array.from({ length: (r + 2) * (r + 2) + 1 }, (_, k) => Math.sqrt(k));
    const dist = (p: number) => {
        if (!solid[p]) return 0;
        const d2 = dist2[p];
        return d2 < roots.length ? roots[d2] : Math.sqrt(d2);
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            if (!solid[p] || center[p]) continue;
            const d = dist(p);
            let ridge = true;
            for (let dy = -1; dy <= 1 && ridge; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= h) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    if ((dx === 0 && dy === 0) || xx < 0 || xx >= w) continue;
                    const step = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
                    if (dist(yy * w + xx) - d >= 0.5 * step) {
                        ridge = false;
                        break;
                    }
                }
            }
            if (!ridge) continue;
            // The part's own disk has radius D − ½, the half-width measured between pixel
            // centers, so the end of a thin part rounds instead of staying square.
            const rho = d - 0.5;
            disk[p] = -rho * rho;
            any = true;
        }
    }
    // Every pixel inside some ridge disk: min over ridge pixels c of |p − c|² − ρ(c)² ≤ 0, one
    // weighted distance transform instead of drawing each disk.
    if (any) {
        const cover = lowerEnvelope2d(disk, w, h);
        for (let p = 0; p < n; p++) if (solid[p] && cover[p] <= 1e-9) keep[p] = 1;
    }
    return keep;
}

/** The pixels of `mask` that lie inside the image, as distance-transform sites. */
function sitesOf(mask: Uint8Array, inImage: (q: number) => boolean): Uint8Array {
    const sites = new Uint8Array(mask.length);
    for (let q = 0; q < mask.length; q++) if (mask[q] && inImage(q)) sites[q] = 1;
    return sites;
}

/**
 * Transparent pixels (4-connected) that reach the image border are outside; the rest are holes.
 * Works on the padded grid: the empty padding ring seeds the fill.
 */
function outsideMask(
    solidShape: Uint8Array,
    solidEmpty: Uint8Array,
    W: number,
    H: number,
    P: number
): Uint8Array {
    const outside = new Uint8Array(W * H);
    const stack: number[] = [];
    // In-image transparent pixels; the padding counts as both shape and empty.
    const open = (q: number) => solidEmpty[q] && !solidShape[q];
    const seed = (q: number) => {
        if (!outside[q] && open(q)) {
            outside[q] = 1;
            stack.push(q);
        }
    };
    // Seed from the outermost ring of image pixels.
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
    return outside;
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
    if (r === 0 || n === 0) {
        onProgress?.(1);
        return stats;
    }
    // Work on a copy padded by r + 1 on every side. The image border is not an edge, so in
    // each pass the padding continues the side being rounded and disks may sit partly outside.
    const P = r + 1;
    const W = w + 2 * P;
    const H = h + 2 * P;
    const N = W * H;
    const at = (x: number, y: number) => (y + P) * W + x + P;
    const shape = new Uint8Array(N);
    let shapeCount = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 0) {
                shape[at(x, y)] = 1;
                shapeCount++;
            }
        }
    }
    // A blank or fully opaque image has no edge.
    if (shapeCount === 0 || shapeCount === n) {
        onProgress?.(1);
        return stats;
    }
    const inImage = (q: number) => {
        const x = q % W;
        const y = (q - x) / W;
        return x >= P && y >= P && x < P + w && y < P + h;
    };
    // Shape pass: the padding is shape. Empty pass: the padding is empty.
    const solidShape = new Uint8Array(N);
    const solidEmpty = new Uint8Array(N);
    for (let q = 0; q < N; q++) {
        const inside = inImage(q);
        solidShape[q] = !inside || shape[q] ? 1 : 0;
        solidEmpty[q] = !inside || !shape[q] ? 1 : 0;
    }
    const original = shape.slice();
    onProgress?.(0.05);

    // Outer corners: open the shape. Removed pixels become transparent black.
    {
        const outside = holes ? null : outsideMask(solidShape, solidEmpty, W, H, P);
        const toEmpty = distanceTransform(sitesOf(solidEmpty, inImage), W, H, !!outside);
        onProgress?.(0.2);
        const keep = roundedKeep(solidShape, toEmpty, W, H, r, protectThin);
        onProgress?.(fillInner ? 0.45 : 0.95);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const q = at(x, y);
                if (!shape[q] || keep[q]) continue;
                // With holes left alone, a pixel nearest to a hole stays.
                if (outside && !outside[toEmpty.feature![q]]) continue;
                shape[q] = solidShape[q] = 0;
                solidEmpty[q] = 1;
                const i = (y * w + x) * 4;
                data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
            }
        }
    }

    // Inner corners: open the transparent area of the opened shape, and fill what it loses with
    // a copy of the nearest remaining shape pixel. Run after the outer pass, not side by side
    // with it, so a trimmed corner and a filled one never leave a 1-pixel sliver between them.
    if (fillInner) {
        const outside = holes ? null : outsideMask(solidShape, solidEmpty, W, H, P);
        const nearest = distanceTransform(sitesOf(solidShape, inImage), W, H, true);
        onProgress?.(0.6);
        const keep = roundedKeep(solidEmpty, nearest, W, H, r, protectThin);
        onProgress?.(0.95);
        const feature = nearest.feature!;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const q = at(x, y);
                if (shape[q] || keep[q]) continue;
                if (outside && !outside[q]) continue;
                const f = feature[q];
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
