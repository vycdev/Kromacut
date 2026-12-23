import { useEffect, useRef, useState } from 'react';
import { createImageSwatchScanner } from '../lib/imageSwatches';
import { yieldToEventLoop } from '../lib/yield';
import type { ImageDimensions, SwatchEntry } from '../types/workspace';

/** Defined in src/types so components never import types from hooks. */
export type { ImageDimensions, SwatchEntry };

// Manages swatch computation with cancellation & immediate override
export function useSwatches(imageCanvas: HTMLCanvasElement | null, imageLoading: boolean) {
    const [swatches, setSwatches] = useState<SwatchEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [imageDimensions, setImageDimensions] = useState<ImageDimensions | null>(null);
    const runRef = useRef(0);
    const [recounts, setRecounts] = useState(0);
    const SWATCH_CAP = 2 ** 14; // matches previous constant

    const invalidate = () => {
        runRef.current++;
        setLoading(false);
    };

    /** Lists these colors until the image changes; null counts the image's own again. */
    const immediateOverride = (colors: SwatchEntry[] | null) => {
        if (!colors) {
            setRecounts((count) => count + 1);
            return;
        }
        runRef.current++; // cancel any inflight computation
        setSwatches(colors);
        setLoading(false);
    };

    useEffect(() => {
        let cancelled = false;
        const compute = async () => {
            if (!imageCanvas) {
                runRef.current++;
                setSwatches([]);
                // Keep the last size during an edit/history decode. Removing
                // the image or a failed load still clears it explicitly.
                if (!imageLoading) setImageDimensions(null);
                setLoading(imageLoading);
                return;
            }
            const runId = ++runRef.current;
            setSwatches([]);
            setLoading(true);
            try {
                // The committed snapshot is immutable, even while touch-up
                // tools change the preview's separate original canvas.
                const w = imageCanvas.width;
                const h = imageCanvas.height;
                setImageDimensions({ width: w, height: h, opaqueWidth: w, opaqueHeight: h });
                // Publish the size and loading state before scanning a large
                // first row of tiles, which can otherwise delay the first paint.
                await yieldToEventLoop();
                if (runId !== runRef.current || cancelled) return;
                const scanner = createImageSwatchScanner(w, h, SWATCH_CAP);
                const TILE = 1024;
                const context = imageCanvas.getContext('2d', {
                    willReadFrequently: true,
                });
                if (!context) {
                    setLoading(false);
                    return;
                }
                for (let y = 0; y < h; y += TILE) {
                    for (let x = 0; x < w; x += TILE) {
                        const sw = Math.min(TILE, w - x);
                        const sh = Math.min(TILE, h - y);
                        scanner.addTile(context.getImageData(x, y, sw, sh).data, x, y, sw);
                    }
                    await yieldToEventLoop();
                    if (runId !== runRef.current || cancelled) return;
                }
                const scan = scanner.finish();
                if (runId === runRef.current && !cancelled) {
                    setImageDimensions({
                        width: w,
                        height: h,
                        opaqueWidth: scan.opaqueWidth,
                        opaqueHeight: scan.opaqueHeight,
                    });
                    const result = scan.swatches;
                    setSwatches(result);
                    setLoading(false);
                }
            } catch (err) {
                if (runId === runRef.current && !cancelled) {
                    console.warn('swatches: compute failed', err);
                    setSwatches([]);
                    setLoading(false);
                }
            }
        };
        compute();
        return () => {
            cancelled = true;
        };
    }, [imageCanvas, imageLoading, recounts, SWATCH_CAP]);

    return {
        swatches,
        swatchesLoading: loading,
        imageDimensions,
        invalidate,
        immediateOverride,
    };
}
