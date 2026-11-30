import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';
import { kmeansImageData, mapImageToPalette } from '../src/lib/algorithms.ts';
import { SUPPLIER_PALETTES } from '../src/data/supplierFilaments.ts';
import {
    KEEP_DETAIL,
    PALETTE_GAP_DELTA_E,
    PALETTE_GAP_MIN_SHARE,
    indexImageColors,
    isNotablePaletteGap,
    keepDetailColors,
    mostFrequent,
    nearestPaletteIndex,
    parsePaletteColor,
    solveKeepDetail,
    srgbToLab,
    toneOf,
    visiblePaletteGap,
    type AppliedPaletteGap,
    type PaletteGap,
} from '../src/lib/paletteMapping.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';

const sha256 = (data: Uint8ClampedArray) => createHash('sha256').update(data).digest('hex');

const BAMBU = SUPPLIER_PALETTES.find((p) => p.id.endsWith('bambu-pla-basic'))!.colors;

/** Many colors, some fully transparent pixels and some partial alpha. */
function patternImage(width = 97, height = 61): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 4;
            data[o] = (x * 37 + y * 11) & 255;
            data[o + 1] = (x * 5 + y * 23) & 255;
            data[o + 2] = (x * y * 3) & 255;
            data[o + 3] = (x + y) % 17 === 0 ? 0 : (x + y) % 13 === 0 ? 128 : 255;
        }
    }
    return { data, width, height } as ImageData;
}

function roccoImage(): ImageData {
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    return {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
}

const copy = (image: ImageData) =>
    ({
        data: new Uint8ClampedArray(image.data),
        width: image.width,
        height: image.height,
    }) as ImageData;

/** Fill an image from a function returning [r, g, b, a] per pixel. */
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

const colorsOf = (data: Uint8ClampedArray) => {
    const out = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        out.add(
            '#' +
                [data[i], data[i + 1], data[i + 2]]
                    .map((v) => v.toString(16).padStart(2, '0'))
                    .join('')
        );
    }
    return out;
};

// SHA-256 of mapImageToPalette's output before "Keep detail" existed (origin/develop 76ee1f5).
const NEAREST_GOLDENS = {
    patternBasic: 'bacf6117727ae55e1b77e92a2b4929e041a204bccf164d1ebb81b03a19b904a1',
    patternBambu: '24540b2deb85ff89727315e828cc4c20d5e23ac4fa79bcce20a257a3ec1d19f6',
    patternMixedSyntax: 'e19af5393a3c8eb027abb66ac12e3d37f019069cf89d77ec667661092bbeb8a3',
    roccoBambu: '8ea1d57c00681b8b903bb125c4c01ba6289f8ed70d7b3100d2beda5f79932cfe',
    roccoKmeans64Bambu: '471fd37727e31111359364f505facd922b118ffab86ff5e575089feb19c8b30f',
};

test('with Keep detail off, fixed-palette mapping is byte-identical to before', async () => {
    const cases: Array<[keyof typeof NEAREST_GOLDENS, () => Promise<ImageData>, string[]]> = [
        ['patternBasic', async () => patternImage(), ['#000000', '#ffffff', '#ff0000', '#00ff00']],
        ['patternBambu', async () => patternImage(), BAMBU],
        [
            'patternMixedSyntax',
            async () => patternImage(),
            ['#f00', 'hsl(200, 50%, 40%)', 'rgb(10, 200, 30)', '#123456'],
        ],
        ['roccoBambu', async () => roccoImage(), BAMBU],
        ['roccoKmeans64Bambu', async () => kmeansImageData(roccoImage(), 64), BAMBU],
    ];
    for (const [name, make, palette] of cases) {
        for (const opts of [undefined, {}, { keepDetail: false }]) {
            const image = await make();
            await mapImageToPalette(image, palette, opts);
            assert.equal(
                sha256(image.data),
                NEAREST_GOLDENS[name],
                `${name} ${JSON.stringify(opts)}`
            );
        }
    }
});

test('Keep detail is deterministic and only uses palette colors', async () => {
    const source = await kmeansImageData(roccoImage(), 64);
    const a = copy(source);
    const b = copy(source);
    await mapImageToPalette(a, BAMBU, { keepDetail: true });
    await mapImageToPalette(b, BAMBU, { keepDetail: true });
    assert.equal(sha256(a.data), sha256(b.data));
    // Pinned so a change to the solver shows up; it matches the first implementation.
    assert.equal(
        sha256(a.data),
        '10a10301e43899385ae38f5d023cca9c8dfb99407d9ca59d919018939686cf97'
    );
    const allowed = new Set(BAMBU.map((c) => c.toLowerCase()));
    for (const c of colorsOf(a.data)) assert.ok(allowed.has(c), `${c} is not in the palette`);
});

test('Keep detail keeps transparent pixels and makes partial alpha opaque, like nearest', async () => {
    const image = patternImage();
    const before = new Uint8ClampedArray(image.data);
    await mapImageToPalette(image, BAMBU, { keepDetail: true });
    for (let i = 0; i < before.length; i += 4) {
        if (before[i + 3] === 0) {
            assert.deepEqual([...image.data.subarray(i, i + 4)], [...before.subarray(i, i + 4)]);
        } else {
            assert.equal(image.data[i + 3], 255);
        }
    }
});

test('Keep detail keeps touching source colors apart when the palette has room', async () => {
    // Two dark grays in 2-pixel stripes. Both are nearest to black, so nearest mapping merges
    // them; the palette's dark gray can carry the lighter stripe.
    const stripes = () =>
        imageFrom(40, 20, (x) => (Math.floor(x / 2) % 2 ? [30, 30, 30, 255] : [10, 10, 10, 255]));
    const palette = ['#000000', '#404040', '#ffffff'];
    const nearest = stripes();
    await mapImageToPalette(nearest, palette);
    assert.deepEqual([...colorsOf(nearest.data)], ['#000000']);

    const kept = stripes();
    await mapImageToPalette(kept, palette, { keepDetail: true });
    assert.deepEqual([...colorsOf(kept.data)].sort(), ['#000000', '#404040']);
    // The lighter source stripe stays the lighter one.
    assert.equal(kept.data[0], 0);
    assert.equal(kept.data[2 * 4], 0x40);
});

test('Keep detail leaves colors at their nearest palette color when no edge needs help', async () => {
    const palette = ['#000000', '#808080', '#ffffff', '#ff0000'].map((c) => {
        const [r, g, b] = parsePaletteColor(c);
        return srgbToLab(r, g, b);
    });
    const sourceLab = [
        [10, 10, 10],
        [120, 120, 120],
        [250, 240, 240],
        [200, 30, 30],
    ].map(([r, g, b]) => srgbToLab(r, g, b));
    const { assignment, sweeps } = await solveKeepDetail({
        sourceLab,
        counts: [100, 100, 100, 100],
        edges: { a: [], b: [], weight: [] },
        paletteLab: palette,
    });
    assert.deepEqual(
        [...assignment],
        sourceLab.map((lab) => nearestPaletteIndex(lab, palette))
    );
    assert.equal(sweeps, 1);
});

test('Keep detail settles on a photo within the sweep limit', async () => {
    const source = await kmeansImageData(roccoImage(), 64);
    const index = await indexImageColors(source.data, source.width, source.height);
    const { sweeps } = await keepDetailColors(index, BAMBU.map(parsePaletteColor));
    assert.ok(sweeps < KEEP_DETAIL.maxSweeps, `stopped after ${sweeps} sweeps`);
});

test('Keep detail solves only the most frequent colors and maps the rest to nearest', async () => {
    // Three columns: 6 px of A, 4 px of B, 2 px of C. With room for two colors, C is left out.
    const image = imageFrom(12, 1, (x) =>
        x < 6 ? [10, 10, 10, 255] : x < 10 ? [30, 30, 30, 255] : [200, 200, 200, 255]
    );
    const index = await indexImageColors(image.data, 12, 1, 2);
    assert.deepEqual([...index.node], [0, 1, -1]);
    assert.equal(index.nodeCount, 2);
    // Only the A|B boundary is an edge; B|C involves a color outside the solve.
    assert.deepEqual(
        { a: [...index.edges.a], b: [...index.edges.b], weight: [...index.edges.weight] },
        { a: [0], b: [1], weight: [1] }
    );
    const palette = ['#000000', '#404040', '#ffffff'].map(parsePaletteColor);
    const { colors } = await keepDetailColors(index, palette);
    assert.deepEqual(colors[2], [255, 255, 255]);
});

test('Keep detail ignores duplicate palette entries when choosing candidates', async () => {
    // Without deduplication, five copies of black fill every candidate slot and the stripes merge.
    const stripes = imageFrom(40, 20, (x) =>
        Math.floor(x / 2) % 2 ? [30, 30, 30, 255] : [10, 10, 10, 255]
    );
    const palette = ['#000000', '#000', '#000000', 'rgb(0, 0, 0)', '#000000', '#404040', '#fff'];
    await mapImageToPalette(stripes, palette, { keepDetail: true });
    assert.deepEqual([...colorsOf(stripes.data)].sort(), ['#000000', '#404040']);
});

test('Keep detail gives the same result with a palette too large for the distance table', async () => {
    // The stripes need Keep detail (both grays are nearest to black). Adding 298 bright colors,
    // all far outside every candidate budget, pushes the palette past the 256 colors the distance
    // table covers without changing the problem, so the result must not change either.
    const stripes = () =>
        imageFrom(40, 20, (x) => (Math.floor(x / 2) % 2 ? [30, 30, 30, 255] : [10, 10, 10, 255]));
    const small = ['#000000', '#404040', '#ffffff'];
    const fillers = Array.from(
        { length: 298 },
        (_, i) => `rgb(255, ${100 + (i % 150)}, ${Math.floor(i / 150) * 100})`
    );
    const large = [...small, ...fillers];
    assert.equal(new Set(large).size, 301);

    const expected = stripes();
    await mapImageToPalette(expected, small, { keepDetail: true });
    assert.deepEqual([...colorsOf(expected.data)].sort(), ['#000000', '#404040']);
    const actual = stripes();
    await mapImageToPalette(actual, large, { keepDetail: true });
    assert.equal(sha256(actual.data), sha256(expected.data));
});

/** The gap mapImageToPalette reports, with Keep detail off or on. */
async function gapOf(image: ImageData, palette: string[], keepDetail = false) {
    let gap: PaletteGap | null = null;
    await mapImageToPalette(copy(image), palette, {
        keepDetail,
        onPaletteGap: (g) => {
            gap = g;
        },
    });
    assert.ok(gap, 'the mapping reports a gap');
    return gap as PaletteGap;
}

test('asking for the gap does not change the mapping', async () => {
    const image = patternImage();
    await mapImageToPalette(image, BAMBU, { onPaletteGap: () => {} });
    assert.equal(sha256(image.data), NEAREST_GOLDENS.patternBambu);
});

test('the palette gap counts pixels farther than ΔE 20 from every palette color', async () => {
    // Left half black, right half white, bottom row transparent.
    const image = imageFrom(10, 5, (x, y) =>
        y === 4 ? [0, 0, 0, 0] : x < 5 ? [0, 0, 0, 255] : [255, 255, 255, 255]
    );
    for (const keepDetail of [false, true]) {
        assert.deepEqual(await gapOf(image, ['#ffffff'], keepDetail), {
            share: 0.5,
            tone: 'dark',
        });
        assert.deepEqual(await gapOf(image, ['#ffffff', '#000000'], keepDetail), {
            share: 0,
            tone: null,
        });
    }
    // Partial alpha counts: quantization makes those pixels opaque.
    const half = imageFrom(2, 1, (x) => (x === 0 ? [0, 0, 0, 128] : [255, 255, 255, 255]));
    assert.equal((await gapOf(half, ['#ffffff'])).share, 0.5);
});

test('the palette gap agrees with a brute-force ΔE count in both modes', async () => {
    const image = patternImage();
    const palette = ['#000000', '#ffffff', '#ff0000', '#00ff00'];
    const paletteLab = palette.map((c) => {
        const [r, g, b] = parsePaletteColor(c);
        return srgbToLab(r, g, b);
    });
    let counted = 0;
    let far = 0;
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        counted++;
        const lab = srgbToLab(d[i], d[i + 1], d[i + 2]);
        const min = Math.min(
            ...paletteLab.map((p) => Math.hypot(lab[0] - p[0], lab[1] - p[1], lab[2] - p[2]))
        );
        if (min > PALETTE_GAP_DELTA_E) far++;
    }
    assert.ok(far > 0 && far < counted);
    assert.equal((await gapOf(image, palette)).share, far / counted);
    assert.equal((await gapOf(image, palette, true)).share, far / counted);
});

test('the palette gap names a tone only when most far pixels share it', async () => {
    const thirds = imageFrom(30, 4, (x) =>
        x < 10 ? [220, 30, 30, 255] : x < 20 ? [30, 180, 60, 255] : [30, 60, 220, 255]
    );
    const mixed = await gapOf(thirds, ['#ffffff']);
    assert.equal(mixed.share, 1);
    assert.equal(mixed.tone, null);

    const mostlyBlue = imageFrom(30, 4, (x) => (x < 10 ? [220, 30, 30, 255] : [30, 60, 220, 255]));
    assert.equal((await gapOf(mostlyBlue, ['#ffffff'])).tone, 'blue');

    // An even split between two tones names neither.
    const split = imageFrom(20, 4, (x) => (x < 10 ? [0, 0, 0, 255] : [220, 30, 30, 255]));
    for (const keepDetail of [false, true]) {
        assert.deepEqual(await gapOf(split, ['#ffffff'], keepDetail), { share: 1, tone: null });
    }
});

test('the most frequent colors are chosen like a full sort, ties to the lower index', async () => {
    const counts = [5, 9, 5, 1, 9, 7, 5, 0, 9, 2];
    const bySort = (k: number) =>
        counts
            .map((_, i) => i)
            .sort((x, y) => counts[y] - counts[x] || x - y)
            .slice(0, k)
            .sort((x, y) => x - y);
    for (let k = 0; k <= counts.length; k++) {
        const kept = (await mostFrequent(counts, k)).sort((x, y) => x - y);
        assert.deepEqual(kept, bySort(k), `k = ${k}`);
    }
});

test('the gap note describes only the image and palette colors it was measured for', () => {
    const applied: AppliedPaletteGap = {
        paletteIds: ['custom-1'],
        colors: ['#ffffff'],
        imageSrc: 'blob:result',
        gap: { share: 0.4, tone: 'dark' },
    };
    const current = { imageSrc: 'blob:result', paletteIds: ['custom-1'], colors: ['#ffffff'] };
    assert.deepEqual(visiblePaletteGap(applied, current), applied.gap);
    // Undo or another edit.
    assert.equal(visiblePaletteGap(applied, { ...current, imageSrc: 'blob:before' }), null);
    // Another palette, or another palette checked as well.
    assert.equal(visiblePaletteGap(applied, { ...current, paletteIds: ['p4'] }), null);
    assert.equal(visiblePaletteGap(applied, { ...current, paletteIds: ['custom-1', 'p4'] }), null);
    // The same palettes checked in another order.
    const both = { ...applied, paletteIds: ['custom-1', 'p4'] };
    assert.deepEqual(
        visiblePaletteGap(both, { ...current, paletteIds: ['p4', 'custom-1'] }),
        applied.gap
    );
    // The same palette, edited to enable black.
    assert.equal(visiblePaletteGap(applied, { ...current, colors: ['#ffffff', '#000000'] }), null);
    assert.equal(visiblePaletteGap(null, current), null);
    assert.equal(
        visiblePaletteGap({ ...applied, gap: { share: 0.2, tone: 'dark' } }, current),
        null
    );
});

test('the gap note shows from a quarter of the image', () => {
    assert.equal(PALETTE_GAP_MIN_SHARE, 0.25);
    assert.equal(isNotablePaletteGap({ share: 0.25, tone: null }), true);
    assert.equal(isNotablePaletteGap({ share: 0.249, tone: 'dark' }), false);
    assert.equal(isNotablePaletteGap(null), false);
});

test('tone names follow the color', () => {
    const cases: Array<[string, ReturnType<typeof toneOf>]> = [
        ['#000000', 'dark'],
        ['#2b1b2b', 'dark'],
        ['#39283b', 'dark'],
        ['#ffffff', 'light'],
        ['#f7e6de', 'light'],
        ['#808080', 'gray'],
        ['#5b6579', 'gray'],
        ['#6f5034', 'brown'],
        ['#8b4513', 'brown'],
        ['#ff0000', 'red'],
        ['#9d2235', 'red'],
        ['#ff8000', 'orange'],
        ['#fec600', 'yellow'],
        ['#00ae42', 'green'],
        ['#0000ff', 'blue'],
        ['#0086d6', 'blue'],
        ['#5e43b7', 'purple'],
        ['#800080', 'purple'],
        ['#ec008c', 'pink'],
        ['#ff69b4', 'pink'],
    ];
    for (const [hex, tone] of cases) {
        const [r, g, b] = parsePaletteColor(hex);
        assert.equal(toneOf(r, g, b), tone, hex);
    }
});
