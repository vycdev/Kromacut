import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { dedither } from '../src/lib/dedither.ts';
import { runDeditherJob, type DeditherJobResponse } from '../src/lib/deditherJob.ts';
import { createWasmDeditherRun, type DeditherWasm } from '../src/lib/deditherWasm.ts';
import {
    deditherCases,
    deditherFixtures,
    deditherGoldensPath,
    rgbaDigest,
} from './helpers/deditherFixtures.ts';

const pkg = resolve(fileURLToPath(new URL('..', import.meta.url)), 'src/wasm/pkg');
const gluePath = resolve(pkg, 'kromacut_wasm.js');
const binaryPath = resolve(pkg, 'kromacut_wasm_bg.wasm');
const built = existsSync(gluePath) && existsSync(binaryPath);

// CI builds the package before the unit tests, so a missing one there is a failure, not a skip.
if (!built && process.env.CI) {
    throw new Error('src/wasm/pkg is missing; run npm run build:wasm before the tests');
}
const skip = built ? false : 'src/wasm/pkg is not built; run npm run build:wasm';

let kernels: DeditherWasm | undefined;
async function loadKernels(): Promise<DeditherWasm> {
    if (!kernels) {
        const glue = await import(pathToFileURL(gluePath).href);
        const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
        kernels = { memory, Dedither: glue.Dedither };
    }
    return kernels;
}

function wasmDedither(
    wasm: DeditherWasm,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    weight: number,
    passes: number,
    rowsPerStep = Number.MAX_SAFE_INTEGER
) {
    const pixels = new Uint8ClampedArray(rgba);
    const run = createWasmDeditherRun(wasm, pixels, width, height, { weight, passes });
    while (!run.step(rowsPerStep));
    return pixels;
}

const fixtures = deditherFixtures();

test('WebAssembly dedither matches every JavaScript golden byte for byte', { skip }, async () => {
    const wasm = await loadKernels();
    const { goldens } = JSON.parse(readFileSync(deditherGoldensPath, 'utf8')) as {
        goldens: Record<string, string>;
    };
    for (const { key, fixture, weight, passes } of deditherCases(fixtures)) {
        const output = wasmDedither(
            wasm,
            fixture.rgba,
            fixture.width,
            fixture.height,
            weight,
            passes
        );
        assert.equal(rgbaDigest(output), goldens[key], key);
    }
});

test('WebAssembly dedither matches JavaScript on random tie-heavy images', { skip }, async () => {
    const wasm = await loadKernels();
    let state = 0x6868;
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    for (let i = 0; i < 400; i++) {
        const width = 1 + Math.floor(random() * 12);
        const height = 1 + Math.floor(random() * 12);
        const colors = 2 + Math.floor(random() * 3);
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let p = 0; p < width * height; p++) {
            const c = Math.floor(random() * colors);
            rgba.set([c * 60, 255 - c * 50, c * 20, c === 3 ? 128 : 255], p * 4);
        }
        const weight = 1 + Math.floor(random() * 9);
        const passes = 1 + Math.floor(random() * 3);
        const rows = 1 + Math.floor(random() * height);
        const expected = dedither(new Uint8ClampedArray(rgba), width, height, { weight, passes });
        const output = wasmDedither(wasm, rgba, width, height, weight, passes, rows);
        assert.deepEqual(output, expected, `${width}x${height} w${weight} p${passes} case ${i}`);
    }
});

test(
    'WebAssembly dedither reports the same rows as JavaScript and only writes when done',
    {
        skip,
    },
    async () => {
        const wasm = await loadKernels();
        const { width, height, rgba } = fixtures.find(({ name }) => name === 'noise-3')!;
        const pixels = new Uint8ClampedArray(rgba);
        const run = createWasmDeditherRun(wasm, pixels, width, height, { weight: 4, passes: 2 });
        assert.equal(run.totalRows, 2 * height);
        assert.equal(run.step(7), false);
        assert.deepEqual([run.pass, run.row, run.processedRows], [0, 7, 7]);
        assert.deepEqual(pixels, rgba, 'input untouched until the last step');
        while (!run.step(7));
        assert.deepEqual([run.pass, run.row, run.processedRows], [2, 0, 2 * height]);
        assert.equal(run.step(7), true, 'stepping a finished run is a no-op');
        assert.throws(
            () =>
                createWasmDeditherRun(wasm, new Uint8ClampedArray(12), 2, 2, {
                    weight: 4,
                    passes: 1,
                }),
            RangeError
        );
    }
);

type Post = (response: DeditherJobResponse, transfer?: Transferable[]) => void;

async function job(backend: 'js' | 'wasm', loadWasm: () => Promise<DeditherWasm | null>) {
    const { width, height, rgba } = fixtures.find(({ name }) => name === 'rocco')!;
    const responses: DeditherJobResponse[] = [];
    const post: Post = (response) => responses.push(response);
    const pixels = new Uint8ClampedArray(rgba).buffer;
    const settings = { weight: 4, passes: 3 };
    await runDeditherJob({ id: 1, width, height, pixels, settings, backend }, post, loadWasm);
    const result = responses.at(-1)!;
    assert.equal(result.type, 'result');
    const progress = responses
        .slice(0, -1)
        .map((response) => (response as { processedRows: number }).processedRows);
    return { result, progress, digest: rgbaDigest(new Uint8ClampedArray(pixels)) };
}

const golden = () =>
    (
        JSON.parse(readFileSync(deditherGoldensPath, 'utf8')) as {
            goldens: Record<string, string>;
        }
    ).goldens['rocco w4 p3'];

test(
    'a WebAssembly job gives the golden result with the same progress as JavaScript',
    {
        skip,
    },
    async () => {
        const js = await job('js', async () => null);
        const wasm = await job('wasm', loadKernels);
        assert.equal(wasm.digest, golden());
        assert.equal(js.digest, golden());
        assert.deepEqual(wasm.progress, js.progress);
        assert.deepEqual(
            { ...wasm.result, pixels: undefined },
            { id: 1, type: 'result', pixels: undefined, backend: 'wasm', fallbackReason: undefined }
        );
    }
);

test('a WebAssembly job falls back to JavaScript when the kernels are missing or fail to load', async () => {
    const missing = await job('wasm', async () => null);
    assert.equal(missing.digest, golden());
    assert.equal((missing.result as { backend: string }).backend, 'js');
    assert.match(
        (missing.result as { fallbackReason: string }).fallbackReason,
        /no WebAssembly kernels/
    );

    const failed = await job('wasm', async () => {
        throw new Error('failed to fetch Wasm: 404');
    });
    assert.equal(failed.digest, golden());
    assert.equal((failed.result as { backend: string }).backend, 'js');
    assert.equal(
        (failed.result as { fallbackReason: string }).fallbackReason,
        'failed to fetch Wasm: 404'
    );
});

test(
    'a WebAssembly job that traps mid-run finishes in JavaScript without repeating progress',
    {
        skip,
    },
    async () => {
        const real = await loadKernels();
        let steps = 0;
        class TrappingDedither extends real.Dedither {
            step(maxRows: number) {
                if (++steps === 3) throw new WebAssembly.RuntimeError('unreachable');
                return super.step(maxRows);
            }
        }
        const trapped = await job('wasm', async () => ({ ...real, Dedither: TrappingDedither }));
        assert.equal(trapped.digest, golden());
        assert.equal((trapped.result as { backend: string }).backend, 'js');
        assert.equal((trapped.result as { fallbackReason: string }).fallbackReason, 'unreachable');
        for (let i = 1; i < trapped.progress.length; i++) {
            assert.ok(
                trapped.progress[i] > trapped.progress[i - 1],
                `progress ${trapped.progress}`
            );
        }
    }
);
