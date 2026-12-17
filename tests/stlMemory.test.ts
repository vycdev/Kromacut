import assert from 'node:assert/strict';
import test from 'node:test';
import { countHeightfieldEdges } from '../src/lib/exportStl.ts';
import { TriangleCorners } from '../src/lib/heightfieldMesh.ts';

test('triangle corners keep every value, in order, across chunks', () => {
    const corners = new TriangleCorners();
    const count = TriangleCorners.CHUNK_VALUES / 3 + 7;
    for (let i = 0; i < count; i++) corners.push(i, i + 0.5, -i);
    assert.equal(corners.length, count * 3);
    assert.equal(corners.chunks.length, 2);
    const values = corners.toFloat32Array();
    assert.equal(values.length, count * 3);
    for (const i of [0, 1, TriangleCorners.CHUNK_VALUES / 3 - 1, count - 1]) {
        assert.deepEqual(Array.from(values.subarray(i * 3, i * 3 + 3)), [i, i + 0.5, -i]);
    }
    // Only written values are handed out.
    let filled = 0;
    for (const chunk of corners.filled()) filled += chunk.length;
    assert.equal(filled, count * 3);
});

test('heightfield edges count every height change and the outline', () => {
    // One raised pixel: four outline edges.
    assert.equal(countHeightfieldEdges(Int32Array.from([5]), 1, 1), 4);
    // Two pixels of different heights side by side: outline of 6, plus the step between them.
    assert.equal(countHeightfieldEdges(Int32Array.from([5, 7]), 2, 1), 7);
    // A hole in the middle of a 3×3 block: outline 12, plus the hole's 4.
    assert.equal(countHeightfieldEdges(Int32Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]), 3, 3), 16);
    assert.equal(countHeightfieldEdges(new Int32Array(4), 2, 2), 0);
});
