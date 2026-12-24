import type { GrownCanvas, StepDescriptor } from './historySteps.ts';
import { IMAGE_TURNS } from './turnImage.ts';

interface Size {
    width: number;
    height: number;
}

/** Where the opened image lies over the current one, in current image pixels. */
export interface OriginalPlacement extends Size {
    x: number;
    y: number;
    /**
     * How the original's axes run on screen after quarter turns and flips, as the first four
     * numbers of a canvas transform; absent when it was never turned.
     */
    axes?: Axes;
}

type Axes = readonly [a: number, b: number, c: number, d: number];

/** What each turn does to a pixel's position, around the middle of the image. */
const TURN_AXES: Record<(typeof IMAGE_TURNS)[number], Axes> = {
    rotateLeft: [0, -1, 1, 0],
    rotateRight: [0, 1, -1, 0],
    flipHorizontal: [-1, 0, 0, 1],
    flipVertical: [1, 0, 0, -1],
};

/**
 * Lines the opened image up with the current one for a before/after view, following the crops,
 * resizes and borders between them. `steps` lists how each later image was made, oldest first;
 * undefined when unknown. A border from a reopened project doesn't say where it grew. When the steps don't explain the current size, the original is centered over it.
 */
export function originalPlacement(
    original: Size,
    current: Size,
    steps: ReadonlyArray<StepDescriptor | GrownCanvas | undefined>
): OriginalPlacement {
    let { width, height } = original;
    const at: OriginalPlacement = { x: 0, y: 0, width, height };
    let bordered = false;
    for (const step of steps) {
        if (step?.kind === 'grown') {
            // An earlier border that doesn't say where it grew.
            if (bordered) {
                at.x += (step.from.width - width) / 2;
                at.y += (step.from.height - height) / 2;
            }
            at.x += step.x;
            at.y += step.y;
            ({ width, height } = step);
            continue;
        }
        if (step?.kind !== 'op') continue;
        const { op } = step;
        if (op.type === 'crop') {
            at.x -= op.x;
            at.y -= op.y;
            ({ width, height } = op);
        } else if (op.type === 'resize') {
            const fx = op.width / width;
            const fy = op.height / height;
            at.x *= fx;
            at.y *= fy;
            at.width *= fx;
            at.height *= fy;
            ({ width, height } = op);
        } else if (op.type === 'border') {
            bordered = true;
        } else {
            const turn = IMAGE_TURNS.find((name) => name === op.type);
            if (!turn) continue;
            const { x, y } = at;
            const right = width - x - at.width;
            const below = height - y - at.height;
            if (turn === 'flipHorizontal') at.x = right;
            else if (turn === 'flipVertical') at.y = below;
            else {
                [at.x, at.y] = turn === 'rotateLeft' ? [y, right] : [below, x];
                [at.width, at.height] = [at.height, at.width];
                [width, height] = [height, width];
            }
            const [a, b, c, d] = at.axes ?? [1, 0, 0, 1];
            const [ta, tb, tc, td] = TURN_AXES[turn];
            at.axes = [ta * a + tc * b, tb * a + td * b, ta * c + tc * d, tb * c + td * d];
        }
    }
    const growX = current.width - width;
    const growY = current.height - height;
    if (growX === 0 && growY === 0) return at;
    // A border outside the shape adds the same margin on opposite sides.
    if (bordered && growX >= 0 && growY >= 0)
        return { ...at, x: at.x + growX / 2, y: at.y + growY / 2 };
    const sideways = !!at.axes && at.axes[0] === 0;
    const shown = sideways ? { width: original.height, height: original.width } : original;
    const scale = Math.min(current.width / shown.width, current.height / shown.height);
    return {
        x: (current.width - shown.width * scale) / 2,
        y: (current.height - shown.height * scale) / 2,
        width: shown.width * scale,
        height: shown.height * scale,
        ...(at.axes ? { axes: at.axes } : {}),
    };
}
