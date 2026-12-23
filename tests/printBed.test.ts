import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
    createPrintBed,
    printBedCellSize,
    printBedLines,
    printerBedLines,
} from '../src/lib/printBed.ts';
import { bedFromPrintableArea, placeOnBed } from '../src/lib/printerBed.ts';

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

test('a print fits a bed as it lies or turned by 90 degrees', () => {
    const mk4 = { width: 250, depth: 210 };
    assert.deepEqual(placeOnBed(240, 100, mk4), { width: 250, depth: 210, fits: true });
    assert.deepEqual(placeOnBed(205, 240, mk4), { width: 210, depth: 250, fits: true });
    assert.deepEqual(placeOnBed(240, 240, mk4), { width: 250, depth: 210, fits: false });
    // 2560 pixels of 0.1 mm add up to a hair over 256.
    assert.ok(placeOnBed(256.00000000000006, 100, { width: 256, depth: 256 }).fits);
});

test('the bed is read from the corners a slicer saves', () => {
    const u1 = ['0.5x1', '270.5x1', '270.5x271', '0.5x271'];
    assert.deepEqual(bedFromPrintableArea(u1), { width: 270, depth: 270 });
    // The square around a delta's round bed would hold prints that do not fit.
    const round = Array.from({ length: 72 }, (_, i) => {
        const angle = (i * Math.PI) / 36;
        return `${130 * Math.cos(angle)}x${130 * Math.sin(angle)}`;
    });
    assert.equal(bedFromPrintableArea(round), undefined);
    const cutCorner = ['0x0', '220x0', '220x210', '210x220', '0x220'];
    assert.deepEqual(bedFromPrintableArea(cutCorner), { width: 220, depth: 220 });
    for (const area of [
        undefined,
        '',
        [],
        ['0x0', '256x0'],
        ['0x0', 'a', '1x1'],
        ['0', '1', '2'],
    ]) {
        assert.equal(bedFromPrintableArea(area), undefined);
    }
});

test('a chosen bed is drawn at its real size, centered under the model', () => {
    const { grid, edge } = printerBedLines(model(100, 80), { width: 256, depth: 256 });
    const bounds = new THREE.Box3().setFromArray(edge);
    assert.deepEqual(bounds.min.toArray().slice(0, 2), [-78, -88]);
    assert.deepEqual(bounds.max.toArray().slice(0, 2), [178, 168]);
    assert.ok(bounds.max.z < 0);
    assert.ok(new THREE.Box3().setFromArray(grid).max.x <= 178);
});
