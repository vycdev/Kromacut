/**
 * Direct color remapping for the Image colors panel: merge one color into another, recolor it,
 * and suggest where a color's pixels could go.
 *
 * A color here is a swatch: exact RGBA, except that every fully transparent pixel belongs to the
 * one transparent swatch whatever its RGB, as in `useSwatches`. A merge rewrites only the chosen
 * color's pixels, as RGBA, and never re-runs quantization, so every other pixel (including its
 * alpha) is left exactly as it was. React-free so it can be unit tested and reused by workers.
 */
import { deltaE2000 } from './colorDifference.ts';
import { formatHexByte } from './colorSpace.ts';
import type { Rgba } from '../types/index.ts';

/** Defined in src/types so the shared types module never imports from lib. */
export type { Rgba };

/** Canonical form of a swatch color: fully transparent is always [0, 0, 0, 0]. */
export function swatchRgba(hex: string, a: number): Rgba {
    const n = parseInt(hex.replace(/^#/, '').slice(0, 6), 16);
    const alpha = Math.max(0, Math.min(255, Math.round(Number.isFinite(a) ? a : 255)));
    if (alpha === 0) return [0, 0, 0, 0];
    if (Number.isNaN(n)) return [0, 0, 0, alpha];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

/** Parse "#rrggbb" (opaque) or "#rrggbbaa". Invalid channels read as 0, a missing alpha as 255. */
export function parseRgbaHex(hex: string): Rgba {
    const raw = hex.replace(/^#/, '');
    const channel = (i: number, fallback: number) => {
        const v = parseInt(raw.slice(i, i + 2), 16);
        return Number.isNaN(v) ? fallback : v;
    };
    const a = raw.length >= 8 ? channel(6, 255) : 255;
    return a === 0 ? [0, 0, 0, 0] : [channel(0, 0), channel(2, 0), channel(4, 0), a];
}

/** "#rrggbb", with an alpha suffix only when the color is not fully opaque. */
export function rgbaToHex([r, g, b, a]: Rgba): string {
    const hex = formatHexByte;
    return `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? '' : hex(a)}`;
}

export function sameSwatchColor(x: Rgba, y: Rgba): boolean {
    if (x[3] === 0 || y[3] === 0) return x[3] === y[3];
    return x[0] === y[0] && x[1] === y[1] && x[2] === y[2] && x[3] === y[3];
}

/** Whether the pixel at byte offset `i` belongs to `color`'s swatch. */
export function pixelIsColor(data: ArrayLike<number>, i: number, color: Rgba): boolean {
    if (color[3] === 0) return data[i + 3] === 0;
    return (
        data[i + 3] === color[3] &&
        data[i] === color[0] &&
        data[i + 1] === color[1] &&
        data[i + 2] === color[2]
    );
}

/** Indices (pixel, not byte) of every pixel of `color`, in scan order. */
export function findColorPixels(data: ArrayLike<number>, color: Rgba): Uint32Array {
    // One pass into a growing buffer: a second counting pass costs as much as the search.
    const total = data.length >> 2;
    let out = new Uint32Array(Math.min(total, 4096));
    let k = 0;
    for (let p = 0; p < total; p++) {
        if (!pixelIsColor(data, p << 2, color)) continue;
        if (k === out.length) {
            const grown = new Uint32Array(Math.min(total, out.length * 2));
            grown.set(out);
            out = grown;
        }
        out[k++] = p;
    }
    return out.slice(0, k);
}

/** Write `to` (as exact RGBA) into the listed pixels. */
export function writePixels(data: Uint8ClampedArray, pixels: Uint32Array, to: Rgba): void {
    const [r, g, b, a] = a0(to);
    for (let k = 0; k < pixels.length; k++) {
        const i = pixels[k] << 2;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
    }
}

const a0 = (c: Rgba): Rgba => (c[3] === 0 ? [0, 0, 0, 0] : c);

/**
 * Move every pixel of `from` to `to`, in place. Only those pixels change; all others keep their
 * exact RGBA. Returns the indices of the pixels that changed (empty when `from` equals `to`).
 */
export function mergeColor(data: Uint8ClampedArray, from: Rgba, to: Rgba): Uint32Array {
    if (sameSwatchColor(from, to)) return new Uint32Array(0);
    const pixels = findColorPixels(data, from);
    writePixels(data, pixels, to);
    return pixels;
}

/** Indices of every pixel of any of `colors`, in scan order and in one pass. */
export function findPixelsOfColors(data: ArrayLike<number>, colors: readonly Rgba[]): Uint32Array {
    if (colors.length === 1) return findColorPixels(data, colors[0]);
    // Any fully transparent pixel is the same swatch, whatever RGB it carries.
    const pack = (r: number, g: number, b: number, a: number) =>
        a === 0 ? 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    const wanted = new Set(colors.map((c) => pack(...c)));
    const total = data.length >> 2;
    const matches = new Uint32Array(total);
    let count = 0;
    for (let p = 0; p < total; p++) {
        const i = p << 2;
        if (wanted.has(pack(data[i], data[i + 1], data[i + 2], data[i + 3]))) matches[count++] = p;
    }
    return matches.slice(0, count);
}

/** Move every pixel of each color in `from` to `to`, in place, as `mergeColor` does for one. */
export function mergeColors(data: Uint8ClampedArray, from: readonly Rgba[], to: Rgba): Uint32Array {
    const pixels = findPixelsOfColors(
        data,
        from.filter((color) => !sameSwatchColor(color, to))
    );
    writePixels(data, pixels, to);
    return pixels;
}

export interface TouchingColor {
    color: Rgba;
    /** Number of 4-connected pixel edges shared with the merged color. */
    contacts: number;
}

/**
 * Colors that share a pixel edge (4-connected) with `pixels`, most contacts first, ties by hex.
 * For a blur tone these are the regions it sits between, the natural places to merge it into.
 * Any of `also` that touches is included after the first `limit`, whatever its contacts.
 */
export function touchingColors(
    data: ArrayLike<number>,
    width: number,
    height: number,
    pixels: Uint32Array,
    from: Rgba,
    limit = Infinity,
    also: readonly Rgba[] = []
): TouchingColor[] {
    const counts = new Map<number, number>();
    const visit = (q: number) => {
        const i = q << 2;
        if (pixelIsColor(data, i, from)) return;
        const a = data[i + 3];
        // One key per swatch: alpha in the low byte, every transparent pixel as 0.
        const key =
            a === 0 ? 0 : ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | a) >>> 0;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    for (let k = 0; k < pixels.length; k++) {
        const p = pixels[k];
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0) visit(p - 1);
        if (x < width - 1) visit(p + 1);
        if (y > 0) visit(p - width);
        if (y < height - 1) visit(p + width);
    }
    // Keep only the best `limit` while scanning: a noisy image can touch millions of colors.
    // Ties go by hex, as text: RGB first, then an opaque color before its alpha variants.
    const hexOrder = (key: number) => {
        const a = key & 255;
        return (key >>> 8) * 257 + (a === 255 ? 0 : a + 1);
    };
    const better = (x: [number, number], y: [number, number]) =>
        x[1] !== y[1] ? x[1] > y[1] : hexOrder(x[0]) < hexOrder(y[0]);
    const keep = Math.max(0, Math.min(limit, counts.size));
    if (keep === counts.size) {
        return Array.from(counts)
            .sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0))
            .map(([key, contacts]) => ({ color: keyColor(key), contacts }));
    }
    const top: [number, number][] = [];
    for (const entry of counts) {
        if (top.length === keep && (keep === 0 || !better(entry, top[keep - 1]))) continue;
        let i = top.length === keep ? keep - 1 : top.length;
        if (top.length < keep) top.push(entry);
        while (i > 0 && better(entry, top[i - 1])) {
            top[i] = top[i - 1];
            i--;
        }
        top[i] = entry;
    }
    for (const color of also) {
        const [r, g, b, a] = a0(color);
        const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
        const contacts = counts.get(key);
        if (contacts && !top.some((entry) => entry[0] === key)) top.push([key, contacts]);
    }
    return top.map(([key, contacts]) => ({ color: keyColor(key), contacts }));
}

const keyColor = (key: number): Rgba => [
    (key >>> 24) & 255,
    (key >>> 16) & 255,
    (key >>> 8) & 255,
    key & 255,
];

const compareHex = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

/**
 * Perceptual distance between two swatch colors: CIEDE2000 on RGB plus the alpha difference on
 * the same 0–100 scale, so a half-transparent copy of a color is not "identical" to it.
 * Fully transparent is not comparable and returns Infinity.
 */
export function swatchDistance(x: Rgba, y: Rgba): number {
    if (x[3] === 0 || y[3] === 0) return x[3] === y[3] ? 0 : Infinity;
    const rgb = deltaE2000([x[0], x[1], x[2]], [y[0], y[1], y[2]]);
    return rgb + (Math.abs(x[3] - y[3]) * 100) / 255;
}

export interface ClosestColor {
    color: Rgba;
    deltaE: number;
}

/** The `limit` candidates nearest to `from` (excluding itself and transparent), nearest first. */
export function closestColors(
    from: Rgba,
    candidates: readonly Rgba[],
    limit: number
): ClosestColor[] {
    const out: ClosestColor[] = [];
    for (const color of candidates) {
        if (sameSwatchColor(color, from)) continue;
        const deltaE = swatchDistance(from, color);
        if (Number.isFinite(deltaE)) out.push({ color, deltaE });
    }
    out.sort((x, y) => x.deltaE - y.deltaE || compareHex(rgbaToHex(x.color), rgbaToHex(y.color)));
    return out.slice(0, Math.max(0, limit));
}

export interface PixelWindow {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * A square window of up to `size` pixels (clamped to the image) centered on where `pixels` are
 * densest, for a zoomed before/after view of a merge. Deterministic: the busiest cell of a coarse
 * grid wins, ties to the first in scan order, and the window centers on that cell's pixels.
 */
export function densestWindow(
    pixels: Uint32Array,
    width: number,
    height: number,
    size: number
): PixelWindow | null {
    if (pixels.length === 0 || width <= 0 || height <= 0) return null;
    const side = Math.max(1, Math.min(Math.round(size), width, height));
    const cell = Math.max(1, Math.round(side / 2));
    const cols = Math.ceil(width / cell);
    const counts = new Map<number, { n: number; sx: number; sy: number }>();
    for (let k = 0; k < pixels.length; k++) {
        const p = pixels[k];
        const x = p % width;
        const y = (p - x) / width;
        const c = Math.floor(y / cell) * cols + Math.floor(x / cell);
        const entry = counts.get(c);
        if (entry) {
            entry.n++;
            entry.sx += x;
            entry.sy += y;
        } else counts.set(c, { n: 1, sx: x, sy: y });
    }
    let best: { n: number; sx: number; sy: number; c: number } | null = null;
    for (const [c, e] of counts) {
        if (!best || e.n > best.n || (e.n === best.n && c < best.c)) best = { ...e, c };
    }
    if (!best) return null;
    const cx = Math.round(best.sx / best.n);
    const cy = Math.round(best.sy / best.n);
    const x = Math.max(0, Math.min(width - side, cx - Math.floor(side / 2)));
    const y = Math.max(0, Math.min(height - side, cy - Math.floor(side / 2)));
    return { x, y, width: side, height: side };
}

/**
 * The highlight view: pixels of `color` in `data` keep their shown value, every other pixel is
 * darkened toward black by `strength` (0–1). `shown` is what is displayed for each pixel (the
 * image with live adjustments, or `data` itself); matching always uses the raw `data`. Writes
 * into `out`, which may be `shown`.
 */
export function dimOtherColors(
    data: ArrayLike<number>,
    color: Rgba,
    strength: number,
    out: Uint8ClampedArray,
    shown: ArrayLike<number> = data
): void {
    const keep = 1 - Math.max(0, Math.min(1, strength));
    for (let i = 0; i < data.length; i += 4) {
        const k = pixelIsColor(data, i, color) ? 1 : keep;
        out[i] = shown[i] * k;
        out[i + 1] = shown[i + 1] * k;
        out[i + 2] = shown[i + 2] * k;
        out[i + 3] = shown[i + 3];
    }
}
