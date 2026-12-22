import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { framePerspectiveCamera, PREVIEW_CAMERA_UP } from '../src/lib/cameraProjection.ts';
import { modelSizeLines, type SizeLine } from '../src/lib/modelSizeLines.ts';

const PANE = { width: 1000, height: 800 };
const LABELS = { width: { width: 60, height: 18 }, depth: { width: 60, height: 18 } };
const MODEL = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 80, 3));

function framedCamera() {
    const camera = new THREE.PerspectiveCamera(45, PANE.width / PANE.height, 0.1, 1000);
    camera.up.copy(PREVIEW_CAMERA_UP);
    const target = new THREE.Vector3();
    framePerspectiveCamera(camera, MODEL, target);
    camera.updateMatrixWorld();
    return { camera, target };
}

function outline(camera: THREE.Camera) {
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const point = new THREE.Vector3(
            i & 1 ? MODEL.max.x : MODEL.min.x,
            i & 2 ? MODEL.max.y : MODEL.min.y,
            i & 4 ? MODEL.max.z : MODEL.min.z
        ).project(camera);
        return { x: ((point.x + 1) / 2) * PANE.width, y: ((1 - point.y) / 2) * PANE.height };
    });
}

/** All of the print lies on one side of the line, at least the gap away from it. */
function assertBeside(line: SizeLine, camera: THREE.Camera, label: string) {
    const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
    const distances = outline(camera).map(
        ({ x, y }) =>
            ((line.x2 - line.x1) * (y - line.y1) - (line.y2 - line.y1) * (x - line.x1)) / length
    );
    const side = Math.sign(distances[0]);
    for (const distance of distances) assert.ok(distance * side > 15.9, label);
}

test('sizes run beside the front and right edges in the first view', () => {
    const { camera } = framedCamera();
    const { width, depth } = modelSizeLines(camera, MODEL, PANE, LABELS);
    assert.ok(width && depth);
    const corners = outline(camera);
    assert.ok(width.y1 > Math.max(...corners.map(({ y }) => y)), 'width is below the print');
    assert.ok(Math.abs(width.angle) < 1e-6, 'width is level');
    assert.ok((depth.x1 + depth.x2) / 2 > PANE.width / 2, 'depth is on the right');
});

test('sizes stay outside the print and upright from every side', () => {
    const { camera, target } = framedCamera();
    const start = camera.position.clone().sub(target);
    let shown = 0;
    for (let degrees = 0; degrees < 360; degrees += 15) {
        camera.position
            .copy(start)
            .applyAxisAngle(PREVIEW_CAMERA_UP, THREE.MathUtils.degToRad(degrees))
            .multiplyScalar(1.3)
            .add(target);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const lines = modelSizeLines(camera, MODEL, PANE, LABELS);
        for (const line of [lines.width, lines.depth]) {
            if (!line) continue;
            shown++;
            assertBeside(line, camera, `${degrees} degrees`);
            assert.ok(line.angle > -90 && line.angle <= 90, 'text is never upside down');
        }
    }
    assert.equal(shown, 48);
});

test('a covered label moves to the opposite edge, and hides when neither edge is free', () => {
    const { camera } = framedCamera();
    const bottom = { left: 0, top: 650, right: PANE.width, bottom: PANE.height };
    const moved = modelSizeLines(camera, MODEL, PANE, LABELS, [bottom]).width;
    assert.ok(moved && moved.y1 < 400, 'width moves behind the print');
    const everywhere = { left: 0, top: 0, right: PANE.width, bottom: PANE.height };
    assert.deepEqual(modelSizeLines(camera, MODEL, PANE, LABELS, [everywhere]), {
        width: null,
        depth: null,
    });
});

test('an edge that looks too short, or a print around the camera, has no label', () => {
    const { camera, target } = framedCamera();
    camera.position.sub(target).multiplyScalar(20).add(target);
    camera.updateMatrixWorld();
    assert.deepEqual(modelSizeLines(camera, MODEL, PANE, LABELS), { width: null, depth: null });
    camera.position.set(50, 40, 6);
    camera.lookAt(50, 80, 3);
    camera.updateMatrixWorld();
    assert.deepEqual(modelSizeLines(camera, MODEL, PANE, LABELS), { width: null, depth: null });
});
