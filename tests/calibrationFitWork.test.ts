import assert from 'node:assert/strict';
import test from 'node:test';

import {
    computeFrontlitCalibration,
    computeFrontlitCalibrationSession,
    computeFrontlitCalibrationSessionSliced,
    deriveChannelTds,
    predictOpacityLayersForTds,
    type FrontlitCalibrationInput,
    type FrontlitCalibrationSessionResult,
} from '../src/lib/calibration.ts';
import { formatHexRgb } from '../src/lib/colorSpace.ts';
import { referenceFit, referenceSessionJnd } from './helpers/referenceCalibrationFit.ts';
import { slowTest } from './helpers/slowTest.ts';

function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
}

/** Filaments whose reads follow the model at `jnd`, or are made up when `jnd` is undefined. */
function randomFilaments(seed: number, count: number, jnd?: number): FrontlitCalibrationInput[] {
    const random = seededRandom(seed);
    const byte = () => random() * 256;
    return Array.from({ length: count }, () => {
        const filamentColor = formatHexRgb(byte(), byte(), byte());
        const td = deriveChannelTds(filamentColor, 0.2 + random() * 0.8, random() * 1.25);
        const bases = ['#000000', '#ffffff', formatHexRgb(byte(), byte(), byte())];
        return {
            filamentColor,
            layerHeight: 0.08,
            firstLayerHeight: 0.2,
            maxLayers: 40,
            reads: bases.slice(0, 2 + Math.floor(random() * 2)).map((baseColor) => ({
                baseColor,
                opacityLayers:
                    (jnd && predictOpacityLayersForTds(filamentColor, td, 0.08, jnd, baseColor)) ||
                    1 + Math.floor(random() * 40),
            })),
        };
    });
}

/** Colors compared while `run` works. Each one needs three cube roots for its Lab value. */
function countColors<T>(run: () => T): { result: T; colors: number } {
    const original = Math.cbrt;
    let calls = 0;
    Math.cbrt = (value) => {
        calls++;
        return original(value);
    };
    try {
        return { result: run(), colors: calls / 3 };
    } finally {
        Math.cbrt = original;
    }
}

const withoutDates = (session: FrontlitCalibrationSessionResult | null) => ({
    ...session,
    results: session?.results.map((result) =>
        result.ok
            ? { ...result, calibration: { ...result.calibration, calibrationDate: '' } }
            : result
    ),
});

test('stopping hopeless candidates early never changes a wedge fit', () => {
    let fitted = 0;
    const inputs = [
        ...randomFilaments(1, 12),
        ...randomFilaments(2, 12, 2),
        // Single reads, where many candidates tie at zero, and reads at the ends of the wedge.
        ...randomFilaments(3, 4).map((input) => ({ ...input, reads: input.reads!.slice(0, 1) })),
        ...randomFilaments(4, 4).map((input) => ({
            ...input,
            reads: input.reads!.map((read, index) => ({ ...read, opacityLayers: index ? 40 : 1 })),
        })),
    ];
    for (const input of inputs) {
        const result = computeFrontlitCalibration(input);
        if (!result.ok) continue;
        fitted++;
        const { td, fitDiagnostics } = result.calibration;
        const expected = referenceFit(input)!;
        const label = JSON.stringify(input);
        assert.deepEqual(td, expected.td, label);
        assert.equal(fitDiagnostics!.opacityRmsLayers, expected.rmsLayers, label);
        assert.equal(fitDiagnostics!.selectivityStrength, expected.selectivityStrength, label);
        assert.deepEqual(fitDiagnostics!.selectivityRange, expected.selectivityRange, label);
    }
    assert.ok(fitted >= 24, `only ${fitted} inputs could be fitted`);
});

test('the session JND search finds the same JND and residual as the plain search', slowTest, () => {
    // The first set disagrees too much to move the JND; the second was read at another one.
    for (const [seed, jnd, source] of [
        [5, undefined, 'default'],
        [46, 1.5, 'session-fit'],
    ] as const) {
        const filaments = randomFilaments(seed, 2, jnd);
        const {
            jnd: found,
            jndSource,
            residual,
        } = computeFrontlitCalibrationSession({ filaments });
        assert.equal(jndSource, source);
        assert.deepEqual({ jnd: found, jndSource, residual }, referenceSessionJnd(filaments));
    }
});

test('changing one reading fits only that filament again', () => {
    const filaments = randomFilaments(8, 10, 2);
    const first = countColors(() => computeFrontlitCalibrationSession({ filaments }));
    const changed = structuredClone(filaments);
    changed[3].reads![0].opacityLayers += 1;
    const again = countColors(() => computeFrontlitCalibrationSession({ filaments: changed }));
    assert.ok(
        again.colors < first.colors / 5,
        `one changed reading compared ${again.colors} colors, the first fit ${first.colors}`
    );
    const same = countColors(() => computeFrontlitCalibrationSession({ filaments: changed }));
    assert.ok(same.colors < first.colors / 100);
});

test('a fit skips most of the colors the plain search compares', () => {
    const [input] = randomFilaments(9, 1, 2.2);
    const fast = countColors(() => computeFrontlitCalibration(input));
    const plain = countColors(() => referenceFit(input));
    assert.ok(
        fast.colors < plain.colors / 4,
        `compared ${fast.colors} colors, the plain search ${plain.colors}`
    );
});

test('the sliced session fit pauses between filaments, matches the direct one and stops when cancelled', async () => {
    const filaments = randomFilaments(10, 6, 2.4);
    const original = Math.cbrt;
    let calls = 0;
    let sinceLastPause = 0;
    let longestStep = 0;
    Math.cbrt = (value) => {
        calls++;
        sinceLastPause++;
        return original(value);
    };
    let sliced: FrontlitCalibrationSessionResult | null;
    let total: number;
    try {
        let checks = 0;
        const cancelled = await computeFrontlitCalibrationSessionSliced(
            { filaments: randomFilaments(11, 6, 2.4) },
            () => ++checks > 2
        );
        assert.equal(cancelled, null);
        const cancelledCalls = calls;
        calls = sinceLastPause = 0;
        sliced = await computeFrontlitCalibrationSessionSliced({ filaments }, () => {
            longestStep = Math.max(longestStep, sinceLastPause);
            sinceLastPause = 0;
            return false;
        });
        total = calls;
        assert.ok(cancelledCalls < total / 10, `${cancelledCalls} of ${total} calls`);
    } finally {
        Math.cbrt = original;
    }
    // About 20 JNDs for each of the 6 filaments, so one step is a small part of the work.
    assert.ok(longestStep < total / 20, `longest step ${longestStep} of ${total} calls`);
    assert.deepEqual(
        withoutDates(sliced),
        withoutDates(computeFrontlitCalibrationSession({ filaments }))
    );
});
