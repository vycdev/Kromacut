/** Small random images for comparing two versions of a pixel algorithm; the same seed repeats. */

export function seededRandom(seed: number) {
    let state = seed >>> 0;
    const next = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    return { next, below: (n: number) => Math.floor(next() * n) };
}

type Random = ReturnType<typeof seededRandom>;

export interface RandomImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

/** Blocks of a few colors, some of them transparent or half transparent, with or without noise. */
export function randomBlocks(random: Random, maxSide: number, maxColors: number): RandomImage {
    const width = 1 + random.below(maxSide);
    const height = 1 + random.below(maxSide);
    const cell = 1 + random.below(12);
    const noise = random.next() < 0.5 ? 0.08 : 0;
    const grey = random.next() < 0.3;
    const colors = Array.from({ length: 1 + random.below(maxColors) }, () => {
        const v = random.below(256);
        const rgb = grey ? [v, v, v] : [v, random.below(256), random.below(256)];
        const kind = random.next();
        return [...rgb, kind < 0.05 ? 0 : kind < 0.1 ? 120 : 255];
    });
    const pick = () => colors[random.below(colors.length)];
    const blocks = Array.from({ length: (maxSide + 1) ** 2 }, pick);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const block = Math.floor(y / cell) * (maxSide + 1) + Math.floor(x / cell);
            data.set(random.next() < noise ? pick() : blocks[block], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

/** Turned rectangles and ellipses, thin and wide, added to or cut from a shape, with noise. */
export function randomShape(random: Random, maxSide: number): RandomImage {
    const width = 1 + random.below(maxSide);
    const height = 1 + random.below(maxSide);
    const base = random.next() < 0.3 ? 1 : 0;
    const mask = new Uint8Array(width * height).fill(base);
    for (let k = random.below(12); k > 0; k--) {
        const value = random.next() < 0.6 ? 1 - base : base;
        const cx = random.below(width);
        const cy = random.below(height);
        // A direction on a 3-4-5 style grid, so no trigonometry is involved.
        const [dx, dy, length] = [
            [1, 0, 1],
            [3, 4, 5],
            [5, 12, 13],
            [15, 8, 17],
            [-20, 21, 29],
        ][random.below(5)];
        const rx = 1 + random.next() * 18;
        const ry = random.next() < 0.4 ? 0.6 + random.next() * 2 : 1 + random.next() * 18;
        const ellipse = random.next() < 0.5;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const u = ((x - cx) * dx + (y - cy) * dy) / length / rx;
                const v = ((y - cy) * dx - (x - cx) * dy) / length / ry;
                if (ellipse ? u * u + v * v <= 1 : u * u <= 1 && v * v <= 1) {
                    mask[y * width + x] = value;
                }
            }
        }
    }
    const noise = random.next() < 0.4 ? random.next() ** 2 * 0.4 : 0;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
        const visible = mask[p] ^ (random.next() < noise ? 1 : 0);
        const alpha = random.next() < 0.05 ? 1 + random.below(255) : 255;
        data.set([random.below(256), random.below(256), 90, visible ? alpha : 0], p * 4);
    }
    return { width, height, data };
}
