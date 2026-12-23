import type {
    PlanPreviewWorkerRequest,
    PlanPreviewWorkerResponse,
} from '../workers/planPreview.worker.ts';
import { errorFromWorker } from './messageError.ts';
import type { PlanPreview, PlanPreviewRequest } from './planPreview.ts';
import { runWorkerRequest, transferablePixels, type WorkerPort } from './workerClient.ts';

const createWorker = (): WorkerPort =>
    new Worker(new URL('../workers/planPreview.worker.ts', import.meta.url), { type: 'module' });

/**
 * `previewPlan` in a worker of its own. Aborting `signal` stops the worker and rejects with the
 * signal's reason. The image's pixels are transferred, so the caller must not use them again.
 */
export function requestPlanPreview(
    request: PlanPreviewRequest,
    options: { signal?: AbortSignal; onProgress?: (progress: number) => void } = {}
): Promise<PlanPreview> {
    const { image } = request;
    const buffer = transferablePixels(image.data);
    return runWorkerRequest<PlanPreviewWorkerRequest, PlanPreviewWorkerResponse, PlanPreview>(
        createWorker,
        'Plan preview worker',
        (id) => ({ ...request, image: { ...image, data: new Uint8ClampedArray(buffer) }, id }),
        {
            transfer: [buffer],
            signal: options.signal,
            handle: ({ progress, result, error, errorCode }) => {
                if (error !== undefined) throw errorFromWorker({ error, errorCode });
                if (progress !== undefined) options.onProgress?.(progress);
                return result;
            },
        }
    );
}
