import { createCenterEdgeWeight } from './regionWeighting.ts';
import { MessageError } from './messageError.ts';
import { areaForSize, countMarkedColors, type ImportantArea } from './importantArea.ts';
import { measureShadingBorders, type ShadingBorders } from './shadingBorders.ts';

/** Image-space detail warnings; neither value means the pixel must be removed. */
export const PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER = 1;
export const PRINTABLE_FEATURE_NO_SUPPORT = 2;

export interface PrintableFeatureColorStat {
    hex: string;
    count: number;
    centerWeight: number;
    edgeWeight: number;
    /** Pixels inside the important area; set only when one is marked. */
    markedCount?: number;
}

export interface PrintableFeatureDiagnostics {
    sourceOpaquePixelCount: number;
    printableOpaquePixelCount: number;
    reassignedPixelCount: number;
    unsupportedPixelCount: number;
    changedPixelCount: number;
    affectedFraction: number;
    sourceColorCount: number;
    printableColorCount: number;
    lostColorCount: number;
    omittedPixelCount: number;
    eligibleSpeckPixelCount: number;
    retainedRiskPixelCount: number;
    omitAtRiskPixels: boolean;
    effectiveDiameterPixels: number;
    lineWidthMm: number;
    pixelSizeMm: number;
}

/** The pixels a print is planned and built from. Only omitted specks make them depend on its size. */
export interface PrintablePicture {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    colorStats: PrintableFeatureColorStat[];
    /** Where the printable colors touch, for Keep shading; only when asked for. */
    shadingBorders?: ShadingBorders;
    /** The fingerprint's state after `data`, so another size needs no second pass over it. */
    pixelHash: number;
}

/** Which pixels are too thin for the line width at this pixel size. */
export interface PrintableWarnings {
    changeMask: Uint8Array;
    diagnostics: PrintableFeatureDiagnostics;
}

/** A picture with the fingerprint of the settings it was analyzed for. */
export interface AnalyzedPicture extends PrintablePicture {
    fingerprint: string;
}

export interface PrintableFeatureSimulation extends AnalyzedPicture, PrintableWarnings {}

/**
 * Keep large pixel buffers directly accessible to Kromacut while excluding
 * them from generic object enumeration. React's development performance
 * instrumentation recursively inspects changed props; enumerating a
 * megapixel typed array there can block the UI and allocate gigabytes.
 */
export function concealPrintableFeatureBuffers<
    T extends { data?: Uint8ClampedArray; changeMask?: Uint8Array },
>(value: T): T {
    for (const key of ['data', 'changeMask'] as const) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (descriptor?.enumerable) {
            Object.defineProperty(value, key, { ...descriptor, enumerable: false });
        }
    }
    return value;
}

export interface PrintSize {
    pixelSizeMm: number;
    lineWidthMm: number;
}

interface PictureOptions {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    /** Also measure where the printable colors touch. */
    measureShading?: boolean;
    /** The marked part of this image, to count each color inside it. */
    importantArea?: ImportantArea | null;
}

interface PrintableFeatureOptions extends PictureOptions, PrintSize {
    omitAtRiskPixels?: boolean;
    /**
     * A precomputed `printableCorePixels` mask for the same data and line diameter, so a caller
     * that also needs the mask computes it once.
     */
    coreMask?: Uint8Array;
}

function sameRgb(data: Uint8ClampedArray, firstPixel: number, secondPixel: number): boolean {
    const first = firstPixel * 4;
    const second = secondPixel * 4;
    return (
        data[first] === data[second] &&
        data[first + 1] === data[second + 1] &&
        data[first + 2] === data[second + 2]
    );
}

function rgbKey(data: Uint8ClampedArray, pixel: number): number {
    const offset = pixel * 4;
    return (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
}

function keyToHex(key: number): string {
    return `#${key.toString(16).padStart(6, '0')}`;
}

const COMPONENT_ENCLOSED = 1;
const COMPONENT_HAS_CORE = 2;
const COMPONENT_HAS_ROBUST_NEIGHBOR = 4;
const COMPONENT_COMPACT = 8;
const COMPONENT_ELIGIBLE_SPECK = 16;

/** Packed columns avoid allocating an object for every speck in a noisy image. */
interface ColorComponents {
    count: number;
    colors: Uint32Array;
    flags: Uint8Array;
    surrounding: Int32Array;
}

/**
 * Per-pixel core mask: 1 where a line of `effectiveDiameterPixels` fits inside the pixel's
 * exact-color region, measured against actual pixel edges, including positions between pixel
 * centers. The half-pixel lattice contains each edge's endpoints and midpoint, so distances on it
 * are exact distances to the raster boundary at every sampled position. This preserves
 * even-width and diagonal regions that a rounded pixel-center inset loses. Each lattice point
 * belongs to the pixel at `floor(x / 2), floor(y / 2)`; transparent pixels are never cores.
 *
 * With `closedCells`, a core point marks every pixel whose closed cell (its center, edges and
 * corners) contains it instead, so the mask is symmetric. A core point is never on a boundary,
 * so all pixels around it share its color region: both masks give every component a core
 * exactly when it has a core point.
 *
 * Only "at least the line's radius away" matters, not the distance itself. So each lattice point
 * gets the number of rows up and down in which the nearest boundary point of its own row still
 * leaves no room, and two sweeps, down and up, carry those numbers from row to row. That is a few
 * integer steps per point along the rows, at one byte per point for lines up to 255 pixels wide.
 */
export function printableCorePixels(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    effectiveDiameterPixels: number,
    closedCells = false
): Uint8Array {
    const cores = new Uint8Array(width * height);
    if (effectiveDiameterPixels <= 1) {
        // Every pixel center is half a pixel (one lattice unit) from its edges.
        for (let pixel = 0; pixel < cores.length; pixel++) {
            if (data[pixel * 4 + 3] !== 0) cores[pixel] = 1;
        }
        return cores;
    }

    // One lattice unit is half a pixel, so the radius in lattice units equals the requested line
    // diameter in pixels. No integer inset rounding applies.
    const requiredDistanceSquared = effectiveDiameterPixels * effectiveDiameterPixels;
    const fits = (distanceSquared: number) => distanceSquared + 1e-9 >= requiredDistanceSquared;
    // No point is farther from the image border than this.
    const deepest = Math.min(width, height);
    if (!fits(deepest * deepest)) return cores;

    const gridWidth = width * 2 + 1;
    const lastRow = height * 2;
    // Row distances from `span` on leave room in every row.
    const span = Math.ceil(effectiveDiameterPixels);
    const Rows = span <= 0xff ? Uint8Array : Uint16Array;
    // For each row distance, how many rows (its own included) have no room.
    const blocked = new Rows(span + 1);
    for (let distance = 0, rows = span + 1; distance <= span; distance++) {
        while (rows > 0 && fits(distance * distance + (rows - 1) * (rows - 1))) rows--;
        blocked[distance] = rows;
    }
    const grid = new Rows(gridWidth * (lastRow + 1));
    grid.fill(blocked[0], 0, gridWidth);
    grid.fill(blocked[0], lastRow * gridWidth);

    // Regions as one number per pixel: the color, or 0 where transparent.
    const readRegions = (y: number, regions: Uint32Array) => {
        for (let x = 0, at = y * width * 4; x < width; x++, at += 4) {
            regions[x] =
                data[at + 3] === 0
                    ? 0
                    : 0x1000000 | (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
        }
    };
    let above = new Uint32Array(width);
    let below = new Uint32Array(width);
    readRegions(0, below);
    // Distance to the nearest boundary point in the row; first only whether the point is one.
    const distances = new Rows(gridWidth);
    for (let y = 1; y < lastRow; y++) {
        distances.fill(0);
        distances[0] = distances[gridWidth - 1] = 1;
        if (y % 2 === 1) {
            for (let x = 1; x < width; x++) {
                if (below[x - 1] !== below[x]) distances[x * 2] = 1;
            }
        } else {
            [above, below] = [below, above];
            readRegions(y / 2, below);
            // Horizontal boundary segments with their endpoints, and the endpoints of vertical
            // segments arriving from either row.
            let previousAbove = above[0];
            let previousBelow = below[0];
            if (previousAbove !== previousBelow) distances[1] = 1;
            for (let x = 1; x < width; x++) {
                const a = above[x];
                const b = below[x];
                if (a !== b) distances[x * 2 + 1] = 1;
                if (a !== b || a !== previousAbove || b !== previousBelow) distances[x * 2] = 1;
                previousAbove = a;
                previousBelow = b;
            }
        }
        let distance = span;
        for (let x = 0; x < gridWidth; x++) {
            distance = distances[x] ? 0 : distance < span ? distance + 1 : span;
            distances[x] = distance;
        }
        const row = y * gridWidth;
        for (let x = gridWidth - 1; x >= 0; x--) {
            if (distances[x] <= distance) distance = distances[x];
            else distance++;
            const own = blocked[distance];
            const carried = grid[row - gridWidth + x] - 1;
            grid[row + x] = carried > own ? carried : own;
        }
    }

    for (let y = lastRow - 1; y > 0; y--) {
        const row = y * gridWidth;
        const pixelRow = (y >> 1) * width;
        // In closed-cell mode a point on an edge also belongs to the pixels above and to the left.
        const alsoAbove = closedCells && y % 2 === 0;
        for (let x = 0; x < gridWidth; x++) {
            const carried = grid[row + gridWidth + x] - 1;
            if (carried > grid[row + x]) grid[row + x] = carried;
            if (grid[row + x] > 0) continue;
            const pixel = pixelRow + (x >> 1);
            if (data[pixel * 4 + 3] === 0) continue;
            cores[pixel] = 1;
            const alsoLeft = closedCells && x % 2 === 0;
            if (alsoLeft) cores[pixel - 1] = 1;
            if (alsoAbove) cores[pixel - width] = 1;
            if (alsoLeft && alsoAbove) cores[pixel - width - 1] = 1;
        }
    }
    return cores;
}

/** A component has a core when any of its pixels is in the core mask. */
function markComponentCores(
    componentIds: Int32Array,
    components: ColorComponents,
    coreMask: Uint8Array
): void {
    for (let pixel = 0; pixel < coreMask.length; pixel++) {
        if (!coreMask[pixel]) continue;
        const componentId = componentIds[pixel];
        if (componentId >= 0) components.flags[componentId] |= COMPONENT_HAS_CORE;
    }
}

function printSize({ pixelSizeMm, lineWidthMm }: PrintSize): PrintSize {
    return {
        pixelSizeMm: Number.isFinite(pixelSizeMm) ? Math.max(0.001, pixelSizeMm) : 0.1,
        lineWidthMm: Number.isFinite(lineWidthMm) ? Math.max(0.001, lineWidthMm) : 0.42,
    };
}

/** Identifies a picture's pixels together with the settings they were analyzed for. */
export function printableFingerprint(
    { width, height, pixelHash }: Pick<PrintablePicture, 'width' | 'height' | 'pixelHash'>,
    size: PrintSize,
    omitAtRiskPixels: boolean
): string {
    const { pixelSizeMm, lineWidthMm } = printSize(size);
    let hash = pixelHash;
    const update = (value: number) => {
        hash = Math.imul(hash ^ value, 0x01000193) >>> 0;
    };

    const metadata = `${width}:${height}:${pixelSizeMm}:${lineWidthMm}:${omitAtRiskPixels ? 1 : 0}:v3`;
    for (let index = 0; index < metadata.length; index++) update(metadata.charCodeAt(index));
    return `printable-v1-${hash.toString(16).padStart(8, '0')}`;
}

function checkImageSize({ width, height, data }: PictureOptions): void {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
        throw new MessageError('messages:model.detailDimensions');
    }
    if (data.length !== width * height * 4) {
        throw new MessageError('messages:model.detailPixels');
    }
}

/** Count and weigh the colors of printable pixels, and measure where they touch. */
export function describePrintablePicture(options: PictureOptions): PrintablePicture {
    checkImageSize(options);
    const { width, height, data } = options;
    const spatialWeightFor = createCenterEdgeWeight(width, height);
    const spatialWeights = { center: 0, edge: 0 };
    const stats = new Map<number, Omit<PrintableFeatureColorStat, 'hex'>>();
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const pixel = y * width + x;
            if (data[pixel * 4 + 3] === 0) continue;
            const key = rgbKey(data, pixel);
            spatialWeightFor(x, y, spatialWeights);
            const existing = stats.get(key);
            if (existing) {
                existing.count++;
                existing.centerWeight += spatialWeights.center;
                existing.edgeWeight += spatialWeights.edge;
            } else {
                stats.set(key, {
                    count: 1,
                    centerWeight: spatialWeights.center,
                    edgeWeight: spatialWeights.edge,
                });
            }
        }
    }

    const marked = areaForSize(options.importantArea, options);
    const markedCounts = marked && countMarkedColors(data, marked);
    const colorStats = [...stats.entries()]
        .sort(([left], [right]) => left - right)
        .map(([key, stat]) => ({
            hex: keyToHex(key),
            ...stat,
            ...(markedCounts ? { markedCount: markedCounts.get(key) ?? 0 } : {}),
        }));
    let pixelHash = 0x811c9dc5;
    for (let index = 0; index < data.length; index++) {
        pixelHash = Math.imul(pixelHash ^ data[index], 0x01000193);
    }
    return {
        width,
        height,
        data,
        colorStats,
        ...(options.measureShading && {
            shadingBorders: measureShadingBorders({ data, width, height }, colorStats, marked),
        }),
        pixelHash,
    };
}

/** Everything about the printable pixels at one size: the picture and its warnings. */
export function simulatePrintableFeatures(
    options: PrintableFeatureOptions
): PrintableFeatureSimulation {
    const { data, ...warnings } = findPrintableWarnings(options);
    const picture = describePrintablePicture({
        ...options,
        data: data ?? new Uint8ClampedArray(options.data),
    });
    return {
        ...picture,
        ...warnings,
        fingerprint: printableFingerprint(picture, options, options.omitAtRiskPixels === true),
    };
}

/**
 * Flag thin image-space regions and optionally remove only tiny isolated colors.
 * RGB boundaries are not physical extrusion boundaries: stacked layers and variable-width
 * slicer paths can preserve detail that has no full-width core in this image. Warnings
 * therefore never imply removal. Whole 8-connected components with a core are preserved;
 * long thin paths, junctions, transparency-adjacent detail and image-edge detail also remain.
 * Cleanup is limited to colors whose every component is smaller than the selected line width
 * in every direction and enclosed by one robust original neighbor component. Replacements
 * use original categorical colors and never alter alpha or cascade into other replacements.
 * The result has `data`, the cleaned-up pixels, only with cleanup on.
 */
export function findPrintableWarnings(
    options: PrintableFeatureOptions
): PrintableWarnings & { data?: Uint8ClampedArray } {
    checkImageSize(options);
    const { width, height, data } = options;
    const { pixelSizeMm, lineWidthMm } = printSize(options);
    const effectiveDiameterPixels = lineWidthMm / pixelSizeMm;
    const omitAtRiskPixels = options.omitAtRiskPixels === true;
    const pixelCount = width * height;
    const componentIds = new Int32Array(pixelCount);
    componentIds.fill(-1);
    const components: ColorComponents = {
        count: 0,
        colors: new Uint32Array(pixelCount),
        flags: new Uint8Array(pixelCount),
        surrounding: new Int32Array(pixelCount),
    };
    components.surrounding.fill(-1);
    const queue = new Int32Array(pixelCount);
    const sourceColors = new Set<number>();
    let sourceOpaquePixelCount = 0;
    const diameterSquared = effectiveDiameterPixels * effectiveDiameterPixels;

    for (let start = 0; start < pixelCount; start++) {
        if (data[start * 4 + 3] === 0 || componentIds[start] >= 0) continue;
        const startX = start % width;
        const startY = Math.floor(start / width);
        const componentId = components.count++;
        const color = rgbKey(data, start);
        components.colors[componentId] = color;
        sourceColors.add(color);
        let minX = startX;
        let maxX = startX;
        let minY = startY;
        let maxY = startY;
        let enclosed = true;
        let queueHead = 0;
        let queueTail = 1;
        queue[0] = start;
        componentIds[start] = componentId;

        while (queueHead < queueTail) {
            const pixel = queue[queueHead++];
            const x = pixel % width;
            const y = Math.floor(pixel / width);
            sourceOpaquePixelCount++;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
                enclosed = false;
            }

            // Corner-touching pixels belong together, especially diagonal linework.
            for (let dy = -1; dy <= 1; dy++) {
                const neighborY = y + dy;
                if (neighborY < 0 || neighborY >= height) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    const neighborX = x + dx;
                    if (neighborX < 0 || neighborX >= width) continue;
                    const neighbor = neighborY * width + neighborX;
                    if (data[neighbor * 4 + 3] === 0) {
                        enclosed = false;
                    } else if (componentIds[neighbor] < 0 && sameRgb(data, pixel, neighbor)) {
                        componentIds[neighbor] = componentId;
                        queue[queueTail++] = neighbor;
                    }
                }
            }
        }
        const spanX = maxX - minX + 1;
        const spanY = maxY - minY + 1;
        components.flags[componentId] =
            (enclosed ? COMPONENT_ENCLOSED : 0) |
            (spanX * spanX + spanY * spanY + 1e-9 < diameterSquared ? COMPONENT_COMPACT : 0);
    }

    const coreMask =
        options.coreMask?.length === pixelCount
            ? options.coreMask
            : printableCorePixels(data, width, height, effectiveDiameterPixels);
    markComponentCores(componentIds, components, coreMask);

    // Examine original neighbors only. A replacement must not make another color
    // eligible, and separate neighbors of the same RGB are still ambiguous.
    for (let pixel = 0; pixel < pixelCount; pixel++) {
        const componentId = componentIds[pixel];
        if (componentId < 0 || (components.flags[componentId] & COMPONENT_HAS_CORE) !== 0) continue;
        const x = pixel % width;
        const y = Math.floor(pixel / width);
        for (let dy = -1; dy <= 1; dy++) {
            const neighborY = y + dy;
            if (neighborY < 0 || neighborY >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const neighborX = x + dx;
                if (neighborX < 0 || neighborX >= width) continue;
                const neighborId = componentIds[neighborY * width + neighborX];
                if (neighborId < 0 || neighborId === componentId) continue;
                if ((components.flags[neighborId] & COMPONENT_HAS_CORE) !== 0) {
                    components.flags[componentId] |= COMPONENT_HAS_ROBUST_NEIGHBOR;
                }
                if (components.surrounding[componentId] === -1) {
                    components.surrounding[componentId] = neighborId;
                } else if (components.surrounding[componentId] !== neighborId) {
                    components.surrounding[componentId] = -2;
                }
            }
        }
    }

    const protectedColors = new Set<number>();
    for (let id = 0; id < components.count; id++) {
        const flags = components.flags[id];
        const surrounding = components.surrounding[id];
        const eligibleSpeck =
            (flags & COMPONENT_HAS_CORE) === 0 &&
            (flags & COMPONENT_ENCLOSED) !== 0 &&
            (flags & COMPONENT_COMPACT) !== 0 &&
            surrounding >= 0 &&
            (components.flags[surrounding] & COMPONENT_HAS_CORE) !== 0;
        if (eligibleSpeck) components.flags[id] |= COMPONENT_ELIGIBLE_SPECK;
        // This setting omits tiny isolated colors, not selected fragments of a
        // color that also forms useful larger regions elsewhere in the image.
        if (!eligibleSpeck) protectedColors.add(components.colors[id]);
    }

    const output = omitAtRiskPixels ? new Uint8ClampedArray(data) : undefined;
    const changeMask = new Uint8Array(pixelCount);
    let reassignedPixelCount = 0;
    let unsupportedPixelCount = 0;
    let eligibleSpeckPixelCount = 0;
    let omittedPixelCount = 0;

    for (let pixel = 0; pixel < pixelCount; pixel++) {
        const offset = pixel * 4;
        if (data[offset + 3] === 0) continue;
        const componentId = componentIds[pixel];
        const flags = components.flags[componentId];
        if ((flags & COMPONENT_HAS_CORE) !== 0) continue;
        if ((flags & COMPONENT_HAS_ROBUST_NEIGHBOR) !== 0) {
            changeMask[pixel] = PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER;
            reassignedPixelCount++;
        } else {
            changeMask[pixel] = PRINTABLE_FEATURE_NO_SUPPORT;
            unsupportedPixelCount++;
        }
        if (
            (flags & COMPONENT_ELIGIBLE_SPECK) === 0 ||
            protectedColors.has(components.colors[componentId])
        )
            continue;
        eligibleSpeckPixelCount++;
        if (output) {
            const replacement = components.colors[components.surrounding[componentId]];
            output[offset] = (replacement >>> 16) & 0xff;
            output[offset + 1] = (replacement >>> 8) & 0xff;
            output[offset + 2] = replacement & 0xff;
            omittedPixelCount++;
        }
    }

    // Cleanup replaces every pixel of a color that is not protected, always with one that is.
    const printableColorCount = omitAtRiskPixels ? protectedColors.size : sourceColors.size;
    const changedPixelCount = reassignedPixelCount + unsupportedPixelCount;

    return {
        ...(output && { data: output }),
        changeMask,
        diagnostics: {
            sourceOpaquePixelCount,
            printableOpaquePixelCount: sourceOpaquePixelCount,
            reassignedPixelCount,
            unsupportedPixelCount,
            changedPixelCount,
            affectedFraction:
                sourceOpaquePixelCount > 0 ? changedPixelCount / sourceOpaquePixelCount : 0,
            sourceColorCount: sourceColors.size,
            printableColorCount,
            lostColorCount: sourceColors.size - printableColorCount,
            omittedPixelCount,
            eligibleSpeckPixelCount,
            retainedRiskPixelCount: changedPixelCount - omittedPixelCount,
            omitAtRiskPixels,
            effectiveDiameterPixels,
            lineWidthMm,
            pixelSizeMm,
        },
    };
}
