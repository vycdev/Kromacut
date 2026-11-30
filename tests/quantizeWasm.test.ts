import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { countImageColors, kmeansImageData, mapImageToPalette } from '../src/lib/algorithms.ts';
import {
    COLOR_PASS_CHUNK_PIXELS,
    COLOR_PASS_MAX_COLORS,
    WasmColorPasses,
    colorPassesForApply,
    packLookup,
    wasmColorHistogram,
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
    return { memory, ColorHistogram: glue.ColorHistogram, ColorLookup: glue.ColorLookup };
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
function trapping(real: ColorPassWasm, method: 'add' | 'apply' | 'lookup', nth: number) {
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
    return { memory: real.memory, ColorHistogram: Histogram, ColorLookup: Lookup };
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
                { memory: real.memory, ColorHistogram: Histogram, ColorLookup: Lookup },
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
    const used = { histograms: 0, lookups: 0 };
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
    return {
        used,
        kernels: { memory: real.memory, ColorHistogram: Histogram, ColorLookup: Lookup },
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
    // K-means counts, recolors, and counts again in its Ward step.
    assert.deepEqual(used, { histograms: 2, lookups: 1 });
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
        assert.deepEqual(used, { histograms: 3, lookups: 0 });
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
