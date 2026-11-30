import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { countImageColors, mapImageToPalette } from '../src/lib/algorithms.ts';
import {
    COLOR_PASS_CHUNK_PIXELS,
    COLOR_PASS_MAX_COLORS,
    WasmColorPasses,
    colorPassesForApply,
    packLookup,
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

test(
    'an image with more colors than the kernels hold is counted and mapped in JavaScript',
    { skip },
    async () => {
        // Every pixel a different color, one past the limit, plus the same row again.
        const colors = COLOR_PASS_MAX_COLORS + 1;
        const width = 1024;
        const height = Math.ceil(colors / width) + 1;
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let p = 0; p < width * height; p++) {
            const k = (p % colors) * 31;
            rgba.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, p % 97 === 0 ? 0 : 255], p * 4);
        }
        const wasm = await instantiate('many-colors');
        const fallbacks: string[] = [];
        const passes = new WasmColorPasses(wasm, (reason) => fallbacks.push(reason));
        const progress: number[] = [];
        const fromWasm = await countImageColors(rgba, (f) => progress.push(f), { wasm: passes });
        assert.deepEqual(fromWasm, await countImageColors(rgba));
        for (let i = 1; i < progress.length; i++) {
            assert.ok(progress[i] >= progress[i - 1], 'progress never goes back');
        }
        const palette = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff'];
        const js = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        await mapImageToPalette(js, palette);
        const mapped = { data: new Uint8ClampedArray(rgba), width, height } as ImageData;
        await mapImageToPalette(mapped, palette, { wasm: passes });
        assert.deepEqual(mapped.data, js.data);
        // Not a failure: the kernels stay in use, and their memory stays bounded.
        assert.deepEqual(fallbacks, []);
        assert.equal(passes.kernels, wasm);
        assert.ok(
            wasm.memory.buffer.byteLength <= 40 * 2 ** 20,
            `${wasm.memory.buffer.byteLength} bytes of WebAssembly memory`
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
