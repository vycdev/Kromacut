/**
 * Golden values for the color math that the shared `colorSpace` module unifies.
 *
 * These pin today's results, including near ties, so moving a feature onto a shared helper
 * cannot silently change what it computes. A value here changes only with an intended fix.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { srgbChannelsToLab } from '../src/lib/colorDifference.ts';
import { paletteColorLab } from '../src/lib/colorSpace.ts';
import { hexLuminance } from '../src/lib/colorUtils.ts';
import { nextBestColor } from '../src/lib/nextBestColor.ts';
import type { Filament } from '../src/types/index.ts';

type LabTuple = [number, number, number];

// [rgb, Auto-paint Lab (κ = 903.3), palette-mapping Lab (7.787)]
const LAB_GOLDENS: Array<[LabTuple, LabTuple, LabTuple]> = [
    [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
    ],
    [
        [0, 0, 9],
        [0.17809782598797952, 1.2515039034370483, -3.4061178108385493],
        [0.17809624867965823, 1.2514928195986457, -3.4060876448444297],
    ],
    [
        [0, 3, 0],
        [0.5882325462210893, -1.2016791470146337, 0.8589519104435561],
        [0.5882273365893269, -1.201668504444961, 0.858944303208653],
    ],
    [
        [8, 33, 27],
        [10.692320164263887, -11.606510701910475, 1.1757960073175866],
        [10.692320164263887, -11.606816080643664, 1.1757960073175866],
    ],
    [
        [20, 20, 20],
        [6.318954654052227, -0.00000272368708142956, 0.000001089474832571824],
        [6.318898690765131, -0.000002723662947956562, 0.00000108946518473374],
    ],
    [
        [128, 64, 200],
        [41.88532205262866, 53.523228531438676, -60.35832395124309],
        [41.88532205262866, 53.523228531438676, -60.35832395124311],
    ],
    [
        [255, 255, 255],
        [100.00000386666655, -0.000016666666158293708, 0.000006666666463317483],
        [100.00000386666655, -0.000016666666158293708, 0.000006666666463317483],
    ],
];

/**
 * `Math.pow` and `Math.cbrt` may differ in the last bits between platforms, so values match to
 * 1e-9: far tighter than the 1e-5 that separates the two conversions' constants.
 */
function assertLabClose(actual: LabTuple, expected: LabTuple, message: string) {
    for (let i = 0; i < 3; i++) {
        assert.ok(
            Math.abs(actual[i] - expected[i]) <= 1e-9,
            `${message}: [${actual}] differs from [${expected}]`
        );
    }
}

test('Auto-paint and palette-mapping Lab conversions keep their values', () => {
    for (const [[r, g, b], autoPaint, palette] of LAB_GOLDENS) {
        const lab = srgbChannelsToLab(r, g, b);
        assertLabClose([lab.L, lab.a, lab.b], autoPaint, `Auto-paint Lab of ${[r, g, b]}`);
        assertLabClose(
            paletteColorLab(r, g, b) as LabTuple,
            palette,
            `palette Lab of ${[r, g, b]}`
        );
    }
});

function nearest(target: LabTuple, candidates: LabTuple[]): number {
    let best = -1;
    let bestDistance = Infinity;
    candidates.forEach((lab, index) => {
        const distance =
            (lab[0] - target[0]) ** 2 + (lab[1] - target[1]) ** 2 + (lab[2] - target[2]) ** 2;
        if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
        }
    });
    return best;
}

test('the two Lab conversions break near ties differently, so they stay separate', () => {
    // Dark targets halfway between two palette colors: the dark-segment slope decides the winner.
    const cases: Array<{ target: LabTuple; palette: [LabTuple, LabTuple]; viaPalette: number }> = [
        {
            target: [0, 0, 9],
            palette: [
                [0, 0, 8],
                [0, 0, 10],
            ],
            viaPalette: 0,
        },
        {
            target: [0, 3, 0],
            palette: [
                [0, 0, 0],
                [0, 6, 0],
            ],
            viaPalette: 0,
        },
        {
            target: [0, 3, 0],
            palette: [
                [0, 1, 0],
                [0, 5, 0],
            ],
            viaPalette: 0,
        },
    ];
    const autoPaintLab = ([r, g, b]: LabTuple): LabTuple => {
        const lab = srgbChannelsToLab(r, g, b);
        return [lab.L, lab.a, lab.b];
    };
    const paletteLab = ([r, g, b]: LabTuple) => paletteColorLab(r, g, b);
    for (const { target, palette, viaPalette } of cases) {
        assert.equal(nearest(paletteLab(target), palette.map(paletteLab)), viaPalette);
        assert.equal(nearest(autoPaintLab(target), palette.map(autoPaintLab)), 1 - viaPalette);
    }
});

test('hexLuminance keeps its exact values, including equal-luma colors', () => {
    // These two colors have the same Rec. 709 luma in exact arithmetic; color ordering by
    // luminance depends on both evaluating to the very same double.
    assert.equal(hexLuminance('#fa0ac8'), 0.29310588235294116);
    assert.equal(hexLuminance('#045b7a'), 0.29310588235294116);
    assert.equal(hexLuminance('#000000'), 0);
    assert.equal(hexLuminance('#ffffff'), 1);
});

function filament(id: string, color: string, td: number): Filament {
    return { id, color, td };
}

const NEXT_BEST_GOLDENS: Array<{
    name: string;
    filaments: Filament[];
    swatches: Array<{ hex: string; count: number }>;
    expected: {
        hex: string;
        td: number;
        improvementPct: number;
        pixelsCaptured: number;
        isolationScore: number;
        baselineAvgDeltaE: number;
        totalPixels: number;
    };
}> = [
    {
        name: 'greys over black',
        filaments: [filament('black', '#000000', 1)],
        swatches: [
            { hex: '#888888', count: 1000 },
            { hex: '#eeeeee', count: 1 },
        ],
        expected: {
            hex: '#c9c9c9',
            td: 1,
            improvementPct: 99.9591164310072,
            pixelsCaptured: 1001,
            isolationScore: 0.8096500913274653,
            baselineAvgDeltaE: 56.74077024785339,
            totalPixels: 1001,
        },
    },
    {
        name: 'common chromatic color',
        filaments: [filament('black', '#000000', 1), filament('white', '#ffffff', 2)],
        swatches: [
            { hex: '#606060', count: 1 },
            { hex: '#808080', count: 1 },
            { hex: '#a0a0a0', count: 1 },
            { hex: '#c0c0c0', count: 1 },
            { hex: '#ff6666', count: 1000 },
            { hex: '#00ffff', count: 1 },
        ],
        expected: {
            hex: '#ff6666',
            td: 2,
            improvementPct: 99.91280766314968,
            pixelsCaptured: 1000,
            isolationScore: 0.7379563666223181,
            baselineAvgDeltaE: 65.54785974424252,
            totalPixels: 1005,
        },
    },
    {
        name: 'dark image colors',
        filaments: [
            filament('black', '#000000', 0.1),
            filament('white', '#ffffff', 0.5),
            filament('red', '#c0101a', 0.3),
        ],
        swatches: [
            { hex: '#0a0a12', count: 300 },
            { hex: '#101826', count: 200 },
            { hex: '#3a0d10', count: 150 },
            { hex: '#f0e0d0', count: 100 },
            { hex: '#204060', count: 80 },
        ],
        // Intended change: Next Best Color moved from its own Lab copy (7.787) to Auto-paint's
        // (κ = 903.3). Only dark colors move, by under 0.001: improvementPct was
        // 60.462695505872766 and baselineAvgDeltaE 8.227808533789227. The suggestion is the same.
        expected: {
            hex: '#204060',
            td: 0.1,
            improvementPct: 60.463260808607735,
            pixelsCaptured: 580,
            isolationScore: 0.30208741668091654,
            baselineAvgDeltaE: 8.227781912617381,
            totalPixels: 830,
        },
    },
    {
        name: 'orange beside red and blue',
        filaments: [filament('red', '#ff0000', 1.5), filament('blue', '#0000ff', 2.5)],
        swatches: [
            { hex: '#ff0000', count: 10 },
            { hex: '#0000ff', count: 10 },
            { hex: '#ff4400', count: 100 },
        ],
        expected: {
            hex: '#ff4400',
            td: 1.5,
            improvementPct: 100,
            pixelsCaptured: 100,
            isolationScore: 0.11242664097404785,
            baselineAvgDeltaE: 10.0446062786291,
            totalPixels: 120,
        },
    },
];

const close = (actual: number, expected: number, label: string) =>
    assert.ok(Math.abs(actual - expected) <= 1e-6, `${label}: ${actual} != ${expected}`);

for (const { name, filaments, swatches, expected } of NEXT_BEST_GOLDENS) {
    test(`Next Best Color keeps its suggestion for uncalibrated filaments: ${name}`, () => {
        const result = nextBestColor(filaments, swatches);
        assert.ok(result.candidate);
        assert.equal(result.candidate.hex, expected.hex);
        assert.equal(result.candidate.td, expected.td);
        assert.equal(result.candidate.pixelsCaptured, expected.pixelsCaptured);
        assert.equal(result.totalPixels, expected.totalPixels);
        close(result.candidate.improvementPct, expected.improvementPct, 'improvementPct');
        close(result.candidate.isolationScore, expected.isolationScore, 'isolationScore');
        close(result.baselineAvgDeltaE, expected.baselineAvgDeltaE, 'baselineAvgDeltaE');
    });
}
