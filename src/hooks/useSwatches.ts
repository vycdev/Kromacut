import { useEffect, useRef, useState } from 'react';
import { createSwatchCounter } from '../lib/imageSwatchCount';
import { yieldToEventLoop } from '../lib/yield';
import type { ImageDimensions, SwatchEntry } from '../types/workspace';

/** Defined in src/types so components never import types from hooks. */
export type { ImageDimensions, SwatchEntry };

const createCounter = () =>
    createSwatchCounter(
        typeof Worker === 'undefined'
            ? null
            : () =>
                  new Worker(new URL('../workers/imageSwatches.worker.ts', import.meta.url), {
                      type: 'module',
                  })
    );

// Manages swatch computation with cancellation & immediate override
export function useSwatches(imageCanvas: HTMLCanvasElement | null, imageLoading: boolean) {
    const [swatches, setSwatches] = useState<SwatchEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [imageDimensions, setImageDimensions] = useState<ImageDimensions | null>(null);
    const runRef = useRef(0);
    const [counter] = useState(createCounter);
    useEffect(() => () => counter.dispose(), [counter]);

    const invalidate = () => {
        runRef.current++;
        setLoading(false);
    };

    const immediateOverride = (colors: SwatchEntry[]) => {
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
                const context = imageCanvas.getContext('2d', {
                    willReadFrequently: true,
                });
                if (!context) {
                    setLoading(false);
                    return;
                }
                const scan = await counter.count(
                    {
                        width: w,
                        height: h,
                        read: (x, y, width, height) =>
                            context.getImageData(x, y, width, height).data,
                    },
                    () => runId === runRef.current && !cancelled
                );
                if (scan) {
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
    }, [imageCanvas, imageLoading, counter]);

    return {
        swatches,
        swatchesLoading: loading,
        imageDimensions,
        invalidate,
        immediateOverride,
    };
}
