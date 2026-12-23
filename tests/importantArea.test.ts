import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { opaqueSwatches } from '../cli/inputs.ts';
import {
    areaAfterStep,
    areaForSize,
    areaFromMask,
    countMarkedColors,
    decodeArea,
    encodeArea,
    maskFromArea,
    moveArea,
    resizeArea,
    type ImportantArea,
} from '../src/lib/importantArea.ts';
import {
    generateAutoPaintLayers,
    fitAutoPaintAppearanceModel,
    importantAreaImageSwatches,
    weightAutoPaintImageSwatches,
    type AutoPaintRunRequest,
} from '../src/lib/autoPaintInputs.ts';
import {
    DEFAULT_HEADLESS_AUTO_PAINT,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
    type HeadlessAutoPaintSettings,
} from '../src/lib/headlessBuild.ts';
import {
    importantAreaAt,
    recordGrownCanvas,
    recordHistoryOp,
    isMarkStep,
    recordMarkStep,
    recordTouchUpTool,
} from '../src/lib/historySteps.ts';
import { historyTimeline } from '../src/lib/historyTimeline.ts';
import {
    decodeProject,
    encodeProject,
    readProjectState,
    type ProjectHistory,
} from '../src/lib/projectFile.ts';
import { renderBuiltPicture, summarizeBuiltPicture } from '../src/lib/builtPicture.ts';
import type { Swatch } from '../src/types/index.ts';

/** An area from rows of text, `#` where marked. */
function area(...rows: string[]): ImportantArea {
    const mask = Uint8Array.from(rows.join(''), (char) => (char === '#' ? 1 : 0));
    return areaFromMask(mask, rows[0].length, rows.length)!;
}
function rows(value: ImportantArea | null): string[] | null {
    if (!value) return null;
    const text = Array.from(maskFromArea(value), (marked) => (marked ? '#' : '.')).join('');
    return Array.from({ length: value.height }, (_, y) =>
        text.slice(y * value.width, (y + 1) * value.width)
    );
}

const MARKS = area('..##', '##..', '...#');

test('an area keeps its pixels as runs, across row ends too', () => {
    assert.deepEqual([...MARKS.runs], [2, 4, 11, 1]);
    assert.deepEqual(rows(MARKS), ['..##', '##..', '...#']);
    assert.equal(areaFromMask(new Uint8Array(12), 4, 3), null);
    assert.equal(areaForSize(MARKS, { width: 3, height: 4 }), null);
    assert.equal(areaForSize(MARKS, { width: 4, height: 3 }), MARKS);
});

test('crops, borders, resizes and turns move the area with the picture', () => {
    assert.deepEqual(rows(moveArea(MARKS, 1, 0, 3, 2)), ['.##', '#..']);
    assert.deepEqual(rows(moveArea(MARKS, -1, -1, 6, 5)), [
        '......',
        '...##.',
        '.##...',
        '....#.',
        '......',
    ]);
    assert.equal(moveArea(MARKS, 0, 2, 2, 1), null);
    assert.deepEqual(rows(resizeArea(MARKS, 8, 3)), ['....####', '####....', '......##']);
    // A thin mark survives shrinking.
    assert.deepEqual(rows(resizeArea(area('........', '...#....'), 2, 1)), ['#.']);

    const op = (value: Parameters<typeof recordHistoryOp>[2]) =>
        ({ kind: 'op', op: value }) as const;
    assert.deepEqual(
        rows(areaAfterStep(MARKS, op({ type: 'crop', x: 1, y: 0, width: 3, height: 2 }))),
        ['.##', '#..']
    );
    assert.equal(areaAfterStep(MARKS, op({ type: 'cleanEdges' })), MARKS);
    assert.deepEqual(rows(areaAfterStep(MARKS, op({ type: 'rotateRight' }))), [
        '.#.',
        '.#.',
        '..#',
        '#.#',
    ]);
    assert.deepEqual(rows(areaAfterStep(MARKS, op({ type: 'rotateLeft' }))), [
        '#.#',
        '#..',
        '.#.',
        '.#.',
    ]);
    assert.deepEqual(rows(areaAfterStep(MARKS, op({ type: 'flipHorizontal' }))), [
        '##..',
        '..##',
        '#...',
    ]);
    assert.deepEqual(rows(areaAfterStep(MARKS, op({ type: 'flipVertical' }))), [
        '...#',
        '##..',
        '..##',
    ]);
});

test('undo steps carry the area, and marking is a step of its own', () => {
    recordMarkStep('m1', 'm0', MARKS);
    recordTouchUpTool('m2', 'brush');
    recordHistoryOp('m3', 'm2', { type: 'crop', x: 1, y: 0, width: 3, height: 2 });
    recordGrownCanvas('m4', { from: { width: 3, height: 2 }, x: 1, y: 1, width: 5, height: 4 });
    recordMarkStep('m5', 'm4', null);
    const all = ['m0', 'm1', 'm2', 'm3', 'm4', 'm5'];
    const at = (steps: number) => rows(importantAreaAt(all.slice(0, steps)));
    assert.equal(at(1), null);
    assert.deepEqual(at(2), rows(MARKS));
    assert.equal(importantAreaAt(all.slice(0, 3)), MARKS);
    assert.deepEqual(at(5), ['.....', '..##.', '.#...', '.....']);
    assert.equal(at(6), null);
    // Undo asks again for an earlier image.
    assert.deepEqual(at(4), ['.##', '#..']);

    recordMarkStep('m6', 'm5', MARKS);
    const kinds = historyTimeline({
        past: all.slice(0, -1),
        current: 'm5',
        future: ['m6'],
        openedAs: () => ({ kind: 'start' }),
    }).map(({ kind }) => kind);
    assert.deepEqual(kinds, ['start', 'mark', 'brush', 'crop', 'edit', 'mark', 'mark']);
    // With the image before it removed, a mark step no longer has its neighbor's pixels.
    assert.equal(isMarkStep('m5', 'm1'), false);
});

test('areas read back from a project exactly, and damaged ones are refused', () => {
    assert.deepEqual(decodeArea(JSON.parse(JSON.stringify(encodeArea(MARKS))), 12), MARKS);
    const large = areaFromMask(
        Uint8Array.from({ length: 300 * 200 }, (_, i) => (i % 7 === 0 || i > 40_000 ? 1 : 0)),
        300,
        200
    )!;
    assert.deepEqual(decodeArea(encodeArea(large), 60_000), large);
    const good = encodeArea(MARKS);
    for (const damaged of [
        null,
        [],
        { ...good, width: 0 },
        { ...good, height: 2 },
        { ...good, width: 1e9, height: 1e9 },
        { ...good, runs: '***' },
        { ...good, runs: '' },
        { ...good, runs: good.runs.slice(0, 2) },
        { ...good, runs: 7 },
    ]) {
        assert.equal(decodeArea(damaged, 12), null, JSON.stringify(damaged));
    }
});

test('marked pixels are counted per color, without transparent ones', () => {
    const data = new Uint8ClampedArray([
        ...[1, 2, 3, 255],
        ...[1, 2, 3, 255],
        ...[9, 9, 9, 255],
        ...[9, 9, 9, 0],
    ]);
    assert.deepEqual(
        [...countMarkedColors(data, area('.###'))],
        [
            [0x010203, 1],
            [0x090909, 1],
        ]
    );
});

const swatch = (hex: string, count: number, markedCount?: number): Swatch => ({
    hex,
    a: 255,
    count,
    centerWeight: count / 2,
    ...(markedCount === undefined ? {} : { markedCount }),
});

test('without marks the targets are the usual ones; marks share the strength', () => {
    const plain = [swatch('#ff0000', 300), swatch('#00ff00', 100)];
    for (const mode of ['uniform', 'center'] as const) {
        const targets = importantAreaImageSwatches(plain, mode, 50);
        assert.deepEqual(targets, { imageSwatches: weightAutoPaintImageSwatches(plain, mode) });
        // An area over transparent pixels marks no color.
        const empty = plain.map((entry) => ({ ...entry, markedCount: 0 }));
        assert.equal(importantAreaImageSwatches(empty, mode, 50).importantArea, undefined);
    }
    const marked = [swatch('#ff0000', 300, 0), swatch('#00ff00', 100, 4)];
    const counts = (strength: number) =>
        importantAreaImageSwatches(marked, 'uniform', strength).imageSwatches.map((s) => s.count);
    // Four marked pixels get half of the whole weight, however few they are.
    assert.deepEqual(counts(50), [150, 250]);
    assert.deepEqual(counts(75), [75, 325]);
});

// ---------------------------------------------------------------------------------- planning

/** Mostly a green and gray wall, with a small skin-colored face. */
const WIDTH = 24;
const HEIGHT = 20;
const image = {
    width: WIDTH,
    height: HEIGHT,
    data: new Uint8ClampedArray(WIDTH * HEIGHT * 4),
};
const faceMask = new Uint8Array(WIDTH * HEIGHT);
const wall = [
    [52, 88, 60],
    [96, 128, 92],
    [150, 160, 148],
    [32, 40, 44],
];
const face = [
    [232, 176, 140],
    [196, 120, 88],
    [170, 44, 52],
];
for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const x = i % WIDTH;
    const y = Math.floor(i / WIDTH);
    const inFace = x >= 9 && x < 15 && y >= 6 && y < 14;
    if (inFace) faceMask[i] = 1;
    const color = inFace ? face[Math.floor((y - 6) / 3)] : wall[Math.floor(x / 6)];
    image.data.set([...color, 255], i * 4);
}
const faceArea = areaFromMask(faceMask, WIDTH, HEIGHT)!;
const filtered = opaqueSwatches(image);
const filaments = [
    { id: 'black', color: '#101010', td: 0.08 },
    { id: 'white', color: '#f5f5f5', td: 0.35 },
    { id: 'green', color: '#2f7a3d', td: 0.2 },
    { id: 'red', color: '#c0202c', td: 0.18 },
    { id: 'yellow', color: '#f0c020', td: 0.3 },
];
const print = {
    layerHeight: 0.08,
    slicerFirstLayerHeight: 0.16,
    pixelSize: 0.4,
    smoothMeshingStrength: 'none' as const,
    filamentSwaps: 'automatic' as const,
};
const plan = (
    changes: Partial<HeadlessAutoPaintSettings> = {},
    importantArea?: ImportantArea | null
) =>
    planAutoPaintBuild({
        image,
        filtered,
        filaments,
        print,
        importantArea,
        autoPaint: {
            ...DEFAULT_HEADLESS_AUTO_PAINT,
            enhancedColorMatch: true,
            ...changes,
        },
    });
/** A plan without the note that an earlier test already made it. */
const comparable = (value: unknown) =>
    JSON.parse(JSON.stringify(value, (key, entry) => (key === 'cacheHit' ? undefined : entry)));

const MODES: Array<[string, Partial<HeadlessAutoPaintSettings>]> = [
    ['relief', {}],
    ['Flat Paint', { flatPaint: true }],
    ['Per-region stacks', { regionStacks: true }],
    ['Multi-head', { multiHeadMode: true, multiHeadCount: 3 }],
];

for (const [name, mode] of MODES) {
    test(`${name}: with nothing marked the plan is the same, at any strength`, () => {
        const plain = plan(mode);
        assert.equal(plain.result.importantArea, undefined);
        assert.deepEqual(comparable(plan(mode, null).result), comparable(plain.result));
        assert.deepEqual(
            comparable(plan({ ...mode, importantAreaStrength: 90 }).result),
            comparable(plain.result)
        );
    });

    test(`${name}: marking the face changes the plan for the better there`, () => {
        const match = plan(mode, faceArea).result.importantArea!;
        assert.ok(match.before && match.before.marked !== null && match.after.marked !== null);
        assert.ok(
            match.after.marked < match.before.marked - 0.2,
            `${match.before.marked} → ${match.after.marked}`
        );
        assert.deepEqual(plan(mode, faceArea).result.importantArea, match);
    });
}

test('without Enhanced color matching, marks still reach the modes that route colors', () => {
    const off = { enhancedColorMatch: false };
    const shared = plan(off, faceArea);
    assert.deepEqual(shared.result.layers, plan(off).result.layers);
    assert.equal(shared.result.importantArea, undefined);

    const regions = (value?: ImportantArea) =>
        plan({ ...off, regionStacks: true, regionStacksMaxFilaments: 3 }, value).regionStackPlan!;
    const deltaE = (stacks: ReturnType<typeof regions>) => {
        const face = stacks.stacks.filter(({ targetHex }) =>
            ['#e8b08c', '#c47858', '#aa2c34'].includes(targetHex.toLowerCase())
        );
        assert.equal(face.length, 3);
        return face.reduce((sum, stack) => sum + stack.deltaE, 0) / 3;
    };
    assert.ok(deltaE(regions(faceArea)) < deltaE(regions()) - 0.1);
});

test('routed builds are compared as printed, so marks never leave the marked area worse', () => {
    // Marked colors whose better shared stack routes to a worse print, by mode.
    const cases: Array<[Partial<HeadlessAutoPaintSettings>, number[][]]> = [
        [{ regionStacks: true }, [wall[1], face[0], face[1]]],
        [{ regionStacks: true, regionWeightingMode: 'center' }, [wall[1], face[0]]],
        [{ regionStacks: true, flatPaint: true }, [wall[1], face[0], face[1]]],
        [
            { multiHeadMode: true, multiHeadCount: 3, regionWeightingMode: 'center' },
            [wall[1], wall[2], face[0], face[2]],
        ],
    ];
    for (const [mode, colors] of cases) {
        const mask = Uint8Array.from(faceMask, (_, i) =>
            colors.some((color) => color.every((value, c) => image.data[i * 4 + c] === value))
                ? 1
                : 0
        );
        const usual = plan(mode);
        const marked = plan(mode, areaFromMask(mask, WIDTH, HEIGHT));
        const name = JSON.stringify(mode);
        const { before, after } = marked.result.importantArea!;
        assert.ok(after.marked! <= before!.marked!, name);
        if (!mode.regionStacks) continue;
        // Results reports the stacks that print, not the shared one.
        const printed = ({ regionStackPlan }: typeof usual) => {
            const hexes = colors.map(
                (color) => '#' + color.map((v) => v.toString(16).padStart(2, '0')).join('')
            );
            const stacks = regionStackPlan!.stacks.filter(({ targetHex }) =>
                hexes.includes(targetHex.toLowerCase())
            );
            const weight = (hex: string) => filtered.find((entry) => entry.hex === hex)!.count!;
            const total = stacks.reduce((sum, { targetHex }) => sum + weight(targetHex), 0);
            return (
                stacks.reduce((sum, { targetHex, deltaE }) => sum + deltaE * weight(targetHex), 0) /
                total
            );
        };
        assert.ok(Math.abs(before!.marked! - printed(usual)) < 1e-6, name);
        assert.ok(Math.abs(after.marked! - printed(marked)) < 1e-6, name);
    }
});

test('a dithered Multi-head build is judged by the layers its pixels really print', async () => {
    const mode = {
        multiHeadMode: true,
        multiHeadCount: 3,
        maxHeight: 0.56,
        keepShading: false,
        heightDithering: true,
    };
    // Only a part of its color, which dithers differently from the rest.
    const mask = faceMask.map((_, i) => {
        const [x, y] = [i % WIDTH, Math.floor(i / WIDTH)];
        return x >= 9 && x < 12 && y >= 13 && y < 16 ? 1 : 0;
    });
    const marked = plan(mode, areaFromMask(mask, WIDTH, HEIGHT));
    const printed = async ({ simulation, state }: typeof marked) => {
        const picture = await renderBuiltPicture(simulation, modelBuildSettingsFromState(state));
        const only = { ...image, data: image.data.slice() };
        mask.forEach((value, i) => value || (only.data[i * 4 + 3] = 0));
        return summarizeBuiltPicture(only, picture).averageDeltaE!;
    };
    const usual = await printed(plan(mode));
    const { before, after } = marked.result.importantArea!;
    assert.ok(Math.abs(before!.marked! - usual) < 0.01);
    assert.ok(Math.abs(after.marked! - (await printed(marked))) < 0.01);
    assert.ok(after.marked! <= before!.marked!);
});

const request = (): AutoPaintRunRequest => {
    const swatches = filtered.map((entry) => {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(entry.hex.slice(at, at + 2), 16));
        const counts = countMarkedColors(image.data, faceArea);
        return { ...entry, markedCount: counts.get((r << 16) | (g << 8) | b) ?? 0 };
    });
    return {
        filaments,
        ...importantAreaImageSwatches(swatches, 'uniform', 50),
        layerHeight: 0.08,
        firstLayerHeight: 0.16,
        enhancedColorMatch: true,
        optimizerOptions: { algorithm: 'fast' },
    };
};

test('the marked plan is kept only when it helps, and an earlier unmarked plan is reused', () => {
    const first = request();
    const model = fitAutoPaintAppearanceModel(first);
    const run = generateAutoPaintLayers(first, model);
    assert.ok(run.plainResult);
    const { before, after } = run.result.importantArea!;
    assert.ok(after.marked! <= before!.marked!);
    const progress: number[] = [];
    const again = generateAutoPaintLayers(
        {
            ...first,
            plainResult: run.plainResult,
            optimizerOptions: {
                algorithm: 'fast',
                onProgress: (iteration, total) => progress.push(iteration / total),
            },
        },
        model
    );
    assert.equal(again.plainResult, run.plainResult);
    assert.deepEqual(comparable(again.result), comparable(run.result));
    assert.ok(progress.every((value, i) => value <= 1 && value >= (progress[i - 1] ?? 0)));

    // Marking everything asks for what the unmarked plan already is.
    const everything = { ...first, importantArea: { ...first.importantArea! } };
    everything.importantArea.colors = everything.importantArea.colors.map((color) => ({
        ...color,
        marked: color.count,
    }));
    everything.imageSwatches = first.importantArea!.plainSwatches;
    const kept = generateAutoPaintLayers(everything, model).result;
    assert.deepEqual(kept.layers, run.plainResult!.layers);
    assert.equal(kept.importantArea!.after.rest, null);

    // A marked color without regional weight is no target of the unmarked plan, but still prints.
    const { plainSwatches, colors, strength } = first.importantArea!;
    const hex = colors.find(({ marked }) => marked)!.hex;
    const corner = generateAutoPaintLayers(
        {
            ...first,
            importantArea: {
                plainSwatches: plainSwatches.map((s) => (s.hex === hex ? { ...s, count: 0 } : s)),
                colors: colors.map((c) => ({ ...c, marked: c.hex === hex ? 1 : 0 })),
                strength,
            },
        },
        model
    ).result.importantArea!;
    assert.equal(typeof corner.before!.marked, 'number');
});

// ---------------------------------------------------------------------------------- projects

/** A PNG the project checks accept: a valid header for the given size. */
function png(width: number, height: number) {
    const bytes = new Uint8Array(
        Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
            'base64'
        )
    );
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return new Blob([bytes], { type: 'image/png' });
}
const state = readProjectState({ name: 'Marks' });
const checksum = '0'.repeat(32);
const open = async (file: Blob) => JSZip.loadAsync(await file.arrayBuffer());

test('projects keep the marks of every step', async () => {
    const other = area('#...', '....', '....');
    const history: ProjectHistory = {
        appVersion: '4.6.0',
        past: [
            { kind: 'image', image: png(4, 3) },
            {
                kind: 'patch',
                x: 0,
                y: 0,
                image: png(1, 1),
                checksum,
                mark: true,
                area: other,
            },
        ],
        current: { kind: 'patch', x: 0, y: 0, image: png(1, 1), checksum, mark: true, area: MARKS },
        future: [{ kind: 'op', op: { type: 'cleanEdges' }, checksum, area: MARKS }],
        unreadable: 0,
    };
    const file = await encodeProject({ state, image: png(4, 3), area: MARKS, history });
    const read = await decodeProject(file);
    assert.deepEqual(read.area, MARKS);
    assert.deepEqual(
        read.history!.past.map((step) => step.area ?? null),
        [null, other]
    );
    assert.deepEqual(read.history!.current!.area, MARKS);
    assert.deepEqual(read.history!.future[0].area, MARKS);
    assert.equal((read.history!.past[1] as { mark?: true }).mark, true);
    assert.deepEqual((await decodeProject(file, { history: false })).area, MARKS);

    // Earlier versions read these entries only, and see steps they already know.
    const saved = JSON.parse(await (await open(file)).file('history.json')!.async('string'));
    assert.deepEqual(
        [...saved.past, saved.current, ...saved.future].map((step: { kind: string }) => step.kind),
        ['image', 'patch', 'patch', 'op']
    );
});

test('a project without marks is written as before, and damaged marks still open', async () => {
    const plain = await encodeProject({ state, image: png(4, 3) });
    const names = Object.keys((await open(plain)).files);
    assert.ok(!names.some((name) => name.includes('area')), names.join());
    assert.equal('area' in (await decodeProject(plain)), false);

    for (const damaged of ['{', '{}', '{"format":"kromacut-important-area","version":9}']) {
        const zip = await open(await encodeProject({ state, image: png(4, 3), area: MARKS }));
        zip.file('important-area.json', damaged);
        const file = new Blob([await zip.generateAsync({ type: 'arraybuffer' })]);
        const read = await decodeProject(file);
        assert.equal(read.area, undefined, damaged);
        assert.equal(read.state.name, 'Marks');
    }
});
