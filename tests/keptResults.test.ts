/**
 * Kept results: what a kept build is compared by, which settings differ, and that its settings
 * give the same plan again, also after a project saved and opened it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { opaqueSwatches } from '../cli/inputs.ts';
import { editLibraryFilament, normalizeLibrary } from '../src/lib/filamentLibrary.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import { renderBuiltPicture, summarizeBuiltPicture } from '../src/lib/builtPicture.ts';
import { modelBuildSettingsFromState, planAutoPaintBuild } from '../src/lib/headlessBuild.ts';
import {
    builtPlanFingerprint,
    differentBuildSettings,
    followLibraryEditsInResult,
    isKeptBuild,
    KEPT_PICTURE_MAX_SIDE,
    keptPictureSize,
    keptResultStats,
    MAX_KEPT_RESULTS,
    needsRebuild,
    type KeptResult,
    withNewEntries,
} from '../src/lib/keptResults.ts';
import type { ModelBuildImage } from '../src/lib/modelBuild.ts';
import {
    decodeProject,
    encodeProject,
    keptResultsBytes,
    PROJECT_MAX_BYTES,
    readProjectState,
} from '../src/lib/projectFile.ts';
import type { BuildSettings } from '../src/types/index.ts';
import { makeFilament } from './helpers/appearanceFixtures.ts';

const filaments = [
    makeFilament('black', '#111111', 0.4),
    makeFilament('blue', '#2040c0', 1.1),
    makeFilament('red', '#c03020', 0.9),
    makeFilament('white', '#f4f4f0', 1.6),
];
const settingsWith = (changes: Partial<BuildSettings> = {}): BuildSettings => ({
    ...createBuildSettings(),
    paintMode: 'autopaint',
    filaments,
    ...changes,
});

/** Blocks of six colors, large enough to print. */
function blocks(): ModelBuildImage {
    const width = 24;
    const height = 16;
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [20, 22, 30],
        [40, 70, 190],
        [180, 60, 40],
        [235, 235, 230],
        [130, 130, 135],
        [220, 180, 90],
    ];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const color = colors[Math.floor(x / 8) + (y > 7 ? 3 : 0)];
            data.set([...color, 255], (y * width + x) * 4);
        }
    }
    return { data, width, height };
}

function planFrom(settings: BuildSettings) {
    const image = blocks();
    const { autoPaintMaxHeight, ...autoPaint } = settings;
    return planAutoPaintBuild({
        image,
        filtered: opaqueSwatches(image),
        filaments: settings.filaments,
        print: settings,
        autoPaint: { ...autoPaint, maxHeight: autoPaintMaxHeight },
    });
}

const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
    'base64'
);
/** A PNG the project checks accept: a valid header, padded to `size` bytes. */
function png(width = 1, height = 1, size = PNG_1X1.length) {
    const bytes = new Uint8Array(Math.max(size, PNG_1X1.length));
    bytes.set(PNG_1X1);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return new Blob([bytes], { type: 'image/png' });
}

const keptWith = (changes: Partial<KeptResult> = {}): KeptResult => ({
    id: 'result-1',
    settings: settingsWith(),
    profileId: null,
    imageChecksum: 'ab'.repeat(16),
    planFingerprint: 'plan',
    picture: { png: png(3, 2), width: 3, height: 2 },
    stats: {
        averageDeltaE: 4.25,
        unprintedShare: 0.125,
        heightMm: 1.4,
        swaps: 3,
        filaments: [{ color: '#111111', name: 'Coal' }, { color: '#F4F4F0' }],
    },
    ...changes,
});
const state = readProjectState({ name: 'Kept' });
const image = png();
const reopen = async (kept: KeptResult[]) =>
    (await decodeProject(await encodeProject({ state, image, kept }))).kept;

test('a saved project keeps the filament colors as written, so it gives the same plan', async () => {
    const colors = ['#abc', '#2040c0', '#F4F4F0'];
    const working3D = settingsWith({
        filaments: colors.map((color, index) => makeFilament(`f${index}`, color, 1)),
    });
    const saved = await encodeProject({ state: readProjectState({ working3D }), image });
    const opened = (await decodeProject(saved)).state.working3D.filaments;
    assert.deepEqual(
        opened?.map(({ color }) => color),
        colors
    );
});

const planCases: [string, Partial<BuildSettings>][] = [
    ['the defaults, with Keep shading and no seed', {}],
    ['closest colors and a seed', { keepShading: false, optimizerSeed: 4711 }],
    [
        'a height limit, repeats, a base layer and a filler',
        {
            autoPaintMaxHeight: 1.6,
            layerHeight: 0.08,
            slicerFirstLayerHeight: 0.16,
            maxRepeatedSwaps: 2,
            transitionOpacity: 0.8,
            optimizerAlgorithm: 'thorough',
            regionWeightingMode: 'center',
            baseFilamentId: 'white',
            fillerFilamentId: 'black',
        },
    ],
    ['height dithering', { keepShading: false, heightDithering: true, ditherLineWidth: 0.6 }],
    ['Flat Paint', { flatPaint: true, flatPaintFaceUp: true }],
    ['per-region stacks', { regionStacks: true, regionStacksMaxFilaments: 3 }],
    ['Multi-head', { multiHeadMode: true, multiHeadCount: 3, multiHeadColorMode: 'color' }],
];

for (const [name, changes] of planCases) {
    test(`a kept result's settings give the same plan again: ${name}`, async () => {
        const settings = settingsWith(changes);
        const first = planFrom(settings);
        const fingerprint = first.state.autoPaintResult?.finalStack?.fingerprint;
        assert.ok(fingerprint);
        const [saved] = (await reopen([keptWith({ settings, planFingerprint: fingerprint })]))!;
        assert.deepEqual(differentBuildSettings(saved.settings, settings), []);

        const again = planFrom(saved.settings);
        assert.equal(again.state.autoPaintResult?.finalStack?.fingerprint, saved.planFingerprint);
        const draw = async (plan: typeof first) =>
            (await renderBuiltPicture(plan.simulation, modelBuildSettingsFromState(plan.state)))
                .data;
        assert.deepEqual(await draw(again), await draw(first));
    });
}

test('the color match is of the built colors, not of the closest printable ones', async () => {
    const image = blocks();
    const results = await Promise.all(
        [false, true].map(async (enhancedColorMatch) => {
            const plan = planFrom(settingsWith({ enhancedColorMatch }));
            const built = await renderBuiltPicture(
                plan.simulation,
                modelBuildSettingsFromState(plan.state)
            );
            return keptResultStats(plan.state, summarizeBuiltPicture(image, built), 1.4);
        })
    );
    const [byBrightness, enhanced] = results.map((stats) => stats.averageDeltaE!);
    assert.ok(enhanced < byBrightness, `${enhanced} is a closer match than ${byBrightness}`);
});

test('the numbers count hand swaps and list only the filaments a build loads', () => {
    const summary = { averageDeltaE: 5, unprintedShare: 0 };
    const spare = makeFilament('spare', '#00ff00', 1);
    const shared = planFrom(settingsWith({ filaments: [...filaments, spare] })).state;
    const layers = shared.autoPaintResult!.finalStack!.layers;
    const top = layers.length;
    // A build of a dark image can stop below the planned top, which then never prints.
    const firstSwap = layers.findIndex((layer) => layer.filamentId !== layers[0].filamentId);
    assert.ok(firstSwap > 0);
    for (const [printed, partial] of [
        [top, false],
        [firstSwap, true],
    ] as const) {
        const built = layers.slice(0, printed);
        const stats = keptResultStats(shared, summary, built.at(-1)!.endHeight);
        const loaded = new Set(built.map((layer) => layer.filamentId));
        assert.equal(stats.filaments.length, loaded.size);
        assert.equal(
            stats.swaps,
            built.filter((layer, i) => i > 0 && layer.filamentId !== built[i - 1].filamentId).length
        );
        assert.equal(stats.swaps === 0, partial);

        // Face-down, the slab adds a clear first layer under the same stack.
        const { layerHeight, slicerFirstLayerHeight } = shared;
        const faceDown = keptResultStats(
            { ...shared, flatPaint: true },
            summary,
            slicerFirstLayerHeight + printed * layerHeight
        );
        assert.deepEqual(faceDown.filaments, stats.filaments);
    }

    // These change filaments inside layers, which only the printer can do.
    for (const changes of [{ flatPaint: true }, { regionStacks: true }]) {
        const automatic = planFrom(settingsWith(changes)).state;
        assert.equal(keptResultStats(automatic, summary, 1.4).swaps, null);
    }
});

test('different settings leave out the ones that do nothing in either build', () => {
    const base = settingsWith();
    assert.deepEqual(differentBuildSettings(base, { ...base, calibrationLayerHeight: 0.3 }), []);
    assert.deepEqual(differentBuildSettings(base, { ...base, multiHeadCount: 7 }), []);
    assert.deepEqual(
        differentBuildSettings(base, { ...base, multiHeadMode: true, multiHeadCount: 7 }).sort(),
        ['multiHeadCount', 'multiHeadMode']
    );
    assert.deepEqual(differentBuildSettings(base, { ...base, optimizerSeed: 3 }), [
        'optimizerSeed',
    ]);
    // Without separation it still changes the automatic seed, and so the plan.
    assert.deepEqual(differentBuildSettings(base, { ...base, failOnSeparationError: false }), [
        'failOnSeparationError',
    ]);
    const printProfile = { id: 'p1', name: 'Fast', settings: {} };
    assert.deepEqual(differentBuildSettings(base, { ...base, printProfile }), ['printProfile']);
    // These two only change the download; the model stays as it is.
    assert.ok(!needsRebuild(base, { ...base, printProfile, filamentSwaps: 'by-hand' }));
    assert.ok(needsRebuild(base, { ...base, pixelSize: 0.3 }));
    const recalibrated = filaments.map((filament, i) => (i ? filament : { ...filament, td: 0.5 }));
    assert.deepEqual(differentBuildSettings(base, { ...base, filaments: recalibrated }), [
        'filaments',
    ]);
});

test('a build is a kept one only with its settings, plan and image', () => {
    const kept = keptWith();
    assert.ok(isKeptBuild(kept, { ...kept, settings: { ...kept.settings } }));
    const byHand = { ...kept.settings, filamentSwaps: 'by-hand' as const };
    assert.ok(isKeptBuild(kept, { ...kept, settings: byHand }));
    // The strength of an important area counts only when there is one.
    const strength = { ...kept.settings, importantAreaStrength: 90 };
    assert.ok(isKeptBuild(kept, { ...kept, settings: strength }));
    assert.ok(!isKeptBuild(kept, { ...kept, settings: strength, marked: true }));
    assert.ok(!isKeptBuild(kept, { ...kept, planFingerprint: 'other' }));
    assert.ok(!isKeptBuild(kept, { ...kept, imageChecksum: 'cd'.repeat(16) }));
    assert.ok(!isKeptBuild(kept, { ...kept, settings: { ...kept.settings, pixelSize: 0.3 } }));
});

test('a kept result follows library edits, but keeps the color its plan was made for', () => {
    const kept = keptWith();
    const library = normalizeLibrary(kept.settings.filaments);
    const [first] = library;
    const edit = (changes: Parameters<typeof editLibraryFilament>[2]) =>
        followLibraryEditsInResult(
            kept,
            library,
            editLibraryFilament(library, first.id, changes, ({ name }) => name ?? '')
        );
    const renamed = edit({ name: 'Coal', brand: 'Acme', slicer: { profile: 'My PLA' } });
    const { name, brand, slicer, ...rest } = renamed.settings.filaments[0];
    assert.deepEqual([name, brand, slicer], ['Coal', 'Acme', { profile: 'My PLA' }]);
    assert.equal(rest.td, kept.settings.filaments[0].td);
    assert.equal(renamed.settings.filaments[1], kept.settings.filaments[1]);
    assert.ok(renamed.stats.filaments.some((filament) => filament.name === 'Coal'));
    // The same model, so nothing asks for a rebuild.
    assert.ok(!needsRebuild(kept.settings, renamed.settings));
    assert.ok(isKeptBuild(renamed, kept));

    assert.equal(edit({ name: 'Coal', color: '#444444' }), kept);
    assert.equal(followLibraryEditsInResult(kept, library, library.slice(1)), kept);

    // An entry made after the build, as for a filament from a project, is followed too.
    const before = withNewEntries(library.slice(1), library);
    const later = editLibraryFilament(library, first.id, { name: 'Coal' }, ({ name }) => name!);
    const followed = followLibraryEditsInResult(kept, before, later);
    assert.equal(followed.settings.filaments[0].name, 'Coal');
    assert.equal(withNewEntries(library, later), library);
});

test('a build that fell back to the shared stack is another plan', () => {
    const settings = settingsWith({ regionStacks: true });
    const { state } = planFrom(settings);
    const routed = { ...state, requestedSettings: settings };
    assert.ok(routed.regionStackPlan);
    assert.notEqual(
        builtPlanFingerprint({ ...routed, regionStackPlan: undefined }),
        builtPlanFingerprint(routed)
    );
    // So is another routing that marks gave the same shared stack; a filament's name is not.
    const match = { marked: 1, rest: 1 };
    const marked = {
        ...routed,
        autoPaintResult: { ...routed.autoPaintResult!, importantArea: { after: match } },
    };
    const withStacks = (stacks: typeof routed.regionStackPlan.stacks) =>
        builtPlanFingerprint({
            ...marked,
            regionStackPlan: { ...routed.regionStackPlan!, stacks },
        });
    const { stacks } = routed.regionStackPlan;
    assert.notEqual(withStacks(stacks.slice(1)), builtPlanFingerprint(marked));
    const renamed = stacks.map((stack) => ({
        ...stack,
        runs: stack.runs.map((run) => ({ ...run, filamentName: 'Renamed' })),
    }));
    assert.equal(withStacks(renamed), builtPlanFingerprint(marked));
    // Marks that kept the usual build leave it the same plan.
    const unhelped = { ...routed.autoPaintResult!, importantArea: { before: match, after: match } };
    assert.equal(
        builtPlanFingerprint({ ...marked, autoPaintResult: unhelped }),
        builtPlanFingerprint(routed)
    );
});

test('a kept picture is scaled down to its limit and never up', () => {
    assert.deepEqual(keptPictureSize(640, 480), { width: 640, height: 480 });
    assert.deepEqual(keptPictureSize(8192, 2048), { width: KEPT_PICTURE_MAX_SIDE, height: 256 });
    assert.deepEqual(keptPictureSize(1, 16384), { width: 1, height: KEPT_PICTURE_MAX_SIDE });
});

test('a project round-trips its kept results', async () => {
    const kept = [
        keptWith({ profileId: 'profile-1', marked: true }),
        keptWith({
            settings: settingsWith({
                flatPaint: true,
                optimizerSeed: 9,
                filamentSwaps: 'by-hand',
                printProfile: { id: 'p1', name: 'Fast', settings: { brim: 'no_brim' } },
            }),
            stats: { ...keptWith().stats, averageDeltaE: null, swaps: null },
        }),
    ];
    const reopened = (await reopen(kept))!;
    assert.equal(reopened.length, 2);
    for (const [index, result] of reopened.entries()) {
        const { picture, ...rest } = result;
        const { picture: keptPicture, ...keptRest } = kept[index];
        // Ids only tell the results of one session apart. JSON leaves out unset options.
        const plain = (value: object) => JSON.parse(JSON.stringify(value));
        assert.deepEqual(plain(rest), plain({ ...keptRest, id: rest.id }));
        assert.deepEqual([picture.width, picture.height], [3, 2]);
        assert.deepEqual(
            new Uint8Array(await picture.png.arrayBuffer()),
            new Uint8Array(await keptPicture.png.arrayBuffer())
        );
    }
});

test('older builds open a project with kept results, and a project without any is unchanged', async () => {
    const plain = await encodeProject({ state, image });
    const withKept = await encodeProject({ state, image, kept: [keptWith()] });
    const open = async (file: Blob) => JSZip.loadAsync(await file.arrayBuffer());
    // Earlier builds read these two entries by name and ignore the others.
    for (const entry of ['project.json', 'image.png']) {
        assert.deepEqual(
            await (await open(withKept)).file(entry)!.async('uint8array'),
            await (await open(plain)).file(entry)!.async('uint8array')
        );
    }
    const names = async (file: Blob) => Object.keys((await open(file)).files).sort();
    assert.deepEqual(await names(plain), ['image.png', 'project.json']);
    assert.deepEqual(await names(await encodeProject({ state, image, kept: [] })), [
        'image.png',
        'project.json',
    ]);
    assert.equal((await decodeProject(plain)).kept, undefined);
    assert.equal((await decodeProject(withKept, { history: false })).kept, undefined);
});

test('a damaged or newer kept result is left out, and the project still opens', async () => {
    const saved = await encodeProject({ state, image, kept: [keptWith(), keptWith()] });
    const change = async (edit: (zip: JSZip, json: Record<string, unknown>) => void) => {
        const zip = await JSZip.loadAsync(await saved.arrayBuffer());
        const json = JSON.parse(await zip.file('kept.json')!.async('string'));
        zip.file('kept.json', JSON.stringify(json));
        edit(zip, json);
        const file = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
        const project = await decodeProject(new Blob([new Uint8Array(file)]));
        assert.equal(project.state.name, 'Kept');
        return project.kept?.length ?? 0;
    };
    const rewrite = (zip: JSZip, json: object) => zip.file('kept.json', JSON.stringify(json));
    assert.equal(await change(() => {}), 2);
    assert.equal(await change((zip) => zip.remove('kept/0.png')), 1);
    assert.equal(await change((zip) => zip.file('kept/1.png', 'not a picture')), 1);
    assert.equal(await change((zip) => zip.file('kept.json', '{')), 0);
    assert.equal(await change((zip, json) => rewrite(zip, { ...json, version: 2 })), 0);
    assert.equal(
        await change((zip, json) => {
            const [first, second] = json.results as Record<string, unknown>[];
            rewrite(zip, { ...json, results: [first, { ...second, settings: {} }, null, 7] });
        }),
        1
    );
    const tooWide = new Uint8Array(await png(KEPT_PICTURE_MAX_SIDE + 1).arrayBuffer());
    assert.equal(await change((zip) => zip.file('kept/0.png', tooWide)), 1);
});

test('a project keeps at most the limit, and undo steps make room for kept results', async () => {
    const many = Array.from({ length: MAX_KEPT_RESULTS + 2 }, () => keptWith());
    assert.equal((await reopen(many))!.length, MAX_KEPT_RESULTS);

    // A step that only just fits without a kept picture is dropped instead of breaking the file.
    const size = 1024 * 1024;
    const kept = [keptWith({ picture: { png: png(3, 2, size), width: 3, height: 2 } })];
    assert.ok(keptResultsBytes(kept) > size);
    assert.equal(keptResultsBytes([]), 0);
    const history = {
        appVersion: '4.5.0',
        past: [{ kind: 'image' as const, image: png(2, 1, PROJECT_MAX_BYTES - size) }],
        future: [],
        unreadable: 0,
    };
    const roomy = await encodeProject({ state, image, history });
    assert.equal((await decodeProject(roomy)).history?.past.length, 1);
    const full = await decodeProject(await encodeProject({ state, image, history, kept }));
    assert.equal(full.history, undefined);
    assert.equal(full.kept?.length, 1);
});
