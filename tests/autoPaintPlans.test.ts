import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import {
    useAutoPaintWorker,
    type UseAutoPaintWorkerOptions,
    type UseAutoPaintWorkerResult,
} from '../src/hooks/useAutoPaintWorker.ts';
import type { AppearanceProfileV1 } from '../src/lib/appearanceProfile.ts';
import {
    generateAutoPaintLayers,
    importantAreaImageSwatches,
    runAutoPaint,
    type AutoPaintPlanRun,
    type AutoPaintRunRequest,
} from '../src/lib/autoPaintInputs.ts';
import { createAutoPaintPlanStore, planStackBytes } from '../src/lib/autoPaintPlans.ts';
import { importProfiles, parseProfileFile } from '../src/lib/profileManager.ts';
import { measureShadingBorders } from '../src/lib/shadingBorders.ts';
import { areaFromMask, countMarkedColors } from '../src/lib/importantArea.ts';
import type { Filament, Swatch } from '../src/types/index.ts';
import { slowTest } from './helpers/slowTest.ts';

const CALIBRATED = importProfiles(
    [],
    parseProfileFile(
        readFileSync('tests/assets/performance/8-colors-frontlit-2026-08-26/profile.kfil', 'utf8')
    )!
).imported![0];

/** The key the hook gives a run with these options. */
function keyOf(options: UseAutoPaintWorkerOptions): string {
    let result: UseAutoPaintWorkerResult | undefined;
    function Probe() {
        result = useAutoPaintWorker(options);
        return null;
    }
    renderToString(createElement(Probe));
    return result!.keyFor();
}

const COLORS = ['#202020', '#d8d8d8', '#b04030', '#3050b0'];
const IMAGE = { width: 8, height: 4, data: new Uint8ClampedArray(8 * 4 * 4).fill(255) };
for (let pixel = 0; pixel < 32; pixel++) {
    const color = Number.parseInt(COLORS[((pixel * pixel) % 7) % 4].slice(1), 16);
    IMAGE.data.set([color >> 16, (color >> 8) & 255, color & 255], pixel * 4);
}
const COUNTS = COLORS.map((hex) => {
    let count = 0;
    for (let pixel = 0; pixel < 32; pixel++) {
        if (IMAGE.data[pixel * 4] === Number.parseInt(hex.slice(1, 3), 16)) count++;
    }
    return { hex, count };
});
const markFirst = (pixels: number) =>
    areaFromMask(
        Uint8Array.from({ length: 32 }, (_, index) => (index < pixels ? 1 : 0)),
        8,
        4
    )!;
const swatches = (marked?: number): Swatch[] => {
    const markedCounts = marked && countMarkedColors(IMAGE.data, markFirst(marked));
    return COUNTS.map(({ hex, count }, index) => ({
        hex,
        a: 255,
        count,
        centerWeight: count * 0.5 + index,
        edgeWeight: count * 0.25 + index,
        ...(markedCounts && {
            markedCount: markedCounts.get(Number.parseInt(hex.slice(1), 16)) ?? 0,
        }),
    }));
};
const borders = (marked?: number) =>
    measureShadingBorders(IMAGE, COUNTS, marked ? markFirst(marked) : null);

const FILAMENTS: Filament[] = [
    { id: 'black', color: '#101010', td: 0.2 },
    { id: 'white', color: '#f0f0f0', td: 0.6, calibration: CALIBRATED.filaments[1].calibration },
    { id: 'red', color: '#c03020', td: 0.4 },
];
const BASE: UseAutoPaintWorkerOptions = {
    paintMode: 'autopaint',
    filaments: FILAMENTS,
    filtered: swatches(),
    layerHeight: 0.12,
    slicerFirstLayerHeight: 0.2,
    autoPaintMaxHeight: undefined,
    enhancedColorMatch: true,
    shadingBorders: borders(),
    preserveSeparation: false,
    separationMaxDeltaE: 6,
    failOnSeparationError: false,
    maxRepeatedSwaps: 0,
    transitionOpacity: 0.9,
    optimizerAlgorithm: 'balanced',
    optimizerSeed: undefined,
    regionWeightingMode: 'uniform',
    importantAreaStrength: 50,
    baseFilamentId: null,
    appearance: undefined,
};
type Change = Partial<UseAutoPaintWorkerOptions>;
const filamentChange = (change: Partial<Filament>, index = 1): Change => ({
    filaments: FILAMENTS.map((filament, at) =>
        at === index ? { ...filament, ...change } : filament
    ),
});
const swatchChange = (change: Partial<Swatch>, list = swatches()): Change => ({
    filtered: list.map((swatch, at) => (at === 1 ? { ...swatch, ...change } : swatch)),
});

test('every input of an Auto-paint search is part of the key its plan is kept under', () => {
    // A new option, filament field or swatch field does not compile here until it is listed.
    const options: Record<Exclude<keyof UseAutoPaintWorkerOptions, 'active'>, Change[]> = {
        paintMode: [{ paintMode: 'manual' }],
        filaments: [{ filaments: FILAMENTS.slice(0, 2) }, { filaments: [...FILAMENTS].reverse() }],
        filtered: [{ filtered: swatches().slice(1) }, { filtered: swatches().reverse() }],
        layerHeight: [{ layerHeight: 0.16 }],
        slicerFirstLayerHeight: [{ slicerFirstLayerHeight: 0.24 }],
        autoPaintMaxHeight: [{ autoPaintMaxHeight: 2 }, { autoPaintMaxHeight: 2.04 }],
        enhancedColorMatch: [{ enhancedColorMatch: false }],
        shadingBorders: [
            { shadingBorders: undefined },
            {
                shadingBorders: measureShadingBorders(
                    { ...IMAGE, width: 4, height: 8 },
                    COUNTS,
                    null
                ),
            },
        ],
        preserveSeparation: [{ preserveSeparation: true }],
        separationMaxDeltaE: [{ separationMaxDeltaE: 7 }],
        failOnSeparationError: [{ failOnSeparationError: true }],
        maxRepeatedSwaps: [{ maxRepeatedSwaps: 2 }],
        transitionOpacity: [{ transitionOpacity: 0.8 }],
        optimizerAlgorithm: (['fast', 'thorough', 'deep', 'exact'] as const).map(
            (optimizerAlgorithm) => ({ optimizerAlgorithm })
        ),
        optimizerSeed: [{ optimizerSeed: 0 }, { optimizerSeed: 1 }],
        regionWeightingMode: [{ regionWeightingMode: 'center' }, { regionWeightingMode: 'edge' }],
        // Without marks the strength changes nothing.
        importantAreaStrength: [],
        baseFilamentId: [{ baseFilamentId: 'black' }, { baseFilamentId: 'white' }],
        appearance: [{ appearance: CALIBRATED.appearance }],
    };
    const calibration = FILAMENTS[1].calibration!;
    const filament: Record<Exclude<keyof Filament, 'name' | 'brand' | 'slicer'>, Change[]> = {
        id: [filamentChange({ id: 'other' })],
        color: [filamentChange({ color: '#f0f0f1' })],
        td: [filamentChange({ td: 0.6000000000000001 })],
        calibration: [
            filamentChange({ calibration: undefined }),
            filamentChange({ calibration: CALIBRATED.filaments[2].calibration }),
            filamentChange({ calibration }, 0),
        ],
    };
    const sample = { geometryClass: 'unknown', interiorRadiusMm: 1 } as const;
    const swatch: Change[] = [
        swatchChange({ hex: '#d8d8d9' }),
        swatchChange({ count: 1 }),
        swatchChange({ sampleContext: sample }),
        swatchChange({ sampleContext: { ...sample, interiorRadiusMm: 2 } }),
    ];
    const differ = (cases: readonly Change[], base: Change = {}) => {
        const keys = [base, ...cases.map((change) => ({ ...base, ...change }))].map((change) =>
            keyOf({ ...BASE, ...change })
        );
        assert.equal(new Set(keys).size, keys.length);
    };
    differ([...Object.values(options), ...Object.values(filament), swatch].flat());

    // The weights of the image's center and edge count when they are asked for.
    differ([swatchChange({ centerWeight: 9 })], { regionWeightingMode: 'center' });
    differ([swatchChange({ edgeWeight: 9 })], { regionWeightingMode: 'edge' });

    // An important area: its colors, the borders it is on, and its strength.
    const marked: Change = { filtered: swatches(9), shadingBorders: borders(9) };
    differ(
        [
            { filtered: swatches(), shadingBorders: borders() },
            { filtered: swatches(12) },
            { shadingBorders: borders(12) },
            { importantAreaStrength: 70 },
            swatchChange({ markedCount: 0 }, swatches(9)),
            { ...swatchChange({ centerWeight: 9 }, swatches(9)), regionWeightingMode: 'center' },
        ],
        marked
    );

    // An id read from a file cannot pass for the rest of the list.
    const [first, second] = FILAMENTS.map(({ id, color, td }) => ({ id, color, td }));
    const joined = { ...second, id: `${first.id}:${first.color}:${first.td}:null;${second.id}` };
    differ([{ filaments: [joined] }], { filaments: [first, second] });
});

test('inputs with the same content have the same key', () => {
    const copy = structuredClone({ ...BASE, appearance: CALIBRATED.appearance });
    assert.equal(keyOf(copy), keyOf({ ...BASE, appearance: CALIBRATED.appearance }));
    // A name, brand or slicer setting does not start another search, and no plan holds it.
    const named = filamentChange({ name: 'Zed', brand: 'Zed', slicer: { profile: 'Zed' } });
    assert.equal(keyOf({ ...BASE, ...named }), keyOf(BASE));
    assert.deepEqual(runAutoPaint(requestOf({ ...BASE, ...named })), runAutoPaint(requestOf(BASE)));
});

/** The run the worker makes for these options. */
function requestOf(options: UseAutoPaintWorkerOptions): AutoPaintRunRequest {
    return {
        ...importantAreaImageSwatches(
            options.filtered,
            options.regionWeightingMode,
            options.importantAreaStrength
        ),
        filaments: options.filaments,
        layerHeight: options.layerHeight,
        firstLayerHeight: options.slicerFirstLayerHeight,
        maxHeight: options.autoPaintMaxHeight,
        enhancedColorMatch: options.enhancedColorMatch,
        maxRepeatedSwaps: options.maxRepeatedSwaps,
        optimizerOptions: {
            algorithm: options.optimizerAlgorithm,
            maxExtraRepeats: options.maxRepeatedSwaps,
            transitionOpacity: options.transitionOpacity,
            preserveSeparation: options.preserveSeparation,
            separationMaxDeltaE: options.separationMaxDeltaE,
            failOnSeparationError: options.failOnSeparationError,
            // Every run in the app has a new worker, and so an empty cache.
            cachingEnabled: false,
        },
        baseFilamentId: options.baseFilamentId,
        shadingBorders: options.shadingBorders,
        appearance: options.appearance,
    };
}

test('the plan kept from a run with marks is the plan without them', () => {
    for (const enhancedColorMatch of [true, false]) {
        const settings = { ...BASE, enhancedColorMatch };
        const plain = runAutoPaint(requestOf(settings));
        const marked = runAutoPaint(
            requestOf({ ...settings, filtered: swatches(9), shadingBorders: borders(9) })
        );
        assert.deepEqual(marked.plainResult, plain.result);
    }
});

test(
    'a calibration fit from an earlier plan gives the same plans as fitting again',
    slowTest,
    () => {
        const calibrated: UseAutoPaintWorkerOptions = {
            ...BASE,
            filaments: CALIBRATED.filaments,
            layerHeight: 0.08,
            slicerFirstLayerHeight: 0.4,
            optimizerAlgorithm: 'fast',
            appearance: CALIBRATED.appearance,
        };
        const first = runAutoPaint(requestOf(calibrated));
        // As it comes back from one worker and goes to the next.
        const kept = structuredClone(structuredClone(first.result).finalStack.appearanceModel);
        assert.equal(kept.effectiveOptics?.applied, true);
        assert.deepEqual(kept, first.appearanceModel);
        for (const change of [
            { shadingBorders: undefined },
            { enhancedColorMatch: false },
            { filtered: swatches().slice(1) },
            { baseFilamentId: CALIBRATED.filaments[1].id },
        ] satisfies Change[]) {
            const request = requestOf({ ...calibrated, ...change });
            assert.deepEqual(
                generateAutoPaintLayers(request, kept),
                generateAutoPaintLayers(request, first.appearanceModel)
            );
        }
    }
);

const EVIDENCE = JSON.stringify({ proofs: [] } as Partial<AppearanceProfileV1>);
/** A plan with as many colors as a store has to count. */
function plan(colors: number, plain?: AutoPaintPlanRun): AutoPaintPlanRun {
    const finalStack = {
        targetMappings: { length: colors },
        palette: [],
        appearanceModel: { exactAnchors: [], localEvidence: [], empiricalLuts: [] },
    };
    return {
        result: { finalStack },
        ...(plain && { plainResult: plain.result }),
    } as unknown as AutoPaintPlanRun;
}

test('a kept plan is only given back for its own inputs and evidence', () => {
    const store = createAutoPaintPlanStore();
    const one = plan(1);
    const two = plan(1);
    store.keep('key', EVIDENCE, one);
    store.keep('key', undefined, two);
    assert.equal(store.take('key', EVIDENCE), one);
    assert.equal(store.take('key', undefined), two);
    assert.equal(store.take('key', `${EVIDENCE} `), undefined);
    assert.equal(store.take('key2', EVIDENCE), undefined);
    const newer = plan(1);
    store.keep('key', EVIDENCE, newer);
    assert.equal(store.take('key', EVIDENCE), newer);
});

test('kept plans are bounded by count and size, and the one unused for longest goes first', () => {
    const has = (store: ReturnType<typeof createAutoPaintPlanStore>, keys: string) =>
        [...keys].filter((key) => store.take(key, undefined)).join('');
    const few = createAutoPaintPlanStore(3, 1e9);
    for (const key of 'abc') few.keep(key, undefined, plan(1));
    few.take('a', undefined);
    few.keep('d', undefined, plan(1));
    assert.equal(has(few, 'abcd'), 'acd');

    const size = planStackBytes(plan(100).result.finalStack);
    const small = createAutoPaintPlanStore(8, 2.5 * size);
    small.keep('a', undefined, plan(100));
    small.keep('b', undefined, plan(100));
    // One that never fits leaves the others alone.
    small.keep('x', undefined, plan(300));
    assert.equal(has(small, 'abx'), 'ab');
    small.keep('c', undefined, plan(100));
    assert.equal(has(small, 'abc'), 'bc');
    // The plan without marks is counted once, though two entries hold it.
    const plain = plan(100);
    small.keep('p', undefined, plain);
    small.keep('m', undefined, plan(100, plain));
    assert.equal(has(small, 'bcpm'), 'pm');
});
