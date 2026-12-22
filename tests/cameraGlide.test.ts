import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createCameraGlide, readCameraPose } from '../src/lib/cameraGlide.ts';
import {
    currentCameraView,
    framePerspectiveCamera,
    keepCameraOutsideBounds,
    orthographicFromPerspective,
    PREVIEW_CAMERA_UP,
    visibleViewHeight,
} from '../src/lib/cameraProjection.ts';

const model = new THREE.Box3(new THREE.Vector3(-50, -40, 0), new THREE.Vector3(50, 40, 1.28));

/** A camera at `view`, and the pose of the same model seen turned and close by before that. */
function turnedThenFramed(view: 'top' | 'front', ortho: boolean) {
    const target = new THREE.Vector3();
    const perspective = new THREE.PerspectiveCamera(45, 1.5, 0.1, 1000);
    perspective.up.copy(PREVIEW_CAMERA_UP);
    framePerspectiveCamera(perspective, model, target, view);
    const camera = ortho ? orthographicFromPerspective(perspective, target, 1.5) : perspective;
    const before = camera.clone();
    before.position.set(-60, -20, 40);
    before.zoom = ortho ? 3 : 1;
    return { camera, target, from: readCameraPose(before, new THREE.Vector3(5, 5, 0)) };
}

test('a glide starts where the camera was and ends exactly at the framed view', () => {
    for (const ortho of [false, true]) {
        for (const view of ['top', 'front'] as const) {
            const { camera, target, from } = turnedThenFramed(view, ortho);
            const framed = camera.clone();
            const framedTarget = target.clone();
            const show = createCameraGlide(camera, target, from);
            show(0);
            assert.ok(camera.position.distanceTo(new THREE.Vector3(-60, -20, 40)) < 1e-6);
            assert.ok(Math.abs(visibleViewHeight(camera, target) - from.viewHeight) < 1e-6);
            show(1);
            assert.deepEqual(camera.position, framed.position);
            assert.deepEqual(target, framedTarget);
            assert.equal(camera.zoom, framed.zoom);
            assert.deepEqual([camera.near, camera.far], [framed.near, framed.far]);
            assert.equal(currentCameraView(camera, target), view);
        }
    }
});

test('a glide goes around the model, not through it', () => {
    const { camera, target, from } = turnedThenFramed('front', false);
    const show = createCameraGlide(camera, target, from);
    for (let progress = 0; progress < 1; progress += 0.05) {
        show(progress);
        assert.equal(keepCameraOutsideBounds(camera, target, model, 45), false);
    }
});
