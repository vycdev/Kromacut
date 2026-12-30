import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { ALL_BUILTIN_PALETTES } from '../src/data/palettes.ts';
import { selectedPaletteColors } from '../src/lib/paletteSelection.ts';
import {
    changedBounds,
    cropPixels,
    pastePixels,
    pixelChecksum,
    readHistoryOp,
    type HistoryOp,
} from '../src/lib/historySteps.ts';
import {
    decodeProject,
    encodeProject,
    MAX_PROJECT_HISTORY,
    PROJECT_MAX_BYTES,
    readProjectState,
    type ProjectHistory,
    type ProjectStep,
} from '../src/lib/projectFile.ts';

const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
    'base64'
);

/** A PNG the project checks accept: a valid header for `width`×1, padded to `size` bytes. */
function png(width = 1, size = PNG_1X1.length, height = 1) {
    const bytes = new Uint8Array(Math.max(size, PNG_1X1.length));
    bytes.set(PNG_1X1);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return new Blob([bytes], { type: 'image/png' });
}

const checksum = (n: number) => n.toString(16).padStart(32, '0');
const state = readProjectState({ name: 'History' });
const image = png();

const quantize: HistoryOp = {
    type: 'quantize',
    algorithm: 'kmeans',
    weight: 64,
    target: { kind: 'palette', colors: ['#112233', '#AABBCC'], keepDetail: true },
};

async function bytesOf(blob: Blob) {
    return [...new Uint8Array(await blob.arrayBuffer())];
}

async function entries(file: Blob) {
    return Object.keys((await JSZip.loadAsync(await file.arrayBuffer())).files).sort();
}

test('every history operation reads back exactly, and damaged ones are refused', () => {
    const ops: HistoryOp[] = [
        quantize,
        {
            type: 'quantize',
            algorithm: 'wu',
            weight: 12.5,
            target: { kind: 'auto', finalColors: 9 },
        },
        { type: 'resize', width: 40, height: 30, mode: 'sharp' },
        { type: 'crop', x: 2, y: 3, width: 10, height: 11 },
        { type: 'rotateLeft' },
        { type: 'rotateRight' },
        { type: 'flipHorizontal' },
        { type: 'flipVertical' },
        { type: 'adjust', adjustments: { exposure: 0.25, contrast: -10 } },
        { type: 'adjust', adjustments: { exposure: 0.25, 'style.sepia': 80 } },
        {
            type: 'dedither',
            adjustments: {
                'style.twoColors': 100,
                'style.dark': 0x0a2989,
                'style.light': 0xf5c860,
            },
            weight: 4,
            passes: 1,
        },
        {
            type: 'threshold',
            adjustments: {},
            boundaries: [85, 170],
            colors: ['#000000', '#808080', '#FFFFFF'],
        },
        { type: 'dedither', adjustments: { shadows: 5 }, weight: 4, passes: 2 },
        {
            type: 'narrowMerge',
            adjustments: { contrast: 12 },
            printWidthMm: 60,
            lineWidthMm: 0.42,
            rule: 'similar',
        },
        { type: 'remapColor', from: [1, 2, 3, 255], to: [4, 5, 6, 128] },
        {
            type: 'mergeColors',
            from: [
                [1, 2, 3, 255],
                [0, 0, 0, 0],
            ],
            to: [4, 5, 6, 128],
        },
        { type: 'replaceColors', replacements: { '#112233': '#445566' } },
        // Filament replacements key exact RGBA colors.
        { type: 'replaceColors', replacements: { '#112233ff': '#445566', '#AABBCC': '#ddeeff' } },
        { type: 'cleanEdges' },
        { type: 'mergeSmallColors', thresholdPercent: 0.5, keepThinLines: true },
        {
            type: 'border',
            width: 4,
            position: 'outside',
            corners: 'round',
            holes: true,
            color: [0, 0, 0],
        },
        { type: 'roundEdges', radius: 4, fillInner: true, holes: false, protectThin: true },
    ];
    for (const op of ops) assert.deepEqual(readHistoryOp(JSON.parse(JSON.stringify(op))), op);
    for (const damaged of [
        null,
        { type: 'sharpenTheFuture' },
        { ...quantize, algorithm: 'magic' },
        { type: 'resize', width: 0, height: 3, mode: 'smooth' },
        { type: 'resize', width: 3, height: 3, mode: 'bicubic' },
        { type: 'narrowMerge', adjustments: {}, printWidthMm: 60, lineWidthMm: 0, rule: 'nearest' },
        {
            type: 'narrowMerge',
            adjustments: {},
            printWidthMm: 60,
            lineWidthMm: 0.4,
            rule: 'widest',
        },
        { type: 'adjust', adjustments: { exposure: 99 } },
        // A version that doesn't know a slider or style refuses the step instead of skipping it.
        { type: 'adjust', adjustments: { unknownSlider: 1 } },
        { type: 'adjust', adjustments: { exposure: 1, 'style.later': 100 } },
        { type: 'adjust', adjustments: { 'style.sepia': 500 } },
        { type: 'threshold', adjustments: {}, boundaries: [1, 2], colors: ['#000000', '#FFFFFF'] },
        { type: 'remapColor', from: [1, 2, 3], to: [4, 5, 6, 7] },
        { type: 'mergeColors', from: [], to: [4, 5, 6, 7] },
        { type: 'mergeColors', from: [[1, 2, 3, 4], [5]], to: [4, 5, 6, 7] },
        { type: 'replaceColors', replacements: { red: '#000000' } },
        // Beyond the tools' own ranges.
        { type: 'dedither', adjustments: {}, weight: 4, passes: 11 },
        {
            type: 'border',
            width: 65,
            position: 'outside',
            corners: 'round',
            holes: true,
            color: [0, 0, 0],
        },
        { type: 'dedither', adjustments: {}, weight: 0, passes: 1 },
        { type: 'roundEdges', radius: 65, fillInner: true, holes: true, protectThin: true },
        {
            type: 'border',
            width: 4,
            position: 'outside',
            corners: 'round',
            holes: 'yes',
            color: [0, 0, 0],
        },
    ]) {
        assert.equal(readHistoryOp(damaged), null, JSON.stringify(damaged));
    }
});

test('changed bounds, crops and patches cover exactly the pixels that changed', () => {
    const width = 5;
    const height = 4;
    const before = { data: new Uint8ClampedArray(width * height * 4).fill(10), width, height };
    const after = { data: before.data.slice(), width, height };
    // Two changed pixels, at (1, 1) and (3, 2).
    after.data.set([200, 0, 0, 255], (1 * width + 1) * 4);
    after.data.set([0, 200, 0, 255], (2 * width + 3) * 4);
    const bounds = changedBounds(before, after)!;
    assert.deepEqual(bounds, { x: 1, y: 1, width: 3, height: 2 });
    const patch = cropPixels(after, bounds.x, bounds.y, bounds.width, bounds.height);
    const rebuilt = { data: before.data.slice(), width, height };
    pastePixels(rebuilt, patch, bounds.x, bounds.y);
    assert.deepEqual(rebuilt.data, after.data);

    assert.deepEqual(changedBounds(before, { ...before, data: before.data.slice() }), {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
    });
    assert.equal(
        changedBounds(before, { data: new Uint8ClampedArray(4), width: 1, height: 1 }),
        null
    );
    assert.throws(() => pastePixels(rebuilt, patch, 4, 3));
});

test('checksums follow size and pixels but not the hidden color of transparent pixels', async () => {
    const a = { data: new Uint8ClampedArray([1, 2, 3, 0, 9, 9, 9, 255]), width: 2, height: 1 };
    const b = { data: new Uint8ClampedArray([7, 7, 7, 0, 9, 9, 9, 255]), width: 2, height: 1 };
    const c = { data: new Uint8ClampedArray([7, 7, 7, 0, 9, 9, 8, 255]), width: 2, height: 1 };
    assert.match(await pixelChecksum(a), /^[0-9a-f]{32}$/);
    assert.equal(await pixelChecksum(a), await pixelChecksum(b));
    assert.notEqual(await pixelChecksum(b), await pixelChecksum(c));
    assert.notEqual(await pixelChecksum(a), await pixelChecksum({ ...a, width: 1, height: 2 }));
    // The caller's pixels are left as they were.
    assert.deepEqual([...a.data.slice(0, 3)], [1, 2, 3]);
});

test('a project round-trips its undo steps, current step and redo steps', async () => {
    const base = png(3);
    const patch = png(2);
    const redoImage = png(4);
    const history: ProjectHistory = {
        appVersion: '4.5.0',
        past: [
            { kind: 'image', image: base },
            { kind: 'op', op: quantize, checksum: checksum(1) },
            {
                kind: 'patch',
                x: 3,
                y: 4,
                image: patch,
                checksum: checksum(2),
                text: {
                    text: 'Hi',
                    size: 24,
                    color: '#ff0000',
                    x: 3,
                    y: 4,
                    font: 'serif',
                    bold: false,
                },
            },
        ],
        current: { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(3) },
        future: [
            {
                kind: 'op',
                op: { type: 'crop', x: 0, y: 0, width: 2, height: 2 },
                checksum: checksum(4),
            },
            { kind: 'image', image: redoImage, checksum: checksum(5) },
        ],
        unreadable: 0,
    };
    const file = await encodeProject({ state, image, history });
    assert.deepEqual(await entries(file), [
        'history.json',
        'image.png',
        'images/',
        'images/0.png',
        'images/1.png',
        'images/2.png',
        'project.json',
    ]);
    const reopened = await decodeProject(file);
    const opened = reopened.history!;
    assert.equal(opened.appVersion, '4.5.0');
    assert.equal(opened.unreadable, 0);
    assert.deepEqual(opened.current, history.current);
    const strip = async (steps: ProjectStep[]) =>
        Promise.all(
            steps.map(async (step) =>
                step.kind === 'op' ? step : { ...step, image: await bytesOf(step.image) }
            )
        );
    assert.deepEqual(await strip(opened.past), await strip(history.past));
    assert.deepEqual(await strip(opened.future), await strip(history.future));
    // The CLI skips the history images it does not use.
    assert.equal((await decodeProject(file, { history: false })).history, undefined);
});

test('older builds still open a project with history: same manifest, same current image', async () => {
    const withHistory = await encodeProject({
        state,
        image,
        history: {
            appVersion: '4.5.0',
            past: [{ kind: 'image', image: png(2) }],
            future: [],
            unreadable: 0,
        },
    });
    const plain = await encodeProject({ state, image });
    const read = async (file: Blob, name: string) =>
        (await JSZip.loadAsync(await file.arrayBuffer())).file(name)!.async('string');
    // project.json keeps format version 1 and has no history in it, so earlier builds read it.
    assert.equal(await read(withHistory, 'project.json'), await read(plain, 'project.json'));
    assert.equal(JSON.parse(await read(withHistory, 'project.json')).version, 1);
    assert.deepEqual(
        await bytesOf(
            new Blob([
                await (await JSZip.loadAsync(await withHistory.arrayBuffer()))
                    .file('image.png')!
                    .async('arraybuffer'),
            ])
        ),
        await bytesOf(image)
    );
});

test('a project without history opens as before, with a fresh history', async () => {
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: {} })
    );
    archive.file('image.png', PNG_1X1);
    const project = await decodeProject(await archive.generateAsync({ type: 'blob' }));
    assert.equal(project.history, undefined);
    assert.equal((await decodeProject(await encodeProject({ state, image }))).history, undefined);
    assert.deepEqual(await entries(await encodeProject({ state, image })), [
        'image.png',
        'project.json',
    ]);
});

test('each side keeps its nearest 30 steps', async () => {
    const op = (n: number): ProjectStep => ({
        kind: 'op',
        op: { type: 'mergeSmallColors', thresholdPercent: n / 100, keepThinLines: false },
        checksum: checksum(n),
    });
    const past: ProjectStep[] = [{ kind: 'image', image: png(1) }];
    for (let n = 1; n < 40; n++) past.push(n === 15 ? { kind: 'image', image: png(2) } : op(n));
    const future = Array.from({ length: 35 }, (_, n) => op(100 + n));
    const opened = (
        await decodeProject(
            await encodeProject({
                state,
                image,
                history: { appVersion: '', past, future, unreadable: 0 },
            })
        )
    ).history!;
    // The oldest kept undo step must be whole, so the side starts at the image at step 15.
    assert.equal(opened.past.length, 40 - 15);
    assert.ok(opened.past.length <= MAX_PROJECT_HISTORY);
    assert.equal(opened.past[0].kind, 'image');
    assert.deepEqual(opened.past.at(-1), past.at(-1));
    assert.equal(opened.future.length, MAX_PROJECT_HISTORY);
    assert.deepEqual(opened.future[0], future[0]);
    assert.deepEqual(opened.future.at(-1), future[MAX_PROJECT_HISTORY - 1]);
});

test('large steps are dropped farthest first so the file stays within 128 MiB', async () => {
    const big = (width: number) => png(width, 30 * 1024 * 1024);
    const history: ProjectHistory = {
        appVersion: '',
        // Undo: image, image, image (oldest first); redo: image, image (nearest first).
        past: [
            { kind: 'image', image: big(1) },
            { kind: 'image', image: big(2) },
            { kind: 'image', image: big(3) },
        ],
        future: [
            { kind: 'image', image: big(4), checksum: checksum(4) },
            { kind: 'image', image: big(5), checksum: checksum(5) },
        ],
        unreadable: 0,
    };
    const file = await encodeProject({ state, image, history });
    assert.ok(file.size <= PROJECT_MAX_BYTES);
    const opened = (await decodeProject(file)).history!;
    // Four 30 MiB steps fit: the two nearest on each side.
    assert.equal(opened.past.length + opened.future.length, 4);
    const width = async (blob: Blob) =>
        new DataView(await blob.slice(16, 20).arrayBuffer()).getUint32(0);
    assert.deepEqual(
        await Promise.all(opened.past.map((step) => width((step as { image: Blob }).image))),
        [2, 3]
    );
    assert.deepEqual(
        await Promise.all(opened.future.map((step) => width((step as { image: Blob }).image))),
        [4, 5]
    );
});

test('unreadable steps are left out with every step that depends on them', async () => {
    const history = {
        format: 'kromacut-history',
        version: 1,
        appVersion: '9.0.0',
        past: [
            { kind: 'image', image: 0 },
            { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(1) },
            { kind: 'op', op: { type: 'fromTheFuture' }, checksum: checksum(2) },
            { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(3) },
        ],
        current: { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(4) },
        future: [
            { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(5) },
            { kind: 'patch', x: 0, y: 0, image: 7, checksum: checksum(6) },
            { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(7) },
        ],
    };
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: {} })
    );
    archive.file('image.png', PNG_1X1);
    archive.file('images/0.png', PNG_1X1);
    archive.file('history.json', JSON.stringify(history));
    const opened = (await decodeProject(await archive.generateAsync({ type: 'blob' }))).history!;
    // The unknown undo step breaks the chain from the image, so no undo step is left.
    assert.deepEqual(opened.past, []);
    assert.equal(opened.current, undefined);
    // The redo patch's image is missing: it and the step after it are left out.
    assert.equal(opened.future.length, 1);
    assert.equal(opened.unreadable, 4 + 2);
    assert.equal(opened.appVersion, '9.0.0');

    // A damaged history.json leaves the rest of the project usable, and says steps were lost.
    archive.file('history.json', '{ not json');
    const damaged = await decodeProject(await archive.generateAsync({ type: 'blob' }));
    assert.deepEqual(damaged.history?.past, []);
    assert.deepEqual(damaged.history?.future, []);
    assert.equal(damaged.history?.unreadable, 1);
    assert.equal(damaged.state.name, 'Kromacut');
});

test('a step whose image a project cannot hold is left out, and the project still saves', async () => {
    // An undo step from before a resize of a 48 MP photo: over the 16.7 MP project limit.
    const huge = png(8000, PNG_1X1.length, 6000);
    const keptOp: ProjectStep = { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(1) };
    const file = await encodeProject({
        state,
        image,
        history: {
            appVersion: '',
            past: [{ kind: 'image', image: huge }, keptOp],
            current: { kind: 'op', op: { type: 'cleanEdges' }, checksum: checksum(2) },
            future: [keptOp, { kind: 'image', image: huge, checksum: checksum(3) }, keptOp],
            unreadable: 0,
        },
    });
    const opened = (await decodeProject(file)).history!;
    // The undo side depended on the huge image; the redo side keeps the step before it.
    assert.deepEqual(opened.past, []);
    assert.equal(opened.current, undefined);
    assert.deepEqual(opened.future, [keptOp]);
});

test('a step whose image is gone is left out, and one that cannot be read for now stops the save', async () => {
    const failing = (name: string) => {
        const lost = png();
        lost.slice = () =>
            ({
                arrayBuffer: () => Promise.reject(new DOMException('', name)),
            }) as unknown as Blob;
        return encodeProject({
            state,
            image,
            history: {
                appVersion: '4.5.0',
                past: [
                    { kind: 'image', image: lost },
                    { kind: 'image', image: png() },
                ],
                future: [],
                unreadable: 0,
            },
        });
    };
    const saved = await decodeProject(await failing('NotFoundError'));
    assert.equal(saved.history?.past.length, 1);
    await assert.rejects(failing('NotReadableError'), { name: 'NotReadableError' });
});

test('a quantize to any built-in palette reads back, the hsl() Gray palettes included', async () => {
    // useQuantize records the checked palettes' colors as written; the Gray palettes use hsl().
    const toPalette = (ids: string[]): HistoryOp => ({
        type: 'quantize',
        algorithm: 'kmeans',
        weight: 64,
        target: {
            kind: 'palette',
            colors: selectedPaletteColors(ids, ALL_BUILTIN_PALETTES),
            keepDetail: false,
        },
    });
    for (const palette of ALL_BUILTIN_PALETTES) {
        if (palette.colors.length === 0) continue; // Auto
        const op = toPalette([palette.id]);
        assert.deepEqual(readHistoryOp(JSON.parse(JSON.stringify(op))), op, palette.id);
    }
    for (const colors of [['red'], ['hsl(0 0% 50%'], ['#12345'], ['#'.padEnd(80, '0')]]) {
        const damaged: unknown = {
            ...quantize,
            target: { kind: 'palette', colors, keepDetail: false },
        };
        assert.equal(readHistoryOp(damaged), null, JSON.stringify(colors));
    }

    // One Gray step no longer drops the Undo side when the project is reopened.
    const gray = toPalette(['g4']);
    const decoded = await decodeProject(
        await encodeProject({
            state,
            image,
            history: {
                appVersion: 'test',
                past: [
                    { kind: 'image', image: png() },
                    { kind: 'op', op: gray, checksum: checksum(1) },
                ],
                current: { kind: 'op', op: toPalette(['g8']), checksum: checksum(2) },
                future: [],
                unreadable: 0,
            },
        })
    );
    assert.equal(decoded.history?.unreadable, 0);
    assert.equal(decoded.history?.past.length, 2);
    assert.deepEqual(decoded.history?.past[1], { kind: 'op', op: gray, checksum: checksum(1) });
});
