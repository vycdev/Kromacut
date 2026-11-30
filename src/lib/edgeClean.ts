/**
 * Clean edges: snap blur and anti-aliasing tones of an already reduced image to the region or
 * line they belong to, so outlines become one continuous tone.
 *
 * It runs on the current reduced colors, after quantization. Dedither is a different, separate
 * pass before quantization. The result is deterministic: every pixel decides from the unmodified
 * input, and every tie resolves by color order (first appearance in the image).
 *
 * 0. Near-duplicate colors (ΔE76 < 5) fold into the more common one. Quantizers often split one
 *    noisy flat area into two or three nearly equal colors, which would leave no interior pixels.
 * 1. A pixel is solid when it touches (3×3) an interior pixel of its own color (all 8 neighbors
 *    share it) and that color is a core color with enough interior pixels overall. Blend bands
 *    are not solid, even when the blend happens to equal a real region color elsewhere.
 * 2. For every other pixel, walk up to `radius` pixels both ways along 4 directions until a solid
 *    pixel is hit on each side, and keep the narrowest cross-section.
 *    - Different flanks A|B: an edge band. Project the pixel onto A→B in Lab and snap to the
 *      nearer side, so the edge lands where the sharp edge was.
 *    - The same flank A on both sides: a line inside A. Pixels at least half as far from A as the
 *      cross-section's most distinct pixel become the line color; the rest become A.
 * 3. Colors that are often the most distinct pixel of a cross-section become line colors, so a
 *    blurred line resolves to one or two tones instead of a ramp.
 *    A line pixel takes the kept color that best explains its most distinct pixel as a dilution
 *    over the flank. If that color is farther than `lineFitMaxDeltaE` from the pixel, it takes
 *    the nearest kept line color on the same side of every flank instead (lighter or darker, by
 *    L*), or the nearest kept color when there is none. The prototype had no such check; on the 64-color
 *    scene from the Ward-based Auto (#252) it turned faint grey strands into the blue-grey of a
 *    nearby region.
 *
 * Only fully opaque pixels take part. Transparent and semi-transparent pixels are left as they
 * are and stop the cross-section walk like the image border does.
 */

export interface EdgeCleanOptions {
    /** Cross-section half-width in pixels. */
    radius?: number;
    /** A core color needs at least this share of its pixels to be interior. */
    coreInteriorRatio?: number;
    /** …and at least this many interior pixels. */
    coreMinInterior?: number;
    /** A line color is the most distinct pixel of at least this share of all pixels. */
    lineMinShare?: number;
    /** ΔE76 from the flank for a cross-section to count as a line. */
    minLineContrast?: number;
    /** Colors closer than this ΔE76 fold into the more common one first. */
    duplicateDeltaE?: number;
    /** A line color within this ΔE76 of an already kept line color is dropped. */
    lineMergeDeltaE?: number;
    /**
     * A line tone takes the kept color that best explains it as a dilution over its flank only
     * when that color is also within this ΔE76 of the line's most distinct pixel. Otherwise it
     * takes the nearest kept line color that is lighter than every flank when the strand is, or
     * darker when the strand is; with none, the nearest kept color, which may be a region color.
     * This keeps faint strands from taking an unrelated region color such as a blue-grey hair
     * shadow in most cases.
     */
    lineFitMaxDeltaE?: number;
}

export const EDGE_CLEAN_DEFAULTS: Required<EdgeCleanOptions> = {
    radius: 4,
    coreInteriorRatio: 0.12,
    coreMinInterior: 9,
    lineMinShare: 0.0004,
    minLineContrast: 8,
    duplicateDeltaE: 5,
    lineMergeDeltaE: 12,
    lineFitMaxDeltaE: 16,
};

/**
 * Clean edges and Merge small colors work on reduced images. More distinct opaque colors than
 * this means the image has not been reduced yet.
 */
export const COLOR_CLEANUP_MAX_COLORS = 256;

/** Palette-indexed view of the fully opaque pixels of an RGBA image. */
export interface IndexedImage {
    width: number;
    height: number;
    /** 0xRRGGBB per color, in order of first appearance (row-major). */
    palette: number[];
    /** Palette index per pixel, or -1 for a pixel that is not fully opaque. */
    idx: Int32Array;
}

export function indexOpaquePixels(
    data: Uint8ClampedArray,
    width: number,
    height: number
): IndexedImage {
    const n = width * height;
    const idx = new Int32Array(n);
    const palette: number[] = [];
    const lookup = new Map<number, number>();
    for (let p = 0, i = 0; p < n; p++, i += 4) {
        if (data[i + 3] !== 255) {
            idx[p] = -1;
            continue;
        }
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        let v = lookup.get(key);
        if (v === undefined) {
            v = palette.length;
            palette.push(key);
            lookup.set(key, v);
        }
        idx[p] = v;
    }
    return { width, height, palette, idx };
}

/** Number of distinct fully opaque colors, stopping early once it passes `limit`. */
export function countOpaqueColors(data: Uint8ClampedArray, limit = Infinity): number {
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) continue;
        seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (seen.size > limit) break;
    }
    return seen.size;
}

const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
    const u = i / 255;
    return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
});
const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** CIE Lab (D65) of a 0xRRGGBB color, as [L, a, b]. */
export function labOf(rgb: number): [number, number, number] {
    const r = SRGB_TO_LINEAR[(rgb >> 16) & 255];
    const g = SRGB_TO_LINEAR[(rgb >> 8) & 255];
    const b = SRGB_TO_LINEAR[rgb & 255];
    const fx = labF((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047);
    const fy = labF(r * 0.2126729 + g * 0.7151522 + b * 0.072175);
    const fz = labF((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Lab triplets for a palette, flattened: [L0, a0, b0, L1, …]. */
export function paletteLab(palette: readonly number[]): Float64Array {
    const lab = new Float64Array(palette.length * 3);
    for (let c = 0; c < palette.length; c++) lab.set(labOf(palette[c]), c * 3);
    return lab;
}

// [dx, dy, step length]
const DIRS: readonly (readonly [number, number, number])[] = [
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
];

export interface EdgeAnalysis {
    /** Output palette index per pixel (-1 where the input pixel was not fully opaque). */
    out: Int32Array;
    /** Pixels per color in the input, before duplicates fold. */
    count: Int32Array;
    /** Pixels resolved as part of a line, per (folded) input color. */
    lineN: Int32Array;
    /** Pixels snapped across an edge band, per (folded) input color. */
    blendN: Int32Array;
    /** Region colors: core colors with enough interior pixels. */
    regionColors: number;
    /** Line colors kept alongside the region colors. */
    lineColors: number;
    /** Opaque pixels whose color changed. */
    changedPixels: number;
    /** The color each input color folds into as a near-duplicate (itself when it does not). */
    foldedInto: Int32Array;
}

/** Progress is reported as a 0..1 fraction of the analysis. */
export type EdgeProgress = (fraction: number) => void;

/**
 * The B1 analysis and resolution on an indexed image. Pure and deterministic.
 * `onProgress` is called every few rows of the two heavy passes.
 */
export function analyzeEdges(
    image: IndexedImage,
    options: EdgeCleanOptions = {},
    onProgress?: EdgeProgress
): EdgeAnalysis {
    // An option passed as undefined keeps its default.
    const o = { ...EDGE_CLEAN_DEFAULTS };
    for (const [name, value] of Object.entries(options) as [keyof EdgeCleanOptions, number][])
        if (value !== undefined) o[name] = value;
    const R = o.radius;
    // Distances are stored per pixel in bytes.
    if (!Number.isInteger(R) || R < 1 || R > 255)
        throw new RangeError(`Clean edges radius must be an integer from 1 to 255 (got ${R})`);
    const { width: w, height: h, palette } = image;
    const N = w * h;
    const P = palette.length;
    if (P > 4095) throw new Error(`Clean edges needs a reduced image (got ${P} colors)`);
    const lab = paletteLab(palette);
    const dE = (a: number, b: number) =>
        Math.hypot(
            lab[a * 3] - lab[b * 3],
            lab[a * 3 + 1] - lab[b * 3 + 1],
            lab[a * 3 + 2] - lab[b * 3 + 2]
        );
    const progressEvery = Math.max(1, Math.floor(65536 / Math.max(1, w)));
    const report = (pass: number, y: number) => {
        if (onProgress && y % progressEvery === 0) onProgress((pass + y / h) / 2);
    };

    const count = new Int32Array(P);
    for (let p = 0; p < N; p++) if (image.idx[p] >= 0) count[image.idx[p]]++;

    // 0. Fold near-duplicates into the more common color.
    let idx = image.idx;
    const foldedInto = Int32Array.from({ length: P }, (_, i) => i);
    {
        const order = Array.from({ length: P }, (_, i) => i).sort(
            (a, b) => count[b] - count[a] || a - b
        );
        const rep = new Int32Array(P).fill(-1);
        let folded = false;
        for (const c of order) {
            if (rep[c] >= 0) continue;
            rep[c] = c;
            for (const d of order) {
                if (rep[d] < 0 && dE(c, d) < o.duplicateDeltaE) {
                    rep[d] = c;
                    folded = true;
                }
            }
        }
        if (folded) idx = idx.map((v) => (v < 0 ? v : rep[v]));
        foldedInto.set(rep);
    }

    // 1. Interior pixels, core colors and solid pixels.
    const foldedCount = new Int32Array(P);
    const interiorN = new Int32Array(P);
    const interior = new Uint8Array(N);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const c = idx[p];
            if (c < 0) continue;
            foldedCount[c]++;
            if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue;
            if (
                idx[p - 1] === c &&
                idx[p + 1] === c &&
                idx[p - w] === c &&
                idx[p + w] === c &&
                idx[p - w - 1] === c &&
                idx[p - w + 1] === c &&
                idx[p + w - 1] === c &&
                idx[p + w + 1] === c
            ) {
                interior[p] = 1;
                interiorN[c]++;
            }
        }
    }
    const core = new Uint8Array(P);
    for (let c = 0; c < P; c++) {
        if (
            interiorN[c] >= o.coreMinInterior &&
            interiorN[c] >= o.coreInteriorRatio * foldedCount[c]
        )
            core[c] = 1;
    }
    const solid = new Uint8Array(N);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const c = idx[p];
            if (c < 0 || !core[c]) continue;
            if (interior[p]) {
                solid[p] = 1;
                continue;
            }
            search: for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    const q = yy * w + xx;
                    if (interior[q] && idx[q] === c) {
                        solid[p] = 1;
                        break search;
                    }
                }
            }
        }
    }

    // Narrowest cross-section through a non-solid pixel, stored per pixel.
    const secDir = new Int8Array(N).fill(-1);
    const secA = new Int16Array(N);
    const secB = new Int16Array(N);
    const secDa = new Uint8Array(N);
    const secDb = new Uint8Array(N);
    const findSection = (x: number, y: number, p: number) => {
        let bestSpan = Infinity;
        for (let di = 0; di < 4; di++) {
            const [dx, dy, len] = DIRS[di];
            let a = -1;
            let da = 0;
            let b = -1;
            let db = 0;
            for (let s = 1; s <= R; s++) {
                const xx = x - dx * s;
                const yy = y - dy * s;
                if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
                const q = yy * w + xx;
                if (idx[q] < 0) break;
                if (solid[q]) {
                    a = idx[q];
                    da = s;
                    break;
                }
            }
            if (a < 0) continue;
            for (let s = 1; s <= R; s++) {
                const xx = x + dx * s;
                const yy = y + dy * s;
                if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
                const q = yy * w + xx;
                if (idx[q] < 0) break;
                if (solid[q]) {
                    b = idx[q];
                    db = s;
                    break;
                }
            }
            if (b < 0) continue;
            const span = (da + db) * len;
            if (span < bestSpan) {
                bestSpan = span;
                secDir[p] = di;
                secA[p] = a;
                secB[p] = b;
                secDa[p] = da;
                secDb[p] = db;
            }
        }
    };

    // Blend geometry in Lab: t along A→B (clamped) and the distance from that segment.
    // With A === B the segment is a point, so the distance is plain ΔE from the flank.
    let segT = 0;
    const segDist = (c: number, a: number, b: number) => {
        const a0 = lab[a * 3];
        const a1 = lab[a * 3 + 1];
        const a2 = lab[a * 3 + 2];
        const ab0 = lab[b * 3] - a0;
        const ab1 = lab[b * 3 + 1] - a1;
        const ab2 = lab[b * 3 + 2] - a2;
        const c0 = lab[c * 3] - a0;
        const c1 = lab[c * 3 + 1] - a1;
        const c2 = lab[c * 3 + 2] - a2;
        const L2 = ab0 * ab0 + ab1 * ab1 + ab2 * ab2;
        let t = L2 ? (c0 * ab0 + c1 * ab1 + c2 * ab2) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        segT = t;
        return Math.hypot(c0 - t * ab0, c1 - t * ab1, c2 - t * ab2);
    };
    // The most distinct pixel of a cross-section: farthest from the A–B blend segment.
    let extremeColor = 0;
    const extremeDist = (x: number, y: number, p: number) => {
        const [dx, dy] = DIRS[secDir[p]];
        const a = secA[p];
        const b = secB[p];
        let e = idx[p];
        let eD = segDist(e, a, b);
        for (let s = -secDa[p] + 1; s <= secDb[p] - 1; s++) {
            const c = idx[(y + dy * s) * w + x + dx * s];
            const v = segDist(c, a, b);
            if (v > eD) {
                eD = v;
                e = c;
            }
        }
        extremeColor = e;
        return eD;
    };

    // 2a. Line colors: colors that are often the most distinct pixel of a cross-section.
    const extremeHits = new Int32Array(P);
    for (let y = 0; y < h; y++) {
        report(0, y);
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            if (solid[p] || idx[p] < 0) continue;
            findSection(x, y, p);
            if (secDir[p] < 0) continue;
            const eD = extremeDist(x, y, p);
            if (eD >= o.minLineContrast && extremeColor === idx[p]) extremeHits[extremeColor]++;
        }
    }
    // Keep the core colors, then line colors from most to least used, dropping one within
    // lineMergeDeltaE of a line color already kept (a ramp of similar dark tones becomes one ink).
    const cand = new Uint8Array(P);
    const candList: number[] = [];
    for (let c = 0; c < P; c++) {
        if (core[c]) {
            cand[c] = 1;
            candList.push(c);
        }
    }
    const lines: number[] = [];
    for (let c = 0; c < P; c++) if (!core[c] && extremeHits[c] >= o.lineMinShare * N) lines.push(c);
    lines.sort((a, b) => extremeHits[b] - extremeHits[a] || a - b);
    for (const c of lines) {
        if (candList.some((k) => !core[k] && dE(c, k) < o.lineMergeDeltaE)) continue;
        cand[c] = 1;
        candList.push(c);
    }

    // Which kept color best explains e as that color diluted over one of the flanks.
    const lineMemo = new Map<number, number>();
    const lineColor = (fa: number, fb: number, e: number) => {
        const key = (fa * 4096 + fb) * 4096 + e;
        const memo = lineMemo.get(key);
        if (memo !== undefined) return memo;
        let v: number;
        if (cand[e] && e !== fa && e !== fb) {
            v = e;
        } else {
            let best = -1;
            let bestR = Infinity;
            let nearest = -1;
            let nearestD = Infinity;
            const e0 = lab[e * 3];
            const e1 = lab[e * 3 + 1];
            const e2 = lab[e * 3 + 2];
            for (const b of candList) {
                if (b === fa || b === fb) continue;
                const b0 = lab[b * 3];
                const b1 = lab[b * 3 + 1];
                const b2 = lab[b * 3 + 2];
                for (let k = 0; k < (fa === fb ? 1 : 2); k++) {
                    const f = k === 0 ? fa : fb;
                    const ab0 = b0 - lab[f * 3];
                    const ab1 = b1 - lab[f * 3 + 1];
                    const ab2 = b2 - lab[f * 3 + 2];
                    const L2 = ab0 ** 2 + ab1 ** 2 + ab2 ** 2 || 1;
                    const ae0 = e0 - lab[f * 3];
                    const ae1 = e1 - lab[f * 3 + 1];
                    const ae2 = e2 - lab[f * 3 + 2];
                    const t = (ae0 * ab0 + ae1 * ab1 + ae2 * ab2) / L2;
                    const res = Math.hypot(ae0 - t * ab0, ae1 - t * ab1, ae2 - t * ab2);
                    if (t >= 0.45 && t <= 1.35 && res < bestR) {
                        bestR = res;
                        best = b;
                    }
                }
                const d = dE(e, b);
                if (d < nearestD) {
                    nearestD = d;
                    nearest = b;
                }
            }
            if (best < 0 || bestR >= 14) {
                v = nearest;
            } else if (dE(e, best) <= o.lineFitMaxDeltaE) {
                v = best;
            } else {
                // The fit is too far from the strand's own tone: take the nearest kept line color
                // that is lighter than every flank when the strand is, or darker than every flank
                // when the strand is (a light highlight stays light, a dark strand stays dark).
                const sameSide = (b: number) => {
                    for (const f of fa === fb ? [fa] : [fa, fb]) {
                        const strand = lab[e * 3] - lab[f * 3];
                        const line = lab[b * 3] - lab[f * 3];
                        if (strand * line <= 0) return false;
                    }
                    return true;
                };
                let lineNearest = -1;
                let lineNearestD = Infinity;
                for (const b of candList) {
                    if (core[b] || b === fa || b === fb || !sameSide(b)) continue;
                    const d = dE(e, b);
                    if (d < lineNearestD) {
                        lineNearestD = d;
                        lineNearest = b;
                    }
                }
                v = lineNearest >= 0 ? lineNearest : nearest;
            }
        }
        lineMemo.set(key, v);
        return v;
    };

    // 2b. Resolve every non-solid pixel from the unmodified input.
    const out = new Int32Array(idx);
    const lineN = new Int32Array(P);
    const blendN = new Int32Array(P);
    for (let y = 0; y < h; y++) {
        report(1, y);
        for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const c = idx[p];
            if (c < 0 || solid[p]) continue;
            let r: number;
            if (secDir[p] < 0) {
                if (cand[c]) continue; // a kept color with no flanks (inside a wide line) stays
                let best = -1;
                let bd = Infinity;
                for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) {
                    for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
                        const q = idx[yy * w + xx];
                        if (q < 0 || !cand[q]) continue;
                        const d = dE(c, q);
                        if (d < bd) {
                            bd = d;
                            best = q;
                        }
                    }
                }
                if (best < 0) {
                    for (const q of candList) {
                        const d = dE(c, q);
                        if (d < bd) {
                            bd = d;
                            best = q;
                        }
                    }
                }
                // No region or line color anywhere (a tiny image): leave the pixel alone.
                r = best < 0 ? c : best;
            } else {
                const a = secA[p];
                const b = secB[p];
                const f = segDist(c, a, b);
                const t = segT;
                const eD = extremeDist(x, y, p);
                if (eD >= o.minLineContrast && f >= 0.5 * eD) {
                    r = lineColor(a, b, extremeColor);
                    // No region or line color can explain the line: leave the pixel alone.
                    if (r < 0) r = c;
                    lineN[c]++;
                } else {
                    r = t < 0.5 ? a : b;
                    if (a !== b) blendN[c]++;
                }
            }
            out[p] = r;
        }
    }
    let changedPixels = 0;
    for (let p = 0; p < N; p++) if (out[p] !== image.idx[p]) changedPixels++;
    let regionColors = 0;
    for (let c = 0; c < P; c++) regionColors += core[c];
    onProgress?.(1);
    return {
        out,
        count,
        lineN,
        blendN,
        regionColors,
        lineColors: candList.length - regionColors,
        changedPixels,
        foldedInto,
    };
}

export interface EdgeCleanStats {
    colorsBefore: number;
    colorsAfter: number;
    regionColors: number;
    lineColors: number;
    changedPixels: number;
}

/**
 * Clean edges on RGBA pixels, in place. Only fully opaque pixels change.
 * Returns the color counts (fully opaque colors only) for the UI.
 */
export function cleanEdges(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: EdgeCleanOptions = {},
    onProgress?: EdgeProgress
): EdgeCleanStats {
    const image = indexOpaquePixels(data, width, height);
    const analysis = analyzeEdges(image, options, onProgress);
    const used = new Uint8Array(image.palette.length);
    const { out } = analysis;
    for (let p = 0, i = 0; p < out.length; p++, i += 4) {
        const c = out[p];
        if (c < 0) continue;
        used[c] = 1;
        if (c === image.idx[p]) continue;
        const rgb = image.palette[c];
        data[i] = (rgb >> 16) & 255;
        data[i + 1] = (rgb >> 8) & 255;
        data[i + 2] = rgb & 255;
    }
    let colorsAfter = 0;
    for (const u of used) colorsAfter += u;
    return {
        colorsBefore: image.palette.length,
        colorsAfter,
        regionColors: analysis.regionColors,
        lineColors: analysis.lineColors,
        changedPixels: analysis.changedPixels,
    };
}
