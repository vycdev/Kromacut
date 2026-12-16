import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_PALETTE_WEIGHT, POSTERIZE_WEIGHT } from '../src/lib/algorithmWeight.ts';
import { quantizedSwatches, resolveQuantizeApply } from '../src/lib/quantizeApply.ts';
import type { CustomPalette } from '../src/types/index.ts';

const custom: CustomPalette = {
    id: 'custom-1',
    name: 'Mine',
    version: 1,
    colors: ['#112233', '#445566', '#778899'],
    disabledColors: [1],
    createdAt: 0,
    updatedAt: 0,
};
const base = {
    algorithm: 'wu',
    finalColors: 6,
    selectedPaletteIds: [] as string[],
    customPalettes: [custom],
    keepDetail: true,
};

test('no checked palette is Auto with the chosen color count', () => {
    const { target, op } = resolveQuantizeApply(base);
    assert.deepEqual(target, { kind: 'auto', finalColors: 6 });
    assert.equal(op.type, 'quantize');
    assert.equal(op.algorithm, 'wu');
    assert.deepEqual(op.target, { kind: 'auto', finalColors: 6 });
    assert.ok(op.weight > 6, 'Auto quantizes to an intermediate palette before reducing');
});

test('a checked palette maps to its enabled colors and keeps Keep detail', () => {
    const { target, op } = resolveQuantizeApply({ ...base, selectedPaletteIds: ['custom-1'] });
    assert.deepEqual(target, { kind: 'fixed-palette', colors: ['#112233', '#778899'] });
    assert.deepEqual(op.target, {
        kind: 'palette',
        colors: ['#112233', '#778899'],
        keepDetail: true,
    });
    assert.equal(op.weight, FIXED_PALETTE_WEIGHT);

    const builtIn = resolveQuantizeApply({
        ...base,
        algorithm: 'posterize',
        selectedPaletteIds: ['p4'],
        keepDetail: false,
    });
    assert.deepEqual(builtIn.op.target, {
        kind: 'palette',
        colors: ['#F44336', '#2196F3', '#4CAF50', '#FFEB3B'],
        keepDetail: false,
    });
    assert.equal(builtIn.op.weight, POSTERIZE_WEIGHT);
});

test('unknown or empty palettes fall back to Auto; unknown algorithms posterize', () => {
    const empty: CustomPalette = { ...custom, id: 'empty', disabledColors: [0, 1, 2] };
    for (const ids of [['missing'], ['empty']]) {
        const { target } = resolveQuantizeApply({
            ...base,
            selectedPaletteIds: ids,
            customPalettes: [empty],
        });
        assert.deepEqual(target, { kind: 'auto', finalColors: 6 });
    }
    assert.equal(resolveQuantizeApply({ ...base, algorithm: 'genetic' }).op.algorithm, 'posterize');
});

test('swatches list opaque colors by hue, then the transparent remainder', () => {
    const swatches = quantizedSwatches(
        [
            { key: 0x0000ff, count: 5 },
            { key: 0xff0000, count: 3 },
            { key: 0x00ff00, count: 7 },
            { key: 0x808080, count: 1 },
        ],
        20
    );
    assert.deepEqual(
        swatches.map((s) => [s.hex, s.a, s.count, s.isTransparent]),
        [
            // Gray has hue 0 and no saturation, so it follows red.
            ['#ff0000', 255, 3, false],
            ['#808080', 255, 1, false],
            ['#00ff00', 255, 7, false],
            ['#0000ff', 255, 5, false],
            ['#000000', 0, 4, true],
        ]
    );
});

test('a fully opaque image has no transparent swatch', () => {
    const swatches = quantizedSwatches([{ key: 0x102030, count: 9 }], 9);
    assert.deepEqual(swatches, [{ hex: '#102030', a: 255, count: 9, isTransparent: false }]);
});

test('at most 16,384 swatches, keeping the most used colors', () => {
    const colors = Array.from({ length: 2 ** 14 + 10 }, (_, key) => ({
        key,
        count: key < 10 ? 1 : 2,
    }));
    const swatches = quantizedSwatches(colors, colors.length * 2);
    const opaque = swatches.filter((s) => !s.isTransparent);
    assert.equal(opaque.length, 2 ** 14);
    assert.ok(opaque.every((s) => s.count === 2));
    // Dropped colors are not counted as transparent.
    assert.equal(swatches.at(-1)?.count, colors.length * 2 - (2 ** 14 * 2 + 10));
});
