import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';
import {
    createSeededRandom,
    enforcePaletteSize,
    enforcePaletteSizeAsync,
    kmeansImageData,
    medianCutImageData,
    srgbToLab,
} from '../src/lib/algorithms.ts';
import { autoAlgorithmWeight } from '../src/lib/algorithmWeight.ts';
import { wardMergeSteps, type WardColor } from '../src/lib/wardMerge.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';
import { CLASS, renderLineArtScene, scoreScene } from './helpers/lineArtScene.ts';

const keyAt = (d: Uint8ClampedArray, i: number) => (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];

function colorSet(image: ImageData): Set<number> {
    const colors = new Set<number>();
    for (let i = 0; i < image.data.length; i += 4) {
        if (image.data[i + 3] !== 0) colors.add(keyAt(image.data, i));
    }
    return colors;
}

const copy = (image: ImageData) =>
    ({
        data: new Uint8ClampedArray(image.data),
        width: image.width,
        height: image.height,
    }) as ImageData;

const labDist2 = (p: number[], q: number[]) => {
    const dl = p[0] - q[0];
    const da = p[1] - q[1];
    const db = p[2] - q[2];
    return dl * dl + da * da + db * db;
};

const labOfKey = (k: number) => srgbToLab((k >> 16) & 0xff, (k >> 8) & 0xff, k & 0xff);

/**
 * The Ward rule written the slow, obvious way: check every pair on every merge. The first cheapest
 * pair wins and an equal-weight pair keeps the lower index. Each color then takes its nearest
 * surviving color, the lowest index on a tie. Returns the key each color ends up as.
 */
function referenceKeys(keys: number[], pixels: number[], target: number): number[] {
    const count = [...pixels];
    const lab = keys.map(labOfKey);
    const alive = keys.map((_, i) => i);
    while (alive.length > target) {
        let best = Infinity;
        let bi = 0;
        let bj = 1;
        for (let i = 0; i < alive.length; i++) {
            for (let j = i + 1; j < alive.length; j++) {
                const a = alive[i];
                const b = alive[j];
                const cost =
                    ((count[a] * count[b]) / (count[a] + count[b])) * labDist2(lab[a], lab[b]);
                if (cost < best) {
                    best = cost;
                    bi = i;
                    bj = j;
                }
            }
        }
        const a = alive[bi];
        const b = alive[bj];
        const [keep, drop] = count[a] >= count[b] ? [a, b] : [b, a];
        count[keep] += count[drop];
        alive.splice(alive.indexOf(drop), 1);
    }
    return lab.map((color) => {
        let nearest = alive[0];
        for (const s of alive)
            if (labDist2(color, lab[s]) < labDist2(color, lab[nearest])) nearest = s;
        return keys[nearest];
    });
}

/** `referenceKeys` on an image, its colors in order of first appearance. */
function referenceWard(image: ImageData, target: number): ImageData {
    const d = image.data;
    const index = new Map<number, number>();
    const count: number[] = [];
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const key = keyAt(d, i);
        let c = index.get(key);
        if (c === undefined) {
            index.set(key, (c = count.length));
            count.push(0);
        }
        count[c]++;
    }
    const reduced = referenceKeys([...index.keys()], count, target);
    const out = copy(image);
    for (let i = 0; i < d.length; i += 4) {
        const c = index.get(keyAt(d, i));
        if (c === undefined) continue;
        out.data[i] = reduced[c] >> 16;
        out.data[i + 1] = (reduced[c] >> 8) & 0xff;
        out.data[i + 2] = reduced[c] & 0xff;
        if (out.data[i + 3] > 0 && out.data[i + 3] < 255) out.data[i + 3] = 255;
    }
    return out;
}

/** Random image from a small random palette, so many colors share counts and ties occur. */
function randomImage(seed: number, size: number, paletteSize: number): ImageData {
    const random = createSeededRandom(seed);
    const palette = Array.from({ length: paletteSize }, () => [
        Math.floor(random() * 6) * 51,
        Math.floor(random() * 6) * 51,
        Math.floor(random() * 6) * 51,
    ]);
    const data = new Uint8ClampedArray(size * size * 4);
    for (let p = 0; p < size * size; p++) {
        const c = palette[Math.floor(random() * paletteSize)];
        data.set([c[0], c[1], c[2], random() < 0.05 ? 0 : 255], p * 4);
    }
    return { data, width: size, height: size } as ImageData;
}

test('Ward merge matches the every-pair reference on random images', async () => {
    for (let seed = 1; seed <= 12; seed++) {
        const image = randomImage(seed, 24, 40);
        for (const target of [2, 5, 12]) {
            const expected = referenceWard(image, target);
            const sync = enforcePaletteSize(copy(image), target);
            const async = await enforcePaletteSizeAsync(copy(image), target);
            assert.deepEqual(sync.data, expected.data, `seed ${seed}, target ${target}`);
            assert.deepEqual(async.data, expected.data, `async, seed ${seed}, target ${target}`);
        }
    }
});

const toEntries = (colors: Iterable<number>, pixels: (i: number) => number): WardColor[] =>
    [...colors].map((key, i) => ({
        key,
        r: key >> 16,
        g: (key >> 8) & 0xff,
        b: key & 0xff,
        count: pixels(i),
    }));

/** Runs the merge to its end; returns the output keys and the merge counts it yielded. */
function runWard(entries: WardColor[], target: number, stats?: { costs: number }) {
    const steps = wardMergeSteps(entries, target, stats);
    const yielded: number[] = [];
    let step = steps.next();
    while (!step.done) {
        yielded.push(step.value);
        step = steps.next();
    }
    const lookup = step.value;
    const keys = entries.map(({ key }) => {
        const [r, g, b] = lookup.get(key)!;
        return (r << 16) | (g << 8) | b;
    });
    return { keys, yielded };
}

/** Up to `n` different colors made by `color`. */
function distinctColors(n: number, color: () => number): Set<number> {
    const colors = new Set<number>();
    for (let tries = 0; colors.size < n && tries < n * 20; tries++) colors.add(color());
    return colors;
}

test('Ward merge matches the every-pair reference on awkward colors and pixel counts', () => {
    const colorKinds: Record<string, (random: () => number) => Set<number>> = {
        noise: (random) => distinctColors(90, () => Math.floor(random() * 2 ** 24)),
        'dense cube': (random) =>
            distinctColors(90, () => {
                const channel = () => 100 + Math.floor(random() * 5);
                return (channel() << 16) | (channel() << 8) | channel();
            }),
        greys: (random) => distinctColors(90, () => Math.floor(random() * 256) * 0x010101),
        // Near black, Lab is linear in blue, so steps of the same size cost exactly the same.
        'exact ties': () => new Set(Array.from({ length: 28 }, (_, blue) => (blue * 11) % 28)),
    };
    const countKinds: Record<string, (random: () => number, i: number) => number> = {
        equal: () => 1,
        few: (random) => 1 + Math.floor(random() * 3),
        'heavy and light': (random, i) => (i % 7 ? 1 : 2 ** 29 - Math.floor(random() * 3)),
        'one light': (_, i) => (i ? 1e6 : 1),
        'every size': (random) => 2 ** Math.floor(random() * 30),
    };
    let seed = 0;
    for (const [colorKind, colors] of Object.entries(colorKinds)) {
        for (const [countKind, count] of Object.entries(countKinds)) {
            const random = createSeededRandom(++seed);
            const entries = toEntries(colors(random), (i) => count(random, i));
            for (const target of [2, 9, entries.length - 1]) {
                assert.deepEqual(
                    runWard(entries, target).keys,
                    referenceKeys(
                        entries.map((e) => e.key),
                        entries.map((e) => e.count),
                        target
                    ),
                    `${colorKind}, ${countKind}, target ${target}`
                );
            }
        }
    }
});

test('Ward merge works out few pair costs per color, however many colors there are', () => {
    // Checking every pair once is already 2,500 costs per color here. These are counts, not times,
    // so they are the same on every machine: 36 to 137 per color for 20,000 colors as well.
    const n = 5_000;
    const random = createSeededRandom(7);
    const noise = distinctColors(n, () => Math.floor(random() * 2 ** 24));
    const cube = Array.from(
        { length: n },
        (_, i) => ((60 + (i % 18)) << 16) | ((60 + (Math.floor(i / 18) % 18)) << 8) | (i / 324 + 60)
    );
    for (const [name, colors] of Object.entries({ noise, cube })) {
        for (const [weights, count] of Object.entries({
            equal: () => 1,
            'one heavy': (i: number) => (i ? 1 : 1e6),
            'one light': (i: number) => (i ? 1e6 : 1),
            'every size': () => 2 ** Math.floor(random() * 27),
        })) {
            const stats = { costs: 0 };
            const { yielded } = runWard(toEntries(colors, count), 16, stats);
            const perColor = stats.costs / n;
            assert.ok(perColor > 0 && perColor < 400, `${name}, ${weights}: ${perColor} per color`);
            // It pauses often enough for progress, cancelling and a frame, and never goes back.
            assert.ok(yielded.length >= n / 256, `${name}, ${weights}: ${yielded.length} pauses`);
            assert.ok(yielded.every((v, i) => i === 0 || v >= yielded[i - 1]));
            assert.ok(yielded[yielded.length - 1] <= n - 16);
        }
    }
});

/** One opaque pixel per entry, each `[blue, pixels]`; near black, Lab is linear in blue. */
function bluePixels(colors: [number, number][]): ImageData {
    const blues = colors.flatMap(([blue, pixels]) => Array<number>(pixels).fill(blue));
    const data = new Uint8ClampedArray(blues.flatMap((blue) => [0, 0, blue, 255]));
    return { data, width: blues.length, height: 1 } as ImageData;
}
const blueChannel = (image: ImageData) => [...image.data].filter((_, i) => i % 4 === 2);

test('Ward merge breaks exact ties by color order', () => {
    // Blue 1 is exactly as far from blue 0 as from blue 2, so both pairs cost the same. The pair
    // with the lower indices merges, and with equal weight the lower index keeps its color.
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [1, 1],
                    [0, 1],
                    [2, 1],
                ]),
                2
            )
        ),
        [1, 1, 2]
    );
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [1, 1],
                    [2, 1],
                    [0, 1],
                ]),
                2
            )
        ),
        [1, 1, 0]
    );
    // A light blue 1 merges into the heavier of two equally far, equally heavy neighbors; it is
    // then equally near both survivors and takes the first one.
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [0, 2],
                    [2, 2],
                    [1, 1],
                ]),
                2
            )
        ),
        [0, 0, 2, 2, 0]
    );
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [2, 2],
                    [0, 2],
                    [1, 1],
                ]),
                2
            )
        ),
        [2, 2, 0, 0, 2]
    );
    // Blue 0–1 and blue 1–2 tie in different rows: the pair with the lower first index merges.
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [0, 1],
                    [1, 1],
                    [2, 1],
                ]),
                2
            )
        ),
        [0, 0, 2]
    );
    // Blue 1 merges into blue 2 (the cheaper, lighter neighbor) but is equally near both
    // survivors, so it takes the first one rather than the color of its merge group.
    assert.deepEqual(
        blueChannel(
            enforcePaletteSize(
                bluePixels([
                    [0, 3],
                    [2, 2],
                    [1, 1],
                ]),
                2
            )
        ),
        [0, 0, 0, 2, 2, 0]
    );
});

test('Ward merge keeps source colors, hits the target and leaves small palettes alone', async () => {
    const image = randomImage(99, 32, 60);
    const source = colorSet(image);
    const out = await enforcePaletteSizeAsync(copy(image), 9);
    const colors = colorSet(out);
    assert.equal(colors.size, 9);
    for (const c of colors) assert.ok(source.has(c), `new color ${c.toString(16)}`);
    // Fully transparent pixels stay transparent.
    for (let i = 3; i < image.data.length; i += 4) {
        assert.equal(out.data[i] === 0, image.data[i] === 0);
    }
    // A palette already within the target is returned unchanged.
    const few = copy(out);
    await enforcePaletteSizeAsync(few, 16);
    assert.deepEqual(few.data, out.data);
});

test('Ward merge keeps outlines and the jacket folds on the line-art scene', async () => {
    // The scene has large flat regions plus many rare anti-aliasing and blur tones. The old Auto
    // step (closest RGB pair, averaged) scored 90.2% correct pixels and kept 20.5% of line pixels
    // here; it spent its budget on blend tones. The thresholds sit close to Ward's result on the
    // seeded K-means intermediate (97.0% and 59.7%), so a K-means change can move them too.
    const { image, labels } = renderLineArtScene(160);
    const intermediate = copy(image);
    await kmeansImageData(intermediate, 64);
    const before = colorSet(intermediate);

    const out = await enforcePaletteSizeAsync(copy(intermediate), 12);
    const score = scoreScene(out, labels);
    assert.equal(score.colors, 12);
    for (const c of colorSet(out)) assert.ok(before.has(c), 'no averaged colors');
    assert.ok(score.accuracy >= 0.96, `accuracy ${score.accuracy}`);
    assert.ok(score.inkRecall >= 0.55, `line pixels kept ${score.inkRecall}`);
    for (const kept of [CLASS.outline, CLASS.jacket, CLASS.jacketFold, CLASS.eye]) {
        assert.ok(score.classes.has(kept), `class ${kept} kept`);
    }
});

test('Ward merge output is pinned for Median-cut, Auto, 16 colors', async () => {
    // Median-cut's automatic Weight (128) is above the target, so the Ward step does the final
    // reduction. A change here changes what users get from Apply; update it only on purpose.
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    const rocco = {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
    const weight = autoAlgorithmWeight('median-cut', { kind: 'auto', finalColors: 16 });
    assert.equal(weight, 128);
    await medianCutImageData(rocco, weight!);
    await enforcePaletteSizeAsync(rocco, 16);
    assert.equal(colorSet(rocco).size, 16);
    assert.equal(
        createHash('sha256').update(rocco.data).digest('hex'),
        '4febb6e35be8d10e833da0af6ebc2206265c6705e369588fbadc23b049f933a1'
    );
});
