import { useCallback, useEffect, useMemo, useState } from 'react';
import { concealNozzleBuffers } from '../lib/nozzlePreview';
import type { NarrowMergeRule, NozzlePreviewResult, NozzleSourceImage } from '../types';

export type NozzlePreviewRenderer = (
    source: NozzleSourceImage,
    printWidthMm: number,
    lineWidthMm: number,
    mergeRule: NarrowMergeRule,
    signal: AbortSignal
) => Promise<NozzlePreviewResult>;

/** Typing in a size field settles before the worker starts on it. */
export const NOZZLE_PREVIEW_SETTLE_MS = 120;
export const NOZZLE_PREVIEW_CACHE_SIZE = 4;

/** The last finished estimate: a result, or a failure to offer a retry for. */
export interface NozzlePreviewCompleted {
    source: NozzleSourceImage;
    key: string;
    result?: NozzlePreviewResult;
    error?: boolean;
}

export const nozzlePreviewKey = (
    printWidthMm: number,
    lineWidthMm: number,
    mergeRule: NarrowMergeRule = 'nearest'
) => `${printWidthMm}:${lineWidthMm}:${mergeRule}`;

/**
 * Runs estimates for one preview without React. Results are cached per source (a new source
 * clears the cache; failures are never cached). Each `run` returns a cancel function: it stops
 * the settle timer, aborts the request in flight, and drops any late answer, so a stale estimate
 * never replaces a newer one.
 */
export function createNozzlePreviewRunner(
    render: NozzlePreviewRenderer,
    onComplete: (completed: NozzlePreviewCompleted) => void,
    settleMs = NOZZLE_PREVIEW_SETTLE_MS
) {
    let cache: { source: NozzleSourceImage | null; values: Map<string, NozzlePreviewResult> } = {
        source: null,
        values: new Map(),
    };
    return {
        run(
            source: NozzleSourceImage,
            printWidthMm: number,
            lineWidthMm: number,
            mergeRule: NarrowMergeRule = 'nearest'
        ): () => void {
            if (cache.source !== source) cache = { source, values: new Map() };
            const values = cache.values;
            const key = nozzlePreviewKey(printWidthMm, lineWidthMm, mergeRule);
            const cached = values.get(key);
            if (cached) {
                onComplete({ source, key, result: cached });
                return () => {};
            }
            const controller = new AbortController();
            const timer = setTimeout(() => {
                render(source, printWidthMm, lineWidthMm, mergeRule, controller.signal).then(
                    (result) => {
                        if (controller.signal.aborted) return;
                        concealNozzleBuffers(result);
                        values.set(key, result);
                        if (values.size > NOZZLE_PREVIEW_CACHE_SIZE) {
                            values.delete(values.keys().next().value!);
                        }
                        onComplete({ source, key, result });
                    },
                    (error: unknown) => {
                        if (controller.signal.aborted) return;
                        console.warn('Nozzle preview failed', error);
                        onComplete({ source, key, error: true });
                    }
                );
            }, settleMs);
            return () => {
                clearTimeout(timer);
                controller.abort();
            };
        },
    };
}

/** What one preview shows for the current source and settings. */
export function selectNozzlePreview(
    completed: NozzlePreviewCompleted | null,
    source: NozzleSourceImage | null,
    key: string
) {
    const forSource = completed?.source === source ? completed : null;
    const current = forSource?.key === key ? forSource : null;
    return {
        /** The estimate for the current settings, once it is ready. */
        result: current?.result,
        /** The latest estimate for this source, shown dimmed while a newer one is computed. */
        shown: current?.result ?? forSource?.result,
        busy: !!source && !current,
        error: current?.error === true,
    };
}

/**
 * One nozzle preview, estimated in the shared image worker. A change of source, print width,
 * line width or merge rule aborts the request in flight (the worker stops at its next phase) and any late
 * answer is discarded, so a stale estimate never replaces a newer one.
 */
export function useNozzlePreview(
    source: NozzleSourceImage | null,
    printWidthMm: number,
    lineWidthMm: number,
    mergeRule: NarrowMergeRule,
    render: NozzlePreviewRenderer
) {
    const [completed, setCompleted] = useState<NozzlePreviewCompleted | null>(null);
    const [attempt, setAttempt] = useState(0);
    // The cache lives in the runner, so it is kept across renders and settings changes.
    const instance = useMemo(() => createNozzlePreviewRunner(render, setCompleted), [render]);
    const key = nozzlePreviewKey(printWidthMm, lineWidthMm, mergeRule);

    useEffect(() => {
        if (!source) return;
        return instance.run(source, printWidthMm, lineWidthMm, mergeRule);
    }, [instance, source, key, printWidthMm, lineWidthMm, mergeRule, attempt]);

    const retry = useCallback(() => {
        setCompleted((previous) => (previous?.error ? null : previous));
        setAttempt((n) => n + 1);
    }, []);
    return { ...selectNozzlePreview(completed, source, key), retry };
}
