/**
 * Rebuilds one saved history step from the image before it, running the same code path the
 * edit ran: the image worker for adjustments, thresholds and filament colors, the pixel
 * workers for dedither, cleanup and shape edges, and the shared functions for the rest.
 */
import { isAllDefault } from '../lib/applyAdjustments';
import { mergeColor, mergeColors } from '../lib/colorMerge';
import { decodeImage } from '../lib/decodeImage';
import { cropPixels, pastePixels, type StepDescriptor } from '../lib/historySteps';
import { createImageEditingClient } from '../lib/imageEditingClient';
import { createQuantizeRunner } from '../lib/quantizeClient';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { resampleImage } from '../lib/resample';
import { turnPixels } from '../lib/turnImage';
import { runPixelJob, type PixelJob } from '../lib/workerClient';
import { yieldToEventLoop } from '../lib/yield';
import { canvasToPngBlob, pixelsToCanvas, readCanvasPixels } from './canvasTools';
import { colorCleanupJob } from './useColorCleanupWorker';
import { deditherJob } from './useDeditherWorker';
import { quantizeRunnerDeps } from './useQuantize';
import { shapeEdgesJob } from './useShapeEdgesWorker';

type ReplayClient = ReturnType<typeof createImageEditingClient>;

interface ReplaySession {
    client: ReplayClient;
    signal: AbortSignal;
    /** Started by the first quantize step the session replays. */
    quantizer?: ReturnType<typeof createQuantizeRunner>;
}

export function createReplaySession(signal: AbortSignal): ReplaySession & { dispose(): void } {
    const client = createImageEditingClient();
    const session: ReplaySession & { dispose(): void } = {
        client,
        signal,
        dispose: () => {
            client.dispose();
            session.quantizer?.dispose();
        },
    };
    return session;
}

/** Pixels of an encoded image as an <img> decodes them, as the edits read them. */
async function blobImageData(blob: Blob): Promise<ImageData> {
    const url = URL.createObjectURL(blob);
    try {
        const image = await decodeImage(url);
        if (!image) throw new Error('Cannot decode history image');
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        try {
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
        } finally {
            // Replays run back to back; release each full-size canvas at once.
            canvas.width = canvas.height = 1;
        }
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** The image as quantize and resize read it: drawn unsmoothed, encoded and decoded again. */
async function exportedImageData(source: HTMLCanvasElement): Promise<ImageData> {
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.imageSmoothingEnabled = false;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(source, 0, 0, source.width, source.height);
    const blob = await canvasToPngBlob(copy);
    copy.width = copy.height = 1;
    if (!blob) throw new Error('Cannot encode history image');
    return blobImageData(blob);
}

async function encode(data: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
    const buffer = new Uint8ClampedArray(data).buffer;
    const canvas = pixelsToCanvas(buffer, width, height);
    try {
        const blob = await canvasToPngBlob(canvas);
        if (!blob) throw new Error('Cannot encode history image');
        return blob;
    } finally {
        canvas.width = canvas.height = 1;
    }
}

async function render(
    session: ReplaySession,
    source: HTMLCanvasElement | Blob,
    edit: Parameters<ReplayClient['render']>[1]
): Promise<Blob> {
    const result = await session.client.render(source, edit, 'png', session.signal);
    if (!(result instanceof Blob)) {
        if (result instanceof HTMLCanvasElement) result.width = result.height = 1;
        else result.close();
        throw new Error('Invalid image render result');
    }
    return result;
}

/** The image an edit with live adjustments read: rendered when any is set, else a copy. */
function adjusted(
    session: ReplaySession,
    source: HTMLCanvasElement,
    adjustments: Record<string, number>
): Promise<HTMLCanvasElement | Blob> {
    if (!isAllDefault(adjustments)) return render(session, source, { adjustments });
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(source, 0, 0);
    return Promise.resolve(copy);
}

async function runJob<Request, Response extends { id: number }, Result>(
    session: ReplaySession,
    pixels: Uint8ClampedArray,
    job: PixelJob<Request, Response, Result>
): Promise<Result> {
    return runPixelJob(pixels, job, session.signal);
}

/** Builds the step made from `previous` and returns it as a PNG. */
export async function replayHistoryStep(
    previous: HTMLCanvasElement,
    step: StepDescriptor,
    session: ReplaySession
): Promise<Blob> {
    const { width, height } = previous;
    if (step.kind === 'patch') {
        const patch = await blobImageData(step.image);
        const target = { data: readCanvasPixels(previous), width, height };
        pastePixels(target, patch, step.x, step.y);
        return encode(target.data, width, height);
    }
    const { op } = step;
    switch (op.type) {
        case 'quantize': {
            session.quantizer ??= createQuantizeRunner(quantizeRunnerDeps);
            const result = await session.quantizer.run({
                readPixels: () => exportedImageData(previous),
                settings: op,
                wasm: getWasmEnabled(),
                swatches: false,
                signal: session.signal,
            });
            session.signal.throwIfAborted();
            if (!result) throw new Error('History replay was cancelled');
            return encode(result.pixels, result.width, result.height);
        }
        case 'resize': {
            const data = await exportedImageData(previous);
            const pixels = await resampleImage(data, op.width, op.height, op.mode, {
                yieldNow: yieldToEventLoop,
            });
            return encode(pixels, op.width, op.height);
        }
        case 'crop': {
            const region = cropPixels(
                { data: readCanvasPixels(previous), width, height },
                op.x,
                op.y,
                op.width,
                op.height
            );
            return encode(region.data, region.width, region.height);
        }
        case 'rotateLeft':
        case 'rotateRight':
        case 'flipHorizontal':
        case 'flipVertical': {
            const turned = turnPixels({ data: readCanvasPixels(previous), width, height }, op.type);
            return encode(turned.data, turned.width, turned.height);
        }
        case 'adjust':
            return render(session, previous, { adjustments: op.adjustments });
        case 'threshold': {
            const source = await adjusted(session, previous, op.adjustments);
            try {
                return await render(session, source, {
                    adjustments: {},
                    thresholds: { boundaries: op.boundaries, colors: op.colors },
                });
            } finally {
                if (source instanceof HTMLCanvasElement) source.width = source.height = 1;
            }
        }
        case 'dedither': {
            const data = await blobImageData(
                await render(session, previous, { adjustments: op.adjustments })
            );
            const pixels = await runJob(
                session,
                data.data,
                deditherJob(data.width, data.height, { weight: op.weight, passes: op.passes })
            );
            return encode(pixels, data.width, data.height);
        }
        case 'narrowMerge': {
            const result = await session.client.narrowMerge(
                previous,
                { adjustments: op.adjustments },
                { printWidthMm: op.printWidthMm, lineWidthMm: op.lineWidthMm, rule: op.rule },
                session.signal
            );
            if (!result.image) throw new Error('The narrow-region merge changed nothing');
            return result.image;
        }
        case 'remapColor': {
            const data = readCanvasPixels(previous);
            mergeColor(data, op.from, op.to);
            return encode(data, width, height);
        }
        case 'mergeColors': {
            const data = readCanvasPixels(previous);
            mergeColors(data, op.from, op.to);
            return encode(data, width, height);
        }
        case 'replaceColors':
            return render(session, previous, { adjustments: {}, replacements: op.replacements });
        case 'cleanEdges': {
            const result = await runJob(
                session,
                readCanvasPixels(previous),
                colorCleanupJob({ kind: 'cleanEdges', width, height })
            );
            return encode(new Uint8ClampedArray(result.pixels), width, height);
        }
        case 'mergeSmallColors': {
            const result = await runJob(
                session,
                readCanvasPixels(previous),
                colorCleanupJob({
                    kind: 'mergeSmallColors',
                    width,
                    height,
                    options: {
                        thresholdPercent: op.thresholdPercent,
                        keepThinLines: op.keepThinLines,
                    },
                })
            );
            return encode(new Uint8ClampedArray(result.pixels), width, height);
        }
        case 'border': {
            const options = {
                width: op.width,
                position: op.position,
                corners: op.corners,
                holes: op.holes,
                color: op.color,
            };
            const result = await runJob(
                session,
                readCanvasPixels(previous),
                shapeEdgesJob({ kind: 'border', width, height, options })
            );
            return encode(new Uint8ClampedArray(result.pixels), result.width, result.height);
        }
        case 'roundEdges': {
            const options = {
                radius: op.radius,
                fillInner: op.fillInner,
                holes: op.holes,
                protectThin: op.protectThin,
            };
            const result = await runJob(
                session,
                readCanvasPixels(previous),
                shapeEdgesJob({ kind: 'roundEdges', width, height, options })
            );
            return encode(new Uint8ClampedArray(result.pixels), result.width, result.height);
        }
    }
}
