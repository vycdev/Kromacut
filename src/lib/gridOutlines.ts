import { growableInt32 } from './growable.ts';
import type { GridRectangles, RectangleOutline, VertexSet } from './gridRectangles.ts';
import { lowestBit, type PixelBits } from './pixelBits.ts';

// Outline directions 0..3: +x, +y, -x, -y. Direction d leaves a vertex with the solid pixel at
// offset (SOLID_DX[d], SOLID_DY[d]).
const SOLID_DX = [0, -1, -1, 0];
const SOLID_DY = [0, 0, -1, -1];

/** Every outline of a mask's 4-connected regions, as the rectangle corners along it. */
export interface GridOutlines {
    regionCount: number;
    /** The region of a rectangle. */
    regionOf(rectangle: number): number;
    xs: Int32Array;
    ys: Int32Array;
    /** Where each loop starts in `xs` and `ys`, and where the last one ends. */
    loopStarts: Int32Array;
    /** The loops of each region, its outer outline first, between these places in `regionLoops`. */
    regionStarts: Int32Array;
    regionLoops: Int32Array;
}

function find(parent: Int32Array, item: number) {
    while (parent[item] !== item) {
        parent[item] = parent[parent[item]];
        item = parent[item];
    }
    return item;
}

/** Follows outlines from corner to corner, keeping the solid pixels on the same side. */
class OutlineWalk {
    readonly xs = growableInt32();
    readonly ys = growableInt32();
    /** The corners already walked past. */
    readonly passed: Int32Array;
    private readonly pixels: PixelBits;
    private readonly corners: VertexSet;
    private startX = 0;
    private startY = 0;
    private x = 0;
    private y = 0;
    private direction = 0;

    constructor(pixels: PixelBits, corners: VertexSet) {
        this.pixels = pixels;
        this.corners = corners;
        this.passed = new Int32Array(corners.bits.length);
    }

    start(x: number, y: number, direction: number) {
        this.startX = this.x = x;
        this.startY = this.y = y;
        this.direction = direction;
    }

    /** Pixels walked past so far, on all outlines. */
    steps = 0;

    /** Walks on until `steps` reaches `limit`. Returns whether the outline is closed. */
    advance(limit: number) {
        const { xs, ys, passed, startX, startY } = this;
        const { bits: corners, stride } = this.corners;
        const { bits, height } = this.pixels;
        let { x, y, direction } = this;
        const isSolid = (x: number, y: number) =>
            x >= 0 &&
            y >= 0 &&
            y < height &&
            ((bits[y * stride + (x >> 5)] >>> (x & 31)) & 1) !== 0;
        while (this.steps < limit) {
            xs.push(x);
            ys.push(y);
            passed[y * stride + (x >> 5)] |= 1 << (x & 31);
            const fromX = x;
            const fromY = y;
            if (direction === 1 || direction === 3) {
                const step = direction === 1 ? 1 : -1;
                let word = y * stride + (x >> 5);
                do {
                    y += step;
                    word += step * stride;
                } while (((corners[word] >>> (x & 31)) & 1) === 0);
            } else {
                const row = y * stride;
                const step = direction === 0 ? 1 : -1;
                do x += step;
                while (((corners[row + (x >> 5)] >>> (x & 31)) & 1) === 0);
            }
            this.steps += Math.abs(x - fromX) + Math.abs(y - fromY);
            // Turn where the solid side ends, or where the empty side does.
            const other = (direction + 3) & 3;
            if (!isSolid(x + SOLID_DX[direction], y + SOLID_DY[direction])) {
                direction = (direction + 1) & 3;
            } else if (isSolid(x + SOLID_DX[other], y + SOLID_DY[other])) direction = other;
            if (x === startX && y === startY) return true;
        }
        this.x = x;
        this.y = y;
        this.direction = direction;
        return false;
    }
}

/**
 * Finds the regions and traces their outlines, outer ones counter-clockwise and holes clockwise
 * in the x-right, y-up sense. No two regions may touch at a corner. Then rectangles belong to one
 * region when they share a corner, and every turn of an outline is a corner. Regions, and the
 * holes in each, come in the order of their first pixel.
 */
export function* traceOutlines(
    pixels: PixelBits,
    rectangles: GridRectangles,
    corners: VertexSet,
    outline: RectangleOutline,
    pauseWork: number
): Generator<void, GridOutlines> {
    const parent = new Int32Array(rectangles.count);
    const rectangleAt = new Int32Array(corners.count).fill(-1);
    let work = 0;
    for (let rectangle = 0; rectangle < parent.length; rectangle++) {
        parent[rectangle] = rectangle;
        const count = outline.collect(rectangle);
        const { places } = outline;
        for (let i = 0; i < count; i++) {
            const other = rectangleAt[places[i]];
            if (other < 0) rectangleAt[places[i]] = rectangle;
            else {
                const a = find(parent, other);
                const b = find(parent, rectangle);
                if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
            }
        }
        work += count;
        if (work >= pauseWork) {
            work = 0;
            yield;
        }
    }

    const { stride, height, bits } = pixels;
    const walk = new OutlineWalk(pixels, corners);
    const loopStarts = growableInt32();
    const loopRegions = growableInt32();
    const regionOfRoot = new Int32Array(parent.length);
    let regionCount = 0;
    let pauseAt = pauseWork;
    for (let y = 0; y <= height; y++) {
        let aboveCarry = 0;
        let belowCarry = 0;
        for (let word = y * stride; word < (y + 1) * stride; word++) {
            const above = y > 0 ? bits[word - stride] : 0;
            const below = y < height ? bits[word] : 0;
            const aboveLeft = (above << 1) | aboveCarry;
            const belowLeft = (below << 1) | belowCarry;
            aboveCarry = above >>> 31;
            belowCarry = below >>> 31;
            // An outline's first vertex in reading order has one pixel unlike the other three.
            const starts = ~(above ^ aboveLeft) & ~(above ^ belowLeft) & (above ^ below);
            for (;;) {
                const left = starts & ~walk.passed[word];
                if (left === 0) break;
                const x = ((word - y * stride) << 5) + lowestBit(left);
                const root = find(parent, rectangleAt[corners.placeOf(x, y)]);
                const isOuter = (below & left & -left) !== 0;
                if (isOuter) regionOfRoot[root] = regionCount++;
                loopRegions.push(regionOfRoot[root]);
                loopStarts.push(walk.xs.length);
                walk.start(x, y, isOuter ? 0 : 1);
                while (!walk.advance(pauseAt)) {
                    pauseAt = walk.steps + pauseWork;
                    yield;
                }
            }
        }
        walk.steps += stride;
        if (walk.steps >= pauseAt) {
            pauseAt = walk.steps + pauseWork;
            yield;
        }
    }
    const loopCount = loopStarts.length;
    loopStarts.push(walk.xs.length);

    const regionStarts = new Int32Array(regionCount + 1);
    for (let loop = 0; loop < loopCount; loop++) regionStarts[loopRegions.data[loop] + 1]++;
    for (let region = 0; region < regionCount; region++) {
        regionStarts[region + 1] += regionStarts[region];
    }
    const filled = regionStarts.slice();
    const regionLoops = new Int32Array(loopCount);
    // A region's outer outline comes first: it starts at the region's first pixel.
    for (let loop = 0; loop < loopCount; loop++) {
        regionLoops[filled[loopRegions.data[loop]]++] = loop;
    }
    return {
        regionCount,
        regionOf: (rectangle) => regionOfRoot[find(parent, rectangle)],
        xs: walk.xs.data,
        ys: walk.ys.data,
        loopStarts: loopStarts.data,
        regionStarts,
        regionLoops,
    };
}
