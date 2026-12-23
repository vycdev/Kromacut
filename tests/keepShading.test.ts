import assert from 'node:assert/strict';
import test from 'node:test';
import { opaqueSwatches, resolveAutoPaintSettings } from '../cli/inputs.ts';
import { channelHdsForSubstrate } from '../src/lib/calibration.ts';
import { deltaE2000Lab } from '../src/lib/colorDifference.ts';
import { rgbToLab } from '../src/lib/colorSpace.ts';
import {
    DEFAULT_HEADLESS_AUTO_PAINT,
    DEFAULT_HEADLESS_PRINT_SETTINGS,
    planAutoPaintBuild,
    type HeadlessAutoPaintSettings,
} from '../src/lib/headlessBuild.ts';
import { areaFromMask } from '../src/lib/importantArea.ts';
import { createShadingMatcher } from '../src/lib/keepShading.ts';
import type { ProjectState } from '../src/lib/projectFile.ts';
import {
    groupSimilarColors,
    MAX_SHADING_GROUPS,
    measureShadingBorders,
} from '../src/lib/shadingBorders.ts';
import type { Filament } from '../src/types/index.ts';
import { makeFrontlitCalibration } from './helpers/appearanceFixtures.ts';

type Rgb = readonly [number, number, number];
interface TestImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

const BLACK: Filament = { id: 'black', color: '#151515', td: 0.06 };
const WHITE: Filament = { id: 'white', color: '#f4f4f4', td: 0.4 };
const RED: Filament = { id: 'red', color: '#c12e1f', td: 0.2 };
const BLUE: Filament = { id: 'blue', color: '#0a2989', td: 0.12 };

function image(width: number, height: number, colorAt: (x: number, y: number) => Rgb | null) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const color = colorAt(x, y);
            if (color) data.set([...color, 255], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

/** A skin-toned ball on a dark ground: nearby shades that color matching alone prints the same. */
const SHADES: Rgb[] = [
    [70, 38, 30],
    [112, 62, 48],
    [150, 88, 68],
    [186, 116, 90],
    [214, 148, 118],
    [236, 184, 154],
];
const ball = image(48, 48, (x, y) => {
    const distance = Math.hypot(x - 18, y - 18);
    return distance > 30 ? [24, 26, 34] : SHADES[SHADES.length - 1 - Math.floor(distance / 5.1)];
});

function plan(
    source: TestImage,
    filaments: Filament[],
    autoPaint: Partial<HeadlessAutoPaintSettings> = {}
) {
    const { state } = planAutoPaintBuild({
        image: source,
        filtered: opaqueSwatches(source),
        filaments,
        print: DEFAULT_HEADLESS_PRINT_SETTINGS,
        autoPaint: { ...DEFAULT_HEADLESS_AUTO_PAINT, optimizerSeed: 1, ...autoPaint },
    });
    return state.autoPaintResult!;
}

/** Each shade's printed color, darkest first. */
function printedShades(result: ReturnType<typeof plan>) {
    return SHADES.map((shade) => {
        const mapping = result.finalStack.targetMappings.find(({ targetColor }) =>
            targetColor.rgb.every((channel, index) => channel === shade[index])
        );
        assert.ok(mapping, String(shade));
        return mapping.predictedLab;
    });
}

const highestSurface = (result: ReturnType<typeof plan>) =>
    Math.max(...result.finalStack.targetMappings.map(({ projectedHeight }) => projectedHeight));

test('borders count where colors touch, not across transparency', () => {
    // Two red columns, a transparent one, then blue: red and blue never touch.
    const apart = image(4, 3, (x) => (x === 2 ? null : x < 2 ? [200, 0, 0] : [0, 0, 200]));
    const colors = [
        { hex: '#C80000', count: 6 },
        { hex: '#0000c8', count: 3 },
    ];
    const separate = measureShadingBorders(apart, colors);
    assert.equal(separate.groupCount, 2);
    assert.deepEqual([...separate.lengths], [0, 0, 0, 0]);

    const touching = measureShadingBorders(
        image(4, 3, (x) => (x < 2 ? [200, 0, 0] : [0, 0, 200])),
        colors
    );
    const red = touching.groupByHex.get('#c80000')!;
    const blue = touching.groupByHex.get('#0000c8')!;
    assert.equal(touching.lengths[red * 2 + blue], 3);
    assert.equal(touching.lengths[blue * 2 + red], 3);
    assert.notEqual(touching.fingerprint, separate.fingerprint);
});

test('borders of the marked area share its weight, so a marked face does not print flat (#451)', () => {
    // A small face of two shades on a wall whose own colors have far longer borders.
    const [light, dark, wall, trim]: Rgb[] = [
        [214, 148, 118],
        [186, 116, 90],
        [60, 90, 60],
        [230, 235, 230],
    ];
    const inFace = (x: number, y: number) => x >= 2 && x < 6 && y >= 2 && y < 6;
    const picture = image(40, 40, (x, y) =>
        inFace(x, y) ? (x < 4 ? light : dark) : x < 8 || x % 2 ? wall : trim
    );
    const area = areaFromMask(
        Uint8Array.from({ length: 1600 }, (_, i) => Number(inFace(i % 40, Math.floor(i / 40)))),
        40,
        40
    );
    const colors = opaqueSwatches(picture).map(({ hex, count }) => ({ hex, count: count! }));
    const borders = measureShadingBorders(picture, colors, area);
    const usual = measureShadingBorders(picture, colors);
    assert.equal(usual.marked, undefined);
    assert.equal(borders.fingerprint, usual.fingerprint);
    assert.deepEqual(borders.lengths, usual.lengths);
    // 4 pixels of border inside the face and 16 around it, each counted from both sides.
    assert.equal(
        borders.marked!.lengths.reduce((sum, length) => sum + length, 0),
        40
    );

    const lab = (rgb: Rgb) => rgbToLab([...rgb]);
    const hexOf = (rgb: Rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
    const targets = [light, dark, wall, trim].map((rgb) => ({
        ...lab(rgb),
        hex: hexOf(rgb),
        // The marked face has half of the weight, as at 50% strength.
        weight: 0.25,
    }));
    const palette = [light, [140, 80, 60], wall, trim].map((rgb, index) => ({
        height: index,
        lab: lab(rgb as Rgb),
        rgb: { r: rgb[0], g: rgb[1], b: rgb[2] },
    }));
    const printed = (markedShare: number) =>
        createShadingMatcher(targets, { ...borders, markedShare }, 4)
            .map(palette)
            .slice(0, 2)
            .map(({ paletteIndex }) => paletteIndex);
    assert.deepEqual(printed(0), [0, 0]);
    assert.deepEqual(printed(0.5), [0, 1]);
});

test('thousands of colors are grouped, and similar ones share a group', () => {
    const colors = Array.from({ length: 5000 }, (_, index) => ({
        lab: [index / 50, 0, 0],
        count: 1,
    }));
    const groups = groupSimilarColors(colors, MAX_SHADING_GROUPS);
    assert.equal(new Set(groups).size, MAX_SHADING_GROUPS);
    // Every group is one unbroken range of lightness.
    const changes = groups.filter((group, index) => index > 0 && group !== groups[index - 1]);
    assert.equal(changes.length, MAX_SHADING_GROUPS - 1);
    assert.deepEqual(groupSimilarColors(colors.slice(0, 3), MAX_SHADING_GROUPS), [0, 1, 2]);
});

test('Keep shading prints touching shades apart where color matching alone merges them', () => {
    const filaments = [BLACK, WHITE, RED, BLUE];
    const kept = printedShades(plan(ball, filaments));
    const closest = printedShades(plan(ball, filaments, { keepShading: false }));
    const steps = (shades: ReturnType<typeof printedShades>) =>
        shades.slice(1).map((shade, index) => shade[0] - shades[index][0]);
    const visible = (values: number[]) => values.filter((value) => value > 1.5).length;

    assert.ok(visible(steps(kept)) > visible(steps(closest)), `${steps(kept)} | ${steps(closest)}`);
    // A lighter shade never prints darker than the one it touches.
    assert.ok(
        steps(kept).every((step) => step > -1.5),
        `${steps(kept)}`
    );
});

test('Keep shading leaves colors near their closest match', () => {
    const { finalStack } = plan(ball, [BLACK, WHITE, RED, BLUE]);
    const surfaces = finalStack.palette.filter((entry) => entry.surfaceEligible !== false);
    for (const mapping of finalStack.targetMappings) {
        const [targetL, targetA, targetB] = mapping.targetLab;
        const error = ([L, a, b]: readonly number[]) =>
            deltaE2000Lab({ L, a, b }, { L: targetL, a: targetA, b: targetB });
        const closest = Math.min(...surfaces.map((entry) => error(entry.predictedLab)));
        // 18 units plus at most 5 for an uncertain prediction.
        assert.ok(error(mapping.predictedLab) <= closest + 23);
    }
});

test('two filaments print the darker one below', () => {
    for (const filaments of [
        [BLACK, WHITE],
        [WHITE, BLACK],
        [WHITE, BLUE],
    ]) {
        const { layers } = plan(ball, filaments);
        assert.notEqual(layers[0].filamentId, 'white');
        assert.equal(layers.at(-1)!.filamentId, 'white');
    }
});

test('two filaments keep a printable order when the darker one cannot go below', () => {
    const slowBlack = { ...BLACK, td: 0.6 };
    const clearWhite = { ...WHITE, td: 0.1 };
    const pixels = image(2, 1, (x) => (x === 0 ? [224, 224, 224] : [85, 85, 85]));
    const { layers } = plan(pixels, [slowBlack, clearWhite], { maxHeight: 0.6 });
    assert.equal(layers[0].filamentId, 'white');

    // Here the dark one alone would print, as one flat color.
    const halfBlack = { ...BLACK, td: 0.35 };
    const { finalStack } = plan(pixels, [halfBlack, clearWhite], { maxHeight: 0.6 });
    assert.equal(new Set(finalStack.targetMappings.map((m) => m.predictedColor.hex)).size, 2);
});

test('a filament no color uses adds no height or swap', () => {
    const logo = image(24, 24, (x) => (x < 8 ? null : x < 16 ? [193, 46, 31] : [120, 25, 18]));
    const result = plan(logo, [RED, WHITE]);
    assert.deepEqual(result.filamentOrder, ['red']);
    assert.equal(result.finalStack.swapSequence.length, 1);
    assert.equal(result.totalHeight, highestSurface(result));

    // The top band stops at the highest layer a color uses.
    const stripes = image(24, 24, (x) => (x < 12 ? [21, 21, 21] : [128, 128, 128]));
    const partly = plan(stripes, [BLACK, WHITE, RED, BLUE]);
    assert.equal(partly.totalHeight, highestSurface(partly));
    assert.equal(partly.autoHeight, partly.totalHeight);
});

test('a height limit never leaves a swap from a filament to itself', () => {
    const stripes = image(24, 24, (x) =>
        x < 8 ? [120, 60, 240] : x < 16 ? [240, 120, 240] : [0, 60, 240]
    );
    const { filamentOrder } = plan(stripes, [BLACK, WHITE, RED, BLUE], {
        maxHeight: 0.7,
        maxRepeatedSwaps: 2,
    });
    assert.ok(filamentOrder.every((id, index) => id !== filamentOrder[index - 1]));
});

test('a height limit the automatic print fits under changes nothing', () => {
    const colors: Rgb[] = [
        [200, 150, 140],
        [250, 80, 30],
        [180, 0, 120],
        [120, 100, 190],
    ];
    const stripes = image(32, 32, (x) => colors[x >> 3]);
    const filaments = [BLACK, WHITE, RED, BLUE];
    const automatic = plan(stripes, filaments);
    const limited = plan(stripes, filaments, { maxHeight: automatic.totalHeight });
    assert.deepEqual(limited.layers, automatic.layers);
    assert.deepEqual(limited.finalStack.targetMappings, automatic.finalStack.targetMappings);
    assert.equal(limited.autoHeight, automatic.totalHeight);
    // Per-region stacks get the same height to use, never more than what prints.
    for (const { finalStack } of [automatic, limited])
        assert.equal(finalStack.settings.printableMaxHeight, automatic.totalHeight);
    assert.equal(limited.compressionRatio, 1);
});

test('a height limit does not predict a measured color over one it squeezed out', () => {
    const black: Filament = { ...BLACK, color: '#000000' };
    const orange: Filament = {
        id: 'orange',
        color: '#d83400',
        td: 0.11,
        calibration: makeFrontlitCalibration([0.39, 0.11, 0.07], {
            filamentColor: '#d83400',
            channelSource: 'measured',
            reads: [{ baseColor: black.color, opacityLayers: 6, mergeLayers: 5 }],
        }),
    };
    const colors: Rgb[] = [
        [169, 107, 145],
        [58, 50, 67],
        [73, 231, 38],
    ];
    const filaments = [black, WHITE, orange, BLUE];
    const { transitionZones } = plan(
        image(3, 1, (x) => colors[x]),
        filaments,
        { maxHeight: 0.8 }
    );
    transitionZones.slice(1).forEach((zone, index) => {
        const filament = filaments.find(({ id }) => id === zone.filamentId)!;
        assert.deepEqual(
            zone.filamentTdChannels,
            channelHdsForSubstrate(filament, transitionZones[index].filamentColor)
        );
    });
});

test('two filaments over a Base layer add no band the image does not need', () => {
    const disc = image(24, 24, (x, y) =>
        Math.hypot(x - 12, y - 12) < 8 ? [193, 46, 31] : [244, 244, 244]
    );
    const { filamentOrder } = plan(disc, [WHITE, RED], { baseFilamentId: 'white' });
    assert.deepEqual(filamentOrder, ['white', 'red']);
});

test('the same image and settings give the same build', () => {
    const filaments = [BLACK, WHITE, RED, BLUE];
    const first = plan(ball, filaments, { optimizerSeed: undefined });
    const second = plan(ball, filaments, { optimizerSeed: undefined });
    assert.deepEqual(second.layers, first.layers);
    assert.deepEqual(second.finalStack.targetMappings, first.finalStack.targetMappings);
});

test('a photo with thousands of colors keeps a printed color for every one', () => {
    const photo = image(96, 96, (x, y) => [60 + x * 2, 40 + y * 2, 30 + ((x + y) >> 1)]);
    const result = plan(photo, [BLACK, WHITE, RED, BLUE]);
    assert.equal(result.finalStack.targetMappings.length, 96 * 96);
    assert.ok(result.finalStack.targetMappings.every(({ projectedHeight }) => projectedHeight > 0));
});

test('the command line picks one Detail option, and a project keeps its own', () => {
    const detail = (options: Record<string, boolean>, working3D?: object) => {
        const { settings } = resolveAutoPaintSettings(
            options,
            working3D && ({ working3D } as unknown as ProjectState)
        );
        return [
            settings.enhancedColorMatch && 'enhanced',
            settings.keepShading && 'shading',
            settings.preserveSeparation && 'separation',
            settings.heightDithering && 'dithering',
        ].filter(Boolean);
    };
    assert.deepEqual(detail({}), ['enhanced', 'shading']);
    assert.deepEqual(detail({ 'keep-shading': false }), ['enhanced']);
    assert.deepEqual(detail({ 'enhanced-match': false }), []);
    assert.deepEqual(detail({ 'preserve-separation': true }), ['enhanced', 'separation']);
    assert.deepEqual(detail({ 'height-dithering': true }), ['enhanced', 'dithering']);
    // A project saved before Keep shading builds as it did.
    assert.deepEqual(detail({}, {}), []);
    assert.deepEqual(detail({}, { enhancedColorMatch: true }), ['enhanced']);
    const separated = { enhancedColorMatch: true, preserveSeparation: true };
    assert.deepEqual(detail({}, separated), ['enhanced', 'separation']);
    // A flag replaces the project's choice, and Keep shading brings the matching it needs.
    assert.deepEqual(detail({ 'keep-shading': true }, separated), ['enhanced', 'shading']);
    assert.deepEqual(detail({ 'height-dithering': true }, separated), ['enhanced', 'dithering']);
    assert.deepEqual(detail({ 'keep-shading': true }, { heightDithering: true }), [
        'enhanced',
        'shading',
    ]);
    assert.deepEqual(detail({}, { enhancedColorMatch: true, keepShading: true }), [
        'enhanced',
        'shading',
    ]);
});
