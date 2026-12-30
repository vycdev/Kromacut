import * as THREE from 'three';

/**
 * Height of the world-space slice that fills the view at `target`. Orthographic cameras ignore
 * distance, so OrbitControls zooms them through `zoom` instead of moving the camera.
 */
export function visibleViewHeight(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3
): number {
    if (camera instanceof THREE.OrthographicCamera) {
        return (camera.top - camera.bottom) / camera.zoom;
    }
    const distance = camera.position.distanceTo(target);
    return 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
}

/**
 * Sizes `ortho` to frame `target` like the perspective camera does, from the same position and
 * direction. Any orthographic zoom is discarded so the new frustum alone sets the view.
 */
export function matchOrthographicToPerspective(
    ortho: THREE.OrthographicCamera,
    perspective: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    aspect: number
): void {
    const viewH = visibleViewHeight(perspective, target);
    const viewW = viewH * aspect;
    ortho.left = -viewW / 2;
    ortho.right = viewW / 2;
    ortho.top = viewH / 2;
    ortho.bottom = -viewH / 2;
    ortho.near = perspective.near;
    ortho.far = perspective.far;
    ortho.zoom = 1;
    // OrbitControls turns both cameras around the same axis.
    ortho.up.copy(perspective.up);
    ortho.position.copy(perspective.position);
    ortho.quaternion.copy(perspective.quaternion);
    ortho.updateProjectionMatrix();
}

/**
 * Runs `render` with an orthographic camera that also shows what is beside or behind it, such as
 * the front of a print bed much larger than the print. Zooming out never moves that camera back.
 */
export function withWholeDepth(camera: THREE.Camera, render: () => void): void {
    if (!(camera instanceof THREE.OrthographicCamera)) {
        render();
        return;
    }
    const { near } = camera;
    camera.near = -camera.far;
    camera.updateProjectionMatrix();
    try {
        render();
    } finally {
        camera.near = near;
        camera.updateProjectionMatrix();
    }
}

/** Creates an orthographic camera that frames `target` like the perspective camera does. */
export function orthographicFromPerspective(
    perspective: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    aspect: number
): THREE.OrthographicCamera {
    const ortho = new THREE.OrthographicCamera();
    matchOrthographicToPerspective(ortho, perspective, target, aspect);
    return ortho;
}

/**
 * Moves the perspective camera so `target` appears at the same size as in the orthographic view,
 * keeping the orthographic view direction. This carries zooming done in orthographic mode back
 * into the perspective view.
 */
export function syncPerspectiveFromOrthographic(
    perspective: THREE.PerspectiveCamera,
    ortho: THREE.OrthographicCamera,
    target: THREE.Vector3,
    aspect: number
): void {
    const viewH = visibleViewHeight(ortho, target);
    const distance = viewH / (2 * Math.tan(THREE.MathUtils.degToRad(perspective.fov) / 2));

    const offset = ortho.position.clone().sub(target);
    const orthoDistance = offset.length();
    if (orthoDistance > 0) {
        offset.divideScalar(orthoDistance);
    } else {
        // The camera sits on the target; back away along its viewing axis instead.
        ortho.getWorldDirection(offset).negate();
    }

    perspective.position.copy(target).addScaledVector(offset, distance);
    perspective.quaternion.copy(ortho.quaternion);
    // Scale the near plane with the distance so depth precision holds after zooming out, and the
    // near plane never reaches the target after zooming in.
    perspective.near = orthoDistance > 0 ? ortho.near * (distance / orthoDistance) : ortho.near;
    // Keep the same depth range beyond the target so moving back does not clip the model, and
    // moving closer shrinks the far plane again instead of accumulating depth across switches.
    perspective.far = distance + Math.max(0, ortho.far - orthoDistance);
    perspective.aspect = aspect;
    perspective.updateProjectionMatrix();
}

/** The up axis of every preview camera: dragging sideways turns the print on its bed. */
export const PREVIEW_CAMERA_UP = new THREE.Vector3(0, 0, 1);

/** Views the preview can jump to. The first view of a model is `tilted`. */
export type CameraView = 'tilted' | 'top' | 'front' | 'bottom';

/**
 * Direction from the model toward the camera of each view. The print lies on the bed (the XY
 * plane), so all of them look from its front edge and the picture reads upright. `top` leans by a
 * hair, because straight down has no up direction, and `front` stays a little above the bed, where
 * the steps between the layers of a thin print still show. `bottom` is the print turned over like a
 * page, so the mirrored picture of a face-down print reads upright too.
 */
const VIEW_DIRECTIONS: Record<CameraView, THREE.Vector3> = {
    tilted: new THREE.Vector3(0, -0.55, 1).normalize(),
    top: new THREE.Vector3(0, -0.0001, 1).normalize(),
    front: new THREE.Vector3(0, -1, 0.3).normalize(),
    bottom: new THREE.Vector3(0, 0.0001, -1).normalize(),
};

/**
 * Part of the half view a framed model may reach on each side. The bottom keeps about 14% of the
 * view clear for the layer control.
 */
const FRAMING_LIMITS = { side: 0.9, top: 0.82, bottom: 0.72 };

/** Near plane used for a model with the given bounding-sphere radius. */
function framingNearPlane(radius: number): number {
    return Math.max(0.01, radius * 0.01);
}

/**
 * Distance from the center of `model` at which a perspective camera looking along `-direction`
 * keeps every corner of its bounding box within `FRAMING_LIMITS`.
 */
function framingDistance(
    model: THREE.Box3,
    direction: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    fov: number,
    aspect: number
): number {
    const center = model.getCenter(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    // A corner nearer than the center by `near` is `distance - near` away along the view.
    let distance = 0;
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
        corner
            .set(
                i & 1 ? model.max.x : model.min.x,
                i & 2 ? model.max.y : model.min.y,
                i & 4 ? model.max.z : model.min.z
            )
            .sub(center);
        const near = corner.dot(direction);
        const x = Math.abs(corner.dot(right));
        const y = corner.dot(up);
        const yLimit = y < 0 ? FRAMING_LIMITS.bottom : FRAMING_LIMITS.top;
        distance = Math.max(
            distance,
            near + x / (tan * aspect * FRAMING_LIMITS.side),
            near + Math.abs(y) / (tan * yLimit)
        );
    }
    return distance;
}

/**
 * Points the perspective camera at the center of `model` from the given view, just far enough away
 * that every corner of its bounding box stays within `FRAMING_LIMITS`, on panes of any shape.
 * Writes the orbit center to `target`. Orthographic views are framed by converting this camera with
 * `matchOrthographicToPerspective`, so both projections frame a model identically.
 */
export function framePerspectiveCamera(
    camera: THREE.PerspectiveCamera,
    model: THREE.Box3,
    target: THREE.Vector3,
    view: CameraView = 'tilted'
): void {
    const direction = VIEW_DIRECTIONS[view];
    const sphere = model.getBoundingSphere(new THREE.Sphere());
    const aspect = camera.aspect > 0 && Number.isFinite(camera.aspect) ? camera.aspect : 1;
    const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right);
    const distance = framingDistance(model, direction, right, up, camera.fov, aspect);

    target.copy(sphere.center);
    camera.position.copy(sphere.center).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.near = framingNearPlane(sphere.radius);
    camera.far = Math.max(sphere.radius * 20, distance + sphere.radius * 2);
    camera.updateProjectionMatrix();
}

/** The view the camera shows, whatever its zoom or pan; null once it was turned. */
export function currentCameraView(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3
): CameraView | null {
    // Every view is level with the front edge. Seen from above, only this tells a turned print.
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    if (Math.hypot(right.y, right.z) > 0.002) return null;
    const direction = directionFromTarget(camera, target);
    const views = Object.keys(VIEW_DIRECTIONS) as CameraView[];
    return (
        views.find(
            (view) =>
                direction.angleTo(VIEW_DIRECTIONS[view]) < 0.002 &&
                // Turned over, the print's right side is on the left.
                right.x > 0 === (view !== 'bottom')
        ) ?? null
    );
}

/**
 * Centers `point` and shows `scale` times as much around it, from the same direction. Call the
 * result with 0 to 1 for the way there; it keeps `target`, the orbit center, in step.
 */
export function createCameraApproach(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3,
    point: THREE.Vector3,
    scale: number
): (progress: number) => void {
    const from = target.clone();
    const offset = camera.position.clone().sub(target);
    const zoom = camera.zoom;
    return (progress) => {
        const size = scale ** progress;
        target.lerpVectors(from, point, progress);
        camera.position.copy(target);
        if (camera instanceof THREE.OrthographicCamera) {
            camera.position.add(offset);
            camera.zoom = zoom / size;
            camera.updateProjectionMatrix();
        } else {
            camera.position.addScaledVector(offset, size);
        }
    };
}

/**
 * Keeps the model as large in its pane as it was when the pane changes shape: a framed model stays
 * framed, and a zoomed one keeps its zoom. Otherwise a pane that only gets taller, such as full
 * screen on a phone, would cut off the model's sides. Sets the camera's new aspect ratio.
 */
export function refitCameraToAspect(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3,
    model: THREE.Box3 | null,
    previousAspect: number,
    aspect: number,
    perspectiveFov: number
): void {
    let scale = 1;
    if (model && !model.isEmpty() && previousAspect > 0 && Number.isFinite(previousAspect)) {
        const direction = directionFromTarget(camera, target);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        const distanceAt = (ratio: number) =>
            framingDistance(model, direction, right, up, perspectiveFov, ratio);
        scale = distanceAt(aspect) / distanceAt(previousAspect);
    }
    if (camera instanceof THREE.OrthographicCamera) {
        camera.top *= scale;
        camera.bottom *= scale;
        const halfWidth = ((camera.top - camera.bottom) * aspect) / 2;
        camera.left = -halfWidth;
        camera.right = halfWidth;
    } else {
        const offset = camera.position.clone().sub(target);
        const distance = offset.length();
        camera.position.copy(target).addScaledVector(offset, scale);
        // Moving back must not bring the far plane into the model.
        camera.far += Math.max(0, distance * (scale - 1));
        camera.aspect = aspect;
    }
    camera.updateProjectionMatrix();
}

/**
 * Region the camera must stay out of: the model's bounding box plus a margin of twice the framing
 * near plane. The constraint also reduces an enlarged near plane as the camera approaches it.
 */
export function cameraKeepOutBounds(model: THREE.Box3): THREE.Box3 {
    const radius = model.getBoundingSphere(new THREE.Sphere()).radius;
    return model.clone().expandByScalar(2 * framingNearPlane(radius));
}

/** Distance along `direction` (unit length) from `point`, inside `bounds`, to the box surface. */
function distanceToExit(point: THREE.Vector3, direction: THREE.Vector3, bounds: THREE.Box3) {
    let distance = Infinity;
    for (const axis of ['x', 'y', 'z'] as const) {
        const step = direction[axis];
        if (step > 0) {
            distance = Math.min(distance, (bounds.max[axis] - point[axis]) / step);
        } else if (step < 0) {
            distance = Math.min(distance, (bounds.min[axis] - point[axis]) / step);
        }
    }
    return Math.max(0, distance);
}

/** Unit direction from `target` toward the camera, or backwards along its view axis. */
function directionFromTarget(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3
): THREE.Vector3 {
    const direction = camera.position.clone().sub(target);
    const length = direction.length();
    if (length > 0) return direction.divideScalar(length);
    camera.updateMatrixWorld();
    return camera.getWorldDirection(direction).negate();
}

/**
 * Keeps either camera outside `model` plus its framing margin, where front-facing materials
 * otherwise leave an empty or clipped view. An orthographic camera's zoom is also capped where
 * the matching perspective camera (see `syncPerspectiveFromOrthographic`) would reach the box.
 * The near plane shrinks when necessary for close-ups, including after projection switching has
 * enlarged it. Pass the original model bounds, without the keep-out margin.
 *
 * Returns whether the camera changed.
 */
export function keepCameraOutsideBounds(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3,
    model: THREE.Box3,
    perspectiveFov: number
): boolean {
    if (model.isEmpty()) return false;
    const bounds = cameraKeepOutBounds(model);
    const direction = directionFromTarget(camera, target);
    let changed = false;

    // Orthographic zoom does not move the camera. Panning can put its actual position inside
    // the model even when its matching perspective position is already safely outside.
    if (bounds.containsPoint(camera.position)) {
        const exit = distanceToExit(camera.position, direction, bounds);
        if (exit > 0) {
            camera.position.addScaledVector(direction, exit);
            changed = true;
        }
    }

    if (camera instanceof THREE.OrthographicCamera) {
        const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(perspectiveFov) / 2);
        const distance = visibleViewHeight(camera, target) / (2 * tanHalfFov);
        const position = target.clone().addScaledVector(direction, distance);
        if (bounds.containsPoint(position)) {
            const exit = distanceToExit(position, direction, bounds);
            if (exit > 0) {
                camera.zoom = (camera.top - camera.bottom) / (2 * (distance + exit) * tanHalfFov);
                changed = true;
            }
        }
    }

    // Projection switching scales the near plane with orthographic zoom. Use actual model
    // clearance, rather than distance to the panned target, to keep nearby surfaces visible.
    const near = Math.min(camera.near, model.distanceToPoint(camera.position) / 2);
    if (near !== camera.near) {
        camera.near = near;
        changed = true;
    }
    if (changed) camera.updateProjectionMatrix();
    return changed;
}

/**
 * Whether two view-projection matrices show the same picture. OrbitControls recomputes the camera
 * on every update and its last digits keep changing, by far less than any pixel.
 */
export function sameView(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
    const largest = a.elements.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    return a.elements.every((value, i) => Math.abs(value - b.elements[i]) <= largest * 1e-9);
}
