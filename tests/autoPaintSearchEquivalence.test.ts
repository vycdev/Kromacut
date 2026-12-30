import assert from 'node:assert/strict';
import test from 'node:test';
import * as current from '../src/lib/autoPaint.ts';
import { autoPaintGoldenScenarios } from './autoPaintGoldenFixtures.ts';
import { loadAutoPaintScoringReference } from './helpers/autoPaintScoringReference.ts';
import { slowTest } from './helpers/slowTest.ts';

type AutoPaintModule = typeof import('../src/lib/autoPaint.ts');
let reference: Promise<AutoPaintModule> | undefined;

test('opposite hues keep the reference choice at the 180-degree boundary', async () => {
    const baseline = await (reference ??= loadAutoPaintScoringReference());
    const left = { L: 50, a: 100, b: 46 };
    const right = { L: 50, a: -100, b: -46 };
    assert.equal(current.deltaE2000Lab(left, right), baseline.deltaE2000Lab(left, right));
});

test('reusing rerank errors preserves exact scores through palette, anchor, and separation changes', async () => {
    const baseline = await (reference ??= loadAutoPaintScoringReference());
    const workspace = current.createSequenceScoringWorkspace();
    const targets = Array.from({ length: 80 }, (_, index) => ({
        L: 10 + index,
        a: ((index * 13) % 90) - 45,
        b: ((index * 19) % 80) - 40,
        weight: 1 + (index % 7),
    }));
    for (const size of [40, 5, 30, 1, 0, 20]) {
        const palette = Array.from({ length: size }, (_, index) => ({
            height: 0.2 + index * 0.12,
            lab: { L: 20 + index, a: ((index * 17) % 60) - 30, b: ((index * 7) % 70) - 35 },
            rgb: { r: index, g: index, b: index },
        }));
        for (const preserveSeparation of [false, true]) {
            const options = { preserveSeparation, separationMaxDeltaE: 12 };
            assert.deepEqual(
                current.evaluateSequenceAgainstImage(palette, targets, { ...options, workspace }),
                baseline.evaluateSequenceAgainstImage(palette, targets, options)
            );
        }
        if (palette.length) {
            Object.assign(palette[0], {
                exactAnchorId: 'anchor',
                exactAnchorTargetLab: targets[0],
            });
            assert.deepEqual(
                current.evaluateSequenceAgainstImage(palette, targets, { workspace }),
                baseline.evaluateSequenceAgainstImage(palette, targets)
            );
            Object.assign(palette[0], { surfaceEligible: false });
            assert.deepEqual(
                current.evaluateSequenceAgainstImage(palette, targets, { workspace }),
                baseline.evaluateSequenceAgainstImage(palette, targets)
            );
        }
    }
});

test('random searches of every tier find the plan of the full scorer', async () => {
    const baseline = await (reference ??= loadAutoPaintScoringReference());
    let state = 2026;
    const integer = (below: number) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 2 ** 32) * below);
    };
    const hex = () => `#${integer(0x1000000).toString(16).padStart(6, '0')}`;
    const tiers = ['fast', 'balanced', 'thorough', 'exact', 'simulated-annealing'] as const;
    for (let index = 0; index < 75; index++) {
        const algorithm = tiers[index % tiers.length];
        const filaments = Array.from(
            { length: 1 + integer(algorithm === 'thorough' ? 3 : 5) },
            (_, filament) => ({
                id: `f${filament}`,
                color: hex(),
                td: 0.05 + integer(60) / 100,
            })
        );
        // Two spools of one filament tie everywhere, so only their names decide.
        if (filaments.length > 1 && integer(3) === 0) {
            filaments[1] = { ...filaments[0], id: 'f1' };
        }
        const swatches = Array.from({ length: [1, 5, 20, 60][integer(4)] }, () => ({
            hex: hex(),
            count: 1 + integer(500),
        }));
        const maxRepeats = integer(3) === 0 ? 1 : 0;
        const maxHeight = index % 4 === 0 ? 1.2 + integer(20) / 10 : undefined;
        const generate = (module: AutoPaintModule) =>
            module.generateAutoLayers(
                filaments,
                swatches,
                [0.08, 0.12, 0.2][index % 3],
                [0.2, 0.3][index % 2],
                maxHeight,
                true,
                maxRepeats > 0,
                {
                    algorithm,
                    maxExtraRepeats: maxRepeats,
                    preserveSeparation: index % 7 === 0,
                    separationMaxDeltaE: 100,
                    failOnSeparationError: false,
                    cachingEnabled: false,
                },
                undefined,
                index % 5 === 0 ? filaments[0].id : null
            );
        assert.deepEqual(generate(current), generate(baseline), `plan ${index}, ${algorithm}`);
    }
});

test(
    'seed 12345 retains pre-optimization final stacks with and without repeats',
    slowTest,
    async () => {
        const baseline = await (reference ??= loadAutoPaintScoringReference());
        const filaments = [
            { id: 'white', color: '#ffffff', td: 0.677 },
            { id: 'black', color: '#000000', td: 0.05 },
            { id: 'green', color: '#00ff00', td: 0.885 },
            { id: 'yellow', color: '#ffff00', td: 0.556 },
        ];
        for (const [count, repeats] of [
            [16, 0],
            [16, 12],
            [1024, 0],
            [1024, 12],
        ] as const) {
            const swatches = Array.from({ length: count }, (_, index) => ({
                hex: `#${((((index + 12345) * 2654435761) >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`,
                count: 1 + (index % 5),
            }));
            const options = {
                algorithm: 'fast',
                seed: 12345,
                maxExtraRepeats: repeats,
                transitionOpacity: 0.8,
                cachingEnabled: false,
            } as const;
            const expected = baseline.generateAutoLayers(
                filaments,
                swatches,
                0.12,
                0.2,
                5,
                true,
                repeats > 0,
                options
            );
            const result = current.generateAutoLayers(
                filaments,
                swatches,
                0.12,
                0.2,
                5,
                true,
                repeats > 0,
                options
            );
            assert.deepEqual(result.finalStack, expected.finalStack);
            assert.equal(result.optimizerMetadata?.score, expected.optimizerMetadata?.score);
        }
    }
);

test(
    'existing image/profile fixtures retain baseline final stacks and scores with seed 12345',
    slowTest,
    async () => {
        const baseline = await (reference ??= loadAutoPaintScoringReference());
        const scenarios = autoPaintGoldenScenarios().filter(
            (scenario) => scenario.enhancedColorMatch
        );
        for (const scenario of scenarios) {
            const generate = (module: AutoPaintModule) =>
                module.generateAutoLayers(
                    scenario.filaments,
                    scenario.imageSwatches,
                    0.08,
                    0.16,
                    undefined,
                    true,
                    scenario.allowRepeatedSwaps,
                    {
                        algorithm: 'balanced',
                        seed: 12345,
                        cachingEnabled: false,
                    }
                );
            const expected = generate(baseline);
            const result = generate(current);
            assert.deepEqual(result.finalStack, expected.finalStack, scenario.name);
            assert.equal(
                result.optimizerMetadata?.score,
                expected.optimizerMetadata?.score,
                scenario.name
            );
        }
    }
);
