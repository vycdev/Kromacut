import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import JSZip from 'jszip';
import {
    BUILD_SETTING_KEYS,
    createBuildSettings,
    DEFAULT_BUILD_SETTINGS,
} from '../src/lib/buildSettings.ts';
import { referenceFilamentsFromPalettes } from '../src/lib/filamentMatch.ts';
import { importSupplierPalette } from '../src/lib/paletteManager.ts';
import {
    checkZipDirectory,
    decodeProject,
    encodeProject,
    projectThumbnail,
    readProjectState,
    THUMBNAIL_HEAD_BYTES,
} from '../src/lib/projectFile.ts';
import {MAX_MAX_FILAMENTS_PER_LAYER, MIN_MAX_FILAMENTS_PER_LAYER} from '../src/lib/regionStacks.ts';
import { SLIDER_DEFS } from '../src/lib/sliderDefs.ts';
import type { BuildSettings } from '../src/types/index.ts';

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
    assert.deepEqual(reopened.state.quantize.palettes[0]?.disabledColors, [1]);
    assert.deepEqual(reopened.state.quantize.paletteIds, ['pal-1']);
    assert.equal(reopened.state.print.layerHeight, 0.18);
    assert.deepEqual(
        new Uint8Array(await reopened.image.arrayBuffer()),
        new Uint8Array(await image.arrayBuffer())
    );
});

test('a project keeps the live style, and writes nothing about styles without one', async () => {
    const style = readProjectState({ adjustments: { contrast: 5, 'style.sepia': 70 } });
    const plain = readProjectState({ adjustments: { contrast: 5 } });
    const unknown = readProjectState({ adjustments: { contrast: 5, 'style.later': 70 } });
    const reopened = await decodeProject(await encodeProject({ state: style, image }));
    assert.equal(reopened.state.adjustments['style.sepia'], 70);
    assert.equal(reopened.state.adjustments.contrast, 5);
    assert.deepEqual(
        Object.keys(plain.adjustments),
        SLIDER_DEFS.map((slider) => slider.key)
    );
    assert.deepEqual(unknown, plain);
});

test('a project carries supplier colors into Closest filaments on a fresh device', async () => {
    const supplier = { brand: 'Bambu Lab', line: 'PLA Basic', material: 'PLA' as const };
    const palette = {
        id: 'sup_bambu-pla-basic',
        name: 'Bambu Lab PLA Basic',
        version: 2,
        createdAt: 1,
        updatedAt: 1,
        colors: ['#FFFFFF', '#000000'],
        colorNames: ['White', 'Black'],
        disabledColors: [1],
        supplier,
    };
    const state = readProjectState({});
    state.quantize.paletteIds = [palette.id];
    state.quantize.palettes = [palette];
    const reopened = await decodeProject(await encodeProject({ state, image }));
    const [snapshot] = reopened.state.quantize.palettes;
    assert.deepEqual(snapshot.supplier, supplier);
    const restored = importSupplierPalette([], snapshot).palettes;
    assert.deepEqual(referenceFilamentsFromPalettes(restored).map((f) => f.id), [
        'bambu-pla-basic/white',
    ]);

    const invalid = { ...palette, supplier: { ...supplier, material: 'unknown' } };
    const parsed = readProjectState({ quantize: { palettes: [invalid] } });
    assert.equal(parsed.quantize.palettes[0].supplier, undefined);
    assert.deepEqual(parsed.quantize.palettes[0].colors, palette.colors);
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
    assert.deepEqual(state.quantize.paletteIds, ['p8']);
    assert.deepEqual(state.quantize.palettes, []);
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

async function zipWith(entries: number) {
    const archive = new JSZip();
    for (let i = 0; i < entries; i++) archive.file(`f${i}.txt`, '');
    return new Uint8Array(await archive.generateAsync({ type: 'uint8array' }));
}

/** Rewrites fields of the end-of-central-directory record, which has no comment here. */
function patchEnd(bytes: Uint8Array, fields: Partial<Record<'entries' | 'offset', number>>) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    assert.equal(view.getUint32(end, true), 0x06054b50);
    if (fields.entries !== undefined) {
        view.setUint16(end + 8, fields.entries, true);
        view.setUint16(end + 10, fields.entries, true);
    }
    if (fields.offset !== undefined) view.setUint32(end + 16, fields.offset, true);
    return bytes;
}

test('the ZIP directory check counts the actual records and refuses ZIP64', async () => {
    checkZipDirectory(await zipWith(204));
    assert.throws(() => checkZipDirectory(new Uint8Array(10)), { message: 'invalid' });
    // A directory that understates its record count is still counted.
    const understated = patchEnd(await zipWith(205), { entries: 204 });
    assert.throws(() => checkZipDirectory(understated), { message: 'tooLarge' });
    const mismatched = patchEnd(await zipWith(3), { entries: 1 });
    assert.throws(() => checkZipDirectory(mismatched), { message: 'invalid' });
    // An offset of 0xFFFFFFFF makes JSZip read a ZIP64 record this check would not see.
    const zip64 = patchEnd(await zipWith(3), { offset: 0xffffffff });
    assert.throws(() => checkZipDirectory(zip64), { message: 'invalid' });
    // Bytes between the directory and the end record would shift where JSZip reads.
    const plain = await zipWith(3);
    const end = plain.length - 22;
    const gapped = new Uint8Array(plain.length + 4);
    gapped.set(plain.subarray(0, end));
    gapped.set(plain.subarray(end), end + 4);
    assert.throws(() => checkZipDirectory(gapped), { message: 'invalid' });
});

test('Keep detail round-trips and is off when a file does not mention it', async () => {
    const state = readProjectState({ quantize: { paletteId: 'p8', keepDetail: true } });
    assert.equal(state.quantize.keepDetail, true);
    const reopened = await decodeProject(await encodeProject({ state, image }));
    assert.equal(reopened.state.quantize.keepDetail, true);
    assert.equal(readProjectState({}).quantize.keepDetail, false);
});

test('several checked palettes round-trip, and single-palette files still open', async () => {
    const custom = { id: 'c1', name: 'Spools', colors: ['#112233', '#445566'] };
    const state = readProjectState({
        quantize: {
            paletteIds: ['p8', 'c1', 'c1', 'auto', 7],
            palettes: [custom, { id: 'unchecked', name: 'Other', colors: ['#000'] }],
        },
    });
    assert.deepEqual(state.quantize.paletteIds, ['p8', 'c1']);
    assert.deepEqual(
        state.quantize.palettes.map((palette) => palette.id),
        ['c1']
    );
    const reopened = await decodeProject(await encodeProject({ state, image }));
    assert.deepEqual(reopened.state.quantize, state.quantize);

    const single = readProjectState({ quantize: { paletteId: 'c1', palette: custom } });
    assert.deepEqual(single.quantize.paletteIds, ['c1']);
    assert.deepEqual(single.quantize.palettes[0]?.colors, ['#112233', '#445566']);
    assert.deepEqual(readProjectState({ quantize: { paletteId: 'auto' } }).quantize.paletteIds, []);
});

test('the hidden-material filler round-trips, and missing or invalid values load as Auto', async () => {
    const state = readProjectState({ working3D: { fillerFilamentId: 'gray' } });
    const reopened = await decodeProject(await encodeProject({ state, image }));
    assert.equal(reopened.state.working3D.fillerFilamentId, 'gray');
    // An ID no longer in the profile is kept; the app treats it as Auto.
    const unknown = readProjectState({ working3D: { fillerFilamentId: 'deleted' } });
    const reopenedUnknown = await decodeProject(await encodeProject({ state: unknown, image }));
    assert.equal(reopenedUnknown.state.working3D.fillerFilamentId, 'deleted');
    assert.equal(readProjectState({ working3D: { fillerFilamentId: null } }).working3D.fillerFilamentId, null);
    assert.equal(readProjectState({ working3D: { fillerFilamentId: 7 } }).working3D.fillerFilamentId, null);
    assert.equal('fillerFilamentId' in readProjectState({}).working3D, false);
});

/** A project with undo history, saved by the JSZip encoder before projects moved to fflate. */
const jszipProject = readFileSync(new URL('./assets/projects/jszip-history.kproj', import.meta.url));

async function assertJszipFixture(file: Blob) {
    const project = await decodeProject(file);
    assert.equal(project.state.name, 'JSZip fixture');
    assert.equal(project.state.print.layerHeight, 0.16);
    assert.equal(project.state.quantize.algorithm, 'wu');
    assert.equal(project.image.type, 'image/png');
    const history = project.history!;
    assert.equal(history.appVersion, '4.6.0');
    assert.equal(history.unreadable, 0);
    assert.deepEqual(
        history.past.map((step) => step.kind),
        ['image', 'op', 'patch']
    );
    const patch = history.past[2];
    assert.ok(patch.kind === 'patch');
    assert.deepEqual([patch.x, patch.y, patch.text?.text], [1, 2, 'Hi']);
    assert.equal(history.current?.kind, 'op');
    assert.deepEqual(
        history.future.map((step) => step.kind),
        ['op', 'image']
    );
    return project;
}

test('opens projects the JSZip encoder saved, stored or deflated', async () => {
    const project = await assertJszipFixture(new Blob([jszipProject]));
    // The same archive with every entry deflated, as other ZIP tools may save it.
    const source = await JSZip.loadAsync(jszipProject);
    const deflated = new JSZip();
    for (const [name, entry] of Object.entries(source.files)) {
        if (!entry.dir) deflated.file(name, await entry.async('uint8array'));
    }
    await assertJszipFixture(
        await deflated.generateAsync({ type: 'blob', compression: 'DEFLATE' })
    );
    // Saving it again writes the same entries, which JSZip (and so older builds) still reads.
    const saved = await encodeProject(project);
    const reread = await JSZip.loadAsync(await saved.arrayBuffer());
    assert.deepEqual(Object.keys(reread.files).sort(), Object.keys(source.files).sort());
    for (const name of Object.keys(source.files)) {
        if (source.files[name].dir || name === 'project.json') continue;
        assert.deepEqual(
            await reread.files[name].async('uint8array'),
            await source.files[name].async('uint8array'),
            name
        );
    }
    await assertJszipFixture(saved);
});

test('an entry that declares more expanded bytes than its limit is refused unread', async () => {
    const archive = new JSZip();
    archive.file(
        'project.json',
        JSON.stringify({ format: 'kromacut-project', version: 1, state: {} })
    );
    archive.file('image.png', new Uint8Array(16));
    const bytes = new Uint8Array(await archive.generateAsync({ type: 'uint8array' }));
    const view = new DataView(bytes.buffer);
    const name = new TextEncoder().encode('image.png');
    // Declares 129 MiB + 1 in image.png's central directory record, as an oversized entry would.
    for (let at = 0; at + 46 + name.length < bytes.length; at++) {
        if (
            view.getUint32(at, true) === 0x02014b50 &&
            name.every((byte, i) => bytes[at + 46 + i] === byte)
        ) {
            view.setUint32(at + 24, 129 * 1024 * 1024 + 1, true);
        }
    }
    const file = new Blob([bytes]);
    await assert.rejects(decodeProject(file), { message: 'tooLarge' });
});

test('a thumbnail leads the file, is read from its start, and changes nothing else', async () => {
    const state = readProjectState({ name: 'Fox' });
    const thumbnail = new Blob([new Uint8Array(5000).fill(7)], { type: 'image/png' });
    const file = await encodeProject({ state, image, thumbnail });
    const head = new Uint8Array(await file.slice(0, 6000).arrayBuffer());
    const read = projectThumbnail(head);
    assert.deepEqual(
        new Uint8Array(await read!.arrayBuffer()),
        new Uint8Array(await thumbnail.arrayBuffer())
    );
    const reopened = await decodeProject(file);
    assert.deepEqual(reopened.state, state);
    assert.equal(reopened.image.size, image.size);

    // Cut short, saved before thumbnails, or not a project at all.
    assert.equal(projectThumbnail(head.slice(0, 3000)), null);
    const old = await encodeProject({ state, image });
    assert.equal(projectThumbnail(new Uint8Array(await old.arrayBuffer())), null);
    assert.equal(projectThumbnail(new Uint8Array(40)), null);
    assert.equal(projectThumbnail(new Uint8Array()), null);

    // One too large for the part the page reads is left out.
    const large = new Blob([new Uint8Array(THUMBNAIL_HEAD_BYTES)]);
    const without = await encodeProject({ state, image, thumbnail: large });
    assert.equal(projectThumbnail(new Uint8Array(await without.arrayBuffer())), null);
});

test('a project keeps every build setting', async () => {
    const filaments = [
        { id: 'a', color: '#abcdef', td: 0.4, name: 'Mine' },
        { id: 'b', color: '#112233', td: 0.2 },
    ];
    // A value other than the default for each; a new setting needs one here.
    const changed: Required<BuildSettings> = {
        layerHeight: 0.16,
        slicerFirstLayerHeight: 0.24,
        pixelSize: 0.3,
        smoothMeshingStrength: 'medium',
        filamentSwaps: 'by-hand',
        filaments,
        paintMode: 'manual',
        autoPaintMaxHeight: 2.4,
        calibrationLayerHeight: 0.08,
        enhancedColorMatch: false,
        keepShading: false,
        preserveSeparation: true,
        separationMaxDeltaE: 4,
        failOnSeparationError: false,
        maxRepeatedSwaps: 4,
        transitionOpacity: 0.8,
        heightDithering: true,
        ditherLineWidth: 0.6,
        omitAtRiskPixels: true,
        flatPaint: true,
        flatPaintFaceUp: true,
        regionStacks: true,
        regionStacksMaxFilaments: 2,
        optimizerAlgorithm: 'thorough',
        optimizerSeed: 7,
        regionWeightingMode: 'center',
        importantAreaStrength: 80,
        multiHeadMode: true,
        multiHeadCount: 3,
        multiHeadSearchDepth: 'thorough',
        multiHeadColorMode: 'color',
        fillerFilamentId: 'a',
        baseFilamentId: 'b',
        printProfile: { id: 'p', name: 'Fine', settings: { walls: 3 } },
    };
    for (const key of BUILD_SETTING_KEYS) {
        assert.ok(key in changed, `${key} needs a value here`);
        // One at a time, because some settings turn others off.
        const settings = { ...DEFAULT_BUILD_SETTINGS, filaments, [key]: changed[key] };
        if (key === 'preserveSeparation' || key === 'heightDithering') settings.keepShading = false;
        if (key === 'enhancedColorMatch') settings.keepShading = false;
        assert.notDeepEqual(settings[key], DEFAULT_BUILD_SETTINGS[key], key);
        const state = readProjectState({ name: 'Fox', print: settings, working3D: settings });
        const reopened = (await decodeProject(await encodeProject({ state, image }))).state;
        const opened = createBuildSettings(reopened.working3D ?? {}, reopened.print);
        assert.deepEqual({ ...opened }, { ...settings }, key);
    }
});
