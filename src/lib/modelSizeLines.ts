import * as THREE from 'three';

/** Screen rectangle in pixels of the 3D pane. */
export interface ScreenRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** A dimension line in pane pixels, with its label centered on it. */
export interface SizeLine {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    /** Rotation in degrees that keeps the label along the line and upright. */
    angle: number;
}

interface LabelSize {
    width: number;
    height: number;
}

/** Gap in pixels between the print and its dimension lines. */
const LINE_GAP = 16;
/** Shortest piece of line that must show on each side of a label. */
const MIN_LINE_END = 12;
const PANE_MARGIN = 4;

function labelRect(line: SizeLine, label: LabelSize): ScreenRect {
    const angle = THREE.MathUtils.degToRad(line.angle);
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const halfWidth = (label.width * cos + label.height * sin) / 2;
    const halfHeight = (label.width * sin + label.height * cos) / 2;
    const x = (line.x1 + line.x2) / 2;
    const y = (line.y1 + line.y2) / 2;
    return {
        left: x - halfWidth,
        top: y - halfHeight,
        right: x + halfWidth,
        bottom: y + halfHeight,
    };
}

const overlaps = (a: ScreenRect, b: ScreenRect) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where the width (along X) and depth (along Y) of `model` are written beside its edges on the bed,
 * as the camera sees them. Each line runs along the edge nearer the camera, outside the outline of
 * the print, so the print never covers it. It moves to the opposite edge when its label would not
 * fit there, and is null when it fits at neither: the edge looks too short for the label, or the
 * label would leave the pane or lie under one of `covered`.
 */
export function modelSizeLines(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    model: THREE.Box3,
    pane: { width: number; height: number },
    labels: { width: LabelSize; depth: LabelSize },
    covered: readonly ScreenRect[] = []
): { width: SizeLine | null; depth: SizeLine | null } {
    const viewPoint = new THREE.Vector3();
    const toScreen = (x: number, y: number, z: number): THREE.Vector2 | null => {
        viewPoint.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        if (viewPoint.z > -camera.near) return null;
        viewPoint.applyMatrix4(camera.projectionMatrix);
        return new THREE.Vector2(
            ((viewPoint.x + 1) / 2) * pane.width,
            ((1 - viewPoint.y) / 2) * pane.height
        );
    };
    const { min, max } = model;
    const corners: THREE.Vector2[] = [];
    for (const x of [min.x, max.x])
        for (const y of [min.y, max.y])
            for (const z of [min.z, max.z]) {
                const corner = toScreen(x, y, z);
                // The camera is so close that part of the print is behind it.
                if (!corner) return { width: null, depth: null };
                corners.push(corner);
            }
    const middle = corners
        .reduce((sum, corner) => sum.add(corner), new THREE.Vector2())
        .divideScalar(corners.length);

    const lineBeside = (from: [number, number], to: [number, number]): SizeLine | null => {
        const a = toScreen(from[0], from[1], min.z);
        const b = toScreen(to[0], to[1], min.z);
        if (!a || !b) return null;
        const along = b.clone().sub(a);
        const length = along.length();
        if (length < 1) return null;
        const outward = new THREE.Vector2(-along.y, along.x).divideScalar(length);
        if (outward.dot(a.clone().sub(middle)) < 0) outward.negate();
        // The outermost corner clears the top of a thick print as well as its foot.
        const reach = Math.max(...corners.map((corner) => outward.dot(corner.clone().sub(a))));
        outward.multiplyScalar(reach + LINE_GAP);
        a.add(outward);
        b.add(outward);
        let angle = THREE.MathUtils.radToDeg(Math.atan2(along.y, along.x));
        if (angle > 90) angle -= 180;
        else if (angle <= -90) angle += 180;
        return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, angle };
    };
    const fits = (line: SizeLine, label: LabelSize) => {
        if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < label.width + 2 * MIN_LINE_END) {
            return false;
        }
        const rect = labelRect(line, label);
        return (
            rect.left >= PANE_MARGIN &&
            rect.top >= PANE_MARGIN &&
            rect.right <= pane.width - PANE_MARGIN &&
            rect.bottom <= pane.height - PANE_MARGIN &&
            !covered.some((other) => overlaps(rect, other))
        );
    };
    const firstFitting = (lines: Array<SizeLine | null>, label: LabelSize) =>
        lines.find((line) => line !== null && fits(line, label)) ?? null;

    // Front and right unless the camera is clearly on the other side.
    const center = model.getCenter(new THREE.Vector3());
    const slack = 0.001 * Math.max(max.x - min.x, max.y - min.y);
    const toward = camera.position.clone().sub(center);
    const front = lineBeside([min.x, min.y], [max.x, min.y]);
    const back = lineBeside([min.x, max.y], [max.x, max.y]);
    const right = lineBeside([max.x, min.y], [max.x, max.y]);
    const left = lineBeside([min.x, min.y], [min.x, max.y]);
    return {
        width: firstFitting(toward.y > slack ? [back, front] : [front, back], labels.width),
        depth: firstFitting(toward.x < -slack ? [left, right] : [right, left], labels.depth),
    };
}
