import { triangulateCapRegion } from './capRegions.ts';
import { Outline, type FlatPaintTessellation } from './flatPaintTessellation.ts';
import { growableFloat64, growableInt32, PagedInt32 } from './growable.ts';
import { THREE_MF_COORD_SCALE } from './meshing.ts';

/** Pieces end at the sides of square tiles this many cells wide, so each takes little time. */
export const PIECE_TILE = 64;
/**
 * Tiles past this many outline points per grid vertex stay unmerged. Dithers of single pixels have
 * more, so merging would take them longer than it saves.
 */
const MAX_POINTS_PER_VERTEX = 1.4;

/** `PieceLayout.roles`: a cell of a piece that starts elsewhere, or an empty one. */
export const IN_PIECE = 0;
/** The first cell of a piece in row-major order. */
export const STARTS_PIECE = 1;
/** A cell to cap with every grid vertex on its outline. */
export const UNMERGED = 2;

/** One piece's cap: outline points `from` up to `to`, and its faces' corners, counted from `from`. */
export interface Piece {
    from: number;
    to: number;
    facesFrom: number;
    facesTo: number;
}

/**
 * The layout cut into pieces: connected cells of one class within a tile, each capped as a whole
 * from the outline points that turn or join.
 */
export type PieceLayout = Awaited<ReturnType<typeof mergePieces>>;

/**
 * Finds the pieces. A grid vertex is left out of every outline when one straight color boundary, or
 * tile side, runs through it and nothing else meets there; so whatever outlines pass it agree. A
 * tile with little to merge, or with a piece that cannot be triangulated exactly, stays unmerged:
 * all its grid vertices are kept, also on the sides it shares.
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
    const {
        stride,
        gridPointCount,
        pointCount,
        specialCells,
        outlineCell,
        gridX,
        gridY,
        pointFrom,
    } = tessellation;
    const roles = new Uint8Array(width * height);
    /** 1 for a grid vertex left out of every outline. */
    const dropped = new Uint8Array(gridPointCount);
    const tilesX = Math.ceil(width / PIECE_TILE);
    const tilesY = Math.ceil(height / PIECE_TILE);
    const merged = new Uint8Array(tilesX * tilesY);

    const empty = (cell: number) => (profiles ? profiles[cell] < 0 : labels[cell] === 0);
    /** Whether two printed cells print alike, wherever they are. */
    const alike = (a: number, b: number) =>
        labels[a] === labels[b] && (!profiles || profiles[a] === profiles[b]);

    // Per tile of a row, its grid vertices with a printed cell, and about how many points its pieces
    // need: two sides meet at most corners, and four pieces with two points each at a diamond.
    const used = new Int32Array(tilesX);
    const points = new Int32Array(tilesX);
    const scanRow = (y: number) => {
        const tileSideY = y % PIECE_TILE === 0;
        // The cells around the vertex, or -1 where nothing prints.
        let nw = -1;
        let sw = -1;
        let tile = 0;
        let tileEnd = PIECE_TILE;
        for (let x = 0; x <= width; x++) {
            const tileSideX = x === tileEnd;
            if (tileSideX && x < width) {
                tile++;
                tileEnd += PIECE_TILE;
            }
            const below = y * width + x;
            const ne = y > 0 && x < width && !empty(below - width) ? below - width : -1;
            const se = y < height && x < width && !empty(below) ? below : -1;
            const [a, b, c, d] = [nw, ne, sw, se];
            nw = ne;
            sw = se;
            if (a < 0 && b < 0 && c < 0 && d < 0) continue;
            used[tile]++;
            const up = a < 0 || b < 0 ? a !== b : tileSideX || !alike(a, b);
            const down = c < 0 || d < 0 ? c !== d : tileSideX || !alike(c, d);
            const left = a < 0 || c < 0 ? a !== c : tileSideY || !alike(a, c);
            const right = b < 0 || d < 0 ? b !== d : tileSideY || !alike(b, d);
            if (!up && !down && !left && !right) continue;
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
                points[tile] += pointFrom(vertex, 0) === vertex ? 2 : 8;
            }
        }
    };
    for (let y = 0; y <= height; y++) {
        scanRow(y);
        // The last row of vertices counts for the tiles above it.
        if (y === height || ((y + 1) % PIECE_TILE === 0 && y + 1 < height)) {
            const row = Math.min(tilesY - 1, Math.floor(y / PIECE_TILE)) * tilesX;
            for (let tile = 0; tile < tilesX; tile++) {
                merged[row + tile] = points[tile] <= used[tile] * MAX_POINTS_PER_VERTEX ? 1 : 0;
            }
            points.fill(0);
            used.fill(0);
        }
        await maybeYield();
    }

    const tileCells = (tile: number) => {
        const x0 = (tile % tilesX) * PIECE_TILE;
        const y0 = Math.floor(tile / tilesX) * PIECE_TILE;
        return {
            x0,
            y0,
            x1: Math.min(width, x0 + PIECE_TILE),
            y1: Math.min(height, y0 + PIECE_TILE),
        };
    };
    const keepWhole = (tile: number) => {
        const { x0, y0, x1, y1 } = tileCells(tile);
        merged[tile] = 0;
        for (let y = y0; y < y1; y++) roles.fill(UNMERGED, y * width + x0, y * width + x1);
        for (let y = y0; y <= y1; y++) dropped.fill(0, y * stride + x0, y * stride + x1 + 1);
    };
    for (let tile = 0; tile < merged.length; tile++) if (!merged[tile]) keepWhole(tile);

    /** Per first cell of a piece, its number. */
    const pieceAt = new PagedInt32(roles.length);
    const pieceStarts = growableInt32();
    // Per outline point: its id, position, the next point of its loop, counted from the piece's
    // first, the cell across the edge between them, and whether its own cell lies east of it.
    const ids = growableInt32();
    const xs = growableFloat64();
    const ys = growableFloat64();
    const nexts = growableInt32();
    const across = growableInt32();
    const easts = growableInt32();
    const faces = growableInt32();

    // One piece's outline edges: the points each leaves and reaches, its cell and the one across.
    // No cell has more than twelve, with a diamond's three points at each corner.
    const edgeLimit = PIECE_TILE * PIECE_TILE * 12;
    const edgeFrom = new Int32Array(edgeLimit);
    const edgeTo = new Int32Array(edgeLimit);
    const edgeCell = new Int32Array(edgeLimit);
    const edgeAcross = new Int32Array(edgeLimit);
    /** Where each edge leaves from. */
    const edgeX = new Float64Array(edgeLimit);
    const edgeY = new Float64Array(edgeLimit);
    let edgeCount = 0;
    /** Per point, the edge leaving it plus one. */
    const leaving = new Int32Array(pointCount);
    const seen = new Uint8Array(PIECE_TILE * PIECE_TILE);
    const stack = new Int32Array(PIECE_TILE * PIECE_TILE);
    const outline = new Outline();
    const areaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);

    /** Collects the outline of the piece that a cell starts. */
    const collectPiece = (start: number, { x0, y0, x1, y1 }: ReturnType<typeof tileCells>) => {
        edgeCount = 0;
        let open = 0;
        const addEdge = (
            from: number,
            to: number,
            x: number,
            y: number,
            cell: number,
            over: number
        ) => {
            edgeFrom[edgeCount] = from;
            edgeTo[edgeCount] = to;
            edgeX[edgeCount] = x;
            edgeY[edgeCount] = y;
            edgeCell[edgeCount] = cell;
            edgeAcross[edgeCount++] = over;
        };
        const addSide = (from: number, to: number, cell: number, over: number) => {
            const x = from % stride;
            const y = (from - x) / stride;
            addEdge(from, to, gridX(x, y) * pixelSize, gridY(x, y) * pixelSize, cell, over);
        };
        /** Goes on to a cell of the tile, or tells that it is not in the piece. */
        const enter = (cell: number, x: number, y: number) => {
            if (!alike(start, cell)) return false;
            const place = (y - y0) * PIECE_TILE + x - x0;
            if (seen[place] === 0) {
                seen[place] = 1;
                stack[open++] = cell;
            }
            return true;
        };
        enter(start, start % width, Math.floor(start / width));
        while (open > 0) {
            const cell = stack[--open];
            const x = cell % width;
            const y = (cell - x) / width;
            if (specialCells[cell] === 0) {
                const nw = y * stride + x;
                const sw = nw + stride;
                if (y === y0 || !enter(cell - width, x, y - 1))
                    addSide(nw, nw + 1, cell, y > 0 ? cell - width : -1);
                if (x + 1 === x1 || !enter(cell + 1, x + 1, y))
                    addSide(nw + 1, sw + 1, cell, x + 1 < width ? cell + 1 : -1);
                if (y + 1 === y1 || !enter(cell + width, x, y + 1))
                    addSide(sw + 1, sw, cell, y + 1 < height ? cell + width : -1);
                if (x === x0 || !enter(cell - 1, x - 1, y))
                    addSide(sw, nw, cell, x > 0 ? cell - 1 : -1);
                continue;
            }
            outlineCell(outline, x, y, true);
            const { count, across: overs } = outline;
            for (let i = 0; i < count; i++) {
                const over = overs[i];
                if (over >= 0) {
                    const overX = over % width;
                    const overY = (over - overX) / width;
                    const inTile = overX >= x0 && overX < x1 && overY >= y0 && overY < y1;
                    if (inTile && enter(over, overX, overY)) continue;
                }
                const next = outline.ids[i + 1 === count ? 0 : i + 1];
                addEdge(outline.ids[i], next, outline.xs[i], outline.ys[i], cell, over);
            }
        }
    };
    /** Adds the collected piece, or returns false if it cannot be triangulated exactly. */
    const addPiece = (start: number) => {
        const first = ids.length;
        const facesFrom = faces.length;
        let simple = true;
        for (let edge = 0; edge < edgeCount; edge++) {
            // A piece that touches itself at a point has no simple outline.
            if (leaving[edgeFrom[edge]] !== 0) simple = false;
            leaving[edgeFrom[edge]] = edge + 1;
        }
        // The outer loop first, then the holes. Points count from the piece's first.
        const loops: { from: number; to: number }[] = [];
        let outerLoops = 0;
        for (let edge = 0; simple && edge < edgeCount; edge++) {
            if (leaving[edgeFrom[edge]] === 0) continue;
            const from = ids.length;
            for (let at = edge; at >= 0; at = leaving[edgeTo[at]] - 1) {
                const id = edgeFrom[at];
                leaving[id] = 0;
                if (id < gridPointCount && dropped[id]) continue;
                ids.push(id);
                xs.push(edgeX[at]);
                ys.push(edgeY[at]);
                nexts.push(ids.length - first);
                across.push(edgeAcross[at]);
                easts.push(id < gridPointCount && id % stride === edgeCell[at] % width ? 1 : 0);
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
        if (simple && outerLoops === 1 && triangulate(first, loops)) {
            roles[start] = STARTS_PIECE;
            pieceAt.set(start, pieceStarts.length / 2);
            pieceStarts.push(first);
            pieceStarts.push(facesFrom);
            return true;
        }
        for (let edge = 0; edge < edgeCount; edge++) leaving[edgeFrom[edge]] = 0;
        for (const buffer of [ids, xs, ys, nexts, across, easts]) buffer.length = first;
        return false;
    };
    const triangulate = (first: number, loops: { from: number; to: number }[]) => {
        // The outer loop goes first, so points may stand in another order.
        const order: number[] = [];
        const loopStarts: number[] = [];
        for (const { from, to } of loops) {
            loopStarts.push(order.length);
            for (let i = from; i < to; i++) order.push(i);
        }
        const floatXs = order.map((i) => Math.fround(xs.data[first + i]));
        const floatYs = order.map((i) => Math.fround(ys.data[first + i]));
        const triangles = triangulateCapRegion(
            {
                xs: floatXs.map((value) => Math.round(value * THREE_MF_COORD_SCALE)),
                ys: floatYs.map((value) => Math.round(value * THREE_MF_COORD_SCALE)),
                floatXs,
                floatYs,
                loopStarts,
            },
            areaEpsilon
        );
        if (!triangles) return false;
        for (let i = 0; i < triangles.length; i++) faces.push(order[triangles[i]]);
        return true;
    };
    /** Makes a tile's pieces, or returns false at one that cannot be triangulated exactly. */
    const mergeTile = async (tile: number) => {
        const cells = tileCells(tile);
        seen.fill(0);
        for (let y = cells.y0; y < cells.y1; y++) {
            for (let x = cells.x0; x < cells.x1; x++) {
                const cell = y * width + x;
                if (seen[(y - cells.y0) * PIECE_TILE + x - cells.x0] || empty(cell)) continue;
                collectPiece(cell, cells);
                if (!addPiece(cell)) return false;
            }
            await maybeYield();
        }
        return true;
    };

    // A tile that stays unmerged after all gives its neighbors more points, so those start over.
    const pending: number[] = [];
    for (let tile = 0; tile < merged.length; tile++) if (merged[tile]) pending.push(tile);
    while (pending.length > 0) {
        const refused: number[] = [];
        for (const tile of pending) if (!(await mergeTile(tile))) refused.push(tile);
        pending.length = 0;
        for (const tile of refused) keepWhole(tile);
        for (const tile of refused) {
            const x = tile % tilesX;
            for (const next of [
                x > 0 ? tile - 1 : -1,
                x + 1 < tilesX ? tile + 1 : -1,
                tile - tilesX,
                tile + tilesX,
            ]) {
                if (merged[next] && !pending.includes(next)) pending.push(next);
            }
        }
    }

    return {
        roles,
        dropped,
        ids,
        xs,
        ys,
        nexts,
        across,
        easts,
        faces,
        pieceAt(cell: number): Piece {
            const piece = pieceAt.get(cell) * 2;
            const last = piece + 2 === pieceStarts.length;
            return {
                from: pieceStarts.data[piece],
                to: last ? ids.length : pieceStarts.data[piece + 2],
                facesFrom: pieceStarts.data[piece + 1],
                facesTo: last ? faces.length : pieceStarts.data[piece + 3],
            };
        },
    };
}
