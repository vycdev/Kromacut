/** Web Worker that makes one rebuilt history step's PNG, the way a canvas does, and checksum. */
import { pixelChecksum } from '../lib/historySteps.ts';
import type { HistoryImageRequest, HistoryImageResponse } from '../types/imageEditing.ts';

/** Rows read back at a time, so the check needs little memory. */
const CHECKED_ROWS = 256;

/** Whether the canvas still shows these pixels. It drops the color of fully transparent ones. */
function shows(ctx: OffscreenCanvasRenderingContext2D, { data, width, height }: ImageData) {
    const expected = new Uint32Array(data.buffer);
    for (let y = 0; y < height; y += CHECKED_ROWS) {
        const rows = Math.min(CHECKED_ROWS, height - y);
        const actual = new Uint32Array(ctx.getImageData(0, y, width, rows).data.buffer);
        const start = y * width;
        for (let i = 0; i < actual.length; i++) {
            const pixel = expected[start + i];
            if (actual[i] !== pixel && (actual[i] | pixel) >>> 24) return false;
        }
    }
    return true;
}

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
        const image = await canvas.convertToBlob({ type: 'image/png' });
        // A canvas can go blank without an error. Checked last, so that the PNG was made before
        // that; on an error the step is rebuilt on the page.
        if (!shows(ctx, pixels)) throw new Error('History image canvas lost its pixels');
        send({ id, image, checksum });
    } catch (error) {
        send({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
