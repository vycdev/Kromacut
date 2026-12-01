// Fixed-palette mapping helpers: palette color parsing, sRGB to Lab, the "Keep detail" assignment
// and the palette gap measurement. React-free; `mapImageToPalette` in algorithms.ts uses these.

export type Lab = [number, number, number];
export type Rgb = [number, number, number];

const clamp = (v: number, a = 0, b = 255) => (v < a ? a : v > b ? b : v);

const parseHex = (s: string): Rgb => {
    const raw = s.replace(/^#/, '').trim();
    if (raw.length === 3) {
        const r = parseInt(raw[0] + raw[0], 16);
        const g = parseInt(raw[1] + raw[1], 16);
        const b = parseInt(raw[2] + raw[2], 16);
        return [r, g, b];
    }
    return [
        parseInt(raw.slice(0, 2), 16) || 0,
        parseInt(raw.slice(2, 4), 16) || 0,
        parseInt(raw.slice(4, 6), 16) || 0,
    ];
};

const hslToRgb = (h: number, s: number, l: number): Rgb => {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hh = ((h % 360) + 360) % 360;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    let r1 = 0,
        g1 = 0,
        b1 = 0;
    if (hh < 60) [r1, g1, b1] = [c, x, 0];
    else if (hh < 120) [r1, g1, b1] = [x, c, 0];
    else if (hh < 180) [r1, g1, b1] = [0, c, x];
    else if (hh < 240) [r1, g1, b1] = [0, x, c];
    else if (hh < 300) [r1, g1, b1] = [x, 0, c];
    else [r1, g1, b1] = [c, 0, x];
    const m = l - c / 2;
    return [
        Math.round(clamp((r1 + m) * 255)),
        Math.round(clamp((g1 + m) * 255)),
        Math.round(clamp((b1 + m) * 255)),
    ];
};

/** Parse a palette entry: `#rgb`, `#rrggbb`, bare hex, `hsl(...)` or `rgb(...)`. Unknown is black. */
export function parsePaletteColor(s: string): Rgb {
    const str = s.trim();
    if (str.startsWith('#') || /^[0-9A-Fa-f]{3,6}$/.test(str)) return parseHex(str);
    const hsl = str.match(
        /hsl\(\s*([\d.-]+)(?:deg)?(?:\s*,\s*|\s+)([\d.]+)%?(?:\s*,\s*|\s+)([\d.]+)%?\s*\)/i
    );
    if (hsl) return hslToRgb(Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100);
    const rgb = str.match(/rgba?\(\s*([\d.]+)\s*(?:,|\s)\s*([\d.]+)%?\s*(?:,|\s)\s*([\d.]+)%?/i);
    if (rgb) {
        const hasPct = /%/.test(str);
        if (hasPct)
            return [
                Math.round(clamp((Number(rgb[1]) / 100) * 255)),
                Math.round(clamp((Number(rgb[2]) / 100) * 255)),
                Math.round(clamp((Number(rgb[3]) / 100) * 255)),
            ];
        return [
            Math.round(clamp(Number(rgb[1]))),
            Math.round(clamp(Number(rgb[2]))),
            Math.round(clamp(Number(rgb[3]))),
        ];
    }
    return [0, 0, 0];
}

/** sRGB (0..255) to CIE Lab (D65). */
export function srgbToLab(r: number, g: number, b: number): Lab {
    let R = r / 255,
        G = g / 255,
        B = b / 255;
    const toLin = (u: number) => (u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4));
    R = toLin(R);
    G = toLin(G);
    B = toLin(B);
    const X = R * 0.4124564 + G * 0.3575761 + B * 0.1804375;
    const Y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
    const Z = R * 0.0193339 + G * 0.119192 + B * 0.9503041;
    const Xn = 0.95047,
        Yn = 1,
        Zn = 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(X / Xn),
        fy = f(Y / Yn),
        fz = f(Z / Zn);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const keyLab = (key: number) => srgbToLab((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff);

/** Index of the palette color nearest to `lab` (squared ΔE76; ties go to the lower index). */
export function nearestPaletteIndex(lab: Lab, paletteLab: Lab[]): number {
    let best = 0;
    let bestD = Infinity;
    for (let pi = 0; pi < paletteLab.length; pi++) {
        const dl = lab[0] - paletteLab[pi][0];
        const da = lab[1] - paletteLab[pi][1];
        const db = lab[2] - paletteLab[pi][2];
        const d2 = dl * dl + da * da + db * db;
        if (d2 < bestD) {
            bestD = d2;
            best = pi;
        }
    }
    return best;
}

// ---------------------------------------------------------------------------------------------
// Yielding
// ---------------------------------------------------------------------------------------------

/**
 * Timer-based yield helper. Checks if enough wall-clock time has elapsed since the last yield; if
 * so, yields to the event loop via setTimeout(0) so the browser can paint frames and the progress
 * bar can update.
 */
export function createYielder(intervalMs = 30) {
    let last = performance.now();
    return async () => {
        const now = performance.now();
        if (now - last >= intervalMs) {
            await new Promise<void>((r) => setTimeout(r, 0));
            last = performance.now();
        }
    };
}

const noYield = async () => {};

// ---------------------------------------------------------------------------------------------
// Keep detail
// ---------------------------------------------------------------------------------------------

/**
 * Tuning for "Keep detail", from the color-cleanup research (prototype B3, λ 12). On the full
 * jacket photo with Bambu Lab PLA Basic the prototype kept 92% of visible edges instead of 81% for
 * about 0.15 more mean ΔE; this code gives 90% instead of 81% on a 400×400 crop of it.
 */
export const KEEP_DETAIL = {
    /** Weight of lost edge contrast (per shared boundary pixel) against Σ n·ΔE². */
    lambda: 12,
    /** Weight of flipping which side of an edge is lighter. */
    mu: 4,
    /** Candidates: palette colors within the nearest one's ΔE plus this much. */
    budget: 22,
    /** At most this many candidates per source color. */
    maxCandidates: 5,
    /** Source contrast beyond this ΔE needs no more contrast after mapping. */
    contrastCap: 30,
    /** Source edges below this ΔE are ignored. */
    minEdge: 4,
    /** Lightness differences at or below this are not checked for a flip. */
    minFlip: 3,
    /** Upper bound on ICM sweeps; the energy never rises, so it normally stops after 3 to 5. */
    maxSweeps: 20,
    /**
     * At most this many source colors (the most frequent) take part. Fixed palettes see 64 colors
     * after the first stage (128 with Posterize); only Algorithm None on a photo has more. The rest
     * take their nearest palette color. It also bounds the boundary table at maxColors² cells.
     */
    maxColors: 1024,
} as const;

/** Boundaries between source colors: `weight[k]` 4-neighbor pixel pairs join `a[k]` and `b[k]`. */
export interface ColorEdges {
    a: ArrayLike<number>;
    b: ArrayLike<number>;
    weight: ArrayLike<number>;
}

export interface KeepDetailInput {
    /** Lab of each source color. */
    sourceLab: Lab[];
    /** Pixel count of each source color. */
    counts: ArrayLike<number>;
    /** Boundaries between distinct source colors. */
    edges: ColorEdges;
    /** Palette colors in Lab; duplicates are fine but waste candidate slots, so pass them unique. */
    paletteLab: Lab[];
}

export interface KeepDetailResult {
    /** Palette index chosen for each source color. */
    assignment: Int32Array;
    sweeps: number;
}

const dist2 = (a: Lab, b: Lab) => {
    const dl = a[0] - b[0];
    const da = a[1] - b[1];
    const db = a[2] - b[2];
    return dl * dl + da * da + db * db;
};

/**
 * Choose a palette color for every source color at once. Energy:
 *
 *   Σ_i n_i·ΔE(c_i, P(i))²
 *   + λ Σ_{i~j} w_ij·max(0, min(ΔE(c_i, c_j), cap) − ΔE(P(i), P(j)))²
 *   + μ Σ_{i~j} w_ij·[lightness order of i, j flips]·ΔL(c_i, c_j)²
 *
 * Solved by iterated conditional modes from the nearest-color assignment, visiting colors by pixel
 * count (then index) and keeping the current color unless another is strictly better, so the
 * result is deterministic. Each move lowers the energy, so the sweeps terminate.
 */
export async function solveKeepDetail(
    input: KeepDetailInput,
    maybeYield: () => Promise<void> = noYield
): Promise<KeepDetailResult> {
    const { sourceLab, counts, edges, paletteLab } = input;
    const S = sourceLab.length;
    const M = paletteLab.length;
    const { lambda, mu, budget, maxCandidates, contrastCap, minEdge, minFlip, maxSweeps } =
        KEEP_DETAIL;

    // Palette-pair distances, looked up instead of recomputed in every sweep. A large imported
    // palette would make the M×M table too big, so it computes them as needed instead.
    const tabled = M <= 256;
    const paletteDist = new Float64Array(tabled ? M * M : 0);
    if (tabled) {
        for (let m = 0; m < M; m++) {
            for (let k = 0; k < M; k++) {
                paletteDist[m * M + k] = Math.sqrt(dist2(paletteLab[m], paletteLab[k]));
            }
        }
    }
    const paletteDistance = (m: number, k: number) =>
        tabled ? paletteDist[m * M + k] : Math.sqrt(dist2(paletteLab[m], paletteLab[k]));

    // Neighbors as flat arrays: for color i, entries nbrStart[i]..nbrStart[i+1].
    const edgeCount = edges.a.length;
    const keptEdge = new Uint8Array(edgeCount);
    const degree = new Int32Array(S);
    for (let k = 0; k < edgeCount; k++) {
        const a = edges.a[k];
        const b = edges.b[k];
        if (a === b || Math.sqrt(dist2(sourceLab[a], sourceLab[b])) < minEdge) continue;
        keptEdge[k] = 1;
        degree[a]++;
        degree[b]++;
    }
    const nbrStart = new Int32Array(S + 1);
    for (let i = 0; i < S; i++) nbrStart[i + 1] = nbrStart[i] + degree[i];
    const fill = nbrStart.slice(0, S);
    const total = nbrStart[S];
    const nbrColor = new Int32Array(total);
    const nbrWeight = new Float64Array(total);
    const nbrContrast = new Float64Array(total);
    const nbrDl = new Float64Array(total);
    for (let k = 0; k < edgeCount; k++) {
        if (!keptEdge[k]) continue;
        const a = edges.a[k];
        const b = edges.b[k];
        const weight = edges.weight[k];
        const contrast = Math.min(Math.sqrt(dist2(sourceLab[a], sourceLab[b])), contrastCap);
        const dl = sourceLab[a][0] - sourceLab[b][0];
        let p = fill[a]++;
        nbrColor[p] = b;
        nbrWeight[p] = weight;
        nbrContrast[p] = contrast;
        nbrDl[p] = dl;
        p = fill[b]++;
        nbrColor[p] = a;
        nbrWeight[p] = weight;
        nbrContrast[p] = contrast;
        nbrDl[p] = -dl;
    }

    // Candidates by squared distance, ties by palette index, so the first one is exactly
    // nearestPaletteIndex's choice. Each candidate's fidelity term is computed once.
    const K = maxCandidates;
    const candidate = new Int32Array(S * K);
    const candidateCount = new Int32Array(S);
    const fidelity = new Float64Array(S * K);
    const ranked = Array.from({ length: M }, (_, i) => i);
    const d2s = new Float64Array(M);
    for (let i = 0; i < S; i++) {
        for (let m = 0; m < M; m++) d2s[m] = dist2(sourceLab[i], paletteLab[m]);
        ranked.sort((x, y) => d2s[x] - d2s[y] || x - y);
        const limit = Math.sqrt(d2s[ranked[0]]) + budget;
        let c = 0;
        for (const m of ranked) {
            if (c >= K || Math.sqrt(d2s[m]) > limit) break;
            candidate[i * K + c] = m;
            fidelity[i * K + c] = counts[i] * d2s[m];
            c++;
        }
        candidateCount[i] = c;
        await maybeYield(); // a large imported palette makes each color's ranking slow
    }
    const assignment = new Int32Array(S);
    const slot = new Int32Array(S);
    for (let i = 0; i < S; i++) assignment[i] = candidate[i * K];

    const localEnergy = (i: number, c: number) => {
        const m = candidate[i * K + c];
        const lm = paletteLab[m][0];
        let e = fidelity[i * K + c];
        for (let p = nbrStart[i]; p < nbrStart[i + 1]; p++) {
            const mj = assignment[nbrColor[p]];
            const loss = nbrContrast[p] - paletteDistance(m, mj);
            if (loss > 0) e += lambda * nbrWeight[p] * loss * loss;
            const dl = nbrDl[p];
            if (Math.abs(dl) > minFlip && dl * (lm - paletteLab[mj][0]) < 0) {
                e += mu * nbrWeight[p] * dl * dl;
            }
        }
        return e;
    };

    const order = Array.from({ length: S }, (_, i) => i).sort(
        (x, y) => counts[y] - counts[x] || x - y
    );
    let sweeps = 0;
    let changed = true;
    while (changed && sweeps < maxSweeps) {
        changed = false;
        sweeps++;
        for (const i of order) {
            let best = slot[i];
            let bestE = localEnergy(i, best);
            for (let c = 0; c < candidateCount[i]; c++) {
                if (c === slot[i]) continue;
                const e = localEnergy(i, c);
                if (e < bestE - 1e-9) {
                    bestE = e;
                    best = c;
                }
            }
            if (best !== slot[i]) {
                slot[i] = best;
                assignment[i] = candidate[i * K + best];
                changed = true;
            }
            await maybeYield();
        }
    }
    return { assignment, sweeps };
}

/**
 * Index every non-transparent pixel's color (first appearance order) and count the 4-neighbor
 * boundaries between distinct colors. Only the `maxColors` most frequent colors (ties by index)
 * become solve nodes; `node[c]` is a color's node index, or -1 when it is left out.
 */
export async function indexImageColors(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    maxColors: number = KEEP_DETAIL.maxColors,
    maybeYield: () => Promise<void> = noYield
) {
    const pixelCount = width * height;
    const pixelColor = new Int32Array(pixelCount).fill(-1);
    const indexOf = new Map<number, number>();
    const keys: number[] = [];
    const countList: number[] = [];
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
        if ((p & 0xffff) === 0) await maybeYield();
        if (data[i + 3] === 0) continue;
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        let c = indexOf.get(key);
        if (c === undefined) {
            c = keys.length;
            indexOf.set(key, c);
            keys.push(key);
            countList.push(0);
        }
        countList[c]++;
        pixelColor[p] = c;
    }
    const S = keys.length;
    const node = new Int32Array(S);
    let nodeCount = S;
    if (S > maxColors) {
        node.fill(-1);
        const kept = await mostFrequent(countList, maxColors, maybeYield);
        kept.sort((x, y) => x - y);
        kept.forEach((c, k) => (node[c] = k));
        nodeCount = maxColors;
    } else {
        for (let c = 0; c < S; c++) node[c] = c;
    }
    // Boundary lengths in a dense upper-triangular table: at most maxColors² cells.
    const N = nodeCount;
    const table = new Uint32Array(N * N);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const p = row + x;
            const c = pixelColor[p];
            if (c < 0) continue;
            const a = node[c];
            if (a < 0) continue;
            if (x + 1 < width) {
                const o = pixelColor[p + 1];
                const b = o < 0 ? -1 : node[o];
                if (b >= 0 && b !== a) table[a < b ? a * N + b : b * N + a]++;
            }
            if (y + 1 < height) {
                const o = pixelColor[p + width];
                const b = o < 0 ? -1 : node[o];
                if (b >= 0 && b !== a) table[a < b ? a * N + b : b * N + a]++;
            }
        }
        if ((y & 0x3f) === 0) await maybeYield();
    }
    let edgeCount = 0;
    for (let k = 0; k < table.length; k++) if (table[k] > 0) edgeCount++;
    const edges = {
        a: new Int32Array(edgeCount),
        b: new Int32Array(edgeCount),
        weight: new Float64Array(edgeCount),
    };
    for (let a = 0, e = 0; a < N; a++) {
        for (let b = a + 1; b < N; b++) {
            const w = table[a * N + b];
            if (w === 0) continue;
            edges.a[e] = a;
            edges.b[e] = b;
            edges.weight[e] = w;
            e++;
        }
    }
    return { keys, counts: Float64Array.from(countList), pixelColor, node, nodeCount, edges };
}

/**
 * Indices of the `k` largest counts (ties go to the lower index), in no particular order. A
 * bounded min-heap instead of a full sort, since Algorithm None can leave millions of colors.
 */
export async function mostFrequent(
    counts: ArrayLike<number>,
    k: number,
    maybeYield: () => Promise<void> = noYield
): Promise<number[]> {
    // `worse(a, b)`: a ranks below b (fewer pixels, or as many and a later index).
    const worse = (a: number, b: number) =>
        counts[a] < counts[b] || (counts[a] === counts[b] && a > b);
    const heap: number[] = [];
    const siftDown = (i: number) => {
        for (;;) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < heap.length && worse(heap[l], heap[m])) m = l;
            if (r < heap.length && worse(heap[r], heap[m])) m = r;
            if (m === i) return;
            [heap[i], heap[m]] = [heap[m], heap[i]];
            i = m;
        }
    };
    for (let c = 0; c < counts.length; c++) {
        if ((c & 0xffff) === 0) await maybeYield();
        if (heap.length < k) {
            heap.push(c);
            for (let i = heap.length - 1; i > 0; ) {
                const parent = (i - 1) >> 1;
                if (!worse(heap[i], heap[parent])) break;
                [heap[i], heap[parent]] = [heap[parent], heap[i]];
                i = parent;
            }
        } else if (k > 0 && worse(heap[0], c)) {
            heap[0] = c;
            siftDown(0);
        }
    }
    return heap;
}

/** Unique palette colors by RGB, in first-appearance order. */
export function uniquePaletteColors(paletteRgb: Rgb[]): Rgb[] {
    const seen = new Set<number>();
    const out: Rgb[] = [];
    for (const rgb of paletteRgb) {
        const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(rgb);
    }
    return out;
}

/**
 * The palette color (as RGB) for every source color under "Keep detail". Colors that are not solve
 * nodes (see KEEP_DETAIL.maxColors) take their nearest palette color.
 */
export async function keepDetailColors(
    index: Awaited<ReturnType<typeof indexImageColors>>,
    paletteRgb: Rgb[],
    maybeYield: () => Promise<void> = noYield
): Promise<{ colors: Rgb[]; sweeps: number }> {
    const { keys, counts, node, nodeCount, edges } = index;
    const palette = uniquePaletteColors(paletteRgb);
    const paletteLab = palette.map(([r, g, b]) => srgbToLab(r, g, b));
    const nodeColor = new Int32Array(nodeCount);
    for (let c = 0; c < keys.length; c++) if (node[c] >= 0) nodeColor[node[c]] = c;
    const result = await solveKeepDetail(
        {
            sourceLab: Array.from(nodeColor, (c) => keyLab(keys[c])),
            counts: Array.from(nodeColor, (c) => counts[c]),
            edges,
            paletteLab,
        },
        maybeYield
    );
    const colors: Rgb[] = new Array(keys.length);
    for (let c = 0; c < keys.length; c++) {
        const m =
            node[c] >= 0
                ? result.assignment[node[c]]
                : nearestPaletteIndex(keyLab(keys[c]), paletteLab);
        colors[c] = palette[m];
        if ((c & 0x3f) === 0) await maybeYield();
    }
    return { colors, sweeps: result.sweeps };
}

// ---------------------------------------------------------------------------------------------
// Palette gap
// ---------------------------------------------------------------------------------------------

/** A pixel this far (ΔE76) from every palette color has no close color in the palette. */
export const PALETTE_GAP_DELTA_E = 20;
/**
 * Show the note once at least this share of the opaque pixels has no close color. Measured after
 * K-means 64: palettes that suit the image stay at or below about 19% (Bambu Lab PLA Basic on the
 * rocco photo, the 32-color palette on a synthetic scene), and the jacket photo whose dark tones
 * the palette lacks is at 32%.
 */
export const PALETTE_GAP_MIN_SHARE = 0.25;
/** Name a tone once at least this share of those far pixels belongs to it. */
export const PALETTE_GAP_TONE_SHARE = 0.5;

export const PALETTE_GAP_TONES = [
    'dark',
    'light',
    'gray',
    'brown',
    'red',
    'orange',
    'yellow',
    'green',
    'blue',
    'purple',
    'pink',
] as const;
export type PaletteGapTone = (typeof PALETTE_GAP_TONES)[number];

export interface PaletteGap {
    /** Share of opaque pixels farther than PALETTE_GAP_DELTA_E from every palette color. */
    share: number;
    /** The tone most of those pixels share, when one holds at least PALETTE_GAP_TONE_SHARE. */
    tone: PaletteGapTone | null;
}

const srgbToLinear = (u: number) => {
    const v = u / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/**
 * A coarse, nameable tone for an sRGB color. Uses OKLCH, whose hue angles match color names
 * better than CIELAB's (pure blue sits at 264° there, not among the purples).
 */
export function toneOf(r: number, g: number, b: number): PaletteGapTone {
    const R = srgbToLinear(r);
    const G = srgbToLinear(g);
    const B = srgbToLinear(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const oa = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const ob = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(oa, ob);
    if (L < 0.35) return 'dark';
    if (chroma < 0.04) return L >= 0.85 ? 'light' : 'gray';
    if (L >= 0.9 && chroma < 0.08) return 'light';
    const hue = ((Math.atan2(ob, oa) * 180) / Math.PI + 360) % 360;
    if (hue >= 10 && hue < 110 && L < 0.6 && chroma < 0.12) return 'brown';
    if (hue < 10 || hue >= 340) return 'pink';
    if (hue < 40) return 'red';
    if (hue < 75) return 'orange';
    if (hue < 125) return 'yellow';
    if (hue < 200) return 'green';
    if (hue < 285) return 'blue';
    return 'purple';
}

/**
 * Tone index (into PALETTE_GAP_TONES) of a color whose nearest palette color is `nearestDist2`
 * (squared ΔE76) away, or -1 when that is within PALETTE_GAP_DELTA_E.
 */
export function gapVerdict(key: number, nearestDist2: number): number {
    if (nearestDist2 <= PALETTE_GAP_DELTA_E * PALETTE_GAP_DELTA_E) return -1;
    return PALETTE_GAP_TONES.indexOf(toneOf((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff));
}

/**
 * Counts the gap while the mapping visits the image. Every pixel that is not fully transparent
 * counts, since quantization makes partial alpha opaque.
 */
export class PaletteGapCounter {
    private pixels = 0;
    private far = 0;
    private readonly toneCounts = new Array<number>(PALETTE_GAP_TONES.length).fill(0);

    /** Add `count` pixels of a color with the given `gapVerdict`. */
    add(verdict: number, count = 1) {
        this.pixels += count;
        if (verdict < 0) return;
        this.far += count;
        this.toneCounts[verdict] += count;
    }

    result(): PaletteGap {
        if (this.pixels === 0 || this.far === 0) return { share: 0, tone: null };
        let top = 0;
        let tied = false;
        for (let t = 1; t < this.toneCounts.length; t++) {
            if (this.toneCounts[t] > this.toneCounts[top]) {
                top = t;
                tied = false;
            } else if (this.toneCounts[t] === this.toneCounts[top]) {
                tied = true;
            }
        }
        // A tone is named only when it alone leads: an even split names none.
        return {
            share: this.far / this.pixels,
            tone:
                !tied && this.toneCounts[top] / this.far >= PALETTE_GAP_TONE_SHARE
                    ? PALETTE_GAP_TONES[top]
                    : null,
        };
    }
}

/** Whether the gap is large enough to mention. */
export function isNotablePaletteGap(gap: PaletteGap | null | undefined): gap is PaletteGap {
    return !!gap && gap.share >= PALETTE_GAP_MIN_SHARE;
}

/** The gap an Apply measured, with what it describes. */
export interface AppliedPaletteGap {
    /** The palettes checked for the Apply. */
    paletteIds: string[];
    /** The enabled colors of those palettes, combined, that the Apply mapped to. */
    colors: string[];
    /** The image the Apply produced. */
    imageSrc: string;
    gap: PaletteGap;
}

/**
 * The gap note to show, if any: only while the image the Apply produced is current and the same
 * palettes, with the same enabled colors, are checked, and only when the gap is notable.
 */
export function visiblePaletteGap(
    applied: AppliedPaletteGap | null,
    current: { imageSrc: string | null; paletteIds: string[]; colors: string[] | undefined }
): PaletteGap | null {
    if (!applied || !isNotablePaletteGap(applied.gap)) return null;
    if (applied.imageSrc !== current.imageSrc) return null;
    const appliedIds = new Set(applied.paletteIds);
    const currentIds = new Set(current.paletteIds);
    if (appliedIds.size !== currentIds.size || [...appliedIds].some((id) => !currentIds.has(id))) {
        return null;
    }
    const colors = current.colors ?? [];
    if (colors.length !== applied.colors.length || colors.some((c, i) => c !== applied.colors[i])) {
        return null;
    }
    return applied.gap;
}
