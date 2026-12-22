import assert from 'node:assert/strict';
import test from 'node:test';
import { sameBuildRequest, sameNumbers, sameRoutedArea } from '../src/lib/buildFreshness.ts';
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

test('the important area counts where colors are routed by it', () => {
    const built = createBuildSettings({ paintMode: 'autopaint', regionStacks: true });
    assert.equal(sameBuildRequest(built, { ...built, importantAreaStrength: 80 }), false);
    const shared = { ...built, regionStacks: false };
    assert.ok(sameBuildRequest(shared, { ...shared, importantAreaStrength: 80 }));

    const match = { after: { marked: 4.2, rest: 6 } };
    assert.ok(sameRoutedArea(built, match, { after: { marked: 4.2, rest: 6 } }));
    assert.equal(sameRoutedArea(built, undefined, match), false);
    assert.ok(sameRoutedArea(built, undefined, undefined));
    assert.ok(sameRoutedArea(shared, undefined, match));
});

test('number lists compare by value and length', () => {
    assert.ok(sameNumbers([1, 2], [1, 2]));
    assert.equal(sameNumbers([1, 2], [2, 1]), false);
    assert.equal(sameNumbers([1], [1, 2]), false);
});
