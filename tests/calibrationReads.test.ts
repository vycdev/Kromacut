import assert from 'node:assert/strict';
import test from 'node:test';

import { computeFrontlitCalibration } from '../src/lib/calibration.ts';
import { recommendedCalibrationBaseIds } from '../src/lib/calibrationBases.ts';
import { summarizeWedgeReads, wedgePatchNumber } from '../src/lib/calibrationReads.ts';

const TARGETS = [
    { key: 'red::black', baseColor: '#101010' },
    { key: 'red::white', baseColor: '#f4f2ea' },
];

test('a wedge read is a whole patch number that exists on the printed wedge', () => {
    assert.equal(wedgePatchNumber('1', 12), 1);
    assert.equal(wedgePatchNumber(' 12 ', 12), 12);
    for (const text of [undefined, '', ' ', '0', '-3', '13', '120', '1.5', '1e3', 'abc']) {
        assert.equal(wedgePatchNumber(text, 12), null, String(text));
    }
});

test('impossible reads are reported and never reach the fit', () => {
    const summarize = (match: Record<string, string>, merge: Record<string, string> = {}) =>
        summarizeWedgeReads(TARGETS, match, merge, 12);

    assert.deepEqual(summarize({}), {
        reads: null,
        filled: 0,
        touched: false,
        outOfRange: false,
    });
    assert.deepEqual(summarize({ 'red::black': '6', 'red::white': '120' }), {
        reads: null,
        filled: 1,
        touched: true,
        outOfRange: true,
    });
    assert.equal(
        summarize({ 'red::black': '6', 'red::white': '7' }, { 'red::black': '40' }).reads,
        null
    );
    assert.deepEqual(
        summarize({ 'red::black': '6', 'red::white': '7' }, { 'red::black': '4' }).reads,
        [
            { baseColor: '#101010', opacityLayers: 6, mergeLayers: 4 },
            { baseColor: '#f4f2ea', opacityLayers: 7 },
        ]
    );
    assert.deepEqual(summarize({}, { 'red::black': '4' }), {
        reads: null,
        filled: 0,
        touched: true,
        outOfRange: false,
    });
});

test('merge reads change the confidence but not the fitted hiding distance', () => {
    const compute = (mergeLayers?: number) => {
        const result = computeFrontlitCalibration({
            filamentColor: '#ef3038',
            layerHeight: 0.08,
            firstLayerHeight: 0.2,
            maxLayers: 12,
            reads: [{ baseColor: '#101010', opacityLayers: 6, mergeLayers }],
        });
        assert.ok(result.ok);
        return result.calibration;
    };
    const plain = compute();
    const merged = compute(1);
    assert.deepEqual(merged.td, plain.td);
    assert.equal(merged.tdSingleValue, plain.tdSingleValue);
    assert.ok(merged.confidence < plain.confidence);
    assert.deepEqual(compute().confidence, plain.confidence);
});

test('recommended bases start with the darkest and never offer a base that cannot be read', () => {
    const filaments = [
        { id: 'white', color: '#f4f2ea', td: 0.9 },
        { id: 'black', color: '#101010', td: 0.1 },
        { id: 'red', color: '#ef3038', td: 0.5 },
    ];
    const bases = (id: string, count: number) =>
        recommendedCalibrationBaseIds(
            filaments.find((filament) => filament.id === id)!,
            filaments,
            0.08,
            12,
            count
        );
    assert.deepEqual(bases('red', 1), ['black']);
    assert.deepEqual(bases('red', 2), ['black', 'white']);
    assert.ok(!bases('black', 2).includes('black'));
});
