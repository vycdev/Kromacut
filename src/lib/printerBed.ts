/** The usable area of the user's print bed, in mm. The preview draws it; downloads ignore it. */
export interface PrinterBed {
    width: number;
    depth: number;
}

export const BED_SIDE = [50, 1000] as const;

/** A bed with usable sides, or undefined. */
export function readPrinterBed(value: unknown): PrinterBed | undefined {
    const { width, depth } = (value ?? {}) as Record<string, unknown>;
    const isSide = (side: unknown): side is number =>
        typeof side === 'number' && side >= BED_SIDE[0] && side <= BED_SIDE[1];
    return isSide(width) && isSide(depth) ? { width, depth } : undefined;
}

/**
 * The bed in a slicer's `printable_area`, a list of corners such as `256x0`. A round bed gives
 * none: the square around it would hold prints that the bed does not.
 */
export function bedFromPrintableArea(value: unknown): PrinterBed | undefined {
    if (!Array.isArray(value)) return undefined;
    const corners = value.map((corner) => String(corner).split('x').map(Number));
    if (corners.length < 3 || !corners.every((corner) => corner.length === 2)) return undefined;
    const side = (axis: 0 | 1) => {
        const along = corners.map((corner) => corner[axis]);
        return Math.round((Math.max(...along) - Math.min(...along)) * 10) / 10;
    };
    const [width, depth] = [side(0), side(1)];
    const doubleArea = corners.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = corners[(index + 1) % corners.length];
        return sum + x * nextY - nextX * y;
    }, 0);
    // A circle fills 79% of its square; cut or rounded corners leave far more.
    if (!(Math.abs(doubleArea) / 2 >= 0.9 * width * depth)) return undefined;
    return readPrinterBed({ width, depth });
}

const fits = (width: number, depth: number, bed: PrinterBed) =>
    // Sizes are products of rounded settings, so 256 mm can come out a hair over.
    width <= bed.width + 0.001 && depth <= bed.depth + 0.001;

/** The bed as the print would lie on it: turned by 90° when it fits only that way, or not at all. */
export function placeOnBed(
    width: number,
    depth: number,
    bed: PrinterBed
): { width: number; depth: number; fits: boolean } {
    const turned = { width: bed.depth, depth: bed.width };
    if (!fits(width, depth, bed) && fits(width, depth, turned)) return { ...turned, fits: true };
    return { width: bed.width, depth: bed.depth, fits: fits(width, depth, bed) };
}
