import { decodeImage } from './decodeImage.ts';
import { renderImageEdit } from './renderImageEdit.ts';
import { computeNozzlePreview, sampleNozzleSource } from './nozzlePreview.ts';
import { assertNarrowMergeSize, mergeNarrowRegionsForPrint } from './narrowRegionMerge.ts';
import type {
    ImageEditRequest,
    ImageEditResponse,
    ImageEditSnapshot,
    NarrowMergeRule,
    NarrowMergeSettings,
    NozzlePreviewResult,
    NozzleSourceImage,
} from '../types/imageEditing.ts';

type RenderOutput = Extract<ImageEditRequest, { kind: 'render' }>['output'];
type WorkerResult = ImageBitmap | Blob | null;
type EditSettings = Omit<ImageEditSnapshot, 'bitmap'>;

function makeCanvas(w: number, h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
}

/** A main-thread copy, so later touch-up strokes cannot alter work that yields. */
function snapshotCanvas(source: HTMLCanvasElement) {
    const snapshot = makeCanvas(source.width, source.height);
    const ctx = snapshot.getContext('2d');
    if (!ctx) throw new Error('Cannot capture image edits');
    ctx.drawImage(source, 0, 0);
    return snapshot;
}

/** Like `snapshotCanvas`, but decodes an encoded image (a threshold capture) first. */
async function snapshotSource(source: HTMLCanvasElement | Blob, signal: AbortSignal) {
    if (!(source instanceof Blob)) return snapshotCanvas(source);
    const url = URL.createObjectURL(source);
    const image = await decodeImage(url).finally(() => URL.revokeObjectURL(url));
    signal.throwIfAborted();
    if (!image) throw new Error('Cannot decode image edits');
    const snapshot = makeCanvas(image.naturalWidth, image.naturalHeight);
    const ctx = snapshot.getContext('2d');
    if (!ctx) throw new Error('Cannot capture image edits');
    ctx.drawImage(image, 0, 0);
    return snapshot;
}

function releaseResponse(response: ImageEditResponse) {
    if (response.kind === 'result' && !(response.image instanceof Blob)) response.image.close();
}

export function createImageEditingClient() {
    let worker: Worker | undefined;
    let nextId = 0;
    // Set when the worker has no 2D OffscreenCanvas; pixel-only requests still use it.
    let canvasUnsupported = false;
    const pending = new Map<
        number,
        { resolve: (response: ImageEditResponse) => void; reject: (error: unknown) => void }
    >();

    function dispose(
        reason: unknown = new DOMException('Image rendering cancelled', 'AbortError')
    ) {
        worker?.terminate();
        worker = undefined;
        for (const request of pending.values()) request.reject(reason);
        pending.clear();
    }

    function getWorker() {
        if (worker) return worker;
        const connection = new Worker(
            new URL('../workers/imageEditing.worker.ts', import.meta.url),
            {
                type: 'module',
            }
        );
        connection.onmessage = ({ data }: MessageEvent<ImageEditResponse>) => {
            const request = pending.get(data.id);
            if (!request) {
                // A cancelled request's late result is discarded.
                releaseResponse(data);
                return;
            }
            if (data.kind === 'error') request.reject(new Error(data.message));
            else request.resolve(data);
        };
        connection.onerror = (event) => {
            if (worker === connection) dispose(new Error(event.message || 'Image worker failed'));
        };
        connection.onmessageerror = () => {
            if (worker === connection)
                dispose(new Error('Image worker response could not be read'));
        };
        worker = connection;
        return connection;
    }

    /**
     * Sends one request and waits for its response. Aborting rejects at once, tells the worker
     * to stop, and drops whatever it still sends for that id. `onPosted` runs once the message
     * (and its transferables) has left this thread.
     */
    async function post(
        build: (id: number) => ImageEditRequest,
        transfer: Transferable[],
        signal: AbortSignal,
        onPosted?: () => void
    ): Promise<ImageEditResponse> {
        signal.throwIfAborted();
        const connection = getWorker();
        const id = ++nextId;
        let abort: (() => void) | undefined;
        try {
            return await new Promise<ImageEditResponse>((resolve, reject) => {
                pending.set(id, { resolve, reject });
                abort = () => {
                    pending.delete(id);
                    reject(signal.reason);
                    const cancel: ImageEditRequest = { kind: 'cancel', id };
                    connection.postMessage(cancel);
                };
                signal.addEventListener('abort', abort, { once: true });
                connection.postMessage(build(id), transfer);
                onPosted?.();
            });
        } finally {
            pending.delete(id);
            if (abort) signal.removeEventListener('abort', abort);
        }
    }

    function canvasWorkerAvailable() {
        return (
            !canvasUnsupported &&
            typeof Worker !== 'undefined' &&
            typeof createImageBitmap === 'function' &&
            typeof OffscreenCanvas !== 'undefined'
        );
    }

    /** Runs a snapshot request in the worker; null when its 2D canvas is unavailable. */
    async function snapshotInWorker<Kind extends 'result' | 'nozzle-source' | 'narrow-merge'>(
        source: HTMLCanvasElement | Blob,
        build: (id: number, bitmap: ImageBitmap) => ImageEditRequest,
        kind: Kind,
        signal: AbortSignal
    ): Promise<Extract<ImageEditResponse, { kind: Kind }> | null> {
        if (!canvasWorkerAvailable()) return null;
        const bitmap = await createImageBitmap(source);
        let sent = false;
        try {
            signal.throwIfAborted();
            const response = await post(
                (id) => build(id, bitmap),
                [bitmap],
                signal,
                () => (sent = true)
            );
            if (response.kind === 'unsupported') {
                canvasUnsupported = true;
                return null;
            }
            if (response.kind !== kind) {
                releaseResponse(response);
                throw new Error('Unexpected image worker response');
            }
            return response as Extract<ImageEditResponse, { kind: Kind }>;
        } finally {
            if (!sent) bitmap.close();
        }
    }

    async function render(
        source: HTMLCanvasElement | Blob,
        settings: EditSettings,
        output: RenderOutput,
        signal: AbortSignal
    ): Promise<ImageBitmap | HTMLCanvasElement | Blob> {
        signal.throwIfAborted();
        const response = await snapshotInWorker(
            source,
            (id, bitmap) => ({ id, kind: 'render', snapshot: { bitmap, ...settings }, output }),
            'result',
            signal
        );
        const result: WorkerResult = response?.image ?? null;
        if (result) return result;
        signal.throwIfAborted();
        // Older WebKit can lack worker 2D surfaces. Snapshot the source before
        // yielding so later touch-up strokes cannot alter an in-progress edit.
        const snapshot = await snapshotSource(source, signal);
        try {
            const canvas = await renderImageEdit(snapshot, settings, makeCanvas, signal);
            if (output === 'preview') return canvas;
            try {
                const png = await new Promise<Blob | null>((resolve) =>
                    canvas.toBlob(resolve, 'image/png')
                );
                signal.throwIfAborted();
                if (!png) throw new Error('Cannot encode image edits');
                return png;
            } finally {
                canvas.width = canvas.height = 1;
            }
        } finally {
            snapshot.width = snapshot.height = 1;
        }
    }

    /** The adjusted image cropped to its visible pixels and sampled for the nozzle preview. */
    async function nozzleSource(
        source: HTMLCanvasElement,
        settings: EditSettings,
        maxSide: number,
        signal: AbortSignal
    ): Promise<NozzleSourceImage> {
        signal.throwIfAborted();
        const response = await snapshotInWorker(
            source,
            (id, bitmap) => ({
                id,
                kind: 'nozzle-source',
                snapshot: { bitmap, ...settings },
                maxSide,
            }),
            'nozzle-source',
            signal
        );
        if (response) return response.source;
        signal.throwIfAborted();
        const snapshot = snapshotCanvas(source);
        let canvas: HTMLCanvasElement | undefined;
        try {
            canvas = await renderImageEdit(snapshot, settings, makeCanvas, signal);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('Cannot read the image for the nozzle preview');
            return await sampleNozzleSource(
                (x, y, w, h) => ctx.getImageData(x, y, w, h).data,
                canvas.width,
                canvas.height,
                maxSide,
                signal
            );
        } finally {
            if (canvas && canvas !== snapshot) canvas.width = canvas.height = 1;
            snapshot.width = snapshot.height = 1;
        }
    }

    /** Estimates one nozzle preview. The source is copied, never transferred. */
    async function nozzlePreview(
        source: NozzleSourceImage,
        printWidthMm: number,
        lineWidthMm: number,
        mergeRule: NarrowMergeRule,
        signal: AbortSignal
    ): Promise<NozzlePreviewResult> {
        signal.throwIfAborted();
        if (typeof Worker === 'undefined') {
            return computeNozzlePreview({ source, printWidthMm, lineWidthMm, mergeRule }, signal);
        }
        const data = new Uint8ClampedArray(source.data);
        const response = await post(
            (id) => ({
                id,
                kind: 'nozzle-preview',
                source: {
                    width: source.width,
                    height: source.height,
                    cropWidth: source.cropWidth,
                    cropHeight: source.cropHeight,
                    data,
                },
                printWidthMm,
                lineWidthMm,
                mergeRule,
            }),
            [data.buffer],
            signal
        );
        if (response.kind !== 'nozzle-preview') {
            releaseResponse(response);
            throw new Error('Unexpected image worker response');
        }
        return response.preview;
    }

    /**
     * Merges narrow regions of the adjusted image at full resolution (see `mergeNarrowRegions`).
     * `image` is the merged PNG, or null when nothing changed. Throws `NARROW_MERGE_TOO_LARGE`
     * before copying any pixels when the image is over the size limit.
     */
    async function narrowMerge(
        source: HTMLCanvasElement,
        settings: EditSettings,
        merge: NarrowMergeSettings,
        signal: AbortSignal
    ): Promise<{ image: Blob | null; mergedPixelCount: number }> {
        signal.throwIfAborted();
        assertNarrowMergeSize(source.width, source.height);
        const response = await snapshotInWorker(
            source,
            (id, bitmap) => ({
                id,
                kind: 'narrow-merge',
                snapshot: { bitmap, ...settings },
                settings: merge,
            }),
            'narrow-merge',
            signal
        );
        if (response) return { image: response.image, mergedPixelCount: response.mergedPixelCount };
        signal.throwIfAborted();
        // No 2D canvas in the worker: render and read here, merge in the worker when there is one.
        const snapshot = snapshotCanvas(source);
        let canvas: HTMLCanvasElement | undefined;
        try {
            canvas = await renderImageEdit(snapshot, settings, makeCanvas, signal);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('Cannot read the image to merge narrow regions');
            const { width, height } = canvas;
            let data = ctx.getImageData(0, 0, width, height).data;
            let mergedPixelCount: number;
            if (typeof Worker === 'undefined') {
                mergedPixelCount = mergeNarrowRegionsForPrint(
                    width,
                    height,
                    data,
                    merge
                ).mergedPixelCount;
            } else {
                const pixels = data;
                const merged = await post(
                    (id) => ({
                        id,
                        kind: 'narrow-merge-pixels',
                        width,
                        height,
                        data: pixels,
                        settings: merge,
                    }),
                    [pixels.buffer],
                    signal
                );
                if (merged.kind !== 'narrow-merge-pixels') {
                    releaseResponse(merged);
                    throw new Error('Unexpected image worker response');
                }
                data = merged.data;
                mergedPixelCount = merged.mergedPixelCount;
            }
            signal.throwIfAborted();
            if (mergedPixelCount === 0) return { image: null, mergedPixelCount };
            ctx.putImageData(
                new ImageData(new Uint8ClampedArray(data.buffer), width, height),
                0,
                0
            );
            const image = await new Promise<Blob | null>((resolve) =>
                canvas!.toBlob(resolve, 'image/png')
            );
            signal.throwIfAborted();
            if (!image) throw new Error('Cannot encode the merged image');
            return { image, mergedPixelCount };
        } finally {
            if (canvas && canvas !== snapshot) canvas.width = canvas.height = 1;
            snapshot.width = snapshot.height = 1;
        }
    }

    return { render, nozzleSource, nozzlePreview, narrowMerge, dispose };
}
