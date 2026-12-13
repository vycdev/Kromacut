import assert from 'node:assert/strict';
import test from 'node:test';

import type { Filament } from '../src/types/index.ts';
import type { AppearanceEffectiveOpticsModelV1 } from '../src/types/appearance.ts';
import * as optics from '../src/lib/effectiveOptics.ts';
import {
    makeEffectiveFilamentOptics,
    makeEffectiveOpticsModel,
} from './helpers/appearanceFixtures.ts';

const filaments: Filament[] = [
    { id: 'foundation', color: '#242b32', td: 0.36 },
    { id: 'rose', color: '#d86f91', td: 0.45 },
    { id: 'teal', color: '#2aa79d', td: 0.5 },
];

function truthModel(): AppearanceEffectiveOpticsModelV1 {
    const interaction = (
        foregroundFilamentId: string,
        substrateFilamentId: string,
        hdMultiplier: number
    ) => ({
        foregroundFilamentId,
        substrateFilamentId,
        hdMultiplier,
        sampleCount: 20,
        maxObservedThickness: 0.32,
    });
    return makeEffectiveOpticsModel({
        fingerprint: 'synthetic-truth',
        sampleCount: 81,
        baselineMeanDeltaE: 0,
        fittedMeanDeltaE: 0,
        crossValidationMeanDeltaE: 0,
        crossValidationP90DeltaE: 0,
        crossValidationSampleCount: 0,
        confidence: 1,
        filaments: [
            makeEffectiveFilamentOptics('foundation', 0.36, [0.29, 0.39, 0.46], [36, 43, 50], [29, 38, 48], 1.2, 81),
            makeEffectiveFilamentOptics('rose', 0.45, [0.58, 0.37, 0.5], [216, 111, 145], [207, 96, 139], 0.76, 81),
            makeEffectiveFilamentOptics('teal', 0.5, [0.41, 0.62, 0.53], [42, 167, 157], [33, 154, 147], 1.38, 81),
        ],
        substrateInteractions: [
            interaction('rose', 'foundation', 1.38),
            interaction('teal', 'rose', 0.68),
            interaction('foundation', 'teal', 1.22),
            interaction('foundation', 'rose', 1),
            interaction('rose', 'teal', 1),
            interaction('teal', 'foundation', 1),
        ],
    });
}

function recipes(length: number): string[][] {
    const ids = filaments.map((filament) => filament.id);
    const result: string[][] = [];
    const visit = (prefix: string[]) => {
        if (prefix.length === length) {
            result.push(prefix);
            return;
        }
        for (const id of ids) visit([...prefix, id]);
    };
    visit([]);
    return result;
}

async function syntheticInput() {
    const truth = truthModel();
    const samples = recipes(4).map((recipeFilamentIds, index) => {
        const measured = optics.predictEffectiveRecipeColor(
            truth,
            'foundation',
            recipeFilamentIds.map((filamentId) => ({ filamentId, thickness: 0.08 }))
        );
        assert.ok(measured);
        return {
            id: `sample-${index.toString().padStart(3, '0')}`,
            backingFilamentId: 'foundation',
            recipeFilamentIds,
            layerHeight: 0.08,
            measuredRgb: measured,
            weight: 1,
        };
    });
    return { filaments, matrixCount: 1, samples };
}

async function mutedSyntheticInput() {
    const observedFilaments: Filament[] = [
        { id: 'black', color: '#000000', td: 0.05 },
        { id: 'orange', color: '#d83400', td: 0.4 },
    ];
    // Deliberately synthetic colors, not samples extracted from a user's photo.
    // Both matrices obey the same simple linear-light, ordered-layer model;
    // only its effective pigment colors/HDs disagree with the display swatches.
    const truth = new Map([
        ['black', { color: [0, 0, 0] as const, hd: 0.08 }],
        ['orange', { color: [132, 82, 52] as const, hd: 0.5 }],
    ]);
    const samples = ['matrix-a', 'matrix-b'].flatMap((sourceMatrixId) =>
        Array.from({ length: 32 }, (_, index) => {
            const recipeFilamentIds = Array.from({ length: 5 }, (_, layer) =>
                index & (1 << layer) ? 'orange' : 'black'
            );
            let measuredRgb: [number, number, number] = [0, 0, 0];
            for (const filamentId of recipeFilamentIds) {
                const properties = truth.get(filamentId)!;
                measuredRgb = optics.blendEffectiveSrgb(
                    measuredRgb,
                    properties.color,
                    [properties.hd, properties.hd, properties.hd],
                    0.08
                );
            }
            return {
                id: `${sourceMatrixId}:${index.toString().padStart(2, '0')}`,
                sourceMatrixId,
                backingFilamentId: 'black',
                recipeFilamentIds,
                layerHeight: 0.08,
                measuredRgb,
                weight: 1,
            };
        })
    );
    return { filaments: observedFilaments, matrixCount: 2, samples };
}

test('grouped validation holds every source matrix out as an indivisible group', async () => {
    const input = await syntheticInput();
    const samples = input.samples.slice(0, 8).flatMap((sample) => [
        { ...sample, id: `matrix-a:${sample.id}`, sourceMatrixId: 'matrix-a' },
        { ...sample, id: `matrix-b:${sample.id}`, sourceMatrixId: 'matrix-b' },
    ]);

    const folds = optics.buildEffectiveOpticsValidationFolds(samples, 2);

    assert.ok(folds);
    assert.equal(folds.length, 2);
    const foldBySample = new Map(
        folds.flatMap((fold, foldIndex) => fold.map((sampleId) => [sampleId, foldIndex] as const))
    );
    assert.equal(new Set(samples.map((sample) => foldBySample.get(sample.id))).size, 2);
    assert.equal(
        new Set(
            samples
                .filter((sample) => sample.sourceMatrixId === 'matrix-a')
                .map((sample) => foldBySample.get(sample.id))
        ).size,
        1
    );
    assert.equal(
        new Set(
            samples
                .filter((sample) => sample.sourceMatrixId === 'matrix-b')
                .map((sample) => foldBySample.get(sample.id))
        ).size,
        1
    );
});

test('one-matrix validation keeps correlated terminal interaction recipes together', async () => {
    const input = await syntheticInput();

    const folds = optics.buildEffectiveOpticsValidationFolds(input.samples, 1);

    assert.ok(folds);
    assert.equal(folds.length, 4);
    const foldBySample = new Map(
        folds.flatMap((fold, foldIndex) => fold.map((sampleId) => [sampleId, foldIndex] as const))
    );
    const foldsByTerminalInteraction = new Map<string, Set<number | undefined>>();
    for (const sample of input.samples) {
        let substrate = sample.backingFilamentId;
        let previous = '';
        let interaction = '';
        for (const filamentId of sample.recipeFilamentIds) {
            if (filamentId === previous) continue;
            interaction = `${filamentId}\0${substrate}`;
            substrate = filamentId;
            previous = filamentId;
        }
        const assigned = foldsByTerminalInteraction.get(interaction) ?? new Set();
        assigned.add(foldBySample.get(sample.id));
        foldsByTerminalInteraction.set(interaction, assigned);
    }
    assert.ok(foldsByTerminalInteraction.size > folds.length);
    assert.ok(
        [...foldsByTerminalInteraction.values()].every((assignedFolds) => assignedFolds.size === 1)
    );
});

test('joint matrix fit improves predictions and moves every effective property toward stacked-PLA truth', async () => {
    const input = await syntheticInput();
    const fitted = optics.fitEffectiveOpticsFromMatrix(input);

    assert.equal(fitted.applied, true);
    assert.equal(fitted.sampleCount, 81);
    assert.equal(fitted.crossValidationSampleCount, 81);
    assert.ok(Number.isFinite(fitted.crossValidationMeanDeltaE));
    assert.ok(fitted.crossValidationMeanDeltaE > 0);
    assert.ok(fitted.crossValidationP90DeltaE >= fitted.crossValidationMeanDeltaE);
    assert.ok(
        fitted.fittedMeanDeltaE < fitted.baselineMeanDeltaE * 0.7,
        `${fitted.fittedMeanDeltaE} should materially improve ${fitted.baselineMeanDeltaE}`
    );

    const rose = fitted.filaments.find((entry) => entry.filamentId === 'rose');
    const teal = fitted.filaments.find((entry) => entry.filamentId === 'teal');
    assert.ok(rose && teal);
    assert.ok(Math.abs(rose.effectiveHdChannels[0] - 0.58) < Math.abs(0.45 - 0.58));
    assert.ok(
        Math.abs(rose.effectiveOpaqueColor[1] - 96) < Math.abs(rose.priorOpaqueColor[1] - 96)
    );
    assert.ok(Math.abs(rose.transmissionExponent - 0.76) < Math.abs(1 - 0.76));
    assert.ok(Math.abs(teal.transmissionExponent - 1.38) < Math.abs(1 - 1.38));

    const roseOverFoundation = fitted.substrateInteractions.find(
        (entry) =>
            entry.foregroundFilamentId === 'rose' && entry.substrateFilamentId === 'foundation'
    );
    const tealOverRose = fitted.substrateInteractions.find(
        (entry) => entry.foregroundFilamentId === 'teal' && entry.substrateFilamentId === 'rose'
    );
    assert.ok(roseOverFoundation && tealOverRose);
    assert.equal(roseOverFoundation.maxObservedThickness, 0.32);
    assert.equal(tealOverRose.maxObservedThickness, 0.24);
    assert.ok(
        Math.abs(roseOverFoundation.hdMultiplier - 1.38) < 0.38,
        `rose/foundation multiplier was ${roseOverFoundation.hdMultiplier}`
    );
    assert.ok(
        Math.abs(tealOverRose.hdMultiplier - 1) > 0.02,
        `teal/rose interaction should be fitted, got ${tealOverRose.hdMultiplier}`
    );
});

test('joint matrix fit is deterministic across input ordering and uses every sample', async () => {
    const input = await syntheticInput();
    const forward = optics.fitEffectiveOpticsFromMatrix(input);
    const reversed = optics.fitEffectiveOpticsFromMatrix({
        ...input,
        filaments: [...input.filaments].reverse(),
        samples: [...input.samples].reverse(),
    });

    assert.equal(forward.fingerprint, reversed.fingerprint);
    assert.deepEqual(forward, reversed);
    assert.equal(forward.sampleCount, input.samples.length);
});

test('matrix fit learns muted dark colors instead of retaining a saturated swatch prior', async () => {
    const input = await mutedSyntheticInput();
    const fitted = optics.fitEffectiveOpticsFromMatrix(input);

    assert.equal(fitted.applied, true);
    assert.equal(fitted.crossValidationSampleCount, input.samples.length);
    assert.ok(
        fitted.fittedMeanDeltaE < fitted.baselineMeanDeltaE * 0.25,
        `muted training error ${fitted.fittedMeanDeltaE} versus prior ${fitted.baselineMeanDeltaE}`
    );
    assert.ok(
        fitted.crossValidationMeanDeltaE < fitted.baselineMeanDeltaE * 0.35,
        `muted held-out matrix error ${fitted.crossValidationMeanDeltaE}`
    );
    // All five runs being orange is the thickest supported orange/black sample.
    // Assert its channels as well as the aggregate: improving brighter samples
    // must not conceal continued red/brown error on this diagnostic surface.
    const expected = input.samples.find((sample) =>
        sample.recipeFilamentIds.every((filamentId) => filamentId === 'orange')
    )!.measuredRgb;
    const prior = optics.predictEffectiveRecipeColor(
        optics.createPriorEffectiveOpticsModel(input.filaments),
        'black',
        [{ filamentId: 'orange', thickness: 0.4 }]
    );
    const predicted = optics.predictEffectiveRecipeColor(fitted, 'black', [
        { filamentId: 'orange', thickness: 0.4 },
    ]);
    assert.ok(prior && predicted);
    const maximumChannelError = (rgb: readonly number[]) =>
        Math.max(...rgb.map((value, channel) => Math.abs(value - expected[channel])));
    assert.ok(
        maximumChannelError(predicted) < maximumChannelError(prior) * 0.25,
        `muted patch error ${maximumChannelError(predicted)} versus prior ${maximumChannelError(prior)}`
    );
    // A coarse encoded-space bound, not a claim of exact pigment/HD recovery:
    // finite thin-layer measurements cannot uniquely identify every parameter.
    for (let channel = 0; channel < 3; channel++) {
        assert.ok(
            Math.abs(predicted[channel] - expected[channel]) < 255 * 0.1,
            `channel ${channel}: ${predicted[channel]} versus muted truth ${expected[channel]}`
        );
    }
});

test('unused profile filaments do not change the fitted predictions, support gate, or confidence', async () => {
    const input = await syntheticInput();
    const reference = optics.fitEffectiveOpticsFromMatrix(input);
    assert.equal(reference.applied, true);
    const observedIds = new Set(input.filaments.map((filament) => filament.id));

    // A small addition catches regularization denominators; 32 unused spools
    // also crosses the old all-profile sample/CV gate despite unchanged evidence.
    for (const unusedCount of [2, 32]) {
        const unusedFilaments: Filament[] = Array.from({ length: unusedCount }, (_, index) => ({
            id: `${index % 2 ? 'a' : 'z'}-unused-${index}`,
            color: index % 2 ? '#ee4411' : '#2244ee',
            td: index % 2 ? 0.08 : 1.2,
        }));
        const padded = optics.fitEffectiveOpticsFromMatrix({
            ...input,
            filaments: [...unusedFilaments, ...input.filaments],
        });
        assert.equal(padded.applied, true, `${unusedCount} unused spools: ${padded.gateReason}`);
        assert.equal(padded.gateReason, reference.gateReason);
        assert.equal(padded.confidence, reference.confidence);
        assert.equal(padded.crossValidationSampleCount, reference.crossValidationSampleCount);
        assert.equal(padded.crossValidationMeanDeltaE, reference.crossValidationMeanDeltaE);
        assert.equal(padded.crossValidationP90DeltaE, reference.crossValidationP90DeltaE);
        assert.equal(padded.fittedMeanDeltaE, reference.fittedMeanDeltaE);
        assert.deepEqual(
            padded.filaments
                .filter((filament) => observedIds.has(filament.filamentId))
                .map((filament) => ({
                    ...filament,
                    substrateHdChannels: filament.substrateHdChannels?.filter((substrate) =>
                        observedIds.has(substrate.substrateFilamentId)
                    ),
                })),
            reference.filaments
        );
        assert.deepEqual(padded.substrateInteractions, reference.substrateInteractions);
        for (const sample of input.samples) {
            const layers = sample.recipeFilamentIds.map((filamentId) => ({
                filamentId,
                thickness: sample.layerHeight,
            }));
            assert.deepEqual(
                optics.predictEffectiveRecipeColor(padded, sample.backingFilamentId, layers),
                optics.predictEffectiveRecipeColor(reference, sample.backingFilamentId, layers),
                `${unusedCount} unused spools changed ${sample.id}`
            );
        }
        for (const filament of padded.filaments.filter(
            (filament) => !observedIds.has(filament.filamentId)
        )) {
            assert.equal(filament.sampleCount, 0);
            for (let channel = 0; channel < 3; channel++) {
                assert.ok(
                    Math.abs(
                        filament.effectiveHdChannels[channel] - filament.priorHdChannels[channel]
                    ) <= 5e-9,
                    'an unused HD must stay at its prior, within serialized-model rounding'
                );
            }
            assert.deepEqual(filament.effectiveOpaqueColor, filament.priorOpaqueColor);
            assert.equal(filament.transmissionExponent, 1);
        }
    }
});

test('conflicting matrix families retain the prior instead of leaking across validation', async () => {
    const input = await syntheticInput();
    const conflicting = optics.fitEffectiveOpticsFromMatrix({
        ...input,
        matrixCount: 2,
        samples: input.samples.flatMap((sample) => [
            { ...sample, id: `matrix-a:${sample.id}`, sourceMatrixId: 'matrix-a' },
            {
                ...sample,
                id: `matrix-b:${sample.id}`,
                sourceMatrixId: 'matrix-b',
                measuredRgb: sample.measuredRgb.map((channel) => 255 - channel) as [
                    number,
                    number,
                    number,
                ],
            },
        ]),
    });

    assert.equal(conflicting.applied, false);
    assert.equal(conflicting.gateReason, 'no-improvement');
    assert.equal(conflicting.crossValidationSampleCount, input.samples.length * 2);
});

test('grouped validation rejects a fitted model with a materially worse tail', () => {

    assert.equal(
        optics.groupedValidationSupportsFit(
            { mean: 10, p90: 15, sampleCount: 64 },
            { mean: 9, p90: 15.31, sampleCount: 64 }
        ),
        false
    );
});

test('sparse matrix evidence remains on the existing HD and swatch priors', async () => {
    const input = await syntheticInput();
    const sparse = optics.fitEffectiveOpticsFromMatrix({
        ...input,
        samples: input.samples.slice(0, 5),
    });

    assert.equal(sparse.applied, false);
    assert.equal(sparse.gateReason, 'insufficient-samples');
    assert.equal(sparse.sampleCount, 5);
    assert.deepEqual(
        sparse.filaments.map((entry) => entry.effectiveHdChannels),
        sparse.filaments.map((entry) => entry.priorHdChannels)
    );
    assert.deepEqual(
        sparse.filaments.map((entry) => entry.effectiveOpaqueColor),
        sparse.filaments.map((entry) => entry.priorOpaqueColor)
    );
    assert.ok(sparse.filaments.every((entry) => entry.transmissionExponent === 1));
    assert.deepEqual(sparse.substrateInteractions, []);
});

test('nonlinear transmission is evaluated over a contiguous run', () => {
    const model = truthModel();
    const split = optics.predictEffectiveRecipeColor(model, 'foundation', [
        { filamentId: 'rose', thickness: 0.08 },
        { filamentId: 'rose', thickness: 0.08 },
    ]);
    const combined = optics.predictEffectiveRecipeColor(model, 'foundation', [
        { filamentId: 'rose', thickness: 0.16 },
    ]);
    assert.deepEqual(split, combined);
});

test('ordered substrate interaction only changes its matching material pair', () => {
    const model = truthModel();
    const roseOverFoundation = optics.effectiveSubstrateHdMultiplier(model, 'rose', 'foundation');
    const roseOverTeal = optics.effectiveSubstrateHdMultiplier(model, 'rose', 'teal');
    const reversePair = optics.effectiveSubstrateHdMultiplier(model, 'foundation', 'rose');

    assert.equal(roseOverFoundation, 1.38);
    assert.equal(roseOverTeal, 1);
    assert.equal(reversePair, 1);
});

test('Matrix transition support is bounded by the thickest observed run for that pair', () => {
    const model = truthModel();

    assert.equal(optics.effectiveOpticsSupportsTransition(model, 'rose', 'foundation', 0.32), true);
    assert.equal(optics.effectiveOpticsSupportsTransition(model, 'rose', 'foundation', 0.4), false);
    assert.equal(optics.effectiveOpticsSupportsTransition(model, 'rose', 'missing', 0.08), false);
});

test('Matrix recipe consumers continue from the supported boundary with conservative optics', () => {
    const model = truthModel();
    const rose = model.filaments.find((entry) => entry.filamentId === 'rose')!;
    const foundation = model.filaments.find((entry) => entry.filamentId === 'foundation')!;
    const limited = {
        ...model,
        substrateInteractions: model.substrateInteractions.map((interaction) =>
            interaction.foregroundFilamentId === 'rose' &&
            interaction.substrateFilamentId === 'foundation'
                ? { ...interaction, maxObservedThickness: 0.08 }
                : interaction
        ),
    };

    const predicted = optics.predictEffectiveRecipeColor(limited, 'foundation', [
        { filamentId: 'rose', thickness: 0.16 },
    ]);
    const boundary = optics.blendEffectiveSrgb(
        foundation.effectiveOpaqueColor,
        rose.effectiveOpaqueColor,
        rose.effectiveHdChannels,
        0.08,
        rose.transmissionExponent,
        optics.effectiveSubstrateHdMultiplier(limited, 'rose', 'foundation')
    );
    const expected = optics.blendEffectiveSrgb(
        boundary,
        rose.priorOpaqueColor,
        rose.fallbackHdChannels ?? rose.priorHdChannels,
        0.08,
        1,
        1
    );
    assert.deepEqual(predicted, expected);
});

test('transition transmission ratios agree with quotients inside support and across fallback', () => {
    const transition = optics.resolveEffectiveTransitionOptics(truthModel(), 'rose', 'foundation')!;

    for (const [start, end] of [
        [0, 0.08],
        [0.08, 0.24],
        [0.24, 0.4],
        [0.4, 0.56],
    ]) {
        const ratio = optics.effectiveTransitionTransmissionRatio(transition, start, end);
        const before = optics.effectiveTransitionTransmission(transition, start);
        const after = optics.effectiveTransitionTransmission(transition, end);
        assert.ok(ratio);
        for (let channel = 0; channel < 3; channel++) {
            assert.ok(
                Number.isFinite(ratio[channel]) && ratio[channel] >= 0 && ratio[channel] <= 1
            );
            assert.ok(
                Math.abs(ratio[channel] - after[channel] / before[channel]) < 1e-12,
                `channel ${channel}, ${start} -> ${end}: stable ratio must preserve the ordinary quotient`
            );
        }
    }
    const beforeBoundary = optics.effectiveTransitionTransmissionRatio(transition, 0.08, 0.32)!;
    const afterBoundary = optics.effectiveTransitionTransmissionRatio(transition, 0.32, 0.56)!;
    const combined = optics.effectiveTransitionTransmissionRatio(transition, 0.08, 0.56)!;
    for (let channel = 0; channel < 3; channel++) {
        assert.ok(
            Math.abs(combined[channel] - beforeBoundary[channel] * afterBoundary[channel]) < 1e-12
        );
    }
});

test('transition ratios retain a finite forward correction after absolute transmission underflows', () => {
    const transition = {
        ...optics.resolveEffectiveTransitionOptics(truthModel(), 'rose', 'foundation')!,
        hdChannels: [0.03, 0.025, 0.02] as const,
        transmissionExponent: 2,
        substrateHdMultiplier: 1,
        maxFittedThickness: 1,
    };
    const start = 0.56;
    const end = 0.5601;
    assert.deepEqual(optics.effectiveTransitionTransmission(transition, start), [0, 0, 0]);
    assert.deepEqual(optics.effectiveTransitionTransmission(transition, end), [0, 0, 0]);
    const ratio = optics.effectiveTransitionTransmissionRatio(transition, start, end);
    assert.ok(ratio);
    for (let channel = 0; channel < 3; channel++) {
        // Difference of squares is stable here even though both absolute
        // transmissions are zero: the short additional layer is not opaque.
        const hd = transition.hdChannels[channel];
        const expected = Math.pow(0.1, ((end - start) * (end + start)) / (hd * hd));
        assert.ok(Number.isFinite(ratio[channel]) && ratio[channel] > 0 && ratio[channel] < 1);
        assert.ok(Math.abs(ratio[channel] - expected) < 1e-12);
    }
    assert.deepEqual(
        optics.effectiveTransitionTransmissionRatio(transition, start, start),
        [1, 1, 1]
    );
});

test('transition ratios remain stable when the unsupported fallback transmission underflows', () => {
    const transition = {
        ...optics.resolveEffectiveTransitionOptics(truthModel(), 'rose', 'foundation')!,
        maxFittedThickness: 0.08,
        fallbackHdChannels: [0.05, 0.04, 0.025] as const,
    };
    const start = 40;
    const end = 40.08;
    assert.deepEqual(optics.effectiveTransitionTransmission(transition, start), [0, 0, 0]);
    assert.deepEqual(optics.effectiveTransitionTransmission(transition, end), [0, 0, 0]);
    const ratio = optics.effectiveTransitionTransmissionRatio(transition, start, end)!;
    for (let channel = 0; channel < 3; channel++) {
        assert.ok(Number.isFinite(ratio[channel]) && ratio[channel] > 0 && ratio[channel] < 1);
        const expected = Math.pow(0.1, (end - start) / transition.fallbackHdChannels[channel]);
        assert.ok(Math.abs(ratio[channel] - expected) < 1e-12);
    }
});

test('transition transmission ratios reject backwards, nonfinite, and invalid optical inputs', () => {
    const transition = optics.resolveEffectiveTransitionOptics(truthModel(), 'rose', 'foundation')!;
    for (const [start, end] of [
        [0.16, 0.08],
        [-0.08, 0],
        [NaN, 0.08],
        [0.08, Infinity],
        [Infinity, Infinity],
    ]) {
        assert.equal(
            optics.effectiveTransitionTransmissionRatio(transition, start, end),
            undefined
        );
    }
    for (const invalid of [
        { ...transition, hdChannels: [0, 0.3, 0.3] as const },
        { ...transition, fallbackHdChannels: [0.3, NaN, 0.3] as const },
        { ...transition, maxFittedThickness: -0.08 },
        { ...transition, maxFittedThickness: Infinity },
        { ...transition, transmissionExponent: 0 },
        { ...transition, substrateHdMultiplier: -1 },
    ]) {
        assert.equal(optics.effectiveTransitionTransmissionRatio(invalid, 0.08, 0.16), undefined);
    }
    assert.deepEqual(optics.effectiveTransitionTransmissionRatio(transition, 0, 0), [1, 1, 1]);
});
