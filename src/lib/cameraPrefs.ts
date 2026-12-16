import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

const cameraMode = createEnumPreference(
    STORAGE_KEYS.cameraMode,
    ['perspective', 'orthographic'],
    'perspective'
);

/** True when the 3D preview last used the orthographic camera. */
export function loadCameraMode(): boolean {
    return cameraMode.load() === 'orthographic';
}

export function saveCameraMode(isOrtho: boolean): void {
    cameraMode.save(isOrtho ? 'orthographic' : 'perspective');
}
