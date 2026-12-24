import { useEffect } from 'react';
import { decodeImage } from '../lib/decodeImage';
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
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, 0, 0, width, height);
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
