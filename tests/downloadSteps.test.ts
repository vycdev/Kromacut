import assert from 'node:assert/strict';
import test from 'node:test';

import { downloadSteps } from '../src/lib/downloadSteps.ts';
import { trimDecimals } from '../src/lib/numberFormat.ts';
import type { ThreeDControlsStateShape } from '../src/types/index.ts';

const manual = {
    layerHeight: 0.1,
    slicerFirstLayerHeight: 0.2,
    pixelSize: 0.1,
    filaments: [],
    paintMode: 'manual',
    colorOrder: [0, 1, 2],
    colorSliceHeights: [0.4, 0.2, 0.2],
    filteredSwatches: ['#000000', '#888888', '#ffffff'].map((hex) => ({ hex, a: 255 })),
} as ThreeDControlsStateShape;

test('a single-nozzle print starts with a color and swaps at its layers', () => {
    assert.deepEqual(downloadSteps(manual), {
        kind: 'swaps',
        startColor: '#000000',
        swapLayers: [4, 6],
    });
});

test('one color needs no swaps', () => {
    assert.deepEqual(downloadSteps({ ...manual, colorOrder: [0] }), {
        kind: 'swaps',
        startColor: '#000000',
        swapLayers: [],
    });
});

test('Flat Paint and per-region stacks assign filaments to parts instead', () => {
    const autoPaint = { ...manual, paintMode: 'autopaint' as const };
    assert.deepEqual(downloadSteps({ ...autoPaint, flatPaint: true }), { kind: 'assign' });
    assert.deepEqual(
        downloadSteps({ ...autoPaint, regionStackPlan: {} } as ThreeDControlsStateShape),
        { kind: 'assign' }
    );
});

test('a multi-head print loads its heads and swaps only at checkpoints', () => {
    const state = {
        ...manual,
        paintMode: 'autopaint',
        multiHeadMode: true,
        filaments: ['A', 'B', 'C', 'D'].map((id) => ({ id, color: '#aaaaaa', td: 0.5 })),
        multiHeadWindows: [
            { windowStart: 0, windowEnd: 0 },
            { windowStart: 8, windowEnd: 8 },
        ],
        nozzleAssignments: [
            [0, 1],
            [0, 1],
        ],
        windowRunFilaments: [
            ['A', 'B'],
            ['C', 'D'],
        ],
    } as unknown as ThreeDControlsStateShape;
    assert.deepEqual(downloadSteps(state), { kind: 'heads', swapLayers: [9] });
});

test('print heights lose trailing zeros but keep real precision', () => {
    assert.equal(trimDecimals(0.12, 4), '0.12');
    assert.equal(trimDecimals(0.2, 4), '0.2');
    assert.equal(trimDecimals(0.125, 4), '0.125');
    assert.equal(trimDecimals(0.0625, 4), '0.0625');
    assert.equal(trimDecimals(0.03125, 6), '0.03125');
    assert.equal(trimDecimals(0.1 + 0.2, 6), '0.3');
    assert.equal(trimDecimals(10, 4), '10');
});

test('an Auto-paint print names its starting filament, which may share its color', () => {
    const state = {
        ...manual,
        paintMode: 'autopaint',
        autoPaintResult: {
            layers: [
                { filamentId: 'b', filamentColor: '#ffffff', startHeight: 0, endHeight: 0.4 },
                { filamentId: 'a', filamentColor: '#ffffff', startHeight: 0.4, endHeight: 0.6 },
            ],
        },
    } as unknown as ThreeDControlsStateShape;
    assert.deepEqual(downloadSteps(state), {
        kind: 'swaps',
        startColor: '#ffffff',
        startFilamentId: 'b',
        swapLayers: [4],
    });
});
