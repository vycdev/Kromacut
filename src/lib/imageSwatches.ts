/**
 * The image's distinct colors as the Swatches panel lists them: exact RGBA colors with pixel
 * counts and center/edge weights, darkest hue group first, plus one bucket for fully
 * transparent pixels. React-free so the 2D view and the command-line tool list the same colors.
 */
import { rgbToHsl } from './color.ts';
import { deltaE76Squared, formatHexRgb, parseHexRgb, rgbToLab, type Lab } from './colorSpace.ts';
import { createCenterEdgeWeight } from './regionWeighting.ts';
import { createYielder } from './yield.ts';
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

/**
 * The count and weight sums of each color, in typed arrays: a photo has tens of thousands of
 * colors and noise has millions, for which a Map of objects takes far more time and memory.
 * Colors are numbered in the order they first appear. A key is 0xRRGGBBAA as a signed 32-bit
 * integer, never 0 because fully transparent pixels are not kept here.
 */
interface ColorSums {
    size: number;
    keys: Int32Array;
    counts: Uint32Array;
    centerWeights: Float64Array;
    edgeWeights: Float64Array;
    /**
     * Pairs of a key and its number, at the place its hash names or the next free one; a key of 0
     * is a free place. At most half full.
     */
    table: Int32Array;
}

function createColorSums(capacity: number): ColorSums {
    return {
        size: 0,
        keys: new Int32Array(capacity),
        counts: new Uint32Array(capacity),
        centerWeights: new Float64Array(capacity),
        edgeWeights: new Float64Array(capacity),
        table: new Int32Array(capacity * 4),
    };
}

/** Where a key's search starts: an index of `table`, whose `mask` is its length minus two. */
function tablePlace(key: number, mask: number): number {
    const hash = Math.imul(key ^ (key >>> 15), 0x9e3779b1);
    return (hash ^ (hash >>> 16)) & mask;
}

/** Adds a color that is not in the table yet, at the free `place` its search ended at. */
function addColor(sums: ColorSums, key: number, place: number): ColorSums {
    if (sums.size < sums.keys.length) {
        sums.keys[sums.size] = key;
        sums.table[place] = key;
        sums.table[place + 1] = sums.size++;
        return sums;
    }
    const grown = createColorSums(sums.keys.length * 2);
    grown.counts.set(sums.counts);
    grown.centerWeights.set(sums.centerWeights);
    grown.edgeWeights.set(sums.edgeWeights);
    for (const known of sums.keys) addColor(grown, known, freePlace(grown.table, known));
    return addColor(grown, key, freePlace(grown.table, key));
}

function freePlace(table: Int32Array, key: number): number {
    const mask = table.length - 2;
    let place = tablePlace(key, mask);
    while (table[place] !== 0) place = (place + 2) & mask;
    return place;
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
    let colors = createColorSums(1024);
    let transparentCount = 0;
    let minOpaqueX = width;
    let minOpaqueY = height;
    let maxOpaqueX = -1;
    let maxOpaqueY = -1;

    return {
        addTile(data, x, y, sw) {
            let { counts, centerWeights, edgeWeights, table } = colors;
            const endX = x + sw;
            let px = x - 1;
            let py = y;
            // Neighbors often share a color, which then needs no lookup.
            let lastKey = 0;
            let slot = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (++px === endX) {
                    px = x;
                    py++;
                }
                const a = data[i + 3];
                if (a === 0) {
                    // accumulate fully transparent pixels into a single bucket
                    transparentCount++;
                    continue;
                }
                if (px < minOpaqueX) minOpaqueX = px;
                if (py < minOpaqueY) minOpaqueY = py;
                if (px > maxOpaqueX) maxOpaqueX = px;
                if (py > maxOpaqueY) maxOpaqueY = py;
                // include alpha in the key so semi-transparent colors are preserved
                const key = (data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | a;
                if (key !== lastKey) {
                    lastKey = key;
                    const mask = table.length - 2;
                    let place = tablePlace(key, mask);
                    while (table[place] !== key && table[place] !== 0) place = (place + 2) & mask;
                    if (table[place] === key) slot = table[place + 1];
                    else {
                        colors = addColor(colors, key, place);
                        slot = colors.size - 1;
                        ({ counts, centerWeights, edgeWeights, table } = colors);
                    }
                }
                spatialWeightFor(px, py, spatialWeights);
                counts[slot]++;
                centerWeights[slot] += spatialWeights.center;
                edgeWeights[slot] += spatialWeights.edge;
            }
        },
        finish() {
            const { size, keys, counts, centerWeights, edgeWeights } = colors;
            // The colors with the most pixels; of equal ones, the first to appear.
            const byCount = Array.from({ length: size }, (_, slot) => slot).sort(
                (a, b) => counts[b] - counts[a]
            );
            const top = byCount.slice(0, cap).map((slot) => {
                const key = keys[slot];
                // decode the 32-bit key with alpha in the low byte
                const r = (key >>> 24) & 0xff;
                const g = (key >>> 16) & 0xff;
                const b = (key >>> 8) & 0xff;
                const a = key & 0xff;
                const hex = formatHexRgb(r, g, b);
                return {
                    hex,
                    a,
                    hsl: rgbToHsl(r, g, b),
                    freq: counts[slot],
                    centerWeight: centerWeights[slot],
                    edgeWeight: edgeWeights[slot],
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

/** Side of the tiles a large image is read in; the weight sums depend on their order. */
const SCAN_TILE = 1024;
/** Rows counted between looks at the clock, and the milliseconds a turn takes. */
const TURN_ROWS = 32;
const TURN_MS = 8;

/** Resolves in a new task. Timers would hold a loop back: 4 ms each once they nest. */
function nextTurn(): Promise<void> {
    return new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
            port1.close();
            resolve();
        };
        port2.postMessage(null);
    });
}

/**
 * Scan an image tile by tile, letting the page take a turn every few milliseconds. An image of a
 * single tile is counted in one go, which is short. `read` returns the RGBA bytes of a part of the
 * image. Resolves null once `isCurrent` says the scan is no longer wanted.
 */
export async function scanSwatchesInTurns(
    width: number,
    height: number,
    read: (x: number, y: number, width: number, height: number) => Uint8ClampedArray,
    isCurrent: () => boolean
): Promise<ImageSwatchScan | null> {
    const scanner = createImageSwatchScanner(width, height);
    const isSingleTile = width <= SCAN_TILE && height <= SCAN_TILE;
    const takeTurns = createYielder(TURN_MS, nextTurn);
    for (let y = 0; y < height; y += SCAN_TILE) {
        for (let x = 0; x < width; x += SCAN_TILE) {
            const w = Math.min(SCAN_TILE, width - x);
            const h = Math.min(SCAN_TILE, height - y);
            const pixels = read(x, y, w, h);
            for (let row = 0; row < h; row += TURN_ROWS) {
                const rows = pixels.subarray(row * w * 4, (row + TURN_ROWS) * w * 4);
                scanner.addTile(rows, x, y + row, w);
                if (isSingleTile) continue;
                await takeTurns();
                if (!isCurrent()) return null;
            }
        }
    }
    // Sorting the colors is the longest single step, so it gets a turn of its own.
    await nextTurn();
    return isCurrent() ? scanner.finish() : null;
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
