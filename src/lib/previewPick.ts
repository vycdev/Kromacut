import * as THREE from 'three';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';
import { cutWithLayers } from './previewLayerRange.ts';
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
const DEPTH_STEPS = 16777215;

const vertexShader = `
varying float height;
void main() {
    #include <begin_vertex>
    vec4 world = modelMatrix * vec4(transformed, 1.0);
    height = world.z;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;
// For a spot, red and green hold the height, blue and alpha the part's number. For a point, the
// colors hold the depth.
const fragmentShader = `
uniform bool point;
uniform float part;
uniform float top;
varying float height;
vec2 split(float value) {
    return vec2(floor(value / 256.0), mod(value, 256.0)) / 255.0;
}
void main() {
    if (point) {
        float depth = floor(gl_FragCoord.z * ${DEPTH_STEPS}.0 + 0.5);
        gl_FragColor = vec4(floor(depth / 65536.0) / 255.0, split(mod(depth, 65536.0)), 1.0);
        return;
    }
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

/** The point of the pixel `camera` shows, read back in the space it was drawn in; null beside it. */
export function readPoint(pixel: ArrayLike<number>, camera: THREE.Camera): THREE.Vector3 | null {
    if (!pixel[3]) return null;
    const depth = (pixel[0] * 65536 + pixel[1] * 256 + pixel[2]) / DEPTH_STEPS;
    return new THREE.Vector3(0, 0, depth * 2 - 1).unproject(camera);
}

/** A place in a pane of the given size. */
export interface PanePlace {
    x: number;
    y: number;
    width: number;
    height: number;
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
    const material = cutWithLayers(
        new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: { point: { value: false }, part: { value: 0 }, top: { value: 1 } },
            blending: THREE.NoBlending,
        })
    );
    let parts: THREE.Mesh[] = [];
    const cutPart = material.onBeforeRender;
    material.onBeforeRender = (...drawn) => {
        cutPart(...drawn);
        const object = drawn[4];
        // The clear carrier shows the artwork behind it.
        const clear = object.userData.kromacutExportGroup === FLAT_PAINT_CARRIER_GROUP;
        material.uniforms.part.value = clear ? 0 : parts.push(object as THREE.Mesh);
        material.uniformsNeedUpdate = true;
    };
    const oldClear = new THREE.Color();

    /** Draws the one pixel at `place` and reads it back with the camera and parts it came from. */
    const draw = async (
        paneCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
        reliefScale: number,
        { x, y, width, height }: PanePlace
    ) => {
        const camera = paneCamera.clone();
        // The pixel's middle is what gets drawn.
        camera.setViewOffset(width, height, x - 0.5, y - 0.5, 1, 1);
        const others = scene.children.filter(
            (child) => child !== model && child.visible && !(child instanceof THREE.Light)
        );
        const { background } = scene;
        const oldAlpha = renderer.getClearAlpha();
        renderer.getClearColor(oldClear);
        const meshes: THREE.Mesh[] = (parts = []);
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
        const drawn = { camera, parts: meshes, pixel: new Uint8Array(4) };
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1, drawn.pixel);
        return drawn;
    };

    return {
        /**
         * The spot at `place`, or null beside the model. The model is `top` mm tall and shown
         * `reliefScale` times as tall; the spot has its true height.
         */
        async pick(
            camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
            top: number,
            reliefScale: number,
            place: PanePlace
        ): Promise<ModelSpot | null> {
            material.uniforms.point.value = false;
            material.uniforms.top.value = top * reliefScale;
            const drawn = await draw(camera, reliefScale, place);
            return readSpot(drawn.pixel, top, drawn.parts);
        },
        /** The point of the model at `place`, as tall as it is shown, or null beside the model. */
        async pickPoint(
            camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
            reliefScale: number,
            place: PanePlace
        ): Promise<THREE.Vector3 | null> {
            material.uniforms.point.value = true;
            const drawn = await draw(camera, reliefScale, place);
            return readPoint(drawn.pixel, drawn.camera);
        },
        dispose() {
            target.dispose();
            material.dispose();
        },
    };
}
