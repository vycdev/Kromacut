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

/** The limit and the real score of a print in one color, a single layer thick. */
function limitAndScore(color: string, targets: Array<{ hex: string; weight: number }>) {
    const filament = { id: 'only', color, td: 0.01 };
    const imageColors = targets.map(({ hex, weight }) => ({ ...rgbToLab(hexToRgb(hex)), weight }));
    const layers = createOrderLayers({ imageColors, layerHeight: 0.2, firstLayerHeight: 0.2 })!;
    const palette = buildAchievableColorPalette([filament], 0.2, 0.2);
    assert.equal(palette.length, 1);
    return {
        limit: layers.atLeast([filament]),
        score: evaluateSequenceAgainstImage(palette, imageColors).score,
    };
}

test('a limit stays just below the real score, however near the colors are', () => {
    const { hex } = seededRandom(5);
    for (let index = 0; index < 2_000; index++) {
        const color = hex();
        const same = limitAndScore(color, [{ hex: color, weight: 1 }]);
        assert.ok(same.limit < same.score, `${color}: ${same.limit}, ${same.score}`);
        assert.ok(same.score - same.limit < 2e-6, `${color}: ${same.limit}, ${same.score}`);

        // Too light for the percentile, so the difference itself is all that counts.
        const other = hex();
        const far = limitAndScore(color, [
            { hex: color, weight: 96 },
            { hex: other, weight: 4 },
        ]);
        const label = `${color} and ${other}: ${far.limit}, ${far.score}`;
        assert.ok(far.limit < far.score, label);
    }
});

test('a limit takes the right percentile when exactly 5% of the image is a bad match', () => {
    const step = (value: number, ulps: number) => value * (1 + ulps * Number.EPSILON);
    for (const count of [20, 40, 60, 80, 100, 200, 256, 2_000, 5_000]) {
        for (const weight of [1, 0.1, 1 / 3, 1e-9, 1e15, 1 / count]) {
            for (const ulps of [-1, 0, 1]) {
                const targets = Array.from({ length: count }, (_, index) => ({
                    hex: index < Math.floor(count / 20) ? '#ffffff' : '#000000',
                    weight: index % 2 ? step(weight, ulps) : weight,
                }));
                const { limit, score } = limitAndScore('#000000', targets);
                assert.ok(limit < score, `${count} of ${weight} ${ulps}: ${limit}, ${score}`);
            }
        }
    }
});

test('an order that is a hair over the height limit is left to the full simulation', () => {
    const base = { id: 'base', color: '#000000', td: 0.1 };
    const middle = { id: 'middle', color: '#ffffff', td: 0.6 };
    const orderWith = (td: number) => [base, middle, { id: 'top', color: '#000000', td }];
    const context = {
        imageColors: randomTargets(seededRandom(9), 4),
        firstLayerHeight: 0.2,
        // Ends both zones between two layers.
        transitionOpacity: 0.8,
    };
    for (const layerHeight of [0.08, 0.12, 0.2]) {
        const at = (maxHeight?: number) =>
            createOrderLayers({ ...context, layerHeight, maxHeight })!;
        const layersOf = (td: number) => at().palette(orderWith(td))!.length;
        // The hiding distance where the top zone needs one layer more than it did.
        let [low, high] = [0.5, 0.5];
        while (layersOf(high) === layersOf(low)) high += 0.01;
        for (let step = 0; step < 60; step++) {
            const between = (low + high) / 2;
            if (layersOf(between) === layersOf(low)) low = between;
            else high = between;
        }
        const limit = at().palette(orderWith(low))!.at(-1)!.height;
        assert.equal(layersOf(high), layersOf(low) + 1);
        assert.equal(at(limit).palette(orderWith(high)), undefined);
        assert.equal(at(limit).atLeast(orderWith(high)), -Infinity);
        assert.ok(at(limit + layerHeight).atLeast(orderWith(high)) > 0);
    }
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
        const context = randomContext(random, filaments, [1, 20, 40][seed % 3]);
        // Equal amounts put the percentile right between two colors.
        if (seed % 2) for (const color of context.imageColors) color.weight = 1;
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
