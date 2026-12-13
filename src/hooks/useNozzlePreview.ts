import { useCallback, useEffect, useRef, useState } from 'react';
import { concealNozzleBuffers } from '../lib/nozzlePreview';
import type { NozzlePreviewResult, NozzleSourceImage } from '../types';

export type NozzlePreviewRenderer = (
    source: NozzleSourceImage,
    printWidthMm: number,
    lineWidthMm: number,
    signal: AbortSignal
) => Promise<NozzlePreviewResult>;

/** Typing in a size field settles before the worker starts on it. */
const SETTLE_MS = 120;
const CACHE_SIZE = 4;

interface Completed {
    source: NozzleSourceImage;
    key: string;
    result?: NozzlePreviewResult;
    error?: boolean;
}

/**
 * One nozzle preview, estimated in the shared image worker. A change of source, print width or
 * line width aborts the request in flight (the worker stops at its next phase) and any late
 * answer is discarded, so a stale estimate never replaces a newer one.
 */
export function useNozzlePreview(
    source: NozzleSourceImage | null,
    printWidthMm: number,
    lineWidthMm: number,
    render: NozzlePreviewRenderer
) {
    const [completed, setCompleted] = useState<Completed | null>(null);
    const [attempt, setAttempt] = useState(0);
    const cache = useRef<{
        source: NozzleSourceImage | null;
        values: Map<string, NozzlePreviewResult>;
    }>({ source: null, values: new Map() });
    const key = `${printWidthMm}:${lineWidthMm}`;

    useEffect(() => {
        if (!source) return;
        if (cache.current.source !== source) cache.current = { source, values: new Map() };
        const values = cache.current.values;
        const cached = values.get(key);
        if (cached) {
            setCompleted({ source, key, result: cached });
            return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => {
            render(source, printWidthMm, lineWidthMm, controller.signal).then(
                (result) => {
                    if (controller.signal.aborted) return;
                    concealNozzleBuffers(result);
                    values.set(key, result);
                    if (values.size > CACHE_SIZE) values.delete(values.keys().next().value!);
                    setCompleted({ source, key, result });
                },
                (error: unknown) => {
                    if (controller.signal.aborted) return;
                    console.warn('Nozzle preview failed', error);
                    setCompleted({ source, key, error: true });
                }
            );
        }, SETTLE_MS);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [source, key, printWidthMm, lineWidthMm, render, attempt]);

    const forSource = completed?.source === source ? completed : null;
    const current = forSource?.key === key ? forSource : null;
    const retry = useCallback(() => {
        setCompleted((previous) => (previous?.error ? null : previous));
        setAttempt((n) => n + 1);
    }, []);
    return {
        /** The estimate for the current settings, once it is ready. */
        result: current?.result,
        /** The latest estimate for this source, shown dimmed while a newer one is computed. */
        shown: current?.result ?? forSource?.result,
        busy: !!source && !current,
        error: current?.error === true,
        retry,
    };
}
