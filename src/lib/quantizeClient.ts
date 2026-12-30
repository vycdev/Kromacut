/**
 * Runs the pixel passes of a quantize in the quantize worker, so a large image no longer blocks
 * the page, with the same progress callbacks as `quantizeImageData`. Without workers, or when the
 * worker cannot start or crashes, the same passes run on the main thread instead; both give the
 * same pixels.
 */
import { countImageColors } from './algorithms.ts';
import type { WasmColorPasses } from './colorPassesWasm.ts';
import type { PaletteGap } from './paletteMapping.ts';
import { quantizedSwatches, quantizeImageData, type QuantizedSwatch } from './quantizeImage.ts';
import type { QuantizeJobRequest, QuantizeJobResponse, QuantizeSettings } from './quantizeJob.ts';
import {
    createWorkerClient,
    transferablePixels,
    WorkerCrashError,
    type WorkerClient,
    type WorkerPort,
} from './workerClient.ts';
import { isOutOfMemoryError } from './failureMessage.ts';

export interface QuantizeRunOptions {
    /** The pixels to quantize. Called again for the main-thread fallback after a crash. */
    readPixels: () => ImageData | Promise<ImageData>;
    settings: QuantizeSettings;
    /** Try the WebAssembly kernels (the experimental switch). */
    wasm: boolean;
    /** Also count the result's colors into swatches. */
    swatches: boolean;
    /** Checked as the work progresses; false stops it and the run resolves null. */
    isCurrent?: () => boolean;
    /** Aborting stops the run; it then resolves null. */
    signal?: AbortSignal;
    onAlgorithmProgress?: (fraction: number) => void;
    onAlgorithmDone?: () => Promise<void> | void;
    onPostProgress?: (fraction: number) => void;
    onPostDone?: () => Promise<void> | void;
    onSwatchesStart?: () => Promise<void> | void;
    onSwatchProgress?: (fraction: number) => void;
}

export interface QuantizeRunResult {
    pixels: Uint8ClampedArray<ArrayBuffer>;
    width: number;
    height: number;
    gap: PaletteGap | null;
    /** Null when not asked for, or when counting failed (`swatchError`). */
    swatches: QuantizedSwatch[] | null;
    swatchError?: string;
}

export interface QuantizeRunnerDeps {
    /** Starts a quantize worker; undefined runs everything on the main thread. */
    createWorker?: () => WorkerPort;
    /** The main thread's kernels for the fallback, when WebAssembly is on. */
    mainThreadWasm: () => Promise<WasmColorPasses | undefined>;
    /** The passes ran in JavaScript instead of WebAssembly, for `reason`. */
    onWasmFallback: (reason: string) => void;
    /** False while the kernels cannot be downloaded: jobs then run in JavaScript at once. */
    wasmExpected: () => boolean;
    /** The worker could not load the kernels. */
    onWasmMiss: () => void;
    /** A kernel failed while running; stop using WebAssembly on the main thread too. */
    retireMainThreadWasm: (reason: string) => void;
}

/** Set once a kernel failed while running; later runs ask the worker for JavaScript only. */
let workerWasmUnavailable = false;

/**
 * So does missing the kernels this often although they were expected: the browser then keeps no
 * copy of the file for the worker, and each miss can cost seconds.
 */
const MAX_WASM_MISSES = 3;
let wasmMisses = 0;

const STOPPED = Symbol('quantize stopped');

/** A progress callback threw; the run fails with its error. */
class CallbackFailure {
    readonly error: unknown;
    constructor(error: unknown) {
        this.error = error;
    }
}

function defaultCreateWorker(): WorkerPort | undefined {
    if (typeof Worker === 'undefined') return undefined;
    return new Worker(new URL('../workers/quantize.worker.ts', import.meta.url), {
        type: 'module',
    });
}

/**
 * One quantize at a time: a new run (or `dispose`) stops the one in flight and terminates its
 * worker. A finished run keeps the worker, so the WebAssembly kernels load once.
 */
export function createQuantizeRunner(deps: QuantizeRunnerDeps) {
    let client: WorkerClient<QuantizeJobRequest, QuantizeJobResponse> | undefined;
    let active: AbortController | undefined;

    function getClient() {
        client ??= createWorkerClient<QuantizeJobRequest, QuantizeJobResponse>({
            create: () => {
                let worker: WorkerPort | undefined;
                try {
                    worker = (deps.createWorker ?? defaultCreateWorker)();
                } catch (error) {
                    throw new WorkerCrashError(
                        error instanceof Error ? error.message : String(error)
                    );
                }
                if (!worker) throw new WorkerCrashError('Workers are unavailable');
                return worker;
            },
            label: 'Quantize worker',
            lifetime: 'shared',
        });
        return client;
    }

    function stopWorker(reason: unknown) {
        client?.dispose(reason);
        client = undefined;
    }

    async function inWorker(
        options: QuantizeRunOptions,
        signal: AbortSignal,
        stop: (reason?: CallbackFailure | typeof STOPPED) => void
    ): Promise<QuantizeRunResult> {
        const image = await options.readPixels();
        signal.throwIfAborted();
        const { width, height } = image;
        const buffer = transferablePixels(image.data);
        const current = options.isCurrent ?? (() => true);
        // Callbacks run in order, one at a time, as they would around the passes on this thread.
        let chain = Promise.resolve();
        const queue = (callback: () => Promise<void> | void) => {
            chain = chain.then(async () => {
                if (signal.aborted) return;
                try {
                    await callback();
                } catch (error) {
                    stop(new CallbackFailure(error));
                }
            });
        };
        const wasm = options.wasm && !workerWasmUnavailable && deps.wasmExpected();
        const response = await getClient().request<
            Extract<QuantizeJobResponse, { type: 'result' }>
        >(
            (id) => ({
                id,
                width,
                height,
                pixels: buffer,
                settings: options.settings,
                backend: wasm ? 'wasm' : 'js',
                swatches: options.swatches,
            }),
            {
                transfer: [buffer],
                signal,
                handle: (message) => {
                    if (!current()) {
                        stop();
                        return;
                    }
                    switch (message.type) {
                        case 'progress': {
                            const report =
                                message.phase === 'algorithm'
                                    ? options.onAlgorithmProgress
                                    : message.phase === 'post'
                                      ? options.onPostProgress
                                      : options.onSwatchProgress;
                            queue(() => report?.(message.fraction));
                            return;
                        }
                        case 'phase':
                            queue(
                                message.phase === 'algorithm-done'
                                    ? () => options.onAlgorithmDone?.()
                                    : message.phase === 'post-done'
                                      ? () => options.onPostDone?.()
                                      : () => options.onSwatchesStart?.()
                            );
                            return;
                        case 'wasm-fallback':
                            if (message.retired) {
                                workerWasmUnavailable = true;
                                deps.retireMainThreadWasm(message.reason);
                            } else {
                                workerWasmUnavailable = ++wasmMisses >= MAX_WASM_MISSES;
                                deps.onWasmMiss();
                            }
                            deps.onWasmFallback(message.reason);
                            return;
                        case 'error':
                            throw new Error(message.error);
                        case 'result':
                            return message;
                    }
                },
            }
        );
        await chain;
        signal.throwIfAborted();
        return {
            pixels: new Uint8ClampedArray(response.pixels),
            width,
            height,
            gap: response.gap,
            swatches: response.swatches,
            swatchError: response.swatchError,
        };
    }

    async function onMainThread(
        options: QuantizeRunOptions,
        signal: AbortSignal
    ): Promise<QuantizeRunResult | null> {
        const current = () => !signal.aborted && (options.isCurrent?.() ?? true);
        const image = await options.readPixels();
        const askForWasm = options.wasm && deps.wasmExpected();
        const wasm = askForWasm ? await deps.mainThreadWasm() : undefined;
        if (askForWasm && !wasm) deps.onWasmMiss();
        if (!current()) return null;
        let gap: PaletteGap | null = null;
        const finished = await quantizeImageData(image, options.settings, {
            wasm,
            isCurrent: current,
            onAlgorithmProgress: options.onAlgorithmProgress,
            onAlgorithmDone: options.onAlgorithmDone,
            onPostProgress: options.onPostProgress,
            onPostDone: options.onPostDone,
            onPaletteGap: (measured) => {
                gap = measured;
            },
        });
        if (!finished || !current()) return null;
        let swatches: QuantizedSwatch[] | null = null;
        let swatchError: string | undefined;
        if (options.swatches) {
            await options.onSwatchesStart?.();
            try {
                const colors = await countImageColors(image.data, options.onSwatchProgress, {
                    wasm,
                });
                swatches = quantizedSwatches(colors, image.data.length / 4);
            } catch (error) {
                swatchError = error instanceof Error ? error.message : String(error);
            }
        }
        return {
            pixels: image.data as Uint8ClampedArray<ArrayBuffer>,
            width: image.width,
            height: image.height,
            gap,
            swatches,
            swatchError,
        };
    }

    /** Resolves null when the run was stopped: `isCurrent`, `signal`, a newer run or dispose. */
    async function run(options: QuantizeRunOptions): Promise<QuantizeRunResult | null> {
        active?.abort(STOPPED);
        const controller = new AbortController();
        active = controller;
        const { signal } = controller;
        const forward = () => controller.abort(STOPPED);
        options.signal?.addEventListener('abort', forward, { once: true });
        if (options.signal?.aborted) forward();
        let started = false;
        const onAbort = () => {
            // A stopped job is not worth finishing: end its worker.
            if (started) stopWorker(STOPPED);
        };
        signal.addEventListener('abort', onAbort, { once: true });
        try {
            if (deps.createWorker !== undefined || typeof Worker !== 'undefined') {
                try {
                    started = true;
                    return await inWorker(options, signal, (reason = STOPPED) =>
                        controller.abort(reason)
                    );
                } catch (error) {
                    if (signal.reason instanceof CallbackFailure) throw signal.reason.error;
                    if (signal.aborted) return null;
                    if (!(error instanceof WorkerCrashError)) throw error;
                    // Out of memory in the worker would only repeat on the page, freezing it.
                    if (isOutOfMemoryError(error)) throw error;
                    started = false;
                    console.warn('Quantize worker failed; quantizing on the main thread', error);
                }
            }
            return await onMainThread(options, signal);
        } finally {
            signal.removeEventListener('abort', onAbort);
            options.signal?.removeEventListener('abort', forward);
            if (active === controller) active = undefined;
        }
    }

    function dispose() {
        active?.abort(STOPPED);
        active = undefined;
        stopWorker(STOPPED);
    }

    return { run, dispose };
}
