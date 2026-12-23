import type { MessageCode, SmoothMeshingStrength } from '../types/index.ts';
import {
    createBoundaryVertexMapperAsync,
    createCapTriangulator,
    meshStepLabel,
    type MeshData,
    type MeshProgress,
    type MeshYieldOptions,
} from './meshing.ts';
import { messageCode } from './messageCode.ts';
import { MessageError } from './messageError.ts';
import { nextAnimationFrame } from './yield.ts';

type Point = { key: string; id: number; x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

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

// Keep each synchronous triangulation bounded, including successful caps.
const MAX_CAP_BOUNDARY_VERTICES = 1024;

function createYield(options: MeshYieldOptions) {
    let lastYield = performance.now();
    return async () => {
        if (performance.now() - lastYield < (options.yieldIntervalMs ?? 8)) return;
        await (options.onYield ?? nextAnimationFrame)();
        lastYield = performance.now();
    };
}

/**
 * The XY tessellation shared by every class, the carrier and the export solids:
 * smoothed grid vertices plus the diamonds that connect repeated diagonal
 * classes. Each pixel's polygon belongs to that pixel alone.
 */
async function createTessellation(
    layerCounts: Uint32Array | Uint16Array | Uint8Array,
    width: number,
    height: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions
) {
    const maybeYield = createYield(options);
    const stride = width + 1;
    const getCell = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? layerCounts[y * width + x] : 0;
    const neighbors = new Map<number, Set<number>>();
    const addEdge = (a: number, b: number) => {
        if (!neighbors.has(a)) neighbors.set(a, new Set());
        if (!neighbors.has(b)) neighbors.set(b, new Set());
        neighbors.get(a)!.add(b);
        neighbors.get(b)!.add(a);
    };

    // Label transitions include both internal color boundaries and transparency.
    for (let y = 0; strength !== 'none' && y < height; y++) {
        for (let x = 0; x < width; x++) {
            const label = getCell(x, y);
            if (!label) continue;
            const key = y * stride + x;
            if (getCell(x, y - 1) !== label) addEdge(key, key + 1);
            if (getCell(x + 1, y) !== label) addEdge(key + 1, key + stride + 1);
            if (getCell(x, y + 1) !== label) addEdge(key + stride, key + stride + 1);
            if (getCell(x - 1, y) !== label) addEdge(key, key + stride);
        }
        await maybeYield();
    }
    // Pin junctions rather than pulling a three/four-color intersection toward
    // one of its branches. All other chains use the existing strength presets.
    const mapVertex =
        strength === 'none'
            ? (x: number, y: number): [number, number] => [x, y]
            : await createBoundaryVertexMapperAsync(
                  neighbors,
                  width,
                  height,
                  strength,
                  true,
                  options
              );

    // A repeated diagonal class must connect across an edge, not a zero-width
    // contact. Assign a small shared diamond to one incident cell. The other
    // cells trim that same diamond from their corners; no mask is independently
    // expanded, and no whole source pixel is recolored or added.
    const diamondOwners = new Map<number, number>();
    const specialCells = new Uint8Array(width * height);
    for (let y = 1; y < height; y++) {
        for (let x = 1; x < width; x++) {
            const a = getCell(x - 1, y - 1);
            const b = getCell(x, y - 1);
            const c = getCell(x - 1, y);
            const d = getCell(x, y);
            const nw = a > 0 && d > 0 && ((a === d && a !== b && a !== c) || (!b && !c));
            const ne = b > 0 && c > 0 && ((b === c && b !== a && b !== d) || (!a && !d));
            if (!nw && !ne) continue;
            const owner = nw && (!ne || a < b) ? (y - 1) * width + x - 1 : (y - 1) * width + x;
            diamondOwners.set(y * stride + x, owner);
            for (const index of [
                (y - 1) * width + x - 1,
                (y - 1) * width + x,
                y * width + x - 1,
                y * width + x,
            ])
                specialCells[index] = 1;
        }
        await maybeYield();
    }

    const gridPointCount = stride * (height + 1);
    const vertex = (x: number, y: number): Point => {
        const [mx, my] = mapVertex(x, y);
        return { key: `v${y * stride + x}`, id: y * stride + x, x: mx, y: my };
    };
    const directions = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
    ] as const;
    const diamondPoint = (x: number, y: number, direction: number): Point => {
        const center = vertex(x, y);
        const [dx, dy] = directions[direction];
        const neighbor = vertex(x + dx, y + dy);
        return {
            key: `d${y * stride + x}/${direction}`,
            id: gridPointCount + (y * stride + x) * 4 + direction,
            x: center.x + (neighbor.x - center.x) * 0.1,
            y: center.y + (neighbor.y - center.y) * 0.1,
        };
    };
    const cellPolygon = (
        x: number,
        y: number,
        includeOwnedDiamonds = true,
        cornerVertex: (vx: number, vy: number, east: boolean) => Point = vertex
    ): Point[] => {
        const polygon: Point[] = [];
        const corners = [
            [x, y],
            [x + 1, y],
            [x + 1, y + 1],
            [x, y + 1],
        ];
        const incoming = [2, 3, 0, 1];
        const outgoing = [1, 2, 3, 0];
        for (let corner = 0; corner < 4; corner++) {
            const [vx, vy] = corners[corner];
            const owner = diamondOwners.get(vy * stride + vx);
            if (owner === undefined) {
                polygon.push(cornerVertex(vx, vy, vx === x));
            } else if (includeOwnedDiamonds && owner === y * width + x) {
                for (let step = 0; step < 4; step++) {
                    polygon.push(diamondPoint(vx, vy, (incoming[corner] + step) % 4));
                }
            } else {
                polygon.push(diamondPoint(vx, vy, incoming[corner]));
                polygon.push(diamondPoint(vx, vy, outgoing[corner]));
            }
        }
        return polygon;
    };

    return {
        stride,
        /** Point ids: grid vertices, then four diamond points per grid vertex. */
        gridPointCount,
        vertex,
        diamondPoint,
        directions,
        cellPolygon,
        diamondOwners,
        specialCells,
    };
}

/** Triangulates cap outlines at one pixel size, remembering the ones it has seen. */
function capTriangulator(pixelSize: number) {
    const triangulate = createCapTriangulator(
        Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize)
    );
    let xs = new Float32Array(256);
    let ys = new Float32Array(256);
    return (polygon: readonly Point[]) => {
        if (polygon.length > xs.length) {
            xs = new Float32Array(polygon.length);
            ys = new Float32Array(polygon.length);
        }
        for (let i = 0; i < polygon.length; i++) {
            xs[i] = polygon[i].x * pixelSize;
            ys[i] = polygon[i].y * pixelSize;
        }
        return triangulate(xs, ys, polygon.length);
    };
}

/**
 * One XY tessellation for every class and the carrier. The same class footprint
 * is reused at every Z level, so color interfaces and the carrier meet exactly.
 * None keeps grid vertices fixed, but shares corner repairs too: repairing
 * each binary mask independently can expand neighboring colors into each other.
 */
export async function createFlatPaintMesher(
    layerCounts: Uint32Array | Uint16Array | Uint8Array,
    width: number,
    height: number,
    pixelSize: number,
    strength: SmoothMeshingStrength,
    options: MeshYieldOptions = {}
): Promise<(mask: Uint8Array, options?: FlatPaintMaskOptions) => Promise<MeshData>> {
    const { stride, vertex, diamondPoint, directions, cellPolygon, diamondOwners, specialCells } =
        await createTessellation(layerCounts, width, height, strength, options);
    const mesher = strength === 'none' ? 'greedy' : 'smooth';
    const triangulateCap = capTriangulator(pixelSize);

    let sharedVisited: Uint8Array | undefined;
    let sharedVisitedBusy = false;
    return async (mask, meshOptions = {}) => {
        const startedAt = performance.now();
        const yieldMesh = createYield(meshOptions);
        const positions: number[] = [];
        const indices: number[] = [];
        const vertices = new Map<string, number>();
        const walls = new Map<string, [Point, Point]>();
        const cells = meshOptions.cells;
        // A listed mask reuses one visited buffer and clears what it marked,
        // so a small region of a large image costs its own cells, not the
        // image's. A second listed mask meshed meanwhile gets its own buffer.
        const reuseVisited = cells !== undefined && !sharedVisitedBusy;
        if (reuseVisited) {
            sharedVisited ??= new Uint8Array(width * height);
            sharedVisitedBusy = true;
        }
        const visited = reuseVisited ? sharedVisited! : new Uint8Array(width * height);
        const touched: number[] | undefined = reuseVisited ? [] : undefined;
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
        // A mask that joins different classes can hold two diagonal cells
        // without the other two at a corner the label repair left alone. Each
        // side keeps its own vertex there, so the shell touches itself along a
        // line, as separate class shells did, instead of four walls sharing an
        // edge.
        const cornerVertex = (vx: number, vy: number, east: boolean): Point => {
            const point = vertex(vx, vy);
            if (vx <= 0 || vy <= 0 || vx >= width || vy >= height) return point;
            const nw = mask[(vy - 1) * width + vx - 1];
            const ne = mask[(vy - 1) * width + vx];
            const sw = mask[vy * width + vx - 1];
            const se = mask[vy * width + vx];
            if (nw === ne || nw !== se || ne !== sw) return point;
            return { ...point, key: `${point.key}${east ? 'e' : 'w'}` };
        };
        const getVertex = (point: Point, top: boolean) => {
            const key = `${point.key}/${top ? 1 : 0}`;
            let index = vertices.get(key);
            if (index === undefined) {
                index = positions.length / 3;
                positions.push(point.x * pixelSize, point.y * pixelSize, top ? 1 : 0);
                vertices.set(key, index);
            }
            return index;
        };
        const emitPolygon = (polygon: Point[]) => {
            const faces = triangulateCap(polygon);
            if (!faces) return false;
            const top = polygon.map((p) => getVertex(p, true));
            const bottom = polygon.map((p) => getVertex(p, false));
            for (const [a, b, c] of faces) {
                indices.push(top[a], top[b], top[c], bottom[a], bottom[c], bottom[b]);
            }
            for (let i = 0; i < polygon.length; i++) {
                const a = polygon[i];
                const b = polygon[(i + 1) % polygon.length];
                const key = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
                // Interior edges cancel between conforming cap polygons.
                if (walls.has(key)) walls.delete(key);
                else walls.set(key, [a, b]);
            }
            return true;
        };
        const emitRectangle = async (rectangle: Rect) => {
            const reportChunks = 2 * (rectangle.w + rectangle.h) > MAX_CAP_BOUNDARY_VERTICES;
            const pending = [rectangle];
            while (pending.length > 0) {
                const { x, y, w, h } = pending.pop()!;
                if (2 * (w + h) <= MAX_CAP_BOUNDARY_VERTICES) {
                    const polygon: Point[] = [];
                    // Every grid edge is split identically across classes,
                    // the carrier, and differently merged rectangles.
                    // Only rectangle corners can be diagonal contacts.
                    for (let dx = 0; dx < w; dx++) polygon.push(cornerVertex(x + dx, y, true));
                    for (let dy = 0; dy < h; dy++) polygon.push(cornerVertex(x + w, y + dy, false));
                    for (let dx = w; dx > 0; dx--) polygon.push(cornerVertex(x + dx, y + h, false));
                    for (let dy = h; dy > 0; dy--) polygon.push(cornerVertex(x, y + dy, true));
                    if (emitPolygon(polygon)) {
                        completedCapCells += w * h;
                        if (reportChunks) {
                            reportCapsProgress((completedCapCells / (width * height)) * 0.9);
                        }
                        await yieldMesh();
                        continue;
                    }
                }
                // Split before large triangulations, and on precision failure.
                // Unit edge IDs stay shared; interior walls cancel exactly.
                // LIFO order emits the left/upper half first, as before.
                if (w >= h && w > 1) {
                    const left = Math.floor(w / 2);
                    pending.push({ x: x + left, y, w: w - left, h }, { x, y, w: left, h });
                } else if (h > 1) {
                    const upper = Math.floor(h / 2);
                    pending.push({ x, y: y + upper, w, h: h - upper }, { x, y, w, h: upper });
                } else {
                    throw new MessageError('messages:model.topology');
                }
            }
        };
        // The cap pass for one unvisited set cell: a special cell's own polygon
        // (returns true), or else the largest rectangle that starts there, which
        // the caller emits.
        const visitSpecialCell = (x: number, y: number, index: number) => {
            if (specialCells[index]) {
                visited[index] = 1;
                touched?.push(x, y, 1, 1);
                if (!emitPolygon(cellPolygon(x, y, true, cornerVertex))) {
                    // A concave corner repair can defeat ear clipping when
                    // almost-collinear edges round differently in Float32
                    // and 3MF coordinates. Split off the owned diamonds:
                    // the same footprint and boundary vertices are retained,
                    // and the internal edges cancel just like rectangle caps.
                    const pieces = [cellPolygon(x, y, false, cornerVertex)];
                    for (const [vx, vy] of [
                        [x, y],
                        [x + 1, y],
                        [x + 1, y + 1],
                        [x, y + 1],
                    ]) {
                        if (diamondOwners.get(vy * stride + vx) === index) {
                            pieces.push(
                                directions.map((_, direction) => diamondPoint(vx, vy, direction))
                            );
                        }
                    }
                    if (!pieces.every(emitPolygon)) {
                        throw new MessageError('messages:model.flatPaintTopology', { x, y });
                    }
                }
                completedCapCells++;
                return true;
            }
            return false;
        };
        // The largest rectangle starting at a cell: its width, whether the next
        // row extends it, and marking it visited. The loops grow it a row at a
        // time with a yield between rows, as the scan always has.
        const rectangleWidth = (x: number, index: number) => {
            let w = 1;
            while (
                x + w < width &&
                mask[index + w] &&
                !visited[index + w] &&
                !specialCells[index + w]
            )
                w++;
            return w;
        };
        const rowExtends = (x: number, y: number, w: number) => {
            for (let dx = 0; dx < w; dx++) {
                const next = y * width + x + dx;
                if (!mask[next] || visited[next] || specialCells[next]) return false;
            }
            return true;
        };
        const markRectangle = (x: number, y: number, w: number, h: number): Rect => {
            for (let dy = 0; dy < h; dy++)
                visited.fill(1, (y + dy) * width + x, (y + dy) * width + x + w);
            touched?.push(x, y, w, h);
            return { x, y, w, h };
        };
        try {
            reportCapsProgress(0);
            if (cells) {
                // Only the listed cells, in the same row-major order as the
                // whole-image scan below: unset cells add nothing to the mesh.
                let row = -1;
                for (let k = 0; k < cells.length; k++) {
                    const index = cells[k];
                    if (k > 0 && index <= cells[k - 1]) {
                        throw new Error('Flat Paint mask cells must be in ascending order');
                    }
                    const y = Math.floor(index / width);
                    const x = index - y * width;
                    if (y !== row) {
                        if (row >= 0) {
                            reportCapsProgress(((row + 1) / height) * 0.9);
                            await yieldMesh();
                        }
                        row = y;
                    }
                    if (k % 128 === 0) await yieldMesh();
                    if (!mask[index]) continue;
                    activePixelCount++;
                    if (visited[index]) continue;
                    if (visitSpecialCell(x, y, index)) continue;
                    const w = rectangleWidth(x, index);
                    let h = 1;
                    while (y + h < height && rowExtends(x, y + h, w)) {
                        h++;
                        await yieldMesh();
                    }
                    await emitRectangle(markRectangle(x, y, w, h));
                }
                if (row >= 0) {
                    reportCapsProgress(((row + 1) / height) * 0.9);
                    await yieldMesh();
                }
            } else {
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        // Dense rows may contain many small special-cell caps.
                        if (x % 128 === 0) await yieldMesh();
                        const index = y * width + x;
                        if (mask[index]) activePixelCount++;
                        if (!mask[index] || visited[index]) continue;
                        if (visitSpecialCell(x, y, index)) continue;
                        const w = rectangleWidth(x, index);
                        let h = 1;
                        while (y + h < height && rowExtends(x, y + h, w)) {
                            h++;
                            await yieldMesh();
                        }
                        await emitRectangle(markRectangle(x, y, w, h));
                    }
                    reportCapsProgress(((y + 1) / height) * 0.9);
                    await yieldMesh();
                }
            }
        } finally {
            if (touched) {
                // Leave the shared buffer clear for the next listed mask, even
                // after a failed cap: every mark is recorded as it is made.
                for (let i = 0; i < touched.length; i += 4) {
                    const x = touched[i];
                    const w = touched[i + 2];
                    for (let dy = 0; dy < touched[i + 3]; dy++) {
                        const start = (touched[i + 1] + dy) * width + x;
                        visited.fill(0, start, start + w);
                    }
                }
                sharedVisitedBusy = false;
            }
        }
        for (const [a, b] of walls.values()) {
            const ab = getVertex(a, false);
            const bb = getVertex(b, false);
            const at = getVertex(a, true);
            const bt = getVertex(b, true);
            indices.push(ab, bb, bt, ab, bt, at);
            await yieldMesh();
        }
        meshOptions.onProgress?.({
            phase: 'walls',
            label: meshStepLabel(mesher, 'complete'),
            progress: 1,
        });
        return {
            positions: new Float32Array(positions),
            indices,
            metrics: {
                mesher: strength === 'none' ? 'greedy' : 'smooth',
                elapsedMs: performance.now() - startedAt,
                activePixelCount,
                vertexCount: positions.length / 3,
                triangleCount: indices.length / 3,
            },
        };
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
    /** Coverage profile per pixel, or -1 where nothing prints. */
    profiles: Int32Array;
    /**
     * Per profile, the filament's covered levels as flat [start, end) pairs,
     * ascending, with touching ranges merged.
     */
    runs: readonly (readonly number[])[];
}

interface CellEdges {
    /** Edge from `a` to `b` as the `left` pixel's polygon runs it. */
    a: Point[];
    b: Point[];
    left: number[];
    /** The pixel across the edge, or -1. */
    right: number[];
}

const NO_RUNS: readonly number[] = [];
// Where each pass of the solid mesher ends, as a share of its progress, from
// timings of 736×1313 photo layouts. Separating contacts takes the rest.
const SOLID_PROGRESS = { edges: 0.03, caps: 0.45, walls: 0.51, wallSplits: 0.56 };

function progressBetween(start: number, end: number, fraction: number) {
    return start + (end - start) * Math.max(0, Math.min(1, fraction));
}
// Whole-mesh loops check for a due yield this often.
const YIELD_CHECK_EVERY = 1 << 14;

type NumberArray = Float64Array | Int32Array | Int8Array;

/** Numbers in a typed array that doubles as it fills, so large meshes stay off the JS heap. */
function growable<T extends NumberArray>(create: (length: number) => T) {
    let data = create(1024);
    let length = 0;
    return {
        push(value: number) {
            if (length === data.length) {
                const grown = create(data.length * 2);
                grown.set(data);
                data = grown;
            }
            data[length++] = value;
        },
        get length() {
            return length;
        },
        /** Backing array; entries past `length` are unused. */
        get data() {
            return data;
        },
    };
}

/**
 * Integer keys (up to 2^53) to non-negative integers, held in typed arrays.
 * A Map would box keys past 2^31 and keep a heap entry for every one of them.
 */
class IntIndexMap {
    private keys: Float64Array;
    private values: Int32Array;
    private mask: number;
    private count = 0;

    constructor(capacity = 1024) {
        let size = 1024;
        // Start between a third and two thirds full.
        while (size * 2 < capacity * 3) size *= 2;
        this.keys = new Float64Array(size);
        this.values = new Int32Array(size).fill(-1);
        this.mask = size - 1;
    }

    private slot(key: number) {
        const high = Math.floor(key / 4294967296);
        let hash = Math.imul((key >>> 0) ^ Math.imul(high, 0x9e3779b1), 0x85ebca6b);
        hash ^= hash >>> 13;
        let slot = hash & this.mask;
        while (this.values[slot] !== -1 && this.keys[slot] !== key) slot = (slot + 1) & this.mask;
        return slot;
    }

    /** The value for `key`, or -1. */
    get(key: number) {
        return this.values[this.slot(key)];
    }

    set(key: number, value: number) {
        const slot = this.slot(key);
        if (this.values[slot] === -1) {
            if ((this.count + 1) * 4 > this.values.length * 3) {
                this.grow();
                this.set(key, value);
                return;
            }
            this.count++;
            this.keys[slot] = key;
        }
        this.values[slot] = value;
    }

    private grow() {
        const { keys, values } = this;
        this.keys = new Float64Array(keys.length * 2);
        this.values = new Int32Array(values.length * 2).fill(-1);
        this.mask = this.values.length - 1;
        for (let slot = 0; slot < values.length; slot++) {
            if (values[slot] === -1) continue;
            const target = this.slot(keys[slot]);
            this.keys[target] = keys[slot];
            this.values[target] = values[slot];
        }
    }
}

/**
 * Gives each sheet its own vertex copies where a closed surface touches itself
 * along an edge or at a point, so every edge joins exactly two triangles.
 * Input vertices must be unique per position. The four triangles on a pinched
 * edge pair up around each filled wedge, which keeps solids that only touch
 * apart. Where the solid also connects around both ends of such an edge, that
 * leaves both pairs on the same two vertices; those edges pair around the empty
 * wedges instead, which splits the vertex at one end.
 *
 * Triangles are ordered around an edge by their normals, with caps taken as
 * exactly up or down (`capSides`: 1, -1, or 0 for walls). A sliver cap
 * triangle's third vertex can lie on either side of the edge.
 */
async function splitPinchedVertices(
    positions: Float64Array,
    vertexCount: number,
    indices: Int32Array,
    corners: number,
    capSides: Int8Array,
    maybeYield: () => Promise<void>,
    onProgress?: (fraction: number) => void
): Promise<{ positions: Float32Array; indices: number[] }> {
    const next = (h: number) => (h % 3 === 2 ? h - 2 : h + 1);
    // Each edge's half-edges, linked newest first; edges in first-seen order. Half-edges are
    // grouped by their lower vertex, so the last one to each upper vertex is a plain lookup.
    const edgeLink = new Int32Array(corners).fill(-1);
    // Half-edge h runs from corner h to corner next(h); its mate runs back. Until its mate is known,
    // the first half-edge of an edge holds the edge's newest one, which never comes before it.
    const mate = new Int32Array(corners).fill(-1);
    {
        const lower = (h: number) => Math.min(indices[h], indices[next(h)]);
        const starts = new Int32Array(vertexCount + 1);
        for (let h = 0; h < corners; h++) {
            starts[lower(h) + 1]++;
            if (h % YIELD_CHECK_EVERY === 0) {
                onProgress?.((0.08 * h) / corners);
                await maybeYield();
            }
        }
        for (let u = 0; u < vertexCount; u++) {
            starts[u + 1] += starts[u];
            if (u % YIELD_CHECK_EVERY === 0) await maybeYield();
        }
        const grouped = new Int32Array(corners);
        const filled = starts.slice(0, vertexCount);
        for (let h = 0; h < corners; h++) {
            grouped[filled[lower(h)]++] = h;
            if (h % YIELD_CHECK_EVERY === 0) {
                onProgress?.(0.08 + (0.1 * h) / corners);
                await maybeYield();
            }
        }
        // For the current lower vertex: each upper vertex's first and last half-edge so far.
        const firstTo = new Int32Array(vertexCount).fill(-1);
        const lastTo = new Int32Array(vertexCount);
        for (let u = 0; u < vertexCount; u++) {
            for (let i = starts[u]; i < starts[u + 1]; i++) {
                const h = grouped[i];
                const v = indices[h] + indices[next(h)] - u;
                // Groups ascend, so an earlier vertex's half-edges never look like this one's.
                if (firstTo[v] === -1 || lower(firstTo[v]) !== u) firstTo[v] = h;
                else edgeLink[h] = lastTo[v];
                lastTo[v] = h;
                mate[firstTo[v]] = h;
            }
            if (u % YIELD_CHECK_EVERY === 0) {
                onProgress?.(0.18 + (0.17 * u) / vertexCount);
                await maybeYield();
            }
        }
    }

    const pinches: number[][] = [];
    const radialOrder = (edges: number[]) => {
        const a = Math.min(indices[edges[0]], indices[next(edges[0])]);
        const b = Math.max(indices[edges[0]], indices[next(edges[0])]);
        const d = [0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k]);
        const length = Math.hypot(d[0], d[1], d[2]);
        for (let k = 0; k < 3; k++) d[k] /= length;
        const axis = [0, 1, 2].reduce((best, k) => (Math.abs(d[k]) < Math.abs(d[best]) ? k : best));
        const u = [0, 0, 0];
        u[axis] = 1;
        for (let k = 0; k < 3; k++) u[k] -= d[axis] * d[k];
        const uLength = Math.hypot(u[0], u[1], u[2]);
        for (let k = 0; k < 3; k++) u[k] /= uLength;
        const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        // A triangle lies on the side n × e of an edge it runs along e.
        const angle = (h: number) => {
            const from = indices[h] * 3;
            const to = indices[next(h)] * 3;
            const e = [0, 1, 2].map((k) => positions[to + k] - positions[from + k]);
            let n = [0, 0, capSides[Math.floor(h / 3)]];
            if (n[2] === 0) {
                const c = indices[next(next(h))] * 3;
                const f = [0, 1, 2].map((k) => positions[c + k] - positions[from + k]);
                n = [
                    e[1] * f[2] - e[2] * f[1],
                    e[2] * f[0] - e[0] * f[2],
                    e[0] * f[1] - e[1] * f[0],
                ];
            }
            const t = [
                n[1] * e[2] - n[2] * e[1],
                n[2] * e[0] - n[0] * e[2],
                n[0] * e[1] - n[1] * e[0],
            ];
            return Math.atan2(
                t[0] * w[0] + t[1] * w[1] + t[2] * w[2],
                t[0] * u[0] + t[1] * u[1] + t[2] * u[2]
            );
        };
        const sorted = [...edges].sort((p, q) => angle(p) - angle(q));
        // Turning from a triangle running b→a toward the next one crosses
        // filled space: outward normals face the other way.
        const start = sorted.findIndex((h) => indices[h] === b);
        const order = sorted.map((_, k) => sorted[(start + k) % 4]);
        if (order.some((h, k) => (indices[h] === b) !== (k % 2 === 0))) {
            throw new Error('Flat Paint solid has a pinched edge without alternating sheets');
        }
        return order;
    };
    for (let corner = 0; corner < corners; corner++) {
        if ((corner + 1) % YIELD_CHECK_EVERY === 0) {
            onProgress?.(0.35 + (0.25 * (corner + 1)) / corners);
            await maybeYield();
        }
        // Later half-edges of an edge point back to an earlier corner by now, or nowhere yet.
        const first = mate[corner];
        if (first < corner) continue;
        const edges: number[] = [];
        for (let h = first; h !== -1; h = edgeLink[h]) edges.push(h);
        if (edges.length === 2 && indices[edges[0]] === indices[next(edges[1])]) {
            mate[edges[0]] = edges[1];
            mate[edges[1]] = edges[0];
        } else if (edges.length === 4) {
            pinches.push(radialOrder(edges));
        } else {
            throw new Error('Flat Paint solid has an edge without two opposite triangles');
        }
    }
    await maybeYield();

    const parent = new Int32Array(corners);
    const find = (h: number) => {
        while (parent[h] !== h) {
            parent[h] = parent[parent[h]];
            h = parent[h];
        }
        return h;
    };
    const union = (p: number, q: number) => {
        const rp = find(p);
        const rq = find(q);
        if (rp !== rq) parent[rp] = rq;
    };
    // 0 pairs around filled wedges, 1 around empty ones.
    const modes = new Uint8Array(pinches.length);
    const pairs = (order: number[], mode: number) =>
        mode === 0
            ? [
                  [order[0], order[1]],
                  [order[2], order[3]],
              ]
            : [
                  [order[1], order[2]],
                  [order[3], order[0]],
              ];
    for (let round = 0; ; round++) {
        pinches.forEach((order, i) => {
            for (const [p, q] of pairs(order, modes[i])) {
                mate[p] = q;
                mate[q] = p;
            }
        });
        for (let h = 0; h < corners; h++) parent[h] = h;
        for (let h = 0; h < corners; h++) {
            if (h % YIELD_CHECK_EVERY === 0) await maybeYield();
            const m = mate[h];
            if (m < h) continue;
            union(h, next(m));
            union(next(h), m);
        }
        // Flip one shared edge per vertex sheet a round: each flip splits it.
        const claimed = new Set<number>();
        let flipped = false;
        pinches.forEach((order, i) => {
            // The first triangle of each pair runs the edge the same way.
            const [[p], [q]] = pairs(order, modes[i]);
            const ends = [find(p), find(next(p))];
            const shared = ends[0] === find(q) && ends[1] === find(next(q));
            if (!shared || claimed.has(ends[0]) || claimed.has(ends[1])) return;
            claimed.add(ends[0]);
            claimed.add(ends[1]);
            modes[i] ^= 1;
            flipped = true;
        });
        if (!flipped) break;
        if (round > 64) throw new Error('Unable to separate a pinched Flat Paint solid');
        // Rounds rarely run long; approach the split pass without reaching it.
        onProgress?.(0.85 - 0.25 / (round + 2));
        await maybeYield();
    }
    onProgress?.(0.85);

    // Number the copies in corner order, then fill their positions.
    const copies = new Int32Array(corners).fill(-1);
    const copySource = new Int32Array(corners);
    const splitIndices = new Array<number>(corners);
    let copyCount = 0;
    for (let h = 0; h < corners; h++) {
        if (h % YIELD_CHECK_EVERY === 0) {
            onProgress?.(0.85 + (0.15 * h) / corners);
            await maybeYield();
        }
        const root = find(h);
        let index = copies[root];
        if (index === -1) {
            index = copyCount++;
            copySource[index] = indices[h];
            copies[root] = index;
        }
        splitIndices[h] = index;
    }
    const splitPositions = new Float32Array(copyCount * 3);
    for (let index = 0; index < copyCount; index++) {
        const source = copySource[index] * 3;
        splitPositions[index * 3] = positions[source];
        splitPositions[index * 3 + 1] = positions[source + 1];
        splitPositions[index * 3 + 2] = positions[source + 2];
    }
    return { positions: splitPositions, indices: splitIndices };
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
    const {
        stride,
        gridPointCount,
        vertex,
        directions,
        diamondPoint,
        cellPolygon,
        diamondOwners,
        specialCells,
    } = await createTessellation(layerCounts, width, height, strength, options);
    const triangulateCap = capTriangulator(pixelSize);
    const gridPoints = new Map<number, Point>();
    const gridPoint = (x: number, y: number) => {
        const id = y * stride + x;
        let point = gridPoints.get(id);
        if (!point) {
            point = vertex(x, y);
            gridPoints.set(id, point);
        }
        return point;
    };
    const pointIdCount = gridPointCount * 5;
    const edgeCache = new WeakMap<Int32Array, CellEdges>();
    const cellEdges = async (profiles: Int32Array, maybeYield: () => Promise<void>) => {
        const cached = edgeCache.get(profiles);
        if (cached) return cached;
        const edges: CellEdges = { a: [], b: [], left: [], right: [] };
        const numericKeys = pointIdCount * pointIdCount <= Number.MAX_SAFE_INTEGER;
        // Grows with the edges found: sparse crops trace few of them.
        const numericSlots = numericKeys ? new IntIndexMap() : undefined;
        const textSlots = numericKeys ? undefined : new Map<string, number>();
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const cell = y * width + x;
                if (profiles[cell] < 0) continue;
                const polygon = specialCells[cell]
                    ? cellPolygon(x, y)
                    : [
                          gridPoint(x, y),
                          gridPoint(x + 1, y),
                          gridPoint(x + 1, y + 1),
                          gridPoint(x, y + 1),
                      ];
                for (let i = 0; i < polygon.length; i++) {
                    const a = polygon[i];
                    const b = polygon[(i + 1) % polygon.length];
                    const low = Math.min(a.id, b.id);
                    const high = Math.max(a.id, b.id);
                    const key = numericKeys ? low * pointIdCount + high : `${low}|${high}`;
                    const slot =
                        typeof key === 'number'
                            ? numericSlots!.get(key)
                            : (textSlots!.get(key) ?? -1);
                    if (slot === -1) {
                        if (typeof key === 'number') numericSlots!.set(key, edges.a.length);
                        else textSlots!.set(key, edges.a.length);
                        edges.a.push(a);
                        edges.b.push(b);
                        edges.left.push(cell);
                        edges.right.push(-1);
                    } else {
                        // Conforming polygons run a shared edge in opposite directions.
                        edges.right[slot] = cell;
                    }
                }
            }
            await maybeYield();
        }
        edgeCache.set(profiles, edges);
        return edges;
    };

    return async ({ levels, profiles, runs }, meshOptions = {}) => {
        const startedAt = performance.now();
        const yieldMesh = createYield(meshOptions);
        const report = (phase: MeshProgress['phase'], label: MessageCode, progress: number) =>
            meshOptions.onProgress?.({ phase, label, progress });
        const edges = await cellEdges(profiles, yieldMesh);
        report('topology', SOLID_STEPS.edges, SOLID_PROGRESS.edges);
        // Cap and wall building: everything made here but the mesh itself
        // is garbage before the topology pass allocates its own buffers.
        const surface = await (async () => {
            const levelCount = levels.length;
            const positions = growable((length) => new Float64Array(length));
            const indices = growable((length) => new Int32Array(length));
            const capSides = growable((length) => new Int8Array(length));
            const vertices = new IntIndexMap();
            // Each vertex's point and level, for splitting walls.
            const vertexPoints = growable((length) => new Float64Array(length));
            const vertexLevels = growable((length) => new Int32Array(length));
            let vertexCount = 0;
            const getVertex = (point: Point, level: number) => {
                const key = point.id * levelCount + level;
                let index = vertices.get(key);
                if (index === -1) {
                    index = vertexCount++;
                    positions.push(point.x * pixelSize);
                    positions.push(point.y * pixelSize);
                    positions.push(levels[level]);
                    vertexPoints.push(point.id);
                    vertexLevels.push(level);
                    vertices.set(key, index);
                }
                return index;
            };

            // Caps: one pass per level for bottoms (facing down) and tops.
            const bottoms = Array.from({ length: levelCount }, () => [] as number[]);
            const tops = Array.from({ length: levelCount }, () => [] as number[]);
            let activePixelCount = 0;
            for (let cell = 0; cell < width * height; cell++) {
                const cellRuns = profiles[cell] < 0 ? NO_RUNS : runs[profiles[cell]];
                if (cellRuns.length > 0) activePixelCount++;
                for (let i = 0; i < cellRuns.length; i += 2) {
                    bottoms[cellRuns[i]].push(cell);
                    tops[cellRuns[i + 1]].push(cell);
                }
            }
            const emitCap = (polygon: Point[], level: number, up: boolean) => {
                const faces = triangulateCap(polygon);
                if (!faces) return false;
                const ids = polygon.map((p) => getVertex(p, level));
                for (const [a, b, c] of faces) {
                    indices.push(ids[a]);
                    indices.push(ids[up ? b : c]);
                    indices.push(ids[up ? c : b]);
                    capSides.push(up ? 1 : -1);
                }
                return true;
            };
            const emitRectangle = async (rectangle: Rect, level: number, up: boolean) => {
                const pending = [rectangle];
                while (pending.length > 0) {
                    const { x, y, w, h } = pending.pop()!;
                    if (2 * (w + h) <= MAX_CAP_BOUNDARY_VERTICES) {
                        // Every grid vertex on the outline, as on neighboring walls.
                        const polygon: Point[] = [];
                        for (let dx = 0; dx < w; dx++) polygon.push(gridPoint(x + dx, y));
                        for (let dy = 0; dy < h; dy++) polygon.push(gridPoint(x + w, y + dy));
                        for (let dx = w; dx > 0; dx--) polygon.push(gridPoint(x + dx, y + h));
                        for (let dy = h; dy > 0; dy--) polygon.push(gridPoint(x, y + dy));
                        if (emitCap(polygon, level, up)) {
                            await yieldMesh();
                            continue;
                        }
                    }
                    if (w >= h && w > 1) {
                        const left = Math.floor(w / 2);
                        pending.push({ x: x + left, y, w: w - left, h }, { x, y, w: left, h });
                    } else if (h > 1) {
                        const upper = Math.floor(h / 2);
                        pending.push({ x, y: y + upper, w, h: h - upper }, { x, y, w, h: upper });
                    } else {
                        throw new MessageError('messages:model.topology');
                    }
                }
            };
            const emitSpecialCell = (x: number, y: number, level: number, up: boolean) => {
                if (emitCap(cellPolygon(x, y), level, up)) return;
                // Same fallback as the slab mesher: split off the owned diamonds.
                const pieces = [cellPolygon(x, y, false)];
                for (const [vx, vy] of [
                    [x, y],
                    [x + 1, y],
                    [x + 1, y + 1],
                    [x, y + 1],
                ]) {
                    if (diamondOwners.get(vy * stride + vx) === y * width + x) {
                        pieces.push(
                            directions.map((_, direction) => diamondPoint(vx, vy, direction))
                        );
                    }
                }
                if (!pieces.every((piece) => emitCap(piece, level, up))) {
                    throw new MessageError('messages:model.flatPaintTopology', { x, y });
                }
            };
            const mask = new Uint8Array(width * height);
            const visited = new Uint8Array(width * height);
            for (let level = 0; level < levelCount; level++) {
                for (const [cells, up] of [
                    [bottoms[level], false],
                    [tops[level], true],
                ] as const) {
                    if (cells.length === 0) continue;
                    for (const cell of cells) mask[cell] = 1;
                    for (let k = 0; k < cells.length; k++) {
                        // Dense regions may hold many small special-cell caps.
                        if (k % 128 === 0) {
                            report(
                                'caps',
                                SOLID_STEPS.caps,
                                progressBetween(
                                    SOLID_PROGRESS.edges,
                                    SOLID_PROGRESS.caps,
                                    (level + (up ? 0.5 : 0) + (0.5 * k) / cells.length) / levelCount
                                )
                            );
                            await yieldMesh();
                        }
                        const index = cells[k];
                        if (visited[index]) continue;
                        const x = index % width;
                        const y = (index - x) / width;
                        if (specialCells[index]) {
                            visited[index] = 1;
                            emitSpecialCell(x, y, level, up);
                            continue;
                        }
                        let w = 1;
                        while (
                            x + w < width &&
                            mask[index + w] &&
                            !visited[index + w] &&
                            !specialCells[index + w]
                        )
                            w++;
                        let h = 1;
                        while (y + h < height) {
                            let extend = true;
                            for (let dx = 0; dx < w; dx++) {
                                const next = (y + h) * width + x + dx;
                                if (!mask[next] || visited[next] || specialCells[next]) {
                                    extend = false;
                                    break;
                                }
                            }
                            if (!extend) break;
                            h++;
                        }
                        for (let dy = 0; dy < h; dy++)
                            visited.fill(1, (y + dy) * width + x, (y + dy) * width + x + w);
                        await emitRectangle({ x, y, w, h }, level, up);
                    }
                    for (const cell of cells) {
                        mask[cell] = 0;
                        visited[cell] = 0;
                    }
                    await yieldMesh();
                }
            }

            // Walls: level ranges where exactly one side of an edge is covered,
            // facing the uncovered side.
            // Each wall: its edge, whether it runs a→b, and its level range.
            const wallEdges = growable((length) => new Int32Array(length));
            const wallForward = growable((length) => new Int8Array(length));
            const wallStarts = growable((length) => new Int32Array(length));
            const wallEnds = growable((length) => new Int32Array(length));
            for (let edge = 0; edge < edges.a.length; edge++) {
                const leftProfile = profiles[edges.left[edge]];
                const rightProfile = edges.right[edge] < 0 ? -1 : profiles[edges.right[edge]];
                if (leftProfile === rightProfile) continue;
                const leftRuns = runs[leftProfile];
                const rightRuns = rightProfile < 0 ? NO_RUNS : runs[rightProfile];
                if (leftRuns.length === 0 && rightRuns.length === 0) continue;
                const marks = [...new Set([...leftRuns, ...rightRuns])].sort((p, q) => p - q);
                let i = 0;
                let j = 0;
                let open: { side: number; start: number; end: number } | undefined;
                const close = () => {
                    if (!open) return;
                    const [from, to] =
                        open.side > 0
                            ? [edges.a[edge], edges.b[edge]]
                            : [edges.b[edge], edges.a[edge]];
                    for (const point of [from, to]) {
                        getVertex(point, open.start);
                        getVertex(point, open.end);
                    }
                    wallEdges.push(edge);
                    wallForward.push(open.side > 0 ? 1 : 0);
                    wallStarts.push(open.start);
                    wallEnds.push(open.end);
                    open = undefined;
                };
                for (let k = 0; k + 1 < marks.length; k++) {
                    const start = marks[k];
                    while (i < leftRuns.length && leftRuns[i + 1] <= start) i += 2;
                    while (j < rightRuns.length && rightRuns[j + 1] <= start) j += 2;
                    const inLeft = i < leftRuns.length && leftRuns[i] <= start;
                    const inRight = j < rightRuns.length && rightRuns[j] <= start;
                    const side = inLeft === inRight ? 0 : inLeft ? 1 : -1;
                    if (open && open.side === side) {
                        open.end = marks[k + 1];
                        continue;
                    }
                    close();
                    if (side !== 0) open = { side, start, end: marks[k + 1] };
                }
                close();
                if (edge % 1024 === 0) {
                    report(
                        'walls',
                        SOLID_STEPS.walls,
                        progressBetween(
                            SOLID_PROGRESS.caps,
                            SOLID_PROGRESS.walls,
                            edge / edges.a.length
                        )
                    );
                    await yieldMesh();
                }
            }
            // Each point's levels with a vertex, sorted. Every vertex exists by
            // now: splitting walls only reuses them.
            const pointSlots = new IntIndexMap();
            const slotOf = new Int32Array(vertexCount);
            let slotCount = 0;
            for (let vertex = 0; vertex < vertexCount; vertex++) {
                if (vertex % YIELD_CHECK_EVERY === 0) await yieldMesh();
                const pointId = vertexPoints.data[vertex];
                let slot = pointSlots.get(pointId);
                if (slot === -1) {
                    slot = slotCount++;
                    pointSlots.set(pointId, slot);
                }
                slotOf[vertex] = slot;
            }
            const slotStarts = new Int32Array(slotCount + 1);
            for (let vertex = 0; vertex < vertexCount; vertex++) slotStarts[slotOf[vertex] + 1]++;
            for (let slot = 0; slot < slotCount; slot++) slotStarts[slot + 1] += slotStarts[slot];
            const slotFill = slotStarts.slice(0, slotCount);
            const pointLevels = new Int32Array(vertexCount);
            for (let vertex = 0; vertex < vertexCount; vertex++) {
                if (vertex % YIELD_CHECK_EVERY === 0) await yieldMesh();
                pointLevels[slotFill[slotOf[vertex]]++] = vertexLevels.data[vertex];
            }
            for (let slot = 0; slot < slotCount; slot++) {
                if (slot % YIELD_CHECK_EVERY === 0) await yieldMesh();
                const end = slotStarts[slot + 1];
                if (end - slotStarts[slot] > 32) {
                    pointLevels.subarray(slotStarts[slot], end).sort();
                    continue;
                }
                // Most points have a few levels, mostly in order already.
                for (let k = slotStarts[slot] + 1; k < end; k++) {
                    const level = pointLevels[k];
                    let j = k - 1;
                    while (j >= slotStarts[slot] && pointLevels[j] > level) {
                        pointLevels[j + 1] = pointLevels[j];
                        j--;
                    }
                    pointLevels[j + 1] = level;
                }
            }
            // Levels in [start, end] with a vertex at the point.
            const levelsBetween = (point: Point, start: number, end: number) => {
                const slot = pointSlots.get(point.id);
                let low = slotStarts[slot];
                let high = slotStarts[slot + 1];
                const last = high;
                while (low < high) {
                    const mid = (low + high) >> 1;
                    if (pointLevels[mid] < start) low = mid + 1;
                    else high = mid;
                }
                const result: number[] = [];
                for (let k = low; k < last && pointLevels[k] <= end; k++)
                    result.push(pointLevels[k]);
                return result;
            };
            const wallCount = wallEdges.length;
            for (let index = 0; index < wallCount; index++) {
                const edge = wallEdges.data[index];
                const forward = wallForward.data[index] === 1;
                const from = forward ? edges.a[edge] : edges.b[edge];
                const to = forward ? edges.b[edge] : edges.a[edge];
                const start = wallStarts.data[index];
                const end = wallEnds.data[index];
                const fromLevels = levelsBetween(from, start, end);
                const toLevels = levelsBetween(to, start, end);
                let i = 0;
                let j = 0;
                while (i + 1 < fromLevels.length || j + 1 < toLevels.length) {
                    const a = getVertex(from, fromLevels[i]);
                    const b = getVertex(to, toLevels[j]);
                    const c =
                        i + 1 === fromLevels.length ||
                        (j + 1 < toLevels.length && toLevels[j + 1] <= fromLevels[i + 1])
                            ? getVertex(to, toLevels[++j])
                            : getVertex(from, fromLevels[++i]);
                    indices.push(a);
                    indices.push(b);
                    indices.push(c);
                    capSides.push(0);
                }
                if (index % 1024 === 0) {
                    report(
                        'walls',
                        SOLID_STEPS.splitWalls,
                        progressBetween(
                            SOLID_PROGRESS.walls,
                            SOLID_PROGRESS.wallSplits,
                            index / wallCount
                        )
                    );
                    await yieldMesh();
                }
            }
            return {
                positions: positions.data,
                vertexCount,
                indices: indices.data,
                cornerCount: indices.length,
                capSides: capSides.data,
                activePixelCount,
            };
        })();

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
