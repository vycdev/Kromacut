import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChanges, sameBuildRequest, sameNumbers } from '../src/lib/buildFreshness.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';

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
    const built = createBuildSettings({ paintMode: 'autopaint', filaments: [filament] });
    assert.deepEqual(
        buildChanges(
            built,
            { ...built, layerHeight: 0.2, filaments: [{ ...filament, td: 0.5 }] },
            true
        ),
        ['layerHeight', 'filaments']
    );
    // A new name prints the same, and settings of a mode that is off change nothing.
    const renamed = { ...built, filaments: [{ ...filament, name: 'Coal' }], multiHeadCount: 6 };
    assert.deepEqual(buildChanges({ ...built, multiHeadMode: false }, renamed, true), []);
    assert.deepEqual(buildChanges(built, built, false), ['image']);
    // The speck cleanup changed those pixels, not the image.
    const cleaned = { ...built, omitAtRiskPixels: !built.omitAtRiskPixels };
    assert.deepEqual(buildChanges(built, cleaned, false), ['omitAtRiskPixels']);
    assert.deepEqual(buildChanges({ ...built, paintMode: 'manual' }, built, true), []);
});

test('number lists compare by value and length', () => {
    assert.ok(sameNumbers([1, 2], [1, 2]));
    assert.equal(sameNumbers([1, 2], [2, 1]), false);
    assert.equal(sameNumbers([1], [1, 2]), false);
});
