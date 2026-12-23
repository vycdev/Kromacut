import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createModelPicker, layerOfSpot, readPoint, readSpot } from '../src/lib/previewPick.ts';
import { previewLayerHeights } from '../src/lib/previewLayerRange.ts';

/** The pixel the graphics card draws for a height in a part (see `previewPick.ts`). */
const pixelAt = (height: number, top: number, part: number) => {
    const level = Math.round((height / top) * 65535);
    return [level >> 8, level & 255, part >> 8, part & 255];
};
const part = (baseZ: number, filament?: string) => {
    const mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshStandardMaterial({ color: '#112233' })
    );
    mesh.userData = { baseZ, kromacutPreviewFilamentHex: filament };
    return mesh;
};

test('a spot names its layer and filament from above, from the side and from below', () => {
    const top = 1.4;
    const layers = previewLayerHeights(top, 0.12, 0.2);
    const parts = [part(0, '#ffffff'), part(0.2, '#a08060'), part(0.44)];
    const at = (height: number, number: number) => {
        const spot = readSpot(pixelAt(height, top, number), top, parts);
        assert.ok(spot && Math.abs(spot.height - height) < 1e-4);
        return [layerOfSpot(spot, layers), spot.color];
    };
    // The tops of layers 2 and 3, and the side of layer 3.
    assert.deepEqual(at(0.32, 2), [2, '#a08060']);
    assert.deepEqual(at(0.44, 2), [3, '#a08060']);
    assert.deepEqual(at(0.4, 2), [3, '#a08060']);
    // The underside of the part above layer 1, seen through it.
    assert.deepEqual(at(0.2, 2), [2, '#a08060']);
    assert.deepEqual(at(0, 1), [1, '#ffffff']);
    // Manual mode has no filaments, only colors.
    assert.deepEqual(at(top, 3), [layers.length - 1, '#112233']);
    assert.equal(readSpot([0, 0, 0, 0], top, parts), null);
});

test('a print shown taller is picked as it looks and still gives its true height', async () => {
    const model = new THREE.Group();
    model.add(part(0.2, '#a08060'));
    const scene = new THREE.Scene().add(model);
    const drawn = { scale: 0, top: 0 };
    // Stands in for the graphics card, which would see the side of the part 3.2 mm up.
    const renderer = {
        getClearAlpha: () => 1,
        getClearColor: () => {},
        setClearColor: () => {},
        setRenderTarget: () => {},
        render: () => {
            const material = scene.overrideMaterial as THREE.ShaderMaterial;
            const context = [null, null, null, null, model.children[0], null] as unknown;
            material.onBeforeRender(...(context as Parameters<typeof material.onBeforeRender>));
            drawn.scale = model.scale.z;
            drawn.top = material.uniforms.top.value;
        },
        readRenderTargetPixelsAsync: async (...args: unknown[]) =>
            (args[5] as Uint8Array).set(pixelAt(3.2, drawn.top, 1)),
    } as unknown as THREE.WebGLRenderer;
    const picker = createModelPicker(renderer, scene, model);
    const spot = await picker.pick(new THREE.PerspectiveCamera(), 1.4, 5, {
        x: 10,
        y: 10,
        width: 100,
        height: 100,
    });
    assert.equal(drawn.scale, 5);
    assert.equal(model.scale.z, 1);
    assert.ok(spot && Math.abs(spot.height - 0.64) < 1e-4);
});

test('a point is read back where its pixel was drawn, in both projections', () => {
    const [width, height] = [800, 600];
    const point = new THREE.Vector3(12, -7, 3.2);
    const cameras = [
        new THREE.PerspectiveCamera(50, width / height, 0.5, 5000),
        new THREE.OrthographicCamera(-80, 80, 60, -60, 0.5, 5000),
    ];
    for (const camera of cameras) {
        camera.up.set(0, 0, 1);
        camera.position.set(20, -160, 90);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        const drawn = point.clone().project(camera);
        const x = Math.floor(((drawn.x + 1) / 2) * width);
        const y = Math.floor(((1 - drawn.y) / 2) * height);
        camera.setViewOffset(width, height, x, y, 1, 1);
        const depth = Math.round(((drawn.z + 1) / 2) * 16777215);
        const pixel = [depth >> 16, (depth >> 8) & 255, depth & 255, 255];
        const found = readPoint(pixel, camera);
        // Half a pixel is about 0.15 mm here.
        assert.ok(found && found.distanceTo(point) < 0.3, `${found?.toArray()}`);
        assert.equal(readPoint([0, 0, 0, 0], camera), null);
    }
});
