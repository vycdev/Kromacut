/**
 * Runs shape-edge jobs (Border, Round edges) in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the job's result, or
 * null if it was cancelled. Calling it again or `cancel()` stops the run in flight.
 */

import { useCallback, useEffect, useState } from 'react';
import type { ShapeEdgesJobRequest, ShapeEdgesJobResponse } from '../lib/shapeEdgesJob';
import { runPixelJob, type PixelJob } from '../lib/workerClient';
import { useWorkerJob } from './useWorkerJob';
import type { MessageCode } from '../types';

type ResultOf<K extends ShapeEdgesJobRequest['kind']> = Extract<ShapeEdgesJobResponse, { type: K }>;
export type ShapeEdgesJobInput = Omit<ShapeEdgesJobRequest, 'id' | 'pixels'>;

/** The worker job for Border or Round edges; also used to replay project history. */
export function shapeEdgesJob<J extends ShapeEdgesJobInput>(
    job: J,
    onProgress?: (fraction: number) => void
): PixelJob<ShapeEdgesJobRequest, ShapeEdgesJobResponse, ResultOf<J['kind']>> {
    return {
        createWorker: () =>
            new Worker(new URL('../workers/shapeEdges.worker.ts', import.meta.url), {
                type: 'module',
            }),
        workerLabel: 'Shape edges worker',
        onMessage: (response) => {
            if (response.type === 'progress') {
                onProgress?.(response.fraction);
                return;
            }
            if (response.type === 'error') {
                throw new Error(response.error);
            }
            return response as ResultOf<J['kind']>;
        },
        buildRequest: (id, buffer) => ({ ...job, id, pixels: buffer }) as ShapeEdgesJobRequest,
    };
}

export function useShapeEdgesWorker() {
    const { run: runJob, cancel } = useWorkerJob();

    const run = useCallback(
        <J extends ShapeEdgesJobInput>(
            job: J,
            pixels: Uint8ClampedArray,
            onProgress?: (fraction: number) => void
        ): Promise<ResultOf<J['kind']> | null> =>
            runJob((signal) => runPixelJob(pixels, shapeEdgesJob(job, onProgress), signal)),
        [runJob]
    );

    return { run, cancel };
}

export interface ShapeEdgeToolCommonParams {
    /** The tool is open. */
    active: boolean;
    imageSrc: string | null;
    /** The committed image snapshot the swatches are computed from. */
    imageCanvas: HTMLCanvasElement | null;
    /** 3D mode, a load, or another edit in progress. */
    blocked: boolean;
    /** Lets touch-up strokes still being saved land first, as steps of their own. */
    beginProcessingEdit: () => Promise<(() => boolean) | null>;
    onWorkingChange: (working: boolean, label: MessageCode) => void;
    onProgress: (fraction: number) => void;
    /** Commits the result; `canvas` already holds its pixels. */
    commitImage: (url: string, canvas: HTMLCanvasElement) => void;
    onClose: () => void;
}

const PREVIEW_DELAY_MS = 120;

/** Debounced worker preview state shared by Border and Round edges tools. */
export function useShapeEdgePreview<R extends { key: string; snapshot: number }>({
    active,
    applying,
    wanted,
    key,
    snapshot,
    compute,
    cancel,
    warnLabel,
    onInactive,
}: {
    active: boolean;
    applying: boolean;
    wanted: boolean;
    key: string;
    snapshot: number;
    compute: () => Promise<R | null>;
    cancel: () => void;
    warnLabel: string;
    onInactive?: () => void;
}) {
    const [preview, setPreview] = useState<R | null>(null);
    const [failedKey, setFailedKey] = useState<string | null>(null);

    useEffect(() => {
        // An Apply goes on after the switch to 3D, in the worker `cancel` would stop.
        if (active || applying) return;
        setPreview(null);
        setFailedKey(null);
        onInactive?.();
        cancel();
    }, [active, applying, cancel, onInactive]);

    const current = preview && preview.key === key ? preview : null;
    const failed = failedKey === key;
    const shown = !failed && preview && preview.snapshot === snapshot ? preview : null;

    useEffect(() => {
        if (!wanted || current || failed) return;
        let cancelled = false;
        const resultKey = key;
        const timer = setTimeout(() => {
            compute()
                .then((result) => {
                    if (!cancelled && result) setPreview(result);
                })
                .catch((err) => {
                    if (cancelled) return;
                    console.warn(warnLabel, err);
                    setFailedKey(resultKey);
                });
        }, PREVIEW_DELAY_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            cancel();
        };
    }, [wanted, current, failed, key, compute, cancel, warnLabel]);

    return {
        current,
        shown,
        failed,
        setPreview,
        clearFailed: useCallback(() => setFailedKey(null), []),
    };
}
