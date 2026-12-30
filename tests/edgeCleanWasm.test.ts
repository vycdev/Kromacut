import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { kmeansImageData } from '../src/lib/algorithms.ts';
import {
    runColorCleanupJob,
    type ColorCleanupJobRequest,
    type ColorCleanupJobResponse,
    type EdgeCleanWasmLoader,
} from '../src/lib/colorCleanupJob.ts';
import { cleanEdges } from '../src/lib/edgeClean.ts';
import {
    wasmCleanEdges,
    wasmMergeColorStats,
    wasmMergeSmallColors,
    type EdgeCleanWasm,
} from '../src/lib/edgeCleanWasm.ts';
import { WASM_MIN_PIXELS } from '../src/lib/experimentalFeatures.ts';
import { mergeColorStats, mergeSmallColors } from '../src/lib/mergeSmallColors.ts';
import { randomBlocks, seededRandom, type RandomImage } from './helpers/randomShapes.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';

const pkg = resolve(fileURLToPath(new URL('..', import.meta.url)), 'src/wasm/pkg');
const gluePath = resolve(pkg, 'kromacut_wasm.js');
const binaryPath = resolve(pkg, 'kromacut_wasm_bg.wasm');
const built = existsSync(gluePath) && existsSync(binaryPath);

// CI builds the package before the unit tests, so a missing one there is a failure, not a skip.
if (!built && process.env.CI) {
    throw new Error('src/wasm/pkg is missing; run npm run build:wasm before the tests');
}
const skip = built ? false : 'src/wasm/pkg is not built; run npm run build:wasm';

type Kernels = EdgeCleanWasm & Required<Pick<EdgeCleanWasm, 'EdgeClean'>>;
let kernels: Kernels | undefined;
async function loadKernels(): Promise<Kernels> {
    if (!kernels) {
        const glue = await import(pathToFileURL(gluePath).href);
        const { memory } = glue.initSync({ module: readFileSync(binaryPath) });
        kernels = { memory, EdgeClean: glue.EdgeClean };
    }
    return kernels;
}

/** Rocco reduced to `colors` colors: blurred outlines, thin lines and flat areas. */
const reduced = new Map<number, Promise<RandomImage>>();
function rocco(colors: number): Promise<RandomImage> {
    // Tests only read the image, so the k-means pass runs once per color count.
    if (!reduced.has(colors)) {
        reduced.set(
            colors,
            (async () => {
                const { width, height, rgba } = readPngFixture(
                    resolve(testAssetsRoot, 'rocco__source.png')
                );
                const data = new Uint8ClampedArray(rgba);
                await kmeansImageData({ data, width, height } as ImageData, colors, {});
                return { width, height, data };
            })()
        );
    }
    return reduced.get(colors)!;
}

/** Every operation, on copies of the image, against JavaScript. */
function assertSameAsJs(wasm: EdgeCleanWasm, image: RandomImage, label: string) {
    const { width, height, data } = image;
    const jsPixels = data.slice();
    const wasmPixels = data.slice();
    const stats = cleanEdges(jsPixels, width, height);
    assert.deepEqual(wasmCleanEdges(wasm, wasmPixels, width, height), stats, `${label} stats`);
    assert.ok(Buffer.from(wasmPixels).equals(Buffer.from(jsPixels)), `${label} pixels`);
    for (const detectLines of [true, false]) {
        assert.deepEqual(
            wasmMergeColorStats(wasm, data, width, height, detectLines),
            mergeColorStats(data, width, height, detectLines),
            `${label} color stats`
        );
        const options = { thresholdPercent: 3, keepThinLines: detectLines };
        const jsMerged = data.slice();
        const wasmMerged = data.slice();
        assert.deepEqual(
            wasmMergeSmallColors(wasm, wasmMerged, width, height, options),
            mergeSmallColors(jsMerged, width, height, options),
            `${label} merge plan`
        );
        assert.ok(Buffer.from(wasmMerged).equals(Buffer.from(jsMerged)), `${label} merged pixels`);
    }
}

test('WebAssembly cleans and merges reduced artwork as JavaScript does', { skip }, async () => {
    const wasm = await loadKernels();
    for (const colors of [6, 24]) {
        assertSameAsJs(wasm, await rocco(colors), `rocco ${colors}`);
    }
});

test('WebAssembly matches JavaScript on random images', { skip }, async () => {
    const wasm = await loadKernels();
    const random = seededRandom(0x6868);
    for (let i = 0; i < 400; i++) {
        assertSameAsJs(wasm, randomBlocks(random, 50, i % 4 === 0 ? 200 : 9), `image ${i}`);
    }
});

test('WebAssembly takes 256 colors and refuses more', { skip }, async () => {
    const wasm = await loadKernels();
    const width = 32;
    const height = 16;
    const image = (colors: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let p = 0; p < width * height; p++) {
            const c = p % colors;
            data.set([c & 255, 255 - (c & 255), c >> 8, 255], p * 4);
        }
        return { width, height, data };
    };
    assertSameAsJs(wasm, image(256), '256 colors');
    const { data } = image(257);
    const before = data.slice();
    assert.equal(wasmCleanEdges(wasm, data, width, height), null);
    assert.equal(wasmMergeColorStats(wasm, data, width, height, true), null);
    const options = { thresholdPercent: 3, keepThinLines: true };
    assert.equal(wasmMergeSmallColors(wasm, data, width, height, options), null);
    assert.deepEqual(data, before);
});

test('images without an opaque pixel are left alone', { skip }, async () => {
    const wasm = await loadKernels();
    for (const alpha of [0, 128]) {
        const data = new Uint8ClampedArray(6 * 5 * 4).fill(alpha);
        assertSameAsJs(wasm, { width: 6, height: 5, data }, `alpha ${alpha}`);
    }
});

/** An image just past the size where jobs try WebAssembly. */
async function largeImage(): Promise<RandomImage> {
    const image = await rocco(24);
    assert.ok(image.width * image.height >= WASM_MIN_PIXELS);
    return image;
}

async function job(
    image: RandomImage,
    kind: ColorCleanupJobRequest['kind'],
    loadWasm: EdgeCleanWasmLoader,
    backend: 'js' | 'wasm' = 'wasm'
) {
    const base = {
        id: 1,
        width: image.width,
        height: image.height,
        pixels: image.data.slice().buffer,
        backend,
    };
    const responses: ColorCleanupJobResponse[] = [];
    await runColorCleanupJob(
        kind === 'cleanEdges'
            ? { ...base, kind }
            : kind === 'mergeStats'
              ? { ...base, kind, detectLines: true }
              : { ...base, kind, options: { thresholdPercent: 3, keepThinLines: true } },
        (response) => responses.push(response),
        loadWasm
    );
    const result = responses.at(-1)!;
    const progress = responses.flatMap((r) => (r.type === 'progress' ? [r.fraction] : []));
    assert.ok(result.type !== 'progress');
    for (let i = 1; i < progress.length; i++) {
        assert.ok(progress[i] > progress[i - 1], `progress ${progress}`);
    }
    if (result.type !== 'error') assert.equal(progress.at(-1), 1);
    const fallbackReason = result.type === 'error' ? undefined : result.fallbackReason;
    return { result: { ...result, fallbackReason: undefined }, fallbackReason, progress };
}

test('a WebAssembly job posts what a JavaScript one does, with progress', { skip }, async () => {
    const image = await largeImage();
    for (const kind of ['cleanEdges', 'mergeStats', 'mergeSmallColors'] as const) {
        const js = await job(image, kind, async () => null, 'js');
        const wasm = await job(image, kind, loadKernels);
        assert.equal(wasm.fallbackReason, undefined);
        assert.deepEqual(wasm.result, js.result, kind);
        assert.ok(wasm.progress.length > 3);
    }
});

test('small images stay in JavaScript', async () => {
    const image = randomBlocks(seededRandom(4), 40, 6);
    let loads = 0;
    const { result, fallbackReason } = await job(image, 'cleanEdges', async () => {
        loads++;
        return null;
    });
    assert.equal(result.type, 'cleanEdges');
    assert.deepEqual([loads, fallbackReason], [0, undefined]);
});

test('a job runs in JavaScript when the kernels are missing or fail to load', async () => {
    const image = await largeImage();
    const js = await job(image, 'cleanEdges', async () => null, 'js');
    const reasons: [EdgeCleanWasmLoader, RegExp][] = [
        [async () => null, /no WebAssembly kernels/],
        // A package built before this kernel.
        [async () => ({ memory: {} as WebAssembly.Memory }), /no edge cleaning kernel/],
        [() => Promise.reject(new Error('404')), /404/],
    ];
    for (const [load, reason] of reasons) {
        const { result, fallbackReason } = await job(image, 'cleanEdges', load);
        assert.match(fallbackReason!, reason);
        assert.deepEqual(result, js.result);
    }
});

test('a kernel that traps mid-run leaves the job to JavaScript', { skip }, async () => {
    const image = await largeImage();
    const real = await loadKernels();
    for (const kind of ['cleanEdges', 'mergeStats', 'mergeSmallColors'] as const) {
        let steps = 0;
        class TrappingEdgeClean extends real.EdgeClean {
            step(maxRows: number) {
                if (++steps === 8) throw new WebAssembly.RuntimeError('unreachable');
                return super.step(maxRows);
            }
        }
        const js = await job(image, kind, async () => null, 'js');
        const trapped = await job(image, kind, async () => ({
            memory: real.memory,
            EdgeClean: TrappingEdgeClean,
        }));
        assert.equal(trapped.fallbackReason, 'unreachable');
        assert.deepEqual(trapped.result, js.result, kind);
    }
});

test('a large image with too many colors is refused', { skip }, async () => {
    const side = 600;
    const data = new Uint8ClampedArray(side * side * 4);
    for (let p = 0; p < side * side; p++) data.set([p & 255, (p >> 8) & 255, 7, 255], p * 4);
    const image = { width: side, height: side, data };
    const { result } = await job(image, 'cleanEdges', loadKernels);
    assert.deepEqual(result, {
        id: 1,
        type: 'error',
        error: 'more than 256 colors',
        tooManyColors: true,
        fallbackReason: undefined,
    });
});
