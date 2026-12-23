import { ShapeUtils, Vector2 } from 'three';
import type { MessageCode, SmoothMeshingStrength } from '../types/index.ts';
import {
    traceMaskBoundarySteps,
    triangulateCapRegion,
    type BoundaryLoop,
    type CapPolygon,
    type MaskBoundary,
} from './capRegions.ts';
import { messageCode } from './messageCode.ts';
import { MessageError } from './messageError.ts';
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

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

type PixelMask = Uint8Array | Uint8ClampedArray | boolean[];

// Medium is byte-for-byte compatible with the original toggle. Aggressive starts
// with that result, then uses one stable half-strength pass to remove residual
// stair-step oscillation without enlarging the movement envelope.
// Every move stays below half a pixel so neighboring grid vertices cannot cross.
export const SMOOTH_PRESETS = {
    minimal: { maxMove: 0.2, iterations: 2, relaxation: 0.5, finalRelaxation: 0.5 },
    medium: { maxMove: 0.49, iterations: 10, relaxation: 0.75, finalRelaxation: 0.75 },
    aggressive: { maxMove: 0.49, iterations: 11, relaxation: 0.75, finalRelaxation: 0.5 },
} as const;
const THREE_MF_COORD_SCALE = 100_000;
// One region's cap is triangulated without yielding. Photo regions stay well
// below this (about 20 ms for 20,000 vertices); dithered or lattice-like
// regions above it keep their rectangle caps, which yield as they go.
const MAX_REGION_CAP_VERTICES = 32_768;
// Tracing outlines runs over the whole mask at once. Photos stay near 10,000
// rectangles; masks of dither or noise above this use rectangle caps throughout.
const MAX_TRACED_RECTANGLES = 65_536;

function progressInUnitSpan(index: number, count: number, start: number, span: number) {
    const fraction = (Math.max(0, Math.floor(index)) + 1) / Math.max(1, count);
    return Math.max(0, Math.min(1, start + Math.max(0, span) * fraction));
}

/**
 * The first pixel from `from` up to `end`, all in one row, that touches the pixel before it only
 * at a corner through the row below: both columns change between the rows, in opposite directions.
 * Returns -1 if there is none.
 */
function findCornerContact(pixels: PixelMask, width: number, from: number, end: number) {
    let left = pixels[from - 1] ? 1 : 0;
    let leftDiffers = left !== (pixels[from - 1 + width] ? 1 : 0);
    for (let index = from; index < end; index++) {
        const top = pixels[index] ? 1 : 0;
        const differs = top !== (pixels[index + width] ? 1 : 0);
        if (differs && leftDiffers && top !== left) return index;
        left = top;
        leftDiffers = differs;
    }
    return -1;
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
    if (width < 2) return activePixels;
    let repaired: Uint8Array | null = null;
    // Filling can make a new contact, so look again, but only at rows a filled pixel touches.
    const pending = new Uint8Array(height).fill(1);
    const maxPasses = 8;
    let changed = true;
    for (let pass = 0; changed && pass < maxPasses; pass++) {
        changed = false;
        for (let y = 0; y < height - 1; y++) {
            if (!pending[y]) continue;
            pending[y] = 0;
            const start = y * width + 1;
            const end = start + width - 1;
            let index = findCornerContact(repaired ?? activePixels, width, start, end);
            if (index === -1) continue;
            if (!repaired) {
                repaired = new Uint8Array(activePixels.length);
                for (let i = 0; i < repaired.length; i++) repaired[i] = activePixels[i] ? 1 : 0;
            }
            for (; index !== -1; index = findCornerContact(repaired, width, index, end)) {
                // Always the empty one of the upper two pixels.
                repaired[repaired[index] ? index - 1 : index] = 1;
            }
            changed = true;
            pending[y] = 1;
            if (y > 0) pending[y - 1] = 1;
        }
    }
    if (!changed || !repaired) return repaired ?? activePixels;

    // A repair that climbs a zigzag moves one row per pass. Filling never changes the rows below,
    // so one sweep from the bottom up settles what is left; the passes above stay so every other
    // mask keeps its shape.
    for (let y = height - 2; y >= 0; y--) {
        if (!pending[y]) continue;
        const start = y * width + 1;
        const end = start + width - 1;
        let index = findCornerContact(repaired, width, start, end);
        if (index !== -1 && y > 0) pending[y - 1] = 1;
        while (index !== -1) {
            const fill = repaired[index] ? index - 1 : index;
            repaired[fill] = 1;
            // The filled pixel can touch the one before it, too.
            index = findCornerContact(repaired, width, Math.max(start, fill), end);
        }
    }

    return repaired;
}

function countActivePixels(activePixels: PixelMask) {
    let activePixelCount = 0;

    for (let i = 0; i < activePixels.length; i++) {
        if (activePixels[i]) activePixelCount++;
    }

    return activePixelCount;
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
 * Smooth meshing uses the same welded topology as greedy meshing, then moves only
 * shared boundary grid vertices inward at corners. This avoids tracing whole-mask
 * contours; each welded rectangle cap is triangulated independently below.
 */
function createGridVertexMapper(
    meshingPixels: PixelMask,
    width: number,
    height: number,
    smoothBoundary: boolean,
    strength: SmoothMeshingStrength = 'medium'
) {
    if (!smoothBoundary) {
        return (x: number, y: number): [number, number] => [x, y];
    }

    const stride = width + 1;
    const getCell = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height && meshingPixels[y * width + x] ? 1 : 0;

    const boundaryNeighbors = new Map<number, Set<number>>();
    const addBoundaryEdge = (ax: number, ay: number, bx: number, by: number) => {
        const a = ay * stride + ax;
        const b = by * stride + bx;
        let neighborsA = boundaryNeighbors.get(a);
        if (!neighborsA) {
            neighborsA = new Set();
            boundaryNeighbors.set(a, neighborsA);
        }
        let neighborsB = boundaryNeighbors.get(b);
        if (!neighborsB) {
            neighborsB = new Set();
            boundaryNeighbors.set(b, neighborsB);
        }

        neighborsA.add(b);
        neighborsB.add(a);
    };

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!getCell(x, y)) continue;

            if (!getCell(x, y - 1)) addBoundaryEdge(x, y, x + 1, y);
            if (!getCell(x + 1, y)) addBoundaryEdge(x + 1, y, x + 1, y + 1);
            if (!getCell(x, y + 1)) addBoundaryEdge(x + 1, y + 1, x, y + 1);
            if (!getCell(x - 1, y)) addBoundaryEdge(x, y + 1, x, y);
        }
    }

    return createBoundaryVertexMapper(boundaryNeighbors, width, height, strength);
}

type GridVertexMapper = (x: number, y: number) => [number, number];

function createBoundaryVertexMapper(
    boundaryNeighbors: Map<number, Set<number>>,
    width: number,
    height: number,
    strength: SmoothMeshingStrength
): GridVertexMapper {
    const { maxMove, iterations, relaxation, finalRelaxation } =
        SMOOTH_PRESETS[strength === 'none' ? 'medium' : strength];
    const stride = width + 1;
    // Resolve grid keys once. Each offset addresses an x/y pair in both buffers.
    const offsets = new Map<number, number>();
    let positions: number[] = [];
    function offsetFor(key: number) {
        const existing = offsets.get(key);
        if (existing !== undefined) return existing;
        const offset = positions.length;
        offsets.set(key, offset);
        positions.push(key % stride, Math.floor(key / stride));
        return offset;
    }

    const movable: { offset: number; x: number; y: number; neighbors: number[] }[] = [];
    for (const [key, neighbors] of boundaryNeighbors) {
        if (neighbors.size >= 2) {
            const offset = offsetFor(key);
            movable.push({
                offset,
                x: positions[offset],
                y: positions[offset + 1],
                neighbors: Array.from(neighbors, offsetFor),
            });
        }
    }

    let next = positions.slice();
    for (let iteration = 0; iteration < iterations; iteration++) {
        const amount = iteration === iterations - 1 ? finalRelaxation : relaxation;
        for (const { offset, x, y, neighbors } of movable) {
            let sumX = 0;
            let sumY = 0;
            for (const neighbor of neighbors) {
                sumX += positions[neighbor];
                sumY += positions[neighbor + 1];
            }

            const currentX = positions[offset];
            const currentY = positions[offset + 1];
            let targetX = currentX + (sumX / neighbors.length - currentX) * amount;
            let targetY = currentY + (sumY / neighbors.length - currentY) * amount;
            const dx = targetX - x;
            const dy = targetY - y;
            const distance = Math.hypot(dx, dy);
            if (distance > maxMove && distance > 1e-8) {
                const scale = maxMove / distance;
                targetX = x + dx * scale;
                targetY = y + dy * scale;
            }
            next[offset] = Math.max(0, Math.min(width, targetX));
            next[offset + 1] = Math.max(0, Math.min(height, targetY));
        }
        [positions, next] = [next, positions];
    }

    return (x, y) => {
        const offset = offsets.get(y * stride + x);
        return offset === undefined ? [x, y] : [positions[offset], positions[offset + 1]];
    };
}

/**
 * Marks which outline vertices to keep: a vertex that sits exactly on the
 * axis-aligned segment between its kept neighbors adds nothing to the shape.
 * Greedy outlines keep only their turns; smooth outlines also keep every
 * vertex smoothing moved off its straight run.
 */
function straightenLoop(loop: BoundaryLoop, getGridVertexXY: GridVertexMapper) {
    const count = loop.xs.length;
    const mappedXs = new Float64Array(count);
    const mappedYs = new Float64Array(count);
    for (let index = 0; index < count; index++) {
        [mappedXs[index], mappedYs[index]] = getGridVertexXY(loop.xs[index], loop.ys[index]);
    }
    const between = (a: number, b: number, c: number) =>
        (mappedYs[a] === mappedYs[b] &&
            mappedYs[b] === mappedYs[c] &&
            (mappedXs[b] - mappedXs[a]) * (mappedXs[c] - mappedXs[b]) > 0) ||
        (mappedXs[a] === mappedXs[b] &&
            mappedXs[b] === mappedXs[c] &&
            (mappedYs[b] - mappedYs[a]) * (mappedYs[c] - mappedYs[b]) > 0);

    // Walk the loop with a stack, popping straight-through vertices, then
    // settle the seam where the walk wraps around.
    const kept: number[] = [];
    for (let index = 0; index < count; index++) {
        while (kept.length >= 2 && between(kept[kept.length - 2], kept[kept.length - 1], index)) {
            kept.pop();
        }
        kept.push(index);
    }
    let first = 0;
    let changed = true;
    while (changed && kept.length - first > 3) {
        changed = false;
        if (between(kept[kept.length - 2], kept[kept.length - 1], kept[first])) {
            kept.pop();
            changed = true;
        } else if (between(kept[kept.length - 1], kept[first], kept[first + 1])) {
            first++;
            changed = true;
        }
    }
    const keep = new Uint8Array(count);
    for (let index = first; index < kept.length; index++) keep[kept[index]] = 1;
    return keep;
}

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
    const meshingPixels = repairBinaryCornerContacts(activePixels, width, height);
    const positions: number[] = [];
    const indices: number[] = [];
    let vertCount = 0;
    const activePixelCount = countActivePixels(activePixels);
    const yieldIntervalMs = options.yieldIntervalMs ?? 8;
    const yieldControl = options.onYield ?? nextAnimationFrame;
    let lastYield = performance.now();
    let lastReportedProgress = 0;
    const reportProgress = (progress: MeshProgress) => {
        const nextProgress = Math.max(
            lastReportedProgress,
            Math.max(0, Math.min(1, progress.progress))
        );
        lastReportedProgress = nextProgress;
        options.onProgress?.({
            ...progress,
            progress: nextProgress,
        });
    };
    const maybeYield = async () => {
        const now = performance.now();
        if (now - lastYield >= yieldIntervalMs) {
            await yieldControl();
            lastYield = performance.now();
        }
    };

    // Vertex welding maps: key = y * (width + 1) + x
    const topMap = new Map<number, number>();
    const bottomMap = new Map<number, number>();
    const stride = width + 1;

    const scaledThickness = thickness * heightScale;
    const scaledZOffset = zOffset * heightScale;
    const zBottom = scaledZOffset;
    const zTop = scaledZOffset + scaledThickness;
    const getGridVertexXY = createGridVertexMapper(
        meshingPixels,
        width,
        height,
        options.smoothBoundary,
        options.strength
    );

    const getOrAddVertex = (x: number, y: number, isTop: boolean): number => {
        const key = y * stride + x;
        const map = isTop ? topMap : bottomMap;
        let idx = map.get(key);
        if (idx !== undefined) return idx;

        const [mappedX, mappedY] = getGridVertexXY(x, y);
        idx = vertCount++;
        map.set(key, idx);
        positions.push(mappedX * pixelSize, mappedY * pixelSize, isTop ? zTop : zBottom);
        return idx;
    };

    const addQuadCCW = (v0: number, v1: number, v2: number, v3: number) => {
        indices.push(v0, v1, v2);
        indices.push(v0, v2, v3);
    };
    const rectangles: Rect[] = [];
    const visited = new Uint8Array(width * height);
    reportProgress({
        phase: 'rectangles',
        label: MESH_STEPS[options.mesher].rectangles,
        progress: 0,
    });

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (meshingPixels[idx] && !visited[idx]) {
                let w = 1;
                while (
                    x + w < width &&
                    meshingPixels[y * width + (x + w)] &&
                    !visited[y * width + (x + w)]
                ) {
                    w++;
                }

                let h = 1;
                let canExpand = true;
                while (y + h < height && canExpand) {
                    for (let k = 0; k < w; k++) {
                        const nextIdx = (y + h) * width + (x + k);
                        if (!meshingPixels[nextIdx] || visited[nextIdx]) {
                            canExpand = false;
                            break;
                        }
                    }
                    if (canExpand) h++;
                }

                for (let dy = 0; dy < h; dy++) {
                    const rowOff = (y + dy) * width;
                    for (let dx = 0; dx < w; dx++) {
                        visited[rowOff + x + dx] = 1;
                    }
                }

                rectangles.push({ x, y, w, h });
            }
        }
        reportProgress({
            phase: 'rectangles',
            label: MESH_STEPS[options.mesher].rectangles,
            progress: progressInUnitSpan(y, height, 0, 0.28),
        });
        await maybeYield();
    }

    const verticesAtY = new Map<number, Set<number>>();
    const verticesAtX = new Map<number, Set<number>>();

    for (const rect of rectangles) {
        const { x, y, w, h } = rect;

        for (const yCoord of [y, y + h]) {
            if (!verticesAtY.has(yCoord)) verticesAtY.set(yCoord, new Set());
            verticesAtY.get(yCoord)!.add(x);
            verticesAtY.get(yCoord)!.add(x + w);
        }

        for (const xCoord of [x, x + w]) {
            if (!verticesAtX.has(xCoord)) verticesAtX.set(xCoord, new Set());
            verticesAtX.get(xCoord)!.add(y);
            verticesAtX.get(xCoord)!.add(y + h);
        }

        await maybeYield();
    }

    reportProgress({
        phase: 'caps',
        label: MESH_STEPS[options.mesher].caps,
        progress: 0.42,
    });

    const sortedVerticesAtY = new Map<number, number[]>();
    for (const [y, set] of verticesAtY) {
        sortedVerticesAtY.set(
            y,
            Array.from(set).sort((a, b) => a - b)
        );
        await maybeYield();
    }
    const sortedVerticesAtX = new Map<number, number[]>();
    for (const [x, set] of verticesAtX) {
        sortedVerticesAtX.set(
            x,
            Array.from(set).sort((a, b) => a - b)
        );
        await maybeYield();
    }

    const lowerBound = (arr: number[], target: number) => {
        let lo = 0;
        let hi = arr.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (arr[mid] < target) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };

    const upperBound = (arr: number[], target: number) => {
        let lo = 0;
        let hi = arr.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (arr[mid] <= target) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };

    const emitRectangleCap = (rect: Rect) => {
        const { x, y, w, h } = rect;

        const topLine = sortedVerticesAtY.get(y)!;
        const rightLine = sortedVerticesAtX.get(x + w)!;
        const bottomLine = sortedVerticesAtY.get(y + h)!;
        const leftLine = sortedVerticesAtX.get(x)!;

        const topLo = lowerBound(topLine, x);
        const topHi = upperBound(topLine, x + w);
        const rightLo = lowerBound(rightLine, y);
        const rightHi = upperBound(rightLine, y + h);
        const bottomLo = lowerBound(bottomLine, x);
        const bottomHi = upperBound(bottomLine, x + w);
        const leftLo = lowerBound(leftLine, y);
        const leftHi = upperBound(leftLine, y + h);

        const boundary: Array<[number, number]> = [];

        for (let i = topLo; i < topHi - 1; i++) {
            boundary.push([topLine[i], y]);
        }
        for (let i = rightLo; i < rightHi - 1; i++) {
            boundary.push([x + w, rightLine[i]]);
        }
        for (let i = bottomHi - 1; i > bottomLo; i--) {
            boundary.push([bottomLine[i], y + h]);
        }
        for (let i = leftHi - 1; i > leftLo; i--) {
            boundary.push([x, leftLine[i]]);
        }

        if (boundary.length < 3) return;

        const topLoop: number[] = new Array(boundary.length);
        const bottomLoop: number[] = new Array(boundary.length);

        for (let i = 0; i < boundary.length; i++) {
            const [vx, vy] = boundary[i];
            topLoop[i] = getOrAddVertex(vx, vy, true);
            bottomLoop[i] = getOrAddVertex(vx, vy, false);
        }

        const facePoints = boundary.map(([vx, vy]) => {
            if (!options.smoothBoundary) return new Vector2(vx, vy);

            const [mappedX, mappedY] = getGridVertexXY(vx, vy);
            return new Vector2(Math.fround(mappedX * pixelSize), Math.fround(mappedY * pixelSize));
        });
        // Cap points in integer 3MF coordinate units — the exact grid the
        // exporter serializes and welds on. Degeneracy checks on these
        // integers agree with the exporter bit-for-bit, so every cap face the
        // mesher accepts survives export. (Checking quantized-back floats
        // against an epsilon lets through faces whose integer area is exactly
        // zero; the exporter then drops them, leaving holes that slicers
        // report as non-manifold edges.)
        const roundedFacePoints = options.smoothBoundary
            ? facePoints.map(
                  (point) =>
                      new Vector2(
                          Math.round(point.x * THREE_MF_COORD_SCALE),
                          Math.round(point.y * THREE_MF_COORD_SCALE)
                      )
              )
            : facePoints;
        const capAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
        const faces = options.smoothBoundary
            ? triangulateBoundaryPreservingVertices(facePoints, roundedFacePoints, capAreaEpsilon)
            : ShapeUtils.triangulateShape(facePoints, []);
        if (!faces) {
            throw new MessageError('messages:model.topology');
        }

        for (const [a, b, c] of faces) {
            indices.push(topLoop[a], topLoop[b], topLoop[c]);
            indices.push(bottomLoop[a], bottomLoop[c], bottomLoop[b]);
        }
    };

    // Outlines keep every vertex a rectangle cap puts on them; smoothing moved
    // those vertices, so they shape a smooth outline.
    let boundary: MaskBoundary | null = null;
    if (rectangles.length <= MAX_TRACED_RECTANGLES) {
        const tracing = traceMaskBoundarySteps(
            meshingPixels,
            width,
            height,
            (x, y) => verticesAtY.get(y)?.has(x) ?? false
        );
        let step = tracing.next();
        while (!step.done) {
            await maybeYield();
            step = tracing.next();
        }
        boundary = step.value;
    }
    if (boundary) {
        await emitRegionCapsAndWalls(boundary, options.caps !== 'rectangles');
    } else {
        await emitRectangleCapsAndWalls();
    }

    reportProgress({
        phase: 'walls',
        label: MESH_STEPS[options.mesher].complete,
        progress: 1,
    });

    const outputPositions = new Float32Array(positions);

    return {
        positions: outputPositions,
        indices,
        metrics: {
            mesher: options.mesher,
            elapsedMs: performance.now() - startedAt,
            activePixelCount,
            vertexCount: outputPositions.length / 3,
            triangleCount: indices.length / 3,
        },
    };

    /**
     * One wall quad per outline edge and, with `regionCaps`, one cap per solid
     * region, triangulated across the whole region from its outline vertices
     * alone. Outline vertices that sit exactly on a straight run are dropped
     * first: all of them on greedy outlines, and on smooth outlines the ones
     * smoothing left in line. A region whose cap cannot be proven exact, or
     * every region without `regionCaps`, keeps its rectangle caps and the
     * outline vertices those caps need.
     */
    async function emitRegionCapsAndWalls(
        { loops, labels, regionCount }: MaskBoundary,
        regionCaps: boolean
    ) {
        const regionLoops: BoundaryLoop[][] = Array.from({ length: regionCount }, () => []);
        for (const loop of loops) {
            const list = regionLoops[loop.region];
            if (loop.area2 > 0) list.unshift(loop);
            else list.push(loop);
        }
        const regionRects: Rect[][] = Array.from({ length: regionCount }, () => []);
        for (const rect of rectangles) regionRects[labels[rect.y * width + rect.x]].push(rect);

        const capAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
        const buildPolygon = (regionLoopList: BoundaryLoop[], straighten: boolean) => {
            const gridXs: number[] = [];
            const gridYs: number[] = [];
            const polygon: CapPolygon = {
                xs: [] as number[],
                ys: [] as number[],
                floatXs: [] as number[],
                floatYs: [] as number[],
                loopStarts: [],
            };
            for (const loop of regionLoopList) {
                polygon.loopStarts.push(gridXs.length);
                const keep = straighten ? straightenLoop(loop, getGridVertexXY) : null;
                for (let index = 0; index < loop.xs.length; index++) {
                    if (keep && !keep[index]) continue;
                    const [mappedX, mappedY] = getGridVertexXY(loop.xs[index], loop.ys[index]);
                    const floatX = Math.fround(mappedX * pixelSize);
                    const floatY = Math.fround(mappedY * pixelSize);
                    gridXs.push(loop.xs[index]);
                    gridYs.push(loop.ys[index]);
                    (polygon.floatXs as number[]).push(floatX);
                    (polygon.floatYs as number[]).push(floatY);
                    (polygon.xs as number[]).push(Math.round(floatX * THREE_MF_COORD_SCALE));
                    (polygon.ys as number[]).push(Math.round(floatY * THREE_MF_COORD_SCALE));
                }
            }
            return { gridXs, gridYs, polygon };
        };
        const emitWalls = (loopStarts: number[], topLoop: number[], bottomLoop: number[]) => {
            for (let loop = 0; loop < loopStarts.length; loop++) {
                const start = loopStarts[loop];
                const end = loop + 1 < loopStarts.length ? loopStarts[loop + 1] : topLoop.length;
                for (let index = start; index < end; index++) {
                    const next = index + 1 < end ? index + 1 : start;
                    // Solid lies left of index -> next, so this quad faces outward.
                    indices.push(bottomLoop[index], bottomLoop[next], topLoop[next]);
                    indices.push(bottomLoop[index], topLoop[next], topLoop[index]);
                }
            }
        };

        reportProgress({
            phase: 'caps',
            label: MESH_STEPS[options.mesher].caps,
            progress: 0.5,
        });
        for (let region = 0; region < regionCount; region++) {
            const regionLoopList = regionLoops[region];
            let outlineVertices = 0;
            for (const loop of regionLoopList) outlineVertices += loop.xs.length;
            const outlinesValid =
                outlineVertices <= 4 * MAX_REGION_CAP_VERTICES &&
                regionLoopList.length > 0 &&
                regionLoopList[0].area2 > 0 &&
                regionLoopList.every((loop, index) => index === 0 || loop.area2 < 0);
            let emitted = false;
            for (const straighten of [true, false]) {
                if (!regionCaps || !outlinesValid) break;
                const { gridXs, gridYs, polygon } = buildPolygon(regionLoopList, straighten);
                if (polygon.xs.length > MAX_REGION_CAP_VERTICES) continue;
                const faces = triangulateCapRegion(polygon, capAreaEpsilon);
                if (!faces) continue;
                const topLoop = gridXs.map((vx, index) => getOrAddVertex(vx, gridYs[index], true));
                const bottomLoop = gridXs.map((vx, index) =>
                    getOrAddVertex(vx, gridYs[index], false)
                );
                for (let offset = 0; offset < faces.length; offset += 3) {
                    const a = faces[offset];
                    const b = faces[offset + 1];
                    const c = faces[offset + 2];
                    indices.push(topLoop[a], topLoop[b], topLoop[c]);
                    indices.push(bottomLoop[a], bottomLoop[c], bottomLoop[b]);
                }
                emitWalls(polygon.loopStarts, topLoop, bottomLoop);
                emitted = true;
                break;
            }
            if (!emitted) {
                for (const rect of regionRects[region]) {
                    emitRectangleCap(rect);
                    await maybeYield();
                }
                const { gridXs, gridYs, polygon } = buildPolygon(regionLoopList, false);
                emitWalls(
                    polygon.loopStarts,
                    gridXs.map((vx, index) => getOrAddVertex(vx, gridYs[index], true)),
                    gridXs.map((vx, index) => getOrAddVertex(vx, gridYs[index], false))
                );
            }
            reportProgress({
                phase: 'caps',
                label: MESH_STEPS[options.mesher].caps,
                progress: progressInUnitSpan(region, regionCount, 0.5, 0.5),
            });
            await maybeYield();
        }
    }

    /** Per-rectangle caps and per-line walls, for masks whose outline still pinches. */
    async function emitRectangleCapsAndWalls() {
        for (const rect of rectangles) {
            emitRectangleCap(rect);
            await maybeYield();
        }

        reportProgress({
            phase: 'walls',
            label: MESH_STEPS[options.mesher].collectWalls,
            progress: 0.62,
        });

        const northWalls = new Map<number, number[]>();
        const southWalls = new Map<number, number[]>();
        const westWalls = new Map<number, number[]>();
        const eastWalls = new Map<number, number[]>();

        const addWall = (walls: Map<number, number[]>, line: number, along: number) => {
            const cells = walls.get(line);
            if (cells) cells.push(along);
            else walls.set(line, [along]);
        };
        // Row-major traversal already orders each line's cells along its axis.
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                if (!meshingPixels[i]) continue;
                if (y === 0 || !meshingPixels[i - width]) addWall(northWalls, y, x);
                if (y === height - 1 || !meshingPixels[i + width]) addWall(southWalls, y + 1, x);
                if (x === 0 || !meshingPixels[i - 1]) addWall(westWalls, x, y);
                if (x === width - 1 || !meshingPixels[i + 1]) addWall(eastWalls, x + 1, y);
            }

            await maybeYield();
        }

        reportProgress({
            phase: 'walls',
            label: MESH_STEPS[options.mesher].walls,
            progress: 0.8,
        });

        // Merge contiguous wall cells, keeping every cap vertex to avoid T-junctions.
        // Swapping the axes reverses winding, so north and east face the same way here.
        for (const walls of [northWalls, southWalls, westWalls, eastWalls]) {
            const vertical = walls === westWalls || walls === eastWalls;
            const reverse = walls === northWalls || walls === eastWalls;
            const splits = vertical ? verticesAtX : verticesAtY;
            for (const [line, cells] of walls) {
                const required = splits.get(line);
                let start = cells[0];
                for (let i = 0; i < cells.length; i++) {
                    const end = cells[i] + 1;
                    if (cells[i + 1] === end && !required?.has(end)) continue;

                    const x0 = vertical ? line : start;
                    const x1 = vertical ? line : end;
                    const y0 = vertical ? start : line;
                    const y1 = vertical ? end : line;
                    const topLeft = getOrAddVertex(x0, y0, true);
                    const topRight = getOrAddVertex(x1, y1, true);
                    const bottomRight = getOrAddVertex(x1, y1, false);
                    const bottomLeft = getOrAddVertex(x0, y0, false);
                    if (reverse) addQuadCCW(bottomRight, topRight, topLeft, bottomLeft);
                    else addQuadCCW(bottomLeft, topLeft, topRight, bottomRight);
                    start = cells[i + 1];
                }
                await maybeYield();
            }
        }
    }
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
