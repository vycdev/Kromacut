import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { renderStretched, stretchBounds } from '../src/lib/reliefScale.ts';

test('the model is stretched only while it is drawn', () => {
    const group = new THREE.Group();
    const layer = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 2).translate(0, 0, 1));
    group.add(layer);
    const built = new THREE.Box3().setFromObject(group);
    const matrix = layer.matrixWorld.clone();

    let drawn: THREE.Box3 | null = null;
    renderStretched([group], 5, () => {
        drawn = new THREE.Box3().setFromObject(group);
    });
    assert.deepEqual(drawn, stretchBounds(built, 5));
    assert.equal(stretchBounds(built, 5).max.z, 10);
    assert.deepEqual(layer.matrixWorld, matrix);
    assert.deepEqual(new THREE.Box3().setFromObject(group), built);

    assert.throws(() =>
        renderStretched([group], 3, () => {
            throw new Error('lost context');
        })
    );
    assert.deepEqual(layer.matrixWorld, matrix);
});
