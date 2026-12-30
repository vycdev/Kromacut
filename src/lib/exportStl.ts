// Binary STL exporter (Kromacut)
// Writes a model's meshes (respecting their world transforms) into one binary STL Blob.
import * as THREE from 'three';
import type { SmoothMeshingStrength } from '../types/index.ts';
import type { ExportMesh, ExportModel } from '../types/modelMesh.ts';
import { applyMatrix4ToPoint, IDENTITY_MATRIX, matricesEqual, meshMatrix } from './exportMesh.ts';
import { exportModelFromObject } from './exportObjectModel.ts';
import {
    buildHeightfieldTriangles,
    repairHeightfieldCornerContacts,
    TriangleCorners,
} from './heightfieldMesh.ts';
import { STL_TRIANGLE_BYTES, writeStlHeader, writeStlTriangle } from './binaryStl.ts';
import { MessageError } from './messageError.ts';
import { buildSmoothReliefSolid, reliefLevelCounts } from './smoothRelief.ts';
import { yieldToEventLoop } from './yield.ts';

type ExportGeometrySource = {
    positions: ArrayLike<number>;
    indices?: ArrayLike<number>;
    itemSize?: number;
    activePixels?: ArrayLike<number | boolean>;
    width?: number;
    height?: number;
    pixelSize?: number;
    topZ?: number;
    /** Bottom of the layer in output units; smoothed relief layers carry it. */
    baseZ?: number;
    compactHeightfield?: boolean;
    /** Set on smoothed relief layers, which export as one solid (#111). */
    smoothReliefStrength?: SmoothMeshingStrength;
};

/** Flat surfaces of the compact STL: polygon faces, or rectangles in the fallback mesher. */
export type CompactStlStats = {
    mode: 'heightfield';
    topQuads: number;
    bottomQuads: number;
    horizontalWallQuads: number;
    verticalWallQuads: number;
    totalQuads: number;
    triangleCount: number;
};

type CompactHeightfieldResult = {
    triangles: TriangleCorners;
    stats: CompactStlStats;
};

/** Hands the compact STL's face counts to end-to-end tests, when a test page asks for them. */
export function publishStlStats(stats: CompactStlStats) {
    const target = globalThis as typeof globalThis & {
        __KROMACUT_E2E?: { lastStlExport?: CompactStlStats };
    };

    if (target.__KROMACUT_E2E) {
        target.__KROMACUT_E2E.lastStlExport = stats;
    }
}

/**
 * Most pixel edges between two heights (or a height and the outside) one compact STL may have.
 * Its face mesher needs about 330 bytes of JS heap per edge, so this keeps it near 3 GB; past
 * it a busy photo would exhaust the tab's heap (4 GB at most) and crash it. A noisy 16-color
 * 20-megapixel photo has about 8.9 million.
 */
export const MAX_STL_HEIGHTFIELD_EDGES = 9_000_000;

/** The edge budget for this device: less where the browser reports under 8 GB of memory. */
function stlEdgeBudget(): number {
    const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory;
    return typeof memory === 'number' && memory > 0 && memory < 8
        ? Math.floor((MAX_STL_HEIGHTFIELD_EDGES * memory) / 8)
        : MAX_STL_HEIGHTFIELD_EDGES;
}

/** Pixel edges where the height changes, the outline of every face the STL will have. */
export function countHeightfieldEdges(heightUnits: Int32Array, width: number, height: number) {
    let edges = 0;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const own = heightUnits[row + x];
            const left = x > 0 ? heightUnits[row + x - 1] : 0;
            const up = y > 0 ? heightUnits[row - width + x] : 0;
            if (own !== left) edges++;
            if (own !== up) edges++;
        }
        if (width > 0 && heightUnits[row + width - 1] !== 0) edges++;
    }
    for (let x = 0; x < width; x++) {
        if (height > 0 && heightUnits[(height - 1) * width + x] !== 0) edges++;
    }
    return edges;
}

/** Kromacut's own export geometry (positions, indices and layer data), or null for a plain one. */
function getKromacutExportGeometry(mesh: ExportMesh): ExportGeometrySource | null {
    if (mesh.attribute || !mesh.positions || !mesh.indices) return null;
    return {
        ...mesh.layer,
        positions: mesh.positions,
        indices: mesh.indices,
        itemSize: mesh.itemSize ?? 3,
    };
}

function readTransformedPosition(
    positions: ArrayLike<number>,
    itemSize: number,
    vertexIndex: number,
    e: ArrayLike<number>,
    out: Float64Array
) {
    const offset = vertexIndex * itemSize;
    const x = positions[offset];
    const y = positions[offset + 1];
    const z = positions[offset + 2];

    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
}

const HEIGHT_UNIT_SCALE = 100000;

function toHeightUnits(value: number) {
    return Math.round(value * HEIGHT_UNIT_SCALE);
}

function fromHeightUnits(value: number) {
    return value / HEIGHT_UNIT_SCALE;
}

/**
 * Smoothed relief layers are closed slabs stacked on each other. Written one after another they
 * would leave a pair of opposite caps on every interface, so the STL is one stepped solid over
 * the layers' shared tessellation instead (#111). Returns null unless every mesh is a smoothed
 * relief layer of one stack.
 */
async function buildSmoothReliefStlSolid(
    meshes: ExportMesh[],
    onProgress?: (fraction: number) => void
): Promise<{
    mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> };
    matrix: ArrayLike<number>;
} | null> {
    const layers: Array<{
        mask: ArrayLike<number | boolean>;
        baseZ: number;
        topZ: number;
    }> = [];
    let shape: { width: number; height: number; pixelSize: number } | undefined;
    let strength: SmoothMeshingStrength | undefined;
    const matrix = meshMatrix(meshes[0]?.matrix);
    for (const mesh of meshes) {
        const source = getKromacutExportGeometry(mesh);
        if (
            !source?.smoothReliefStrength ||
            source.smoothReliefStrength === 'none' ||
            !source.activePixels ||
            source.width === undefined ||
            source.height === undefined ||
            source.pixelSize === undefined ||
            source.topZ === undefined ||
            source.baseZ === undefined ||
            !Number.isFinite(source.topZ) ||
            !Number.isFinite(source.baseZ) ||
            source.activePixels.length !== source.width * source.height ||
            !matricesEqual(meshMatrix(mesh.matrix), matrix)
        ) {
            return null;
        }
        if (!shape) {
            shape = { width: source.width, height: source.height, pixelSize: source.pixelSize };
            strength = source.smoothReliefStrength;
        } else if (
            shape.width !== source.width ||
            shape.height !== source.height ||
            shape.pixelSize !== source.pixelSize ||
            strength !== source.smoothReliefStrength
        ) {
            return null;
        }
        layers.push({ mask: source.activePixels, baseZ: source.baseZ, topZ: source.topZ });
    }
    // One closed slab has no inner caps: keep it exactly as built.
    if (!shape || !strength || layers.length < 2) return null;
    layers.sort((a, b) => a.topZ - b.topZ);
    // One stack: each layer starts where the one below it ends.
    const levels = [layers[0].baseZ];
    for (const layer of layers) {
        if (Math.abs(layer.baseZ - levels[levels.length - 1]) > 1e-6 || layer.topZ <= layer.baseZ) {
            return null;
        }
        levels.push(layer.topZ);
    }
    const masks = layers.map((layer) => Uint8Array.from(layer.mask, (value) => (value ? 1 : 0)));
    const counts = reliefLevelCounts(masks, shape.width * shape.height);
    if (!counts) return null;
    try {
        const mesh = await buildSmoothReliefSolid(
            counts,
            levels,
            shape.width,
            shape.height,
            shape.pixelSize,
            strength,
            {
                yieldIntervalMs: 100,
                onYield: yieldToEventLoop,
                onProgress: (progress) => onProgress?.(progress.progress),
            }
        );
        return { mesh, matrix: Array.from(matrix) };
    } catch (error) {
        // A solid the mesher cannot build safely still exports as the layers did before.
        console.warn('Smoothed relief STL solid failed; writing the layers instead', error);
        return null;
    }
}

/** Raises a layer's pixels to its top, where they are lower. */
function raiseActivePixels(
    heightUnits: Int32Array,
    activePixels: ArrayLike<number | boolean>,
    topUnits: number
) {
    for (let i = 0; i < heightUnits.length; i++) {
        if (activePixels[i] && topUnits > heightUnits[i]) heightUnits[i] = topUnits;
    }
}

function buildKromacutHeightfieldQuads(meshes: ExportMesh[]): CompactHeightfieldResult | null {
    const layerSources: Required<
        Pick<ExportGeometrySource, 'activePixels' | 'width' | 'height' | 'pixelSize' | 'topZ'>
    >[] = [];
    let width = 0;
    let height = 0;
    let pixelSize = 0;

    for (const mesh of meshes) {
        const source = getKromacutExportGeometry(mesh);

        if (
            source?.compactHeightfield === false ||
            !source?.activePixels ||
            source.width === undefined ||
            source.height === undefined ||
            source.pixelSize === undefined ||
            source.topZ === undefined ||
            !matricesEqual(meshMatrix(mesh.matrix), IDENTITY_MATRIX)
        ) {
            return null;
        }

        if (layerSources.length === 0) {
            width = source.width;
            height = source.height;
            pixelSize = source.pixelSize;
        } else if (
            width !== source.width ||
            height !== source.height ||
            pixelSize !== source.pixelSize
        ) {
            return null;
        }

        layerSources.push({
            activePixels: source.activePixels,
            width: source.width,
            height: source.height,
            pixelSize: source.pixelSize,
            topZ: source.topZ,
        });
    }

    if (layerSources.length === 0 || width <= 0 || height <= 0 || pixelSize <= 0) {
        return null;
    }

    layerSources.sort((a, b) => a.topZ - b.topZ);

    const heightUnits = new Int32Array(width * height);
    const uniqueHeights = new Set<number>();

    for (const source of layerSources) {
        raiseActivePixels(heightUnits, source.activePixels, toHeightUnits(source.topZ));
    }

    repairHeightfieldCornerContacts(heightUnits, width, height);

    let lastUnit = 0;
    for (let i = 0; i < heightUnits.length; i++) {
        const heightUnit = heightUnits[i];
        if (heightUnit > 0 && heightUnit !== lastUnit) uniqueHeights.add(heightUnit);
        lastUnit = heightUnit;
    }

    if (uniqueHeights.size === 0) {
        return null;
    }

    if (countHeightfieldEdges(heightUnits, width, height) > stlEdgeBudget()) {
        throw new MessageError('messages:files.stlTooDetailed');
    }

    // One polygon per flat face; the rectangle mesher below is the fallback.
    const faceMesh = buildHeightfieldTriangles(heightUnits, width, height, pixelSize);
    if (faceMesh) {
        const { topFaces, bottomFaces, horizontalWallFaces, verticalWallFaces } = faceMesh.stats;
        return {
            triangles: faceMesh.triangles,
            stats: {
                mode: 'heightfield',
                topQuads: topFaces,
                bottomQuads: bottomFaces,
                horizontalWallQuads: horizontalWallFaces,
                verticalWallQuads: verticalWallFaces,
                totalQuads: topFaces + bottomFaces + horizontalWallFaces + verticalWallFaces,
                triangleCount: faceMesh.triangles.length / 9,
            },
        };
    }

    const triangles = new TriangleCorners();
    const stats: CompactStlStats = {
        mode: 'heightfield',
        topQuads: 0,
        bottomQuads: 0,
        horizontalWallQuads: 0,
        verticalWallQuads: 0,
        totalQuads: 0,
        triangleCount: 0,
    };

    // The fallback tiles each level with rectangles. A rectangle edge must include
    // every adjacent corner, even when a wall runs through several different levels.
    type Rect = { x: number; y: number; w: number; h: number };
    const visited = new Uint8Array(heightUnits.length);

    function rectangles(level: number, mode: 'wide' | 'tall' | 'area') {
        const rects: Rect[] = [];
        const tall = mode === 'tall';
        const columns = tall ? height : width;
        const rows = tall ? width : height;
        const index = (x: number, y: number) => (tall ? x * width + y : y * width + x);
        const available = (i: number) =>
            !visited[i] && (level === 0 ? heightUnits[i] > 0 : heightUnits[i] === level);
        visited.fill(0);
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < columns; x++) {
                if (!available(index(x, y))) continue;
                let w = 0,
                    h = 0;
                let limit = columns - x;
                for (let row = y; row < rows; row++) {
                    let span = 0;
                    while (span < limit && available(index(x + span, row))) span++;
                    if (!span || (mode !== 'area' && h && span < w)) break;
                    limit = span;
                    if (span * (row - y + 1) > w * h) {
                        w = span;
                        h = row - y + 1;
                    }
                }
                for (let dy = 0; dy < h; dy++) {
                    for (let dx = 0; dx < w; dx++) visited[index(x + dx, y + dy)] = 1;
                }
                rects.push(tall ? { x: y, y: x, w: h, h: w } : { x, y, w, h });
            }
        }
        return rects;
    }

    // One set per grid line and plane. Work in integer grid/height units until
    // writing the vertices, so touching faces share exactly the same splits.
    function splitLines() {
        const lines = new Map<string, Set<number>>();
        return (a: number, b: number) => {
            const key = `${a}:${b}`;
            let line = lines.get(key);
            if (!line) {
                line = new Set();
                lines.set(key, line);
            }
            return line;
        };
    }
    const xSplits = splitLines();
    const ySplits = splitLines();
    const zSplits = splitLines();
    function range(values: Set<number>, start: number, end: number) {
        const result = [start, end];
        for (const value of values) if (value > start && value < end) result.push(value);
        return result.sort((a, b) => a - b);
    }

    const surfaces: (Rect & { level: number })[] = [];
    for (const level of [...uniqueHeights, 0]) {
        const best = (['wide', 'tall', 'area'] as const)
            .map((mode) => rectangles(level, mode))
            .reduce((a, b) => (a.length <= b.length ? a : b));
        if (level) stats.topQuads += best.length;
        else stats.bottomQuads += best.length;
        for (const rect of best) {
            const { x, y, w, h } = rect;
            surfaces.push({ ...rect, level });
            for (const row of [y, y + h])
                xSplits(level, row)
                    .add(x)
                    .add(x + w);
            for (const col of [x, x + w])
                ySplits(level, col)
                    .add(y)
                    .add(y + h);
        }
    }

    function emit(points: THREE.Vector2[], flip: boolean, vertex: (u: number, v: number) => void) {
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points, [])) {
            const second = points[flip ? c : b];
            const third = points[flip ? b : c];
            vertex(points[a].x, points[a].y);
            vertex(second.x, second.y);
            vertex(third.x, third.y);
        }
    }

    // Scan both wall directions in the same coordinates. A run ends as soon as
    // either neighboring height changes. Record the wall cuts before emitting caps.
    function collectWalls(vertical: boolean) {
        const length = vertical ? height : width;
        const count = vertical ? width : height;
        const splits = vertical ? ySplits : xSplits;
        const corner = (line: number, u: number) =>
            vertical ? zSplits(line, u) : zSplits(u, line);
        const at = (line: number, u: number) =>
            line < 0 || line >= count || u === length
                ? 0
                : heightUnits[vertical ? u * width + line : line * width + u];
        const walls: { line: number; cuts: number[]; low: number; high: number; flip: boolean }[] =
            [];
        for (let line = 0; line <= count; line++) {
            let start = 0;
            let before = at(line - 1, 0),
                after = at(line, 0);
            for (let u = 1; u <= length; u++) {
                const a = at(line - 1, u),
                    b = at(line, u);
                if (a === before && b === after) continue;
                if (before !== after) {
                    const low = Math.min(before, after),
                        high = Math.max(before, after);
                    const bottom = splits(low, line),
                        top = splits(high, line);
                    // Runs along a line are disjoint, so no other wall end falls inside.
                    const cuts = range(new Set([...bottom, ...top]), start, u);
                    for (const cut of cuts) {
                        bottom.add(cut);
                        top.add(cut);
                    }
                    corner(line, start).add(low).add(high);
                    corner(line, u).add(low).add(high);
                    walls.push({
                        line,
                        cuts,
                        low,
                        high,
                        flip: vertical ? after > before : before > after,
                    });
                }
                start = u;
                before = a;
                after = b;
            }
        }
        if (vertical) stats.verticalWallQuads = walls.length;
        else stats.horizontalWallQuads = walls.length;
        return () => {
            for (const { line, cuts, low, high, flip } of walls) {
                for (let i = 1; i < cuts.length; i++) {
                    const left = cuts[i - 1],
                        right = cuts[i];
                    const up = flip ? left : right,
                        down = flip ? right : left;
                    const points = range(corner(line, up), low, high).map(
                        (z) => new THREE.Vector2(up, z)
                    );
                    for (const z of range(corner(line, down), low, high).reverse()) {
                        points.push(new THREE.Vector2(down, z));
                    }
                    emit(points, flip, (u, z) => {
                        const x = vertical ? line : u,
                            y = vertical ? u : line;
                        triangles.push(x * pixelSize, y * pixelSize, fromHeightUnits(z));
                    });
                }
            }
        };
    }
    const emitHorizontal = collectWalls(false);
    const emitVertical = collectWalls(true);
    for (const { x, y, w, h, level } of surfaces) {
        const points: THREE.Vector2[] = [];
        // Walk the perimeter once, omitting each edge's last corner.
        for (const u of range(xSplits(level, y), x, x + w).slice(0, -1))
            points.push(new THREE.Vector2(u, y));
        for (const v of range(ySplits(level, x + w), y, y + h).slice(0, -1))
            points.push(new THREE.Vector2(x + w, v));
        for (const u of range(xSplits(level, y + h), x, x + w)
            .reverse()
            .slice(0, -1))
            points.push(new THREE.Vector2(u, y + h));
        for (const v of range(ySplits(level, x), y, y + h)
            .reverse()
            .slice(0, -1))
            points.push(new THREE.Vector2(x, v));
        emit(points, level === 0, (u, v) =>
            triangles.push(u * pixelSize, v * pixelSize, fromHeightUnits(level))
        );
    }
    emitHorizontal();
    emitVertical();

    if (triangles.length === 0) {
        return null;
    }

    stats.totalQuads =
        stats.topQuads + stats.bottomQuads + stats.horizontalWallQuads + stats.verticalWallQuads;
    stats.triangleCount = triangles.length / 9;
    return { triangles, stats };
}

async function exportCompactTrianglesToStlBlob(
    corners: TriangleCorners,
    onProgress?: (p: number) => void
): Promise<Blob> {
    const totalTris = corners.length / 9;
    return exportTrianglesToStlBlob(totalTris, onProgress, async (writeTriangle) => {
        for (const triangles of corners.filled()) {
            await writeCompactTriangles(triangles, writeTriangle);
        }
    });
}

async function writeCompactTriangles(
    triangles: ArrayLike<number>,
    writeTriangle: TriangleWriter
): Promise<void> {
    for (let i = 0; i < triangles.length; i += 9) {
        const shouldYield = writeTriangle(
            triangles[i],
            triangles[i + 1],
            triangles[i + 2],
            triangles[i + 3],
            triangles[i + 4],
            triangles[i + 5],
            triangles[i + 6],
            triangles[i + 7],
            triangles[i + 8]
        );

        if (shouldYield) {
            await yieldToEventLoop();
        }
    }
}

type TriangleWriter = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
) => boolean;

async function exportTrianglesToStlBlob(
    totalTris: number,
    onProgress: ((p: number) => void) | undefined,
    writeBody: (writeTriangle: TriangleWriter) => Promise<void>
): Promise<Blob> {
    const header = new ArrayBuffer(84);
    writeStlHeader(new DataView(header), 'Kromacut Binary STL', totalTris);

    const parts: BlobPart[] = [header];
    const TRIANGLES_PER_OUTPUT_CHUNK = 100000;
    let chunkBuffer: ArrayBuffer | null = null;
    let chunkView: DataView | null = null;
    let chunkOffset = 0;
    let chunkTriangles = 0;
    const progressChunk = Math.max(1000, Math.floor(totalTris / 5));
    let processedTris = 0;

    const ensureChunk = () => {
        if (chunkBuffer) return;
        chunkBuffer = new ArrayBuffer(TRIANGLES_PER_OUTPUT_CHUNK * STL_TRIANGLE_BYTES);
        chunkView = new DataView(chunkBuffer);
        chunkOffset = 0;
        chunkTriangles = 0;
    };

    const flushChunk = () => {
        if (!chunkBuffer || chunkTriangles === 0) return;
        parts.push(
            chunkTriangles === TRIANGLES_PER_OUTPUT_CHUNK
                ? chunkBuffer
                : chunkBuffer.slice(0, chunkOffset)
        );
        chunkBuffer = null;
        chunkView = null;
        chunkOffset = 0;
        chunkTriangles = 0;
    };

    const writeTriangle: TriangleWriter = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
        ensureChunk();
        writeStlTriangle(chunkView!, chunkOffset, ax, ay, az, bx, by, bz, cx, cy, cz);
        chunkOffset += STL_TRIANGLE_BYTES;
        chunkTriangles++;
        processedTris++;

        if (chunkTriangles === TRIANGLES_PER_OUTPUT_CHUNK) {
            flushChunk();
        }

        if (processedTris % progressChunk === 0 && onProgress && totalTris > 0) {
            onProgress(processedTris / totalTris);
            return true;
        }

        return false;
    };

    await writeBody(writeTriangle);
    flushChunk();

    onProgress?.(1);
    return new Blob(parts, { type: 'model/stl' });
}

export interface StlExportOptions {
    /** Receives the compact STL's face counts; without it they go to end-to-end test pages. */
    onStats?: (stats: CompactStlStats) => void;
}

/** Writes a three.js object tree: see {@link exportModelFromObject} and {@link exportModelToStlBlob}. */
export async function exportObjectToStlBlob(
    root: THREE.Object3D,
    reportProgress?: (p: number) => void
): Promise<Blob> {
    return exportModelToStlBlob(exportModelFromObject(root), reportProgress);
}

/**
 * Writes every mesh of a model into one binary STL. Relief layers become one compact
 * heightfield solid, or one smoothed solid (#111); other meshes are written as they are.
 */
export async function exportModelToStlBlob(
    model: Pick<ExportModel, 'meshes'>,
    reportProgress?: (p: number) => void,
    options: StlExportOptions = {}
): Promise<Blob> {
    let onProgress = reportProgress;
    const meshes = model.meshes;
    if (meshes.length === 0) throw new MessageError('messages:files.noStlMeshes');

    const compactHeightfield = buildKromacutHeightfieldQuads(meshes);
    if (compactHeightfield) {
        (options.onStats ?? publishStlStats)(compactHeightfield.stats);
        return exportCompactTrianglesToStlBlob(compactHeightfield.triangles, onProgress);
    }

    let solidProgress = 0;
    const smoothRelief = await buildSmoothReliefStlSolid(meshes, (fraction) => {
        solidProgress = Math.max(solidProgress, fraction * 0.5);
        reportProgress?.(solidProgress);
    });
    if (!smoothRelief && reportProgress && solidProgress > 0) {
        // A solid that failed part-way: write the layers from where its progress stopped.
        const start = solidProgress;
        onProgress = (fraction) => reportProgress(start + (1 - start) * fraction);
    }
    if (smoothRelief) {
        const { mesh, matrix } = smoothRelief;
        const { positions, indices } = mesh;
        const transformed = new Float64Array(positions.length);
        for (let i = 0; i < positions.length; i += 3) {
            applyMatrix4ToPoint(
                matrix,
                positions[i],
                positions[i + 1],
                positions[i + 2],
                transformed,
                i
            );
        }
        return exportTrianglesToStlBlob(
            indices.length / 3,
            onProgress && ((fraction) => onProgress(0.5 + fraction * 0.5)),
            async (writeTriangle) => {
                for (let i = 0; i < indices.length; i += 3) {
                    const a = indices[i] * 3;
                    const b = indices[i + 1] * 3;
                    const c = indices[i + 2] * 3;
                    const shouldYield = writeTriangle(
                        transformed[a],
                        transformed[a + 1],
                        transformed[a + 2],
                        transformed[b],
                        transformed[b + 1],
                        transformed[b + 2],
                        transformed[c],
                        transformed[c + 1],
                        transformed[c + 2]
                    );
                    if (shouldYield) await yieldToEventLoop();
                }
            }
        );
    }

    // 2. Count triangles for the STL header.
    let totalTris = 0;
    for (const mesh of meshes) {
        if (mesh.indices) {
            totalTris += Math.floor(mesh.indices.length / 3);
        } else if (mesh.positions) {
            totalTris += Math.floor(mesh.positions.length / 3 / 3);
        }
    }

    return exportTrianglesToStlBlob(totalTris, onProgress, async (writeTriangle) => {
        const fastA = new Float64Array(3),
            fastB = new Float64Array(3),
            fastC = new Float64Array(3);
        // 3. Write triangles
        for (const mesh of meshes) {
            const matrix = meshMatrix(mesh.matrix);
            const source = getKromacutExportGeometry(mesh);

            if (source?.indices) {
                const positions = source.positions;
                const indices = source.indices;
                const itemSize = source.itemSize ?? 3;

                for (let i = 0; i < indices.length; i += 3) {
                    readTransformedPosition(positions, itemSize, indices[i], matrix, fastA);
                    readTransformedPosition(positions, itemSize, indices[i + 1], matrix, fastB);
                    readTransformedPosition(positions, itemSize, indices[i + 2], matrix, fastC);

                    if (
                        writeTriangle(
                            fastA[0],
                            fastA[1],
                            fastA[2],
                            fastB[0],
                            fastB[1],
                            fastB[2],
                            fastC[0],
                            fastC[1],
                            fastC[2]
                        )
                    ) {
                        await yieldToEventLoop();
                    }
                }
                continue;
            }

            // A plain geometry, read through its attributes as three.js would.
            const pos = mesh.positions ?? [];
            const index = mesh.indices;
            const count = index ? index.length : Math.floor(pos.length / 3);
            const read = (vertex: number, out: Float64Array) => {
                const offset = vertex * 3;
                applyMatrix4ToPoint(matrix, pos[offset], pos[offset + 1], pos[offset + 2], out);
            };

            for (let i = 0; i < count; i += 3) {
                read(index ? index[i] : i, fastA);
                read(index ? index[i + 1] : i + 1, fastB);
                read(index ? index[i + 2] : i + 2, fastC);

                if (
                    writeTriangle(
                        fastA[0],
                        fastA[1],
                        fastA[2],
                        fastB[0],
                        fastB[1],
                        fastB[2],
                        fastC[0],
                        fastC[1],
                        fastC[2]
                    )
                ) {
                    await yieldToEventLoop();
                }
            }
        }
    });
}
