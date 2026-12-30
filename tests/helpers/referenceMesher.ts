import { ShapeUtils, Vector2 } from 'three';
import {
    traceMaskBoundary,
    triangulateCapRegion,
    type BoundaryLoop,
} from '../../src/lib/capRegions.ts';
import { MessageError } from '../../src/lib/messageError.ts';
import { SMOOTH_PRESETS } from '../../src/lib/gridSmoothing.ts';
import { triangulateBoundaryPreservingVertices } from '../../src/lib/meshing.ts';

/**
 * The layer mesher written the plain way, one pixel and one map entry at a time, to compare the
 * real one with: both must give the same vertices and triangles in the same order, bit for bit.
 */

export interface ReferenceOptions {
    width: number;
    height: number;
    thickness: number;
    zOffset: number;
    pixelSize: number;
    heightScale: number;
    /** Not set for the greedy mesher. */
    smooth?: keyof typeof SMOOTH_PRESETS;
    caps?: 'regions' | 'rectangles';
}

type Point = [number, number];
type Rect = { x: number; y: number; w: number; h: number };

const UNITS = 100_000;
const MAX_REGION_CAP_VERTICES = 32_768;
const MAX_TRACED_RECTANGLES = 65_536;

/** Fills corner contacts in up to eight passes from the top, then one from the bottom. */
function repair(mask: ArrayLike<unknown>, width: number, height: number) {
    const pixels = Uint8Array.from(mask, (on) => (on ? 1 : 0));
    let changed = true;
    for (let pass = 0; changed && pass <= 8; pass++) {
        changed = false;
        for (let row = 0; row < height - 1; row++) {
            const y = pass === 8 ? height - 2 - row : row;
            for (let x = 1; x < width; x++) {
                const at = y * width + x;
                const [left, right] = [pixels[at - 1], pixels[at]];
                if (left === right || pixels[at - 1 + width] !== right) continue;
                if (pixels[at + width] !== left) continue;
                pixels[at - 1] = pixels[at] = 1;
                changed = true;
            }
        }
    }
    return pixels;
}

function mergeRectangles(pixels: Uint8Array, width: number, height: number) {
    const visited = new Uint8Array(width * height);
    const isOpen = (x: number, y: number) => pixels[y * width + x] && !visited[y * width + x];
    const rectangles: Rect[] = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!isOpen(x, y)) continue;
            let w = 1;
            while (x + w < width && isOpen(x + w, y)) w++;
            const isRowOpen = (row: number) => {
                for (let k = 0; k < w; k++) if (!isOpen(x + k, row)) return false;
                return true;
            };
            let h = 1;
            while (y + h < height && isRowOpen(y + h)) h++;
            for (let row = y; row < y + h; row++) {
                visited.fill(1, row * width + x, row * width + x + w);
            }
            rectangles.push({ x, y, w, h });
        }
    }
    return rectangles;
}

/** Moves outline vertices toward their neighbors, a few times over. */
function smoothing(
    pixels: Uint8Array,
    width: number,
    height: number,
    strength: keyof typeof SMOOTH_PRESETS
) {
    const { maxMove, iterations, relaxation, finalRelaxation } = SMOOTH_PRESETS[strength];
    const stride = width + 1;
    const isSolid = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height && pixels[y * width + x] !== 0;
    const neighbors = new Map<number, Set<number>>();
    const addEdge = (a: number, b: number) => {
        for (const [from, to] of [
            [a, b],
            [b, a],
        ]) {
            if (!neighbors.has(from)) neighbors.set(from, new Set());
            neighbors.get(from)!.add(to);
        }
    };
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!isSolid(x, y)) continue;
            const key = y * stride + x;
            if (!isSolid(x, y - 1)) addEdge(key, key + 1);
            if (!isSolid(x + 1, y)) addEdge(key + 1, key + 1 + stride);
            if (!isSolid(x, y + 1)) addEdge(key + 1 + stride, key + stride);
            if (!isSolid(x - 1, y)) addEdge(key + stride, key);
        }
    }
    const gridPoint = (key: number): Point => [key % stride, Math.floor(key / stride)];
    let positions = new Map([...neighbors.keys()].map((key) => [key, gridPoint(key)]));
    for (let iteration = 0; iteration < iterations; iteration++) {
        const amount = iteration === iterations - 1 ? finalRelaxation : relaxation;
        const next = new Map<number, Point>();
        for (const [key, around] of neighbors) {
            const [x, y] = gridPoint(key);
            const [currentX, currentY] = positions.get(key)!;
            let sumX = 0;
            let sumY = 0;
            for (const neighbor of around) {
                sumX += positions.get(neighbor)![0];
                sumY += positions.get(neighbor)![1];
            }
            let targetX = currentX + (sumX / around.size - currentX) * amount;
            let targetY = currentY + (sumY / around.size - currentY) * amount;
            const distance = Math.hypot(targetX - x, targetY - y);
            if (distance > maxMove) {
                const scale = maxMove / distance;
                targetX = x + (targetX - x) * scale;
                targetY = y + (targetY - y) * scale;
            }
            next.set(key, [
                Math.max(0, Math.min(width, targetX)),
                Math.max(0, Math.min(height, targetY)),
            ]);
        }
        positions = next;
    }
    return (x: number, y: number): Point => positions.get(y * stride + x) ?? [x, y];
}

/** The outline points left without those exactly on a straight run. */
function straighten(points: Point[], mapped: (x: number, y: number) => Point) {
    const between = (p: Point, q: Point, r: Point) => {
        const [a, b, c] = [mapped(...p), mapped(...q), mapped(...r)];
        return [0, 1].some(
            (axis) =>
                a[1 - axis] === b[1 - axis] &&
                b[1 - axis] === c[1 - axis] &&
                (b[axis] - a[axis]) * (c[axis] - b[axis]) > 0
        );
    };
    const kept: Point[] = [];
    for (const point of points) {
        while (kept.length >= 2 && between(kept.at(-2)!, kept.at(-1)!, point)) kept.pop();
        kept.push(point);
    }
    for (;;) {
        if (kept.length > 3 && between(kept.at(-2)!, kept.at(-1)!, kept[0])) kept.pop();
        else if (kept.length > 3 && between(kept.at(-1)!, kept[0], kept[1])) kept.shift();
        else return kept;
    }
}

export function referenceMesh(
    mask: ArrayLike<unknown>,
    { width, height, thickness, zOffset, pixelSize, heightScale, smooth, caps }: ReferenceOptions
): { positions: Float32Array; indices: Uint32Array } {
    const pixels = repair(mask, width, height);
    const mapped = smooth
        ? smoothing(pixels, width, height, smooth)
        : (x: number, y: number): Point => [x, y];
    const zBottom = zOffset * heightScale;
    const zTop = zBottom + thickness * heightScale;
    const areaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
    const positions: number[] = [];
    const indices: number[] = [];

    const vertices = [new Map<string, number>(), new Map<string, number>()];
    const vertex = ([x, y]: Point, isTop: boolean) => {
        const map = vertices[isTop ? 0 : 1];
        const key = `${x},${y}`;
        if (!map.has(key)) {
            map.set(key, positions.length / 3);
            const [mappedX, mappedY] = mapped(x, y);
            positions.push(mappedX * pixelSize, mappedY * pixelSize, isTop ? zTop : zBottom);
        }
        return map.get(key)!;
    };
    const stored = (point: Point) => mapped(...point).map((v) => Math.fround(v * pixelSize));
    const units = (point: Point) => stored(point).map((v) => Math.round(v * UNITS));
    const addFaces = (points: Point[], faces: Iterable<ArrayLike<number>>, inPairs: boolean) => {
        const top: number[] = [];
        const bottom: number[] = [];
        for (const point of points) {
            top.push(vertex(point, true));
            if (inPairs) bottom.push(vertex(point, false));
        }
        if (!inPairs) for (const point of points) bottom.push(vertex(point, false));
        for (const { 0: a, 1: b, 2: c } of faces) {
            indices.push(top[a], top[b], top[c], bottom[a], bottom[c], bottom[b]);
        }
    };
    /** The wall from one top vertex to the next, with the solid side on the left. */
    const addWall = (from: Point, to: Point) => {
        const [topFrom, topTo] = [vertex(from, true), vertex(to, true)];
        const [bottomFrom, bottomTo] = [vertex(from, false), vertex(to, false)];
        indices.push(bottomFrom, bottomTo, topTo, bottomFrom, topTo, topFrom);
    };

    const rectangles = mergeRectangles(pixels, width, height);
    const corners = new Set<number>();
    const keyOf = (x: number, y: number) => y * (width + 1) + x;
    for (const { x, y, w, h } of rectangles) {
        for (const key of [keyOf(x, y), keyOf(x + w, y), keyOf(x, y + h), keyOf(x + w, y + h)]) {
            corners.add(key);
        }
    }
    const isCorner = (x: number, y: number) => corners.has(keyOf(x, y));

    /** One rectangle's cap, with every corner on its outline. */
    const addRectangle = ({ x, y, w, h }: Rect) => {
        const outline: Point[] = [];
        for (let i = 0; i < w; i++) if (isCorner(x + i, y)) outline.push([x + i, y]);
        for (let i = 0; i < h; i++) if (isCorner(x + w, y + i)) outline.push([x + w, y + i]);
        for (let i = w; i > 0; i--) if (isCorner(x + i, y + h)) outline.push([x + i, y + h]);
        for (let i = h; i > 0; i--) if (isCorner(x, y + i)) outline.push([x, y + i]);
        const vectors = (of: (point: Point) => number[]) =>
            outline.map((point) => new Vector2(...(of(point) as Point)));
        const faces = smooth
            ? triangulateBoundaryPreservingVertices(vectors(stored), vectors(units), areaEpsilon)
            : ShapeUtils.triangulateShape(
                  vectors((point) => point),
                  []
              );
        if (!faces) throw new MessageError('messages:model.topology');
        addFaces(outline, faces, true);
    };

    if (rectangles.length > MAX_TRACED_RECTANGLES) {
        rectangles.forEach(addRectangle);
        const isSolid = (x: number, y: number) =>
            x >= 0 && y >= 0 && x < width && y < height && pixels[y * width + x] !== 0;
        // Each side's walls by line, lines in the order of their first pixel.
        for (const [dx, dy] of [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
        ]) {
            const lines = new Map<number, number[]>();
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    if (!isSolid(x, y) || isSolid(x + dx, y + dy)) continue;
                    const line = dy ? y + Math.max(0, dy) : x + Math.max(0, dx);
                    if (!lines.has(line)) lines.set(line, []);
                    lines.get(line)!.push(dy ? x : y);
                }
            }
            for (const [line, cells] of lines) {
                const pointAt = (along: number): Point => (dy ? [along, line] : [line, along]);
                let start = cells[0];
                cells.forEach((cell, i) => {
                    const end = cell + 1;
                    if (cells[i + 1] === end && !isCorner(...pointAt(end))) return;
                    const [from, to] = [pointAt(start), pointAt(end)];
                    const top = [vertex(from, true), vertex(to, true)];
                    const bottom = [vertex(from, false), vertex(to, false)];
                    if (dy < 0 || dx > 0) {
                        indices.push(bottom[1], top[1], top[0], bottom[1], top[0], bottom[0]);
                    } else indices.push(bottom[0], top[0], top[1], bottom[0], top[1], bottom[1]);
                    start = cells[i + 1];
                });
            }
        }
    } else {
        const { loops, labels, regionCount } = traceMaskBoundary(pixels, width, height, isCorner)!;
        for (let region = 0; region < regionCount; region++) {
            const all = loops.filter((loop) => loop.region === region);
            const ordered = [
                ...all.filter((loop) => loop.area2 > 0),
                ...all.filter((loop) => loop.area2 < 0),
            ];
            const pointsOf = (loop: BoundaryLoop) => loop.xs.map((x, i): Point => [x, loop.ys[i]]);
            const outlines = ordered.map(pointsOf);
            const addWalls = (of: Point[][]) => {
                for (const loop of of) {
                    loop.forEach((point, i) => addWall(point, loop[(i + 1) % loop.length]));
                }
            };
            const isTraceable =
                caps !== 'rectangles' && outlines.flat().length <= 4 * MAX_REGION_CAP_VERTICES;
            const shapes = isTraceable
                ? [outlines.map((loop) => straighten(loop, mapped)), outlines]
                : [];
            const isCapped = shapes.some((shape) => {
                const points = shape.flat();
                if (points.length > MAX_REGION_CAP_VERTICES) return false;
                const loopStarts: number[] = [];
                let start = 0;
                for (const loop of shape) {
                    loopStarts.push(start);
                    start += loop.length;
                }
                const [xs, ys] = [0, 1].map((axis) => points.map((p) => units(p)[axis]));
                const [floatXs, floatYs] = [0, 1].map((axis) => points.map((p) => stored(p)[axis]));
                const faces = triangulateCapRegion(
                    { xs, ys, floatXs, floatYs, loopStarts },
                    areaEpsilon
                );
                if (!faces) return false;
                const triples = Array.from({ length: faces.length / 3 }, (_, i) =>
                    faces.subarray(3 * i, 3 * i + 3)
                );
                addFaces(points, triples, false);
                addWalls(shape);
                return true;
            });
            if (isCapped) continue;
            rectangles.filter(({ x, y }) => labels[y * width + x] === region).forEach(addRectangle);
            addWalls(outlines);
        }
    }
    return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}
