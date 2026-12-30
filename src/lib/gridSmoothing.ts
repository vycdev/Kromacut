import type { SmoothMeshingStrength } from '../types/index.ts';
import { VertexSet } from './gridRectangles.ts';
import type { VertexMapper } from './layerMesh.ts';
import { emptyBits, lowestBit, type PixelBits } from './pixelBits.ts';

// Medium is byte-for-byte compatible with the original toggle. Aggressive starts
// with that result, then uses one stable half-strength pass to remove residual
// stair-step oscillation without enlarging the movement envelope.
// Every move stays below half a pixel so neighboring grid vertices cannot cross.
export const SMOOTH_PRESETS = {
    minimal: { maxMove: 0.2, iterations: 2, relaxation: 0.5, finalRelaxation: 0.5 },
    medium: { maxMove: 0.49, iterations: 10, relaxation: 0.75, finalRelaxation: 0.75 },
    aggressive: { maxMove: 0.49, iterations: 11, relaxation: 0.75, finalRelaxation: 0.5 },
} as const;

/** The grid vertices with both solid and empty pixels around them. */
function outlineVertices({ width, height, stride, bits }: PixelBits) {
    const vertices = emptyBits(width, height + 1);
    for (let y = 0; y <= height; y++) {
        let aboveCarry = 0;
        let belowCarry = 0;
        for (let word = y * stride; word < (y + 1) * stride; word++) {
            const above = y > 0 ? bits[word - stride] : 0;
            const below = y < height ? bits[word] : 0;
            const aboveLeft = (above << 1) | aboveCarry;
            const belowLeft = (below << 1) | belowCarry;
            aboveCarry = above >>> 31;
            belowCarry = below >>> 31;
            vertices[word] = (above ^ below) | (above ^ aboveLeft) | (below ^ belowLeft);
        }
    }
    return new VertexSet(stride, vertices);
}

/**
 * Moves the vertices on a mask's outlines toward their two neighbors there, a few times over.
 * Every other vertex stays on its grid point. No two regions may touch at a corner.
 */
export function smoothOutlines(
    pixels: PixelBits,
    strength: Exclude<SmoothMeshingStrength, 'none'>
): VertexMapper {
    const { maxMove, iterations, relaxation, finalRelaxation } = SMOOTH_PRESETS[strength];
    const { width, height, stride, bits } = pixels;
    const vertices = outlineVertices(pixels);
    const { count } = vertices;
    // An x and a y for each vertex.
    const grid = new Int32Array(2 * count);
    const neighbors = new Int32Array(2 * count);
    for (let y = 0, vertex = 0; y <= height; y++) {
        for (let i = 0; i < stride; i++) {
            const word = y * stride + i;
            const above = y > 0 ? bits[word - stride] : 0;
            const below = y < height ? bits[word] : 0;
            for (let set = vertices.bits[word]; set !== 0; set &= set - 1, vertex++) {
                const bit = lowestBit(set);
                const x = (i << 5) + bit;
                grid[2 * vertex] = x;
                grid[2 * vertex + 1] = y;
                // Two of the four grid lines that meet here have a solid pixel on one side only.
                let at = 2 * vertex;
                const isAbove = (above >>> bit) & 1;
                const isBelow = (below >>> bit) & 1;
                const leftBit = bit === 0 ? 31 : bit - 1;
                const leftWord = bit === 0 ? word - 1 : word;
                const isAboveLeft = x > 0 && y > 0 ? (bits[leftWord - stride] >>> leftBit) & 1 : 0;
                const isBelowLeft = x > 0 && y < height ? (bits[leftWord] >>> leftBit) & 1 : 0;
                if (isAbove !== isBelow) neighbors[at++] = vertex + 1;
                if (isAboveLeft !== isBelowLeft) neighbors[at++] = vertex - 1;
                if (isAboveLeft !== isAbove) neighbors[at++] = vertices.placeOf(x, y - 1);
                if (isBelowLeft !== isBelow) neighbors[at] = vertices.placeOf(x, y + 1);
            }
        }
    }

    let positions = Float64Array.from(grid);
    let next = new Float64Array(2 * count);
    // Below this, a move is short enough whichever way its length is rounded.
    const shortMove = (maxMove * (1 - 1e-9)) ** 2;
    for (let iteration = 0; iteration < iterations; iteration++) {
        const amount = iteration === iterations - 1 ? finalRelaxation : relaxation;
        for (let at = 0; at < 2 * count; at += 2) {
            const a = 2 * neighbors[at];
            const b = 2 * neighbors[at + 1];
            const x = grid[at];
            const y = grid[at + 1];
            const currentX = positions[at];
            const currentY = positions[at + 1];
            let targetX = currentX + ((positions[a] + positions[b]) / 2 - currentX) * amount;
            let targetY =
                currentY + ((positions[a + 1] + positions[b + 1]) / 2 - currentY) * amount;
            const dx = targetX - x;
            const dy = targetY - y;
            if (dx * dx + dy * dy > shortMove) {
                const distance = Math.hypot(dx, dy);
                if (distance > maxMove) {
                    const scale = maxMove / distance;
                    targetX = x + dx * scale;
                    targetY = y + dy * scale;
                }
            }
            next[at] = Math.max(0, Math.min(width, targetX));
            next[at + 1] = Math.max(0, Math.min(height, targetY));
        }
        [positions, next] = [next, positions];
    }

    return {
        mapX: (x, y) => (vertices.has(x, y) ? positions[2 * vertices.placeOf(x, y)] : x),
        mapY: (x, y) => (vertices.has(x, y) ? positions[2 * vertices.placeOf(x, y) + 1] : y),
    };
}
