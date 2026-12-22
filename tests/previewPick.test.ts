import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { layerOfSpot, readSpot } from '../src/lib/previewPick.ts';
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
