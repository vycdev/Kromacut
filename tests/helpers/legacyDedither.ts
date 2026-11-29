/**
 * The dedither loop as it ran inline in DeditherPanel before it moved to src/lib/dedither.ts,
 * kept as a test reference. Only the tie-break is injectable: it used Math.random().
 */

export type LegacyTieBreak = (x: number, y: number, pass: number, tieCount: number) => number;

export interface LegacyDeditherTie {
    pass: number;
    x: number;
    y: number;
    /** Packed candidates as the old loop keyed them: (r << 24) | (g << 16) | (b << 8) | a. */
    candidates: number[];
}

export const randomLegacyTieBreak: LegacyTieBreak = (_x, _y, _pass, tieCount) =>
    Math.floor(Math.random() * tieCount);

export function legacyDedither(
    source: Uint8ClampedArray,
    w: number,
    h: number,
    weight: number,
    totalPasses: number,
    tieBreak: LegacyTieBreak = randomLegacyTieBreak,
    onTie?: (tie: LegacyDeditherTie) => void
): Uint8ClampedArray {
    let current = new Uint8ClampedArray(source);
    const neigh: Array<[number, number]> = [
        [-1, -1],
        [0, -1],
        [1, -1],
        [-1, 0],
        [1, 0],
        [-1, 1],
        [0, 1],
        [1, 1],
    ];
    for (let pass = 0; pass < totalPasses; pass++) {
        const out = new Uint8ClampedArray(current);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const idx = (y * w + x) * 4;
                const r = current[idx],
                    g = current[idx + 1],
                    b = current[idx + 2],
                    a = current[idx + 3];
                let sameCount = 0;
                const counts = new Map<number, number>();
                for (const [dx, dy] of neigh) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    const nidx = (ny * w + nx) * 4;
                    const nr = current[nidx],
                        ng = current[nidx + 1],
                        nb = current[nidx + 2],
                        na = current[nidx + 3];
                    if (nr === r && ng === g && nb === b && na === a) {
                        sameCount++;
                    } else {
                        const key =
                            ((nr & 0xff) << 24) |
                            ((ng & 0xff) << 16) |
                            ((nb & 0xff) << 8) |
                            (na & 0xff);
                        counts.set(key, (counts.get(key) || 0) + 1);
                    }
                }
                if (sameCount >= weight) continue;
                if (counts.size === 0) continue;
                let max = 0;
                const top: number[] = [];
                counts.forEach((v, k) => {
                    if (v > max) {
                        max = v;
                        top.length = 0;
                        top.push(k);
                    } else if (v === max) {
                        top.push(k);
                    }
                });
                if (top.length > 1) onTie?.({ pass, x, y, candidates: [...top] });
                const pick = top[tieBreak(x, y, pass, top.length)];
                out[idx] = (pick >>> 24) & 0xff;
                out[idx + 1] = (pick >>> 16) & 0xff;
                out[idx + 2] = (pick >>> 8) & 0xff;
                out[idx + 3] = pick & 0xff;
            }
        }
        current = out;
    }
    return current;
}
