import type {
    BuiltPictureResult,
    BuiltPictureWorkerRequest,
    BuiltPictureWorkerResponse,
} from '../workers/builtPicture.worker.ts';
import { errorFromWorker } from './messageError.ts';
import type { ModelBuildImage, ModelBuildSettings } from './modelBuild.ts';
import { runWorkerRequest, type WorkerPort } from './workerClient.ts';

const createWorker = (): WorkerPort =>
    new Worker(new URL('../workers/builtPicture.worker.ts', import.meta.url), { type: 'module' });

/**
 * {@link renderBuiltPicture} and {@link summarizeBuiltPicture} in a worker of their own. Aborting
 * `signal` stops the worker and rejects with the signal's reason.
 */
export function requestBuiltPicture(
    job: { image: ModelBuildImage; settings: ModelBuildSettings; reference: ModelBuildImage },
    options: { signal?: AbortSignal; createWorker?: () => WorkerPort } = {}
): Promise<BuiltPictureResult> {
    const settings = { ...job.settings };
    delete settings.filler;
    return runWorkerRequest<
        BuiltPictureWorkerRequest,
        BuiltPictureWorkerResponse,
        BuiltPictureResult
    >(
        options.createWorker ?? createWorker,
        'Built picture worker',
        (id) => ({ id, image: job.image, settings, reference: job.reference }),
        {
            signal: options.signal,
            handle: ({ result, error, errorCode }) => {
                if (error !== undefined) throw errorFromWorker({ error, errorCode });
                return result;
            },
        }
    );
}
