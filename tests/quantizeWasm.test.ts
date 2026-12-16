import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
    KMEANS_SEED,
    countImageColors,
    enforcePaletteSizeAsync,
    kmeansImageData,
    mapImageToPalette,
    medianCutImageData,
    octreeImageData,
    wuImageData,
} from '../src/lib/algorithms.ts';
import {
    COLOR_LOOKUP_MAX_COLORS,
    COLOR_PASS_CHUNK_PIXELS,
    COLOR_PASS_MAX_COLORS,
    KMEANS_MAX_COLORS,
    MEDIAN_CUT_MAX_COLORS,
    WasmColorPasses,
    colorPassesForApply,
    packLargeLookup,
    packLookup,
    wasmApplyLookup,
    wasmColorHistogram,
    wasmKMeans,
    wasmMedianCut,
    type ColorPassWasm,
    type WasmColorHistogram,
} from '../src/lib/colorPassesWasm.ts';
import {
    QUANTIZE_PALETTES,
    noisyFixture,
    quantizeCases,
    quantizeGoldensPath,
    runQuantizeCase,
} from './helpers/quantizeFixtures.ts';

const pkg = resolve(fileURLToPath(new URL('..', import.meta.url)), 'src/wasm/pkg');
const gluePath = resolve(pkg, 'kromacut_wasm.js');
const binaryPath = resolve(pkg, 'kromacut_wasm_bg.wasm');
const built = existsSync(gluePath) && existsSync(binaryPath);

// CI builds the package before the unit tests, so a missing one there is a failure, not a skip.
if (!built && process.env.CI) {
    throw new Error('src/wasm/pkg is missing; run npm run build:wasm before the tests');
}
const skip = built ? false : 'src/wasm/pkg is not built; run npm run build:wasm';

/** A new instance of the kernels; `tag` gives it its own copy of the glue module. */
async function instantiate(tag: string): Promise<ColorPassWasm> {
    const glue = await import(`${pathToFileURL(gluePath).href}?${tag}`);
    const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
    return {
        memory,
        ColorHistogram: glue.ColorHistogram,
        ColorLookup: glue.ColorLookup,
        KMeans: glue.KMeans,
        MedianCut: glue.MedianCut,
    };
}

let kernels: Promise<ColorPassWasm> | undefined;
// Tests that trap or measure memory use their own instance.
const loadKernels = () => (kernels ??= instantiate('shared'));

const { goldens, gaps } = JSON.parse(readFileSync(quantizeGoldensPath, 'utf8')) as {
    goldens: Record<string, string>;
    gaps: Record<string, unknown>;
};
const cases = quantizeCases();
const QUANTIZE_PALETTES_P30 = QUANTIZE_PALETTES.p30;
const KEEP_MODE = { includeTransparent: false, opaquePartial: false };

test('the quantize goldens cover every case', () => {
    assert.deepEqual(Object.keys(goldens).sort(), cases.map((c) => c.key).sort());
});

test('JavaScript quantize steps match their goldens', async () => {
    for (const c of cases) {
        const { digest, gap } = await runQuantizeCase(c);
        assert.equal(digest, goldens[c.key], c.key);
        assert.deepEqual(gap ?? undefined, gaps[c.key], `${c.key} gap`);
    }
});

test('WebAssembly passes give every quantize golden byte for byte', { skip }, async () => {
    const wasm = await loadKernels();
    // The large fixtures span several chunks.
    assert.ok(cases.some((c) => c.fixture.width * c.fixture.height > 3 * COLOR_PASS_CHUNK_PIXELS));
    for (const c of cases) {
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(wasm, (reason) => fallbacks.push(reason));
        const { digest, gap } = await runQuantizeCase(c, { wasm: passes });
        assert.equal(digest, goldens[c.key], c.key);
        assert.deepEqual(gap ?? undefined, gaps[c.key], `${c.key} gap`);
        assert.deepEqual(fallbacks, [], c.key);
        assert.equal(passes.kernels, wasm, `${c.key} kept the kernels`);
    }
});

test('WebAssembly passes match JavaScript on random small images', { skip }, async () => {
    const wasm = await loadKernels();
    for (let i = 0; i < 60; i++) {
        const width = 1 + ((i * 7) % 37);
        const height = 1 + ((i * 11) % 23);
        const fixture = noisyFixture(`random ${i}`, width, height, 0x7000 + i, 2 + (i % 9));
        for (const c of quantizeCases([fixture])) {
            const js = await runQuantizeCase(c);
            const fromWasm = await runQuantizeCase(c, { wasm: new WasmColorPasses(wasm) });
            assert.equal(fromWasm.digest, js.digest, c.key);
            assert.deepEqual(fromWasm.gap, js.gap, `${c.key} gap`);
        }
    }
});

/** Kernels whose `nth` call to `method` throws like a trap; `cut` is a Median Cut step. */
function trapping(
    real: ColorPassWasm,
    method: 'add' | 'apply' | 'lookup' | 'step' | 'cut',
    nth: number
) {
    let calls = 0;
    const trap = () => {
        if (++calls === nth) throw new WebAssembly.RuntimeError('unreachable');
    };
    class Histogram extends real.ColorHistogram {
        add(pixels: number) {
            if (method === 'add') trap();
            return super.add(pixels);
        }
    }
    class Lookup extends real.ColorLookup {
        constructor(keys: Uint32Array, values: Uint32Array, maxPixels: number) {
            if (method === 'lookup') trap();
            super(keys, values, maxPixels);
        }
        apply(pixels: number, includeTransparent: boolean, opaquePartial: boolean) {
            if (method === 'apply') trap();
            super.apply(pixels, includeTransparent, opaquePartial);
        }
    }
    class KMeans extends real.KMeans {
        step(budget: number) {
            if (method === 'step') trap();
            return super.step(budget);
        }
    }
    class MedianCut extends (real.MedianCut!) {
        step(budget: number) {
            if (method === 'cut') trap();
            return super.step(budget);
        }
    }
    return {
        memory: real.memory,
        ColorHistogram: Histogram,
        ColorLookup: Lookup,
        KMeans,
        MedianCut,
    };
}

test(
    'a WebAssembly pass that traps is finished in JavaScript, and later passes skip WebAssembly',
    { skip },
    async () => {
        const real = await loadKernels();
        const roccoCases = cases.filter((c) => c.fixture.name === 'rocco');
        const picks = [
            'rocco kmeans auto 8',
            'rocco wu w64',
            'rocco ward 16',
            'rocco map p30',
            'rocco median-cut w64',
        ].map((key) => roccoCases.find((c) => c.key === key)!);
        // Rocco is several chunks, so the second apply call fails mid-image.
        for (const [method, nth] of [
            ['add', 1],
            ['add', 3],
            ['apply', 1],
            ['apply', 2],
            ['lookup', 1],
        ] as const) {
            for (const c of picks) {
                const fallbacks: string[] = [];
                const passes = new WasmColorPasses(trapping(real, method, nth), (reason) =>
                    fallbacks.push(reason)
                );
                const { digest, gap } = await runQuantizeCase(c, { wasm: passes });
                const label = `${c.key} ${method} #${nth}`;
                assert.equal(digest, goldens[c.key], label);
                assert.deepEqual(gap ?? undefined, gaps[c.key], `${label} gap`);
                assert.deepEqual(fallbacks, ['unreachable'], label);
                assert.equal(passes.kernels, null, label);
            }
        }
    }
);

test(
    'a real trap inside the kernel is finished in JavaScript with the pinned result',
    { skip },
    async () => {
        for (const [method, key] of [
            ['add', 'rocco kmeans auto 8'],
            ['apply', 'rocco wu w64'],
            ['apply', 'rocco map p30'],
        ] as const) {
            // Asking the kernel for more pixels than its chunk holds panics inside Rust.
            const real = await instantiate(`trap-${method}-${key}`);
            let calls = 0;
            class Histogram extends real.ColorHistogram {
                add(pixels: number) {
                    return super.add(method === 'add' && ++calls === 2 ? pixels + 1 : pixels);
                }
            }
            class Lookup extends real.ColorLookup {
                apply(pixels: number, includeTransparent: boolean, opaquePartial: boolean) {
                    const n = method === 'apply' && ++calls === 2 ? pixels + 1 : pixels;
                    super.apply(n, includeTransparent, opaquePartial);
                }
            }
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(
                {
                    memory: real.memory,
                    ColorHistogram: Histogram,
                    ColorLookup: Lookup,
                    KMeans: real.KMeans,
                },
                (reason) => fallbacks.push(reason)
            );
            const c = cases.find((candidate) => candidate.key === key)!;
            const { digest } = await runQuantizeCase(c, { wasm: passes });
            assert.equal(digest, goldens[key], `${key} ${method}`);
            assert.deepEqual(fallbacks, ['unreachable'], `${key} ${method}`);
        }
    }
);

/** A 1024-wide image with `colors` distinct opaque colors, then a row of transparent pixels. */
function distinctColors(colors: number) {
    const width = 1024;
    const height = Math.ceil(colors / width) + 1;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
        const k = Math.min(p, colors - 1) * 31;
        const transparent = p >= width * (height - 1);
        rgba.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, transparent ? 0 : 255], p * 4);
    }
    return { width, height, rgba };
}

/** Kernels that count how often each class is used. */
function counting(real: ColorPassWasm) {
    const used = { histograms: 0, lookups: 0, kmeans: 0, medianCuts: 0 };
    class Histogram extends real.ColorHistogram {
        constructor(maxPixels: number) {
            super(maxPixels);
            used.histograms++;
        }
    }
    class Lookup extends real.ColorLookup {
        constructor(keys: Uint32Array, values: Uint32Array, maxPixels: number) {
            super(keys, values, maxPixels);
            used.lookups++;
        }
        static compactFor(len: number, maxPixels: number) {
            used.lookups++;
            return real.ColorLookup.compactFor!(len, maxPixels);
        }
    }
    class KMeans extends real.KMeans {
        constructor(len: number, weight: number, seed: number) {
            super(len, weight, seed);
            used.kmeans++;
        }
    }
    class MedianCut extends (real.MedianCut!) {
        constructor(len: number, weight: number) {
            super(len, weight);
            used.medianCuts++;
        }
    }
    return {
        used,
        kernels: {
            memory: real.memory,
            ColorHistogram: Histogram,
            ColorLookup: Lookup,
            KMeans,
            MedianCut,
        },
    };
}

test('the kernels take exactly COLOR_PASS_MAX_COLORS colors', { skip }, async () => {
    const real = await instantiate('limit');
    const atLimit = distinctColors(COLOR_PASS_MAX_COLORS);
    const counted = await wasmColorHistogram(real, atLimit.rgba);
    assert.equal(counted?.keys.length, COLOR_PASS_MAX_COLORS);
    // One more color: the kernel hands its pixels to JavaScript, which counts them after the
    // kernel's colors, as one JavaScript count of the whole image orders them.
    const overImage = distinctColors(COLOR_PASS_MAX_COLORS + 1).rgba;
    const over = await wasmColorHistogram(real, overImage);
    const jsCount = await countImageColors(overImage);
    assert.equal(over?.keys.length, COLOR_PASS_MAX_COLORS + 1);
    assert.ok(
        over!.keys.every((key, i) => key === jsCount[i].key && over!.counts[i] === jsCount[i].count)
    );

    // A lookup of exactly the limit runs in WebAssembly, as K-means' lookup on such an image
    // would, and matches JavaScript. (Weight 2: its Ward step then has nothing to merge.)
    const { used, kernels } = counting(real);
    const fallbacks: string[] = [];
    const passes = new WasmColorPasses(kernels, (reason) => fallbacks.push(reason));
    const { width, height, rgba } = atLimit;
    const js = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
    await kmeansImageData(js, 2);
    const fromWasm = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
    await kmeansImageData(fromWasm, 2, { wasm: passes });
    assert.deepEqual(fromWasm.data, js.data);
    // K-means counts, chooses, recolors, and counts again in its Ward step.
    assert.deepEqual(used, { histograms: 2, lookups: 1, kmeans: 1, medianCuts: 0 });
    assert.deepEqual(fallbacks, []);
});

test(
    'an image with more colors than the kernels hold is counted in both, never twice',
    { skip },
    async () => {
        const { width, height, rgba } = distinctColors(COLOR_PASS_MAX_COLORS + 1);
        const real = await instantiate('many-colors');
        const { used, kernels } = counting(real);
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(kernels, (reason) => fallbacks.push(reason));
        const progress: number[] = [];
        const fromWasm = await countImageColors(rgba, (f) => progress.push(f), { wasm: passes });
        const js = await countImageColors(rgba);
        assert.equal(js.length, COLOR_PASS_MAX_COLORS + 1);
        assert.deepEqual(fromWasm, js);
        const monotonic = (values: number[]) =>
            values.every((value, i) => i === 0 || value >= values[i - 1]);
        assert.ok(monotonic(progress), 'counting progress never goes back');

        const palette = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff'];
        const jsImage = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        let jsGap: unknown;
        await mapImageToPalette(jsImage, palette, { onPaletteGap: (gap) => (jsGap = gap) });
        const wasmImage = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        let wasmGap: unknown;
        const mapProgress: number[] = [];
        await mapImageToPalette(wasmImage, palette, {
            wasm: passes,
            onProgress: (f) => mapProgress.push(f),
            onPaletteGap: (gap) => (wasmGap = gap),
        });
        assert.deepEqual(wasmImage.data, jsImage.data);
        assert.deepEqual(wasmGap, jsGap);
        assert.ok(monotonic(mapProgress), 'mapping progress never goes back');

        // Mapping stops counting at the kernel's limit and maps in one JavaScript pass, as before.
        const white = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        await mapImageToPalette(white, ['#ffffff'], { wasm: passes });
        const last = COLOR_PASS_MAX_COLORS * 4;
        assert.deepEqual([...white.data.subarray(last, last + 4)], [255, 255, 255, 255]);
        // Past the histogram's limit is not a failure: the kernels stay in use, and their memory
        // stays bounded.
        assert.deepEqual(used, { histograms: 3, lookups: 0, kmeans: 0, medianCuts: 0 });
        assert.deepEqual(fallbacks, []);
        assert.equal(passes.kernels, kernels);
        assert.ok(
            real.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${real.memory.buffer.byteLength} bytes of WebAssembly memory`
        );
    }
);

test('JavaScript and WebAssembly count a trailing partial pixel alike', { skip }, async () => {
    const wasm = await loadKernels();
    const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5]);
    const passes = new WasmColorPasses(wasm);
    assert.deepEqual(
        await countImageColors(rgba, undefined, { wasm: passes }),
        await countImageColors(rgba)
    );
    assert.equal(passes.kernels, wasm);
});

test('packLookup stores channels as a Uint8ClampedArray would and drops impossible keys', () => {
    const { keys, values } = packLookup(
        new Map<number, [number, number, number]>([
            [0x010203, [-5, 300, 1.5]],
            [0x040506, [2.5, Number.NaN, Infinity]],
            [0x1000000, [1, 1, 1]],
            [-1, [1, 1, 1]],
            [7.5, [1, 1, 1]],
            [0xffffff, [254.5, 0.5, 255.4]],
        ])
    );
    assert.deepEqual([...keys], [0x010203, 0x040506, 0xffffff]);
    assert.deepEqual([...values], [0x00ff02, 0x0200ff, 0xfe00ff]);
});

test('a failed kernel retires WebAssembly for later Applies, with the reason', async () => {
    let retiredReason: string | null = null;
    const fake = { memory: new WebAssembly.Memory({ initial: 1 }) } as ColorPassWasm;
    const load = async () => {
        if (retiredReason)
            throw new Error(`turned off after an earlier failure (${retiredReason})`);
        return fake;
    };
    const warnings: string[] = [];
    const retire = (reason: string) => (retiredReason = reason);
    const warn = (reason: string) => warnings.push(reason);

    const first = await colorPassesForApply(load, retire, warn);
    assert.equal(first?.kernels, fake);
    first!.fail(new WebAssembly.RuntimeError('unreachable'));
    assert.equal(first!.kernels, null);
    assert.equal(retiredReason, 'unreachable');

    assert.equal(await colorPassesForApply(load, retire, warn), undefined);
    assert.equal(await colorPassesForApply(async () => null, retire, warn), undefined);
    assert.deepEqual(warnings, [
        'unreachable',
        'turned off after an earlier failure (unreachable)',
        'this build has no WebAssembly kernels',
    ]);
});

/** A copy of `fixture` as ImageData. */
function imageOf(fixture: { width: number; height: number; rgba: Uint8ClampedArray }) {
    const { width, height, rgba } = fixture;
    return { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
}

test(
    'every K-means golden with more colors than its weight chooses in WebAssembly',
    { skip },
    async () => {
        const real = await loadKernels();
        const kmeansCases = cases.filter((c) => c.key.includes('kmeans'));
        let chosen = 0;
        for (const c of kmeansCases) {
            const { used, kernels } = counting(real);
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(kernels, (reason) => fallbacks.push(reason));
            const { digest, gap } = await runQuantizeCase(c, { wasm: passes });
            assert.equal(digest, goldens[c.key], c.key);
            assert.deepEqual(gap ?? undefined, gaps[c.key], `${c.key} gap`);
            assert.deepEqual(fallbacks, [], c.key);
            chosen += used.kmeans;
        }
        // Images with no more colors than the weight skip the choice; the rest use the kernel.
        assert.ok(chosen >= kmeansCases.length / 3, `${chosen} of ${kmeansCases.length} cases`);
    }
);

test(
    'WebAssembly K-means matches JavaScript across seeds, weights and many colors',
    { skip },
    async () => {
        const wasm = await loadKernels();
        // Mostly unique noise: tens of thousands of colors, several K-means steps per run.
        const many = noisyFixture('many', 211, 157, 0x6b6d, 40);
        const few = noisyFixture('few', 29, 31, 0x6b6e, 6);
        for (const fixture of [many, few]) {
            for (const weight of [2, 3, 17, 64, 256]) {
                for (const seed of [KMEANS_SEED, 0, 1, 0xffffffff, -7, 2.5]) {
                    const label = `${fixture.name} w${weight} seed ${seed}`;
                    const js = imageOf(fixture);
                    await kmeansImageData(js, weight, { seed });
                    const fallbacks: string[] = [];
                    const passes = new WasmColorPasses(wasm, (reason) => fallbacks.push(reason));
                    const fromWasm = imageOf(fixture);
                    const progress: number[] = [];
                    await kmeansImageData(fromWasm, weight, {
                        seed,
                        wasm: passes,
                        onProgress: (f) => progress.push(f),
                    });
                    assert.deepEqual(fromWasm.data, js.data, label);
                    assert.deepEqual(fallbacks, [], label);
                    assert.ok(
                        progress.every(
                            (f, i) => f >= 0 && f <= 1 && (i === 0 || f >= progress[i - 1])
                        ),
                        `${label} progress`
                    );
                }
            }
        }
    }
);

test(
    'wasmKMeans gives each color its centroid and rejects what the kernel cannot take',
    { skip },
    async () => {
        const wasm = await loadKernels();
        const values = await wasmKMeans(
            wasm,
            [0x000000, 0x020202, 0xfefefe, 0xfcfcfc],
            [3, 1, 1, 1],
            2,
            1
        );
        assert.deepEqual([...values!], [0x010101, 0x010101, 0xfdfdfd, 0xfdfdfd]);
        const ticks: number[] = [];
        const big = Array.from({ length: 50_000 }, (_, i) => i * 331);
        await wasmKMeans(
            wasm,
            big,
            big.map(() => 1),
            256,
            3,
            (f) => {
                ticks.push(f);
            }
        );
        assert.ok(ticks.length > 3, `${ticks.length} progress ticks`);
        assert.ok(ticks.every((f, i) => f > 0 && f < 1 && (i === 0 || f >= ticks[i - 1])));
        await assert.rejects(wasmKMeans(wasm, [1, 2], [1], 2, 1), RangeError);
        await assert.rejects(wasmKMeans(wasm, [1, 2], [1, 1], 0, 1), RangeError);
        await assert.rejects(wasmKMeans(wasm, [1, 2], [1, 1], 257, 1), RangeError);
        const tooMany = { length: KMEANS_MAX_COLORS + 1 } as ArrayLike<number>;
        await assert.rejects(wasmKMeans(wasm, tooMany, tooMany, 2, 1), RangeError);
    }
);

test(
    'a K-means kernel that traps is redone in JavaScript with the pinned result',
    { skip },
    async () => {
        const real = await loadKernels();
        const picks = ['noise kmeans w16', 'noise kmeans auto 8', 'noise kmeans map p30'].map(
            (key) => cases.find((c) => c.key === key)!
        );
        for (const nth of [1]) {
            for (const c of picks) {
                const fallbacks: string[] = [];
                const passes = new WasmColorPasses(trapping(real, 'step', nth), (reason) =>
                    fallbacks.push(reason)
                );
                const progress: number[] = [];
                const { digest } = await runQuantizeCase(c, {
                    wasm: passes,
                    onProgress: (f) => progress.push(f),
                });
                const label = `${c.key} step #${nth}`;
                assert.equal(digest, goldens[c.key], label);
                assert.deepEqual(fallbacks, ['unreachable'], label);
                assert.equal(passes.kernels, null, label);
                // The map case runs a second step, whose progress starts again from 0.
                const restart = progress.findIndex(
                    (f, i) => i > 0 && progress[i - 1] > 0.9 && f < 0.1
                );
                const kmeansProgress = restart > 0 ? progress.slice(0, restart) : progress;
                assert.ok(kmeansProgress.length > 0, label);
                assert.ok(
                    kmeansProgress.every((f, i) => i === 0 || f >= kmeansProgress[i - 1]),
                    `${label} progress never goes back`
                );
            }
        }

        // A trap after several steps, on an image with enough colors to need them.
        const many = noisyFixture('many', 211, 157, 0x6b6d, 40);
        const js = imageOf(many);
        await kmeansImageData(js, 256);
        // Small steps, so the run takes many of them.
        let steps = 0;
        class SmallSteps extends real.KMeans {
            step(budget: number) {
                steps++;
                return super.step(budget / 64);
            }
        }
        const small = { ...real, KMeans: SmallSteps };
        await kmeansImageData(imageOf(many), 256, { wasm: new WasmColorPasses(small) });
        assert.ok(steps >= 4, `${steps} steps`);
        for (const nth of [2, steps - 1]) {
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(trapping(small, 'step', nth), (reason) =>
                fallbacks.push(reason)
            );
            const progress: number[] = [];
            const fromWasm = imageOf(many);
            await kmeansImageData(fromWasm, 256, {
                wasm: passes,
                onProgress: (f) => progress.push(f),
            });
            assert.deepEqual(fromWasm.data, js.data, `step #${nth}`);
            assert.deepEqual(fallbacks, ['unreachable'], `step #${nth}`);
            assert.ok(progress.every((f, i) => i === 0 || f >= progress[i - 1]));
            // The trap came part way through the WebAssembly run.
            assert.ok(
                progress.some((f) => f > 0.21 && f < 0.5),
                `step #${nth} progress`
            );
        }

        // A real panic inside Rust: a run with no centroids.
        const panicking = await instantiate('kmeans-panic');
        class KMeans extends panicking.KMeans {
            constructor(len: number, _weight: number, seed: number) {
                super(len, 0, seed);
            }
        }
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses({ ...panicking, KMeans }, (reason) =>
            fallbacks.push(reason)
        );
        const c = picks[0];
        const { digest } = await runQuantizeCase(c, { wasm: passes });
        assert.equal(digest, goldens[c.key]);
        assert.deepEqual(fallbacks, ['unreachable']);
    }
);

test(
    'K-means between COLOR_PASS_MAX_COLORS and KMEANS_MAX_COLORS chooses in WebAssembly',
    { skip },
    async () => {
        const colors = 600_000;
        assert.ok(colors > COLOR_PASS_MAX_COLORS && colors <= KMEANS_MAX_COLORS);
        const fixture = distinctColors(colors);
        const js = imageOf(fixture);
        await kmeansImageData(js, 16);
        const real = await instantiate('kmeans-range');
        const { used, kernels } = counting(real);
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(kernels, (reason) => fallbacks.push(reason));
        const fromWasm = imageOf(fixture);
        await kmeansImageData(fromWasm, 16, { wasm: passes });
        assert.deepEqual(fromWasm.data, js.data);
        // Too many colors to count all of them in WebAssembly, but not to choose there, or to
        // recolor through the compact lookup onto 16 colors.
        assert.equal(used.kmeans, 1);
        assert.equal(used.lookups, 1);
        assert.deepEqual(fallbacks, []);
        assert.equal(passes.kernels, kernels);
        assert.ok(
            real.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${real.memory.buffer.byteLength} bytes of WebAssembly memory`
        );
    }
);

test(
    'kernels without K-means choose in JavaScript and keep the other passes',
    { skip },
    async () => {
        const real = await loadKernels();
        const { used, kernels } = counting(real);
        const stale = { ...kernels, KMeans: undefined } as unknown as ColorPassWasm;
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(stale, (reason) => fallbacks.push(reason));
        assert.equal(await wasmKMeans(stale, [1, 2], [1, 1], 2, 1), null);
        const c = cases.find((candidate) => candidate.key === 'noise kmeans w16')!;
        const { digest } = await runQuantizeCase(c, { wasm: passes });
        assert.equal(digest, goldens[c.key]);
        assert.deepEqual(fallbacks, []);
        assert.equal(passes.kernels, stale);
        assert.ok(used.histograms > 0 && used.lookups > 0, JSON.stringify(used));
    }
);

test('a K-means weight the kernel does not take is chosen in JavaScript', { skip }, async () => {
    const real = await loadKernels();
    const fixture = noisyFixture('weights', 41, 37, 0x6b6f, 12);
    for (const weight of [Number.NaN, 2.5, 300, 0, -3]) {
        const js = imageOf(fixture);
        await kmeansImageData(js, weight);
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(real, (reason) => fallbacks.push(reason));
        const fromWasm = imageOf(fixture);
        await kmeansImageData(fromWasm, weight, { wasm: passes });
        assert.deepEqual(fromWasm.data, js.data, `weight ${weight}`);
        assert.deepEqual(fallbacks, [], `weight ${weight}`);
        assert.equal(passes.kernels, real, `weight ${weight}`);
    }
});

/**
 * Kernels whose histogram holds `cap` colors, as the real one holds `COLOR_PASS_MAX_COLORS`, and
 * hands the pixels of every other color over, so the hand-over can be tested at any point of any
 * image. It counts in JavaScript from the real kernel's chunk, writes what it hands over where the
 * real kernel would, and records how many pixels it handed over.
 */
function capped(real: ColorPassWasm, cap: number) {
    const handed = { pixels: 0 };
    class Capped implements WasmColorHistogram {
        readonly #real: WasmColorHistogram;
        readonly #counts = new Map<number, number>();

        constructor(maxPixels: number) {
            this.#real = new real.ColorHistogram(maxPixels);
        }
        chunkPtr() {
            return this.#real.chunkPtr();
        }
        missesPtr() {
            return this.#real.missesPtr!();
        }
        get colors() {
            return this.#counts.size;
        }
        add(pixels: number) {
            const px = new Uint8Array(real.memory.buffer, this.chunkPtr(), pixels * 4);
            const out = new Uint32Array(real.memory.buffer, this.missesPtr(), pixels);
            let misses = 0;
            for (let p = 0; p < pixels; p++) {
                if (px[p * 4 + 3] === 0) continue;
                const key = (px[p * 4] << 16) | (px[p * 4 + 1] << 8) | px[p * 4 + 2];
                const count = this.#counts.get(key);
                if (count === undefined && this.#counts.size === cap) {
                    out[misses++] = key;
                    continue;
                }
                this.#counts.set(key, (count ?? 0) + 1);
            }
            handed.pixels += misses;
            return misses;
        }
        keys() {
            return Uint32Array.from(this.#counts.keys());
        }
        counts() {
            return Uint32Array.from(this.#counts.values());
        }
        free() {
            this.#real.free();
        }
    }
    return { handed, kernels: { ...real, ColorHistogram: Capped } };
}

test(
    'a histogram that hands colors past any limit to JavaScript gives every step the same result',
    { skip },
    async () => {
        const real = await loadKernels();
        const fixtures = [
            noisyFixture('handover a', 61, 47, 0x8100, 7),
            noisyFixture('handover b', 33, 29, 0x8101, 30),
            noisyFixture('handover c', 120, 9, 0x8102, 3),
        ];
        let handovers = 0;
        for (const fixture of fixtures) {
            const colors = (await countImageColors(fixture.rgba)).length;
            for (const c of quantizeCases([fixture])) {
                const js = await runQuantizeCase(c);
                for (const cap of [0, 1, 2, 5, Math.floor(colors / 2), colors - 1]) {
                    const { handed, kernels } = capped(real, cap);
                    const fallbacks: string[] = [];
                    const passes = new WasmColorPasses(kernels, (r) => fallbacks.push(r));
                    const progress: number[] = [];
                    const fromWasm = await runQuantizeCase(c, {
                        wasm: passes,
                        onProgress: (f) => progress.push(f),
                    });
                    const label = `${c.key} cap ${cap}`;
                    assert.equal(fromWasm.digest, js.digest, label);
                    assert.deepEqual(fromWasm.gap, js.gap, `${label} gap`);
                    assert.deepEqual(fallbacks, [], label);
                    handovers += handed.pixels > 0 ? 1 : 0;
                }
            }
        }
        assert.ok(handovers > 500, `${handovers} hand-overs`);

        // An image of four chunks: fill the histogram in each of them, and right at the end of the
        // first.
        const photo = photoFixture('chunks', 1024, 1000, 0x5eed, 6);
        const colorsBy = async (chunks: number) =>
            (await countImageColors(photo.rgba.subarray(0, chunks * COLOR_PASS_CHUNK_PIXELS * 4)))
                .length;
        const photoCases = quantizeCases([photo]).filter((c) =>
            ['median-cut w64', 'median-cut auto 8', 'kmeans auto 8', 'map p30'].some(
                (k) => c.key === `chunks ${k}`
            )
        );
        assert.equal(photoCases.length, 4);
        const jsDigests = new Map<string, unknown>();
        for (const c of photoCases) jsDigests.set(c.key, await runQuantizeCase(c));
        for (const cap of [
            1000,
            (await colorsBy(1)) - 1,
            await colorsBy(1),
            await colorsBy(2),
            await colorsBy(3),
            (await countImageColors(photo.rgba)).length - 1,
        ]) {
            for (const c of photoCases) {
                const { handed, kernels } = capped(real, cap);
                const { digest, gap } = await runQuantizeCase(c, {
                    wasm: new WasmColorPasses(kernels, (r) => assert.fail(r)),
                });
                const js = jsDigests.get(c.key) as Awaited<ReturnType<typeof runQuantizeCase>>;
                assert.equal(digest, js.digest, `${c.key} cap ${cap}`);
                assert.deepEqual(gap, js.gap, `${c.key} cap ${cap} gap`);
                assert.ok(handed.pixels > 0, `${c.key} cap ${cap} handed pixels over`);
            }
        }
    }
);

/**
 * A photo-like image, more colors the more `noise`, with some transparent and partially
 * transparent pixels, many of them sharing colors with opaque ones.
 */
function photoFixture(name: string, width: number, height: number, seed: number, noise = 40) {
    let state = seed >>> 0;
    const random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const u = x / width;
            const v = y / height;
            const i = (y * width + x) * 4;
            rgba[i] = 128 + 100 * Math.sin(u * 7 + v * 3) + (random() - 0.5) * noise;
            rgba[i + 1] = 128 + 90 * Math.sin(v * 5 - u * 2 + 1) + (random() - 0.5) * noise;
            rgba[i + 2] = 128 + 110 * Math.cos(u * 4 * v + 2) + (random() - 0.5) * noise;
            const roll = random();
            rgba[i + 3] = roll < 0.05 ? 0 : roll < 0.08 ? 1 + Math.floor(random() * 254) : 255;
        }
    }
    return { name, width, height, rgba };
}

test(
    'a photo with more colors than the histogram holds gives the same result in every step',
    { skip },
    async () => {
        const fixture = photoFixture('photo', 1100, 760, 0x9e37);
        const colors = (await countImageColors(fixture.rgba)).length;
        assert.ok(colors > COLOR_PASS_MAX_COLORS, `${colors} colors`);
        assert.ok(colors <= MEDIAN_CUT_MAX_COLORS && colors <= COLOR_LOOKUP_MAX_COLORS);
        const real = await instantiate('photo');
        const steps: [string, (data: ImageData, opts: { wasm?: WasmColorPasses }) => unknown][] = [
            ['median-cut w128', (d, o) => medianCutImageData(d, 128, o)],
            ['median-cut w2', (d, o) => medianCutImageData(d, 2, o)],
            ['kmeans w16', (d, o) => kmeansImageData(d, 16, o)],
            ['wu w64', (d, o) => wuImageData(d, 64, o)],
            ['octree w64', (d, o) => octreeImageData(d, 64, o)],
            [
                'median-cut auto 8',
                async (d, o) => {
                    await medianCutImageData(d, 128, o);
                    await enforcePaletteSizeAsync(d, 8, undefined, o);
                },
            ],
            [
                'map p30',
                async (d, o) => {
                    let gap: unknown;
                    await mapImageToPalette(d, QUANTIZE_PALETTES_P30, {
                        ...o,
                        onPaletteGap: (g) => (gap = g),
                    });
                    return gap;
                },
            ],
        ];
        for (const [name, run] of steps) {
            const js = imageOf(fixture);
            const jsResult = await run(js, {});
            const { used, kernels } = counting(real);
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(kernels, (r) => fallbacks.push(r));
            const fromWasm = imageOf(fixture);
            const wasmResult = await run(fromWasm, { wasm: passes });
            assert.ok(Buffer.from(fromWasm.data).equals(Buffer.from(js.data)), name);
            assert.deepEqual(wasmResult, jsResult, `${name} result`);
            assert.deepEqual(fallbacks, [], name);
            // Every step recolors through a lookup in WebAssembly, but mapping, which stops counting
            // at the kernel's limit and maps in one JavaScript pass.
            const lookups = name === 'map p30' ? used.lookups === 0 : used.lookups > 0;
            assert.ok(used.histograms > 0 && lookups, `${name} ${JSON.stringify(used)}`);
            if (name.startsWith('median-cut')) assert.equal(used.medianCuts, 1, name);
        }
        assert.ok(
            real.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${real.memory.buffer.byteLength} bytes of WebAssembly memory`
        );
    }
);

test(
    'every Median Cut golden with more colors than its weight chooses in WebAssembly',
    { skip },
    async () => {
        const real = await loadKernels();
        const medianCases = cases.filter((c) => c.key.includes('median-cut'));
        let chosen = 0;
        for (const c of medianCases) {
            const { used, kernels } = counting(real);
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(kernels, (reason) => fallbacks.push(reason));
            const { digest } = await runQuantizeCase(c, { wasm: passes });
            assert.equal(digest, goldens[c.key], c.key);
            assert.deepEqual(fallbacks, [], c.key);
            chosen += used.medianCuts;
        }
        assert.ok(chosen >= medianCases.length / 3, `${chosen} of ${medianCases.length} cases`);
    }
);

test(
    'WebAssembly Median Cut matches JavaScript across weights, images and counts',
    { skip },
    async () => {
        const wasm = await loadKernels();
        const fixtures = [
            noisyFixture('many', 211, 157, 0x6d63, 40),
            noisyFixture('few', 29, 31, 0x6d64, 6),
            // Few values per channel: many ties within each sort.
            {
                ...noisyFixture('banded', 90, 70, 0x6d65, 12),
                rgba: noisyFixture('banded', 90, 70, 0x6d65, 12).rgba.map((v, i) =>
                    i % 4 === 3 ? v : v & 0xe0
                ),
            },
            // One color fills most of the image: a heavy median.
            {
                ...noisyFixture('heavy', 64, 64, 0x6d66, 2),
                rgba: noisyFixture('heavy', 64, 64, 0x6d66, 2).rgba.map((v, i) =>
                    i % 4 === 3 || i % 40 < 4 ? v : 77
                ),
            },
        ];
        for (const fixture of fixtures) {
            for (const weight of [2, 3, 5, 16, 64, 127, 256, 1000, 1.5, Number.NaN]) {
                const label = `${fixture.name} w${weight}`;
                const js = imageOf(fixture);
                await medianCutImageData(js, weight);
                const fallbacks: string[] = [];
                const passes = new WasmColorPasses(wasm, (reason) => fallbacks.push(reason));
                const fromWasm = imageOf(fixture);
                const progress: number[] = [];
                await medianCutImageData(fromWasm, weight, {
                    wasm: passes,
                    onProgress: (f) => progress.push(f),
                });
                assert.deepEqual(fromWasm.data, js.data, label);
                assert.deepEqual(fallbacks, [], label);
                assert.ok(
                    progress.every((f, i) => f >= 0 && f <= 1 && (i === 0 || f >= progress[i - 1])),
                    `${label} progress`
                );
            }
        }
    }
);

test(
    'wasmMedianCut gives the lookup JavaScript builds and rejects what the kernel cannot take',
    { skip },
    async () => {
        const wasm = await loadKernels();
        const lookup = await wasmMedianCut(
            wasm,
            [0xfefefe, 0x000000, 0xffffff, 0x010101],
            [2, 1, 2, 1],
            2
        );
        // Split on green after the second-darkest color; each half takes its rounded mean.
        assert.deepEqual([...lookup!.keys], [0x000000, 0x010101, 0xfefefe, 0xffffff]);
        assert.deepEqual([...lookup!.values], [0x010101, 0x010101, 0xffffff, 0xffffff]);
        const ticks: number[] = [];
        // Distinct: 40503 is odd, so i * 40503 differs for every i below 2^24.
        const big = Array.from({ length: 1_500_000 }, (_, i) => (i * 40503) & 0xffffff);
        await wasmMedianCut(
            wasm,
            big,
            big.map((_, i) => 1 + (i % 5)),
            256,
            (f) => {
                ticks.push(f);
            }
        );
        assert.ok(ticks.length > 3, `${ticks.length} progress ticks`);
        assert.ok(ticks.every((f, i) => f > 0 && f < 1 && (i === 0 || f >= ticks[i - 1])));
        await assert.rejects(wasmMedianCut(wasm, [1, 2], [1], 2), RangeError);
        await assert.rejects(wasmMedianCut(wasm, [1, 2], [1, 1], 0), RangeError);
        await assert.rejects(wasmMedianCut(wasm, [1, 2], [1, 1], 257), RangeError);
        const tooMany = { length: MEDIAN_CUT_MAX_COLORS + 1 } as ArrayLike<number>;
        await assert.rejects(wasmMedianCut(wasm, tooMany, tooMany, 2), RangeError);
    }
);

test(
    'a Median Cut kernel that traps is redone in JavaScript with the pinned result',
    { skip },
    async () => {
        const real = await loadKernels();
        const picks = ['noise median-cut w16', 'noise median-cut auto 8', 'rocco median-cut w64'];
        for (const key of picks) {
            const c = cases.find((candidate) => candidate.key === key)!;
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(trapping(real, 'cut', 1), (reason) =>
                fallbacks.push(reason)
            );
            const progress: number[] = [];
            const { digest } = await runQuantizeCase(c, {
                wasm: passes,
                onProgress: (f) => progress.push(f),
            });
            assert.equal(digest, goldens[key], key);
            assert.deepEqual(fallbacks, ['unreachable'], key);
            assert.equal(passes.kernels, null, key);
        }

        // A trap after several steps.
        const many = noisyFixture('many', 211, 157, 0x6d63, 40);
        const js = imageOf(many);
        await medianCutImageData(js, 256);
        let steps = 0;
        class SmallSteps extends (real.MedianCut!) {
            step(budget: number) {
                steps++;
                return super.step(budget / 256);
            }
        }
        const small = { ...real, MedianCut: SmallSteps };
        await medianCutImageData(imageOf(many), 256, { wasm: new WasmColorPasses(small) });
        assert.ok(steps >= 4, `${steps} steps`);
        for (const nth of [2, steps - 1]) {
            const fallbacks: string[] = [];
            const passes = new WasmColorPasses(trapping(small, 'cut', nth), (reason) =>
                fallbacks.push(reason)
            );
            const progress: number[] = [];
            const fromWasm = imageOf(many);
            await medianCutImageData(fromWasm, 256, {
                wasm: passes,
                onProgress: (f) => progress.push(f),
            });
            assert.deepEqual(fromWasm.data, js.data, `step #${nth}`);
            assert.deepEqual(fallbacks, ['unreachable'], `step #${nth}`);
            assert.ok(progress.every((f, i) => i === 0 || f >= progress[i - 1]));
            assert.ok(
                progress.some((f) => f > 0.2 && f < 0.4),
                `step #${nth} progress`
            );
        }

        // A real panic inside Rust: a run with no boxes.
        const panicking = await instantiate('median-cut-panic');
        class MedianCut extends (panicking.MedianCut!) {
            constructor(len: number) {
                super(len, 0);
            }
        }
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses({ ...panicking, MedianCut }, (reason) =>
            fallbacks.push(reason)
        );
        const c = cases.find((candidate) => candidate.key === picks[0])!;
        const { digest } = await runQuantizeCase(c, { wasm: passes });
        assert.equal(digest, goldens[c.key]);
        assert.deepEqual(fallbacks, ['unreachable']);
    }
);

test(
    'kernels without Median Cut or the compact lookup run those in JavaScript',
    { skip },
    async () => {
        const real = await loadKernels();
        const { used, kernels } = counting(real);
        const stale = { ...kernels, MedianCut: undefined } as ColorPassWasm;
        assert.equal(await wasmMedianCut(stale, [1, 2], [1, 1], 2), null);
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(stale, (reason) => fallbacks.push(reason));
        const c = cases.find((candidate) => candidate.key === 'noise median-cut w16')!;
        const { digest } = await runQuantizeCase(c, { wasm: passes });
        assert.equal(digest, goldens[c.key]);
        assert.deepEqual(fallbacks, []);
        assert.equal(passes.kernels, stale);
        assert.ok(used.histograms > 0 && used.lookups > 0, JSON.stringify(used));

        // Without `compact`, a lookup of more than COLOR_PASS_MAX_COLORS colors is not taken.
        class OldLookup extends real.ColorLookup {}
        Object.defineProperty(OldLookup, 'compactFor', { value: undefined });
        const keys = Uint32Array.from({ length: COLOR_PASS_MAX_COLORS + 1 }, (_, i) => i);
        const rgba = new Uint8ClampedArray([0, 0, 5, 255]);
        const old = { ...real, ColorLookup: OldLookup };
        assert.equal(await wasmApplyLookup(old, rgba, keys, keys, KEEP_MODE), false);
        // Nor by a package without the lookup class at all: JavaScript recolors.
        const noLookup = { ...real, ColorLookup: undefined } as unknown as ColorPassWasm;
        assert.equal(await packLargeLookup(noLookup, new Map([[1, [0, 0, 0]]]), () => {}), null);
        // With it, onto at most 256 colors, it is.
        const values = keys.map((k) => k & 0xff);
        assert.equal(await wasmApplyLookup(real, rgba, keys, values, KEEP_MODE), true);
        assert.deepEqual([...rgba], [0, 0, 5, 255]);
        const other = new Uint8ClampedArray([0, 1, 7, 255]);
        assert.equal(await wasmApplyLookup(real, other, keys, values, KEEP_MODE), true);
        assert.deepEqual([...other], [0, 0, 7, 255]);
        // Onto more distinct colors, it is not, and nothing is written.
        const untouched = new Uint8ClampedArray([0, 1, 7, 255]);
        assert.equal(await wasmApplyLookup(real, untouched, keys, keys, KEEP_MODE), false);
        assert.deepEqual([...untouched], [0, 1, 7, 255]);
    }
);

test(
    'the histogram stops for JavaScript once an image has more colors than later steps can use',
    { skip },
    async () => {
        const real = await loadKernels();
        const fixture = noisyFixture('stop', 120, 90, 0x7a00, 400);
        const js = await countImageColors(fixture.rgba);
        assert.ok(js.length > 2000, `${js.length} colors`);
        // A kernel that holds 50 colors: below the limit it hands the rest over...
        const full = await wasmColorHistogram(capped(real, 50).kernels, fixture.rgba, undefined);
        assert.deepEqual(
            [...full!.keys],
            js.map((e) => e.key)
        );
        assert.deepEqual(
            [...full!.counts],
            js.map((e) => e.count)
        );
        // ...and it stops at the first color past its own when the caller can use no more than
        // it holds...
        for (const maxColors of [50, 0]) {
            assert.equal(
                await wasmColorHistogram(
                    capped(real, 50).kernels,
                    fixture.rgba,
                    undefined,
                    maxColors
                ),
                null,
                `max ${maxColors}`
            );
        }
        // ...or when the colors would be too many, while less than half the image is counted.
        const many = distinctColors(4 * COLOR_PASS_CHUNK_PIXELS);
        for (const maxColors of [4 * COLOR_PASS_CHUNK_PIXELS - 1, COLOR_PASS_MAX_COLORS + 1]) {
            assert.equal(
                await wasmColorHistogram(capped(real, 50).kernels, many.rgba, undefined, maxColors),
                null,
                `max ${maxColors}`
            );
        }
        // Colors that show up only after half the image are counted to the end, past the limit
        // too: finishing is cheaper than counting again.
        const lateColors = COLOR_PASS_MAX_COLORS + 2;
        const late = new Uint8ClampedArray((3 * COLOR_PASS_CHUNK_PIXELS + lateColors) * 4).fill(
            255
        );
        late.set(
            distinctColors(lateColors).rgba.subarray(0, lateColors * 4),
            3 * COLOR_PASS_CHUNK_PIXELS * 4
        );
        const lateJs = await countImageColors(late);
        assert.ok(lateJs.length > COLOR_PASS_MAX_COLORS + 1, `${lateJs.length} colors`);
        const counted = await wasmColorHistogram(
            capped(real, 50).kernels,
            late,
            undefined,
            COLOR_PASS_MAX_COLORS + 1
        );
        assert.deepEqual(
            [...counted!.keys],
            lateJs.map((e) => e.key)
        );
        assert.deepEqual(
            [...counted!.counts],
            lateJs.map((e) => e.count)
        );
        assert.equal(
            await wasmColorHistogram(
                real,
                distinctColors(COLOR_PASS_MAX_COLORS + 1).rgba,
                undefined,
                COLOR_PASS_MAX_COLORS
            ),
            null
        );
    }
);

test(
    'an image with more colors than any later step takes runs every step in JavaScript',
    { skip },
    async () => {
        const fixture = distinctColors(COLOR_LOOKUP_MAX_COLORS + 1);
        const real = await instantiate('too-many');
        assert.equal(await wasmColorHistogram(real, fixture.rgba), null);
        for (const [name, run] of [
            [
                'median-cut w16',
                (d: ImageData, o: { wasm?: WasmColorPasses }) => medianCutImageData(d, 16, o),
            ],
            [
                'map p30',
                (d: ImageData, o: { wasm?: WasmColorPasses }) =>
                    mapImageToPalette(d, QUANTIZE_PALETTES_P30, o),
            ],
        ] as const) {
            const js = imageOf(fixture);
            await run(js, {});
            const { used, kernels } = counting(real);
            const fallbacks: string[] = [];
            const fromWasm = imageOf(fixture);
            await run(fromWasm, { wasm: new WasmColorPasses(kernels, (r) => fallbacks.push(r)) });
            assert.ok(Buffer.from(fromWasm.data).equals(Buffer.from(js.data)), name);
            assert.deepEqual(fallbacks, [], name);
            // Median Cut's recolor of 16 colors after its JavaScript choice takes the compact lookup.
            assert.equal(used.medianCuts, 0, name);
            assert.equal(used.kmeans, 0, name);
        }
        assert.ok(
            real.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${real.memory.buffer.byteLength} bytes of WebAssembly memory`
        );
    }
);

test(
    'a palette of more than 256 colors maps a many-color image in one JavaScript pass',
    { skip },
    async () => {
        const fixture = distinctColors(COLOR_PASS_MAX_COLORS + 1000);
        const palette = Array.from(
            { length: 300 },
            (_, i) => `#${((i * 0x9e3779) & 0xffffff).toString(16).padStart(6, '0')}`
        );
        const js = imageOf(fixture);
        await mapImageToPalette(js, palette);
        const real = await instantiate('big-palette');
        const { used, kernels } = counting(real);
        const fromWasm = imageOf(fixture);
        await mapImageToPalette(fromWasm, palette, { wasm: new WasmColorPasses(kernels) });
        assert.ok(Buffer.from(fromWasm.data).equals(Buffer.from(js.data)));
        assert.equal(used.lookups, 0);
    }
);

test(
    'Median Cut above its one-pass sort limit gives the same image as JavaScript',
    { skip },
    async () => {
        // More colors than the kernel's one-pass sort takes (3 << 19), so it sorts through one
        // scratch array; at most MEDIAN_CUT_MAX_COLORS, so it still runs in WebAssembly.
        const fixture = distinctColors((3 << 19) + 50_000);
        assert.ok((3 << 19) + 50_000 <= MEDIAN_CUT_MAX_COLORS);
        const real = await instantiate('median-cut-large');
        for (const weight of [2, 16, 128, 256]) {
            const js = imageOf(fixture);
            await medianCutImageData(js, weight);
            const { used, kernels } = counting(real);
            const fallbacks: string[] = [];
            const fromWasm = imageOf(fixture);
            await medianCutImageData(fromWasm, weight, {
                wasm: new WasmColorPasses(kernels, (r) => fallbacks.push(r)),
            });
            assert.ok(Buffer.from(fromWasm.data).equals(Buffer.from(js.data)), `w${weight}`);
            assert.equal(used.medianCuts, 1, `w${weight}`);
            assert.deepEqual(fallbacks, [], `w${weight}`);
        }
        // A photo in that range, with uneven pixel counts and transparency.
        const photo = photoFixture('large photo', 2048, 1536, 0x51ee, 24);
        const colors = (await countImageColors(photo.rgba)).length;
        assert.ok(colors > 3 << 19 && colors <= MEDIAN_CUT_MAX_COLORS, `${colors} colors`);
        const js = imageOf(photo);
        await medianCutImageData(js, 128);
        const { used, kernels } = counting(real);
        const fromWasm = imageOf(photo);
        await medianCutImageData(fromWasm, 128, { wasm: new WasmColorPasses(kernels) });
        assert.ok(Buffer.from(fromWasm.data).equals(Buffer.from(js.data)), 'photo');
        assert.equal(used.medianCuts, 1);
        assert.ok(
            real.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${real.memory.buffer.byteLength} bytes of WebAssembly memory`
        );
    }
);
