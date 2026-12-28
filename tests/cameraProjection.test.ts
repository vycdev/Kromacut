import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
    cameraKeepOutBounds,
    createCameraApproach,
    currentCameraView,
    framePerspectiveCamera,
    keepCameraOutsideBounds,
    matchOrthographicToPerspective,
    orthographicFromPerspective,
    PREVIEW_CAMERA_UP,
    refitCameraToAspect,
    sameView,
    syncPerspectiveFromOrthographic,
    visibleViewHeight,
    withWholeDepth,
} from '../src/lib/cameraProjection.ts';

const ASPECT = 16 / 9;

function createPerspective(position: THREE.Vector3, target: THREE.Vector3) {
    const camera = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    return camera;
}

function assertClose(actual: number, expected: number, message?: string) {
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `${message ?? 'value'}: expected ${expected}, received ${actual}`
    );
}

function assertVectorClose(actual: THREE.Vector3, expected: THREE.Vector3, message: string) {
    assertClose(actual.x, expected.x, `${message} x`);
    assertClose(actual.y, expected.y, `${message} y`);
    assertClose(actual.z, expected.z, `${message} z`);
}

test('orthographic view frames the target at the perspective view height', () => {
    const target = new THREE.Vector3(0.2, 0.1, -0.3);
    const perspective = createPerspective(new THREE.Vector3(1, 1.5, 2), target);

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);

    assertClose(visibleViewHeight(ortho, target), visibleViewHeight(perspective, target));
    assertClose((ortho.right - ortho.left) / (ortho.top - ortho.bottom), ASPECT, 'aspect');
    assert.equal(ortho.zoom, 1);
    assertVectorClose(ortho.position, perspective.position, 'position');
    assert.ok(ortho.quaternion.equals(perspective.quaternion));
});

test('switching back to perspective keeps zoom changes made in orthographic mode', () => {
    const target = new THREE.Vector3(0.2, 0.1, -0.3);
    const startPosition = new THREE.Vector3(1, 1.5, 2);
    const perspective = createPerspective(startPosition, target);
    const startDistance = startPosition.distanceTo(target);
    const startViewHeight = visibleViewHeight(perspective, target);

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    // OrbitControls zooms orthographic cameras by changing `zoom`, not by moving them.
    ortho.zoom = 0.25;
    ortho.updateProjectionMatrix();

    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);

    assertClose(visibleViewHeight(perspective, target), startViewHeight * 4, 'view height');
    assertClose(perspective.position.distanceTo(target), startDistance * 4, 'distance');
    const expectedDirection = startPosition.clone().sub(target).normalize();
    const direction = perspective.position.clone().sub(target).normalize();
    assertVectorClose(direction, expectedDirection, 'view direction');
    assert.ok(perspective.quaternion.equals(ortho.quaternion));
    assertClose(perspective.aspect, ASPECT, 'aspect');

    const nextOrtho = orthographicFromPerspective(perspective, target, ASPECT);
    assertClose(
        visibleViewHeight(nextOrtho, target),
        visibleViewHeight(ortho, target),
        'round-trip view height'
    );
});

test('switching back after zooming in moves the perspective camera closer', () => {
    const target = new THREE.Vector3();
    const perspective = createPerspective(new THREE.Vector3(0, 0.9, 1.8), target);
    const startDistance = perspective.position.distanceTo(target);

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    ortho.zoom = 3;
    ortho.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);

    const distance = perspective.position.distanceTo(target);
    assertClose(distance, startDistance / 3, 'distance');
    assertClose(perspective.far - distance, ortho.far - startDistance, 'depth beyond target');
});

test('repeated zoom-out and zoom-in switches do not accumulate far-plane depth', () => {
    const target = new THREE.Vector3();
    const perspective = createPerspective(new THREE.Vector3(0, 0.9, 1.8), target);
    const startDistance = perspective.position.distanceTo(target);
    const startDepthBeyondTarget = perspective.far - startDistance;

    for (let cycle = 0; cycle < 4; cycle++) {
        for (const zoom of [0.25, 4]) {
            const ortho = orthographicFromPerspective(perspective, target, ASPECT);
            ortho.zoom = zoom;
            ortho.updateProjectionMatrix();
            syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);
        }
    }

    const distance = perspective.position.distanceTo(target);
    assertClose(distance, startDistance, 'distance');
    assert.ok(
        Math.abs(perspective.far - distance - startDepthBeyondTarget) < 1e-6,
        `depth beyond target drifted to ${perspective.far - distance}`
    );
});

test('the near plane scales with the distance carried over from orthographic zoom', () => {
    const target = new THREE.Vector3();
    const perspective = createPerspective(new THREE.Vector3(0, 0, 2), target);
    perspective.near = 0.01;
    perspective.updateProjectionMatrix();

    const zoomedOut = orthographicFromPerspective(perspective, target, ASPECT);
    zoomedOut.zoom = 0.01;
    zoomedOut.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, zoomedOut, target, ASPECT);

    assertClose(perspective.position.distanceTo(target), 200, 'zoomed-out distance');
    assertClose(perspective.near, 1, 'zoomed-out near plane');

    const zoomedIn = orthographicFromPerspective(perspective, target, ASPECT);
    zoomedIn.zoom = 1000;
    zoomedIn.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, zoomedIn, target, ASPECT);

    const distance = perspective.position.distanceTo(target);
    assertClose(distance, 0.2, 'zoomed-in distance');
    assertClose(perspective.near, 0.001, 'zoomed-in near plane');
    assert.ok(perspective.near < distance, 'near plane stays in front of the target');
});

test('moving the perspective camera back extends the far plane past the target', () => {
    const target = new THREE.Vector3();
    const perspective = createPerspective(new THREE.Vector3(0, 0, 2), target);
    perspective.far = 5;
    perspective.updateProjectionMatrix();

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    ortho.zoom = 0.1;
    ortho.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);

    const distance = perspective.position.distanceTo(target);
    assertClose(distance, 20, 'distance');
    // The depth kept beyond the target matches the orthographic view (5 - 2 = 3).
    assertClose(perspective.far - distance, 3, 'depth beyond target');
});

test('switching back without zooming restores the original perspective camera', () => {
    const target = new THREE.Vector3(0.5, 0, 0);
    const startPosition = new THREE.Vector3(-1, 2, 3);
    const perspective = createPerspective(startPosition, target);

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);

    assertVectorClose(perspective.position, startPosition, 'position');
    assertClose(perspective.far, 1000, 'far plane');
});

test('a camera on the target backs away along its viewing axis', () => {
    const target = new THREE.Vector3(0, 0, 0);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    ortho.lookAt(new THREE.Vector3(0, 0, -1));
    ortho.updateMatrixWorld();
    const perspective = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 100);

    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);

    const expectedDistance = 2 / (2 * Math.tan(THREE.MathUtils.degToRad(45) / 2));
    assertVectorClose(perspective.position, new THREE.Vector3(0, 0, expectedDistance), 'position');
    assert.ok(Number.isFinite(perspective.far));
});

// A 140 x 140 x 3 mm flat print: its bounding sphere (radius ~99 mm) is far larger than its height.
function createSlab() {
    return new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(140, 140, 3));
}

function assertOnBoundsSurface(point: THREE.Vector3, bounds: THREE.Box3, message: string) {
    assert.ok(
        bounds.clone().expandByScalar(1e-9).containsPoint(point),
        `${message}: ${point.toArray()} is outside the bounds`
    );
    assert.ok(
        !bounds.clone().expandByScalar(-1e-9).containsPoint(point),
        `${message}: ${point.toArray()} is inside the bounds`
    );
}

/** The model's corners as the camera sees them, from -1 to 1 across the view. */
function projectedCorners(camera: THREE.PerspectiveCamera, model: THREE.Box3) {
    camera.updateMatrixWorld();
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        new THREE.Vector3(
            i & 1 ? model.max.x : model.min.x,
            i & 2 ? model.max.y : model.min.y,
            i & 4 ? model.max.z : model.min.z
        ).project(camera)
    );
}

test('framing shows the whole model upright from above its front edge', () => {
    const model = createSlab();
    const sphere = model.getBoundingSphere(new THREE.Sphere());
    const camera = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    const target = new THREE.Vector3();

    framePerspectiveCamera(camera, model, target);

    assertVectorClose(target, sphere.center, 'target');
    const distance = camera.position.distanceTo(target);
    assertClose(camera.position.x, sphere.center.x, 'camera is centered on the model');
    assert.ok(camera.position.y < sphere.center.y, 'camera is in front of the model');
    assert.ok(camera.position.z > model.max.z, 'camera is above the bed');
    const viewDirection = camera.getWorldDirection(new THREE.Vector3());
    const towardTarget = target.clone().sub(camera.position).normalize();
    assertVectorClose(viewDirection, towardTarget, 'looks at target');
    assertClose(camera.near, sphere.radius * 0.01, 'near plane');
    assertClose(camera.far, sphere.radius * 20, 'far plane');
    assert.ok(camera.far > distance + sphere.radius, 'far plane includes the whole model');
});

test('framing fills the view without cutting off models or panes of any shape', () => {
    const shapes = [
        [100, 80],
        [30, 110],
        [140, 24],
        [5, 5],
    ];
    for (const [width, height] of shapes) {
        for (const aspect of [0.45, 1, 1.6, 3]) {
            const model = new THREE.Box3(
                new THREE.Vector3(0, 0, 0),
                new THREE.Vector3(width, height, 1.3)
            );
            const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 1000);
            framePerspectiveCamera(camera, model, new THREE.Vector3());
            const corners = projectedCorners(camera, model);
            const label = `${width} × ${height} at ${aspect}`;
            const side = Math.max(...corners.map(({ x }) => Math.abs(x))) / 0.9;
            const top = Math.max(...corners.map(({ y }) => y)) / 0.82;
            const bottom = -Math.min(...corners.map(({ y }) => y)) / 0.72;
            assertClose(Math.max(side, top, bottom), 1, `${label} reaches a limit`);
        }
    }
});

test('framing a tiny model keeps a minimum near plane', () => {
    const model = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(0.1, 0.1, 0.1));
    const camera = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);

    framePerspectiveCamera(camera, model, new THREE.Vector3());

    assertClose(camera.near, 0.01, 'near plane');
});

test('framing in orthographic mode matches framing in perspective mode', () => {
    const model = createSlab();
    const perspective = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    const target = new THREE.Vector3();
    // A zoomed orthographic camera left over from viewing a previous model.
    const ortho = new THREE.OrthographicCamera(-4, 4, 2, -2, 0.5, 30);
    ortho.zoom = 3;
    ortho.updateProjectionMatrix();

    framePerspectiveCamera(perspective, model, target);
    matchOrthographicToPerspective(ortho, perspective, target, ASPECT);

    assert.equal(ortho.zoom, 1);
    assertClose(
        visibleViewHeight(ortho, target),
        visibleViewHeight(perspective, target),
        'view height'
    );
    assertClose((ortho.right - ortho.left) / (ortho.top - ortho.bottom), ASPECT, 'aspect');
    assertVectorClose(ortho.position, perspective.position, 'position');
    assert.ok(ortho.quaternion.equals(perspective.quaternion));
    assertClose(ortho.near, perspective.near, 'near plane');
    assertClose(ortho.far, perspective.far, 'far plane');

    // Switching back without zooming leaves the perspective framing unchanged.
    const framedPosition = perspective.position.clone();
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);
    assertVectorClose(perspective.position, framedPosition, 'perspective position');
});

test('the keep-out region adds a margin of twice the framing near plane', () => {
    const model = createSlab();
    const camera = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    framePerspectiveCamera(camera, model, new THREE.Vector3());

    const bounds = cameraKeepOutBounds(model);

    const margin = 2 * camera.near;
    assertVectorClose(bounds.min, model.min.clone().subScalar(margin), 'min');
    assertVectorClose(bounds.max, model.max.clone().addScalar(margin), 'max');
});

test('a perspective camera moved into the model returns to its surface', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const target = new THREE.Vector3(70, 70, 1.5);
    const camera = createPerspective(new THREE.Vector3(72, 69, 2), target);
    const direction = camera.position.clone().sub(target).normalize();

    assert.equal(keepCameraOutsideBounds(camera, target, model, camera.fov), true);

    assertOnBoundsSurface(camera.position, bounds, 'camera');
    const nextDirection = camera.position.clone().sub(target).normalize();
    assertVectorClose(nextDirection, direction, 'view direction');
});

test('a perspective camera can still inspect a flat model up close', () => {
    const model = createSlab();
    const target = new THREE.Vector3(70, 70, 1.5);
    // 10 mm above the top surface: far closer than the ~99 mm bounding-sphere radius.
    const position = new THREE.Vector3(70, 65, 13);
    const camera = createPerspective(position, target);

    assert.equal(keepCameraOutsideBounds(camera, target, model, camera.fov), false);

    assertVectorClose(camera.position, position, 'position');
});

test('a camera panned into the model leaves it on the side away from the target', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    // Panning moves the orbit target with the camera, so the target can end up outside the model.
    const target = new THREE.Vector3(-20, 70, 1.5);
    const camera = createPerspective(new THREE.Vector3(5, 70, 1.5), target);

    assert.equal(keepCameraOutsideBounds(camera, target, model, camera.fov), true);

    assertVectorClose(camera.position, new THREE.Vector3(bounds.max.x, 70, 1.5), 'position');
});

test('a perspective camera on its target backs out along its viewing axis', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const target = new THREE.Vector3(70, 70, 1.5);
    const camera = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    camera.position.copy(target);
    camera.lookAt(new THREE.Vector3(70, 70, 0));

    assert.equal(keepCameraOutsideBounds(camera, target, model, camera.fov), true);

    assertVectorClose(camera.position, new THREE.Vector3(70, 70, bounds.max.z), 'position');
});

test('orthographic zoom stops where the perspective camera would reach the model', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const target = new THREE.Vector3(70, 70, 1.5);
    const perspective = createPerspective(new THREE.Vector3(70, 20, 60), target);
    const ortho = orthographicFromPerspective(perspective, target, ASPECT);

    assert.equal(keepCameraOutsideBounds(ortho, target, model, perspective.fov), false);
    assert.equal(ortho.zoom, 1);

    ortho.zoom = 1000;
    ortho.updateProjectionMatrix();
    assert.equal(keepCameraOutsideBounds(ortho, target, model, perspective.fov), true);

    assert.ok(ortho.zoom > 1 && ortho.zoom < 1000, `zoom capped at ${ortho.zoom}`);
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);
    assertOnBoundsSurface(perspective.position, bounds, 'perspective camera');
});

test('switching back after zooming far into the model keeps the camera outside it', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const target = new THREE.Vector3(70, 70, 1.5);
    const startPosition = new THREE.Vector3(70, 20, 60);
    const direction = startPosition.clone().sub(target).normalize();
    const perspective = createPerspective(startPosition, target);

    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    ortho.zoom = 1000;
    ortho.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);
    assert.ok(bounds.containsPoint(perspective.position), 'unconstrained switch enters the model');

    assert.equal(keepCameraOutsideBounds(perspective, target, model, perspective.fov), true);

    assertOnBoundsSurface(perspective.position, bounds, 'perspective camera');
    const nextDirection = perspective.position.clone().sub(target).normalize();
    assertVectorClose(nextDirection, direction, 'view direction');
    assert.ok(
        perspective.near < perspective.position.distanceTo(target),
        'near plane stays in front of the target'
    );
});

test('orthographic panning keeps the actual camera outside at normal and zoomed-out scales', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(140, 140, 3),
        new THREE.MeshBasicMaterial({ side: THREE.FrontSide })
    );
    mesh.position.set(70, 70, 1.5);
    mesh.updateMatrixWorld();

    for (const zoom of [1, 0.25]) {
        const target = new THREE.Vector3(70, 70, 1.5);
        const perspective = createPerspective(new THREE.Vector3(130, 70, 6), target);
        const ortho = orthographicFromPerspective(perspective, target, ASPECT);
        ortho.zoom = zoom;
        ortho.updateProjectionMatrix();
        const controls = new OrbitControls(ortho, null);
        controls.target.copy(target);
        controls.update();
        assert.equal(
            keepCameraOutsideBounds(ortho, controls.target, model, perspective.fov),
            false
        );

        // A translation in the view plane, as produced by OrbitControls screen-space panning.
        const pan = new THREE.Vector3(0.375, 0, -5);
        const direction = ortho.position.clone().sub(target).normalize();
        assertClose(pan.dot(direction), 0, 'screen-space pan');
        ortho.position.add(pan);
        controls.target.add(pan);
        controls.update();
        assert.ok(model.containsPoint(ortho.position), 'unconstrained pan enters the model');
        const pannedTarget = controls.target.clone();

        assert.equal(keepCameraOutsideBounds(ortho, controls.target, model, perspective.fov), true);

        assertOnBoundsSurface(ortho.position, bounds, 'orthographic camera');
        assertVectorClose(controls.target, pannedTarget, 'panned target');
        assertVectorClose(
            ortho.position.clone().sub(controls.target).normalize(),
            direction,
            'view direction'
        );
        if (zoom < 1) assertClose(ortho.zoom, zoom, 'safe zoom is preserved');
        ortho.updateMatrixWorld();
        const ray = new THREE.Raycaster(
            ortho.position,
            ortho.getWorldDirection(new THREE.Vector3())
        );
        const hit = ray.intersectObject(mesh)[0];
        assert.ok(hit, 'the camera sees a front-facing surface');
        const projected = hit.point.clone().project(ortho);
        assert.ok(projected.z >= -1 && projected.z <= 1, 'surface lies between clipping planes');

        syncPerspectiveFromOrthographic(perspective, ortho, controls.target, ASPECT);
        assert.ok(
            !bounds.clone().expandByScalar(-1e-9).containsPoint(perspective.position),
            'the matching perspective camera also stays outside'
        );
    }
    mesh.geometry.dispose();
    mesh.material.dispose();
});

test('dollying after an orthographic zoom-out keeps nearby surfaces ahead of the near plane', () => {
    const model = createSlab();
    const bounds = cameraKeepOutBounds(model);
    const target = new THREE.Vector3();
    const perspective = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    framePerspectiveCamera(perspective, model, target);
    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    ortho.zoom = 0.25;
    ortho.updateProjectionMatrix();
    syncPerspectiveFromOrthographic(perspective, ortho, target, ASPECT);
    assert.ok(perspective.near > 3, 'the zoom-out enlarged the near plane');
    const direction = perspective.position.clone().sub(target).normalize();

    // Check approaching the stop distance as well as crossing it. A near-plane correction must
    // also run while the camera is still outside the keep-out box.
    for (const clearance of [2.1, 0.1]) {
        const distance = (model.max.z + clearance - target.z) / direction.z;
        perspective.position.copy(target).addScaledVector(direction, distance);
        const beforePosition = perspective.position.clone();

        assert.equal(keepCameraOutsideBounds(perspective, target, model, perspective.fov), true);

        if (clearance > bounds.max.z - model.max.z) {
            assertVectorClose(perspective.position, beforePosition, 'unobstructed position');
        } else {
            assertOnBoundsSurface(perspective.position, bounds, 'perspective camera');
        }
        perspective.updateMatrixWorld();
        const surfaceDistance = (perspective.position.z - model.max.z) / direction.z;
        const surface = perspective.position.clone().addScaledVector(direction, -surfaceDistance);
        const projected = surface.project(perspective);
        assert.ok(projected.z >= -1 && projected.z <= 1, 'nearby surface remains visible');
        assert.ok(perspective.near > 0, 'near plane stays positive');
        assert.ok(
            perspective.position.z - model.max.z < 3,
            'flat prints remain inspectable up close'
        );
        assert.equal(keepCameraOutsideBounds(perspective, target, model, perspective.fov), false);
    }
});

test('an empty keep-out region leaves the camera unchanged', () => {
    const target = new THREE.Vector3();
    const position = new THREE.Vector3(0, 0, 0.5);
    const camera = createPerspective(position, target);

    assert.equal(keepCameraOutsideBounds(camera, target, new THREE.Box3(), camera.fov), false);

    assertVectorClose(camera.position, position, 'position');
});

/** A preview camera, which turns around the axis standing on the bed. */
function createPreviewCamera(aspect = ASPECT) {
    const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 1000);
    camera.up.copy(PREVIEW_CAMERA_UP);
    return camera;
}

test('the turntable axis leaves the first view exactly as it was', () => {
    const model = createSlab();
    const turntable = createPreviewCamera();
    const plain = new THREE.PerspectiveCamera(45, ASPECT, 0.1, 1000);
    framePerspectiveCamera(turntable, model, new THREE.Vector3());
    framePerspectiveCamera(plain, model, new THREE.Vector3());

    assertVectorClose(turntable.position, plain.position, 'position');
    assert.ok(turntable.quaternion.angleTo(plain.quaternion) < 1e-7, 'orientation');
});

test('dragging sideways turns the print around its bed in both projections', () => {
    const model = createSlab();
    const target = new THREE.Vector3();
    const perspective = createPreviewCamera();
    framePerspectiveCamera(perspective, model, target);
    const ortho = orthographicFromPerspective(perspective, target, ASPECT);
    const controls = new OrbitControls(perspective);
    controls.target.copy(target);

    for (const camera of [perspective, ortho]) {
        controls.object = camera;
        const height = camera.position.z;
        const x = camera.position.x;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 600;
        controls.update();
        controls.autoRotate = false;
        assert.ok(Math.abs(camera.position.x - x) > 1, 'the camera moved around the print');
        assert.ok(Math.abs(camera.position.z - height) < 1e-6, 'the camera kept its height');
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        assert.ok(Math.abs(right.z) < 1e-6, 'the horizon stayed level');
        assert.equal(currentCameraView(camera, target), null);
    }
});

test('every quick view shows the whole model and is recognized', () => {
    const model = createSlab();
    for (const view of ['tilted', 'top', 'front', 'bottom'] as const) {
        const camera = createPreviewCamera();
        const target = new THREE.Vector3();
        framePerspectiveCamera(camera, model, target, view);
        for (const { x, y } of projectedCorners(camera, model)) {
            assert.ok(Math.abs(x) <= 0.9 + 1e-9 && Math.abs(y) <= 0.82 + 1e-9, view);
        }
        assert.equal(currentCameraView(camera, target), view);
        // Zooming keeps the view; turning the print does not, even seen from above.
        camera.position.lerp(target, 0.4);
        assert.equal(currentCameraView(camera, target), view);
        const turn = camera.position.clone().sub(target).applyAxisAngle(PREVIEW_CAMERA_UP, 0.1);
        camera.position.copy(target).add(turn);
        camera.lookAt(target);
        assert.equal(currentCameraView(camera, target), null);
    }
});

test('a pane that changes shape keeps a framed model framed and a zoomed one zoomed', () => {
    const model = createSlab();
    const target = new THREE.Vector3();
    for (const ortho of [false, true]) {
        const framed = (aspect: number) => {
            const perspective = createPreviewCamera(aspect);
            framePerspectiveCamera(perspective, model, target);
            return ortho ? orthographicFromPerspective(perspective, target, aspect) : perspective;
        };
        const camera = framed(1.4);
        const zoomed = framed(1.4);
        if (zoomed instanceof THREE.OrthographicCamera) zoomed.zoom = 2;
        else zoomed.position.lerp(target, 0.5);
        for (const [from, to] of [
            [1.4, 0.5],
            [0.5, 2.2],
        ]) {
            refitCameraToAspect(camera, target, model, from, to, 45);
            refitCameraToAspect(zoomed, target, model, from, to, 45);
            const height = visibleViewHeight(framed(to), target);
            assert.ok(Math.abs(visibleViewHeight(camera, target) / height - 1) < 1e-9);
            assert.ok(Math.abs(visibleViewHeight(zoomed, target) / height - 0.5) < 1e-9);
        }
    }
});

test('an approach centers a spot closer up without turning either camera', () => {
    const target = new THREE.Vector3(1, 2, 0);
    const point = new THREE.Vector3(-4, 6, 1);
    const perspective = createPerspective(new THREE.Vector3(1, -20, 40), target);
    for (const camera of [perspective, orthographicFromPerspective(perspective, target, ASPECT)]) {
        const center = target.clone();
        const height = visibleViewHeight(camera, center);
        const direction = camera.position.clone().sub(center).normalize();
        const show = createCameraApproach(camera, center, point, 0.4);
        show(0);
        assertVectorClose(center, target, 'start');
        assertClose(visibleViewHeight(camera, center), height);
        show(1);
        assertVectorClose(center, point, 'end');
        assertClose(visibleViewHeight(camera, center), height * 0.4);
        assertVectorClose(camera.position.clone().sub(center).normalize(), direction, 'direction');
    }
});

test('an orthographic view draws what is behind its camera, and keeps its near plane', () => {
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1000);
    const behind = new THREE.Vector3(0, 0, 50);
    const depth = () => behind.clone().project(camera).z;
    assert.ok(depth() < -1);
    withWholeDepth(camera, () => assert.ok(Math.abs(depth()) < 1));
    assert.equal(camera.near, 1);
    assert.ok(depth() < -1);
});

test('views are the same through rounding noise, but not through a hair of movement', () => {
    const target = new THREE.Vector3(0, 0, 0);
    const camera = createPerspective(new THREE.Vector3(1, -20, 40), target);
    const view = () => {
        camera.updateMatrixWorld();
        return new THREE.Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        );
    };
    const before = view();
    camera.position.x += 1e-14;
    assert.ok(sameView(before, view()));
    camera.position.x += 1e-5;
    assert.ok(!sameView(before, view()));
});
