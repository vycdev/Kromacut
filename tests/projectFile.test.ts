import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { decodeProject, encodeProject, readProjectState } from '../src/lib/projectFile.ts';
import { loadViteModule } from './helpers/viteModule.ts';

const image = new Blob(
    [
        Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
            'base64'
        ),
    ],
    { type: 'image/png' }
);

test('project ZIP round-trips the image, optional settings and custom palette metadata', async () => {
    const state = readProjectState({
        name: 'Poster',
        appVersion: '4.2.0',
        adjustments: { clarity: 20, laterSlider: 80 },
        quantize: {
            paletteId: 'pal-1',
            palette: { id: 'pal-1', name: 'Custom', colors: ['#123', '#456'], disabledColors: [1] },
        },
        print: { layerHeight: 0.18, laterOption: false },
        working3D: { filaments: [{ id: 'f1', color: '#FFC060', td: 0.25 }] },
    });
    const reopened = await decodeProject(await encodeProject({ state, image }));
    assert.deepEqual(reopened.state, state);
    assert.equal(reopened.state.adjustments.exposure, 0);
    assert.equal(reopened.state.adjustments.laterSlider, undefined);
    assert.deepEqual(reopened.state.quantize.palette?.disabledColors, [1]);
    assert.equal(reopened.state.print.layerHeight, 0.18);
    assert.deepEqual(
        new Uint8Array(await reopened.image.arrayBuffer()),
        new Uint8Array(await image.arrayBuffer())
    );
});

test('reads the current image from the earlier project prototype', async () => {
    const archive = new JSZip();
    archive.file('images/1.png', await image.arrayBuffer());
    archive.file(
        'project.json',
        JSON.stringify({
            format: 'kromacut-project',
            version: 1,
            history: { current: 1, past: [0], future: [2] },
            state: { name: 'Prototype', threeD: { layerHeight: 0.24 }, futureField: true },
        })
    );
    const project = await decodeProject(await archive.generateAsync({ type: 'blob' }));
    assert.equal(project.state.name, 'Prototype');
    assert.equal(project.state.print.layerHeight, 0.24);
    assert.equal(project.state.quantize.algorithm, 'kmeans');
});

test('rejects unknown versions, oversized expanded metadata, and oversized image dimensions', async () => {
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 99, state: {} })
    );
    const wrongVersion = await archive.generateAsync({ type: 'blob' });
    await assert.rejects(decodeProject(wrongVersion), { message: 'version' });

    archive.file('project.json', ' '.repeat(2 * 1024 * 1024 + 1));
    const expanded = await archive.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    await assert.rejects(decodeProject(expanded), { message: 'tooLarge' });

    const header = new Uint8Array(await image.arrayBuffer());
    new DataView(header.buffer).setUint32(16, 100000);
    await assert.rejects(
        encodeProject({ state: readProjectState({}), image: new Blob([header]) }),
        { message: 'tooLarge' }
    );
});

test('opens projects saved with the removed Algorithm Weight and drops it', () => {
    const state = readProjectState({
        quantize: { algorithm: 'wu', weight: 64, finalColors: 9, paletteId: 'auto' },
    });
    assert.equal(state.quantize.algorithm, 'wu');
    assert.equal(state.quantize.finalColors, 9);
    assert.equal('weight' in state.quantize, false);
});

test('Per-region stacks and its filament limit round-trip within their bounds', async () => {
    const state = readProjectState({
        working3D: { regionStacks: true, regionStacksMaxFilaments: 3, multiHeadMode: false },
    });
    const reopened = await decodeProject(await encodeProject({ state, image }));
    assert.equal(reopened.state.working3D.regionStacks, true);
    assert.equal(reopened.state.working3D.regionStacksMaxFilaments, 3);
    const clamped = readProjectState({ working3D: { regionStacksMaxFilaments: 99 } });
    assert.equal(clamped.working3D.regionStacksMaxFilaments, undefined);
    const { MIN_MAX_FILAMENTS_PER_LAYER, MAX_MAX_FILAMENTS_PER_LAYER } = await loadViteModule<
        typeof import('../src/lib/regionStacks.ts')
    >('/src/lib/regionStacks.ts');
    for (const [limit, kept] of [
        [MIN_MAX_FILAMENTS_PER_LAYER, true],
        [MAX_MAX_FILAMENTS_PER_LAYER, true],
        [MIN_MAX_FILAMENTS_PER_LAYER - 1, false],
        [MAX_MAX_FILAMENTS_PER_LAYER + 1, false],
    ] as const) {
        const read = readProjectState({ working3D: { regionStacksMaxFilaments: limit } });
        assert.equal(read.working3D.regionStacksMaxFilaments, kept ? limit : undefined);
    }
});

test('an unusable palette snapshot is ignored and the rest of the project still loads', () => {
    const state = readProjectState({
        quantize: {
            paletteId: 'p8',
            palette: { id: 'broken', name: 'No colors' },
            finalColors: 12,
        },
        print: { layerHeight: 0.16 },
    });
    assert.equal(state.quantize.paletteId, 'p8');
    assert.equal(state.quantize.palette, undefined);
    assert.equal(state.quantize.finalColors, 12);
    assert.equal(state.print.layerHeight, 0.16);
    assert.equal(readProjectState({ quantize: { finalColors: 1 } }).quantize.finalColors, 16);
});

test('archives with too many entries are refused before they are parsed', async () => {
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: {} })
    );
    archive.file('image.png', await image.arrayBuffer());
    for (let i = 0; i < 300; i++) archive.file(`extra/${i}.txt`, '');
    const crowded = await archive.generateAsync({ type: 'blob' });
    await assert.rejects(decodeProject(crowded), { message: 'tooLarge' });
    await assert.rejects(decodeProject(new Blob(['not a zip file at all'])), {
        message: 'invalid',
    });
});
