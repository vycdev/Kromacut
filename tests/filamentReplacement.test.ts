/**
 * Replacing a filament with an owned one (#452): what is suggested, what changes, and that the
 * comparison plans exactly the build the accepted settings give.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { opaqueSwatches } from '../cli/inputs.ts';
import {
    createEmptyAppearanceProfile,
    fingerprintAppearanceFilaments,
    serializeAppearanceProfile,
} from '../src/lib/appearanceProfile.ts';
import { DEFAULT_BUILD_SETTINGS } from '../src/lib/buildSettings.ts';
import { filamentKey } from '../src/lib/filamentLibrary.ts';
import { replaceFilament, replacementOptions } from '../src/lib/filamentReplacement.ts';
import {
    buildStateHeadSchedule,
    headlessSettingsFromBuildSettings,
    modelBuildSettingsFromState,
    planAutoPaintBuild,
} from '../src/lib/headlessBuild.ts';
import { buildModelParts, opaqueBounds } from '../src/lib/modelBuild.ts';
import { areaFromMask } from '../src/lib/importantArea.ts';
import { previewPlan } from '../src/lib/planPreview.ts';
import {
    createProfile,
    loadFilamentLibrary,
    saveFilamentLibrary,
    saveProfilesToStorage,
} from '../src/lib/profileManager.ts';
import {
    dismissProjectFilaments,
    loadProjectFilaments,
    noteProjectFilaments,
} from '../src/lib/projectFilaments.ts';
import type { BuildSettings, Filament } from '../src/types/index.ts';
import {
    adaptiveMatrixFilaments,
    adaptiveStackMatrixFixture,
} from './helpers/adaptiveStackMatrixFixture.ts';
import { makeFrontlitCalibration } from './helpers/appearanceFixtures.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';

const filament = (id: string, name: string, color: string, td = 0.4): Filament => ({
    id,
    name,
    color,
    td,
});
const black = filament('black', 'Black', '#16161a', 0.06);
const scarlet = filament('scarlet', 'Scarlet Red', '#d9282e');
const orange = filament('orange', 'Orange', '#f28c34', 0.42);
const white = filament('white', 'White', '#f6f3ea', 0.5);
const working = [black, scarlet, orange, white];
const fireRed = filament('fire', 'Fire Red', '#c8202f', 0.36);
const namesOf = (options: { filament: Filament }[]) => options.map((o) => o.filament.name);

test('owned filaments are suggested by color and hiding distance', () => {
    const thinRed = filament('thin', 'Thin Red', '#d72a30', 1.7);
    const blue = filament('blue', 'Blue', '#2040c0');
    const options = replacementOptions(
        scarlet,
        [blue, thinRed, orange, scarlet, fireRed],
        working,
        [],
        []
    );
    // The nearly identical red hides over four times slower, so it is no close replacement.
    assert.deepEqual(namesOf(options), ['Fire Red', 'Thin Red', 'Orange', 'Blue']);
    assert.deepEqual(
        options.map(({ close }) => close),
        [true, false, false, false]
    );
    assert.deepEqual(
        options.map(({ loaded }) => loaded),
        [false, false, true, false]
    );
});

test('a suggestion uses the working copy, then the profile’s, then a calibrated one', () => {
    const calibration = makeFrontlitCalibration([0.3, 0.31, 0.32], { filamentColor: '#c8202f' });
    const measured = { ...fireRed, id: 'measured', td: 0.31, calibration };
    const inProfile = { ...fireRed, id: 'in-profile', td: 0.33 };
    const pick = (selected: Filament[], others: Filament[][], loaded = working) =>
        replacementOptions(scarlet, [fireRed], loaded, selected, others)[0].filament;

    const fromLibrary = pick([], [[{ ...fireRed, td: 0.9 }]]);
    assert.equal(fromLibrary.td, 0.36);
    assert.notEqual(fromLibrary.id, fireRed.id);
    const fromOther = pick([], [[measured]]);
    assert.deepEqual({ ...fromOther, id: 'measured' }, measured);
    assert.notEqual(fromOther.id, 'measured');
    // The selected profile's measurements know its own filament ids.
    assert.deepEqual(pick([inProfile], [[measured]]), inProfile);
    const used = { ...fireRed, id: 'used', td: 0.5 };
    assert.deepEqual(pick([inProfile], [[measured]], [...working, used]), used);

    // Slicer settings are the library's; the copy's older ones would end Undo once synced.
    const slicer = { nozzleTemp: 215 };
    const older = { ...inProfile, slicer: { nozzleTemp: 200 } };
    const [option] = replacementOptions(scarlet, [{ ...fireRed, slicer }], working, [older], []);
    assert.deepEqual(option.filament, { ...inProfile, slicer });
});

test('a replacement takes the place, base layer and filler of every copy', () => {
    const settings = {
        filaments: [black, scarlet, orange, { ...scarlet, id: 'scarlet-2', td: 0.3 }, white],
        baseFilamentId: 'scarlet-2',
        fillerFilamentId: 'scarlet',
    };
    const before = structuredClone(settings);
    const next = replaceFilament(settings, scarlet, fireRed);
    assert.deepEqual(next, {
        filaments: [black, fireRed, orange, white],
        baseFilamentId: 'fire',
        fillerFilamentId: 'fire',
    });
    assert.deepEqual(settings, before);

    // Other choices stay, and an id in use is not given out twice.
    const other = replaceFilament(
        { ...settings, baseFilamentId: 'white', fillerFilamentId: null },
        scarlet,
        { ...fireRed, id: 'orange' }
    );
    assert.equal(other.baseFilamentId, 'white');
    assert.equal(other.fillerFilamentId, null);
    assert.equal(new Set(other.filaments.map(({ id }) => id)).size, 4);

    // The profile's copy keeps the id its measurements know, even when the replaced one shares it.
    const own = { ...fireRed, id: 'scarlet' };
    assert.deepEqual(replaceFilament(settings, scarlet, own).filaments, [
        black,
        own,
        orange,
        white,
    ]);
});

test('a replacement that is loaded already is not listed twice', () => {
    const next = replaceFilament(
        { filaments: working, baseFilamentId: 'scarlet', fillerFilamentId: 'black' },
        scarlet,
        { ...orange, id: 'library-orange', td: 9 }
    );
    assert.deepEqual(next, {
        filaments: [black, orange, white],
        baseFilamentId: 'orange',
        fillerFilamentId: 'black',
    });
});

testWithStorage('a project’s filaments count as missing until the user has them', () => {
    assert.deepEqual(loadProjectFilaments(), { keys: [], dismissed: [] });
    saveProfilesToStorage([createProfile('Mine', [white])], [black]);
    noteProjectFilaments([{ ...black, id: 'other' }, white, scarlet, { ...scarlet, id: 's2' }]);
    assert.deepEqual(loadProjectFilaments().keys, [filamentKey(scarlet)]);
    dismissProjectFilaments([scarlet]);

    // Another tab still works with the first project's filaments, so they stay known.
    noteProjectFilaments([orange]);
    assert.deepEqual(loadProjectFilaments(), {
        keys: [filamentKey(scarlet), filamentKey(orange)],
        dismissed: [filamentKey(scarlet)],
    });
    noteProjectFilaments([scarlet]);
    assert.deepEqual(loadProjectFilaments().dismissed, []);

    saveFilamentLibrary([...loadFilamentLibrary(), scarlet]);
    noteProjectFilaments([]);
    assert.deepEqual(loadProjectFilaments().keys, [filamentKey(orange)]);
    localStorage.setItem('kromacut.autopaint.projectFilaments.v1', '{"keys":7}');
    assert.deepEqual(loadProjectFilaments().keys, []);
});

test('a plan shaped by a Stack Matrix alone counts as measured', async () => {
    const image = poster();
    const settings: BuildSettings = {
        ...DEFAULT_BUILD_SETTINGS,
        paintMode: 'autopaint',
        enhancedColorMatch: true,
        layerHeight: 0.04,
        slicerFirstLayerHeight: 0.1,
        pixelSize: 0.5,
        filaments: adaptiveMatrixFilaments,
    };
    const appearance = {
        ...createEmptyAppearanceProfile(),
        stackMatrices: [
            adaptiveStackMatrixFixture(fingerprintAppearanceFilaments(adaptiveMatrixFilaments)),
        ],
    };
    const plan = (appearanceJson?: string) =>
        previewPlan({ image, filtered: opaqueSwatches(image), settings, appearanceJson });
    const measured = await plan(serializeAppearanceProfile(appearance));
    assert.equal(measured.search.result.finalStack.appearanceModel.applied, false);
    assert.equal(measured.measured, true);
    assert.equal((await plan()).measured, false);
});

function poster() {
    const width = 30;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    const colors = [
        [214, 40, 46],
        [238, 140, 52],
        [246, 240, 230],
        [120, 30, 40],
        [22, 22, 26],
    ];
    for (let i = 0; i < width * height; i++) {
        const x = i % width;
        const y = Math.floor(i / width);
        data.set([...colors[(Math.floor(x / 6) + (y > 9 ? 2 : 0)) % 5], 255], i * 4);
    }
    return { data, width, height };
}

const MODES: [string, Partial<BuildSettings>][] = [
    ['relief', {}],
    ['brightness mapping', { enhancedColorMatch: false }],
    ['a base layer and a filler', { baseFilamentId: 'scarlet', fillerFilamentId: 'white' }],
    ['Flat Paint', { flatPaint: true, flatPaintFaceUp: false, baseFilamentId: 'white' }],
    ['Flat Paint face up', { flatPaint: true, flatPaintFaceUp: true }],
    ['per-region stacks', { regionStacks: true }],
    ['Multi-head', { multiHeadMode: true, multiHeadCount: 2, maxRepeatedSwaps: 4 }],
];
test('the comparison plans for the marked area, and so does the plan it hands over', async () => {
    const image = poster();
    const { width, height } = image;
    const mask = Uint8Array.from({ length: width * height }, (_, i) => (i % width < 6 ? 1 : 0));
    const request = {
        image,
        filtered: opaqueSwatches(image),
        settings: {
            ...DEFAULT_BUILD_SETTINGS,
            paintMode: 'autopaint',
            enhancedColorMatch: true,
            regionStacks: true,
            filaments: working,
        } satisfies BuildSettings,
        importantArea: areaFromMask(mask, width, height),
    };
    const preview = await previewPlan(request);
    assert.ok(preview.search.plainResult);
    assert.ok(preview.search.result.importantArea);
    assert.deepEqual(await previewPlan({ ...request, search: preview.search }), preview);
});

for (const [mode, changes] of MODES) {
    test(`the comparison plans the build that follows: ${mode}`, async () => {
        const image = poster();
        const filtered = opaqueSwatches(image);
        const before: BuildSettings = {
            ...DEFAULT_BUILD_SETTINGS,
            paintMode: 'autopaint',
            enhancedColorMatch: true,
            pixelSize: 0.5,
            filaments: working,
            ...changes,
        };
        const settings = { ...before, ...replaceFilament(before, scarlet, fireRed) };
        const preview = await previewPlan({ image, filtered, settings });

        // The accepted result, planned again as the current one, is the same build.
        const again = await previewPlan({ image, filtered, settings, search: preview.search });
        assert.deepEqual(again, preview);
        const { state, simulation, regionStackPlan } = planAutoPaintBuild({
            ...headlessSettingsFromBuildSettings(settings),
            image,
            filtered,
            search: preview.search,
        });
        assert.equal(state.autoPaintResult, preview.search.result);
        const { data, width, height } = simulation;
        const noYield = { onYield: async () => {} };
        const built = await buildModelParts(
            { data, width, height },
            opaqueBounds({ data, width, height }),
            modelBuildSettingsFromState(state),
            { yieldFrame: async () => {}, meshYield: noYield, exportYield: noYield }
        );
        let top = 0;
        for (const { positions } of built!.parts) {
            for (let i = 2; i < positions.length; i += 3) top = Math.max(top, positions[i]);
        }
        // No color of this image reaches the top layers planned over the base.
        const unused = mode === 'a base layer and a filler' ? 2 * settings.layerHeight : 0;
        assert.ok(
            Math.abs(top + unused - preview.height) < 1e-4,
            `${top} against ${preview.height}`
        );
        assert.equal(
            preview.swaps === null,
            mode.startsWith('Flat Paint') || mode === 'per-region stacks'
        );
        if (mode === 'Multi-head' && state.multiHeadMode) {
            const swaps = buildStateHeadSchedule(state)!.filter((event) => !event.isPrePrint);
            assert.equal(
                preview.swaps,
                swaps.reduce((sum, event) => sum + event.swapCount, 0)
            );
        }
        if (mode === 'per-region stacks') {
            // The shared stack's filaments don't count when every region has a stack of its own.
            const printed = new Set(
                regionStackPlan!.stacks.flatMap(({ runs }) => runs.map((run) => run.filamentId))
            );
            assert.deepEqual(new Set(preview.filamentIds), printed);
        }
    });
}
