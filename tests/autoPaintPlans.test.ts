import assert from 'node:assert/strict';
import test from 'node:test';

import { importantAreaImageSwatches, type AutoPaintPlanRun } from '../src/lib/autoPaintInputs.ts';
import { createFinishedPlans } from '../src/lib/autoPaintPlans.ts';
import { areaFromMask } from '../src/lib/importantArea.ts';
import { measureShadingBorders } from '../src/lib/shadingBorders.ts';
import type { AutoPaintWorkerRequest } from '../src/workers/autoPaint.worker.ts';

type SearchRequest = Omit<AutoPaintWorkerRequest, 'id' | 'plainResult' | 'diagnostics'>;

const COLORS = [
    { hex: '#202020', count: 4, markedCount: 2 },
    { hex: '#d8d8d8', count: 4, markedCount: 1 },
];
const PIXELS = new Uint8ClampedArray(
    [0, 0, 1, 1, 1, 0, 1, 0].flatMap((color) => (color ? [216, 216, 216, 255] : [32, 32, 32, 255]))
);
/** What a search gets with everything on: an important area, calibration, limits and a seed. */
const REQUEST: SearchRequest = {
    layerHeight: 0.12,
    firstLayerHeight: 0.2,
    maxHeight: 2,
    enhancedColorMatch: true,
    maxRepeatedSwaps: 2,
    optimizerOptions: {
        algorithm: 'balanced',
        maxExtraRepeats: 2,
        transitionOpacity: 0.9,
        preserveSeparation: false,
        separationMaxDeltaE: 6,
        failOnSeparationError: false,
        seed: 7,
    },
    baseFilamentId: null,
    filaments: [
        { id: 'black', color: '#101010', td: 0.2 },
        {
            id: 'white',
            color: '#f0f0f0',
            td: 0.6,
            calibration: { samples: [{ thickness: 0.1, rgb: [1, 2, 3] }] } as never,
        },
    ],
    ...importantAreaImageSwatches(
        COLORS.map((color) => ({ ...color, sampleContext: { geometryClass: 'unknown' } }) as never),
        'uniform',
        50
    ),
    shadingBorders: measureShadingBorders(
        { data: PIXELS, width: 4, height: 2 },
        COLORS,
        areaFromMask(Uint8Array.of(1, 1, 1, 0, 0, 0, 0, 0), 4, 2)
    ),
    appearanceJson: JSON.stringify({ proofs: [], stackMatrices: [] }),
};

/** Only what a store looks at. */
const plan = (colors: number, plainColors?: number) => {
    const result = (length: number) => ({ finalStack: { targetMappings: { length } } });
    return {
        result: result(colors),
        ...(plainColors !== undefined && { plainResult: result(plainColors) }),
    } as unknown as AutoPaintPlanRun;
};

/** Calls `visit` with a changed copy of `value` for everything in it, one at a time. */
function eachChange(value: unknown, visit: (changed: unknown) => void): void {
    if (value instanceof Map) {
        const entries = [...value] as [unknown, unknown][];
        entries.forEach(([key, item], index) => {
            const change = (entry: [unknown, unknown]) =>
                visit(new Map(entries.with(index, entry)));
            change([`${String(key)} `, item]);
            eachChange(item, (changed) => change([key, changed]));
        });
        visit(new Map([...entries, ['added', undefined]]));
        visit(new Map(entries.slice(1)));
    } else if (value instanceof Float64Array) {
        value.forEach((number, index) => visit(value.with(index, number + 1)));
        visit(new Float64Array(value.length + 1));
    } else if (Array.isArray(value)) {
        value.forEach((item, index) => {
            eachChange(item, (changed) => visit(value.with(index, changed)));
        });
        visit([...value, undefined]);
        if (value.length > 0) visit(value.slice(1));
        if (value.length > 1) visit([...value].reverse());
    } else if (value && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) {
            eachChange(item, (changed) => visit({ ...value, [key]: changed }));
            const without: Record<string, unknown> = { ...value };
            delete without[key];
            visit(without);
            visit({ ...without, [`${key}2`]: item });
        }
        visit({ ...value, added: undefined });
    } else {
        visit(typeof value === 'number' ? value + Number.EPSILON * 8 : `${String(value)} `);
        visit(value === null ? undefined : null);
    }
}

test('a plan comes back only for a search with exactly the same content', () => {
    const plans = createFinishedPlans<SearchRequest>();
    const kept = plan(2);
    plans.keep('key', REQUEST, kept);
    assert.equal(plans.find('key', REQUEST), kept);
    assert.equal(plans.find('key', structuredClone(REQUEST)), kept);

    // Whatever a search gets, now or later, changing any part of it finds nothing.
    let changes = 0;
    eachChange(REQUEST, (changed) => {
        changes++;
        assert.equal(
            plans.find('key', changed as SearchRequest),
            undefined,
            JSON.stringify(changed)
        );
    });
    assert.ok(changes > 150, `${changes} changes`);
    // The key can only rule a plan out.
    assert.equal(plans.find('other key', REQUEST), undefined);
    // An object it cannot look into is never taken for another one.
    const dated = (time: number) => ({ ...REQUEST, date: new Date(time) }) as SearchRequest;
    plans.keep('key', dated(1), kept);
    assert.equal(plans.find('key', dated(1)), undefined);
});

test('only the last two plans are kept, and large ones make room', () => {
    const request = (seed: number): SearchRequest => ({ ...REQUEST, maxHeight: seed });
    const found = (plans: ReturnType<typeof createFinishedPlans<SearchRequest>>, max: number) =>
        Array.from({ length: max }, (_, index) => index + 1).filter(
            (seed) => plans.find('key', request(seed)) !== undefined
        );
    const plans = createFinishedPlans<SearchRequest>(100);
    plans.keep('key', request(1), plan(10));
    plans.keep('key', request(2), plan(10));
    plans.keep('key', request(3), plan(10));
    assert.deepEqual(found(plans, 3), [2, 3]);
    // Going back and forth keeps both.
    plans.find('key', request(2));
    plans.keep('key', request(4), plan(10));
    assert.deepEqual(found(plans, 4), [2, 4]);

    plans.keep('key', request(5), plan(60));
    assert.deepEqual(found(plans, 5), [4, 5]);
    // A search for one that will not fit beside them makes room first, the oldest going first.
    plans.makeRoom(30);
    assert.deepEqual(found(plans, 5), [4, 5]);
    plans.makeRoom(31);
    assert.deepEqual(found(plans, 5), [5]);
    plans.makeRoom(101);
    assert.deepEqual(found(plans, 5), []);
    // Two that do not fit together leave the latest, and one that never fits is not kept.
    plans.keep('key', request(6), plan(30, 30));
    assert.deepEqual(found(plans, 6), [6]);
    plans.keep('key', request(7), plan(51, 50));
    assert.deepEqual(found(plans, 7), []);
});
