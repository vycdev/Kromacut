/**
 * The fast way to rebuild a run of saved history steps of a large image: each step is made from
 * the pixels of the one before it, still in memory, while workers encode the steps already made.
 * It only does what is certain to match a rebuild through each step's PNG, and stops at the first
 * step it leaves to that.
 */
import { pixelChecksum, type pendingStep } from '../lib/historySteps';
import { loadImageCanvas } from '../lib/imageCanvas';
import { runPixelJob, transferablePixels } from '../lib/workerClient';
import { yieldToEventLoop } from '../lib/yield';
import type { HistoryImageRequest, HistoryImageResponse } from '../types/imageEditing';
import { pixelsToCanvas, readCanvasPixels } from './canvasTools';
import { hasPartialAlpha, replayStepPixels, type ReplaySession } from './historyReplay';

/** A rebuilt step: the image for history and the checksum of its pixels. */
interface RebuiltStep {
    image: Blob;
    checksum: string;
}

/** Smaller images rebuild quickly without starting workers. */
const MIN_PIXELS = 1_000_000;
const MAX_ENCODERS = 4;
/** Pixels waiting for their PNG, in bytes: four 11-megapixel images, or three of 16. */
const MAX_ENCODING_BYTES = 210e6;

/**
 * Firefox keeps every image the page decoded ready for a while, so after a rebuild through each
 * step's PNG, going back further is quicker than after one in memory. Timing a decode cannot tell:
 * other browsers keep the last ones too.
 */
const keepsDecodedImages = () => CSS.supports('-moz-appearance', 'none');

function release(canvas: HTMLCanvasElement) {
    canvas.width = canvas.height = 1;
}

/** The history image of these pixels, made in a worker that ends with it; takes the buffer. */
function finishInWorker(pixels: Uint8ClampedArray, width: number, height: number) {
    return runPixelJob<HistoryImageRequest, HistoryImageResponse, RebuiltStep>(pixels, {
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
    });
}

async function decode(image: Blob): Promise<HTMLCanvasElement> {
    const url = URL.createObjectURL(image);
    const canvas = await loadImageCanvas(url).finally(() => URL.revokeObjectURL(url));
    if (!canvas) throw new Error('Cannot decode history image');
    return canvas;
}

function checksumOf(canvas: HTMLCanvasElement) {
    const { width, height } = canvas;
    return pixelChecksum({ data: readCanvasPixels(canvas), width, height });
}

/**
 * Rebuilds the first of `steps`, in order, from `source`. `sourceImage` is the image `source` was
 * decoded from. Returns what it rebuilt: fewer steps than asked, or none, in Firefox or when the
 * image is small, has half-transparent pixels (a PNG round trip can change those), or something
 * failed. Nothing it started is still running when it returns. The caller keeps `source`.
 */
export async function rebuildInMemory(
    source: HTMLCanvasElement,
    sourceImage: Blob | undefined,
    steps: readonly ReturnType<typeof pendingStep>[],
    session: ReplaySession,
    onStep: () => void
): Promise<RebuiltStep[]> {
    const sourceBytes = source.width * source.height * 4;
    if (keepsDecodedImages() || sourceBytes < MIN_PIXELS * 4) return [];
    if (hasPartialAlpha(readCanvasPixels(source))) return [];
    const encoders = Math.min(
        MAX_ENCODERS,
        (navigator.hardwareConcurrency || 2) - 1,
        Math.floor(MAX_ENCODING_BYTES / sourceBytes)
    );
    const made: Promise<RebuiltStep>[] = [];
    const add = (step: Promise<RebuiltStep>) => {
        made.push(step);
        // A failure is seen when the step is collected.
        step.then(onStep, () => {});
        return step;
    };
    let canvas = source;
    const moveTo = (next: HTMLCanvasElement) => {
        if (canvas !== source) release(canvas);
        canvas = next;
    };
    try {
        for (const [index, waiting] of steps.entries()) {
            if (!waiting) break;
            // At most this many are encoded at once, so memory stays bounded.
            await made[index - Math.max(1, encoders)];
            // Lets the page paint between steps; a hidden one paints nothing and has slow timers.
            if (!document.hidden) await yieldToEventLoop();
            const { step } = waiting;
            if (step.kind === 'patch' && step.mark) {
                // Marking changes no pixels, so its image is the one before it.
                const previous = index
                    ? await made[index - 1]
                    : sourceImage && { image: sourceImage, checksum: await checksumOf(canvas) };
                if (previous?.checksum === waiting.checksum) {
                    void add(Promise.resolve(previous));
                    continue;
                }
            }
            const result = await replayStepPixels(canvas, step, session);
            if (result instanceof Blob) {
                moveTo(await decode(result));
                const checksum = await checksumOf(canvas);
                await add(Promise.resolve({ image: result, checksum }));
                continue;
            }
            const { data, width, height } = result;
            if (data.byteLength > sourceBytes * 2 || hasPartialAlpha(data)) break;
            moveTo(pixelsToCanvas(transferablePixels(data), width, height));
            void add(finishInWorker(data, width, height));
        }
    } catch {
        // The steps from here on are rebuilt one at a time, which reports what is wrong.
    }
    const rebuilt: RebuiltStep[] = [];
    try {
        for (const step of made) rebuilt.push(await step);
    } catch {
        // As above. The steps after it were made from it, so they are left out too.
        await Promise.allSettled(made);
    }
    if (canvas !== source) release(canvas);
    return rebuilt;
}
