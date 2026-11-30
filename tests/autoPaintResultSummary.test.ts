import assert from 'node:assert/strict';
import test from 'node:test';

import { loadViteModule } from './helpers/viteModule.ts';
import type { AppearancePredictionMethod } from '../src/types/appearance.ts';

type SummaryModule = typeof import('../src/lib/autoPaintResultSummary.ts');
type AutoPaintModule = typeof import('../src/lib/autoPaint.ts');
type ColorDifferenceModule = typeof import('../src/lib/colorDifference.ts');
type SummaryInput = Parameters<SummaryModule['summarizeAutoPaintResult']>[0];

const loadSummary = () => loadViteModule<SummaryModule>('/src/lib/autoPaintResultSummary.ts');

interface MappingSpec {
    id: string;
    target: [number, number, number];
    predicted: [number, number, number];
    weight: number;
    method?: AppearancePredictionMethod;
    confidence?: number;
}

/** A result with only the fields the summary reads; the rest of the snapshot is irrelevant here. */
function resultWith(
    mappings: MappingSpec[],
    {
        confidence = 0.74,
        coverage = 0.8,
        gateReason = 'insufficient-evidence',
    }: { confidence?: number; coverage?: number; gateReason?: string } = {}
): SummaryInput {
    return {
        confidence,
        confidenceFactors: {
            calibrationQuality: 0.8,
            filamentCoverage: coverage,
            compressionImpact: 1,
        },
        finalStack: {
            appearanceModel: { gateReason },
            targetMappings: mappings.map((mapping) => ({
                id: mapping.id,
                targetColor: { hex: `#${mapping.id}` },
                predictedColor: { hex: `#p${mapping.id}` },
                targetLab: mapping.target,
                predictedLab: mapping.predicted,
                usageWeight: mapping.weight,
                predictionConfidence:
                    mapping.method === undefined
                        ? undefined
                        : { method: mapping.method, confidence: mapping.confidence ?? 0.5 },
            })),
        },
    } as unknown as SummaryInput;
}

test('weighted percentiles follow image area, not color count', async () => {
    const { weightedPercentile } = await loadSummary();
    const entries = [
        { value: 1, weight: 0.9 },
        { value: 10, weight: 0.05 },
        { value: 20, weight: 0.05 },
    ];
    assert.equal(weightedPercentile(entries, 0.5), 1);
    assert.equal(weightedPercentile(entries, 0.9), 1);
    assert.equal(weightedPercentile(entries, 0.95), 10);
    assert.equal(weightedPercentile(entries, 1), 20);
    assert.equal(weightedPercentile([], 0.5), 0);
    assert.equal(weightedPercentile([{ value: 3, weight: 0 }], 0.5), 0);
});

test('summary uses CIEDE2000 per color, normalizes area, and sorts by area', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const { deltaE2000Lab } = await loadViteModule<ColorDifferenceModule>(
        '/src/lib/colorDifference.ts'
    );
    const summary = summarizeAutoPaintResult(
        resultWith([
            { id: 'small', target: [50, 0, 0], predicted: [60, 0, 0], weight: 1 },
            { id: 'large', target: [40, 10, 10], predicted: [41, 10, 10], weight: 3 },
        ])
    );

    assert.deepEqual(
        summary.colors.map((color) => color.id),
        ['large', 'small']
    );
    assert.equal(summary.colors[0].share, 0.75);
    assert.equal(summary.colors[1].share, 0.25);
    const largeDeltaE = deltaE2000Lab({ L: 40, a: 10, b: 10 }, { L: 41, a: 10, b: 10 });
    const smallDeltaE = deltaE2000Lab({ L: 50, a: 0, b: 0 }, { L: 60, a: 0, b: 0 });
    assert.equal(summary.colors[0].deltaE, largeDeltaE);
    assert.ok(Math.abs(summary.error.average - (0.75 * largeDeltaE + 0.25 * smallDeltaE)) < 1e-9);
    assert.equal(summary.error.median, largeDeltaE);
    assert.equal(summary.error.p95, smallDeltaE);
    assert.equal(summary.error.worst?.id, 'small');
    assert.equal(summary.qualityLabel, 'Good');
});

test('certainty is area weighted and counts each prediction method', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const summary = summarizeAutoPaintResult(
        resultWith([
            {
                id: 'a',
                target: [50, 0, 0],
                predicted: [50, 0, 0],
                weight: 3,
                method: 'exact',
                confidence: 0.9,
            },
            {
                id: 'b',
                target: [50, 0, 0],
                predicted: [50, 0, 0],
                weight: 1,
                method: 'simulated',
                confidence: 0.1,
            },
            {
                id: 'c',
                target: [50, 0, 0],
                predicted: [50, 0, 0],
                weight: 1,
                method: 'simulated',
                confidence: 0.2,
            },
        ])
    );
    assert.ok(Math.abs((summary.certainty ?? 0) - (0.6 * 0.9 + 0.2 * 0.1 + 0.2 * 0.2)) < 1e-9);
    assert.equal(summary.lowestCertainty, 0.1);
    assert.equal(summary.certaintyBand, 'medium');
    assert.deepEqual(summary.methodCounts, { exact: 1, interpolated: 0, fitted: 0, simulated: 2 });
});

test('certainty is unknown for snapshots without prediction confidence', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const summary = summarizeAutoPaintResult(
        resultWith([{ id: 'a', target: [50, 0, 0], predicted: [52, 0, 0], weight: 1 }])
    );
    assert.equal(summary.certainty, null);
    assert.equal(summary.certaintyBand, null);
    assert.equal(summary.colors[0].method, null);
});

test('next step asks to measure the largest simulated colors first', async () => {
    const { summarizeAutoPaintResult, MAX_NEXT_STEP_COLORS } = await loadSummary();
    const mappings: MappingSpec[] = [5, 4, 3, 2, 1].map((weight) => ({
        id: `s${weight}`,
        target: [50, 0, 0],
        predicted: [50, 0, 0],
        weight,
        method: 'simulated',
    }));
    mappings.push({
        id: 'm',
        target: [50, 0, 0],
        predicted: [50, 0, 0],
        weight: 10,
        method: 'exact',
    });
    const step = summarizeAutoPaintResult(resultWith(mappings)).nextStep;

    assert.equal(step.kind, 'measure-colors');
    if (step.kind !== 'measure-colors') return;
    assert.equal(step.colors.length, MAX_NEXT_STEP_COLORS);
    assert.deepEqual(
        step.colors.map((color) => color.id),
        ['s5', 's4', 's3']
    );
    assert.ok(Math.abs(step.share - 12 / 25) < 1e-9);
});

test('next step falls back to validation, then to adding a filament, then to nothing', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const measured: MappingSpec[] = [
        { id: 'a', target: [50, 0, 0], predicted: [50, 0, 0], weight: 1, method: 'exact' },
    ];
    assert.equal(
        summarizeAutoPaintResult(resultWith(measured, { gateReason: 'insufficient-heldout' }))
            .nextStep.kind,
        'complete-validation'
    );
    assert.equal(
        summarizeAutoPaintResult(resultWith(measured, { coverage: 0.4 })).nextStep.kind,
        'add-filament'
    );
    assert.equal(summarizeAutoPaintResult(resultWith(measured)).nextStep.kind, 'none');
});

test('summary of a real Auto-paint result covers every target and matches its predictions', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const { generateAutoLayers } = await loadViteModule<AutoPaintModule>('/src/lib/autoPaint.ts');
    const result = generateAutoLayers(
        [
            { id: 'black', color: '#000000', td: 0.05 },
            { id: 'white', color: '#ffffff', td: 0.6 },
        ],
        [
            { hex: '#202020', count: 60 },
            { hex: '#909090', count: 30 },
            { hex: '#f0f0f0', count: 10 },
        ],
        0.12,
        0.2
    );
    const summary = summarizeAutoPaintResult(result);
    const { deltaE2000Lab, rgbToLab } = await loadViteModule<ColorDifferenceModule>(
        '/src/lib/colorDifference.ts'
    );
    const rgb = (hex: string) =>
        [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) as [
            number,
            number,
            number,
        ];

    assert.equal(summary.colors.length, result.finalStack.targetMappings.length);
    assert.ok(Math.abs(summary.colors.reduce((sum, color) => sum + color.share, 0) - 1) < 1e-9);
    for (const color of summary.colors) {
        const mapping = result.finalStack.targetMappings.find((entry) => entry.id === color.id)!;
        assert.equal(color.predictedHex, mapping.predictedColor.hex);
        // Independent check of units and fields: recompute from the displayed sRGB hex
        // colors. Only the 8-bit rounding of the predicted swatch may differ.
        const fromHex = deltaE2000Lab(
            rgbToLab(rgb(color.targetHex)),
            rgbToLab(rgb(color.predictedHex))
        );
        assert.ok(
            Math.abs(fromHex - color.deltaE) < 0.5,
            `${color.targetHex}: summary ΔE ${color.deltaE} vs sRGB ${fromHex}`
        );
    }
    assert.ok(summary.error.median <= summary.error.p95);
    assert.ok(summary.error.p95 <= (summary.error.worst?.deltaE ?? 0));
    assert.equal(summary.quality, result.confidence);
});

test('pixel counts set the shares even when region priority reweights the targets', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    // Center priority gave the small color most of the optimizer weight.
    const result = resultWith([
        { id: '111111', target: [20, 0, 0], predicted: [20, 0, 0], weight: 9, method: 'simulated' },
        { id: 'eeeeee', target: [90, 0, 0], predicted: [90, 0, 0], weight: 1, method: 'simulated' },
    ]);
    const pixelCounts = new Map([
        ['#111111', 10],
        ['#eeeeee', 90],
    ]);
    const byArea = summarizeAutoPaintResult(result, { pixelCounts });
    assert.deepEqual(
        byArea.colors.map((color) => [color.id, color.share]),
        [
            ['eeeeee', 0.9],
            ['111111', 0.1],
        ]
    );
    // Without counts for every color, the stored weights are used instead.
    const partial = summarizeAutoPaintResult(result, { pixelCounts: new Map([['#111111', 10]]) });
    assert.equal(partial.colors[0].id, '111111');
    assert.equal(partial.colors[0].share, 0.9);
});

test('next step never names colors that cover none of the image', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    const step = summarizeAutoPaintResult(
        resultWith([
            {
                id: 'zero',
                target: [50, 0, 0],
                predicted: [50, 0, 0],
                weight: 0,
                method: 'simulated',
            },
            {
                id: 'kept',
                target: [50, 0, 0],
                predicted: [50, 0, 0],
                weight: 1,
                method: 'simulated',
            },
        ])
    ).nextStep;
    assert.equal(step.kind, 'measure-colors');
    if (step.kind !== 'measure-colors') return;
    assert.deepEqual(
        step.colors.map((color) => color.id),
        ['kept']
    );
});

test('colors without a prediction keep their area, so the others are not inflated', async () => {
    const { summarizeAutoPaintResult } = await loadSummary();
    // Edge priority gave the center color no weight, so the optimizer left it out.
    const summary = summarizeAutoPaintResult(
        resultWith([{ id: 'aaaaaa', target: [70, 0, 0], predicted: [70, 0, 0], weight: 1 }]),
        {
            pixelCounts: new Map([
                ['#aaaaaa', 2],
                ['#333333', 1],
            ]),
        }
    );
    assert.equal(summary.colors.length, 1);
    assert.ok(Math.abs(summary.colors[0].share - 2 / 3) < 1e-9);
    assert.deepEqual(summary.unmappedColors.length, 1);
    assert.equal(summary.unmappedColors[0].hex, '#333333');
    assert.ok(Math.abs(summary.unmappedColors[0].share - 1 / 3) < 1e-9);
});

test('routed builds take precedence over brightness mapping in the prediction basis', async () => {
    const { resultPredictionBasis } = await loadSummary();
    const basis = (enhancedColorMatch: boolean, multiHeadActive: boolean, regionStacks: boolean) =>
        resultPredictionBasis({ enhancedColorMatch, multiHeadActive, regionStacks });
    assert.equal(basis(true, false, false), 'match');
    assert.equal(basis(false, false, false), 'brightness');
    // Multi-head and Per-region stacks ignore Enhanced color matching when they build.
    assert.equal(basis(false, true, false), 'routed');
    assert.equal(basis(false, false, true), 'routed');
    assert.equal(basis(true, true, false), 'routed');
});
