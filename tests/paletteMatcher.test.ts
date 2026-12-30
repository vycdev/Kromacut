import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildAchievableColorPalette,
    createSequenceScoringWorkspace,
    evaluateSequenceAgainstImage,
    hexToRgb,
    mapTargetsToPrintablePalette,
    rgbToLab,
    roundPrintableHeight,
    weightedErrorPercentileFromOrdered,
    weightedErrorPercentileInPlace,
    type AchievableColor,
    type WeightedLab,
} from '../src/lib/autoPaintModel.ts';
import { createShadingMatcher } from '../src/lib/keepShading.ts';
import { createPaletteMatcher } from '../src/lib/paletteMatcher.ts';
import type { Filament } from '../src/types/index.ts';

/** Seeded random numbers from 0 to 1 (mulberry32). */
function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
    };
}

const integer = (random: () => number, below: number) => Math.floor(random() * below);
const randomHex = (random: () => number) =>
    `#${integer(random, 0x1000000).toString(16).padStart(6, '0')}`;

function randomFilaments(random: () => number, count: number): Filament[] {
    const filaments = Array.from({ length: count }, (_, index) => ({
        id: `f${index}`,
        color: random() < 0.2 ? ['#000000', '#ffffff'][integer(random, 2)] : randomHex(random),
        td: 0.05 + random() ** 2 * 2,
    }));
    // Two spools of one filament score the same everywhere.
    if (count > 1 && random() < 0.3) filaments[1] = { ...filaments[0], id: 'f1' };
    return filaments;
}

const randomTargets = (random: () => number, count: number): WeightedLab[] =>
    Array.from({ length: count }, () => ({
        ...rgbToLab(hexToRgb(randomHex(random))),
        weight: random() < 0.3 ? 1 : 1 + integer(random, 5000),
    }));

/** Orders as the searches visit them: grown from the last one, changed inside, or unrelated. */
function nextOrder(random: () => number, filaments: Filament[], order: Filament[]): Filament[] {
    const next = [...order];
    const filament = filaments[integer(random, filaments.length)];
    const move = random();
    if (move < 0.5) next.push(filament);
    else if (move < 0.7) next.pop();
    else if (move < 0.9) next.splice(integer(random, next.length + 1), 1, filament);
    else next.splice(0, next.length, filament);
    const valid = next.filter(({ id }, index) => id !== next[index - 1]?.id).slice(0, 12);
    return valid.length > 0 ? valid : [filament];
}

/** Give some layers what measured filaments give them. */
function addEvidence(random: () => number, palette: AchievableColor[], targets: WeightedLab[]) {
    // Mostly the same for a layer in every stack, but the layers below can change it.
    return palette.map((entry): AchievableColor => {
        const trait =
            random() < 0.02 ? integer(random, 7) : Math.abs(Math.round(entry.lab.L * 1e6)) % 7;
        const confidence = trait < 4 ? { predictionConfidence: { confidence: trait / 4 } } : {};
        const target = targets[trait % targets.length];
        const anchor =
            trait === 6
                ? { exactAnchorId: 'anchor', lab: target, exactAnchorTargetLab: target }
                : {};
        return { ...entry, ...confidence, ...anchor } as AchievableColor;
    });
}

test('matching from the last stack gives exactly what matching each stack alone gives', () => {
    let compared = 0;
    for (let seed = 1; seed <= 150; seed++) {
        const random = seededRandom(seed);
        const filaments = randomFilaments(random, 1 + integer(random, 8));
        const targets = randomTargets(random, [1, 3, 16, 48, 300][integer(random, 5)]);
        const layerHeight = [0.07, 0.08, 0.12, 0.2][integer(random, 4)];
        const firstLayerHeight = [0.1, 0.2, 0.3][integer(random, 3)];
        const maxHeight = random() < 0.3 ? 0.3 + random() * 3 : undefined;
        const base = random() < 0.25 ? filaments[0] : undefined;
        const measured = random() < 0.4;
        const matcher = createPaletteMatcher(targets);
        const workspace = createSequenceScoringWorkspace();
        let order: Filament[] = [];
        for (let step = 0; step < 25; step++) {
            order = nextOrder(random, filaments, order);
            const built = buildAchievableColorPalette(
                order,
                layerHeight,
                firstLayerHeight,
                maxHeight,
                0.9,
                undefined,
                undefined,
                undefined,
                base
            );
            const palette = measured ? addEvidence(random, built, targets) : built;
            const label = `seed ${seed}, step ${step}`;
            assert.deepStrictEqual(
                evaluateSequenceAgainstImage(palette, targets, { matcher, workspace }),
                evaluateSequenceAgainstImage(palette, targets),
                label
            );
            assert.deepStrictEqual(
                matcher.map(palette),
                mapTargetsToPrintablePalette(palette, targets),
                label
            );
            compared++;
        }
    }
    assert.equal(compared, 3750);
});

test('a search over many orders matches only the layers that each one adds', () => {
    const random = seededRandom(7);
    const filaments = randomFilaments(random, 6);
    const targets = randomTargets(random, 64);
    const matcher = createPaletteMatcher(targets);
    const order: Filament[] = [];
    let orders = 0;
    let layers = 0;
    // Every order, each right after the one it extends, as Exact visits them.
    const visit = () => {
        if (order.length > 0) {
            const palette = buildAchievableColorPalette(order, 0.12, 0.2);
            matcher.map(palette);
            orders++;
            layers += palette.length;
        }
        for (const filament of filaments) {
            if (order.includes(filament)) continue;
            order.push(filament);
            visit();
            order.pop();
        }
    };
    visit();
    assert.equal(orders, 1956);
    // Matching each stack alone walks all its flat zones and compares about nine colors per target.
    assert.ok(matcher.work.nodes < layers * 0.4, `${matcher.work.nodes} of ${layers} layers`);
    const comparisons = matcher.work.colorDifferences / (orders * targets.length);
    assert.ok(comparisons < 2, `${comparisons} color differences per target and order`);
});

test('keeping border costs does not carry anything over to the next stack', () => {
    for (let seed = 1; seed <= 20; seed++) {
        const random = seededRandom(seed);
        const filaments = randomFilaments(random, 5);
        const targets = Array.from({ length: 12 }, () => {
            const hex = randomHex(random);
            return { ...rgbToLab(hexToRgb(hex)), hex, weight: 1 + integer(random, 100) };
        });
        const count = targets.length;
        const lengths = new Float64Array(count * count);
        for (let from = 0; from < count; from++) {
            for (let to = 0; to < from; to++) {
                lengths[from * count + to] = lengths[to * count + from] = integer(random, 50);
            }
        }
        const borders = {
            groupByHex: new Map(targets.map(({ hex }, index) => [hex, index])),
            groupCount: count,
            lengths,
            fingerprint: `${seed}`,
        };
        const kept = createShadingMatcher(targets, borders, filaments.length);
        let order: Filament[] = [];
        for (let step = 0; step < 8; step++) {
            order = nextOrder(random, filaments, order);
            const palette = buildAchievableColorPalette(order, 0.12, 0.2);
            const fresh = createShadingMatcher(targets, borders, filaments.length);
            assert.equal(kept.score(palette, step), fresh.score(palette, step));
            assert.deepStrictEqual(kept.map(palette), fresh.map(palette));
        }
    }
});

test('the error percentile is the one that sorting every error gives', () => {
    const random = seededRandom(3);
    for (let round = 0; round < 3000; round++) {
        // Few distinct values and weights make ties and sums that land right on the percentile.
        const coarse = random() < 0.5;
        const samples = Array.from({ length: 1 + integer(random, 60) }, () => ({
            value: coarse ? integer(random, 8) / 3 : random() ** 3 * 120,
            weight: coarse ? 0.1 : random() * 1000,
        }));
        const total = samples.reduce((sum, { weight }) => sum + weight, 0);
        const ordered = [...samples].sort((left, right) => left.value - right.value);
        for (const quantile of [0.95, 0.5]) {
            assert.equal(
                weightedErrorPercentileInPlace([...samples], quantile, total),
                weightedErrorPercentileFromOrdered(ordered, quantile, total)
            );
        }
    }
});

test('printable heights round exactly like their decimal text', () => {
    const random = seededRandom(5);
    const heights = [0, -0, -0.2, 1e-9, 5e-9, 0.000000015, 1e5, 1e12, NaN, Infinity];
    for (let index = 0; index < 50_000; index++) {
        heights.push(
            random() * 60,
            0.2 + integer(random, 500) * 0.12,
            (integer(random, 1e9) + 0.5) / 1e8
        );
    }
    for (const height of heights) {
        assert.equal(roundPrintableHeight(height), Number(height.toFixed(8)));
    }
});
