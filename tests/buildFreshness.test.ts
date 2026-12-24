import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildChanges,
    sameBuildRequest,
    sameNumbers,
    samePlannedStacks,
} from '../src/lib/buildFreshness.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import type { BuildSettings } from '../src/types/index.ts';

test('settings that change the built model make the build outdated', () => {
    const built = createBuildSettings({ paintMode: 'autopaint', enhancedColorMatch: true });
    assert.ok(sameBuildRequest(built, { ...built }));
    for (const change of [
        { pixelSize: 0.2 },
        { layerHeight: 0.2 },
        { smoothMeshingStrength: 'medium' },
        { flatPaint: true },
        { heightDithering: true },
        { multiHeadMode: true },
        { paintMode: 'manual' },
    ] as const) {
        assert.equal(
            sameBuildRequest(built, { ...built, ...change }),
            false,
            JSON.stringify(change)
        );
    }
});

test('an option of a mode that is off in both leaves the build as it is', () => {
    const built = createBuildSettings({ paintMode: 'autopaint' });
    for (const change of [
        { flatPaintFaceUp: true },
        { regionStacksMaxFilaments: 8 },
        { multiHeadCount: 6, multiHeadSearchDepth: 'fast', multiHeadColorMode: 'color' },
        { separationMaxDeltaE: 3 },
        { ditherLineWidth: 0.6 },
        { baseFilamentId: 'not-in-the-profile' },
    ] as const) {
        assert.ok(sameBuildRequest(built, { ...built, ...change }), JSON.stringify(change));
    }
    const flat = { ...built, flatPaint: true };
    assert.equal(sameBuildRequest(flat, { ...flat, flatPaintFaceUp: true }), false);
    const dithered = { enhancedColorMatch: true, heightDithering: true };
    for (const mode of [dithered, { omitAtRiskPixels: true }]) {
        const sized = { ...built, ...mode };
        assert.equal(sameBuildRequest(sized, { ...sized, ditherLineWidth: 0.6 }), false);
    }
    // A region's own stack is never dithered, but the shared stack it can fall back to is.
    const regions = { ...built, ...dithered, regionStacks: true };
    for (const change of [{ heightDithering: false }, { ditherLineWidth: 0.6 }]) {
        assert.ok(sameBuildRequest(regions, { ...regions, ...change }, true));
        assert.equal(sameBuildRequest(regions, { ...regions, ...change }, false), false);
    }
    // An opened project can have Dithering without enhanced matching, where only Multi-head uses it.
    const bright = { ...built, heightDithering: true };
    assert.ok(sameBuildRequest(bright, { ...bright, ditherLineWidth: 0.6 }));
    const brightHeads = { ...bright, multiHeadMode: true };
    assert.equal(sameBuildRequest(brightHeads, { ...brightHeads, ditherLineWidth: 0.6 }), false);
    const heads = { ...built, multiHeadMode: true };
    assert.equal(sameBuildRequest(heads, { ...heads, multiHeadCount: 6 }), false);
    // An opened project can have Flat Paint and Multi-head on, where only Flat Paint runs.
    const both = { ...heads, flatPaint: true };
    for (const change of [
        { multiHeadCount: 6 },
        { importantAreaStrength: 80 },
        { multiHeadMode: false },
    ]) {
        assert.ok(sameBuildRequest(both, { ...both, ...change }), JSON.stringify(change));
    }
});

test('settings covered by the Auto-paint result, and Auto-paint ones in Manual, are ignored', () => {
    const built = createBuildSettings({ paintMode: 'autopaint' });
    assert.ok(sameBuildRequest(built, { ...built, optimizerSeed: 7, calibrationLayerHeight: 0.3 }));
    const manual = createBuildSettings({ paintMode: 'manual' });
    assert.ok(sameBuildRequest(manual, { ...manual, flatPaint: true }));
    assert.equal(sameBuildRequest(manual, { ...manual, pixelSize: 0.3 }), false);
});

test('an outdated Auto-paint model names what changed', () => {
    const filament = { id: 'a', color: '#101010', td: 0.4, name: 'Black' };
    const settings = createBuildSettings({
        paintMode: 'autopaint',
        enhancedColorMatch: true,
        filaments: [filament],
    });
    const built = { settings, calibration: 'a', fillerId: null };
    const changed = (
        changes: Partial<BuildSettings>,
        calibration = 'a',
        marked = false,
        fillerId: string | null = null
    ) =>
        buildChanges(
            built,
            { settings: { ...settings, ...changes }, calibration, fillerId },
            { marked }
        );
    assert.deepEqual(changed({ layerHeight: 0.2, filaments: [{ ...filament, td: 0.5 }] }), [
        'layerHeight',
        'filaments',
    ]);
    // A new name prints the same, and the rest changes nothing or only the downloaded file.
    assert.deepEqual(
        changed({
            filaments: [{ ...filament, name: 'Coal' }],
            multiHeadCount: 6,
            filamentSwaps: 'by-hand',
            printProfile: { id: 'p', name: 'Mine', settings: {} },
            importantAreaStrength: 80,
        }),
        []
    );
    assert.deepEqual(changed({ importantAreaStrength: 80 }, 'a', true), ['importantAreaStrength']);
    // A finished Palette Proof is named beside the settings.
    assert.deepEqual(changed({ pixelSize: 0.3 }, 'b'), ['pixelSize', 'calibration']);
    // The foundation filament as the filler is the same as Auto, and so resolves to none.
    assert.deepEqual(changed({ fillerFilamentId: 'a' }), []);
    assert.deepEqual(changed({ fillerFilamentId: 'a' }, 'a', false, 'a'), ['fillerFilamentId']);
    const manual = { ...built, settings: { ...settings, paintMode: 'manual' as const } };
    assert.deepEqual(buildChanges(manual, built), []);
});

test('Detail is named on its own, and not when it only follows Enhanced color matching', () => {
    const settings = createBuildSettings({ paintMode: 'autopaint', enhancedColorMatch: true });
    const names = (a: Partial<BuildSettings>, b: Partial<BuildSettings>) =>
        buildChanges(
            { settings: { ...settings, ...a }, calibration: '', fillerId: null },
            { settings: { ...settings, ...b }, calibration: '', fillerId: null }
        );
    const off = { enhancedColorMatch: false, keepShading: false };
    assert.deepEqual(names({ keepShading: true }, off), ['enhancedColorMatch']);
    assert.deepEqual(names(off, { keepShading: true }), ['enhancedColorMatch']);
    assert.deepEqual(names({ keepShading: true }, { keepShading: false }), ['keepShading']);
});

test('the important area counts where colors are routed by it', () => {
    const built = createBuildSettings({ paintMode: 'autopaint', regionStacks: true });
    assert.equal(sameBuildRequest(built, { ...built, importantAreaStrength: 80 }), false);
    const shared = { ...built, regionStacks: false };
    assert.ok(sameBuildRequest(shared, { ...shared, importantAreaStrength: 80 }));
});

test('a build that routes colors also depends on the plan without the important area', () => {
    const shared = createBuildSettings({ paintMode: 'autopaint' });
    const regions = { ...shared, regionStacks: true };
    const heads = { ...shared, multiHeadMode: true };
    const built = { stack: 'a', plain: 'b' };
    for (const settings of [regions, heads]) {
        assert.ok(samePlannedStacks(built, { ...built }, settings));
        assert.equal(samePlannedStacks(built, { stack: 'a', plain: 'c' }, settings), false);
        // Color separation can fail without the marks, and work after another change.
        const failed = { stack: 'a', plain: undefined };
        assert.equal(samePlannedStacks(failed, built, settings), false);
        assert.equal(samePlannedStacks(built, failed, settings), false);
    }
    // The shared stack prints as planned, whatever the other plan is.
    for (const settings of [shared, { ...heads, flatPaint: true }]) {
        assert.ok(samePlannedStacks({ stack: 'a', plain: undefined }, built, settings));
        assert.equal(samePlannedStacks(built, { stack: 'c', plain: 'b' }, settings), false);
    }
    const none = { stack: undefined, plain: undefined };
    assert.equal(samePlannedStacks(none, none, shared), false);
});

test('without enhanced matching the search settings change nothing', () => {
    const build = (changes: Partial<BuildSettings>, enhancedColorMatch: boolean) => ({
        settings: createBuildSettings({ paintMode: 'autopaint', enhancedColorMatch, ...changes }),
        calibration: '',
        fillerId: null,
    });
    const search = {
        optimizerSeed: 7,
        optimizerAlgorithm: 'deep',
        maxRepeatedSwaps: 2,
        failOnSeparationError: false,
        importantAreaStrength: 80,
    } as const;
    const marked = { marked: true };
    assert.deepEqual(buildChanges(build({}, false), build(search, false), marked), []);
    assert.equal(buildChanges(build({}, true), build(search, true), marked).length, 5);
    const regions = { regionStacks: true };
    assert.deepEqual(
        buildChanges(build(regions, false), build({ ...regions, ...search }, false), marked),
        ['importantAreaStrength']
    );
    // They come into effect with enhanced matching, but only that was changed.
    assert.deepEqual(buildChanges(build(search, false), build(search, true), marked), [
        'enhancedColorMatch',
    ]);
});

test('number lists compare by value and length', () => {
    assert.ok(sameNumbers([1, 2], [1, 2]));
    assert.equal(sameNumbers([1, 2], [2, 1]), false);
    assert.equal(sameNumbers([1], [1, 2]), false);
});
