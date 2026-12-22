/** A corner between image pixels. */
export interface MeasurePoint {
    x: number;
    y: number;
}

/** Beyond this slope a line counts as level or upright rather than diagonal (tan 67.5°). */
const STEEP = 1 + Math.SQRT2;

/** The end of a line from `start`, turned to the nearest level, upright or 45° direction. */
export function straightEnd(start: MeasurePoint, end: MeasurePoint): MeasurePoint {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.abs(dx) > STEEP * Math.abs(dy)) return { x: end.x, y: start.y };
    if (Math.abs(dy) > STEEP * Math.abs(dx)) return { x: start.x, y: end.y };
    // The shorter side, so the end stays inside the image.
    const side = Math.min(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx) * side, y: start.y + Math.sign(dy) * side };
}
