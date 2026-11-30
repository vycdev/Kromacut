import { labelRegions, traceLabelBoundaries, triangulateCapRegion } from './capRegions.ts';

const COORD_SCALE = 100_000;

export interface HeightfieldFaceStats {
    topFaces: number;
    bottomFaces: number;
    horizontalWallFaces: number;
    verticalWallFaces: number;
}

export function repairHeightfieldCornerContacts(
    heightUnits: Int32Array,
    width: number,
    height: number
) {
    // Diagonal-only column contact creates four wall faces on one vertical edge.
    // Bridge the nearest lower corner up to the shared diagonal height so the STL remains manifold.
    const raiseBridgeCell = (firstIndex: number, secondIndex: number, targetHeight: number) => {
        const firstHeight = heightUnits[firstIndex];
        const secondHeight = heightUnits[secondIndex];
        const bridgeIndex = firstHeight >= secondHeight ? firstIndex : secondIndex;

        if (heightUnits[bridgeIndex] < targetHeight) {
            heightUnits[bridgeIndex] = targetHeight;
            return true;
        }

        return false;
    };

    let changed = true;
    let pass = 0;
    const maxPasses = 8;

    while (changed && pass < maxPasses) {
        changed = false;
        pass++;

        for (let y = 0; y < height - 1; y++) {
            const row = y * width;
            const nextRow = row + width;

            for (let x = 0; x < width - 1; x++) {
                const topLeftIndex = row + x;
                const topRightIndex = topLeftIndex + 1;
                const bottomLeftIndex = nextRow + x;
                const bottomRightIndex = bottomLeftIndex + 1;
                const topLeft = heightUnits[topLeftIndex];
                const topRight = heightUnits[topRightIndex];
                const bottomLeft = heightUnits[bottomLeftIndex];
                const bottomRight = heightUnits[bottomRightIndex];
                const downDiagonalHeight = Math.min(topLeft, bottomRight);
                const downBridgeHeight = Math.max(topRight, bottomLeft);

                if (
                    downDiagonalHeight > 0 &&
                    downDiagonalHeight > downBridgeHeight &&
                    raiseBridgeCell(topRightIndex, bottomLeftIndex, downDiagonalHeight)
                ) {
                    changed = true;
                }

                const upDiagonalHeight = Math.min(topRight, bottomLeft);
                const upBridgeHeight = Math.max(topLeft, bottomRight);

                if (
                    upDiagonalHeight > 0 &&
                    upDiagonalHeight > upBridgeHeight &&
                    raiseBridgeCell(topLeftIndex, bottomRightIndex, upDiagonalHeight)
                ) {
                    changed = true;
                }
            }
        }
    }
}

/** A flat face: outline loops in its own plane, with the region on the left. */
interface Face {
    kind: 'top' | 'bottom' | 'wall-x' | 'wall-y';
    /** Height units for top and bottom faces; the grid line for walls. */
    plane: number;
    /** Reverse the face's winding so its normal points out of the solid. */
    flip: boolean;
    /** Loops of [u, v] pairs; the first is the outer outline. */
    loops: number[][];
}

/**
 * Meshes the solid under a heightfield (one height per pixel, in 1e-5 mm
 * units, 0 for empty) with one polygon per flat face: each top level's
 * regions, the footprint underneath, and each run of coplanar wall. A face
 * keeps every vertex of a neighboring face that lies on its outline, so the
 * mesh has no T-junctions, and is triangulated from those outline vertices
 * alone. The surface is the same as one built from greedy rectangles.
 *
 * Diagonal-only contacts must already be repaired. Returns null if any face
 * cannot be triangulated exactly, so the caller can fall back.
 */
export function buildHeightfieldTriangles(
    heightUnits: Int32Array,
    width: number,
    height: number,
    pixelSize: number
): { triangles: number[]; stats: HeightfieldFaceStats } | null {
    const faces: Face[] = [];
    const heightAt = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? heightUnits[y * width + x] : 0;

    // Horizontal faces: regions of one height on top, the footprint below.
    const addHorizontalFaces = (keys: Int32Array, kind: 'top' | 'bottom') => {
        const { labels, regionCount } = labelRegions(keys, width, height);
        const loops = traceLabelBoundaries(labels, width, height, () => false);
        if (!loops) return false;
        const regionLoops: number[][][] = Array.from({ length: regionCount }, () => []);
        const regionPlane = new Int32Array(regionCount);
        for (const loop of loops) {
            const points: number[] = [];
            for (let index = 0; index < loop.xs.length; index++) {
                points.push(loop.xs[index], loop.ys[index]);
            }
            if (loop.area2 > 0) regionLoops[loop.region].unshift(points);
            else regionLoops[loop.region].push(points);
        }
        for (let index = 0; index < labels.length; index++) {
            if (labels[index] >= 0) regionPlane[labels[index]] = heightUnits[index];
        }
        for (let region = 0; region < regionCount; region++) {
            faces.push({
                kind,
                plane: kind === 'top' ? regionPlane[region] : 0,
                flip: kind === 'bottom',
                loops: regionLoops[region],
            });
        }
        return true;
    };
    const topKeys = new Int32Array(width * height);
    const footprintKeys = new Int32Array(width * height);
    for (let index = 0; index < topKeys.length; index++) {
        topKeys[index] = heightUnits[index] > 0 ? heightUnits[index] : -1;
        footprintKeys[index] = heightUnits[index] > 0 ? 0 : -1;
    }
    if (!addHorizontalFaces(topKeys, 'top') || !addHorizontalFaces(footprintKeys, 'bottom')) {
        return null;
    }

    // Walls: along each grid line, unit walls that face the same way and share
    // part of a vertical edge form one face, outlined in (along-line, height).
    const addWallFaces = (kind: 'wall-x' | 'wall-y', lines: number, steps: number) => {
        let start = 0;
        const lows: number[] = [];
        const highs: number[] = [];
        let facingLow = false;
        const flush = (line: number) => {
            if (lows.length === 0) return;
            const end = start + lows.length;
            const outline: number[] = [start, lows[0]];
            for (let k = 0; k + 1 < lows.length; k++) {
                if (lows[k] !== lows[k + 1])
                    outline.push(start + k + 1, lows[k], start + k + 1, lows[k + 1]);
            }
            outline.push(end, lows[lows.length - 1], end, highs[highs.length - 1]);
            for (let k = highs.length - 1; k > 0; k--) {
                if (highs[k] !== highs[k - 1])
                    outline.push(start + k, highs[k], start + k, highs[k - 1]);
            }
            outline.push(start, highs[0]);
            // Counter-clockwise in (along-line, height) faces -y for x walls and +x for y walls.
            faces.push({
                kind,
                plane: line,
                flip: kind === 'wall-x' ? !facingLow : facingLow,
                loops: [outline],
            });
            lows.length = 0;
            highs.length = 0;
        };
        for (let line = 0; line <= lines; line++) {
            for (let step = 0; step < steps; step++) {
                // Heights on the low and high side of the line.
                const below =
                    kind === 'wall-x' ? heightAt(step, line - 1) : heightAt(line - 1, step);
                const above = kind === 'wall-x' ? heightAt(step, line) : heightAt(line, step);
                if (below === above) {
                    flush(line);
                    continue;
                }
                const low = Math.min(below, above);
                const high = Math.max(below, above);
                // The wall faces the lower side.
                const facesLowSide = above > below;
                const joins =
                    lows.length > 0 &&
                    facesLowSide === facingLow &&
                    Math.min(high, highs[highs.length - 1]) > Math.max(low, lows[lows.length - 1]);
                if (!joins) {
                    flush(line);
                    start = step;
                    facingLow = facesLowSide;
                }
                lows.push(low);
                highs.push(high);
            }
            flush(line);
        }
    };
    addWallFaces('wall-x', height, width);
    addWallFaces('wall-y', width, height);

    // Every face corner, indexed by the axis-parallel line through it.
    const levels = new Map<number, number>();
    const levelOf = (units: number) => {
        let level = levels.get(units);
        if (level === undefined) {
            level = levels.size;
            levels.set(units, level);
        }
        return level;
    };
    const alongX = new Map<number, number[]>();
    const alongY = new Map<number, number[]>();
    const alongZ = new Map<number, number[]>();
    const lineKeyX = (y: number, z: number) => levelOf(z) * (height + 1) + y;
    const lineKeyY = (x: number, z: number) => levelOf(z) * (width + 1) + x;
    const lineKeyZ = (x: number, y: number) => y * (width + 1) + x;
    const add = (map: Map<number, number[]>, key: number, value: number) => {
        const list = map.get(key);
        if (list) list.push(value);
        else map.set(key, [value]);
    };
    const toPoint = (face: Face, u: number, v: number): [number, number, number] =>
        face.kind === 'top' || face.kind === 'bottom'
            ? [u, v, face.plane]
            : face.kind === 'wall-x'
              ? [u, face.plane, v]
              : [face.plane, u, v];
    for (const face of faces) {
        for (const loop of face.loops) {
            for (let index = 0; index < loop.length; index += 2) {
                const [x, y, z] = toPoint(face, loop[index], loop[index + 1]);
                add(alongX, lineKeyX(y, z), x);
                add(alongY, lineKeyY(x, z), y);
                add(alongZ, lineKeyZ(x, y), z);
            }
        }
    }
    for (const map of [alongX, alongY, alongZ]) {
        for (const [key, list] of map) {
            list.sort((a, b) => a - b);
            map.set(
                key,
                list.filter((value, index) => index === 0 || value !== list[index - 1])
            );
        }
    }
    // Corners strictly between two outline vertices, in walking order.
    const between = (list: number[] | undefined, from: number, to: number, out: number[]) => {
        if (!list) return;
        const low = Math.min(from, to);
        const high = Math.max(from, to);
        let lo = 0;
        let hi = list.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (list[mid] <= low) lo = mid + 1;
            else hi = mid;
        }
        const found: number[] = [];
        for (let index = lo; index < list.length && list[index] < high; index++) {
            found.push(list[index]);
        }
        if (from > to) found.reverse();
        out.push(...found);
    };

    const triangles: number[] = [];
    const stats: HeightfieldFaceStats = {
        topFaces: 0,
        bottomFaces: 0,
        horizontalWallFaces: 0,
        verticalWallFaces: 0,
    };
    const floatAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
    const scaleAlong = (value: number) => Math.fround(value * pixelSize);
    for (const face of faces) {
        const horizontal = face.kind === 'top' || face.kind === 'bottom';
        const us: number[] = [];
        const vs: number[] = [];
        const loopStarts: number[] = [];
        for (const loop of face.loops) {
            loopStarts.push(us.length);
            for (let index = 0; index < loop.length; index += 2) {
                const u = loop[index];
                const v = loop[index + 1];
                const nextIndex = (index + 2) % loop.length;
                const nextU = loop[nextIndex];
                const nextV = loop[nextIndex + 1];
                us.push(u);
                vs.push(v);
                const [x, y, z] = toPoint(face, u, v);
                const inserted: number[] = [];
                if (v === nextV) {
                    // Runs along u: x for tops, bottoms and x walls; y for y walls.
                    if (face.kind === 'wall-y')
                        between(alongY.get(lineKeyY(x, z)), u, nextU, inserted);
                    else between(alongX.get(lineKeyX(y, z)), u, nextU, inserted);
                    for (const value of inserted) {
                        us.push(value);
                        vs.push(v);
                    }
                } else {
                    // Runs along v: y for tops and bottoms; height for walls.
                    if (horizontal) between(alongY.get(lineKeyY(x, z)), v, nextV, inserted);
                    else between(alongZ.get(lineKeyZ(x, y)), v, nextV, inserted);
                    for (const value of inserted) {
                        us.push(u);
                        vs.push(value);
                    }
                }
            }
        }

        const floatXs = us.map(scaleAlong);
        const floatYs = horizontal
            ? vs.map(scaleAlong)
            : vs.map((v) => Math.fround(v / COORD_SCALE));
        const faceTriangles = triangulateCapRegion(
            {
                xs: floatXs.map((value) => Math.round(value * COORD_SCALE)),
                ys: horizontal ? floatYs.map((value) => Math.round(value * COORD_SCALE)) : vs,
                floatXs,
                floatYs,
                loopStarts,
            },
            floatAreaEpsilon
        );
        if (!faceTriangles) return null;

        const pushVertex = (index: number) => {
            const [x, y, z] = toPoint(face, us[index], vs[index]);
            triangles.push(x * pixelSize, y * pixelSize, z / COORD_SCALE);
        };
        for (let offset = 0; offset < faceTriangles.length; offset += 3) {
            pushVertex(faceTriangles[offset]);
            pushVertex(faceTriangles[offset + (face.flip ? 2 : 1)]);
            pushVertex(faceTriangles[offset + (face.flip ? 1 : 2)]);
        }
        if (face.kind === 'top') stats.topFaces++;
        else if (face.kind === 'bottom') stats.bottomFaces++;
        else if (face.kind === 'wall-x') stats.horizontalWallFaces++;
        else stats.verticalWallFaces++;
    }
    return { triangles, stats };
}
