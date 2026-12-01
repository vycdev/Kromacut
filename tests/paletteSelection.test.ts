import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';
import { kmeansImageData, mapImageToPalette } from '../src/lib/algorithms.ts';
import { ALL_BUILTIN_PALETTES, findBuiltInPalette } from '../src/data/palettes.ts';
import { enabledColors } from '../src/lib/paletteManager.ts';
import {
    checkedPalettes,
    normalizePaletteSelection,
    samePaletteSelection,
    selectedPaletteColors,
    type SelectablePalette,
} from '../src/lib/paletteSelection.ts';
import type { PaletteGap } from '../src/lib/paletteMapping.ts';
import type { CustomPalette } from '../src/types/index.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';

const sha256 = (data: Uint8ClampedArray) => createHash('sha256').update(data).digest('hex');

const BAMBU_ID = 'sup_bambu-pla-basic';

const custom: CustomPalette = {
    id: 'custom-1',
    name: 'Custom',
    version: 2,
    colors: ['#112233', '#ffffff', '#000000', '#ff0000'],
    disabledColors: [2],
    createdAt: 1,
    updatedAt: 1,
};

/** The palette list an Apply resolves against: built-ins, then custom palettes' enabled colors. */
const pickerPalettes: SelectablePalette[] = [
    ...ALL_BUILTIN_PALETTES,
    { id: custom.id, colors: enabledColors(custom) },
];

/** How an Apply resolved its one selected palette before several could be checked. */
function developPaletteColors(selectedPalette: string): string[] | undefined {
    const customPalette = [custom].find((p) => p.id === selectedPalette);
    return selectedPalette !== 'auto'
        ? (findBuiltInPalette(selectedPalette)?.colors ??
              (customPalette ? enabledColors(customPalette) : undefined))
        : undefined;
}

function roccoImage(): ImageData {
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    return {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
}

function imageFrom(
    width: number,
    height: number,
    pixel: (x: number, y: number) => [number, number, number, number]
): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    }
    return { data, width, height } as ImageData;
}

const copy = (image: ImageData) =>
    ({
        data: new Uint8ClampedArray(image.data),
        width: image.width,
        height: image.height,
    }) as ImageData;

test('one checked palette maps to exactly the colors a single selection used', () => {
    for (const palette of pickerPalettes) {
        if (palette.id === 'auto') continue;
        const colors = selectedPaletteColors([palette.id], pickerPalettes);
        assert.deepEqual(colors, developPaletteColors(palette.id), palette.id);
    }
    // A built-in is the same list object, so nothing is reordered or deduplicated.
    assert.equal(
        selectedPaletteColors([BAMBU_ID], pickerPalettes),
        findBuiltInPalette(BAMBU_ID)!.colors
    );
    // Auto, and a palette that no longer exists, map to nothing (the Apply uses Auto).
    assert.deepEqual(selectedPaletteColors([], pickerPalettes), []);
    assert.deepEqual(selectedPaletteColors(['deleted'], pickerPalettes), []);
});

// Pinned outputs from tests/paletteMapping.test.ts, measured before several palettes could be
// checked: nearest mapping and Keep detail of k-means 64 Rocco to Bambu Lab PLA Basic.
const ROCCO_KMEANS64_BAMBU = '471fd37727e31111359364f505facd922b118ffab86ff5e575089feb19c8b30f';
const ROCCO_KMEANS64_BAMBU_KEEP_DETAIL =
    '10a10301e43899385ae38f5d023cca9c8dfb99407d9ca59d919018939686cf97';

test('with one palette checked, Apply output is byte-identical to before', async () => {
    const source = await kmeansImageData(roccoImage(), 64);
    const colors = selectedPaletteColors([BAMBU_ID], pickerPalettes);

    const nearest = copy(source);
    await mapImageToPalette(nearest, colors);
    assert.equal(sha256(nearest.data), ROCCO_KMEANS64_BAMBU);

    const keepDetail = copy(source);
    await mapImageToPalette(keepDetail, colors, { keepDetail: true });
    assert.equal(sha256(keepDetail.data), ROCCO_KMEANS64_BAMBU_KEEP_DETAIL);

    // A custom palette with a disabled color, both ways.
    for (const keep of [false, true]) {
        const before = copy(source);
        const after = copy(source);
        await mapImageToPalette(before, developPaletteColors(custom.id)!, { keepDetail: keep });
        await mapImageToPalette(after, selectedPaletteColors([custom.id], pickerPalettes), {
            keepDetail: keep,
        });
        assert.equal(sha256(after.data), sha256(before.data), `keepDetail ${keep}`);
    }
});

test('several checked palettes combine their enabled colors once each, in picker order', () => {
    const palettes: SelectablePalette[] = [
        { id: 'a', colors: ['#000000', '#FFFFFF'] },
        { id: 'b', colors: ['#ff0000', '#ffffff', 'rgb(0, 0, 0)'] },
        { id: 'c', colors: ['#00ff00'] },
        { id: 'empty', colors: [] },
    ];
    // Check order does not matter; shared colors keep their first place.
    const expected = ['#000000', '#FFFFFF', '#ff0000', '#00ff00'];
    assert.deepEqual(selectedPaletteColors(['a', 'b', 'c'], palettes), expected);
    assert.deepEqual(selectedPaletteColors(['c', 'b', 'a'], palettes), expected);
    // Unknown and empty palettes are skipped.
    assert.deepEqual(selectedPaletteColors(['c', 'gone', 'empty'], palettes), ['#00ff00']);
    assert.deepEqual(
        checkedPalettes(['c', 'a'], palettes).map((p) => p.id),
        ['a', 'c']
    );
});

test('Keep detail and the palette gap cover every checked palette', async () => {
    const grays: SelectablePalette = { id: 'grays', colors: ['#333333', '#666666', '#ffffff'] };
    const black: SelectablePalette = { id: 'black', colors: ['#000000'] };
    const palettes = [grays, black];
    // Left half black, right half stripes of two dark grays.
    const source = imageFrom(40, 10, (x) =>
        x < 20 ? [0, 0, 0, 255] : x % 2 ? [0x2e, 0x2e, 0x2e, 255] : [0x40, 0x40, 0x40, 255]
    );

    const grayOnly = copy(source);
    let grayGap: PaletteGap | null = null;
    await mapImageToPalette(grayOnly, selectedPaletteColors(['grays'], palettes), {
        keepDetail: true,
        onPaletteGap: (gap) => (grayGap = gap),
    });
    assert.equal(grayGap!.tone, 'dark');
    assert.ok(grayGap!.share >= 0.5);

    const both = copy(source);
    let bothGap: PaletteGap | null = null;
    const union = selectedPaletteColors(['grays', 'black'], palettes);
    await mapImageToPalette(both, union, {
        keepDetail: true,
        onPaletteGap: (gap) => (bothGap = gap),
    });
    // Black now has a close color, so the gap shrinks to nothing notable.
    assert.ok(bothGap!.share < 0.25, `share ${bothGap!.share}`);
    // The black half maps to the second palette's black.
    assert.deepEqual([...both.data.slice(0, 4)], [0, 0, 0, 255]);
    // Keep detail still keeps the two stripe grays apart, using colors from either palette.
    const stripe = (image: ImageData, x: number) =>
        [...image.data.slice((5 * 40 + x) * 4, (5 * 40 + x) * 4 + 3)].join(',');
    assert.notEqual(stripe(both, 30), stripe(both, 31));
    const allowed = new Set(union.map((c) => c.toLowerCase()));
    for (let i = 0; i < both.data.length; i += 4) {
        const hex =
            '#' +
            [both.data[i], both.data[i + 1], both.data[i + 2]]
                .map((v) => v.toString(16).padStart(2, '0'))
                .join('');
        assert.ok(allowed.has(hex), hex);
    }
});

test('selections compare as sets and stored values are cleaned', () => {
    assert.equal(samePaletteSelection(['a', 'b'], ['b', 'a']), true);
    assert.equal(samePaletteSelection(['a'], ['a', 'b']), false);
    assert.equal(samePaletteSelection([], []), true);
    assert.deepEqual(normalizePaletteSelection(['a', 'a', '', 'auto', 'b']), ['a', 'b']);
    assert.equal(normalizePaletteSelection('p4'), null);
    assert.equal(normalizePaletteSelection(['p4', 3]), null);
    assert.equal(normalizePaletteSelection(null), null);
});
