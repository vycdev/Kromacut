import { useEffect } from 'react';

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

/** Run `onEscape` when Escape is pressed outside dialogs, menus, and listboxes. */
export function useEscapeKey(enabled: boolean, onEscape: () => void) {
    useEffect(() => {
        if (!enabled) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            const target = e.target instanceof Element ? e.target : null;
            if (target?.closest('[role="dialog"], [role="listbox"], [role="menu"]')) return;
            onEscape();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [enabled, onEscape]);
}
