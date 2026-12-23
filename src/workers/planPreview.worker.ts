/**
 * Web Worker that plans settings nobody applied yet and draws what they would print, for
 * comparing before accepting them.
 */
import { workerErrorFields } from '../lib/messageError.ts';
import { previewPlan, type PlanPreview, type PlanPreviewRequest } from '../lib/planPreview.ts';
import type { MessageCode } from '../types';

export type PlanPreviewWorkerRequest = PlanPreviewRequest & { id: number };

export interface PlanPreviewWorkerResponse {
    id: number;
    /** Share of the Auto-paint search done, 0–1; the other fields come with the last message. */
    progress?: number;
    result?: PlanPreview;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

const PROGRESS_INTERVAL_MS = 100;

self.onmessage = async (event: MessageEvent<PlanPreviewWorkerRequest>) => {
    const { id, ...request } = event.data;
    const post = (response: Omit<PlanPreviewWorkerResponse, 'id'>, transfer: Transferable[] = []) =>
        self.postMessage({ id, ...response }, { transfer });
    let reportedAt = -Infinity;
    try {
        const result = await previewPlan(request, (iteration, total) => {
            const now = performance.now();
            if (now - reportedAt < PROGRESS_INTERVAL_MS) return;
            reportedAt = now;
            post({ progress: total > 0 ? Math.min(1, iteration / total) : 0 });
        });
        post({ result }, [result.picture.data.buffer]);
    } catch (error) {
        post(workerErrorFields(error));
    }
};
