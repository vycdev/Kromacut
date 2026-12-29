/** Web Worker that makes one rebuilt history step's PNG, the way a canvas does, and checksum. */
import { pixelChecksum } from '../lib/historySteps.ts';
import type { HistoryImageRequest, HistoryImageResponse } from '../types/imageEditing.ts';

self.onmessage = async ({ data }: MessageEvent<HistoryImageRequest>) => {
    const { id, buffer, width, height } = data;
    const send = (response: HistoryImageResponse) => self.postMessage(response);
    try {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        const pixels = new ImageData(new Uint8ClampedArray(buffer), width, height);
        ctx.putImageData(pixels, 0, 0);
        const checksum = await pixelChecksum(pixels);
        send({ id, image: await canvas.convertToBlob({ type: 'image/png' }), checksum });
    } catch (error) {
        send({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
