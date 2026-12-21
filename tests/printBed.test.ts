import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPrintBed, printBedCellSize, printBedLines } from '../src/lib/printBed.ts';

const model = (width: number, height: number) =>
    new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(width, height, 1.3));

test('prints up to 400 mm get a 10 mm grid, and larger ones a wider spacing', () => {
    assert.equal(printBedCellSize(100), 10);
    assert.equal(printBedCellSize(400), 10);
    assert.equal(printBedCellSize(8), 10);
    assert.equal(printBedCellSize(1200), 100);
    assert.ok(printBedCellSize(1e6) >= 1e4);
});

test('the grid lies under the model, reaches past it and stays small', () => {
    for (const [width, height] of [
        [100, 83.5],
        [3, 5],
        [4000, 20],
        [50000, 50000],
    ]) {
        const box = model(width, height);
        const points = printBedLines(box);
        const bounds = new THREE.Box3().setFromArray(points);
        assert.ok(bounds.min.x < 0 && bounds.max.x > width);
        assert.ok(bounds.min.y < 0 && bounds.max.y > height);
        assert.ok(bounds.max.z < 0);
        assert.ok(points.length / 6 < 120, `${points.length / 6} lines for ${width} × ${height}`);
    }
});

test('the bed takes the size of each new model', () => {
    const bed = createPrintBed(true);
    const width = () => {
        bed.object.geometry.computeBoundingBox();
        return bed.object.geometry.boundingBox!.getSize(new THREE.Vector3()).x;
    };
    bed.place(model(100, 100));
    assert.equal(width(), 160);
    bed.place(model(20, 20));
    assert.equal(width(), 80);
    bed.dispose();
});
