import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChanges, sameBuildRequest, sameNumbers } from '../src/lib/buildFreshness.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import { areaFromMask } from '../src/lib/importantArea.ts';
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
    const built = { settings, pixels: 'a' };
    const changed = (changes: Partial<BuildSettings>, pixels = 'a') =>
        buildChanges(built, { settings: { ...settings, ...changes }, pixels });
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
    assert.deepEqual(changed({}, 'b'), ['image']);
    // The speck cleanup changed those pixels, not the image.
    assert.deepEqual(changed({ omitAtRiskPixels: !settings.omitAtRiskPixels }, 'b'), [
        'omitAtRiskPixels',
    ]);
    assert.deepEqual(
        buildChanges({ ...built, settings: { ...settings, paintMode: 'manual' } }, built),
        []
    );
});

test('an outdated Auto-paint model names the important area for its marks and its strength', () => {
    const settings = createBuildSettings({ paintMode: 'autopaint' });
    const area = (...marked: number[]) => areaFromMask(Uint8Array.from(marked), 2, 2);
    const built = { settings, pixels: 'a', importantArea: area(1, 0, 0, 0) };
    assert.deepEqual(buildChanges(built, { ...built, importantArea: area(1, 0, 0, 0) }), []);
    for (const importantArea of [area(1, 1, 0, 0), null]) {
        assert.deepEqual(buildChanges(built, { ...built, importantArea }), [
            'importantAreaStrength',
        ]);
    }
    const stronger = { ...settings, importantAreaStrength: 80 };
    assert.deepEqual(buildChanges(built, { ...built, settings: stronger }), [
        'importantAreaStrength',
    ]);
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
