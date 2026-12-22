import type { GrownCanvas, StepDescriptor } from './historySteps.ts';

interface Size {
    width: number;
    height: number;
}

/** Where the opened image lies over the current one, in current image pixels. */
export interface OriginalPlacement extends Size {
    x: number;
    y: number;
}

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
    const at = { x: 0, y: 0, width, height };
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
        }
    }
    const growX = current.width - width;
    const growY = current.height - height;
    if (growX === 0 && growY === 0) return at;
    // A border outside the shape adds the same margin on opposite sides.
    if (bordered && growX >= 0 && growY >= 0)
        return { ...at, x: at.x + growX / 2, y: at.y + growY / 2 };
    const scale = Math.min(current.width / original.width, current.height / original.height);
    return {
        x: (current.width - original.width * scale) / 2,
        y: (current.height - original.height * scale) / 2,
        width: original.width * scale,
        height: original.height * scale,
    };
}
