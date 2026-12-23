import type * as THREE from 'three';

/** How many times taller the 3D preview can show the print, so a low relief is easy to see. */
export const RELIEF_SCALES = [1, 3, 5] as const;
export type ReliefScale = (typeof RELIEF_SCALES)[number];

/** The space `model` takes in the preview when its height is shown `scale` times. */
export function stretchBounds(model: THREE.Box3, scale: number): THREE.Box3 {
    const bounds = model.clone();
    bounds.min.z *= scale;
    bounds.max.z *= scale;
    return bounds;
}

/**
 * Runs `render` with `groups` stretched upwards from the bed, and puts them back before anything
 * else can see them: exports, layer cuts and mesh checks always read the true height.
 */
export function renderStretched(
    groups: readonly THREE.Object3D[],
    scale: number,
    render: () => void
): void {
    if (scale === 1) {
        render();
        return;
    }
    for (const group of groups) group.scale.z = scale;
    try {
        render();
    } finally {
        for (const group of groups) {
            group.scale.z = 1;
            group.updateMatrixWorld(true);
        }
    }
}
