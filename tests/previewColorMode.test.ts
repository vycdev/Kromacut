import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyPreviewColorMode } from '../src/lib/previewColorMode.ts';

function createTaggedMesh(virtualHex: string, filamentHex: string) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial({ color: virtualHex });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.kromacutPreviewVirtualHex = virtualHex;
    mesh.userData.kromacutPreviewFilamentHex = filamentHex;
    return { mesh, material, geometry };
}

test('physical mode swaps tagged mesh colors to the filament hex, and back to simulated', () => {
    const { mesh, material } = createTaggedMesh('#3050c0', '#ff8800');

    assert.equal(applyPreviewColorMode(new THREE.Group().add(mesh), 'physical'), true);
    assert.equal(material.color.getHexString(), 'ff8800');

    assert.equal(applyPreviewColorMode(mesh, 'simulated'), true);
    assert.equal(material.color.getHexString(), '3050c0');
});

test('applying the already-active mode leaves the colors alone', () => {
    const { mesh, material } = createTaggedMesh('#3050c0', '#ff8800');

    applyPreviewColorMode(mesh, 'simulated');
    assert.equal(material.color.getHexString(), '3050c0');

    applyPreviewColorMode(mesh, 'physical');
    applyPreviewColorMode(mesh, 'physical');
    assert.equal(material.color.getHexString(), 'ff8800');
});

test('only meshes with both preview hex tags are affected in a mixed tree', () => {
    const tagged = createTaggedMesh('#3050c0', '#ff8800');
    const untagged = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: '#00ff00' })
    );
    const root = new THREE.Group();
    root.add(tagged.mesh, untagged);

    assert.equal(applyPreviewColorMode(root, 'physical'), true);
    assert.equal(tagged.material.color.getHexString(), 'ff8800');
    assert.equal(
        (untagged.material as THREE.MeshStandardMaterial).color.getHexString(),
        '00ff00'
    );
});
