import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
    DEFAULT_PREVIEW_LIGHT,
    getPreviewLight,
    previewLightAngles,
    previewLightDirection,
    resetPreviewLight,
    setPreviewLight,
} from '../src/lib/previewLight.ts';
import { castModelShadows } from '../src/lib/previewShadow.ts';

test('the light starts where it always stood', () => {
    assert.equal(getPreviewLight(), DEFAULT_PREVIEW_LIGHT);
    assert.deepEqual(previewLightDirection(DEFAULT_PREVIEW_LIGHT), [2, 3, 2]);
    // Its spot on the ball stands for that same direction.
    const length = Math.hypot(2, 3, 2);
    previewLightDirection({ ...DEFAULT_PREVIEW_LIGHT }).forEach((part, axis) =>
        assert.ok(Math.abs(part - [2, 3, 2][axis] / length) < 1e-12)
    );
});

test('the light follows its spot and never drops below the bed', () => {
    setPreviewLight(0, 0);
    assert.deepEqual(previewLightAngles(getPreviewLight()), { height: 90, turn: 0 });
    setPreviewLight(-5, 0);
    assert.deepEqual(getPreviewLight(), { x: -1, y: 0 });
    const [x, y, z] = previewLightDirection(getPreviewLight());
    assert.ok(x < -0.9 && Math.abs(y) < 1e-12 && z > 0.1);
    resetPreviewLight();
    assert.equal(getPreviewLight(), DEFAULT_PREVIEW_LIGHT);
});

test('the shadows cover the whole model from any side', () => {
    const model = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 40, 2));
    const light = new THREE.DirectionalLight();
    for (const spot of [
        { x: 0, y: 0 },
        { x: -1, y: 0 },
        { x: 0.5, y: -0.6 },
    ]) {
        const direction = new THREE.Vector3(...previewLightDirection(spot));
        castModelShadows(light, direction, model, 2048);
        const toward = light.position.clone().sub(light.target.position).normalize();
        assert.ok(toward.distanceTo(direction) < 1e-9);
        const seen = model
            .clone()
            .applyMatrix4(light.shadow.camera.matrixWorldInverse)
            .applyMatrix4(light.shadow.camera.projectionMatrix);
        for (const edge of [...seen.min.toArray(), ...seen.max.toArray()])
            assert.ok(Math.abs(edge) <= 1 + 1e-9);
    }
});
