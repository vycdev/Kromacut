import { useEffect } from 'react';
import { decodeImage } from '../lib/decodeImage';
import { firstVisiblePixel } from '../lib/touchup';
import { isWorkspaceCovered } from './shortcutContext';

// A small id per canvas snapshot, so cached results never hold on to a full-size canvas.
const canvasSnapshotIds = new WeakMap<HTMLCanvasElement, number>();
let nextCanvasSnapshotId = 1;

export function canvasSnapshotId(canvas: HTMLCanvasElement | null): number {
    if (!canvas) return 0;
    let id = canvasSnapshotIds.get(canvas);
    if (id === undefined) {
        id = nextCanvasSnapshotId++;
        canvasSnapshotIds.set(canvas, id);
    }
    return id;
}

export function readCanvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

let shrinkingBlends: boolean | undefined;

/** Whether this browser blends the pixels of an image it shrinks, even with smoothing off. */
function blendsWhenShrinking(): boolean {
    // Square: Firefox doesn't blend a single row.
    const [stripes, shrunk] = [16, 5].map((size) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        return canvas.getContext('2d', { willReadFrequently: true });
    });
    if (!stripes || !shrunk) return false;
    for (let x = 0; x < 16; x += 2) stripes.fillRect(x, 0, 1, 16);
    shrunk.imageSmoothingEnabled = false;
    shrunk.drawImage(stripes.canvas, 0, 0, 5, 5);
    return shrunk.getImageData(0, 0, 5, 5).data.some((value) => value !== 0 && value !== 255);
}

/**
 * Fills the context's canvas with `image`, shrunk by leaving pixels out: every color in it is one
 * of the image's own. Firefox needs its rows and columns picked one by one.
 */
export function drawUnblended(
    ctx: CanvasRenderingContext2D,
    image: HTMLCanvasElement | HTMLImageElement
): void {
    const { width, height } = ctx.canvas;
    const [fullWidth, fullHeight] =
        image instanceof HTMLImageElement
            ? [image.naturalWidth, image.naturalHeight]
            : [image.width, image.height];
    ctx.imageSmoothingEnabled = false;
    if (
        (width >= fullWidth && height >= fullHeight) ||
        !(shrinkingBlends ??= blendsWhenShrinking())
    ) {
        ctx.drawImage(image, 0, 0, width, height);
        return;
    }
    const columns = document.createElement('canvas');
    columns.width = width;
    columns.height = fullHeight;
    const columnsCtx = columns.getContext('2d', { willReadFrequently: true });
    if (!columnsCtx) return;
    for (let x = 0; x < width; x++) {
        const from = Math.floor(((x + 0.5) * fullWidth) / width);
        columnsCtx.drawImage(image, from, 0, 1, fullHeight, x, 0, 1, fullHeight);
    }
    for (let y = 0; y < height; y++) {
        const from = Math.floor(((y + 0.5) * fullHeight) / height);
        ctx.drawImage(columns, 0, from, width, 1, 0, y, width, 1);
    }
}

/** Pixels picked evenly from a canvas, at most `maxSide` per side. */
export function sampleCanvasImage(canvas: HTMLCanvasElement, maxSide: number): ImageData | null {
    const scale = Math.min(1, maxSide / Math.max(1, canvas.width, canvas.height));
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    const sample = document.createElement('canvas');
    sample.width = width;
    sample.height = height;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    // Unblended pixels, so the darkest and brightest values stay as they are.
    drawUnblended(ctx, canvas);
    return ctx.getImageData(0, 0, width, height);
}

/** The pixels of `sampleCanvasImage`, for statistics. */
export function sampleCanvasPixels(canvas: HTMLCanvasElement, maxSide: number) {
    return sampleCanvasImage(canvas, maxSide)?.data ?? null;
}

export function pixelsToCanvas(
    pixels: ArrayBuffer,
    width: number,
    height: number
): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    return out;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/**
 * Encodes pixels as PNG. A crash of the browser's graphics process can empty the canvas meanwhile,
 * so a picture that lost its pixels is made again instead of returned.
 */
export async function pixelsToPngBlob(pixels: ImageData): Promise<Blob | null> {
    const { width, height, data } = pixels;
    const visible = firstVisiblePixel(data);
    for (let attempt = 0; attempt < 3; attempt++) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        try {
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return null;
            ctx.putImageData(pixels, 0, 0);
            const blob = await canvasToPngBlob(canvas);
            const [x, y] = [visible % width, Math.floor(visible / width)];
            if (visible < 0 || ctx.getImageData(x, y, 1, 1).data[3] !== 0) return blob;
        } finally {
            canvas.width = canvas.height = 1;
        }
    }
    return null;
}

/** Whether a canvas has no visible pixel, read from the top until one is found. */
export function isBlankCanvas(canvas: HTMLCanvasElement): boolean {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !width || !height) return false;
    const rows = 256;
    for (let y = 0; y < height; y += rows) {
        const { data } = ctx.getImageData(0, y, width, Math.min(rows, height - y));
        if (firstVisiblePixel(data) >= 0) return false;
    }
    return true;
}

/** An encoded image on its own canvas, with the pixels an `<img>` gives it. */
export async function decodeBlobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
    const url = URL.createObjectURL(blob);
    try {
        const image = await decodeImage(url);
        if (!image) throw new Error('The image could not be decoded');
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** Like `decodeBlobToCanvas`, but only the pixels; the full-size canvas is released at once. */
export async function decodeBlobPixels(blob: Blob): Promise<ImageData> {
    const canvas = await decodeBlobToCanvas(blob);
    try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        return ctx.getImageData(0, 0, canvas.width, canvas.height);
    } finally {
        canvas.width = canvas.height = 1;
    }
}

/** Run `onEscape` when Escape is pressed in the workspace, outside dialogs, menus, and listboxes. */
export function useEscapeKey(enabled: boolean, onEscape: () => void) {
    useEffect(() => {
        if (!enabled) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented || isWorkspaceCovered()) return;
            const target = e.target instanceof Element ? e.target : null;
            if (target?.closest('[role="dialog"], [role="listbox"], [role="menu"]')) return;
            onEscape();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [enabled, onEscape]);
}
