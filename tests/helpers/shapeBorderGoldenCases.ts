import { createHash } from 'node:crypto';

import {
    addShapeBorder,
    type BorderCorners,
    type BorderPosition,
} from '../../src/lib/shapeBorder.ts';

/**
 * Fixed shapes for golden checks of the Border tool: each entry hashes the results of every
 * position, holes setting and width below for one shape and corner style.
 */
export interface GoldenShape {
    name: string;
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

const FILL = [61, 111, 176] as const;
const INK = [24, 18, 25] as const;

function fromMask(
    name: string,
    width: number,
    height: number,
    alpha: (x: number, y: number) => number
) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const a = alpha(x, y);
            if (a > 0)
                data.set(
                    [FILL[0], (FILL[1] + x) & 0xff, (FILL[2] + y) & 0xff, a],
                    (y * width + x) * 4
                );
        }
    return { name, width, height, data };
}

export function goldenShapes(): GoldenShape[] {
    let seed = 20261201;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
    const shapes: GoldenShape[] = [
        fromMask('opaque square', 30, 30, () => 255),
        fromMask('square in margin', 40, 36, (x, y) =>
            x >= 6 && x < 30 && y >= 5 && y < 28 ? 255 : 0
        ),
        fromMask('L shape', 34, 34, (x, y) =>
            x >= 4 && y >= 4 && x < 30 && y < 30 && !(x >= 16 && y < 18) ? 255 : 0
        ),
        fromMask('ring with hole', 32, 32, (x, y) => {
            const d = Math.hypot(x - 15.5, y - 15.5);
            return d < 13 && d > 5 ? 255 : 0;
        }),
        fromMask('thin strokes', 36, 24, (x, y) =>
            (y >= 10 && y < 12 && x >= 3 && x < 33) || (x >= 17 && x < 19 && y >= 2 && y < 22)
                ? x % 5 === 0
                    ? 128
                    : 255
                : 0
        ),
        fromMask('diagonal edge', 28, 28, (x, y) => (x + y < 30 && x > 1 && y > 1 ? 255 : 0)),
    ];
    for (let k = 0; k < 6; k++) {
        const w = 8 + Math.floor(rand() * 20);
        const h = 8 + Math.floor(rand() * 20);
        const fill = 0.3 + rand() * 0.5;
        const cells = Array.from({ length: w * h }, () =>
            rand() < fill ? (rand() < 0.1 ? 90 : 255) : 0
        );
        shapes.push(fromMask(`random ${k}`, w, h, (x, y) => cells[y * w + x]));
    }
    return shapes;
}

export const GOLDEN_WIDTHS = [1, 2, 3, 4, 7, 16];
const POSITIONS: BorderPosition[] = ['outside', 'inside', 'center'];

/** One hash over every position, holes setting and width for a shape and corner style. */
export function goldenHash(shape: GoldenShape, corners: BorderCorners): string {
    const hash = createHash('sha256');
    for (const position of POSITIONS)
        for (const holes of [true, false])
            for (const width of GOLDEN_WIDTHS) {
                const r = addShapeBorder(shape.data, shape.width, shape.height, {
                    width,
                    position,
                    corners,
                    holes,
                    color: INK,
                });
                const p = r.padding;
                hash.update(
                    `${position}|${holes}|${width}|${r.width}x${r.height}|${p.left},${p.top},${p.right},${p.bottom}|${r.changedPixels}|`
                );
                hash.update(r.pixels);
            }
    return hash.digest('hex').slice(0, 16);
}
