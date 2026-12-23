/**
 * Merge small colors: merge every color under a share of the image into its nearest remaining
 * color in Lab, smallest first.
 *
 * - With Keep thin lines on, colors that the Clean edges analysis resolves as lines are kept even
 *   when they are small, so outlines survive.
 * - A small color with nothing close (ΔE76 over 20, such as a small blue eye) is kept. The guard
 *   covers every color a merged group carries, so a chain of merges never moves a pixel more
 *   than ΔE 20 from its original color.
 * - A merged color takes its target's exact color; no averaged colors appear.
 *
 * Deterministic: ties resolve by color order (first appearance in the image). Only fully opaque
 * pixels take part; transparent and semi-transparent pixels are left as they are.
 */

import {
    analyzeEdges,
    indexOpaquePixels,
    paletteLab,
    type EdgeProgress,
    type IndexedImage,
} from './edgeClean.ts';

const MERGE_SMALL_COLORS_MAX_DELTA_E = 20;

/** One fully opaque image color, with what the merge needs to know about it. */
export interface MergeColorStat {
    /** 0xRRGGBB */
    rgb: number;
    count: number;
    /** Resolved as a thin line by the Clean edges analysis. */
    line: boolean;
    /**
     * The line color this color is a near-duplicate of (ΔE < 5, folded into it by the analysis),
     * or -1. With Keep thin lines on, it merges only into that line color, so a line drawn in
     * the near-duplicate shade cannot drift away through other small colors.
     */
    lineOf: number;
}

export interface MergeColorStats {
    /** In order of first appearance. */
    colors: MergeColorStat[];
    /** All fully opaque pixels. */
    opaquePixels: number;
}

/**
 * Per-color pixel counts and line flags. A color counts as a line when at least 30% of its pixels
 * (and at least 20) resolve as part of a line. Without `analysis`, no color does.
 */
export function describeColors(
    palette: ArrayLike<number>,
    count: ArrayLike<number>,
    analysis: { lineN: ArrayLike<number>; foldedInto: ArrayLike<number> } | null
): MergeColorStats {
    // Line pixels are counted on the folded palette, as in the approved prototype: a near-duplicate
    // (ΔE < 5) of a line color is not itself protected and merges into that line color.
    const line = (c: number) =>
        analysis ? analysis.lineN[c] >= 0.3 * count[c] && analysis.lineN[c] >= 20 : false;
    let opaquePixels = 0;
    const colors = Array.from(palette, (rgb, c) => {
        opaquePixels += count[c];
        const into = analysis ? analysis.foldedInto[c] : c;
        return {
            rgb,
            count: count[c],
            line: line(c),
            lineOf: into !== c && line(into) ? into : -1,
        };
    });
    return { colors, opaquePixels };
}

/** `describeColors` for an indexed image. `detectLines: false` skips the edge analysis. */
function mergeColorStatsFromIndexed(
    image: IndexedImage,
    detectLines: boolean,
    onProgress?: EdgeProgress
): MergeColorStats {
    const P = image.palette.length;
    const count = new Int32Array(P);
    for (const v of image.idx) if (v >= 0) count[v]++;
    const analysis = detectLines && P > 0 ? analyzeEdges(image, {}, onProgress) : null;
    return describeColors(image.palette, count, analysis);
}

export function mergeColorStats(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    detectLines: boolean,
    onProgress?: EdgeProgress
): MergeColorStats {
    return mergeColorStatsFromIndexed(
        indexOpaquePixels(data, width, height),
        detectLines,
        onProgress
    );
}

export interface MergeSmallColorsOptions {
    /** Colors under this percentage of the opaque pixels merge. */
    thresholdPercent: number;
    keepThinLines: boolean;
    maxDeltaE?: number;
}

export interface MergeSmallColorsPlan {
    /** Target color index for every color; equal to its own index when it stays. */
    target: Int32Array;
    /** Colors under the threshold before merging. */
    under: number;
    /** Colors merged away. */
    merged: number;
    /** Opaque colors left. */
    colorsAfter: number;
    /**
     * Small colors kept because no remaining color is within maxDeltaE of every color they
     * carry (nothing similar exists, or a merge would move an earlier merged color too far).
     */
    keptDistinct: number;
    /** Small colors kept as thin lines. */
    keptLines: number;
    /** Small colors kept because they took in smaller colors and grew past the threshold. */
    keptGrown: number;
}

export function planMergeSmallColors(
    stats: MergeColorStats,
    options: MergeSmallColorsOptions
): MergeSmallColorsPlan {
    const { colors, opaquePixels } = stats;
    const P = colors.length;
    const maxDeltaE = options.maxDeltaE ?? MERGE_SMALL_COLORS_MAX_DELTA_E;
    // Compare each share with the typed percentage directly, so a color exactly at the
    // threshold is not under it.
    const threshold = Math.max(0, options.thresholdPercent);
    const isUnder = (pixels: number) => (pixels * 100) / opaquePixels < threshold;
    const lab = paletteLab(colors.map((c) => c.rgb));
    const protect = options.keepThinLines;
    const parent = Int32Array.from({ length: P }, (_, i) => i);
    const mass = Float64Array.from(colors, (c) => c.count);
    const alive = new Uint8Array(P).fill(1);
    let aliveCount = P;
    const skipped = new Uint8Array(P);
    // The original colors each surviving color carries.
    const members: number[][] = Array.from({ length: P }, (_, i) => [i]);
    const dist2 = (a: number, b: number) =>
        (lab[a * 3] - lab[b * 3]) ** 2 +
        (lab[a * 3 + 1] - lab[b * 3 + 1]) ** 2 +
        (lab[a * 3 + 2] - lab[b * 3 + 2]) ** 2;
    const maxDist2 = maxDeltaE * maxDeltaE;
    let under = 0;
    let keptLines = 0;
    for (let c = 0; c < P; c++) {
        if (!isUnder(colors[c].count)) continue;
        under++;
        if (protect && colors[c].line) keptLines++;
    }
    let merged = 0;
    let keptDistinct = 0;
    for (;;) {
        // The smallest unprotected color under the threshold.
        let small = -1;
        for (let c = 0; c < P; c++) {
            if (!alive[c] || skipped[c] || (protect && colors[c].line) || !isUnder(mass[c]))
                continue;
            if (small < 0 || mass[c] < mass[small]) small = c;
        }
        if (small < 0 || aliveCount <= 2) break;
        // The nearest remaining color that every color in the group stays within ΔE 20 of.
        // Ties resolve by color order.
        let to = -1;
        let best = Infinity;
        // A line shade's near-duplicate merges only into that line color, and receives nothing
        // itself: other colors go to the line color instead.
        const owner = protect ? colors[small].lineOf : -1;
        for (let c = 0; c < P; c++) {
            if (!alive[c] || c === small || (owner >= 0 && c !== owner)) continue;
            if (protect && colors[c].lineOf >= 0) continue;
            const d = dist2(small, c);
            if (d >= best || d > maxDist2) continue;
            if (members[small].some((m) => dist2(m, c) > maxDist2)) continue;
            best = d;
            to = c;
        }
        // A small but distinct color (an eye, a highlight) has nothing close: keep it.
        if (to < 0) {
            skipped[small] = 1;
            keptDistinct++;
            continue;
        }
        parent[small] = to;
        mass[to] += mass[small];
        for (const m of members[small]) members[to].push(m);
        members[small] = [];
        alive[small] = 0;
        aliveCount--;
        merged++;
    }
    let keptGrown = 0;
    for (let c = 0; c < P; c++) {
        if (!isUnder(colors[c].count) || !alive[c] || skipped[c]) continue;
        if (protect && colors[c].line) continue;
        if (!isUnder(mass[c])) keptGrown++;
    }
    const target = new Int32Array(P);
    for (let c = 0; c < P; c++) {
        let r = c;
        while (parent[r] !== r) r = parent[r];
        target[c] = r;
    }
    return { target, under, merged, colorsAfter: aliveCount, keptDistinct, keptLines, keptGrown };
}

/**
 * Merge small colors on RGBA pixels, in place. Returns the plan it applied.
 */
export function mergeSmallColors(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: MergeSmallColorsOptions,
    onProgress?: EdgeProgress
): MergeSmallColorsPlan {
    const image = indexOpaquePixels(data, width, height);
    const stats = mergeColorStatsFromIndexed(image, options.keepThinLines, onProgress);
    const plan = planMergeSmallColors(stats, options);
    const { idx, palette } = image;
    for (let p = 0, i = 0; p < idx.length; p++, i += 4) {
        const c = idx[p];
        if (c < 0) continue;
        const t = plan.target[c];
        if (t === c) continue;
        const rgb = palette[t];
        data[i] = (rgb >> 16) & 255;
        data[i + 1] = (rgb >> 8) & 255;
        data[i + 2] = rgb & 255;
    }
    return plan;
}
