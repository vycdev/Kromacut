import { CapTriangulator } from './capRegions.ts';
import {
    MAX_CAP_BOUNDARY_VERTICES,
    Outline,
    YIELD_CHECK_EVERY,
    type FlatPaintTessellation,
} from './flatPaintTessellation.ts';
import { growableFloat64, growableInt32, PagedInt32, type Growable } from './growable.ts';
import { THREE_MF_COORD_SCALE } from './meshing.ts';

/** Pieces end at the sides of square tiles this many cells wide, so each takes little time. */
const PIECE_TILE = 64;
/**
 * A layout is merged when its pieces, and a few more for a slow start, need at most this share of
 * the points that rectangles do. Merging the rest, as many dithers and dots, takes longer than it
 * saves.
 */
const MAX_POINT_SHARE = 0.82;
const START_POINTS = 2000;

/** The cells from one corner up to another. */
interface Bounds {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

/** Caps of whole pieces, one after another. */
export class Pieces {
    // Per outline point: its id, position, the next point of its loop, counted from the piece's
    // first, the cell across the edge between them, and whether its own cell lies east of it.
    readonly ids = growableInt32();
    readonly xs = growableFloat64();
    readonly ys = growableFloat64();
    readonly nexts = growableInt32();
    readonly across = growableInt32();
    readonly easts = growableInt32();
    /** Corners of the faces, counted from the piece's first point. */
    readonly faces = growableInt32();
    /** Where each piece's points and faces start. */
    private readonly starts = growableInt32();

    get count() {
        return this.starts.length / 2;
    }

    /** Ends a piece whose points and faces were added from here on. */
    close(from: number, facesFrom: number) {
        this.starts.push(from);
        this.starts.push(facesFrom);
    }

    /** One piece: its points from `from` up to `to`, and its faces' corners. */
    at(piece: number) {
        const { ids, faces, starts } = this;
        const last = piece + 1 === this.count;
        return {
            from: starts.data[piece * 2],
            to: last ? ids.length : starts.data[piece * 2 + 2],
            facesFrom: starts.data[piece * 2 + 1],
            facesTo: last ? faces.length : starts.data[piece * 2 + 3],
        };
    }
}

/**
 * The layout cut into pieces: connected cells of one class within a tile, each capped as a whole
 * from the outline points that turn or join.
 */
export type PieceLayout = Awaited<ReturnType<typeof mergePieces>>;

/** Makes pieces: collects the outline of connected cells, and triangulates it. */
function createPieceMaker(
    { stride, gridPointCount, pointCount, ...tessellation }: FlatPaintTessellation,
    width: number,
    height: number,
    pixelSize: number,
    /** Whether an outline goes past a point without a corner there. */
    leftOut: (point: number) => boolean,
    /** Whether pieces are small enough to skip the search for well-shaped faces. */
    sliversAllowed: boolean,
    /**
     * The cells to cap, if they can meet at a corner that the label repair left alone. The side
     * east of it then gets a point of its own, numbered after all others, as for `Outline.contacts`.
     */
    contacts?: Uint8Array
) {
    const { specialCells, outlineCell, gridX, gridY, touchesAt } = tessellation;
    /** Cells already in a piece. */
    const seen = new Uint8Array(width * height);
    /** Per point, the edge leaving it plus one. */
    const leaving = new Int32Array(pointCount + (contacts ? gridPointCount : 0));
    const outline = new Outline();
    const areaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
    // The outline's edges: the points each leaves and reaches, where from, its cell, and the one
    // across.
    const edgeFrom = growableInt32();
    const edgeTo = growableInt32();
    const edgeX = growableFloat64();
    const edgeY = growableFloat64();
    const edgeCell = growableInt32();
    const edgeAcross = growableInt32();
    const stack = growableInt32();

    const sideOf = (mask: Uint8Array, point: number, cell: number) => {
        const x = point % stride;
        if (point >= gridPointCount || x !== cell % width) return point;
        return touchesAt(mask, x, (point - x) / stride) ? point + pointCount : point;
    };
    const addEdge = (
        from: number,
        to: number,
        x: number,
        y: number,
        cell: number,
        over: number
    ) => {
        edgeFrom.push(contacts ? sideOf(contacts, from, cell) : from);
        edgeTo.push(contacts ? sideOf(contacts, to, cell) : to);
        edgeX.push(x);
        edgeY.push(y);
        edgeCell.push(cell);
        edgeAcross.push(over);
    };
    const addSide = (from: number, to: number, cell: number, over: number) => {
        const x = from % stride;
        const y = (from - x) / stride;
        addEdge(from, to, gridX(x, y) * pixelSize, gridY(x, y) * pixelSize, cell, over);
    };

    const collect = (start: number, bounds: Bounds, belongs: (cell: number) => boolean) => {
        const { x0, y0, x1, y1 } = bounds;
        for (const buffer of [edgeFrom, edgeTo, edgeX, edgeY, edgeCell, edgeAcross])
            buffer.length = 0;
        /** Goes on to a cell within the bounds, or tells that it is not in the piece. */
        const enter = (cell: number) => {
            if (seen[cell] === 0) {
                if (!belongs(cell)) return false;
                seen[cell] = 1;
                stack.push(cell);
                return true;
            }
            return belongs(cell);
        };
        enter(start);
        while (stack.length > 0) {
            const cell = stack.data[--stack.length];
            const x = cell % width;
            const y = (cell - x) / width;
            if (specialCells[cell] === 0) {
                const nw = y * stride + x;
                const sw = nw + stride;
                if (y === y0 || !enter(cell - width))
                    addSide(nw, nw + 1, cell, y > 0 ? cell - width : -1);
                if (x + 1 === x1 || !enter(cell + 1))
                    addSide(nw + 1, sw + 1, cell, x + 1 < width ? cell + 1 : -1);
                if (y + 1 === y1 || !enter(cell + width))
                    addSide(sw + 1, sw, cell, y + 1 < height ? cell + width : -1);
                if (x === x0 || !enter(cell - 1)) addSide(sw, nw, cell, x > 0 ? cell - 1 : -1);
                continue;
            }
            outlineCell(outline, x, y, true);
            const { count, across: overs } = outline;
            for (let i = 0; i < count; i++) {
                const over = overs[i];
                if (over >= 0) {
                    const overX = over % width;
                    const overY = (over - overX) / width;
                    const near = overX >= x0 && overX < x1 && overY >= y0 && overY < y1;
                    if (near && enter(over)) continue;
                }
                const next = outline.ids[i + 1 === count ? 0 : i + 1];
                addEdge(outline.ids[i], next, outline.xs[i], outline.ys[i], cell, over);
            }
        }
    };
    /** Adds the collected piece, or returns false if it cannot be triangulated exactly. */
    const add = (pieces: Pieces) => {
        const { ids, xs, ys, nexts, across, easts, faces } = pieces;
        const first = ids.length;
        const facesFrom = faces.length;
        const edgeCount = edgeFrom.length;
        let simple = true;
        for (let edge = 0; edge < edgeCount; edge++) {
            // A piece that touches itself at a point has no simple outline.
            if (leaving[edgeFrom.data[edge]] !== 0) simple = false;
            leaving[edgeFrom.data[edge]] = edge + 1;
        }
        // The outer loop first, then the holes. Points count from the piece's first.
        const loops: { from: number; to: number }[] = [];
        const nudged: [point: number, y: number][] = [];
        let outerLoops = 0;
        for (let edge = 0; simple && edge < edgeCount; edge++) {
            if (leaving[edgeFrom.data[edge]] === 0) continue;
            const from = ids.length;
            for (let at = edge; at >= 0; at = leaving[edgeTo.data[at]] - 1) {
                const side = edgeFrom.data[at];
                leaving[side] = 0;
                const id = side < pointCount ? side : side - pointCount;
                if (leftOut(id)) continue;
                if (side !== id) {
                    // Outlines may not touch, so this point stands a hair inside its own cell.
                    const cell = edgeCell.data[at];
                    const below = Math.floor(cell / width) * stride === id - (id % stride);
                    nudged.push([ids.length - first, below ? 1 : -1]);
                }
                ids.push(id);
                xs.push(edgeX.data[at]);
                ys.push(edgeY.data[at]);
                nexts.push(ids.length - first);
                across.push(edgeAcross.data[at]);
                easts.push(
                    id < gridPointCount && id % stride === edgeCell.data[at] % width ? 1 : 0
                );
            }
            const to = ids.length;
            let area = 0;
            for (let i = from, last = to - 1; i < to; last = i++) {
                area += xs.data[last] * ys.data[i] - xs.data[i] * ys.data[last];
            }
            nexts.data[to - 1] = from - first;
            const loop = { from: from - first, to: to - first };
            if (area > 0) {
                outerLoops++;
                loops.unshift(loop);
            } else loops.push(loop);
        }
        if (simple && outerLoops === 1 && triangulate(pieces, first, loops, nudged)) {
            pieces.close(first, facesFrom);
            return true;
        }
        for (let edge = 0; edge < edgeCount; edge++) leaving[edgeFrom.data[edge]] = 0;
        for (const buffer of [ids, xs, ys, nexts, across, easts]) buffer.length = first;
        return false;
    };
    const cap = new CapTriangulator();
    const order = growableInt32();
    const triangulate = (
        { xs, ys, faces }: Pieces,
        first: number,
        loops: { from: number; to: number }[],
        nudged: [point: number, y: number][]
    ) => {
        cap.clear();
        cap.reserve(xs.length - first);
        // The outer loop goes first, so points may stand in another order.
        order.length = 0;
        for (const { from, to } of loops) {
            cap.startLoop();
            for (let point = from; point < to; point++) {
                const i = cap.count++;
                const x = Math.fround(xs.data[first + point]);
                const y = Math.fround(ys.data[first + point]);
                cap.floatXs[i] = x;
                cap.floatYs[i] = y;
                cap.xs[i] = Math.round(x * THREE_MF_COORD_SCALE);
                cap.ys[i] = Math.round(y * THREE_MF_COORD_SCALE);
                order.push(point);
            }
        }
        if (nudged.length > 0) {
            const places = new Map<number, number>();
            for (let i = 0; i < order.length; i++) places.set(order.data[i], i);
            for (const [point, y] of nudged) {
                const i = places.get(point)!;
                cap.xs[i]++;
                cap.ys[i] += y;
            }
        }
        const length = cap.triangulate(areaEpsilon, sliversAllowed);
        for (let i = 0; i < length; i++) faces.push(order.data[cap.triangles[i]]);
        return length > 0;
    };
    return {
        seen,
        /**
         * Adds the piece of the cells that belong with one and connect to it within the bounds, or
         * returns false if it cannot be triangulated exactly.
         */
        make(pieces: Pieces, start: number, bounds: Bounds, belongs: (cell: number) => boolean) {
            collect(start, bounds, belongs);
            return add(pieces);
        },
    };
}

/**
 * Finds the pieces. A grid vertex is left out of every outline when one straight color boundary, or
 * tile side, runs through it and nothing else meets there; so whatever outlines pass it agree. A
 * layout with little to merge keeps every grid vertex and has no pieces, and so does one with a piece
 * that cannot be triangulated exactly.
 *
 * `profiles` splits classes further for the solid mesher; negative ones are empty.
 */
export async function mergePieces(
    tessellation: FlatPaintTessellation,
    labels: ArrayLike<number>,
    profiles: Int32Array | undefined,
    width: number,
    height: number,
    pixelSize: number,
    maybeYield: () => Promise<void>
) {
    const { stride, gridPointCount, gridX, gridY, pointFrom } = tessellation;
    /** 1 for a grid vertex left out of every outline. */
    const dropped = new Uint8Array(gridPointCount);
    const tilesX = Math.ceil(width / PIECE_TILE);
    const tilesY = Math.ceil(height / PIECE_TILE);

    const empty = (cell: number) => (profiles ? profiles[cell] < 0 : labels[cell] === 0);
    /** Whether two printed cells print alike, wherever they are. */
    const alike = (a: number, b: number) =>
        labels[a] === labels[b] && (!profiles || profiles[a] === profiles[b]);

    const tileCells = (tile: number) =>
        tileBounds(tile % tilesX, Math.floor(tile / tilesX), width, height);

    /** A number for how a cell prints, or NaN, which equals nothing, for an empty one. */
    const kindOf = (cell: number) => {
        if (!profiles) return labels[cell] === 0 ? NaN : labels[cell];
        return profiles[cell] < 0 ? NaN : profiles[cell] * 2 ** 32 + labels[cell];
    };
    // The kinds of the cells above and below a row of vertices, from the one before the image.
    let above = new Float64Array(width + 2).fill(NaN);
    let below = new Float64Array(width + 2).fill(NaN);
    // How many grid vertices have a printed cell, and how many points the pieces need.
    let used = 0;
    let needed = 0;
    const scanRow = (y: number) => {
        const tileSideY = y % PIECE_TILE === 0;
        [above, below] = [below, above];
        if (y === height) below.fill(NaN);
        else for (let x = 0; x < width; x++) below[x + 1] = kindOf(y * width + x);
        for (let x = 0; x <= width; x++) {
            const nw = above[x];
            const ne = above[x + 1];
            const sw = below[x];
            const se = below[x + 1];
            const tileSideX = x % PIECE_TILE === 0;
            if (nw === ne && nw === sw && nw === se && !tileSideX && !tileSideY) {
                used++;
                continue;
            }
            // Whether an outline runs from here in each direction.
            const side = (a: number, b: number, tileSide: boolean) =>
                a === b ? tileSide : !Number.isNaN(a) || !Number.isNaN(b);
            const up = side(nw, ne, tileSideX);
            const down = side(sw, se, tileSideX);
            const left = side(nw, sw, tileSideY);
            const right = side(ne, se, tileSideY);
            if (!up && !down && !left && !right) continue;
            used++;
            if (
                up && down
                    ? !left &&
                      !right &&
                      gridX(x, y) === x &&
                      gridX(x, y - 1) === x &&
                      gridX(x, y + 1) === x
                    : left &&
                      right &&
                      !up &&
                      !down &&
                      gridY(x, y) === y &&
                      gridY(x - 1, y) === y &&
                      gridY(x + 1, y) === y
            ) {
                dropped[y * stride + x] = 1;
            } else {
                const vertex = y * stride + x;
                if (pointFrom(vertex, 0) !== vertex) {
                    // A diamond's points count on both sides.
                    needed += 3;
                    used += 3;
                }
                needed++;
            }
        }
    };
    const kinds = new Float64Array(PIECE_TILE * PIECE_TILE);
    /** How many grid vertices lie inside the largest rectangles of a tile, which need no points. */
    const verticesInRectangles = ({ x0, y0, x1, y1 }: Bounds) => {
        kinds.fill(NaN);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                kinds[(y - y0) * PIECE_TILE + x - x0] = kindOf(y * width + x);
            }
        }
        let inside = 0;
        for (let place = 0; place < kinds.length; place++) {
            const kind = kinds[place];
            if (Number.isNaN(kind)) continue;
            const rowEnd = place - (place % PIECE_TILE) + PIECE_TILE;
            let end = place + 1;
            while (end < rowEnd && kinds[end] === kind) end++;
            const w = end - place;
            let h = 1;
            for (let row = place + PIECE_TILE; row < kinds.length; row += PIECE_TILE, h++) {
                let x = 0;
                while (x < w && kinds[row + x] === kind) x++;
                if (x < w) break;
                kinds.fill(NaN, row, row + w);
            }
            inside += (w - 1) * (h - 1);
            place = end - 1;
        }
        return inside;
    };
    for (let y = 0; y <= height; y++) {
        scanRow(y);
        await maybeYield();
    }
    // Few points take little time either way.
    let worthMerging = needed <= used / 8;
    const cost = needed + START_POINTS;
    if (!worthMerging && cost <= used * MAX_POINT_SHARE) {
        for (let tile = 0; tile < tilesX * tilesY; tile++) {
            used -= verticesInRectangles(tileCells(tile));
            await maybeYield();
        }
        worthMerging = cost <= used * MAX_POINT_SHARE;
    }

    /** Per first cell of a piece, its number plus one. */
    const pieceAt = new PagedInt32(width * height);
    let pieces = new Pieces();
    /** Makes all pieces, or returns false at one that cannot be triangulated exactly. */
    const makePieces = async () => {
        const { seen, make } = createPieceMaker(
            tessellation,
            width,
            height,
            pixelSize,
            (point) => point < gridPointCount && dropped[point] === 1,
            true
        );
        for (let tile = 0; tile < tilesX * tilesY; tile++) {
            const cells = tileCells(tile);
            const { x0, y0, x1, y1 } = cells;
            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const cell = y * width + x;
                    if (seen[cell] || empty(cell)) continue;
                    if (!make(pieces, cell, cells, (other) => alike(cell, other))) return false;
                    pieceAt.set(cell, pieces.count);
                }
                await maybeYield();
            }
        }
        return true;
    };
    if (!worthMerging || !(await makePieces())) {
        dropped.fill(0);
        pieces = new Pieces();
    }

    return {
        dropped,
        /** None if the layout stays unmerged. */
        pieces,
        /** The piece that starts at a cell, or -1. */
        pieceAt: (cell: number) => (pieces.count > 0 ? pieceAt.get(cell) - 1 : -1),
    };
}

function tileBounds(tileX: number, tileY: number, width: number, height: number): Bounds {
    const x0 = tileX * PIECE_TILE;
    const y0 = tileY * PIECE_TILE;
    return {
        x0,
        y0,
        x1: Math.min(width, x0 + PIECE_TILE),
        y1: Math.min(height, y0 + PIECE_TILE),
    };
}

/** Counts the faces one cap takes from the largest rectangles of cells it covers. */
function rectangleFaces(w: number, h: number): number {
    if (2 * (w + h) <= MAX_CAP_BOUNDARY_VERTICES) return 2 * (w + h) - 2;
    const half = Math.floor(Math.max(w, h) / 2);
    return w >= h
        ? rectangleFaces(half, h) + rectangleFaces(w - half, h)
        : rectangleFaces(w, half) + rectangleFaces(w, h - half);
}

/**
 * Keeps a cap that covers several classes from taking more faces than its largest rectangles would.
 * The pieces of a solid layer below a dither are cut up around every dot, and there the rectangles,
 * which know no classes, are better. Such a cap gets pieces of its own, across its classes. Points
 * on its outline are the same as ever, so what stands beside it still fits.
 */
export function createCapJoiner(
    tessellation: FlatPaintTessellation,
    { dropped, pieces, pieceAt }: PieceLayout,
    width: number,
    height: number,
    pixelSize: number
) {
    const { stride, gridPointCount, vertexOf, specialCells, outlineCell } = tessellation;
    const outline = new Outline();
    /** Counts the faces of the largest rectangles among open cells, as `createCapper` finds them. */
    const countRectangles = (open: Uint8Array, from: number, to: number) => {
        let faces = 0;
        for (let cell = from; cell < to; cell++) {
            if (open[cell] === 0) continue;
            const x = cell % width;
            if (open[cell] === 2) {
                open[cell] = 0;
                outlineCell(outline, x, (cell - x) / width, true);
                faces += outline.count - 2;
                continue;
            }
            let w = 1;
            while (x + w < width && open[cell + w] === 1) w++;
            open.fill(0, cell, cell + w);
            let h = 1;
            for (let row = cell + width; row < open.length; row += width, h++) {
                let dx = 0;
                while (dx < w && open[row + dx] === 1) dx++;
                if (dx < w) break;
                open.fill(0, row, row + w);
            }
            faces += rectangleFaces(w, h);
        }
        return faces;
    };

    /**
     * Returns the pieces to cap these cells with, or undefined for the layout's own. `runs` lists
     * where each run of them starts and ends, and `inside` holds what is not 0 for them alone.
     * `open` is all 0, and is again after.
     */
    return async (
        inside: Uint8Array,
        runs: Growable<Int32Array>,
        open: Uint8Array,
        maybeYield: () => Promise<void>
    ): Promise<Pieces | undefined> => {
        /** Runs a step over every run, a bounded number of cells at a time. */
        const forRuns = async (step: (from: number, to: number) => void) => {
            for (let run = 0, work = 0; run < runs.length; run += 2) {
                step(runs.data[run], runs.data[run + 1]);
                work += runs.data[run + 1] - runs.data[run];
                if (work < YIELD_CHECK_EVERY) continue;
                work = 0;
                await maybeYield();
            }
        };
        if (pieces.count === 0) return undefined;
        // What the layout's own pieces take.
        let own = 0;
        let ownPieces = 0;
        await forRuns((from, to) => {
            for (let cell = from; cell < to; cell++) {
                const piece = pieceAt(cell);
                if (piece < 0) continue;
                const { facesFrom, facesTo } = pieces.at(piece);
                own += (facesTo - facesFrom) / 3;
                ownPieces++;
            }
        });
        if (ownPieces === 1) return undefined;
        await forRuns((from, to) => {
            for (let cell = from; cell < to; cell++) open[cell] = specialCells[cell] + 1;
        });
        let limit = 0;
        await forRuns((from, to) => {
            if (limit < own) limit += countRectangles(open, from, to);
            else open.fill(0, from, to);
        });
        if (own <= limit) return undefined;

        const covers = (cell: number) => inside[cell] !== 0;
        /** A tile side that goes on in every direction needs no points but at the tiles' corners. */
        const leftOut = (point: number) => {
            if (point < gridPointCount && dropped[point] === 1) return true;
            const vertex = vertexOf(point);
            const x = vertex % stride;
            const y = (vertex - x) / stride;
            if ((x % PIECE_TILE === 0) === (y % PIECE_TILE === 0)) return false;
            if (x === 0 || y === 0 || x === width || y === height) return false;
            const southeast = y * width + x;
            return (
                covers(southeast) &&
                covers(southeast - 1) &&
                covers(southeast - width) &&
                covers(southeast - width - 1)
            );
        };
        const joined = async (tiled: boolean) => {
            const caps = new Pieces();
            const maker = createPieceMaker(
                tessellation,
                width,
                height,
                pixelSize,
                leftOut,
                tiled,
                inside
            );
            let possible = true;
            const all = { x0: 0, y0: 0, x1: width, y1: height };
            await forRuns((from, to) => {
                for (let cell = from; possible && cell < to; cell++) {
                    if (maker.seen[cell]) continue;
                    const x = cell % width;
                    const bounds = tiled
                        ? tileBounds(
                              Math.floor(x / PIECE_TILE),
                              Math.floor((cell - x) / width / PIECE_TILE),
                              width,
                              height
                          )
                        : all;
                    possible = maker.make(caps, cell, bounds, covers);
                }
            });
            return possible ? caps : undefined;
        };
        const tiled = await joined(true);
        if (tiled && tiled.faces.length / 3 <= limit) return tiled;
        // Without tiles, a cap takes the fewest faces its outline allows, but more time.
        return (await joined(false)) ?? (tiled && tiled.faces.length / 3 < own ? tiled : undefined);
    };
}
