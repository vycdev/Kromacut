import type { SmoothMeshingStrength } from '../types/index.ts';
import { SMOOTH_PRESETS } from './gridSmoothing.ts';
import { growableFloat64, growableInt32, PagedInt32 } from './growable.ts';
import { createCapTriangulator, SMOOTHING_STEP, type MeshYieldOptions } from './meshing.ts';
import { nextAnimationFrame } from './yield.ts';

export type Rect = { x: number; y: number; w: number; h: number };
type Labels = Uint32Array | Uint16Array | Uint8Array;

/** Loops over single values check for a due yield this often. */
export const YIELD_CHECK_EVERY = 1 << 14;
/** Keep each synchronous triangulation bounded, including successful caps. */
export const MAX_CAP_BOUNDARY_VERTICES = 1024;

export function createYield(options: MeshYieldOptions) {
    let lastYield = performance.now();
    return async () => {
        if (performance.now() - lastYield < (options.yieldIntervalMs ?? 8)) return;
        await (options.onYield ?? nextAnimationFrame)();
        lastYield = performance.now();
    };
}

/** Moved grid vertices: `at` holds a vertex's place in `positions` plus one, or 0 if it stays. */
interface MovedVertices {
    at: PagedInt32;
    /** An x/y pair per place. */
    positions: Float64Array;
}

/**
 * Relaxes the grid vertices along color boundaries, which include transparency. Junctions stay
 * put instead of being pulled toward one of their branches, so a vertex moves when exactly two
 * boundary edges meet there.
 */
async function smoothBoundaries(
    labels: Labels,
    width: number,
    height: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions,
    maybeYield: () => Promise<void>
): Promise<MovedVertices> {
    const { maxMove, iterations, relaxation, finalRelaxation } =
        SMOOTH_PRESETS[strength === 'none' ? 'medium' : strength];
    const report = async (progress: number) => {
        options.onProgress?.({ phase: 'smoothing', label: SMOOTHING_STEP, progress });
        await maybeYield();
    };
    const stride = width + 1;
    const at = new PagedInt32(stride * (height + 1));
    const start = growableFloat64();
    // Two grid vertices per place, then their places; -1 where the vertex is a junction.
    const neighbors = growableInt32();
    // Hot loops stand in functions of their own: engines optimize those better than async ones.
    const scanRow = (y: number) => {
        // Two rows of cells around this row of vertices; outside the image counts as empty.
        const above = y > 0 ? (y - 1) * width : -1;
        const below = y < height ? y * width : -1;
        let nw = 0;
        let sw = 0;
        for (let x = 0; x <= width; x++) {
            const ne = above >= 0 && x < width ? labels[above + x] : 0;
            const se = below >= 0 && x < width ? labels[below + x] : 0;
            const up = nw !== ne;
            const down = sw !== se;
            const left = nw !== sw;
            const right = ne !== se;
            nw = ne;
            sw = se;
            if (!up && !down && !left) continue;
            const id = y * stride + x;
            start.push(x);
            start.push(y);
            at.set(id, start.length / 2);
            if (Number(up) + Number(down) + Number(left) + Number(right) === 2) {
                neighbors.push(up ? id - stride : down ? id + stride : id - 1);
                neighbors.push(right ? id + 1 : left ? id - 1 : id + stride);
            } else {
                neighbors.push(-1);
                neighbors.push(-1);
            }
        }
    };
    for (let y = 0; y <= height; y++) {
        scanRow(y);
        await report((0.09 * (y + 1)) / (height + 1));
    }
    const count = start.length / 2;
    const linkPlaces = (from: number, to: number) => {
        const places = neighbors.data;
        for (let i = from; i < to; i++) if (places[i] >= 0) places[i] = at.get(places[i]) - 1;
    };
    for (let from = 0; from < count * 2; from += YIELD_CHECK_EVERY) {
        linkPlaces(from, Math.min(count * 2, from + YIELD_CHECK_EVERY));
        await maybeYield();
    }
    await report(0.1);

    const origin = start.data;
    let positions = origin.slice(0, count * 2);
    let next = positions.slice();
    const relax = (from: number, to: number, amount: number) => {
        const places = neighbors.data;
        for (let i = from; i < to; i += 2) {
            if (places[i] < 0) continue;
            const a = places[i] * 2;
            const b = places[i + 1] * 2;
            const x = positions[i];
            const y = positions[i + 1];
            let targetX = x + ((positions[a] + positions[b]) / 2 - x) * amount;
            let targetY = y + ((positions[a + 1] + positions[b + 1]) / 2 - y) * amount;
            const dx = targetX - origin[i];
            const dy = targetY - origin[i + 1];
            // The exact length is slow to compute, and only matters near the limit or past it.
            if (dx * dx + dy * dy > maxMove * maxMove * 0.999) {
                const distance = Math.hypot(dx, dy);
                if (distance > maxMove) {
                    const scale = maxMove / distance;
                    targetX = origin[i] + dx * scale;
                    targetY = origin[i + 1] + dy * scale;
                }
            }
            next[i] = Math.max(0, Math.min(width, targetX));
            next[i + 1] = Math.max(0, Math.min(height, targetY));
        }
    };
    for (let iteration = 0; iteration < iterations; iteration++) {
        const amount = iteration === iterations - 1 ? finalRelaxation : relaxation;
        for (let from = 0; from < count * 2; from += 512) {
            relax(from, Math.min(count * 2, from + 512), amount);
            await report(0.1 + (0.9 * (iteration + from / (count * 2))) / iterations);
        }
        [positions, next] = [next, positions];
    }
    await report(1);
    return { at, positions };
}

/** Polygon side `corner` leaves corner `corner`: directions of the sides before and after it. */
const INCOMING = [2, 3, 0, 1];
const OUTGOING = [1, 2, 3, 0];
/** Up, right, down, left: from a repaired corner to each of its diamond's points. */
const DIRECTION_X = [0, 1, 0, -1];
const DIRECTION_Y = [-1, 0, 1, 0];

/** `Outline.across` for an edge between two pieces of one cell. */
export const WITHIN_CELL = -2;

/** One cap outline, reused for every cap: read it before writing the next. */
export class Outline {
    /**
     * A mask that joins different classes can hold two diagonal cells without the other two at a
     * corner the label repair left alone. With the mask given here, each side gets its own point
     * there, so the shell touches itself along a line, as separate class shells did, instead of
     * four walls sharing an edge. The east side's points are numbered after all others.
     */
    contacts?: Uint8Array;
    count = 0;
    readonly ids = new Int32Array(MAX_CAP_BOUNDARY_VERTICES);
    /** Coordinates in output units. */
    readonly xs = new Float64Array(MAX_CAP_BOUNDARY_VERTICES);
    readonly ys = new Float64Array(MAX_CAP_BOUNDARY_VERTICES);
    /** The cell across the edge that leaves each point, or negative for none. */
    readonly across = new Int32Array(MAX_CAP_BOUNDARY_VERTICES);
}

/**
 * The XY tessellation shared by every class, the carrier and the export solids: smoothed grid
 * vertices plus the diamonds that connect repeated diagonal classes. Each pixel's polygon belongs
 * to that pixel alone. Points are numbered: grid vertices first, then four per diamond.
 */
export type FlatPaintTessellation = Awaited<ReturnType<typeof createFlatPaintTessellation>>;

export async function createFlatPaintTessellation(
    labels: Labels,
    width: number,
    height: number,
    pixelSize: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions
) {
    const maybeYield = createYield(options);
    const stride = width + 1;
    const gridPointCount = stride * (height + 1);
    const moved =
        strength === 'none'
            ? undefined
            : await smoothBoundaries(labels, width, height, strength, options, maybeYield);

    // A repeated diagonal class must connect across an edge, not a zero-width
    // contact. Assign a small shared diamond to one incident cell. The other
    // cells trim that same diamond from their corners; no mask is independently
    // expanded, and no whole source pixel is recolored or added.
    /** Per grid vertex, its diamond's number plus one, or 0. */
    const diamondAt = new PagedInt32(gridPointCount);
    /** Per diamond, its grid vertex. */
    const centers = growableInt32();
    const owners = growableInt32();
    const specialCells = new Uint8Array(width * height);
    const repairRow = (y: number) => {
        const above = (y - 1) * width;
        const below = y * width;
        let a = 0;
        let c = 0;
        let b = labels[above];
        let d = labels[below];
        for (let x = 1; x < width; x++) {
            a = b;
            c = d;
            b = labels[above + x];
            d = labels[below + x];
            const nw = a > 0 && d > 0 && ((a === d && a !== b && a !== c) || (!b && !c));
            const ne = b > 0 && c > 0 && ((b === c && b !== a && b !== d) || (!a && !d));
            if (!nw && !ne) continue;
            owners.push(nw && (!ne || a < b) ? above + x - 1 : above + x);
            centers.push(y * stride + x);
            diamondAt.set(y * stride + x, owners.length);
            specialCells[above + x - 1] = 1;
            specialCells[above + x] = 1;
            specialCells[below + x - 1] = 1;
            specialCells[below + x] = 1;
        }
    };
    for (let y = 1; y < height; y++) {
        repairRow(y);
        await maybeYield();
    }
    const diamondOwners = owners.data;
    const pointCount = gridPointCount + owners.length * 4;

    const gridX = (x: number, y: number) => {
        const place = moved ? moved.at.get(y * stride + x) : 0;
        return place === 0 ? x : moved!.positions[place * 2 - 2];
    };
    const gridY = (x: number, y: number) => {
        const place = moved ? moved.at.get(y * stride + x) : 0;
        return place === 0 ? y : moved!.positions[place * 2 - 1];
    };
    const addGridPoint = (outline: Outline, x: number, y: number, across: number) => {
        const i = outline.count++;
        outline.ids[i] = y * stride + x;
        outline.xs[i] = gridX(x, y) * pixelSize;
        outline.ys[i] = gridY(x, y) * pixelSize;
        outline.across[i] = across;
    };
    /** Whether a mask holds only two diagonal cells at a grid vertex: see `Outline.contacts`. */
    const touchesAt = (mask: Uint8Array, x: number, y: number) => {
        if (x === 0 || y === 0 || x === width || y === height) return false;
        const southeast = y * width + x;
        const nw = !mask[southeast - width - 1];
        const ne = !mask[southeast - width];
        return nw !== ne && nw === !mask[southeast] && ne === !mask[southeast - 1];
    };
    /** A grid point at a corner of the capped cells, which lie `east` of it or west. */
    const addCornerPoint = (
        outline: Outline,
        x: number,
        y: number,
        east: boolean,
        across: number
    ) => {
        addGridPoint(outline, x, y, across);
        if (outline.contacts && east && touchesAt(outline.contacts, x, y)) {
            outline.ids[outline.count - 1] += pointCount;
        }
    };
    /** The outline point at a grid vertex on the side from `direction`: its diamond's, if any. */
    const pointFrom = (vertex: number, direction: number) => {
        const diamond = diamondAt.get(vertex);
        return diamond === 0 ? vertex : gridPointCount + (diamond - 1) * 4 + direction;
    };
    /** The grid vertex a point stands at or beside. */
    const vertexOf = (point: number) =>
        point < gridPointCount ? point : centers.data[(point - gridPointCount) >> 2];
    const addDiamondPoint = (
        outline: Outline,
        x: number,
        y: number,
        direction: number,
        across: number
    ) => {
        const i = outline.count++;
        const centerX = gridX(x, y);
        const centerY = gridY(x, y);
        const neighborX = x + DIRECTION_X[direction];
        const neighborY = y + DIRECTION_Y[direction];
        outline.ids[i] = pointFrom(y * stride + x, direction);
        outline.xs[i] = (centerX + (gridX(neighborX, neighborY) - centerX) * 0.1) * pixelSize;
        outline.ys[i] = (centerY + (gridY(neighborX, neighborY) - centerY) * 0.1) * pixelSize;
        outline.across[i] = across;
    };
    /** The cell at a corner whose own corner the diamond edge from `direction` to the next trims. */
    const trimmedCell = (x: number, y: number, direction: number) =>
        (direction === 1 || direction === 2 ? y : y - 1) * width + (direction < 2 ? x : x - 1);

    /**
     * Every grid vertex on a rectangle's outline: every grid edge is split identically across
     * classes, the carrier, and differently merged rectangles.
     */
    const outlineRectangle = (outline: Outline, { x, y, w, h }: Rect) => {
        outline.count = 0;
        const above = y > 0 ? (y - 1) * width + x : -1;
        const right = x + w < width ? y * width + x + w : -1;
        const below = y + h < height ? (y + h) * width + x : -1;
        const left = x > 0 ? y * width + x - 1 : -1;
        addCornerPoint(outline, x, y, true, above);
        for (let dx = 1; dx < w; dx++)
            addGridPoint(outline, x + dx, y, above < 0 ? -1 : above + dx);
        addCornerPoint(outline, x + w, y, false, right);
        for (let dy = 1; dy < h; dy++)
            addGridPoint(outline, x + w, y + dy, right < 0 ? -1 : right + dy * width);
        addCornerPoint(outline, x + w, y + h, false, below < 0 ? -1 : below + w - 1);
        for (let dx = w - 1; dx > 0; dx--)
            addGridPoint(outline, x + dx, y + h, below < 0 ? -1 : below + dx - 1);
        addCornerPoint(outline, x, y + h, true, left < 0 ? -1 : left + (h - 1) * width);
        for (let dy = h - 1; dy > 0; dy--)
            addGridPoint(outline, x, y + dy, left < 0 ? -1 : left + (dy - 1) * width);
    };

    /** One cell's polygon, with or without the diamonds it owns. */
    const outlineCell = (outline: Outline, x: number, y: number, withDiamonds: boolean) => {
        outline.count = 0;
        const cell = y * width + x;
        for (let corner = 0; corner < 4; corner++) {
            const cornerX = corner === 1 || corner === 2 ? x + 1 : x;
            const cornerY = corner >= 2 ? y + 1 : y;
            const incoming = INCOMING[corner];
            let side = -1;
            if (corner === 0 && y > 0) side = cell - width;
            else if (corner === 1 && x + 1 < width) side = cell + 1;
            else if (corner === 2 && y + 1 < height) side = cell + width;
            else if (corner === 3 && x > 0) side = cell - 1;
            const diamond = diamondAt.get(cornerY * stride + cornerX);
            if (diamond === 0) {
                addCornerPoint(outline, cornerX, cornerY, cornerX === x, side);
                continue;
            }
            const owner = diamondOwners[diamond - 1];
            if (owner === cell && withDiamonds) {
                for (let step = 0; step < 3; step++) {
                    const direction = (incoming + step) % 4;
                    const across = trimmedCell(cornerX, cornerY, direction);
                    addDiamondPoint(outline, cornerX, cornerY, direction, across);
                }
            } else {
                const across = owner === cell ? WITHIN_CELL : owner;
                addDiamondPoint(outline, cornerX, cornerY, incoming, across);
            }
            addDiamondPoint(outline, cornerX, cornerY, OUTGOING[corner], side);
        }
    };

    /** The diamond a cell owns at one of its corners, on its own. */
    const outlineDiamond = (outline: Outline, x: number, y: number, cell: number) => {
        outline.count = 0;
        for (let direction = 0; direction < 4; direction++) {
            const across = trimmedCell(x, y, direction);
            addDiamondPoint(outline, x, y, direction, across === cell ? WITHIN_CELL : across);
        }
    };

    /**
     * Emits a special cell's polygon. A concave corner repair can defeat ear clipping when
     * almost-collinear edges round differently in Float32 and 3MF coordinates. Then the owned
     * diamonds are split off: the same footprint and boundary vertices are retained, and no wall
     * stands between the pieces. Returns whether every piece could be emitted.
     */
    const emitSpecialCell = (outline: Outline, x: number, y: number, emit: () => boolean) => {
        outlineCell(outline, x, y, true);
        if (emit()) return true;
        outlineCell(outline, x, y, false);
        if (!emit()) return false;
        const cell = y * width + x;
        for (let corner = 0; corner < 4; corner++) {
            const cornerX = corner === 1 || corner === 2 ? x + 1 : x;
            const cornerY = corner >= 2 ? y + 1 : y;
            const diamond = diamondAt.get(cornerY * stride + cornerX);
            if (diamond === 0 || diamondOwners[diamond - 1] !== cell) continue;
            outlineDiamond(outline, cornerX, cornerY, cell);
            if (!emit()) return false;
        }
        return true;
    };

    return {
        stride,
        gridPointCount,
        pointCount,
        /** 1 where a cell touches a diamond, so its polygon is not a square. */
        specialCells,
        gridX,
        gridY,
        touchesAt,
        pointFrom,
        vertexOf,
        outlineRectangle,
        outlineCell,
        emitSpecialCell,
    };
}

/** Triangulates cap outlines at one pixel size, remembering the ones it has seen. */
export function outlineTriangulator(pixelSize: number) {
    const triangulate = createCapTriangulator(
        Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize)
    );
    const xs = new Float32Array(MAX_CAP_BOUNDARY_VERTICES);
    const ys = new Float32Array(MAX_CAP_BOUNDARY_VERTICES);
    return (outline: Outline) => {
        for (let i = 0; i < outline.count; i++) {
            xs[i] = outline.xs[i];
            ys[i] = outline.ys[i];
        }
        return triangulate(xs, ys, outline.count);
    };
}
