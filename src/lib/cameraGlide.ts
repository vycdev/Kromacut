import * as THREE from 'three';
import { visibleViewHeight } from './cameraProjection.ts';

type PreviewCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

export const CAMERA_GLIDE_MS = 380;

/** Where a camera is around its target, and how much it shows. */
interface CameraPose {
    target: THREE.Vector3;
    distance: number;
    /** Angle from straight up, in radians. */
    tilt: number;
    /** Angle around the up axis from the front edge, in radians. */
    turn: number;
    viewHeight: number;
    near: number;
    far: number;
}

export function readCameraPose(camera: PreviewCamera, target: THREE.Vector3): CameraPose {
    const offset = camera.position.clone().sub(target);
    const distance = offset.length();
    return {
        target: target.clone(),
        distance,
        tilt: Math.atan2(Math.hypot(offset.x, offset.y), offset.z),
        turn: Math.atan2(offset.x, -offset.y),
        viewHeight: visibleViewHeight(camera, target),
        near: camera.near,
        far: camera.far,
    };
}

/** Even steps in size look even, so distances and heights move by a constant factor. */
const mixSize = (from: number, to: number, t: number) => from * (to / from) ** t;

/**
 * Moves a camera that already stands at its new view there from the pose it had before, around the
 * model rather than through it. Call the result with 0 to 1; at 1 the camera is exactly where it
 * stood, and before that the depth range covers both ends.
 */
export function createCameraGlide(
    camera: PreviewCamera,
    target: THREE.Vector3,
    from: CameraPose
): (progress: number) => void {
    const to = readCameraPose(camera, target);
    const position = camera.position.clone();
    const quaternion = camera.quaternion.clone();
    const zoom = camera.zoom;
    // The short way around.
    const turnBy =
        THREE.MathUtils.euclideanModulo(to.turn - from.turn + Math.PI, 2 * Math.PI) - Math.PI;
    return (progress) => {
        if (progress >= 1) {
            target.copy(to.target);
            camera.position.copy(position);
            camera.quaternion.copy(quaternion);
            camera.zoom = zoom;
            camera.near = to.near;
            camera.far = to.far;
        } else {
            // Eases in and out.
            const t = progress * progress * (3 - 2 * progress);
            const tilt = from.tilt + (to.tilt - from.tilt) * t;
            const around = from.turn + turnBy * t;
            target.lerpVectors(from.target, to.target, t);
            camera.position
                .set(
                    Math.sin(tilt) * Math.sin(around),
                    -Math.sin(tilt) * Math.cos(around),
                    Math.cos(tilt)
                )
                .multiplyScalar(mixSize(from.distance, to.distance, t))
                .add(target);
            camera.lookAt(target);
            if (camera instanceof THREE.OrthographicCamera) {
                camera.zoom = (zoom * to.viewHeight) / mixSize(from.viewHeight, to.viewHeight, t);
            }
            camera.near = Math.min(from.near, to.near);
            camera.far = Math.max(from.far, to.far);
        }
        camera.updateProjectionMatrix();
    };
}
