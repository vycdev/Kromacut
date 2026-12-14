import { renderImageEdit } from '../lib/renderImageEdit';
import { computeNozzlePreview, sampleNozzleSource } from '../lib/nozzlePreview';
import type { ImageEditRequest, ImageEditResponse } from '../types/imageEditing';

type Request<Kind extends ImageEditRequest['kind']> = Extract<ImageEditRequest, { kind: Kind }>;

const active = new Map<number, AbortController>();
const send = (response: ImageEditResponse, transfer: Transferable[] = []) =>
    self.postMessage(response, { transfer });

self.addEventListener('message', ({ data }: MessageEvent<ImageEditRequest>) => {
    if (data.kind === 'cancel') {
        active.get(data.id)?.abort();
        return;
    }
    const controller = new AbortController();
    active.set(data.id, controller);
    const work =
        data.kind === 'render'
            ? render(data, controller.signal)
            : data.kind === 'nozzle-source'
              ? nozzleSource(data, controller.signal)
              : nozzlePreview(data, controller.signal);
    void work.finally(() => active.delete(data.id));
});

function canvasSupported(): boolean {
    return typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('2d');
}

function sendError(id: number, error: unknown, signal: AbortSignal) {
    if (signal.aborted) return;
    send({ id, kind: 'error', message: error instanceof Error ? error.message : String(error) });
}

async function render(request: Request<'render'>, signal: AbortSignal) {
    const { id, output, snapshot } = request;
    try {
        if (
            !canvasSupported() ||
            (output === 'preview' && !OffscreenCanvas.prototype.transferToImageBitmap) ||
            (output === 'png' && !OffscreenCanvas.prototype.convertToBlob)
        ) {
            send({ id, kind: 'unsupported' });
            return;
        }
        const canvas = await renderImageEdit(
            snapshot.bitmap,
            snapshot,
            (w, h) => new OffscreenCanvas(w, h),
            signal
        );
        if (output === 'png') {
            const image = await canvas.convertToBlob({ type: 'image/png' });
            if (!signal.aborted) send({ id, kind: 'result', image });
        } else if (!signal.aborted) {
            const image = canvas.transferToImageBitmap();
            send({ id, kind: 'result', image }, [image]);
        }
    } catch (error) {
        sendError(id, error, signal);
    } finally {
        snapshot.bitmap.close();
    }
}

/** Renders the adjusted image, then crops and samples it without a full-frame readback. */
async function nozzleSource(request: Request<'nozzle-source'>, signal: AbortSignal) {
    const { id, snapshot, maxSide } = request;
    let canvas: OffscreenCanvas | undefined;
    try {
        if (!canvasSupported()) {
            send({ id, kind: 'unsupported' });
            return;
        }
        canvas = await renderImageEdit(
            snapshot.bitmap,
            snapshot,
            (w, h) => new OffscreenCanvas(w, h),
            signal
        );
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Cannot read the image for the nozzle preview');
        const source = await sampleNozzleSource(
            (x, y, w, h) => ctx.getImageData(x, y, w, h).data,
            canvas.width,
            canvas.height,
            maxSide,
            signal
        );
        if (!signal.aborted) send({ id, kind: 'nozzle-source', source }, [source.data.buffer]);
    } catch (error) {
        sendError(id, error, signal);
    } finally {
        if (canvas) canvas.width = canvas.height = 1;
        snapshot.bitmap.close();
    }
}

async function nozzlePreview(request: Request<'nozzle-preview'>, signal: AbortSignal) {
    const { id, source, printWidthMm, lineWidthMm } = request;
    try {
        const preview = await computeNozzlePreview({ source, printWidthMm, lineWidthMm }, signal);
        if (!signal.aborted) {
            send({ id, kind: 'nozzle-preview', preview }, [
                preview.appearance.buffer,
                preview.narrow.buffer,
            ]);
        }
    } catch (error) {
        sendError(id, error, signal);
    }
}
