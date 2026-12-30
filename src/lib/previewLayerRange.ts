import * as THREE from 'three';
import { printableFirstLayerHeight, snapToPrintableGrid } from './colorSliceHeight.ts';

const HEIGHT_EPSILON = 1e-6;
/** The cut of a part that shows whole, far beyond any model. Shaders may not know infinity. */
const UNCUT = new THREE.Vector2(-1e9, 1e9);
interface LayerCut {
    /** Lowest and highest height shown, as the shader reads it. */
    range: THREE.Vector2;
    /** The bounds of the whole part. */
    whole: THREE.Box3;
}
const layerCuts = new WeakMap<THREE.BufferGeometry, LayerCut>();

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

/**
 * Lets the layer range cut what `material` draws. Every material of the model needs this, so it
 * looks the same in each view and under the pointer.
 *
 * Slabs and relief layers are extrusions: moving both caps to the cut boundaries preserves a
 * closed solid. The graphics card moves them, because a large part has millions of vertices and
 * playback cuts dozens of parts at every step.
 */
export function cutWithLayers<T extends THREE.Material>(material: T): T {
    const uniform = { value: UNCUT };
    material.onBeforeCompile = (shader) => {
        shader.uniforms.layerCut = uniform;
        shader.vertexShader =
            'uniform vec2 layerCut;\n' +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\n' +
                    'transformed.z = clamp(transformed.z, layerCut.x, layerCut.y);'
            );
    };
    material.customProgramCacheKey = () => 'layerCut';
    material.onBeforeRender = (_renderer, _scene, _camera, geometry) => {
        uniform.value = layerCuts.get(geometry)?.range ?? UNCUT;
    };
    return material;
}

/** Cuts a part in the preview only: its vertices stay as built, for exports and wireframes. */
function cutGeometry(geometry: THREE.BufferGeometry, { x: min, y: max }: THREE.Vector2) {
    let cut = layerCuts.get(geometry);
    if (!cut) {
        if (min === UNCUT.x && max === UNCUT.y) return;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        cut = { range: UNCUT.clone(), whole: geometry.boundingBox!.clone() };
        layerCuts.set(geometry, cut);
    }
    if (cut.range.x === min && cut.range.y === max) return;
    cut.range.set(min, max);
    // The renderer sorts parts by the middle of what they show.
    const shown = cut.whole.clone();
    shown.min.z = Math.max(min, Math.min(max, shown.min.z));
    shown.max.z = Math.max(min, Math.min(max, shown.max.z));
    geometry.boundingBox = shown;
    geometry.boundingSphere = shown.getBoundingSphere(new THREE.Sphere());
}

/** Keep scene-only wireframe edges at the same cut as their source slab. */
export function syncPreviewGeometryRange(
    source: THREE.BufferGeometry,
    target: THREE.BufferGeometry
) {
    cutGeometry(target, layerCuts.get(source)?.range ?? UNCUT);
}

export function applyPreviewLayerRange(root: THREE.Object3D, low: number, high: number) {
    const min = Math.min(low, high);
    const max = Math.max(low, high);
    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || child.userData.baseZ === undefined) return;
        const base = Number(child.userData.baseZ);
        const top = Number(child.userData.topZ ?? base);
        child.visible = Math.min(top, max) - Math.max(base, min) > HEIGHT_EPSILON;
        if (!child.visible) return;
        // A relief color can span several printed layers, so it is cut like the slabs are.
        const scale = child.userData.kromacutFlatPaintHeightScale ?? 1;
        const cutBottom = min > base + HEIGHT_EPSILON;
        const cutTop = max < top - HEIGHT_EPSILON;
        cutGeometry(
            child.geometry,
            // Rounded like the vertices are.
            new THREE.Vector2(
                cutBottom ? Math.fround(min * scale) : UNCUT.x,
                cutTop ? Math.fround(max * scale) : UNCUT.y
            )
        );
    });
}
