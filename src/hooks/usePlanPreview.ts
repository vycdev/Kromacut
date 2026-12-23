import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../lib/messageError.ts';
import type { ModelBuildImage } from '../lib/modelBuild';
import type { PlanPreview, PlanPreviewRequest } from '../lib/planPreview';
import { requestPlanPreview } from '../lib/planPreviewClient';
import type { RuntimeMessage } from '../types';

/** Longest side of a picture on screen, enough for a card on dense screens. */
const PICTURE_SIDE = 1200;
/** Plans kept for going back; one of a photo without color reduction can take tens of MB. */
const KEPT_PLANS = 3;

export interface PreviewedPlan extends Omit<PlanPreview, 'picture'> {
    picture: { src: string; width: number; height: number };
}

export interface PlanPreviewState {
    plan?: PreviewedPlan;
    isPlanning: boolean;
    /** Share of the Auto-paint search done, 0–1. */
    progress: number;
    error?: RuntimeMessage;
}

async function pictureUrl(picture: ModelBuildImage): Promise<PreviewedPlan['picture']> {
    const full = document.createElement('canvas');
    full.width = picture.width;
    full.height = picture.height;
    full.getContext('2d')!.putImageData(
        new ImageData(new Uint8ClampedArray(picture.data), picture.width, picture.height),
        0,
        0
    );
    const scale = Math.min(1, PICTURE_SIDE / Math.max(picture.width, picture.height));
    let shown = full;
    if (scale < 1) {
        shown = document.createElement('canvas');
        shown.width = Math.max(1, Math.round(picture.width * scale));
        shown.height = Math.max(1, Math.round(picture.height * scale));
        const context = shown.getContext('2d')!;
        context.imageSmoothingQuality = 'high';
        context.drawImage(full, 0, 0, shown.width, shown.height);
    }
    const blob = await new Promise<Blob | null>((resolve) => shown.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The picture could not be drawn');
    return { src: URL.createObjectURL(blob), width: shown.width, height: shown.height };
}

/**
 * The plan and picture of settings nobody applied, planned in a worker. `key` names the inputs:
 * a new key stops the plan in flight, and one of the last few keys shows its plan again. Null
 * plans nothing.
 */
export function usePlanPreview(
    key: string | null,
    buildRequest: () => PlanPreviewRequest
): PlanPreviewState {
    const [plans, setPlans] = useState<ReadonlyMap<string, PreviewedPlan>>(new Map());
    const [run, setRun] = useState<{ key: string; progress: number; error?: RuntimeMessage }>();
    const plansRef = useRef(plans);
    plansRef.current = plans;
    const buildRequestRef = useRef(buildRequest);
    buildRequestRef.current = buildRequest;
    const plan = key === null ? undefined : plans.get(key);
    const planned = plan !== undefined;

    useEffect(() => {
        if (key === null || planned) return;
        const controller = new AbortController();
        const { signal } = controller;
        setRun({ key, progress: 0 });
        void (async () => {
            try {
                const { picture, ...rest } = await requestPlanPreview(buildRequestRef.current(), {
                    signal,
                    onProgress: (progress) => setRun({ key, progress }),
                });
                const shown = await pictureUrl(picture);
                if (signal.aborted) {
                    URL.revokeObjectURL(shown.src);
                    return;
                }
                const next = new Map(plansRef.current).set(key, { ...rest, picture: shown });
                for (const [oldKey, old] of [...next].slice(0, -KEPT_PLANS)) {
                    URL.revokeObjectURL(old.picture.src);
                    next.delete(oldKey);
                }
                setPlans(next);
            } catch (error) {
                if (signal.aborted) return;
                console.error('[planPreview] error:', error);
                setRun({ key, progress: 0, error: errorMessage(error) });
            }
        })();
        return () => controller.abort();
    }, [key, planned]);

    useEffect(
        () => () => {
            for (const { picture } of plansRef.current.values()) URL.revokeObjectURL(picture.src);
        },
        []
    );

    const current = run?.key === key ? run : undefined;
    return {
        plan,
        isPlanning: key !== null && !planned && !current?.error,
        progress: current?.progress ?? 0,
        error: planned ? undefined : current?.error,
    };
}
