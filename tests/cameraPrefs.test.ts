import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import { loadCameraMode, saveCameraMode } from '../src/lib/cameraPrefs.ts';

testWithStorage('camera mode defaults to perspective and round-trips both modes', (storage) => {
    assert.equal(loadCameraMode(), false);
    for (const orthographic of [true, false]) {
        saveCameraMode(orthographic);
        assert.equal(loadCameraMode(), orthographic);
        assert.equal(
            storage.getItem('kromacut:3d-camera-mode'),
            orthographic ? 'orthographic' : 'perspective'
        );
    }
});
