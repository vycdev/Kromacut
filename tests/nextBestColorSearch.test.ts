import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildBlendCurve,
    curveTransmissions,
    nextBestColor,
    resolvePairOptics,
    rgbToLinear,
    writeBlendCurve,
} from '../src/lib/nextBestColor.ts';
import {
    findBestCandidate,
    POINT_TOLERANCE,
    type CandidateSearch,
} from '../src/lib/nextBestColorSearch.ts';
import { formatHexRgb, parseHexRgb } from '../src/lib/colorSpace.ts';
import type { Filament } from '../src/types/index.ts';

function seededRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

/** A search over given points, with the plain sum the search has to agree with. */
function pointSearch(labs: number[], base: number[][], weights: number[], candidates: number[][]) {
    const distance = (color: number, points: number[]) => {
        let nearest = Infinity;
        for (let i = 0; i < points.length; i += 3) {
            nearest = Math.min(
                nearest,
                Math.hypot(
                    labs[3 * color] - points[i],
                    labs[3 * color + 1] - points[i + 1],
                    labs[3 * color + 2] - points[i + 2]
                )
            );
        }
        return nearest;
    };
    const reachable = weights.map((_, color) => distance(color, base.flat()));
    const gain = (candidate: number) =>
        weights.reduce(
            (total, weight, color) =>
                total +
                weight * Math.max(0, reachable[color] - distance(color, candidates[candidate])),
            0
        );
    const calls = { colorsRead: 0, scored: 0 };
    const search: CandidateSearch = {
        labs: new Proxy(Float64Array.from(labs), {
            get: (target, key) => {
                calls.colorsRead += 1 / 3;
                return Reflect.get(target, key);
            },
        }),
        reachable: Float64Array.from(reachable),
        weights: Float64Array.from(weights),
        writePoints: (candidate, out) => {
            out.set(candidates[candidate]);
            return candidates[candidate].length / 3;
        },
    };
    return {
        gain,
        calls,
        find: () =>
            findBestCandidate(
                candidates.length,
                Math.max(...candidates.map((points) => points.length / 3)),
                (candidate) => {
                    calls.scored++;
                    return gain(candidate);
                },
                () => search
            ),
    };
}

test('finds the same candidate as scoring them all', () => {
    // The first candidate has the most points, enough for a search instead of scoring them all.
    for (let seed = 1; seed <= 60; seed++) {
        const random = seededRandom(seed);
        // Every third case sits on a coarse grid, where colors repeat and gains tie.
        const step = seed % 3 === 0 ? 25 : 0;
        const point = () =>
            [100, 120, 120].map((size) => {
                const value = random() * size;
                return step ? Math.round(value / step) * step : value;
            });
        const colors = 1 + Math.floor(random() * (seed % 2 ? 40 : 300));
        const candidates = 170 + Math.floor(random() * 100);
        const { gain, find } = pointSearch(
            Array.from({ length: colors }, point).flat(),
            Array.from({ length: 1 + Math.floor(random() * 5) }, point),
            Array.from({ length: colors }, () => (step ? 1 : 1 + random() * 200)),
            Array.from({ length: candidates }, (_, index) =>
                Array.from({ length: index ? 1 + Math.floor(random() * 30) : 30 }, point).flat()
            )
        );
        const gains = Array.from({ length: candidates }, (_, index) => gain(index));
        assert.equal(find(), gains.indexOf(Math.max(...gains)), `seed ${seed}`);
    }
});

const FILAMENTS: Filament[] = [
    { id: 'black', color: '#000000', td: 0.158 },
    { id: 'white', color: '#ffffff', td: 0.193 },
    { id: 'red', color: '#d62828', td: 0.834 },
    { id: 'blue', color: '#2a6fdb', td: 0.639 },
];

test('the search points match the blend curves candidates are scored with', () => {
    const random = seededRandom(7);
    const channel = () => Math.floor(random() ** 2 * 256);
    for (let i = 0; i < 400; i++) {
        const [background, foreground] = [0, 1].map(() => ({
            color: formatHexRgb(channel(), channel(), channel()),
            td: 0.02 + random(),
        }));
        const optics = resolvePairOptics(foreground, background);
        const [r, g, b] = parseHexRgb(background.color)!;
        const curve = buildBlendCurve({ r, g, b }, optics);
        const written = new Float64Array(3 * (curve.length - 1));
        writeBlendCurve(
            rgbToLinear({ r, g, b }),
            rgbToLinear(optics.color),
            curveTransmissions(optics.hds),
            written,
            0
        );
        curve.slice(1).forEach((lab, index) => {
            const off = Math.hypot(
                lab.L - written[3 * index],
                lab.a - written[3 * index + 1],
                lab.b - written[3 * index + 2]
            );
            assert.ok(
                off < POINT_TOLERANCE / 10,
                `${background.color} ${foreground.color}: ${off}`
            );
        });
    }
});

/** Colors like a photo's: brightness with a slight tint, a few of them common. */
function photoColors(count: number) {
    const random = seededRandom(3);
    const colors = new Map<string, number>();
    while (colors.size < count) {
        const light = random() * 0.75;
        const hex = formatHexRgb(
            255 * (light + random() * 0.3),
            255 * (light + random() * 0.25),
            255 * (light + random() * 0.2)
        );
        if (!colors.has(hex)) colors.set(hex, Math.ceil(5000 * Math.exp(-6 * random())));
    }
    return [...colors].map(([hex, pixels]) => ({ hex, count: pixels }));
}

test('drops nearly every candidate without comparing it with every color', () => {
    // Structural, not timed: loose bounds or a late first good candidate would make the search
    // read far more colors, up to all of them for every candidate.
    const random = seededRandom(11);
    const near = (point: number[], by: number) =>
        point.map((value) => value + (random() - 0.5) * by);
    const base = [
        [0, 0, 0],
        [100, 0, 0],
    ];
    const colors = Array.from({ length: 3000 }, () => {
        const light = random() * 100;
        return near([light, 25 * Math.sin(light / 20), light / 3], 12);
    });
    // Each candidate reaches the colors between itself and the two points everyone has.
    const candidates = Array.from({ length: 1500 }, () => {
        const end = near(colors[Math.floor(random() * colors.length)], 30);
        return base.flatMap((start) =>
            Array.from({ length: 16 }, (_, step) =>
                end.map((value, axis) => value + ((start[axis] - value) * step) / 16)
            ).flat()
        );
    });
    const { find, calls } = pointSearch(
        colors.flat(),
        base,
        colors.map(() => 1 + random() * 100),
        candidates
    );
    find();
    const share = calls.colorsRead / (candidates.length * colors.length);
    assert.ok(calls.scored <= 3, `${calls.scored} candidates scored in full`);
    assert.ok(share < 0.1, `${(100 * share).toFixed(1)}% of all colors compared`);
});

test('keeps the suggestion of the exhaustive search for thousands of colors', () => {
    // Recorded with v4.6.0, which scored every candidate against every color.
    const { candidate, baselineAvgDeltaE, totalPixels } = nextBestColor(
        FILAMENTS,
        photoColors(3000)
    );
    assert.ok(candidate);
    assert.equal(candidate.hex, '#83aa75');
    assert.equal(candidate.td, 0.193);
    assert.equal(candidate.pixelsCaptured, 981591);
    assert.equal(totalPixels, 2438965);
    for (const [actual, expected] of [
        [candidate.improvementPct, 29.711308968770687],
        [candidate.isolationScore, 0.39535273453358694],
        [baselineAvgDeltaE, 14.913276780460166],
    ]) {
        assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} instead of ${expected}`);
    }
});
