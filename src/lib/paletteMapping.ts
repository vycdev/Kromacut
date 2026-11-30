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

const dist = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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
// Keep detail
// ---------------------------------------------------------------------------------------------

/**
 * Tuning for "Keep detail", from the color-cleanup research (prototype B3). On a jacket photo with
 * Bambu Lab PLA Basic it kept 92% of visible edges instead of 81% for about 0.15 more mean ΔE.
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
     * At most this many source colors (the most frequent) take part. Fixed palettes normally see
     * 64 or 128 colors after the first stage; only Algorithm None on a photo has more. The rest
     * take their nearest palette color.
     */
    maxColors: 4096,
} as const;

/** A boundary between two source colors: `weight` 4-neighbor pixel pairs share it. */
export interface ColorEdge {
    a: number;
    b: number;
    weight: number;
}

export interface KeepDetailInput {
    /** Lab of each source color. */
    sourceLab: Lab[];
    /** Pixel count of each source color. */
    counts: ArrayLike<number>;
    /** Boundaries between distinct source colors. */
    edges: ColorEdge[];
    paletteLab: Lab[];
}

export interface KeepDetailResult {
    /** Palette index chosen for each source color. */
    assignment: Int32Array;
    sweeps: number;
}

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
export function solveKeepDetail(input: KeepDetailInput): KeepDetailResult {
    const { sourceLab, counts, edges, paletteLab } = input;
    const S = sourceLab.length;
    const { lambda, mu, budget, maxCandidates, contrastCap, minEdge, minFlip, maxSweeps } =
        KEEP_DETAIL;

    // Neighbors as flat arrays: for color i, entries nbrStart[i]..nbrStart[i+1].
    const degree = new Int32Array(S + 1);
    const kept: ColorEdge[] = [];
    const contrast: number[] = [];
    for (const e of edges) {
        if (e.a === e.b) continue;
        const sc = dist(sourceLab[e.a], sourceLab[e.b]);
        if (sc < minEdge) continue;
        kept.push(e);
        contrast.push(Math.min(sc, contrastCap));
        degree[e.a]++;
        degree[e.b]++;
    }
    const nbrStart = new Int32Array(S + 1);
    for (let i = 0; i < S; i++) nbrStart[i + 1] = nbrStart[i] + degree[i];
    const fill = nbrStart.slice(0, S);
    const total = nbrStart[S];
    const nbrColor = new Int32Array(total);
    const nbrWeight = new Float64Array(total);
    const nbrContrast = new Float64Array(total);
    const nbrDl = new Float64Array(total);
    for (let k = 0; k < kept.length; k++) {
        const { a, b, weight } = kept[k];
        const dl = sourceLab[a][0] - sourceLab[b][0];
        let p = fill[a]++;
        nbrColor[p] = b;
        nbrWeight[p] = weight;
        nbrContrast[p] = contrast[k];
        nbrDl[p] = dl;
        p = fill[b]++;
        nbrColor[p] = a;
        nbrWeight[p] = weight;
        nbrContrast[p] = contrast[k];
        nbrDl[p] = -dl;
    }

    // Candidates: nearest first, then by distance, ties by palette index.
    const candidates: number[][] = sourceLab.map((lab) => {
        const ranked = paletteLab
            .map((p, i) => [dist(lab, p), i] as const)
            .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
        const limit = ranked[0][0] + budget;
        const out: number[] = [];
        for (const [d, i] of ranked) {
            if (d > limit || out.length >= maxCandidates) break;
            out.push(i);
        }
        return out;
    });
    const assignment = new Int32Array(S);
    for (let i = 0; i < S; i++) assignment[i] = nearestPaletteIndex(sourceLab[i], paletteLab);

    const localEnergy = (i: number, m: number) => {
        const pm = paletteLab[m];
        const fid = dist(sourceLab[i], pm);
        let e = counts[i] * fid * fid;
        for (let p = nbrStart[i]; p < nbrStart[i + 1]; p++) {
            const pj = paletteLab[assignment[nbrColor[p]]];
            const loss = nbrContrast[p] - dist(pm, pj);
            if (loss > 0) e += lambda * nbrWeight[p] * loss * loss;
            const dl = nbrDl[p];
            if (Math.abs(dl) > minFlip && dl * (pm[0] - pj[0]) < 0) {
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
            let best = assignment[i];
            let bestE = localEnergy(i, best);
            for (const m of candidates[i]) {
                if (m === best) continue;
                const e = localEnergy(i, m);
                if (e < bestE - 1e-9) {
                    bestE = e;
                    best = m;
                }
            }
            if (best !== assignment[i]) {
                assignment[i] = best;
                changed = true;
            }
        }
    }
    return { assignment, sweeps };
}

/**
 * Index every opaque pixel's color (first appearance order) and count the 4-neighbor boundaries
 * between distinct colors. Colors past `maxColors` (by pixel count) are left out of `edges` and
 * flagged in `inSolve`.
 */
export function indexImageColors(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    maxColors: number = KEEP_DETAIL.maxColors
) {
    const pixelCount = width * height;
    const pixelColor = new Int32Array(pixelCount).fill(-1);
    const indexOf = new Map<number, number>();
    const keys: number[] = [];
    const countList: number[] = [];
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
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
    const inSolve = new Uint8Array(S).fill(1);
    if (S > maxColors) {
        inSolve.fill(0);
        const byCount = Array.from({ length: S }, (_, i) => i).sort(
            (x, y) => countList[y] - countList[x] || x - y
        );
        for (let k = 0; k < maxColors; k++) inSolve[byCount[k]] = 1;
    }
    const pairs = new Map<number, number>();
    const addPair = (a: number, b: number) => {
        if (a === b || a < 0 || b < 0 || !inSolve[a] || !inSolve[b]) return;
        const k = a < b ? a * S + b : b * S + a;
        pairs.set(k, (pairs.get(k) ?? 0) + 1);
    };
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const p = row + x;
            const c = pixelColor[p];
            if (c < 0) continue;
            if (x + 1 < width) addPair(c, pixelColor[p + 1]);
            if (y + 1 < height) addPair(c, pixelColor[p + width]);
        }
    }
    const edges: ColorEdge[] = [];
    for (const [k, weight] of pairs) edges.push({ a: Math.floor(k / S), b: k % S, weight });
    return { keys, counts: Float64Array.from(countList), pixelColor, inSolve, edges };
}

/**
 * The palette color (as RGB) for every source color under "Keep detail". Colors outside the solve
 * (see KEEP_DETAIL.maxColors) take their nearest palette color.
 */
export function keepDetailColors(
    keys: number[],
    counts: Float64Array,
    inSolve: Uint8Array,
    edges: ColorEdge[],
    paletteRgb: Rgb[]
): { colors: Rgb[]; sweeps: number } {
    const paletteLab = paletteRgb.map(([r, g, b]) => srgbToLab(r, g, b));
    const solveIds: number[] = [];
    const local = new Int32Array(keys.length).fill(-1);
    for (let i = 0; i < keys.length; i++) {
        if (inSolve[i]) {
            local[i] = solveIds.length;
            solveIds.push(i);
        }
    }
    const result = solveKeepDetail({
        sourceLab: solveIds.map((i) => keyLab(keys[i])),
        counts: solveIds.map((i) => counts[i]),
        edges: edges.map((e) => ({ a: local[e.a], b: local[e.b], weight: e.weight })),
        paletteLab,
    });
    const colors = keys.map((key, i) => {
        const m =
            local[i] >= 0
                ? result.assignment[local[i]]
                : nearestPaletteIndex(keyLab(key), paletteLab);
        return paletteRgb[m];
    });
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

/** How much of the image has no close color in `palette`, and which tone it mostly is. */
export function measurePaletteGap(data: Uint8ClampedArray, palette: string[]): PaletteGap {
    if (palette.length === 0) return { share: 0, tone: null };
    const paletteLab = palette.map((c) => {
        const [r, g, b] = parsePaletteColor(c);
        return srgbToLab(r, g, b);
    });
    const limit2 = PALETTE_GAP_DELTA_E * PALETTE_GAP_DELTA_E;
    // Per distinct color: -1 when close, otherwise its tone's index.
    const verdict = new Map<number, number>();
    const toneCounts = new Array<number>(PALETTE_GAP_TONES.length).fill(0);
    let opaque = 0;
    let far = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        opaque++;
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        let v = verdict.get(key);
        if (v === undefined) {
            const lab = keyLab(key);
            const m = paletteLab[nearestPaletteIndex(lab, paletteLab)];
            const d2 = (lab[0] - m[0]) ** 2 + (lab[1] - m[1]) ** 2 + (lab[2] - m[2]) ** 2;
            v =
                d2 > limit2
                    ? PALETTE_GAP_TONES.indexOf(
                          toneOf((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff)
                      )
                    : -1;
            verdict.set(key, v);
        }
        if (v >= 0) {
            far++;
            toneCounts[v]++;
        }
    }
    if (opaque === 0 || far === 0) return { share: 0, tone: null };
    let top = 0;
    for (let t = 1; t < toneCounts.length; t++) if (toneCounts[t] > toneCounts[top]) top = t;
    return {
        share: far / opaque,
        tone: toneCounts[top] / far >= PALETTE_GAP_TONE_SHARE ? PALETTE_GAP_TONES[top] : null,
    };
}

/** Whether the gap is large enough to mention. */
export function isNotablePaletteGap(gap: PaletteGap | null | undefined): gap is PaletteGap {
    return !!gap && gap.share >= PALETTE_GAP_MIN_SHARE;
}
