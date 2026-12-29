import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildAchievableColorPalette,
    evaluateSequenceAgainstImage,
    hexToRgb,
    rgbToLab,
    type WeightedLab,
} from '../src/lib/autoPaintModel.ts';
import {
    createSequenceScorer,
    optimizeBeamSearch,
    optimizeExhaustive,
    type ScoringContext,
    type SequenceScorer,
} from '../src/lib/optimizer.ts';
import { createOrderLayers } from '../src/lib/orderLayers.ts';
import type { Filament } from '../src/types/index.ts';

/** Seeded random numbers from 0 to 1 (mulberry32). */
function seededRandom(seed: number) {
    let state = seed;
    const next = () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
    };
    const integer = (below: number) => Math.floor(next() * below);
    /** Grays and blues are where the color difference has its special cases. */
    const hex = () => {
        const kind = next();
        const [r, g, b] = [integer(256), integer(256), integer(256)];
        const rgb =
            kind < 0.2 ? [r, r, r] : kind < 0.4 ? [r >> 2, g >> 2, 155 + (b % 101)] : [r, g, b];
        return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    };
    return { next, integer, hex };
}

type Random = ReturnType<typeof seededRandom>;

function randomFilaments({ next, integer, hex }: Random, count: number): Filament[] {
    const filaments = Array.from({ length: count }, (_, index) => ({
        id: `f${index}`,
        color: next() < 0.2 ? ['#000000', '#ffffff'][integer(2)] : hex(),
        td: 0.05 + next() ** 2 * 2,
    }));
    // Two spools of one filament tie everywhere, so only their names decide.
    if (count > 1 && next() < 0.3) filaments[1] = { ...filaments[0], id: 'f1' };
    return filaments;
}

const randomTargets = ({ integer, hex }: Random, count: number): WeightedLab[] =>
    Array.from({ length: count }, () => ({
        ...rgbToLab(hexToRgb(hex())),
        weight: 1 + integer(5000),
    }));

function randomContext(random: Random, filaments: Filament[], colors: number): ScoringContext {
    const { next, integer } = random;
    return {
        imageColors: randomTargets(random, colors),
        layerHeight: [0.08, 0.12, 0.2, 0.07][integer(4)],
        firstLayerHeight: [0.2, 0.16, 0.1][integer(3)],
        transitionOpacity: [undefined, 0.8, 0.95][integer(3)],
        maxHeight: next() < 0.3 ? 0.5 + next() * 4 : undefined,
        baseFilament: next() < 0.3 ? filaments[integer(filaments.length)] : undefined,
    };
}

test('layers and limits agree with the full simulation of random orders', () => {
    let palettes = 0;
    let limits = 0;
    for (let seed = 1; seed <= 200; seed++) {
        const random = seededRandom(seed);
        const { next, integer } = random;
        const filaments = randomFilaments(random, 2 + integer(8));
        const context = randomContext(random, filaments, [1, 4, 30][seed % 3]);
        const layers = createOrderLayers(context)!;
        let order = [filaments[0]];
        for (let step = 0; step < 25; step++) {
            // Mostly orders that start like the last one, as in a search.
            const kept = next() < 0.8 ? order.length - integer(2) : integer(order.length);
            const filament = filaments[integer(filaments.length)];
            order = [...order.slice(0, Math.min(kept, 11)), filament];
            const expected = buildAchievableColorPalette(
                order,
                context.layerHeight,
                context.firstLayerHeight,
                context.maxHeight,
                context.transitionOpacity,
                undefined,
                undefined,
                undefined,
                context.baseFilament
            );
            const atLeast = layers.atLeast(order);
            const palette = layers.palette(order);
            const label = `seed ${seed}, step ${step}`;
            if (palette) {
                assert.deepEqual(palette, expected, label);
                palettes++;
            }
            if (atLeast > -Infinity) {
                const { score } = evaluateSequenceAgainstImage(expected, context.imageColors);
                assert.ok(atLeast < score, `${label}: ${atLeast} is not below ${score}`);
                limits++;
            }
        }
    }
    assert.ok(palettes > 2000 && limits > 2000, `${palettes} palettes, ${limits} limits`);
});

/** Count what a search scores; without limits it scores everything. */
function watched(scorer: SequenceScorer, useLimits: boolean) {
    const counts = { scored: 0 };
    const scoreSequence = Object.assign((order: Filament[]) => {
        counts.scored++;
        return scorer(order);
    }, scorer);
    if (!useLimits) scoreSequence.atLeast = () => -Infinity;
    return { scoreSequence, counts };
}

test('searches that skip hopeless orders find what scoring every order finds', () => {
    for (let seed = 1; seed <= 60; seed++) {
        const random = seededRandom(seed);
        const { integer } = random;
        const filaments = randomFilaments(random, 2 + integer(4));
        const context = randomContext(random, filaments, [1, 5, 40][seed % 3]);
        const maxExtraRepeats = seed % 4 === 0 ? 1 : 0;
        for (const search of [optimizeExhaustive, optimizeBeamSearch]) {
            const run = (useLimits: boolean) => {
                const { scoreSequence } = watched(createSequenceScorer(context), useLimits);
                return search(filaments, scoreSequence, {
                    algorithm: 'exact',
                    maxExtraRepeats,
                    beamWidth: 1 + (seed % 9),
                });
            };
            assert.deepEqual(run(true), run(false), `${search.name}, seed ${seed}`);
        }
    }
});

test('Exact scores few of its orders, and a wide search only what may stay in its beam', () => {
    const colors = ['#000000', '#ffffff', '#d62828', '#2a6fdb', '#f4c20d', '#2e9e4f', '#7a4b2a'];
    const spools = (count: number): Filament[] =>
        Array.from({ length: count }, (_, index) => ({
            id: `f${index}`,
            color: colors[index] ?? seededRandom(index).hex(),
            td: 0.3 + (index % 5) / 10,
        }));
    const context: ScoringContext = {
        imageColors: randomTargets(seededRandom(3), 40),
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
    };
    const exact = watched(createSequenceScorer(context), true);
    const found = optimizeExhaustive(spools(7), exact.scoreSequence, { algorithm: 'exact' });
    assert.equal(found.iterations, 13_699);
    assert.ok(exact.counts.scored < 13_699 / 10, `Exact scored ${exact.counts.scored}`);

    const beam = watched(createSequenceScorer(context), true);
    const wide = optimizeBeamSearch(spools(24), beam.scoreSequence, {
        algorithm: 'balanced',
        beamWidth: 10,
    });
    assert.ok(
        beam.counts.scored < wide.iterations * 0.7,
        `the beam scored ${beam.counts.scored} of ${wide.iterations}`
    );
});
