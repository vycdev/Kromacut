import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
    COLOR_PASS_CHUNK_PIXELS,
    WasmColorPasses,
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

let kernels: ColorPassWasm | undefined;
async function loadKernels(): Promise<ColorPassWasm> {
    if (!kernels) {
        const glue = await import(pathToFileURL(gluePath).href);
        const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
        kernels = { memory, ColorHistogram: glue.ColorHistogram, ColorLookup: glue.ColorLookup };
    }
    return kernels;
}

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
            super.add(pixels);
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
