/**
 * Rebuilds a run of saved history steps. Each step is made from the pixels of the one before it,
 * kept in memory, while workers turn finished steps into PNGs beside it. So a run costs one
 * decode, and each step one encode, however long the run is.
 */
import { pixelChecksum, type StepDescriptor } from '../lib/historySteps';
import { loadImageCanvas } from '../lib/imageCanvas';
import { runPixelJob, transferablePixels, type PixelJob } from '../lib/workerClient';
import { yieldToEventLoop } from '../lib/yield';
import type { HistoryImageRequest, HistoryImageResponse } from '../types/historyImage';
import { canvasToPngBlob, pixelsToCanvas, readCanvasPixels } from './canvasTools';
import {
    hasPartialAlpha,
    replayHistoryStep,
    type ReplaySession,
    type StepPixels,
} from './historyReplay';

/** A rebuilt step: the image for history and the checksum of its pixels. */
export interface RebuiltStep {
    image: Blob;
    checksum: string;
}

/** A saved step to rebuild, with the checksum it was saved with. */
export interface WaitingStep {
    step: StepDescriptor;
    checksum: string;
}

/** The image the first step is made from; read only when a step needs it. */
export interface RebuildSource {
    load: () => Promise<HTMLCanvasElement | null>;
    checksum: () => Promise<string>;
    /** Its encoded image, when history has it. */
    image: Blob | undefined;
}

/** Up to this many pixels an image is encoded on the page: a worker takes longer to start. */
const PAGE_ENCODE_PIXELS = 512 * 512;
const MAX_ENCODERS = 4;
/** Pixels being encoded at one time, in bytes: four 11-megapixel images, or three of 16. */
const MAX_ENCODING_BYTES = 210e6;

function release(canvas: HTMLCanvasElement) {
    canvas.width = canvas.height = 1;
}

async function decode(image: Blob): Promise<HTMLCanvasElement> {
    const url = URL.createObjectURL(image);
    try {
        const canvas = await loadImageCanvas(url);
        if (!canvas) throw new Error('Cannot decode history image');
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

function canvasChecksum(canvas: HTMLCanvasElement): Promise<string> {
    const { width, height } = canvas;
    return pixelChecksum({ data: readCanvasPixels(canvas), width, height });
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
    const image = await canvasToPngBlob(canvas);
    if (!image) throw new Error('Cannot encode history image');
    return image;
}

let pngKeepsAlpha: Promise<boolean> | undefined;

/**
 * Whether half-transparent pixels read from a canvas are the same after a PNG round trip, checked
 * once with every value at every alpha. Firefox rounds them differently.
 */
function checkPngKeepsAlpha(): Promise<boolean> {
    return (pngKeepsAlpha ??= (async () => {
        const pixels = new Uint8ClampedArray(256 * 256 * 4);
        for (let i = 0; i < pixels.length; i += 4) {
            const value = (i >> 2) & 255;
            pixels[i] = value;
            pixels[i + 1] = 255 - value;
            pixels[i + 2] = value ^ 85;
            pixels[i + 3] = i >> 10;
        }
        const canvas = pixelsToCanvas(pixels.buffer, 256, 256);
        try {
            const decoded = await decode(await encode(canvas));
            const [before, after] = await Promise.all([
                canvasChecksum(canvas),
                canvasChecksum(decoded),
            ]);
            release(decoded);
            return before === after;
        } catch {
            return false;
        } finally {
            release(canvas);
        }
    })());
}

/** Whether these pixels read the same once they went through a PNG, as history images do. */
async function survivesPng(pixels: Uint8ClampedArray): Promise<boolean> {
    return !hasPartialAlpha(pixels) || checkPngKeepsAlpha();
}

function historyImageJob(
    width: number,
    height: number
): PixelJob<HistoryImageRequest, HistoryImageResponse, RebuiltStep> {
    return {
        createWorker: () =>
            new Worker(new URL('../workers/historyImage.worker.ts', import.meta.url), {
                type: 'module',
            }),
        workerLabel: 'History image worker',
        buildRequest: (id, buffer) => ({ id, buffer, width, height }),
        onMessage: (response) => {
            if ('error' in response) throw new Error(response.error);
            return { image: response.image, checksum: response.checksum };
        },
    };
}

function toCanvas({ data, width, height }: StepPixels): HTMLCanvasElement {
    return pixelsToCanvas(transferablePixels(data), width, height);
}

/** The history image of `pixels`, whose buffer a worker may take. */
async function finishPixels(pixels: StepPixels, signal: AbortSignal): Promise<RebuiltStep> {
    const { data, width, height } = pixels;
    if (
        width * height > PAGE_ENCODE_PIXELS &&
        typeof Worker !== 'undefined' &&
        typeof OffscreenCanvas !== 'undefined' &&
        'convertToBlob' in OffscreenCanvas.prototype
    ) {
        return runPixelJob(data, historyImageJob(width, height), signal);
    }
    const canvas = toCanvas(pixels);
    try {
        const [image, checksum] = await Promise.all([encode(canvas), canvasChecksum(canvas)]);
        return { image, checksum };
    } finally {
        release(canvas);
    }
}

function encoderLimit(bytes: number): number {
    const cores = navigator.hardwareConcurrency || 2;
    return Math.max(
        1,
        Math.min(MAX_ENCODERS, cores - 1, Math.floor(MAX_ENCODING_BYTES / Math.max(1, bytes)))
    );
}

/**
 * Rebuilds `steps` in order, starting from `source`. Returns the rebuilt steps up to the first
 * that failed, and the error that stopped it.
 *
 * `oneByOne` puts every step through its PNG before the next is made, as single edits do. It uses
 * the least memory and no encoding workers, for steps the fast way could not rebuild.
 */
export async function rebuildHistorySteps(
    source: RebuildSource,
    steps: readonly (WaitingStep | undefined)[],
    session: ReplaySession,
    { oneByOne, onStep }: { oneByOne: boolean; onStep: () => void }
): Promise<{ rebuilt: RebuiltStep[]; error?: unknown }> {
    const encoders = new AbortController();
    const encoding = new Set<Promise<void>>();
    const finished: Promise<RebuiltStep>[] = [];
    /** The pixels of the step before the next one. */
    let canvas: HTMLCanvasElement | null = null;
    let encodingFailed = false;
    let error: unknown;

    const add = (step: Promise<RebuiltStep>) => {
        finished.push(step);
        const settled: Promise<void> = step
            .then(onStep, () => {
                encodingFailed = true;
            })
            .finally(() => encoding.delete(settled));
        encoding.add(settled);
    };
    /** Whether the step only marked an area: its image is then the one before it. */
    const addMark = async ({ step, checksum }: WaitingStep, index: number) => {
        if (step.kind !== 'patch' || !step.mark) return false;
        const previous = index
            ? await finished[index - 1]
            : { image: source.image, checksum: await source.checksum() };
        const { image } = previous;
        if (!image || previous.checksum !== checksum) return false;
        add(Promise.resolve({ image, checksum }));
        return true;
    };

    try {
        for (const [index, waiting] of steps.entries()) {
            if (encodingFailed) break;
            if (!waiting) throw new Error('History step unavailable');
            if (await addMark(waiting, index)) continue;
            canvas ??= await source.load();
            if (!canvas) throw new Error('Cannot decode history image');
            let result = await replayHistoryStep(canvas, waiting.step, session);
            release(canvas);
            if (!(result instanceof Blob) && (oneByOne || !(await survivesPng(result.data)))) {
                const pixels = toCanvas(result);
                result = await encode(pixels).finally(() => release(pixels));
            }
            if (result instanceof Blob) {
                const image = result;
                canvas = await decode(image);
                const checksum = await canvasChecksum(canvas);
                add(Promise.resolve({ image, checksum }));
                continue;
            }
            if (index < steps.length - 1) canvas = toCanvas(result);
            const limit = encoderLimit(result.data.byteLength);
            while (encoding.size >= limit) await Promise.race(encoding);
            add(finishPixels(result, encoders.signal));
            // Lets the page paint between steps; a hidden one paints nothing and has slow timers.
            if (!document.hidden) await yieldToEventLoop();
        }
    } catch (reason) {
        error = reason;
    } finally {
        if (canvas) release(canvas);
    }

    const rebuilt: RebuiltStep[] = [];
    try {
        for (const step of finished) rebuilt.push(await step);
    } catch (reason) {
        // The steps after it were made from it, so they go too.
        error = reason;
        encoders.abort(reason);
    }
    return { rebuilt, error };
}
