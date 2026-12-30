import type { MessageCode, SmoothMeshingStrength } from '../types/index.ts';
import { createCapJoiner, mergePieces, type PieceLayout, type Pieces } from './flatPaintPieces.ts';
import {
    createFlatPaintTessellation,
    createYield,
    MAX_CAP_BOUNDARY_VERTICES,
    Outline,
    outlineTriangulator,
    WITHIN_CELL,
    YIELD_CHECK_EVERY,
    type FlatPaintTessellation,
    type Rect,
} from './flatPaintTessellation.ts';
import { Growable, growableFloat64, growableInt32, PagedInt32 } from './growable.ts';
import {
    meshStepLabel,
    type MeshData,
    type MeshProgress,
    type MeshYieldOptions,
} from './meshing.ts';
import { messageCode } from './messageCode.ts';
import { MessageError } from './messageError.ts';
import { splitPinchedVertices } from './pinchedVertices.ts';

/** Options for one mask of {@link createFlatPaintMesher}. */
export interface FlatPaintMaskOptions extends MeshYieldOptions {
    /**
     * Every set cell of the mask, as row-major indices in ascending order. Only
     * these cells are visited, so a small or scattered region of a large image
     * costs its own cells instead of the whole image. The mesh is the same as
     * from a whole-image scan, in the same order.
     */
    cells?: ArrayLike<number>;
}

/**
 * Caps the cells of an unmerged layout: a special cell by itself, and otherwise the largest
 * rectangle of plain cells starting at the first one left. Add a region's cells, then cap each one
 * still open, in row-major order.
 */
function createCapper(
    { specialCells, outlineRectangle, emitSpecialCell }: FlatPaintTessellation,
    width: number,
    height: number,
    outline: Outline
) {
    /** 1 for a plain cell still to cap, 2 for a special one. */
    const open = new Uint8Array(width * height);
    return {
        open,
        add(cell: number) {
            open[cell] = specialCells[cell] + 1;
        },
        /**
         * Caps what starts at an open cell. `emit` takes each cap from the outline, or returns
         * false if it cannot be triangulated; `onPart` hears each part of a rectangle.
         */
        async cap(
            cell: number,
            emit: () => boolean,
            yieldMesh: () => Promise<void>,
            onPart?: (part: Rect, rectangle: Rect) => void
        ) {
            const x = cell % width;
            const y = (cell - x) / width;
            if (open[cell] === 2) {
                open[cell] = 0;
                if (!emitSpecialCell(outline, x, y, emit)) {
                    throw new MessageError('messages:model.flatPaintTopology', { x, y });
                }
                return;
            }
            // A given mask is read before `open`, so parts of that which nothing was added to stay
            // untouched, and so off memory.
            const mask = outline.contacts ?? open;
            let w = 1;
            while (x + w < width && mask[cell + w] && open[cell + w] === 1) w++;
            open.fill(0, cell, cell + w);
            let h = 1;
            while (y + h < height) {
                const row = cell + h * width;
                let dx = 0;
                while (dx < w && mask[row + dx] && open[row + dx] === 1) dx++;
                if (dx < w) break;
                open.fill(0, row, row + w);
                h++;
                if (h % 16 === 0) await yieldMesh();
            }
            const rectangle = { x, y, w, h };
            const pending = [rectangle];
            while (pending.length > 0) {
                const part = pending.pop()!;
                if (2 * (part.w + part.h) <= MAX_CAP_BOUNDARY_VERTICES) {
                    outlineRectangle(outline, part);
                    if (emit()) {
                        onPart?.(part, rectangle);
                        await yieldMesh();
                        continue;
                    }
                }
                // Split before large triangulations, and on precision failure.
                // Unit edges stay shared, and no wall stands between two halves.
                // LIFO order emits the left/upper half first.
                if (part.w >= part.h && part.w > 1) {
                    const left = Math.floor(part.w / 2);
                    pending.push(
                        { ...part, x: part.x + left, w: part.w - left },
                        { ...part, w: left }
                    );
                } else if (part.h > 1) {
                    const upper = Math.floor(part.h / 2);
                    pending.push(
                        { ...part, y: part.y + upper, h: part.h - upper },
                        { ...part, h: upper }
                    );
                } else {
                    throw new MessageError('messages:model.topology');
                }
            }
        },
    };
}

/** Lists where each run of set cells of a mask starts and ends. Returns how many are set. */
function listRuns(mask: Uint8Array, from: number, to: number, runs: Growable<Int32Array>) {
    let count = 0;
    for (let cell = from; cell < to; cell++) {
        if (!mask[cell]) continue;
        const start = cell;
        while (cell < to && mask[cell]) cell++;
        if (runs.length > 0 && runs.data[runs.length - 1] === start) {
            runs.data[runs.length - 1] = cell;
        } else {
            runs.push(start);
            runs.push(cell);
        }
        count += cell - start;
    }
    return count;
}

/**
 * One XY tessellation for every class and the carrier. The same class footprint
 * is reused at every Z level, so color interfaces and the carrier meet exactly.
 * None keeps grid vertices fixed, but shares corner repairs too: repairing
 * each binary mask independently can expand neighboring colors into each other.
 * A mask holds every cell of a class or none, as classes are capped in pieces.
 */
export async function createFlatPaintMesher(
    layerCounts: Uint32Array | Uint16Array | Uint8Array,
    width: number,
    height: number,
    pixelSize: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions = {}
): Promise<(mask: Uint8Array, options?: FlatPaintMaskOptions) => Promise<MeshData>> {
    const tessellation = await createFlatPaintTessellation(
        layerCounts,
        width,
        height,
        pixelSize,
        strength,
        options
    );
    const { stride, gridPointCount, pointCount, touchesAt } = tessellation;
    const layout = await mergePieces(
        tessellation,
        layerCounts,
        undefined,
        width,
        height,
        pixelSize,
        createYield(options)
    );
    const joinCap = createCapJoiner(tessellation, layout, width, height, pixelSize);
    const mesher = strength === 'none' ? 'greedy' : 'smooth';
    const triangulateCap = outlineTriangulator(pixelSize);

    // Whole-image buffers, kept for the next mask, so a small region of a large image costs its
    // own cells. A second mask meshed meanwhile gets its own, and so does one after a mask that
    // failed or was stopped, as that one's may not be clear.
    const createScratch = () => {
        const outline = new Outline();
        return {
            outline,
            capper: createCapper(tessellation, width, height, outline),
            /** Each point's top vertex plus one. East copies of grid points come after all points. */
            topAt: new PagedInt32(pointCount + gridPointCount),
            /** The outline's top vertices. */
            tops: new Int32Array(MAX_CAP_BOUNDARY_VERTICES),
            /** The same for a merged piece, which can have more. */
            pieceTops: growableInt32(),
            positions: new Growable((length) => new Float32Array(length)),
            indices: growableInt32(),
            /** The bottom vertex below each top one. */
            bottoms: growableInt32(),
            /** Two top vertices per wall, in the order of the cap beside it. */
            walls: growableInt32(),
            /** Where each run of set cells starts and ends. */
            runs: growableInt32(),
        };
    };
    let idle: ReturnType<typeof createScratch> | undefined;
    return async (mask, meshOptions = {}) => {
        const startedAt = performance.now();
        const yieldMesh = createYield(meshOptions);
        const scratch = idle ?? createScratch();
        idle = undefined;
        const { outline, capper, topAt, tops, pieceTops, positions, indices } = scratch;
        const { bottoms, walls, runs } = scratch;
        outline.contacts = mask;
        let vertexCount = 0;
        const cells = meshOptions.cells;
        let activePixelCount = 0;
        let completedCapCells = 0;
        let lastCapProgress = 0;
        const reportCapsProgress = (progress: number) => {
            lastCapProgress = Math.max(lastCapProgress, progress);
            meshOptions.onProgress?.({
                phase: 'caps',
                label: meshStepLabel(mesher, 'caps'),
                progress: lastCapProgress,
            });
        };
        const emit = () => {
            const faces = triangulateCap(outline);
            if (!faces) return false;
            const { count, ids, xs, ys, across } = outline;
            const known = vertexCount;
            for (let i = 0; i < count; i++) {
                let top = topAt.get(ids[i]);
                if (top === 0) {
                    top = ++vertexCount;
                    topAt.set(ids[i], top);
                    positions.push(xs[i]);
                    positions.push(ys[i]);
                    positions.push(1);
                }
                tops[i] = top - 1;
            }
            const added = vertexCount - known;
            bottoms.reserve(added * 2);
            bottoms.length += added * 2;
            for (let i = 0; added > 0 && i < count; i++) {
                if (tops[i] < known) continue;
                bottoms.data[tops[i]] = vertexCount++;
                positions.push(xs[i]);
                positions.push(ys[i]);
                positions.push(0);
            }
            const below = bottoms.data;
            for (const [a, b, c] of faces) {
                indices.push(tops[a]);
                indices.push(tops[b]);
                indices.push(tops[c]);
                indices.push(below[tops[a]]);
                indices.push(below[tops[c]]);
                indices.push(below[tops[b]]);
            }
            // Conforming cap polygons share their edges, so a wall stands only
            // where the cell across is not in the mask.
            for (let i = 0; i < count; i++) {
                if (across[i] === WITHIN_CELL || (across[i] >= 0 && mask[across[i]])) continue;
                walls.push(tops[i]);
                walls.push(tops[i + 1 === count ? 0 : i + 1]);
            }
            return true;
        };
        /** The same for a merged piece, with its points and faces ready. */
        const emitPiece = (pieces: Pieces, piece: number) => {
            const { from, to, facesFrom, facesTo } = pieces.at(piece);
            const { ids, xs, ys, nexts, across, easts, faces } = pieces;
            pieceTops.length = 0;
            for (let i = from; i < to; i++) {
                let id = ids.data[i];
                if (easts.data[i]) {
                    const x = id % stride;
                    if (touchesAt(mask, x, (id - x) / stride)) id += pointCount;
                }
                let top = topAt.get(id);
                if (top === 0) {
                    top = vertexCount + 1;
                    topAt.set(id, top);
                    bottoms.reserve(2);
                    bottoms.data[vertexCount] = vertexCount + 1;
                    bottoms.length += 2;
                    vertexCount += 2;
                    for (const z of [1, 0]) {
                        positions.push(xs.data[i]);
                        positions.push(ys.data[i]);
                        positions.push(z);
                    }
                }
                pieceTops.push(top - 1);
            }
            const above = pieceTops.data;
            const below = bottoms.data;
            for (let i = facesFrom; i < facesTo; i += 3) {
                const a = above[faces.data[i]];
                const b = above[faces.data[i + 1]];
                const c = above[faces.data[i + 2]];
                indices.push(a);
                indices.push(b);
                indices.push(c);
                indices.push(below[a]);
                indices.push(below[c]);
                indices.push(below[b]);
            }
            for (let i = from; i < to; i++) {
                if (across.data[i] >= 0 && mask[across.data[i]]) continue;
                walls.push(above[i - from]);
                walls.push(above[nexts.data[i]]);
            }
        };
        const onPart = (part: Rect, rectangle: Rect) => {
            completedCapCells += part.w * part.h;
            if (2 * (rectangle.w + rectangle.h) > MAX_CAP_BOUNDARY_VERTICES) {
                reportCapsProgress((completedCapCells / (width * height)) * 0.9);
            }
        };
        const cap = async (cell: number) => {
            if (capper.open[cell] === 2) completedCapCells++;
            await capper.cap(cell, emit, yieldMesh, onPart);
        };
        reportCapsProgress(0);
        if (cells) {
            for (let k = 0; k < cells.length; k++) {
                const cell = cells[k];
                if (k > 0 && cell <= cells[k - 1]) {
                    throw new Error('Flat Paint mask cells must be in ascending order');
                }
                activePixelCount += listRuns(mask, cell, cell + 1, runs);
                if (k % YIELD_CHECK_EVERY === 0) await yieldMesh();
            }
        } else {
            for (let y = 0; y < height; y++) {
                activePixelCount += listRuns(mask, y * width, (y + 1) * width, runs);
                await yieldMesh();
            }
        }
        // In row-major order either way, so a mask gives the same mesh listed or not.
        const joined = await joinCap(mask, runs, capper.open, yieldMesh);
        for (let piece = 0; joined && piece < joined.count; piece++) {
            emitPiece(joined, piece);
            if (piece % 128 === 0) await yieldMesh();
        }
        const merged = layout.pieces.count > 0;
        for (let run = 0; !merged && run < runs.length; run += 2) {
            for (let cell = runs.data[run]; cell < runs.data[run + 1]; cell++) capper.add(cell);
            if (run % 256 === 0) await yieldMesh();
        }
        let visited = 0;
        let rowEnd = 0;
        for (let run = 0; !joined && run < runs.length; run += 2) {
            const end = runs.data[run + 1];
            for (let cell = runs.data[run]; cell < end; cell++) {
                // Dense rows may contain many small caps.
                if (++visited % 128 === 0) {
                    reportCapsProgress((cell / width / height) * 0.9);
                    await yieldMesh();
                }
                if (cell >= rowEnd) {
                    if (rowEnd > 0) reportCapsProgress((rowEnd / width / height) * 0.9);
                    rowEnd = (Math.floor(cell / width) + 1) * width;
                    await yieldMesh();
                }
                const piece = layout.pieceAt(cell);
                if (piece >= 0) emitPiece(layout.pieces, piece);
                else if (capper.open[cell]) await cap(cell);
            }
        }
        reportCapsProgress(0.9);
        indices.reserve(walls.length * 3);
        for (let i = 0; i < walls.length; i += 2) {
            const a = walls.data[i];
            const b = walls.data[i + 1];
            const belowA = bottoms.data[a];
            const belowB = bottoms.data[b];
            indices.push(belowA);
            indices.push(belowB);
            indices.push(b);
            indices.push(belowA);
            indices.push(b);
            indices.push(a);
            if (i % YIELD_CHECK_EVERY === 0) await yieldMesh();
        }
        meshOptions.onProgress?.({
            phase: 'walls',
            label: meshStepLabel(mesher, 'complete'),
            progress: 1,
        });
        const mesh: MeshData = {
            positions: positions.data.slice(0, positions.length),
            indices: new Uint32Array(indices.data.subarray(0, indices.length)),
            metrics: {
                mesher,
                elapsedMs: performance.now() - startedAt,
                activePixelCount,
                vertexCount,
                triangleCount: indices.length / 3,
            },
        };
        outline.contacts = undefined;
        topAt.clear();
        for (const buffer of [pieceTops, positions, indices, bottoms, walls, runs]) buffer.clear();
        idle = scratch;
        return mesh;
    };
}

/** What {@link createFlatPaintSolidMesher} reports for each stage. */
const SOLID_STEPS = {
    edges: messageCode('messages:progress.solidEdges'),
    caps: messageCode('messages:progress.solidCaps'),
    walls: messageCode('messages:progress.solidWalls'),
    splitWalls: messageCode('messages:progress.solidSplitWalls'),
    contacts: messageCode('messages:progress.solidContacts'),
    complete: messageCode('messages:progress.solidComplete'),
};

/** One filament's coverage, for {@link createFlatPaintSolidMesher}. */
export interface SolidColumns {
    /** Z of each level in output units, ascending. */
    levels: readonly number[];
    /**
     * Coverage profile per pixel, or -1 where nothing prints. The mesher keeps what it learns
     * from an array for the next filament, so do not change one after using it.
     */
    profiles: Int32Array;
    /**
     * Per profile, the filament's covered levels as flat [start, end) pairs,
     * ascending, with touching ranges merged.
     */
    runs: readonly (readonly number[])[];
}

/**
 * The edges between cells of different profiles, four values each: the points the edge runs from
 * and to in the first cell's polygon, that cell's profile, and the profile across it or -1.
 */
type ProfileEdges = Int32Array;

const NO_RUNS: readonly number[] = [];
// Where each pass of the solid mesher ends, as a share of its progress, from
// timings of 736×1313 photo layouts. Separating contacts takes the rest.
const SOLID_PROGRESS = { edges: 0.03, caps: 0.45, walls: 0.51, wallSplits: 0.56 };

function progressBetween(start: number, end: number, fraction: number) {
    return start + (end - start) * Math.max(0, Math.min(1, fraction));
}

/**
 * Meshes one filament as a single stepped solid over the shared XY
 * tessellation. Each pixel column covers some level ranges. Caps sit only where
 * a column's coverage starts or ends and walls only where neighboring columns
 * differ, so no faces lie inside the filament. Each wall is split at every
 * level where another face meets its corners, which avoids T-junctions. Where
 * the solid touches itself along an edge or at a point, each side keeps its own
 * vertices: export these meshes without re-welding them by coordinate.
 */
export async function createFlatPaintSolidMesher(
    layerCounts: Uint32Array | Uint16Array | Uint8Array,
    width: number,
    height: number,
    pixelSize: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions = {}
): Promise<(columns: SolidColumns, options?: MeshYieldOptions) => Promise<MeshData>> {
    const tessellation = await createFlatPaintTessellation(
        layerCounts,
        width,
        height,
        pixelSize,
        strength,
        options
    );
    const { stride, gridPointCount, pointCount, specialCells, outlineCell, pointFrom } =
        tessellation;
    const triangulateCap = outlineTriangulator(pixelSize);
    const layoutCache = new WeakMap<Int32Array, { layout: PieceLayout; edges: ProfileEdges }>();
    const profileLayout = async (profiles: Int32Array, maybeYield: () => Promise<void>) => {
        const cached = layoutCache.get(profiles);
        if (cached) return cached;
        const layout = await mergePieces(
            tessellation,
            layerCounts,
            profiles,
            width,
            height,
            pixelSize,
            maybeYield
        );
        const { dropped } = layout;
        const outline = new Outline();
        const edges = growableInt32();
        const add = (cell: number, a: number, b: number, across: number) => {
            const right = across < 0 ? -1 : Math.max(-1, profiles[across]);
            // The cell that comes first adds the edge they share, and the edge that leaves a point
            // of the outline goes on past the vertices left out, along the same two classes.
            if (right === profiles[cell] || (right >= 0 && across < cell)) return;
            if (a < gridPointCount && dropped[a]) return;
            if (b < gridPointCount && dropped[b]) {
                const nw = cell + Math.floor(cell / width);
                // Which way the edge runs to that corner of the cell: up, left, down or right.
                const way = [nw, nw + stride, nw + stride + 1, nw + 1].indexOf(b);
                const step = [-stride, -1, stride, 1][way];
                while (dropped[b]) b += step;
                b = pointFrom(b, [2, 1, 0, 3][way]);
            }
            edges.push(a);
            edges.push(b);
            edges.push(profiles[cell]);
            edges.push(right);
        };
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const cell = y * width + x;
                if (profiles[cell] < 0) continue;
                if (specialCells[cell]) {
                    outlineCell(outline, x, y, true);
                    const { count, ids, across } = outline;
                    for (let i = 0; i < count; i++) {
                        add(cell, ids[i], ids[i + 1 === count ? 0 : i + 1], across[i]);
                    }
                    continue;
                }
                const nw = y * stride + x;
                const sw = nw + stride;
                add(cell, nw, nw + 1, y > 0 ? cell - width : -1);
                add(cell, nw + 1, sw + 1, x + 1 < width ? cell + 1 : -1);
                add(cell, sw + 1, sw, y + 1 < height ? cell + width : -1);
                add(cell, sw, nw, x > 0 ? cell - 1 : -1);
            }
            await maybeYield();
        }
        const result = { layout, edges: edges.data.slice(0, edges.length) };
        layoutCache.set(profiles, result);
        return result;
    };

    // Whole-image buffers, kept clear for the next filament. A second solid
    // made meanwhile gets its own, and so do other profiles.
    const createScratch = (layout: PieceLayout) => {
        const outline = new Outline();
        return {
            layout,
            outline,
            capper: createCapper(tessellation, width, height, outline),
            joinCap: createCapJoiner(tessellation, layout, width, height, pixelSize),
            /** 1 for each cell of a cap. */
            inside: new Uint8Array(width * height),
            /** What `joinCap` found, per set of profiles: filaments that meet have the same caps. */
            joinedCaps: new Map<string, Pieces | undefined>(),
            /** Each point's latest vertex, counted from one, or 0. */
            vertexAt: new PagedInt32(pointCount),
        };
    };
    let idle: ReturnType<typeof createScratch> | undefined;

    /** The solid's caps and walls, with one vertex per point and level. */
    const buildSurface = async (
        { levels, profiles, runs }: SolidColumns,
        { layout, edges }: { layout: PieceLayout; edges: ProfileEdges },
        yieldMesh: () => Promise<void>,
        report: (phase: MeshProgress['phase'], label: MessageCode, progress: number) => void
    ) => {
        const positions = growableFloat64();
        const indices = growableInt32();
        const capSides = new Growable((length) => new Int8Array(length));
        const vertexPoints = growableInt32();
        const vertexLevels = growableInt32();

        // The cells of each cap: per level, where columns start (facing down),
        // then where they end (facing up).
        const capStarts = new Int32Array(levels.length * 2 + 1);
        let activePixelCount = 0;
        const merged = layout.pieces.count > 0;
        /** Where each run of cells to cap starts and ends, in runs short enough for one step. */
        const covered = growableInt32();
        /** The same for every printed cell of a merged layout. */
        const printed = growableInt32();
        const list = (runList: Growable<Int32Array>, cell: number) => {
            if (cell % 256 > 0 && runList.data[runList.length - 1] === cell) {
                runList.data[runList.length - 1] = cell + 1;
            } else {
                runList.push(cell);
                runList.push(cell + 1);
            }
        };
        const cellCount = width * height;
        // Both passes stop after a bounded number of cells and caps, and return where.
        const countCaps = (cell: number) => {
            for (let work = 0; cell < cellCount && work < YIELD_CHECK_EVERY; cell++, work++) {
                if (profiles[cell] < 0) continue;
                const cellRuns = runs[profiles[cell]];
                if (cellRuns.length === 0) continue;
                activePixelCount++;
                if (merged) list(printed, cell);
                // A piece is capped where it starts.
                if (merged && layout.pieceAt(cell) < 0) continue;
                work += cellRuns.length;
                for (let i = 0; i < cellRuns.length; i++)
                    capStarts[cellRuns[i] * 2 + (i & 1) + 1]++;
                list(covered, cell);
            }
            return cell;
        };
        for (let cell = 0; cell < cellCount; ) {
            cell = countCaps(cell);
            await yieldMesh();
        }
        for (let i = 0; i < levels.length * 2; i++) capStarts[i + 1] += capStarts[i];
        const capCells = new Int32Array(capStarts[levels.length * 2]);
        const capFill = capStarts.slice();
        const listCaps = (run: number) => {
            for (let work = 0; run < covered.length && work < YIELD_CHECK_EVERY; run += 2) {
                for (let cell = covered.data[run]; cell < covered.data[run + 1]; cell++) {
                    const cellRuns = runs[profiles[cell]];
                    work += cellRuns.length;
                    for (let i = 0; i < cellRuns.length; i++)
                        capCells[capFill[cellRuns[i] * 2 + (i & 1)]++] = cell;
                }
            }
            return run;
        };
        for (let run = 0; run < covered.length; ) {
            run = listCaps(run);
            await yieldMesh();
        }

        const scratch = idle?.layout === layout ? idle : createScratch(layout);
        idle = undefined;
        const { outline, capper, joinCap, inside, joinedCaps, vertexAt } = scratch;
        // A number up to this one is a vertex on a lower level.
        let lowerVertices = 0;
        let level = 0;
        let up = false;
        const corners = new Int32Array(MAX_CAP_BOUNDARY_VERTICES);
        const emit = () => {
            const faces = triangulateCap(outline);
            if (!faces) return false;
            const { count, ids, xs, ys } = outline;
            for (let i = 0; i < count; i++) {
                const id = ids[i];
                let vertex = vertexAt.get(id);
                if (vertex <= lowerVertices) {
                    positions.push(xs[i]);
                    positions.push(ys[i]);
                    positions.push(levels[level]);
                    vertexPoints.push(id);
                    vertexLevels.push(level);
                    vertex = vertexPoints.length;
                    vertexAt.set(id, vertex);
                }
                corners[i] = vertex - 1;
            }
            for (const [a, b, c] of faces) {
                indices.push(corners[a]);
                indices.push(corners[up ? b : c]);
                indices.push(corners[up ? c : b]);
                capSides.push(up ? 1 : -1);
            }
            return true;
        };
        /** The same for a merged piece, with its points and faces ready. */
        const pieceCorners = growableInt32();
        const emitPiece = (pieces: Pieces, piece: number) => {
            const { from, to, facesFrom, facesTo } = pieces.at(piece);
            const { ids, xs, ys, faces } = pieces;
            pieceCorners.length = 0;
            for (let i = from; i < to; i++) {
                const id = ids.data[i];
                let vertex = vertexAt.get(id);
                if (vertex <= lowerVertices) {
                    positions.push(xs.data[i]);
                    positions.push(ys.data[i]);
                    positions.push(levels[level]);
                    vertexPoints.push(id);
                    vertexLevels.push(level);
                    vertex = vertexPoints.length;
                    vertexAt.set(id, vertex);
                }
                pieceCorners.push(vertex - 1);
            }
            const vertices = pieceCorners.data;
            for (let i = facesFrom; i < facesTo; i += 3) {
                indices.push(vertices[faces.data[i]]);
                indices.push(vertices[faces.data[up ? i + 1 : i + 2]]);
                indices.push(vertices[faces.data[up ? i + 2 : i + 1]]);
                capSides.push(up ? 1 : -1);
            }
        };
        /** Per profile, 1 if the cap covers it. */
        const capped = new Uint8Array(runs.length);
        const capRuns = growableInt32();
        /** Lists the cap's cells, and returns where in `printed` it stopped. */
        const listInside = (run: number) => {
            for (let work = 0; run < printed.length && work < YIELD_CHECK_EVERY; run += 2) {
                const from = printed.data[run];
                const to = printed.data[run + 1];
                work += to - from;
                for (let cell = from; cell < to; cell++) {
                    inside[cell] = capped[profiles[cell]];
                }
                listRuns(inside, from, to, capRuns);
            }
            return run;
        };
        const joinCaps = async () => {
            if (!merged) return undefined;
            for (let profile = 0; profile < runs.length; profile++) {
                const at = runs[profile].indexOf(level);
                capped[profile] = at >= 0 && at % 2 === Number(up) ? 1 : 0;
            }
            const key = capped.join('');
            if (joinedCaps.has(key)) return joinedCaps.get(key);
            capRuns.length = 0;
            for (let run = 0; run < printed.length; ) {
                run = listInside(run);
                await yieldMesh();
            }
            const joined = await joinCap(inside, capRuns, capper.open, yieldMesh);
            joinedCaps.set(key, joined);
            return joined;
        };
        for (let capIndex = 0; capIndex < levels.length * 2; capIndex++) {
            level = capIndex >> 1;
            up = capIndex % 2 === 1;
            if (!up) lowerVertices = vertexPoints.length;
            const from = capStarts[capIndex];
            const to = capStarts[capIndex + 1];
            if (from === to) continue;
            const joined = await joinCaps();
            for (let piece = 0; joined && piece < joined.count; piece++) {
                emitPiece(joined, piece);
                if (piece % 128 === 0) await yieldMesh();
            }
            if (joined) continue;
            for (let k = from; !merged && k < to; k++) {
                capper.add(capCells[k]);
                if (k % YIELD_CHECK_EVERY === 0) await yieldMesh();
            }
            for (let k = from; k < to; k++) {
                // Dense regions may hold many small special-cell caps.
                if ((k - from) % 128 === 0) {
                    const done = (capIndex + (k - from) / (to - from)) / (levels.length * 2);
                    report(
                        'caps',
                        SOLID_STEPS.caps,
                        progressBetween(SOLID_PROGRESS.edges, SOLID_PROGRESS.caps, done)
                    );
                    await yieldMesh();
                }
                if (merged) emitPiece(layout.pieces, layout.pieceAt(capCells[k]));
                else if (capper.open[capCells[k]]) await capper.cap(capCells[k], emit, yieldMesh);
            }
        }

        // Each point's vertices with their levels, ascending as the caps made
        // them. Walls need no others: where one starts or ends, exactly one of
        // its two columns has a cap, so its corners are on that cap's outline.
        report('walls', SOLID_STEPS.walls, SOLID_PROGRESS.caps);
        const vertexCount = vertexPoints.length;
        // Only points with vertices get a slot, counted from one: most of a
        // large, nearly empty image has none, so its size must not matter here.
        const slotAt = vertexAt;
        for (let vertex = 0; vertex < vertexCount; vertex++) {
            slotAt.set(vertexPoints.data[vertex], 0);
            if (vertex % YIELD_CHECK_EVERY === 0) await yieldMesh();
        }
        const slotStarts = growableInt32();
        slotStarts.push(0);
        for (let vertex = 0; vertex < vertexCount; vertex++) {
            const point = vertexPoints.data[vertex];
            let slot = slotAt.get(point);
            if (slot === 0) {
                slot = slotStarts.length;
                slotAt.set(point, slot);
                slotStarts.push(0);
            }
            slotStarts.data[slot]++;
            if (vertex % YIELD_CHECK_EVERY === 0) await yieldMesh();
        }
        // From here, slot s holds places starts[s - 1] up to starts[s].
        const starts = slotStarts.data;
        for (let slot = 1; slot < slotStarts.length; slot++) {
            starts[slot] += starts[slot - 1];
            if (slot % YIELD_CHECK_EVERY === 0) await yieldMesh();
        }
        const pointVertices = new Int32Array(vertexCount);
        const pointLevels = new Int32Array(vertexCount);
        const filled = starts.slice(0, slotStarts.length);
        for (let vertex = 0; vertex < vertexCount; vertex++) {
            const place = filled[slotAt.get(vertexPoints.data[vertex]) - 1]++;
            pointVertices[place] = vertex;
            pointLevels[place] = vertexLevels.data[vertex];
            if (vertex % YIELD_CHECK_EVERY === 0) await yieldMesh();
        }

        const firstFrom = (slot: number, start: number) => {
            let low = starts[slot - 1];
            let high = starts[slot];
            while (low < high) {
                const mid = (low + high) >> 1;
                if (pointLevels[mid] < start) low = mid + 1;
                else high = mid;
            }
            return low;
        };
        /** A wall between two levels, split at every level where a cap meets its corners. */
        const addWall = (from: number, to: number, start: number, end: number) => {
            const fromSlot = slotAt.get(from);
            const toSlot = slotAt.get(to);
            let i = firstFrom(fromSlot, start);
            let j = firstFrom(toSlot, start);
            const lastI = starts[fromSlot] - 1;
            const lastJ = starts[toSlot] - 1;
            for (;;) {
                const nextFrom = i < lastI ? pointLevels[i + 1] : Infinity;
                const nextTo = j < lastJ ? pointLevels[j + 1] : Infinity;
                if (nextFrom > end && nextTo > end) return;
                indices.push(pointVertices[i]);
                indices.push(pointVertices[j]);
                indices.push(pointVertices[nextTo <= nextFrom ? ++j : ++i]);
                capSides.push(0);
            }
        };
        // Walls: level ranges where exactly one side of an edge is covered,
        // facing the uncovered side.
        let work = 0;
        for (let edge = 0; edge < edges.length; edge += 4) {
            if (edge % 4096 === 0 || work > YIELD_CHECK_EVERY) {
                work = 0;
                const done = edge / edges.length;
                report(
                    'walls',
                    SOLID_STEPS.splitWalls,
                    progressBetween(SOLID_PROGRESS.walls, SOLID_PROGRESS.wallSplits, done)
                );
                await yieldMesh();
            }
            const left = runs[edges[edge + 2]];
            const right = edges[edge + 3] < 0 ? NO_RUNS : runs[edges[edge + 3]];
            work += left.length + right.length;
            let i = 0;
            let j = 0;
            let side = 0;
            let start = 0;
            while (i < left.length || j < right.length) {
                const mark = Math.min(
                    i < left.length ? left[i] : Infinity,
                    j < right.length ? right[j] : Infinity
                );
                while (i < left.length && left[i] === mark) i++;
                while (j < right.length && right[j] === mark) j++;
                // Past an odd number of marks, the column is covered.
                const nextSide = (i & 1) - (j & 1);
                if (nextSide === side) continue;
                if (side > 0) addWall(edges[edge], edges[edge + 1], start, mark);
                else if (side < 0) addWall(edges[edge + 1], edges[edge], start, mark);
                side = nextSide;
                start = mark;
            }
        }
        slotAt.clear();
        inside.fill(0);
        // Not kept if this one failed or was stopped, as it may not be clear.
        idle = scratch;
        return {
            positions: positions.data,
            vertexCount,
            indices: indices.data,
            cornerCount: indices.length,
            capSides: capSides.data,
            activePixelCount,
        };
    };

    return async (columns, meshOptions = {}) => {
        const startedAt = performance.now();
        const yieldMesh = createYield(meshOptions);
        const report = (phase: MeshProgress['phase'], label: MessageCode, progress: number) =>
            meshOptions.onProgress?.({ phase, label, progress });
        const shared = await profileLayout(columns.profiles, yieldMesh);
        report('topology', SOLID_STEPS.edges, SOLID_PROGRESS.edges);
        // Everything made here but the mesh itself is garbage before the
        // topology pass allocates its own buffers.
        const surface = await buildSurface(columns, shared, yieldMesh, report);

        report('topology', SOLID_STEPS.contacts, SOLID_PROGRESS.wallSplits);
        const split = await splitPinchedVertices(
            surface.positions,
            surface.vertexCount,
            surface.indices,
            surface.cornerCount,
            surface.capSides,
            yieldMesh,
            (f) =>
                report(
                    'topology',
                    SOLID_STEPS.contacts,
                    progressBetween(SOLID_PROGRESS.wallSplits, 1, f)
                )
        );
        report('topology', SOLID_STEPS.complete, 1);
        return {
            positions: split.positions,
            indices: split.indices,
            metrics: {
                mesher: strength === 'none' ? 'greedy' : 'smooth',
                elapsedMs: performance.now() - startedAt,
                activePixelCount: surface.activePixelCount,
                vertexCount: split.positions.length / 3,
                triangleCount: split.indices.length / 3,
            },
        };
    };
}
