/**
 * Layer snapping is one rule — boundaries sit on `first + n × layerHeight` — that used to be
 * restated at every call site. These tests pin each former copy's exact behavior against the
 * shared helpers, so exported geometry stays byte-identical.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { printableFirstLayerHeight, snapToPrintableGrid } from '../src/lib/colorSliceHeight.ts';
import { calibrationBaseHeight } from '../src/lib/generateCalibrationPrint.ts';
import { quantizeHeightMap } from '../src/lib/heightDithering.ts';
import { snapPreviewRangeHeight } from '../src/lib/previewLayerRange.ts';
import { matrixFoundationLayerThicknesses } from '../src/lib/stackMatrixCalibration.ts';

// Grids: a first layer equal to, thicker than, and (before clamping) thinner than the layer
// height, plus layer heights whose multiples carry float noise or more than 8 decimals.
const GRIDS = [
    { layerHeight: 0.2, first: 0.2 },
    { layerHeight: 0.08, first: 0.2 },
    { layerHeight: 0.1, first: 0.25 },
    { layerHeight: 0.12, first: 0.12 },
    { layerHeight: 0.07, first: 0.3 },
    { layerHeight: 0.123456789, first: 0.2 },
    { layerHeight: 0.04, first: 0.16 },
];

function heightsFor(layerHeight: number, first: number): number[] {
    const heights = [0, -1, first / 3, first - 1e-9, first, first + 1e-9, Infinity];
    for (let step = 0; step < 60; step++) {
        const boundary = first + step * layerHeight;
        heights.push(
            boundary,
            boundary + layerHeight * 0.25,
            boundary + layerHeight * 0.5,
            boundary + layerHeight * 0.5 + 1e-12,
            boundary + layerHeight * 0.75,
            boundary + 1e-15,
            Math.fround(boundary),
            Math.fround(boundary + layerHeight * 0.4)
        );
    }
    return heights;
}

const same = (actual: number, expected: number, label: string) =>
    assert.ok(Object.is(actual, expected), `${label}: ${actual} !== ${expected}`);

test('snapToPrintableGrid snaps to first + n × layerHeight and rounds float noise', () => {
    // Between grid steps: nearest boundary, halves round up.
    assert.equal(snapToPrintableGrid(0.3, 0.08, 0.2), 0.28);
    assert.equal(snapToPrintableGrid(0.32, 0.08, 0.2), 0.36);
    assert.equal(snapToPrintableGrid(0.33, 0.08, 0.2), 0.36);
    // Below the first layer: the first layer itself.
    assert.equal(snapToPrintableGrid(0.05, 0.08, 0.2), 0.2);
    assert.equal(snapToPrintableGrid(-5, 0.08, 0.2), 0.2);
    // A first layer thicker than the layer height offsets every later boundary.
    assert.equal(snapToPrintableGrid(0.66, 0.2, 0.3), 0.7);
    // Float noise: 0.2 + 3 × 0.07 is 0.41000000000000003 in raw arithmetic.
    assert.equal(0.2 + 3 * 0.07, 0.41000000000000003);
    assert.equal(snapToPrintableGrid(0.42, 0.07, 0.2), 0.41);
    assert.equal(
        snapToPrintableGrid(0.42, 0.07, 0.2, { roundTo8Decimals: false }),
        0.41000000000000003
    );
});

test('snapToPrintableGrid clamps to min and max, with min winning when they cross', () => {
    assert.equal(snapToPrintableGrid(5, 0.08, 0.2, { max: 1 }), 1);
    assert.equal(snapToPrintableGrid(0, 0.08, 0.2, { min: 0.5 }), 0.5);
    assert.equal(snapToPrintableGrid(0.3, 0.08, 0.2, { min: 0.6, max: 0.4 }), 0.6);
    assert.ok(Number.isNaN(snapToPrintableGrid(NaN, 0.08, 0.2)));
});

test('snapToPrintableGrid can read and return Float32 values', () => {
    const input = 0.2 + 0.08 * 0.4 + 1e-10;
    const snapped = snapToPrintableGrid(input, 0.08, 0.2, {
        roundTo8Decimals: false,
        float32: true,
    });
    assert.equal(snapped, Math.fround(0.2));
    assert.equal(Math.fround(snapped), snapped);
});

test('multi-head height snapping reads and returns Float32 on the grid', () => {
    for (const { layerHeight, first } of GRIDS) {
        const minimum = first * 1.5;
        const maximum = first + 17 * layerHeight + layerHeight / 3;
        for (const height of heightsFor(layerHeight, first)) {
            // multiHeadColorHeights mirrored the quantizer's Float32 storage by hand.
            const input = Math.fround(height);
            const multiHead = Math.fround(
                Math.max(
                    minimum,
                    Math.min(
                        maximum,
                        first + Math.round(Math.max(0, input - first) / layerHeight) * layerHeight
                    )
                )
            );
            same(
                snapToPrintableGrid(height, layerHeight, first, {
                    min: minimum,
                    max: maximum,
                    roundTo8Decimals: false,
                    float32: true,
                }),
                multiHead,
                `multi-head ${height}`
            );
        }
    }
});

test('quantizeHeightMap still lands on the raw Float32 grid, including a thick first layer', () => {
    const layerHeight = 0.07;
    const first = 0.3;
    const input = [0, 0.1, 0.3, 0.33, 0.336, 0.37, 0.405, 0.44 + 1e-9, 0.9, 5];
    for (const heightDithering of [false, true]) {
        const map = Float32Array.from(input);
        quantizeHeightMap(map, input.length, 1, {
            layerHeight,
            slicerFirstLayerHeight: first,
            minModelH: first,
            maxModelH: 0.72,
            heightDithering,
            ditherLineWidth: 0.4,
            pixelSize: 0.4,
        });
        const expected = [
            0,
            first,
            first,
            first,
            first + layerHeight,
            first + layerHeight,
            first + 2 * layerHeight,
            first + 2 * layerHeight,
            0.72,
            0.72,
        ].map(Math.fround);
        if (!heightDithering) {
            assert.deepEqual([...map], expected);
        } else {
            // Diffusion may move fractional pixels to the other neighbor, never off the grid.
            for (const [index, value] of map.entries()) {
                if (input[index] === 0) {
                    assert.equal(value, 0);
                    continue;
                }
                const steps = (value - first) / layerHeight;
                const onGrid =
                    Math.abs(steps - Math.round(steps)) < 1e-4 || value === Math.fround(0.72);
                assert.ok(onGrid, `pixel ${index} at ${value}`);
            }
        }
    }
});

test('snapPreviewRangeHeight snaps the 3D preview slider to physical layers', () => {
    assert.equal(snapPreviewRangeHeight(0.13, 2, 0.1, 0), 0.1);
    assert.equal(snapPreviewRangeHeight(0.16, 2, 0.1, 0), 0.2);
    assert.equal(snapPreviewRangeHeight(5, 2, 0.1, 0), 2);
    // A total between two layers: the slider ends there, not on the layer above it.
    assert.equal(snapPreviewRangeHeight(5, 1.96, 0.1, 0), 1.96);
    assert.equal(snapPreviewRangeHeight(5, 1.96, 0.1, 0.2), 1.96);
    assert.equal(snapPreviewRangeHeight(0.7, 2, 0, 0.2), 0.7);
    assert.equal(snapPreviewRangeHeight(0.09, 2, 0.08, 0.2), 0);
    assert.equal(snapPreviewRangeHeight(0.11, 2, 0.08, 0.2), 0.2);
    assert.equal(snapPreviewRangeHeight(0.23, 2, 0.08, 0.2), 0.2);
    assert.equal(snapPreviewRangeHeight(0.3, 2, 0.08, 0.2), 0.28);
});

test('call sites use the printable first layer, never one thinner than a regular layer', () => {
    // First layer thinner than the layer height: the printable first layer is one layer.
    assert.equal(printableFirstLayerHeight(0.2, 0.1), 0.2);
    assert.equal(printableFirstLayerHeight(0.08, 0.24), 0.24);
    assert.equal(
        calibrationBaseHeight({ baseLayers: 3, layerHeight: 0.2, firstLayerHeight: 0.1 }),
        0.2 + 2 * 0.2
    );
    assert.equal(
        calibrationBaseHeight({ baseLayers: 3, layerHeight: 0.08, firstLayerHeight: 0.24 }),
        0.24 + 2 * 0.08
    );
    assert.deepEqual(matrixFoundationLayerThicknesses(0.2, 0.1), [0.2]);
    assert.deepEqual(matrixFoundationLayerThicknesses(0.08, 0.24), [0.24]);
});
