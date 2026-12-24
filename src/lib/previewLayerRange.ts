import * as THREE from 'three';
import { printableFirstLayerHeight, snapToPrintableGrid } from './colorSliceHeight.ts';

const HEIGHT_EPSILON = 1e-6;
interface ClippedGeometry {
    original: THREE.BufferAttribute;
    preview?: THREE.BufferAttribute;
    min: number;
    max: number;
}
const clippedGeometries = new WeakMap<THREE.BufferGeometry, ClippedGeometry>();

/** Physical boundaries, including the thicker first layer and the exact model top. */
export function previewLayerHeights(total: number, layerHeight: number, firstLayerHeight: number) {
    if (total <= 0 || layerHeight <= 0) return [0];
    const heights = [0];
    const first = printableFirstLayerHeight(layerHeight, firstLayerHeight);
    // Relief bounds use Float32 vertices. Their rounding error grows with height;
    // don't count that error as a separate layer at the top of taller models.
    const topEpsilon = Math.max(HEIGHT_EPSILON, total * 2 ** -24);
    for (let i = 0; first + i * layerHeight < total - topEpsilon; i++) {
        heights.push(first + i * layerHeight);
    }
    heights.push(total);
    return heights;
}

/**
 * Snap a layer-range slider value to a layer boundary of the preview: 0, the first layer
 * `firstLayerHeight` (already the printable first layer) or a regular layer above it, within
 * `[0, total]`. Values are not rounded to 8 decimals so they compare equal to the raw grid.
 */
export function snapPreviewRangeHeight(
    value: number,
    total: number,
    layerHeight: number,
    firstLayerHeight: number
): number {
    const bounded = Math.max(0, Math.min(total, value));
    if (layerHeight <= 0) return bounded;

    const first = Math.max(0, firstLayerHeight || 0);
    if (first > 0) {
        if (bounded <= first / 2) return 0;
        if (bounded <= first + layerHeight / 2) return first;
    }
    return snapToPrintableGrid(bounded, layerHeight, first, {
        min: 0,
        max: total,
        roundTo8Decimals: false,
    });
}

/** Wireframe edges must be built from the full slab, even while it is cut. */
export function previewSourcePosition(geometry: THREE.BufferGeometry) {
    return clippedGeometries.get(geometry)?.original ?? geometry.getAttribute('position');
}

function clipSlabGeometry(geometry: THREE.BufferGeometry, min: number, max: number) {
    let state = clippedGeometries.get(geometry);
    if (!state) {
        const position = geometry.getAttribute('position');
        if (!(position instanceof THREE.BufferAttribute)) return;
        const original = new THREE.BufferAttribute(
            position.array,
            position.itemSize,
            position.normalized
        );
        state = { original, min: -Infinity, max: Infinity };
        clippedGeometries.set(geometry, state);
    }
    if (state.min === min && state.max === max) return;
    state.min = min;
    state.max = max;
    // Detach the render array from export positions once, retaining the same
    // BufferAttribute/GPU buffer when cutting and restoring the preview.
    if (!state.preview) {
        state.preview = geometry.getAttribute('position') as THREE.BufferAttribute;
        state.preview.array = state.original.array.slice();
    }
    if (min === -Infinity && max === Infinity) {
        state.preview.copyArray(state.original.array);
    } else {
        // Slabs and relief layers are extrusions: moving both caps to the cut boundaries
        // preserves a closed solid without changing the source for export.
        for (let i = 0; i < state.original.count; i++) {
            state.preview.setZ(i, Math.max(min, Math.min(max, state.original.getZ(i))));
        }
    }
    state.preview.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
}

/** Keep scene-only wireframe edges at the same cut as their source slab. */
export function syncPreviewGeometryRange(
    source: THREE.BufferGeometry,
    target: THREE.BufferGeometry
) {
    const range = clippedGeometries.get(source);
    clipSlabGeometry(target, range?.min ?? -Infinity, range?.max ?? Infinity);
}

export function applyPreviewLayerRange(root: THREE.Object3D, low: number, high: number) {
    const min = Math.min(low, high);
    const max = Math.max(low, high);
    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || child.userData.baseZ === undefined) return;
        const base = Number(child.userData.baseZ);
        const top = Number(child.userData.topZ ?? base);
        child.visible = Math.min(top, max) - Math.max(base, min) > HEIGHT_EPSILON;
        // A hidden part is cut once it shows again; cutting it now would slow playback.
        if (!child.visible) return;
        // A relief color can span several printed layers, so it is cut like the slabs are.
        const scale = child.userData.kromacutFlatPaintHeightScale ?? 1;
        const cutBottom = min > base + HEIGHT_EPSILON;
        const cutTop = max < top - HEIGHT_EPSILON;
        clipSlabGeometry(
            child.geometry,
            cutBottom ? min * scale : -Infinity,
            cutTop ? max * scale : Infinity
        );
    });
}
