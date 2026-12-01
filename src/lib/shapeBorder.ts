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
 * Round corners measure true (Euclidean) distance, so the border has even width in every
 * direction; a pixel counts when its distance is below width + 0.5, so 1 px borders still fill
 * diagonal corners. Square corners measure the larger of the two axis distances.
 *
 * Deterministic and React-free; the border tool runs it in a worker.
 */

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
    onProgress?: (fraction: number) => void
): Uint8Array {
    const n = width * height;
    const out = new Uint8Array(n);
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
    const cap = limit + 1;
    // Round borders fit the 16-bit grid up to width 255; the tool offers up to 64.
    if (cap > 0xffff) throw new Error('border width too large');
    const grid = new Uint16Array(n);
    for (let i = 0; i < n; i++) grid[i] = sources[i] ? 0 : cap;
    const len = Math.max(width, height);
    const f = new Float64Array(len);
    const d = new Float64Array(len);
    const v = new Int32Array(len);
    const z = new Float64Array(len + 1);
    // One 1D squared distance transform of f[0..m) into d, capped at `cap`.
    const transform = (m: number) => {
        let j = 0;
        v[0] = 0;
        z[0] = -Infinity;
        z[1] = Infinity;
        for (let q = 1; q < m; q++) {
            let s = (f[q] + q * q - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            while (s <= z[j]) {
                j--;
                s = (f[q] + q * q - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            }
            j++;
            v[j] = q;
            z[j] = s;
            z[j + 1] = Infinity;
        }
        j = 0;
        for (let q = 0; q < m; q++) {
            while (z[j + 1] < q) j++;
            const dq = q - v[j];
            d[q] = Math.min(cap, dq * dq + f[v[j]]);
        }
    };
    for (let x = 0; x < width; x++) {
        step(x, width, 0);
        for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
        transform(height);
        for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
    }
    onProgress?.(0.5);
    for (let y = 0; y < height; y++) {
        step(y, height, 0.5);
        const row = y * width;
        for (let x = 0; x < width; x++) f[x] = grid[row + x];
        transform(width);
        for (let x = 0; x < width; x++) if (d[x] <= limit) out[row + x] = 1;
    }
    onProgress?.(1);
    return out;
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
    // Both corner styles reach exactly `outer` cells straight out from a shape pixel.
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

    // A one-cell transparent ring around the grown image stands for everything beyond it.
    const GW = W + 2;
    const GH = H + 2;
    const n = GW * GH;
    const shape = new Uint8Array(n);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (pixels[(y * W + x) * 4 + 3] !== 0) shape[(y + 1) * GW + x + 1] = 1;
        }
    }
    // Outside: transparent cells 4-connected to the ring. With holes on, every transparent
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
    const passes = (outer > 0 ? 1 : 0) + (inner > 0 ? 1 : 0);
    let done = 0;
    const passProgress = (fraction: number) =>
        onProgress?.(0.15 + (0.8 * (done + fraction)) / passes);

    const paint = new Uint8Array(n);
    if (outer > 0) {
        const near = dilate(shape, GW, GH, outer, options.corners, passProgress);
        for (let i = 0; i < n; i++) if (near[i] && edge[i]) paint[i] = 1;
        done++;
    }
    if (inner > 0) {
        const near = dilate(edge, GW, GH, inner, options.corners, passProgress);
        for (let i = 0; i < n; i++) if (near[i] && shape[i]) paint[i] = 1;
        done++;
    }

    const [r, g, b] = options.color;
    let changedPixels = 0;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (!paint[(y + 1) * GW + x + 1]) continue;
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
    return { pixels, width: W, height: H, padding, changedPixels };
}

/** The Border tool's remembered settings; the color belongs to the image, so it isn't kept. */
export interface BorderToolPrefs {
    width: number;
    position: BorderPosition;
    corners: BorderCorners;
    holes: boolean;
}

export const BORDER_PREFS_STORAGE_KEY = 'kromacut.ui.borderTool.v1';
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
