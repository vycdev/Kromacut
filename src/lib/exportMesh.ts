/**
 * Helpers for the exporters' plain mesh data (see `types/modelMesh.ts`). No three.js, so a
 * mesh worker can export without it; the arithmetic matches three.js's to the bit.
 */

/** The identity transform as `Matrix4.elements`. */
export const IDENTITY_MATRIX: readonly number[] = Object.freeze([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);

export function meshMatrix(matrix: ArrayLike<number> | undefined): ArrayLike<number> {
    return matrix ?? IDENTITY_MATRIX;
}

/** Element-wise equality, as `Matrix4.equals`. */
export function matricesEqual(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
    for (let i = 0; i < 16; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * Transforms a point as `Vector3.applyMatrix4` does, perspective divide included, into
 * `out[offset..offset + 2]`.
 */
export function applyMatrix4ToPoint(
    e: ArrayLike<number>,
    x: number,
    y: number,
    z: number,
    out: { [index: number]: number },
    offset = 0
) {
    const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    out[offset] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
    out[offset + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
    out[offset + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
}
