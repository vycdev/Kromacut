/**
 * The image's distinct colors as the Swatches panel lists them: exact RGBA colors with pixel
 * counts and center/edge weights, darkest hue group first, plus one bucket for fully
 * transparent pixels. React-free so the 2D view and the command-line tool list the same colors.
 */
import { rgbToHsl } from './color.ts';
import { deltaE76Squared, formatHexRgb, parseHexRgb, rgbToLab, type Lab } from './colorSpace.ts';
import { createCenterEdgeWeight } from './regionWeighting.ts';
import type { ImageSwatchEntry, Swatch } from '../types/index.ts';

/** Defined in src/types so the shared types module never imports from lib. */
export type { ImageSwatchEntry };

export interface ImageSwatchScan {
    swatches: ImageSwatchEntry[];
    /** Size of the opaque pixels' bounding box, or the image size when none is opaque. */
    opaqueWidth: number;
    opaqueHeight: number;
}

/** Most colors a scan keeps, by pixel count. */
export const IMAGE_SWATCH_CAP = 2 ** 14;

export interface ImageSwatchScanner {
    /** Count a `tileWidth`-wide RGBA tile whose top-left pixel is (x, y). */
    addTile(data: ArrayLike<number>, x: number, y: number, tileWidth: number): void;
    finish(): ImageSwatchScan;
}

export function createImageSwatchScanner(
    width: number,
    height: number,
    cap = IMAGE_SWATCH_CAP
): ImageSwatchScanner {
    // Precompute the size-dependent weighting terms once so the
    // per-pixel scan stays a couple of multiplies per call.
    const spatialWeightFor = createCenterEdgeWeight(width, height);
    const spatialWeights = { center: 0, edge: 0 };
    const map = new Map<number, { count: number; centerWeight: number; edgeWeight: number }>();
    let transparentCount = 0;
    let minOpaqueX = width;
    let minOpaqueY = height;
    let maxOpaqueX = -1;
    let maxOpaqueY = -1;

    return {
        addTile(data, x, y, sw) {
            for (let i = 0; i < data.length; i += 4) {
                const a = data[i + 3];
                if (a === 0) {
                    // accumulate fully transparent pixels into a single bucket
                    transparentCount++;
                    continue;
                }
                const pixelOffset = i / 4;
                const px = x + (pixelOffset % sw);
                const py = y + Math.floor(pixelOffset / sw);
                if (px < minOpaqueX) minOpaqueX = px;
                if (py < minOpaqueY) minOpaqueY = py;
                if (px > maxOpaqueX) maxOpaqueX = px;
                if (py > maxOpaqueY) maxOpaqueY = py;
                // include alpha in the key so semi-transparent colors are preserved
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
                spatialWeightFor(px, py, spatialWeights);
                const centerWeight = spatialWeights.center;
                const edgeWeight = spatialWeights.edge;
                const existing = map.get(key);
                if (existing) {
                    existing.count++;
                    existing.centerWeight += centerWeight;
                    existing.edgeWeight += edgeWeight;
                } else {
                    map.set(key, { count: 1, centerWeight, edgeWeight });
                }
            }
        },
        finish() {
            const top = Array.from(map.entries())
                .sort((a, b) => b[1].count - a[1].count)
                .slice(0, Math.min(map.size, cap))
                .map((entry) => {
                    const key = entry[0];
                    // decode unsigned 32-bit key with alpha in the low byte
                    const r = (key >>> 24) & 0xff;
                    const g = (key >>> 16) & 0xff;
                    const b = (key >>> 8) & 0xff;
                    const a = key & 0xff;
                    const hex = formatHexRgb(r, g, b);
                    return {
                        hex,
                        a,
                        hsl: rgbToHsl(r, g, b),
                        freq: entry[1].count,
                        centerWeight: entry[1].centerWeight,
                        edgeWeight: entry[1].edgeWeight,
                    };
                });
            top.sort((a, b) => {
                if (a.hsl.h !== b.hsl.h) return a.hsl.h - b.hsl.h;
                if (a.hsl.s !== b.hsl.s) return b.hsl.s - a.hsl.s;
                return b.hsl.l - a.hsl.l;
            });
            // Present colors from darkest to lightest (reverse the previous ordering)
            top.reverse();
            const swatches: ImageSwatchEntry[] = top.map((t) => ({
                hex: t.hex,
                a: t.a,
                count: t.freq,
                centerWeight: t.centerWeight,
                edgeWeight: t.edgeWeight,
                isTransparent: t.a === 0,
            }));
            if (transparentCount > 0) {
                // preserve the single fully-transparent bucket
                swatches.push({
                    hex: '#000000',
                    a: 0,
                    count: transparentCount,
                    centerWeight: 0,
                    edgeWeight: 0,
                    isTransparent: true,
                });
            }
            const hasOpaquePixels = maxOpaqueX >= minOpaqueX && maxOpaqueY >= minOpaqueY;
            return {
                swatches,
                opaqueWidth: hasOpaquePixels ? maxOpaqueX - minOpaqueX + 1 : width,
                opaqueHeight: hasOpaquePixels ? maxOpaqueY - minOpaqueY + 1 : height,
            };
        },
    };
}

/**
 * Find soft-edge colors that are really another color of the image. A browser canvas stores
 * colors multiplied by alpha, so a half-transparent pixel reads back a slightly different color
 * than was drawn: at half opacity #e03543 becomes #e13543, and the fainter the pixel, the further
 * off. Each such color maps to the nearest less transparent color it can't be told apart from,
 * at most one stored step of each per channel away. Takes and returns 0xRRGGBBAA keys, mapped to 0xRRGGBB.
 * An image with as many colors as a swatch list holds is not reduced and is left alone, which also
 * bounds the work.
 */
function softEdgeColors(colors: readonly number[]): Map<number, number> {
    const folded = new Map<number, number>();
    if (colors.length >= IMAGE_SWATCH_CAP) return folded;
    // Least transparent first, so a shape without opaque pixels keeps its most exact color.
    const byAlpha = [...colors].sort((x, y) => (y & 0xff) - (x & 0xff) || x - y);
    const kept: { r: number; g: number; b: number; a: number }[] = [];
    for (const key of byAlpha) {
        const r = key >>> 24;
        const g = (key >>> 16) & 0xff;
        const b = (key >>> 8) & 0xff;
        const a = key & 0xff;
        let nearest = -1;
        let nearestDistance = Infinity;
        if (a < 255) {
            for (const color of kept) {
                // Sorted by alpha: the rest are as transparent as this one.
                if (color.a === a) break;
                // A half-transparent color to go by may be a step off itself.
                const reach = 255 / a + (color.a < 255 ? 255 / color.a : 0);
                const dr = color.r - r;
                if (dr > reach || dr < -reach) continue;
                const dg = color.g - g;
                const db = color.b - b;
                if (dg > reach || dg < -reach || db > reach || db < -reach) continue;
                const distance = dr * dr + dg * dg + db * db;
                if (distance < nearestDistance) {
                    nearest = (color.r << 16) | (color.g << 8) | color.b;
                    nearestDistance = distance;
                }
            }
        }
        if (nearest < 0) kept.push({ r, g, b, a });
        else if (nearestDistance > 0) folded.set(key, nearest);
    }
    return folded;
}

/**
 * The image with its soft edges in the colors they were drawn in, see `softEdgeColors`. Returns
 * `data` itself when nothing changes. Alpha is kept.
 */
export function restoreSoftEdgeColors(data: Uint8ClampedArray): Uint8ClampedArray {
    let first = 3;
    while (first < data.length && (data[first] === 0 || data[first] === 255)) first += 4;
    if (first >= data.length) return data;

    const seenOpaque = new Uint8Array(1 << 21);
    const colors = new Set<number>();
    let previous = 0;
    for (let i = 0; i < data.length; i += 4) {
        const key = rgbaKey(data, i);
        if (key === previous) continue;
        previous = key;
        const a = key & 0xff;
        if (a === 0) continue;
        if (a === 255) {
            const bit = 1 << ((key >>> 8) & 7);
            if (seenOpaque[key >>> 11] & bit) continue;
            seenOpaque[key >>> 11] |= bit;
        }
        colors.add(key);
        if (colors.size >= IMAGE_SWATCH_CAP) return data;
    }
    const folded = softEdgeColors([...colors]);
    if (folded.size === 0) return data;

    const restored = new Uint8ClampedArray(data);
    let rgb: number | undefined;
    previous = 0;
    for (let i = first - 3; i < data.length; i += 4) {
        if (data[i + 3] === 0 || data[i + 3] === 255) continue;
        const key = rgbaKey(data, i);
        if (key !== previous) {
            previous = key;
            rgb = folded.get(key);
        }
        if (rgb === undefined) continue;
        restored[i] = rgb >> 16;
        restored[i + 1] = (rgb >> 8) & 0xff;
        restored[i + 2] = rgb & 0xff;
    }
    return restored;
}

function rgbaKey(data: ArrayLike<number>, i: number): number {
    return ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
}

/** The color each swatch prints in, in the same order; none for fully transparent ones. */
export function printedColors(swatches: readonly Swatch[]): (string | undefined)[] {
    const keys = swatches.map((swatch) => {
        const [r, g, b] = parseHexRgb(swatch.hex) ?? [0, 0, 0];
        return ((r << 24) | (g << 16) | (b << 8) | swatch.a) >>> 0;
    });
    const folded = softEdgeColors(keys.filter((key) => (key & 0xff) !== 0));
    return swatches.map((swatch, index) => {
        if (swatch.a === 0) return undefined;
        const rgb = folded.get(keys[index]);
        return rgb === undefined
            ? swatch.hex
            : formatHexRgb(rgb >> 16, (rgb >> 8) & 0xff, rgb & 0xff);
    });
}

/**
 * The colors a print is made of. Pixels print solid or not at all, so fully transparent ones are
 * left out and swatches that differ only in alpha, such as a logo's soft edges, count as one opaque
 * color.
 */
export function printedSwatches(swatches: readonly Swatch[]): Swatch[] {
    const printed = printedColors(swatches);
    const byHex = new Map<string, Swatch>();
    const add = (hex: string, swatch: Swatch) => {
        const same = byHex.get(hex);
        byHex.set(
            hex,
            same
                ? {
                      ...same,
                      count: (same.count ?? 0) + (swatch.count ?? 0),
                      centerWeight: (same.centerWeight ?? 0) + (swatch.centerWeight ?? 0),
                      edgeWeight: (same.edgeWeight ?? 0) + (swatch.edgeWeight ?? 0),
                  }
                : { ...swatch, a: 255 }
        );
    };
    // Soft edges last, so every color keeps its own place in the list.
    swatches.forEach((swatch, index) => {
        if (printed[index] === swatch.hex) add(swatch.hex, swatch);
    });
    swatches.forEach((swatch, index) => {
        const hex = printed[index];
        if (hex !== undefined && hex !== swatch.hex) add(hex, swatch);
    });
    return [...byHex.values()];
}

/** Scan a whole RGBA image at once. */
export function scanImageSwatches(
    data: ArrayLike<number>,
    width: number,
    height: number,
    cap = IMAGE_SWATCH_CAP
): ImageSwatchScan {
    const scanner = createImageSwatchScanner(width, height, cap);
    scanner.addTile(data, 0, 0, width);
    return scanner.finish();
}

/** Shades this close (CIE76) count as one color among the most common ones. */
const COMMON_COLOR_DISTANCE = 14;

/**
 * The `max` most common colors of an image, most pixels first. A photo has thousands of colors
 * and its most used ones are near-identical shades, so similar shades are counted together and
 * shown as the most used of them. With at most `max` colors, each one is kept.
 */
export function commonImageColors(
    colors: readonly { hex: string; count: number }[],
    max: number
): string[] {
    const byUse = [...colors].sort((x, y) => y.count - x.count || (x.hex < y.hex ? -1 : 1));
    if (byUse.length <= max) return byUse.map((color) => color.hex);
    const groups: { hex: string; lab: Lab; count: number }[] = [];
    for (const { hex, count } of byUse) {
        const lab = rgbToLab(parseHexRgb(hex) ?? [0, 0, 0]);
        let nearest: (typeof groups)[number] | null = null;
        let nearestDistance = COMMON_COLOR_DISTANCE ** 2;
        for (const group of groups) {
            const distance = deltaE76Squared(lab, group.lab);
            if (distance < nearestDistance) {
                nearest = group;
                nearestDistance = distance;
            }
        }
        if (nearest) nearest.count += count;
        else groups.push({ hex, lab, count });
    }
    return groups
        .sort((x, y) => y.count - x.count)
        .slice(0, max)
        .map((group) => group.hex);
}
