import { ShapeUtils, Vector2 } from 'three';
import type { MessageCode, SmoothMeshingStrength } from '../types/index.ts';
import { triangulateCapRegion, type CapPolygon } from './capRegions.ts';
import { traceOutlines, type GridOutlines } from './gridOutlines.ts';
import { GridRectangles, RectangleOutline } from './gridRectangles.ts';
import { smoothOutlines } from './gridSmoothing.ts';
import { CornerWalls, LayerMesh, RectangleCaps, type VertexMapper } from './layerMesh.ts';
import { messageCode } from './messageCode.ts';
import { MessageError } from './messageError.ts';
import {
    countPixels,
    packPixels,
    repairCornerContacts,
    unpackPixels,
    type PixelMask,
} from './pixelBits.ts';
import { nextAnimationFrame } from './yield.ts';

export interface MeshData {
    positions: Float32Array;
    /** Typed from the Flat Paint meshers, whose meshes are the largest. */
    indices: number[] | Uint32Array;
    metrics?: MeshMetrics;
}

export interface MeshMetrics {
    mesher: 'greedy' | 'smooth';
    elapsedMs: number;
    activePixelCount?: number;
    vertexCount: number;
    triangleCount: number;
}

export interface MeshProgress {
    phase:
        | 'component-scan'
        | 'boundary-trace'
        | 'smoothing'
        | 'topology'
        | 'rectangles'
        | 'caps'
        | 'walls';
    /** What the stage shows: one shared code per stage. */
    label: MessageCode;
    progress: number;
}

export interface MeshYieldOptions {
    yieldIntervalMs?: number;
    onYield?: () => Promise<void>;
    onProgress?: (progress: MeshProgress) => void;
}

export interface MeshCapOptions extends MeshYieldOptions {
    /**
     * `regions` (default) caps each solid region with one polygon; `rectangles`
     * caps every greedy rectangle separately, as meshes did before and as a
     * region falls back to when its polygon cannot be proven exact. Both print
     * the same shape; `rectangles` exists to test that fallback against.
     */
    caps?: 'regions' | 'rectangles';
}

interface GridMeshOptions extends MeshCapOptions {
    mesher: 'greedy' | 'smooth';
    smoothBoundary: boolean;
    strength?: SmoothMeshingStrength;
}

interface SmoothMeshOptions extends MeshCapOptions {
    strength?: SmoothMeshingStrength;
}

export const THREE_MF_COORD_SCALE = 100_000;
// One region's cap is triangulated without yielding. Photo regions stay well
// below this (about 20 ms for 20,000 vertices); dithered or lattice-like
// regions above it keep their rectangle caps, which yield as they go.
const MAX_REGION_CAP_VERTICES = 32_768;
// Masks of dither or noise have more rectangles than this and use rectangle caps throughout.
const MAX_TRACED_RECTANGLES = 65_536;

function progressInUnitSpan(index: number, count: number, start: number, span: number) {
    const fraction = (Math.max(0, Math.floor(index)) + 1) / Math.max(1, count);
    return Math.max(0, Math.min(1, start + Math.max(0, span) * fraction));
}

/**
 * Fill a pixel wherever two regions of a layer touch only at a corner, which would not be
 * manifold. Returns the mask itself when nothing needs filling.
 */
export function repairBinaryCornerContacts(
    activePixels: PixelMask,
    width: number,
    height: number
): PixelMask {
    const pixels = packPixels(activePixels, width, height);
    return repairCornerContacts(pixels) ? unpackPixels(pixels) : activePixels;
}

/** What each meshing stage shows, for the greedy and the smooth mesher. */
const MESH_STEPS: Record<MeshMetrics['mesher'], Record<MeshStage, MessageCode>> = {
    greedy: {
        rectangles: messageCode('messages:progress.meshRectangles'),
        caps: messageCode('messages:progress.meshCaps'),
        collectWalls: messageCode('messages:progress.meshCollectWalls'),
        walls: messageCode('messages:progress.meshWalls'),
        complete: messageCode('messages:progress.meshComplete'),
    },
    smooth: {
        rectangles: messageCode('messages:progress.smoothRectangles'),
        caps: messageCode('messages:progress.smoothCaps'),
        collectWalls: messageCode('messages:progress.smoothCollectWalls'),
        walls: messageCode('messages:progress.smoothWalls'),
        complete: messageCode('messages:progress.smoothComplete'),
    },
};
type MeshStage = 'rectangles' | 'caps' | 'collectWalls' | 'walls' | 'complete';

/** The label a mesher reports for one of its stages. */
export function meshStepLabel(mesher: MeshMetrics['mesher'], stage: MeshStage): MessageCode {
    return MESH_STEPS[mesher][stage];
}
export const SMOOTHING_STEP = messageCode('printing:threeDView.generatingSmoothMesh');

function triangleArea2(a: Vector2, b: Vector2, c: Vector2) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointInsideTriangle(
    point: Vector2,
    a: Vector2,
    b: Vector2,
    c: Vector2,
    areaEpsilon: number
) {
    return (
        triangleArea2(a, b, point) >= -areaEpsilon &&
        triangleArea2(b, c, point) >= -areaEpsilon &&
        triangleArea2(c, a, point) >= -areaEpsilon
    );
}

function longestEdgeSquared(a: Vector2, b: Vector2, c: Vector2) {
    return Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a));
}

/**
 * Clipping the first valid ear is fast but can fan long slivers across thin
 * caps until a nearly collinear vertex leaves no valid ear. `pickBestEar`
 * clips the fattest ear instead, so those caps still triangulate.
 */
function triangulateBoundaryByEarClipping(
    points: Vector2[],
    roundedPoints: Vector2[],
    areaEpsilon: number,
    pickBestEar = false
) {
    const remaining = points.map((_, index) => index);
    const faces: Array<[number, number, number]> = [];

    while (remaining.length > 3) {
        let bestOffset = -1;
        let bestQuality = -Infinity;

        for (let offset = 0; offset < remaining.length; offset++) {
            const previous = remaining[(offset - 1 + remaining.length) % remaining.length];
            const current = remaining[offset];
            const next = remaining[(offset + 1) % remaining.length];
            const a = points[previous];
            const b = points[current];
            const c = points[next];
            if (
                triangleArea2(a, b, c) <= areaEpsilon ||
                triangleArea2(
                    roundedPoints[previous],
                    roundedPoints[current],
                    roundedPoints[next]
                ) <= Number.EPSILON
            ) {
                continue;
            }

            let containsBoundaryVertex = false;
            for (const candidate of remaining) {
                if (candidate === previous || candidate === current || candidate === next) continue;
                if (pointInsideTriangle(points[candidate], a, b, c, areaEpsilon)) {
                    containsBoundaryVertex = true;
                    break;
                }
            }
            if (containsBoundaryVertex) continue;

            if (remaining.length === 4) {
                const finalTriangle = remaining.filter((_, index) => index !== offset);
                if (
                    triangleArea2(
                        points[finalTriangle[0]],
                        points[finalTriangle[1]],
                        points[finalTriangle[2]]
                    ) <= areaEpsilon ||
                    triangleArea2(
                        roundedPoints[finalTriangle[0]],
                        roundedPoints[finalTriangle[1]],
                        roundedPoints[finalTriangle[2]]
                    ) <= Number.EPSILON
                ) {
                    continue;
                }
            }

            if (!pickBestEar) {
                bestOffset = offset;
                break;
            }
            const quality = triangleArea2(a, b, c) / longestEdgeSquared(a, b, c);
            if (quality > bestQuality) {
                bestQuality = quality;
                bestOffset = offset;
            }
        }

        if (bestOffset < 0) return null;
        faces.push([
            remaining[(bestOffset - 1 + remaining.length) % remaining.length],
            remaining[bestOffset],
            remaining[(bestOffset + 1) % remaining.length],
        ]);
        remaining.splice(bestOffset, 1);
    }

    if (
        remaining.length !== 3 ||
        triangleArea2(points[remaining[0]], points[remaining[1]], points[remaining[2]]) <=
            areaEpsilon ||
        triangleArea2(
            roundedPoints[remaining[0]],
            roundedPoints[remaining[1]],
            roundedPoints[remaining[2]]
        ) <= Number.EPSILON
    ) {
        return null;
    }

    faces.push([remaining[0], remaining[1], remaining[2]]);
    return faces;
}

type Face = [number, number, number];
type SharedFaces = readonly Readonly<Face>[];

/**
 * Earcut may omit collinear boundary vertices. Restore those vertices so cap
 * edges still pair exactly with wall edges, then validate both mesh and slicer precision.
 */
export function triangulateBoundaryPreservingVertices(
    points: Vector2[],
    roundedPoints: Vector2[],
    areaEpsilon: number
): Face[] | null {
    const faces = triangulateRounded(roundedPoints, points.length);
    const usable =
        faces !== null &&
        !faces.some(([a, b, c]) => triangleArea2(points[a], points[b], points[c]) <= areaEpsilon);
    return usable
        ? faces
        : (triangulateBoundaryByEarClipping(points, roundedPoints, areaEpsilon) ??
              triangulateBoundaryByEarClipping(points, roundedPoints, areaEpsilon, true));
}

/**
 * {@link triangulateBoundaryPreservingVertices} for a mesher that makes the same outline over and
 * over: on other layers, and all over the grid. The usual triangulation works in whole coordinate
 * units, and exactly, so an outline gets the same faces wherever it sits, and those are kept.
 * The check of the mesh's own Float32 points depends on the place and runs every time, as does
 * the slower fallback. Outlines are `count` points in `xs` and `ys`, in Float32 mesh units; the
 * returned faces are shared, so they must not be changed.
 */
export function createCapTriangulator(areaEpsilon: number) {
    // Kept outlines back to back: a point count, then each point's offset from the first. The limit
    // keeps them and their faces near 40 MB, whatever the image; later new outlines are not kept.
    const MAX_KEPT_VALUES = 1 << 20;
    let kept = new Float64Array(1 << 12);
    let keptLength = 0;
    const keptFaces: (SharedFaces | null)[] = [];
    const keptStarts: number[] = [];
    // Open addressing: an outline's number plus one, or 0.
    let slots = new Int32Array(1 << 10);

    const matches = (outline: number, offsets: Float64Array, length: number) => {
        const start = keptStarts[outline];
        if (kept[start] !== length) return false;
        for (let i = 0; i < length; i++) if (kept[start + 1 + i] !== offsets[i]) return false;
        return true;
    };
    const hash = (values: Float64Array, start: number, length: number) => {
        let h = length;
        for (let i = 0; i < length; i++)
            h = Math.imul(h ^ values[start + i], 0x9e3779b1) ^ (h >>> 15);
        return (h ^ (h >>> 16)) >>> 0;
    };
    const keep = (offsets: Float64Array, length: number, faces: SharedFaces | null) => {
        if (keptLength + length + 1 > MAX_KEPT_VALUES) return;
        if (keptLength + length + 1 > kept.length) {
            const grown = new Float64Array(Math.max(kept.length * 2, keptLength + length + 1));
            grown.set(kept);
            kept = grown;
        }
        if ((keptStarts.length + 1) * 2 > slots.length) {
            slots = new Int32Array(slots.length * 2);
            for (let outline = 0; outline < keptStarts.length; outline++) {
                const start = keptStarts[outline];
                let slot = hash(kept, start + 1, kept[start]) & (slots.length - 1);
                while (slots[slot] !== 0) slot = (slot + 1) & (slots.length - 1);
                slots[slot] = outline + 1;
            }
        }
        let slot = hash(offsets, 0, length) & (slots.length - 1);
        while (slots[slot] !== 0) slot = (slot + 1) & (slots.length - 1);
        slots[slot] = keptStarts.length + 1;
        keptStarts.push(keptLength);
        keptFaces.push(faces);
        kept[keptLength] = length;
        kept.set(offsets.subarray(0, length), keptLength + 1);
        keptLength += length + 1;
    };

    let offsets = new Float64Array(64);
    return (xs: Float32Array, ys: Float32Array, count: number): SharedFaces | null => {
        if (offsets.length < 2 * count) offsets = new Float64Array(4 * count);
        const rounded = (value: number) => Math.round(value * THREE_MF_COORD_SCALE);
        const x0 = rounded(xs[0]);
        const y0 = rounded(ys[0]);
        let previousX = rounded(xs[count - 1]);
        let widths = 0;
        let farthestX = 0;
        let farthestY = 0;
        let lowest = y0;
        let highest = y0;
        for (let i = 0; i < count; i++) {
            const x = rounded(xs[i]);
            const y = rounded(ys[i]);
            offsets[2 * i] = x - x0;
            offsets[2 * i + 1] = y - y0;
            widths += Math.abs(x - previousX);
            farthestX = Math.max(farthestX, Math.abs(x));
            farthestY = Math.max(farthestY, Math.abs(y));
            lowest = Math.min(lowest, y);
            highest = Math.max(highest, y);
            previousX = x;
        }
        const length = 2 * count;
        // Two of Earcut's steps depend on the place, and only by rounding, for very long or very
        // large outlines. It finds the direction from x differences times sums of two y values,
        // and checks whether a point is inside by comparing x with (x + a fraction of the height).
        const exact =
            2 * widths * farthestY <= Number.MAX_SAFE_INTEGER &&
            6 * farthestX * (highest - lowest) <= Number.MAX_SAFE_INTEGER;
        const place = () => {
            const points: Vector2[] = [];
            const roundedPoints: Vector2[] = [];
            for (let i = 0; i < count; i++) {
                points.push(new Vector2(xs[i], ys[i]));
                roundedPoints.push(new Vector2(rounded(xs[i]), rounded(ys[i])));
            }
            return { points, roundedPoints };
        };
        // Earcut drops a repeated last point from its input, so leave such outlines to it.
        if (!exact || (offsets[length - 2] === 0 && offsets[length - 1] === 0)) {
            const { points, roundedPoints } = place();
            return triangulateBoundaryPreservingVertices(points, roundedPoints, areaEpsilon);
        }
        let faces: SharedFaces | null | undefined;
        for (
            let slot = hash(offsets, 0, length) & (slots.length - 1);
            slots[slot] !== 0;
            slot = (slot + 1) & (slots.length - 1)
        ) {
            if (!matches(slots[slot] - 1, offsets, length)) continue;
            faces = keptFaces[slots[slot] - 1];
            break;
        }
        if (faces === undefined) {
            faces = triangulateRounded(place().roundedPoints, count);
            keep(offsets, length, faces);
        }
        if (faces) {
            let usable = true;
            for (const [a, b, c] of faces) {
                const area2 = (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
                if (area2 <= areaEpsilon) usable = false;
            }
            if (usable) return faces;
        }
        const { points, roundedPoints } = place();
        return (
            triangulateBoundaryByEarClipping(points, roundedPoints, areaEpsilon) ??
            triangulateBoundaryByEarClipping(points, roundedPoints, areaEpsilon, true)
        );
    };
}

// How often each pair of points forms an edge, for outlines of up to 64 points.
const SMALL_OUTLINE = 64;
const smallEdgeUses = new Uint8Array(SMALL_OUTLINE * SMALL_OUTLINE);

/**
 * The checks of {@link triangulateRounded} for a small outline, without its maps: whether the
 * faces are a sound cap as they are, or undefined if Earcut left out a vertex on an outer edge.
 */
function isSoundSmallCap(faces: Face[], roundedPoints: Vector2[], count: number) {
    const slot = (a: number, b: number) => (a < b ? a * SMALL_OUTLINE + b : b * SMALL_OUTLINE + a);
    for (const [a, b, c] of faces) {
        smallEdgeUses[slot(a, b)]++;
        smallEdgeUses[slot(b, c)]++;
        smallEdgeUses[slot(c, a)]++;
    }
    let sound = true;
    let complete = true;
    let outlineEdges = 0;
    const checkEdge = (a: number, b: number) => {
        const uses = smallEdgeUses[slot(a, b)];
        const apart = Math.abs(a - b);
        if (apart === 1 || apart === count - 1) {
            outlineEdges++;
            if (uses !== 1) sound = false;
        } else if (uses === 1) complete = false;
        else if (uses !== 2) sound = false;
    };
    for (const [a, b, c] of faces) {
        checkEdge(a, b);
        checkEdge(b, c);
        checkEdge(c, a);
        if (triangleArea2(roundedPoints[a], roundedPoints[b], roundedPoints[c]) <= Number.EPSILON)
            sound = false;
    }
    for (const [a, b, c] of faces) {
        smallEdgeUses[slot(a, b)] = 0;
        smallEdgeUses[slot(b, c)] = 0;
        smallEdgeUses[slot(c, a)] = 0;
    }
    return complete ? sound && outlineEdges === count : undefined;
}

/** Earcut's faces with every boundary vertex restored, or null if they are not a sound cap. */
function triangulateRounded(roundedPoints: Vector2[], count: number): Face[] | null {
    const fastFaces = ShapeUtils.triangulateShape(roundedPoints, []).map(
        ([a, b, c]) => [a, b, c] as Face
    );
    if (count <= SMALL_OUTLINE) {
        const sound = isSoundSmallCap(fastFaces, roundedPoints, count);
        if (sound !== undefined) return sound ? fastFaces : null;
    }
    const boundaryEdgeKeys = new Set<number>();
    const edgeKey = (a: number, b: number) => (a < b ? a * count + b : b * count + a);
    for (let index = 0; index < count; index++) {
        boundaryEdgeKeys.add(edgeKey(index, (index + 1) % count));
    }

    const findBoundaryChain = (start: number, end: number) => {
        const a = roundedPoints[start];
        const b = roundedPoints[end];
        const segmentX = b.x - a.x;
        const segmentY = b.y - a.y;
        const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
        // roundedPoints are exact integer coordinate units, so genuinely
        // collinear chains have area exactly 0 and integer projections.
        const collinearEpsilon = 0.5;

        const collect = (step: 1 | -1) => {
            const chain = [start];
            let cursor = start;
            for (let guard = 0; guard < count; guard++) {
                cursor = (cursor + step + count) % count;
                chain.push(cursor);
                if (cursor === end) break;
            }
            if (chain[chain.length - 1] !== end || chain.length <= 2) return null;

            let previousProjection = -Infinity;
            for (const vertex of chain) {
                const point = roundedPoints[vertex];
                if (Math.abs(triangleArea2(a, point, b)) > collinearEpsilon) return null;
                const projection = (point.x - a.x) * segmentX + (point.y - a.y) * segmentY;
                if (
                    projection < previousProjection - collinearEpsilon ||
                    projection < -collinearEpsilon ||
                    projection > segmentLengthSquared + collinearEpsilon
                ) {
                    return null;
                }
                previousProjection = projection;
            }
            return chain;
        };

        return collect(1) ?? collect(-1);
    };

    const edgeUses = new Map<number, { count: number; start: number; end: number }>();
    for (const face of fastFaces) {
        for (let offset = 0; offset < 3; offset++) {
            const start = face[offset];
            const end = face[(offset + 1) % 3];
            const key = edgeKey(start, end);
            const use = edgeUses.get(key);
            if (use) use.count++;
            else edgeUses.set(key, { count: 1, start, end });
        }
    }

    const faces = fastFaces.slice();
    for (const use of edgeUses.values()) {
        if (use.count !== 1) continue;
        if (boundaryEdgeKeys.has(edgeKey(use.start, use.end))) continue;
        const chain = findBoundaryChain(use.start, use.end);
        if (!chain) continue;

        let targetFaceIndex = -1;
        let targetEdgeOffset = -1;
        let directedChain = chain;
        for (let faceIndex = 0; faceIndex < faces.length && targetFaceIndex < 0; faceIndex++) {
            const face = faces[faceIndex];
            for (let offset = 0; offset < 3; offset++) {
                const start = face[offset];
                const end = face[(offset + 1) % 3];
                if (start === use.start && end === use.end) {
                    targetFaceIndex = faceIndex;
                    targetEdgeOffset = offset;
                    break;
                }
                if (start === use.end && end === use.start) {
                    targetFaceIndex = faceIndex;
                    targetEdgeOffset = offset;
                    directedChain = chain.slice().reverse();
                    break;
                }
            }
        }
        if (targetFaceIndex < 0) {
            return null;
        }

        const targetFace = faces[targetFaceIndex];
        const opposite = targetFace[(targetEdgeOffset + 2) % 3];
        const replacements: Face[] = [];
        for (let index = 0; index + 1 < directedChain.length; index++) {
            replacements.push([directedChain[index], directedChain[index + 1], opposite]);
        }
        faces.splice(targetFaceIndex, 1, ...replacements);
    }

    const finalEdgeCounts = new Map<number, number>();
    for (const [a, b, c] of faces) {
        if (triangleArea2(roundedPoints[a], roundedPoints[b], roundedPoints[c]) <= Number.EPSILON) {
            return null;
        }
        for (const [start, end] of [
            [a, b],
            [b, c],
            [c, a],
        ]) {
            const key = edgeKey(start, end);
            finalEdgeCounts.set(key, (finalEdgeCounts.get(key) ?? 0) + 1);
        }
    }
    for (const [key, count] of finalEdgeCounts) {
        if (count !== (boundaryEdgeKeys.has(key) ? 1 : 2)) {
            return null;
        }
    }
    for (const key of boundaryEdgeKeys) {
        if (finalEdgeCounts.get(key) !== 1) {
            return null;
        }
    }

    return faces;
}

/**
 * Drops the outline vertices that sit exactly on the axis-aligned segment between their kept
 * neighbors, in place, and returns how many are left: they add nothing to the shape. Greedy
 * outlines keep only their turns; smooth outlines also keep every vertex smoothing moved off its
 * straight run.
 */
function straightenLoop(xs: Float64Array, ys: Float64Array) {
    const count = xs.length;
    const between = (a: number, b: number, c: number) =>
        (ys[a] === ys[b] && ys[b] === ys[c] && (xs[b] - xs[a]) * (xs[c] - xs[b]) > 0) ||
        (xs[a] === xs[b] && xs[b] === xs[c] && (ys[b] - ys[a]) * (ys[c] - ys[b]) > 0);

    // Walk the loop with the kept vertices as a stack, popping straight-through ones, then
    // settle the seam where the walk wraps around.
    let length = 0;
    for (let index = 0; index < count; index++) {
        while (length >= 2 && between(length - 2, length - 1, index)) length--;
        xs[length] = xs[index];
        ys[length++] = ys[index];
    }
    let first = 0;
    let changed = true;
    while (changed && length - first > 3) {
        changed = false;
        if (between(length - 2, length - 1, first)) {
            length--;
            changed = true;
        } else if (between(length - 1, first, first + 1)) {
            first++;
            changed = true;
        }
    }
    xs.copyWithin(0, first, length);
    ys.copyWithin(0, first, length);
    return length - first;
}

// How many pixels, vertices or outline steps to handle between looks at the clock.
const STEP_WORK = 1 << 14;

/**
 * Merges a layer's pixels into rectangles, then closes the slab they make with caps and walls.
 * Every vertex of the mesh is a corner of some rectangle. The mask is one bit per pixel and the
 * corners one bit per grid vertex, so blank and solid areas cost little time and memory.
 */
async function generateGridMesh(
    activePixels: PixelMask,
    width: number,
    height: number,
    thickness: number,
    zOffset: number,
    pixelSize: number,
    heightScale: number,
    options: GridMeshOptions
): Promise<MeshData> {
    const startedAt = performance.now();
    const steps = MESH_STEPS[options.mesher];
    const yieldIntervalMs = options.yieldIntervalMs ?? 8;
    const yieldControl = options.onYield ?? nextAnimationFrame;
    let lastYield = performance.now();
    let lastReportedProgress = 0;
    const reportProgress = (progress: MeshProgress) => {
        lastReportedProgress = Math.max(
            lastReportedProgress,
            Math.max(0, Math.min(1, progress.progress))
        );
        options.onProgress?.({ ...progress, progress: lastReportedProgress });
    };
    const isDue = () => performance.now() - lastYield >= yieldIntervalMs;
    const pause = async () => {
        await yieldControl();
        lastYield = performance.now();
    };
    // An interval of 0 pauses wherever it can.
    const stepWork = yieldIntervalMs > 0 ? STEP_WORK : 1;
    /** Calls `run` for items 0 to `count` in chunks of about `stepWork`, pausing between them. */
    const inSteps = async (
        count: number,
        workPerItem: number,
        run: (from: number, to: number) => void,
        onStep?: (done: number) => void
    ) => {
        const chunk = Math.max(1, Math.floor(stepWork / workPerItem));
        for (let from = 0; from < count; from += chunk) {
            const to = Math.min(count, from + chunk);
            run(from, to);
            onStep?.(to);
            if (isDue()) await pause();
        }
    };

    const pixels = packPixels(activePixels, width, height);
    const activePixelCount = countPixels(pixels);
    repairCornerContacts(pixels);
    const zBottom = zOffset * heightScale;
    const zTop = zBottom + thickness * heightScale;
    const strength = options.strength ?? 'medium';
    const mapper = options.smoothBoundary
        ? smoothOutlines(pixels, strength === 'none' ? 'medium' : strength)
        : null;
    const mesh = new LayerMesh(mapper, pixelSize, zTop, zBottom);
    const capAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);

    reportProgress({ phase: 'rectangles', label: steps.rectangles, progress: 0 });
    const rectangles = new GridRectangles(pixels);
    await inSteps(
        height,
        width,
        (from, to) => rectangles.mergeRows(from, to),
        (rows) =>
            reportProgress({
                phase: 'rectangles',
                label: steps.rectangles,
                progress: progressInUnitSpan(rows - 1, height, 0, 0.28),
            })
    );
    reportProgress({ phase: 'caps', label: steps.caps, progress: 0.42 });

    const corners = rectangles.corners();
    const outline = new RectangleOutline(rectangles, corners);
    let rectangleCaps: RectangleCaps | undefined;
    /** Caps one rectangle on its own, with every vertex its neighbors put on its outline. */
    const capRectangle = (rectangle: number) => {
        rectangleCaps ??= new RectangleCaps(
            mesh,
            outline,
            corners.count,
            options.smoothBoundary ? createCapTriangulator(capAreaEpsilon) : null
        );
        if (!rectangleCaps.add(rectangle)) throw new MessageError('messages:model.topology');
    };
    if (rectangles.count <= MAX_TRACED_RECTANGLES) await emitRegionCapsAndWalls();
    else await emitRectangleCapsAndWalls();

    reportProgress({ phase: 'walls', label: steps.complete, progress: 1 });

    const positions = mesh.positions.data.slice(0, mesh.positions.length);
    const indices = mesh.indices.data.slice(0, mesh.indices.length);
    return {
        positions,
        indices,
        metrics: {
            mesher: options.mesher,
            elapsedMs: performance.now() - startedAt,
            activePixelCount,
            vertexCount: positions.length / 3,
            triangleCount: indices.length / 3,
        },
    };

    /**
     * One wall quad per outline edge and one cap per solid region, triangulated
     * across the whole region from its outline vertices alone. Outline vertices
     * that sit exactly on a straight run are dropped first: all of them on greedy
     * outlines, and on smooth outlines the ones smoothing left in line. A region
     * whose cap cannot be proven exact, or every region with `rectangles` caps,
     * keeps its rectangle caps and the outline vertices those caps need.
     */
    async function emitRegionCapsAndWalls() {
        const tracing = traceOutlines(pixels, rectangles, corners, outline, stepWork);
        let step = tracing.next();
        while (!step.done) {
            if (isDue()) await pause();
            step = tracing.next();
        }
        const outlines = step.value;
        const { regionCount, regionStarts, regionLoops, loopStarts, xs, ys } = outlines;
        /** The rectangles of every region, one region after the other; only for a fallback. */
        let regionRectangles: ReturnType<typeof groupRectangles> | undefined;

        const polygon = new RegionPolygon(mapper, pixelSize);
        reportProgress({ phase: 'caps', label: steps.caps, progress: 0.5 });
        for (let region = 0; region < regionCount; region++) {
            const loops = regionLoops.subarray(regionStarts[region], regionStarts[region + 1]);
            let outlineVertices = 0;
            for (const loop of loops) outlineVertices += loopStarts[loop + 1] - loopStarts[loop];
            const capped =
                options.caps !== 'rectangles' &&
                outlineVertices <= 4 * MAX_REGION_CAP_VERTICES &&
                [true, false].some((straighten) => {
                    const shape = polygon.build(outlines, loops, outlineVertices, straighten);
                    if (shape.xs.length > MAX_REGION_CAP_VERTICES) return false;
                    const faces = triangulateCapRegion(shape, capAreaEpsilon);
                    if (faces) addRegion(shape, faces);
                    return faces !== null;
                });
            if (!capped) {
                regionRectangles ??= groupRectangles(outlines, rectangles.count);
                const { list, starts } = regionRectangles;
                await inSteps(starts[region + 1] - starts[region], 1, (from, to) => {
                    for (let i = from; i < to; i++) capRectangle(list[starts[region] + i]);
                });
                const topAt = (at: number) => rectangleCaps!.topAt(corners.placeOf(xs[at], ys[at]));
                for (const loop of loops) {
                    const end = loopStarts[loop + 1];
                    const first = topAt(loopStarts[loop]);
                    for (let at = loopStarts[loop], here = first; at < end; at++) {
                        const next = at + 1 < end ? topAt(at + 1) : first;
                        mesh.addQuad(here + 1, next + 1, next, here);
                        here = next;
                    }
                }
            }
            reportProgress({
                phase: 'caps',
                label: steps.caps,
                progress: progressInUnitSpan(region, regionCount, 0.5, 0.5),
            });
            if (isDue()) await pause();
        }
    }

    /** One region's cap, whose vertices no other region has, and its walls. */
    function addRegion({ xs, floatXs, floatYs, loopStarts }: RegionShape, faces: Int32Array) {
        const count = xs.length;
        const top = mesh.addLoops(floatXs, floatYs, count);
        for (let i = 0; i < faces.length; i += 3) {
            mesh.addCapFace(top + faces[i], top + faces[i + 1], top + faces[i + 2], count);
        }
        for (let loop = 0; loop < loopStarts.length; loop++) {
            const start = top + loopStarts[loop];
            const end = top + (loop + 1 < loopStarts.length ? loopStarts[loop + 1] : count);
            for (let here = start; here < end; here++) {
                const next = here + 1 < end ? here + 1 : start;
                // Solid lies left of here -> next, so this quad faces outward.
                mesh.addQuad(here + count, next + count, next, here);
            }
        }
    }

    /** Per-rectangle caps and per-line walls, for masks with too many rectangles to trace. */
    async function emitRectangleCapsAndWalls() {
        await inSteps(rectangles.count, 16, (from, to) => {
            for (let rectangle = from; rectangle < to; rectangle++) capRectangle(rectangle);
        });
        reportProgress({ phase: 'walls', label: steps.collectWalls, progress: 0.62 });
        const walls = new CornerWalls(mesh, rectangleCaps!, pixels, corners);
        await inSteps(height + 1, width, (from, to) => walls.countColumns(from, to));
        await inSteps(height + 1, width, (from, to) => walls.collectColumns(from, to));
        reportProgress({ phase: 'walls', label: steps.walls, progress: 0.8 });
        await inSteps(height + 1, width, (from, to) => walls.addRows(true, from, to));
        await inSteps(height + 1, width, (from, to) => walls.addRows(false, from, to));
        for (const west of [true, false]) {
            const columns = west ? walls.westColumns : walls.eastColumns;
            await inSteps(columns.length, height, (from, to) => {
                for (let i = from; i < to; i++) walls.addColumn(west, columns[i]);
            });
        }
    }
}

type RegionShape = CapPolygon & { floatXs: Float32Array; floatYs: Float32Array };

/** Builds the cap polygon of one region after another in the same memory. */
class RegionPolygon {
    private readonly mapper: VertexMapper | null;
    private readonly pixelSize: number;
    private mapped = new Float64Array(256);
    private rounded = new Float64Array(256);
    private floats = new Float32Array(256);

    constructor(mapper: VertexMapper | null, pixelSize: number) {
        this.mapper = mapper;
        this.pixelSize = pixelSize;
    }

    /** A region's outer outline and its holes, of `most` vertices, or fewer when straightened. */
    build(outlines: GridOutlines, loops: Int32Array, most: number, straighten: boolean) {
        const { mapper, pixelSize } = this;
        if (this.mapped.length < 2 * most) {
            this.mapped = new Float64Array(4 * most);
            this.rounded = new Float64Array(4 * most);
            this.floats = new Float32Array(4 * most);
        }
        const { mapped, rounded, floats } = this;
        const loopStarts: number[] = [];
        let count = 0;
        for (const loop of loops) {
            loopStarts.push(count);
            const start = outlines.loopStarts[loop];
            const length = outlines.loopStarts[loop + 1] - start;
            const xs = mapped.subarray(count, count + length);
            const ys = mapped.subarray(most + count, most + count + length);
            for (let i = 0; i < length; i++) {
                const x = outlines.xs[start + i];
                const y = outlines.ys[start + i];
                xs[i] = mapper ? mapper.mapX(x, y) : x;
                ys[i] = mapper ? mapper.mapY(x, y) : y;
            }
            count += straighten ? straightenLoop(xs, ys) : length;
        }
        for (let i = 0; i < count; i++) {
            const floatX = Math.fround(mapped[i] * pixelSize);
            const floatY = Math.fround(mapped[most + i] * pixelSize);
            floats[i] = floatX;
            floats[most + i] = floatY;
            rounded[i] = Math.round(floatX * THREE_MF_COORD_SCALE);
            rounded[most + i] = Math.round(floatY * THREE_MF_COORD_SCALE);
        }
        return {
            xs: rounded.subarray(0, count),
            ys: rounded.subarray(most, most + count),
            floatXs: floats.subarray(0, count),
            floatYs: floats.subarray(most, most + count),
            loopStarts,
        };
    }
}

/** Every region's rectangles in turn, those of region `r` from `starts[r]` to `starts[r + 1]`. */
function groupRectangles({ regionCount, regionOf }: GridOutlines, rectangleCount: number) {
    const starts = new Int32Array(regionCount + 1);
    for (let i = 0; i < rectangleCount; i++) starts[regionOf(i) + 1]++;
    for (let region = 0; region < regionCount; region++) starts[region + 1] += starts[region];
    const filled = starts.slice();
    const list = new Int32Array(rectangleCount);
    for (let i = 0; i < rectangleCount; i++) list[filled[regionOf(i)]++] = i;
    return { list, starts };
}

/**
 * Generates a fast smoothed mesh by reusing the greedy mesher's welded topology
 * and applying deterministic boundary-chain vertex smoothing.
 */
export async function generateSmoothMesh(
    activePixels: PixelMask,
    width: number,
    height: number,
    thickness: number,
    zOffset: number,
    pixelSize: number,
    heightScale: number,
    options?: SmoothMeshOptions
): Promise<MeshData> {
    if (options?.strength === 'none') {
        return generateGreedyMesh(
            activePixels,
            width,
            height,
            thickness,
            zOffset,
            pixelSize,
            heightScale,
            options
        );
    }
    return generateGridMesh(
        activePixels,
        width,
        height,
        thickness,
        zOffset,
        pixelSize,
        heightScale,
        {
            ...options,
            mesher: 'smooth',
            smoothBoundary: true,
        }
    );
}

/**
 * Generates an optimized 3D mesh for a layer of voxel-like pixels using Maximal Rectangle Greedy Meshing.
 * This approach minimizes the triangle count by merging active regions into large rectangles.
 *
 * T-Junction Prevention: Walls are generated in a separate global pass to ensure all wall
 * vertices align properly, preventing non-manifold edges that cause slicer artifacts.
 *
 * Coordinate system: X+ right, Y+ down (image coords), Z+ up
 * All faces use CCW winding when viewed from outside (right-hand rule for outward normals)
 *
 * @param activePixels Row-major array where >0 indicates presence of a pixel
 * @param width Width of the pixel grid
 * @param height Height of the pixel grid
 * @param thickness Thickness of the layer (Z height)
 * @param zOffset Base Z height of the layer
 * @param pixelSize XY scaling factor (usually mm per pixel)
 * @param heightScale Z scaling factor
 */
export async function generateGreedyMesh(
    activePixels: PixelMask,
    width: number,
    height: number,
    thickness: number,
    zOffset: number,
    pixelSize: number,
    heightScale: number,
    options?: MeshCapOptions
): Promise<MeshData> {
    return generateGridMesh(
        activePixels,
        width,
        height,
        thickness,
        zOffset,
        pixelSize,
        heightScale,
        {
            ...options,
            mesher: 'greedy',
            smoothBoundary: false,
        }
    );
}
