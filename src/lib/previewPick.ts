import * as THREE from 'three';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';
import { renderStretched } from './reliefScale.ts';

/** The spot of the built model under the pointer. */
export interface ModelSpot {
    /** Height above the bed in mm. */
    height: number;
    /** The underside of its part, which belongs to the layer above it. */
    underside: boolean;
    /** Physical color of the part there, or its preview color where no filament is known. */
    color: string;
}

const STEPS = 65535;

const vertexShader = `
varying float height;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    height = world.z;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
// Red and green hold the height, blue and alpha the part's number.
const fragmentShader = `
uniform float part;
uniform float top;
varying float height;
vec2 split(float value) {
    return vec2(floor(value / 256.0), mod(value, 256.0)) / 255.0;
}
void main() {
    if (part == 0.0) discard;
    float level = floor(clamp(height / top, 0.0, 1.0) * ${STEPS}.0 + 0.5);
    gl_FragColor = vec4(split(level), split(part));
}`;

/** How far a spot's height can be off in a model `top` mm tall. */
const spotTolerance = (top: number) => top / 1e4;

/** The printed layer of a spot, given the top of each layer after the bed at 0. */
export function layerOfSpot(spot: ModelSpot, layerHeights: readonly number[]): number {
    const last = layerHeights.length - 1;
    const height = spot.height - spotTolerance(layerHeights[last]);
    const layer = layerHeights.findIndex((top) => top >= height) + (spot.underside ? 1 : 0);
    return Math.max(1, Math.min(last, layer));
}

/** The pixel of a spot, read back; null for the empty background. */
export function readSpot(
    pixel: ArrayLike<number>,
    top: number,
    parts: readonly THREE.Mesh[]
): ModelSpot | null {
    const part = parts[pixel[2] * 256 + pixel[3] - 1];
    if (!part) return null;
    const { kromacutPreviewFilamentHex: filament, baseZ } = part.userData;
    const { color } = part.material as THREE.MeshStandardMaterial;
    const height = ((pixel[0] * 256 + pixel[1]) / STEPS) * top;
    return {
        height,
        underside: height <= Number(baseZ ?? 0) + spotTolerance(top),
        color: typeof filament === 'string' ? filament : `#${color.getHexString()}`,
    };
}

/**
 * Finds what is under the pointer by drawing just that pixel on the graphics card. A model can have
 * millions of triangles, too many to search for every pointer move.
 */
export function createModelPicker(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    model: THREE.Object3D
) {
    const target = new THREE.WebGLRenderTarget(1, 1);
    const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { part: { value: 0 }, top: { value: 1 } },
        blending: THREE.NoBlending,
    });
    let parts: THREE.Mesh[] = [];
    material.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
        // The clear carrier shows the artwork behind it.
        const clear = object.userData.kromacutExportGroup === FLAT_PAINT_CARRIER_GROUP;
        material.uniforms.part.value = clear ? 0 : parts.push(object as THREE.Mesh);
        material.uniformsNeedUpdate = true;
    };
    const oldClear = new THREE.Color();

    return {
        /**
         * The spot at `x`, `y` in a pane of the given size, or null beside the model. The model is
         * `top` mm tall and shown `reliefScale` times as tall; the spot has its true height.
         */
        async pick(
            paneCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
            top: number,
            reliefScale: number,
            x: number,
            y: number,
            width: number,
            height: number
        ): Promise<ModelSpot | null> {
            const camera = paneCamera.clone();
            camera.setViewOffset(width, height, x, y, 1, 1);
            const others = scene.children.filter(
                (child) => child !== model && child.visible && !(child instanceof THREE.Light)
            );
            const { background } = scene;
            const oldAlpha = renderer.getClearAlpha();
            renderer.getClearColor(oldClear);
            const drawn: THREE.Mesh[] = (parts = []);
            material.uniforms.top.value = top * reliefScale;
            try {
                for (const other of others) other.visible = false;
                scene.background = null;
                scene.overrideMaterial = material;
                renderer.setClearColor(0, 0);
                renderer.setRenderTarget(target);
                renderStretched([model], reliefScale, () => renderer.render(scene, camera));
            } finally {
                renderer.setRenderTarget(null);
                renderer.setClearColor(oldClear, oldAlpha);
                scene.overrideMaterial = null;
                scene.background = background;
                for (const other of others) other.visible = true;
                // A replaced model must not stay in memory until the next pick.
                parts = [];
            }
            const pixel = new Uint8Array(4);
            await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1, pixel);
            return readSpot(pixel, top, drawn);
        },
        dispose() {
            target.dispose();
            material.dispose();
        },
    };
}
