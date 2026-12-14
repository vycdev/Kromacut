import { useEffect, useRef, useState } from 'react';
import type { ThresholdBands } from '../types';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import { createLatestRenderQueue } from '../lib/latestRenderQueue';

export type ThresholdRenderer = CanvasPreviewHandle['renderThresholdImage'];
export type ThresholdPreview = ImageBitmap | HTMLCanvasElement;

export function releaseThresholdPreview(preview: ThresholdPreview | Blob | null) {
    if (preview instanceof HTMLCanvasElement) preview.width = preview.height = 1;
    else if (preview && !(preview instanceof Blob)) preview.close();
}

/** Paint completed frames in order and replace the queued frame when dragging. */
export function useThresholdPreview(
    source: HTMLCanvasElement | null,
    bands: ThresholdBands,
    render: ThresholdRenderer
) {
    const [frame, setFrame] = useState<ThresholdPreview | null>(null);
    const [error, setError] = useState(false);
    const queue = useRef<{ push: (bands: ThresholdBands) => void } | null>(null);

    useEffect(() => {
        setFrame(null);
        setError(false);
        if (!source) return;
        const next = createLatestRenderQueue<ThresholdBands, ThresholdPreview>(
            async (settings, signal) => {
                const result = await render(source, settings, 'preview', signal);
                if (result instanceof Blob) throw new Error('Invalid threshold preview');
                return result;
            },
            {
                onResult: (result) => {
                    setFrame(result);
                    setError(false);
                },
                onError: () => setError(true),
                release: releaseThresholdPreview,
            }
        );
        queue.current = next;
        return () => {
            next.dispose();
            if (queue.current === next) queue.current = null;
        };
    }, [source, render]);

    useEffect(() => {
        queue.current?.push(bands);
    }, [source, render, bands]);

    useEffect(() => () => releaseThresholdPreview(frame), [frame]);
    return { frame, error };
}
