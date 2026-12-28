import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { modelPartMesh } from '../src/lib/modelPartMesh.ts';
import {
    applyPreviewLayerRange,
    cutWithLayers,
    previewLayerHeights,
} from '../src/lib/previewLayerRange.ts';
import { createModelPicker } from '../src/lib/previewPick.ts';
import {
    applyPreviewRenderMode,
    createPreviewMaterialBaselines,
} from '../src/lib/previewRenderMode.ts';
import {
    rebuildPreviewWireframeOverlay,
    syncPreviewWireframeOverlayVisibility,
} from '../src/lib/previewWireframe.ts';
import { seededRandom } from './helpers/randomShapes.ts';
import { export3mfArchive } from './helpers/archive3mf.ts';

function slab(base = 0, top = 1.6) {
    const geometry = new THREE.BoxGeometry(1, 1, top - base).translate(0, 0, (top + base) / 2);
    const original = geometry.getAttribute('position').array.slice();
    geometry.userData.kromacutExportGeometry = {
        positions: geometry.getAttribute('position').array,
        indices: geometry.index!.array,
    };
    const mesh = new THREE.Mesh(geometry, cutWithLayers(new THREE.MeshBasicMaterial()));
    Object.assign(mesh.userData, { baseZ: base, topZ: top, kromacutFlatPaintHeightScale: 1 });
    return { mesh, original };
}

type Drawable = THREE.Mesh | THREE.LineSegments;

/** The z range the graphics card keeps, as `material` hands it to its shader for `object`. */
function shaderCut(object: Drawable, material = object.material as THREE.Material) {
    const isCustom = material instanceof THREE.ShaderMaterial;
    const { vertexShader } = isCustom ? material : THREE.ShaderLib.standard;
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader };
    type Compile = Parameters<THREE.Material['onBeforeCompile']>;
    material.onBeforeCompile(shader as Compile[0], null as unknown as Compile[1]);
    const context = [null, null, null, object.geometry, object, null] as unknown;
    material.onBeforeRender(...(context as Parameters<THREE.Material['onBeforeRender']>));
    assert.match(shader.vertexShader, /uniform vec2 layerCut;/);
    assert.match(
        shader.vertexShader,
        /#include <begin_vertex>\s*transformed\.z = clamp\(transformed\.z, layerCut\.x, layerCut\.y\);/
    );
    const { x, y } = shader.uniforms.layerCut.value as THREE.Vector2;
    return [x, y];
}

/** The heights the graphics card draws; it works with 32-bit floats, like the vertices. */
function drawnHeights(object: Drawable) {
    const [min, max] = shaderCut(object).map(Math.fround);
    const position = object.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) =>
        Math.min(Math.max(position.getZ(i), min), max)
    );
}

function zBounds(object: Drawable) {
    const heights = drawnHeights(object);
    return [Math.min(...heights), Math.max(...heights)];
}

test('physical slider boundaries include a thick first layer, exact top, and no float sliver', () => {
    assert.equal(previewLayerHeights(1.6, 0.08, 0.16).length - 1, 19);
    assert.equal(previewLayerHeights(1.68, 0.08, 0.16).length - 1, 20);
    assert.deepEqual(
        previewLayerHeights(0.310000002, 0.08, 0.15).map((h) => Number(h.toFixed(8))),
        [0, 0.15, 0.23, 0.31]
    );
});

test('Float32 relief model tops do not add a phantom physical layer', () => {
    for (const layers of [268, 269, 536, 1068]) {
        const top = 0.2 + (layers - 1) * 0.12;
        // Relief model bounds come from the mesher's Float32 vertex positions.
        const total = Math.fround(top);
        const heights = previewLayerHeights(total, 0.12, 0.2);
        assert.equal(heights.length - 1, layers);
        assert.equal(heights.at(-1), total, 'retain the exact model top');
        assert.ok(Math.abs(heights.at(-2)! - (top - 0.12)) < 1e-6);
    }
    // An actual partial top layer must still be reachable.
    assert.equal(previewLayerHeights(Math.fround(32.3), 0.12, 0.2).length - 1, 269);
});

test('each layer cutoff trims merged Flat Paint slabs while preserving complete export positions', () => {
    const { mesh, original } = slab();
    for (const height of previewLayerHeights(1.6, 0.08, 0.16).slice(1).reverse()) {
        applyPreviewLayerRange(mesh, 0, height);
        assert.equal(mesh.visible, true);
        assert.ok(Math.abs(zBounds(mesh)[1] - height) < 1e-6);
        assert.deepEqual(mesh.geometry.userData.kromacutExportGeometry.positions, original);
    }
    applyPreviewLayerRange(mesh, 0.32, 0.48);
    assert.ok(zBounds(mesh).every((z, i) => Math.abs(z - [0.32, 0.48][i]) < 1e-6));
    applyPreviewLayerRange(mesh, 0.32, 0.32);
    assert.equal(mesh.visible, false);
    applyPreviewLayerRange(mesh, 0, 1.6);
    assert.equal(mesh.visible, true);
    assert.deepEqual(mesh.geometry.getAttribute('position').array, original);
});

test('a cutoff hides face slabs exactly at the boundary and leaves ordinary mesh geometry alone', () => {
    const { mesh, original } = slab(0.72, 0.8);
    applyPreviewLayerRange(mesh, 0, 0.7200000000000001);
    assert.equal(mesh.visible, false);
    delete mesh.userData.kromacutFlatPaintHeightScale;
    const ordinary = slab().mesh;
    delete ordinary.userData.kromacutFlatPaintHeightScale;
    const positions = ordinary.geometry.getAttribute('position');
    applyPreviewLayerRange(ordinary, 0, 0.4);
    assert.equal(ordinary.geometry.getAttribute('position'), positions);
    assert.deepEqual(mesh.geometry.userData.kromacutExportGeometry.positions, original);
});

test('wireframe built during a cut follows both slider handles and restores the full slab', async () => {
    const { mesh } = slab();
    const overlay = new THREE.Group();
    applyPreviewLayerRange(mesh, 0.32, 0.48);
    await rebuildPreviewWireframeOverlay(mesh, overlay);
    const lines = overlay.children[0] as THREE.LineSegments;
    assert.ok(zBounds(lines).every((z, i) => Math.abs(z - [0.32, 0.48][i]) < 1e-6));
    applyPreviewLayerRange(mesh, 0, 1.6);
    syncPreviewWireframeOverlayVisibility(overlay);
    assert.deepEqual(zBounds(lines), zBounds(mesh));
    applyPreviewLayerRange(mesh, 0, 0);
    syncPreviewWireframeOverlayVisibility(overlay);
    assert.equal(overlay.children[0].visible, false);
});

test('3MF includes the complete slab even when the slider cuts or hides it', async () => {
    const { mesh } = slab();
    const readMesh = async () =>
        (await export3mfArchive(mesh)).modelXml.match(/<mesh>[\s\S]*?<\/mesh>/g);
    const complete = await readMesh();
    applyPreviewLayerRange(mesh, 0.32, 0.48);
    assert.deepEqual(await readMesh(), complete);
    applyPreviewLayerRange(mesh, 0, 0);
    assert.deepEqual(await readMesh(), complete);
});

test('a relief color that spans several layers grows one layer at a time', () => {
    const { mesh, original } = slab(0.2, 0.68);
    delete mesh.userData.kromacutFlatPaintHeightScale;
    for (const height of [0.32, 0.44, 0.56, 0.68]) {
        applyPreviewLayerRange(mesh, 0, height);
        assert.equal(mesh.visible, true);
        assert.ok(Math.abs(zBounds(mesh)[1] - height) < 1e-6, `cut at ${height}`);
        assert.deepEqual(mesh.geometry.userData.kromacutExportGeometry.positions, original);
    }
    applyPreviewLayerRange(mesh, 0, 0.2);
    assert.equal(mesh.visible, false);
});

test('the shaders the preview uses place their vertices where the cut can reach them', () => {
    // MeshStandardMaterial uses the first; MeshBasicMaterial and LineBasicMaterial the second.
    for (const { vertexShader } of [THREE.ShaderLib.standard, THREE.ShaderLib.basic]) {
        assert.equal(vertexShader.split('#include <begin_vertex>').length, 2);
    }
});

test('every way to draw the model shows the same cut', async () => {
    const built = slab(0, 2);
    const positions = new Float32Array(built.original);
    const indices = new Uint32Array(built.mesh.geometry.index!.array);
    const mesh = modelPartMesh({
        positions,
        indices,
        userData: { baseZ: 0, topZ: 2 },
        material: { color: '#a08060', roughness: 1 },
    });
    const model = new THREE.Group().add(mesh);
    const overlay = new THREE.Group();
    await rebuildPreviewWireframeOverlay(model, overlay);
    const lines = overlay.children[0] as THREE.LineSegments;

    let picked: number[] | null = null;
    const scene = new THREE.Scene().add(model);
    const renderer = {
        getClearAlpha: () => 1,
        getClearColor: () => {},
        setClearColor: () => {},
        setRenderTarget: () => {},
        render: () => {
            picked = shaderCut(mesh, scene.overrideMaterial!);
        },
        readRenderTargetPixelsAsync: async () => {},
    } as unknown as THREE.WebGLRenderer;
    const picker = createModelPicker(renderer, scene, model);
    const baselines = createPreviewMaterialBaselines();

    for (const [low, high] of [
        [0, 1],
        [0.5, 2],
        [0.5, 1],
        [0, 2],
    ]) {
        applyPreviewLayerRange(model, low, high);
        syncPreviewWireframeOverlayVisibility(overlay);
        const expected = [low, high];
        for (const mode of ['shaded', 'color-accurate', 'transparent', 'wireframe'] as const) {
            applyPreviewRenderMode(model, mode, baselines);
            assert.deepEqual(zBounds(mesh), expected, mode);
        }
        assert.deepEqual(zBounds(lines), expected, 'wireframe lines');
        const place = { x: 1, y: 1, width: 10, height: 10 };
        await picker.pick(new THREE.PerspectiveCamera(), 2, 1, place);
        assert.deepEqual(picked, shaderCut(mesh), 'the pointer');
    }
});

test('moving the cut never reads, copies or uploads the vertices again', () => {
    const { mesh } = slab();
    const { geometry } = mesh;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const { array, version } = position;
    // The build measures the model for its size.
    new THREE.Box3().setFromObject(mesh);
    let reads = 0;
    Object.defineProperty(geometry.attributes, 'position', {
        get: () => {
            reads++;
            return position;
        },
    });
    for (const height of previewLayerHeights(1.6, 0.08, 0.16).slice(1)) {
        applyPreviewLayerRange(mesh, 0, height);
        applyPreviewLayerRange(mesh, height / 2, height);
    }
    applyPreviewLayerRange(mesh, 0, 1.6);
    assert.equal(reads, 0);
    assert.equal(position.array, array);
    assert.equal(position.version, version);
});

test('any cut matches moving every vertex and measuring the part again', () => {
    const { next: random } = seededRandom(7);
    const pick = (limit: number) => random() * limit;
    for (let round = 0; round < 200; round++) {
        const base = pick(2);
        const top = base + 0.05 + pick(3);
        const { mesh } = slab(base, top);
        const scale = round % 2 ? 1 : 0.5 + random();
        mesh.userData.kromacutFlatPaintHeightScale = scale;
        mesh.geometry.scale(1, 1, scale);
        for (let step = 0; step < 6; step++) {
            const [low, high] = step === 5 ? [0, 10] : [pick(top), pick(top + 1)];
            applyPreviewLayerRange(mesh, low, high);
            const [min, max] = [Math.min(low, high), Math.max(low, high)];
            assert.equal(mesh.visible, Math.min(top, max) - Math.max(base, min) > 1e-6);
            if (!mesh.visible) continue;

            const moved = mesh.geometry.clone();
            const position = moved.getAttribute('position');
            for (let i = 0; i < position.count; i++) {
                let z = position.getZ(i);
                if (max < top - 1e-6) z = Math.min(max * scale, z);
                if (min > base + 1e-6) z = Math.max(min * scale, z);
                position.setZ(i, z);
            }
            assert.deepEqual(
                drawnHeights(mesh),
                Array.from({ length: position.count }, (_, i) => position.getZ(i))
            );
            // The renderer skips parts out of view and sorts them with these.
            moved.computeBoundingBox();
            moved.computeBoundingSphere();
            const { boundingBox, boundingSphere } = mesh.geometry;
            if (!boundingBox || !boundingSphere) continue; // Never cut.
            assert.deepEqual(boundingBox, moved.boundingBox);
            assert.deepEqual(boundingSphere.center, moved.boundingSphere!.center);
            assert.ok(boundingSphere.radius >= moved.boundingSphere!.radius - 1e-9);
        }
    }
});
