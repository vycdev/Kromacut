import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChanges, sameBuildRequest, sameNumbers } from '../src/lib/buildFreshness.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import type { BuildSettings } from '../src/types/index.ts';

test('settings that change the built model make the build outdated', () => {
    const built = createBuildSettings({ paintMode: 'autopaint' });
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
    ] as const) {
        assert.ok(sameBuildRequest(built, { ...built, ...change }), JSON.stringify(change));
    }
    const flat = { ...built, flatPaint: true };
    assert.equal(sameBuildRequest(flat, { ...flat, flatPaintFaceUp: true }), false);
    for (const mode of [{ heightDithering: true }, { omitAtRiskPixels: true }]) {
        const sized = { ...built, ...mode };
        assert.equal(sameBuildRequest(sized, { ...sized, ditherLineWidth: 0.6 }), false);
    }
    const heads = { ...built, multiHeadMode: true };
    assert.equal(sameBuildRequest(heads, { ...heads, multiHeadCount: 6 }), false);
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
    const settings = createBuildSettings({ paintMode: 'autopaint', filaments: [filament] });
    const built = { settings, calibration: 'a' };
    const changed = (changes: Partial<BuildSettings>, calibration = 'a', marked = false) =>
        buildChanges(built, { settings: { ...settings, ...changes }, calibration }, marked);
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
    const manual = { ...built, settings: { ...settings, paintMode: 'manual' as const } };
    assert.deepEqual(buildChanges(manual, built, false), []);
});

test('Detail is named on its own, and not when it only follows Enhanced color matching', () => {
    const settings = createBuildSettings({ paintMode: 'autopaint', enhancedColorMatch: true });
    const names = (a: Partial<BuildSettings>, b: Partial<BuildSettings>) =>
        buildChanges(
            { settings: { ...settings, ...a }, calibration: '' },
            { settings: { ...settings, ...b }, calibration: '' },
            false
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

test('number lists compare by value and length', () => {
    assert.ok(sameNumbers([1, 2], [1, 2]));
    assert.equal(sameNumbers([1, 2], [2, 1]), false);
    assert.equal(sameNumbers([1], [1, 2]), false);
});
