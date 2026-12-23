/**
 * Auto-paint under a Max Height so low that some filaments of the planned order get no layer, or
 * some cannot be the bottom one.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAutoLayers, type AutoPaintImageSwatch } from '../src/lib/autoPaint.ts';
import { runAutoPaint } from '../src/lib/autoPaintInputs.ts';
import type { FrontlitCalibration } from '../src/lib/calibration.ts';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import { predictEffectiveAutoPaintColor } from '../src/lib/effectiveOptics.ts';
import type { AutoPaintRepeatLimit, Filament } from '../src/types/index.ts';
import { makeFilament, makeFrontlitCalibration } from './helpers/appearanceFixtures.ts';

const colors = (...hexes: string[]): AutoPaintImageSwatch[] =>
    hexes.map((hex) => ({ hex, count: 10 }));

const plan = (
    filaments: Filament[],
    imageSwatches: AutoPaintImageSwatch[],
    maxHeight: number,
    maxRepeatedSwaps: AutoPaintRepeatLimit
) =>
    runAutoPaint({
        filaments,
        imageSwatches,
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        maxHeight,
        enhancedColorMatch: true,
        maxRepeatedSwaps,
        optimizerOptions: { algorithm: 'balanced', maxExtraRepeats: maxRepeatedSwaps },
    }).result;

test('a filament squeezed out between two layers of another leaves no swap to itself', () => {
    const { finalStack, transitionZones, layers, filamentOrder, optimizerMetadata } = plan(
        [
            makeFilament('black', '#101010', 0.08),
            makeFilament('cyan', '#0086d6', 0.35),
            makeFilament('magenta', '#ec008c', 0.32),
            makeFilament('yellow', '#f4ee2a', 0.5),
            makeFilament('white', '#ffffff', 0.45),
        ],
        colors('#fae6eb', '#e1f0fa', '#f0fae1', '#fffaf0', '#dcdceb', '#f5e1fa'),
        0.5,
        2
    );
    assert.deepEqual(filamentOrder, ['black', 'cyan', 'white']);
    assert.equal(layers.length, 3);
    assert.equal(finalStack.swapSequence.length, 3);
    assert.equal(optimizerMetadata?.extraRepeatCount, 0, 'counts the repeats that print');

    // The joined zones still cover every layer.
    assert.equal(finalStack.zones.at(-1)?.endHeight, finalStack.totalHeight);
    for (const layer of finalStack.layers) {
        const zone = transitionZones[layer.zoneIndex];
        assert.equal(zone.filamentId, layer.filamentId);
        assert.ok(layer.startHeight >= zone.startHeight && layer.endHeight <= zone.endHeight);
    }
});

test('a measured filament is predicted over the color that prints below it', () => {
    // White was measured over red, where it covers fast. Over anything else it does not.
    const calibration: Partial<FrontlitCalibration> = {
        opacityLayers: 4,
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        tdSingleValue: 0.6,
        baseColor: '#c02020',
        filamentColor: '#ffffff',
        fitModelVersion: 'selectivity-v1',
        reads: [{ baseColor: '#c02020', opacityLayers: 4 }],
    };
    const filaments: Filament[] = [
        makeFilament('black', '#101010', 0.06),
        makeFilament('red', '#c02020', 0.25),
        {
            ...makeFilament('white', '#ffffff', 0.6),
            calibration: makeFrontlitCalibration([0.12, 0.12, 0.12], calibration),
        },
    ];
    for (const maxHeight of [0.32, 0.4, 0.48, 0.56]) {
        const { finalStack } = plan(filaments, colors('#bb66ff', '#ff88dd'), maxHeight, 2);
        finalStack.layers.forEach((layer, index) => {
            const printed = predictEffectiveAutoPaintColor(
                finalStack.appearanceModel.effectiveOptics!,
                finalStack.layers.slice(0, index + 1)
            )!;
            const error = deltaE2000(printed, [...layer.basePredictedColor.rgb]);
            assert.ok(error < 1, `${maxHeight} mm, layer ${index + 1}: off by ΔE ${error}`);
        });
    }
});

const separated = (
    filaments: Filament[],
    imageSwatches: AutoPaintImageSwatch[],
    algorithm: 'balanced' | 'exact',
    separationMaxDeltaE: number
) =>
    generateAutoLayers(filaments, imageSwatches, 0.08, 0.16, 0.5, true, false, {
        algorithm,
        maxExtraRepeats: 0,
        preserveSeparation: true,
        separationMaxDeltaE,
        failOnSeparationError: false,
    });

test('separation finds the order that fits although most filaments cannot be the bottom one', () => {
    const filaments = [
        makeFilament('sand', '#ccbb88', 1.2),
        makeFilament('cyan', '#77ffff', 0.6),
        makeFilament('purple', '#662288', 0.6),
        makeFilament('orange', '#ffaa33', 0.6),
        makeFilament('blue', '#3344ff', 0.05),
        makeFilament('green', '#006600', 0.6),
    ];
    const image = colors('#776655', '#bbff66', '#aa4433', '#ffdd55');
    for (const algorithm of ['balanced', 'exact'] as const) {
        const { colorSeparation, filamentOrder } = separated(filaments, image, algorithm, 8);
        assert.equal(colorSeparation?.uniquelyPreservedWithinThresholdCount, 1, algorithm);
        assert.equal(filamentOrder[0], 'blue', algorithm);
    }
});

test('separation blames the match limit, not the height, when an order fits', () => {
    const filaments = [
        makeFilament('clear', '#e0e0ff', 4),
        makeFilament('black', '#101010', 0.06),
        makeFilament('white', '#ffffff', 0.4),
    ];
    assert.throws(
        () => separated(filaments, colors('#00ff00', '#ff00ff'), 'balanced', 2),
        /No image colors can be preserved within ΔE 2/
    );
});
