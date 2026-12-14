import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
    KMEANS_SEED,
    countImageColors,
    kmeansImageData,
    mapImageToPalette,
} from '../src/lib/algorithms.ts';
import {
    COLOR_PASS_CHUNK_PIXELS,
    COLOR_PASS_MAX_COLORS,
    KMEANS_MAX_COLORS,
    WasmColorPasses,
    colorPassesForApply,
    packLookup,
    wasmColorHistogram,
    wasmKMeans,
    type ColorPassWasm,
} from '../src/lib/colorPassesWasm.ts';
import {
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

/** Kernels whose `nth` call to `method` throws like a trap. */
function trapping(real: ColorPassWasm, method: 'add' | 'apply' | 'lookup' | 'step', nth: number) {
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
    return { memory: real.memory, ColorHistogram: Histogram, ColorLookup: Lookup, KMeans };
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
    const used = { histograms: 0, lookups: 0, kmeans: 0 };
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
    }
    class KMeans extends real.KMeans {
        constructor(len: number, weight: number, seed: number) {
            super(len, weight, seed);
            used.kmeans++;
        }
    }
    return {
        used,
        kernels: { memory: real.memory, ColorHistogram: Histogram, ColorLookup: Lookup, KMeans },
    };
}

test('the kernels take exactly COLOR_PASS_MAX_COLORS colors', { skip }, async () => {
    const real = await instantiate('limit');
    const atLimit = distinctColors(COLOR_PASS_MAX_COLORS);
    const counted = await wasmColorHistogram(real, atLimit.rgba);
    assert.equal(counted?.keys.length, COLOR_PASS_MAX_COLORS);
    assert.equal(
        await wasmColorHistogram(real, distinctColors(COLOR_PASS_MAX_COLORS + 1).rgba),
        null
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
    assert.deepEqual(used, { histograms: 2, lookups: 1, kmeans: 1 });
    assert.deepEqual(fallbacks, []);
});

test(
    'an image with more colors than the kernels hold is counted and mapped in JavaScript',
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

        // The single JavaScript mapping pass writes pixels from the start, rather than counting
        // and mapping every color first (the WebAssembly order, which writes from 60% on).
        const white = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        let writingBy = 1;
        await mapImageToPalette(white, ['#ffffff'], {
            wasm: passes,
            onProgress: (f) => {
                if (white.data[0] === 255) writingBy = Math.min(writingBy, f);
            },
        });
        assert.ok(writingBy < 0.6, `first pixel written at ${writingBy}`);
        // The histograms overflowed and nothing was recolored in WebAssembly. That is not a
        // failure: the kernels stay in use, and their memory stays bounded.
        assert.deepEqual(used, { histograms: 3, lookups: 0, kmeans: 0 });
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
        // Too many colors to count or recolor in WebAssembly, but not to choose there.
        assert.equal(used.kmeans, 1);
        assert.equal(used.lookups, 0);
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
