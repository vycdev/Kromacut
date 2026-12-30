import test from 'node:test';
import assert from 'node:assert/strict';

import { countImageColors } from '../src/lib/algorithms.ts';
import { createQuantizeRunner, type QuantizeRunOptions } from '../src/lib/quantizeClient.ts';
import { quantizedSwatches, quantizeImageData } from '../src/lib/quantizeImage.ts';
import {
    runQuantizeJob,
    type QuantizeJobRequest,
    type QuantizeJobResponse,
    type QuantizeSettings,
} from '../src/lib/quantizeJob.ts';
import type { WorkerPort } from '../src/lib/workerClient.ts';

function patternImage(width = 64, height = 48): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            data[offset] = (x * 13 + y * 3) % 256;
            data[offset + 1] = (y * 17) % 256;
            data[offset + 2] = (x * y) % 256;
            // Some transparent and partly transparent pixels.
            data[offset + 3] = x % 11 === 0 ? 0 : y % 7 === 0 ? 128 : 255;
        }
    }
    return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

const SETTINGS: QuantizeSettings[] = [
    { algorithm: 'kmeans', weight: 64, target: { kind: 'auto', finalColors: 8 } },
    { algorithm: 'median-cut', weight: 32, target: { kind: 'auto', finalColors: 6 } },
    {
        algorithm: 'wu',
        weight: 32,
        target: {
            kind: 'palette',
            colors: ['#000000', '#ffffff', '#c12e1f', '#2850a0', '#e0c020'],
            keepDetail: true,
        },
    },
];

/** What the main thread did before: the passes, then the color count and swatches. */
async function quantizeHere(settings: QuantizeSettings) {
    const image = patternImage();
    let gap = null;
    await quantizeImageData(image, settings, { onPaletteGap: (g) => (gap = g) });
    const colors = await countImageColors(image.data);
    return {
        pixels: image.data,
        gap,
        swatches: quantizedSwatches(colors, image.data.length / 4),
    };
}

/** A worker that runs the real job in this process, as the quantize worker does. */
class InProcessWorker implements WorkerPort {
    static instances: InProcessWorker[] = [];
    onmessage: WorkerPort['onmessage'] = null;
    onerror: WorkerPort['onerror'] = null;
    onmessageerror: WorkerPort['onmessageerror'] = null;
    terminated = false;
    requests: QuantizeJobRequest[] = [];
    loadWasm: () => Promise<null> = async () => null;
    constructor() {
        InProcessWorker.instances.push(this);
    }
    postMessage(message: unknown) {
        const request = message as QuantizeJobRequest;
        this.requests.push(request);
        // Structured clone transfers the buffer: the sender's copy is detached.
        const pixels = structuredClone(request.pixels, { transfer: [request.pixels] });
        void runQuantizeJob(
            { ...request, pixels },
            {
                post: (response) => {
                    if (this.terminated) return;
                    setTimeout(() => {
                        if (!this.terminated) this.onmessage?.({ data: response } as MessageEvent);
                    }, 0);
                },
                loadWasm: this.loadWasm,
                retireWasm: () => {},
            }
        );
    }
    terminate() {
        this.terminated = true;
    }
}

function runner(createWorker?: () => WorkerPort) {
    const fallbacks: string[] = [];
    const quantizer = createQuantizeRunner({
        createWorker,
        mainThreadWasm: async () => undefined,
        onWasmFallback: (reason) => fallbacks.push(reason),
        wasmExpected: () => true,
        onWasmMiss: () => {},
        retireMainThreadWasm: () => {},
    });
    return { quantizer, fallbacks };
}

function options(settings: QuantizeSettings, extra: Partial<QuantizeRunOptions> = {}) {
    return {
        readPixels: () => patternImage(),
        settings,
        wasm: false,
        swatches: true,
        ...extra,
    } satisfies QuantizeRunOptions;
}

test('the worker job gives exactly the pixels, gap and swatches of the main-thread passes', async () => {
    for (const settings of SETTINGS) {
        const expected = await quantizeHere(settings);
        const image = patternImage();
        const posted: QuantizeJobResponse[] = [];
        await runQuantizeJob(
            {
                id: 1,
                width: image.width,
                height: image.height,
                pixels: image.data.buffer as ArrayBuffer,
                settings,
                backend: 'js',
                swatches: true,
            },
            {
                post: (response) => posted.push(response),
                loadWasm: async () => null,
                retireWasm: () => {},
            }
        );
        const result = posted.at(-1);
        assert.equal(result?.type, 'result', settings.algorithm);
        if (result?.type !== 'result') return;
        assert.deepEqual(new Uint8ClampedArray(result.pixels), expected.pixels);
        assert.deepEqual(result.gap, expected.gap);
        assert.deepEqual(result.swatches, expected.swatches);
        const phases = posted.flatMap((r) => (r.type === 'phase' ? [r.phase] : []));
        assert.deepEqual(phases, ['algorithm-done', 'post-done', 'swatches']);
    }
});

test('the worker job reports a WebAssembly fallback and runs in JavaScript', async () => {
    const image = patternImage();
    const posted: QuantizeJobResponse[] = [];
    await runQuantizeJob(
        {
            id: 7,
            width: image.width,
            height: image.height,
            pixels: image.data.buffer as ArrayBuffer,
            settings: SETTINGS[0],
            backend: 'wasm',
            swatches: false,
        },
        {
            post: (response) => posted.push(response),
            loadWasm: async () => {
                throw new Error('HTTP 404');
            },
            retireWasm: () => assert.fail('a load failure does not retire kernels'),
        }
    );
    assert.deepEqual(posted[0], {
        id: 7,
        type: 'wasm-fallback',
        reason: 'HTTP 404',
        retired: false,
    });
    const result = posted.at(-1);
    assert.equal(result?.type, 'result');
    if (result?.type === 'result') {
        assert.deepEqual(
            new Uint8ClampedArray(result.pixels),
            (await quantizeHere(SETTINGS[0])).pixels
        );
        assert.equal(result.swatches, null);
    }
});

test('the runner quantizes in the worker with ordered callbacks and keeps the worker', async () => {
    InProcessWorker.instances = [];
    const { quantizer } = runner(() => new InProcessWorker());
    const events: string[] = [];
    const settings = SETTINGS[0];
    const result = await quantizer.run(
        options(settings, {
            onAlgorithmProgress: () => {
                if (events.at(-1) !== 'algorithm') events.push('algorithm');
            },
            onAlgorithmDone: async () => {
                await new Promise((resolve) => setTimeout(resolve, 5));
                events.push('algorithm-done');
            },
            onPostProgress: () => {
                if (events.at(-1) !== 'post') events.push('post');
            },
            onPostDone: () => {
                events.push('post-done');
            },
            onSwatchesStart: () => {
                events.push('swatches');
            },
        })
    );
    const expected = await quantizeHere(settings);
    assert.ok(result);
    assert.deepEqual(result.pixels, expected.pixels);
    assert.deepEqual(result.swatches, expected.swatches);
    // The slow onAlgorithmDone finishes before any later callback runs.
    assert.deepEqual(
        events.filter((e) => e !== 'algorithm' && e !== 'post'),
        ['algorithm-done', 'post-done', 'swatches']
    );
    assert.ok(events.indexOf('algorithm-done') < events.indexOf('post-done'));

    // A second run reuses the same worker.
    await quantizer.run(options(SETTINGS[1]));
    assert.equal(InProcessWorker.instances.length, 1);
    assert.equal(InProcessWorker.instances[0].terminated, false);
    quantizer.dispose();
    assert.equal(InProcessWorker.instances[0].terminated, true);
});

test('a run that stops being current, or is superseded, resolves null and ends its worker', async () => {
    InProcessWorker.instances = [];
    const { quantizer } = runner(() => new InProcessWorker());
    let current = true;
    const stopped = quantizer.run(
        options(SETTINGS[0], {
            isCurrent: () => current,
            onAlgorithmProgress: () => {
                current = false;
            },
        })
    );
    assert.equal(await stopped, null);
    assert.equal(InProcessWorker.instances[0].terminated, true);

    const first = quantizer.run(options(SETTINGS[0]));
    const second = quantizer.run(options(SETTINGS[1]));
    assert.equal(await first, null);
    const result = await second;
    assert.ok(result);
    assert.deepEqual(result.pixels, (await quantizeHere(SETTINGS[1])).pixels);
    quantizer.dispose();
});

test('the runner falls back to the main thread when the worker crashes or cannot start', async () => {
    const crashing = () => {
        const worker = new InProcessWorker();
        worker.postMessage = () => {
            setTimeout(
                () => worker.onerror?.({ message: 'boom', preventDefault() {} } as ErrorEvent),
                0
            );
        };
        return worker;
    };
    const warn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => warnings.push(args);
    try {
        for (const create of [
            crashing,
            () => {
                throw new Error('SecurityError');
            },
        ]) {
            const { quantizer } = runner(create);
            let reads = 0;
            const result = await quantizer.run(
                options(SETTINGS[2], {
                    readPixels: () => {
                        reads += 1;
                        return patternImage();
                    },
                })
            );
            const expected = await quantizeHere(SETTINGS[2]);
            assert.ok(result);
            assert.deepEqual(result.pixels, expected.pixels);
            assert.deepEqual(result.swatches, expected.swatches);
            assert.deepEqual(result.gap, expected.gap);
            assert.ok(reads >= 1);
        }
    } finally {
        console.warn = warn;
    }
    assert.equal(warnings.length, 2);
});

test('a worker out of memory fails the run instead of repeating it on the main thread', async () => {
    const { quantizer } = runner(() => {
        const worker = new InProcessWorker();
        worker.postMessage = () => {
            setTimeout(
                () =>
                    worker.onerror?.({
                        message: 'Uncaught RangeError: Array buffer allocation failed',
                        preventDefault() {},
                    } as ErrorEvent),
                0
            );
        };
        return worker;
    });
    let reads = 0;
    await assert.rejects(
        quantizer.run(
            options(SETTINGS[2], {
                readPixels: () => {
                    reads += 1;
                    return patternImage();
                },
            })
        ),
        /allocation failed/
    );
    // The pixels were read once, for the worker, and not again for the main thread.
    assert.equal(reads, 1);
    quantizer.dispose();
});

test('a progress callback that throws fails the run', async () => {
    const { quantizer } = runner(() => new InProcessWorker());
    await assert.rejects(
        quantizer.run(
            options(
                { algorithm: 'kmeans', weight: 8, target: { kind: 'auto', finalColors: 4 } },
                {
                    onAlgorithmProgress: () => {
                        throw new Error('progress callback failed');
                    },
                }
            )
        ),
        { message: 'progress callback failed' }
    );
    quantizer.dispose();
});
