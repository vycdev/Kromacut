/**
 * Web Worker that turns one rebuilt undo step's pixels into the PNG history keeps, and its
 * checksum. Both see the pixels as a canvas holds them, as they do for an edit.
 */
import { pixelChecksum } from '../lib/historySteps.ts';
import type { HistoryImageRequest, HistoryImageResponse } from '../types/historyImage.ts';

self.onmessage = async ({ data }: MessageEvent<HistoryImageRequest>) => {
    const { id, buffer, width, height } = data;
    const send = (response: HistoryImageResponse) => self.postMessage(response);
    try {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.putImageData(new ImageData(new Uint8ClampedArray(buffer), width, height), 0, 0);
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const checksum = await pixelChecksum({ data: pixels, width, height });
        const image = await canvas.convertToBlob({ type: 'image/png' });
        send({ id, image, checksum });
    } catch (error) {
        send({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
