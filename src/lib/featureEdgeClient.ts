/** Shares the search for a model's wireframe edges between a few workers. */
import type {
    FeatureEdgeWorkerRequest,
    FeatureEdgeWorkerResponse,
} from '../workers/featureEdges.worker.ts';
import type { FeatureEdgeMesh } from './featureEdges.ts';
import { createWorkerClient, type WorkerPort } from './workerClient.ts';

const MAX_WORKERS = 4;
/**
 * Copied meshes in the workers at a time, however large the model. One larger than this goes
 * alone. A worker needs about as much again to find the edges.
 */
const MAX_COPIED_BYTES = 96 * 1024 * 1024;

export interface FeatureEdgeJobs {
    /**
     * The edges of each mesh, in the order given. Once a worker fails or the jobs stop, those not
     * found yet reject.
     */
    edges: Promise<Float32Array>[];
    /** Ends the workers and lets go of their memory. */
    stop(): void;
}

function meshBytes({ positions, indices }: FeatureEdgeMesh): number {
    return positions.byteLength + indices.byteLength;
}

/** Starts on the first meshes at once. The workers get copies, so the model stays usable. */
export function startFeatureEdgeJobs(
    meshes: FeatureEdgeMesh[],
    createWorker: () => WorkerPort,
    workerCount = Math.min(MAX_WORKERS, (globalThis.navigator?.hardwareConcurrency || 2) - 1)
): FeatureEdgeJobs {
    const jobs = meshes.map((mesh) => {
        let resolve!: (edges: Float32Array) => void;
        let reject!: (reason: unknown) => void;
        const promise = new Promise<Float32Array>((...settle) => ([resolve, reject] = settle));
        return { mesh, promise, resolve, reject };
    });
    const clients = Array.from({ length: Math.max(1, workerCount) }, () =>
        createWorkerClient<FeatureEdgeWorkerRequest, FeatureEdgeWorkerResponse>({
            create: createWorker,
            label: 'The wireframe worker',
            lifetime: 'shared',
        })
    );
    const idle = [...clients];
    let started = 0;
    let copiedBytes = 0;
    let stopped = false;

    const stop = (reason: unknown = new DOMException('Wireframe stopped', 'AbortError')) => {
        if (stopped) return;
        stopped = true;
        for (const client of clients) client.dispose(reason);
        for (const job of jobs) job.reject(reason);
    };

    const startNext = () => {
        while (!stopped && idle.length > 0 && started < jobs.length) {
            const { mesh, resolve } = jobs[started];
            const bytes = meshBytes(mesh);
            if (copiedBytes > 0 && copiedBytes + bytes > MAX_COPIED_BYTES) return;
            started++;
            copiedBytes += bytes;
            const client = idle.pop()!;
            let positions, indices;
            try {
                positions = mesh.positions.slice();
                indices = mesh.indices.slice();
            } catch (error) {
                stop(error);
                return;
            }
            client
                .request((id) => ({ id, positions, indices }), {
                    transfer: [positions.buffer, indices.buffer],
                    handle: ({ edges }) => edges,
                })
                .then((edges) => {
                    resolve(edges);
                    copiedBytes -= bytes;
                    idle.push(client);
                    startNext();
                }, stop);
        }
    };

    // Rejections are read from the promises handed out, or not at all once the jobs are stopped.
    for (const job of jobs) job.promise.catch(() => {});
    startNext();
    return { edges: jobs.map((job) => job.promise), stop: () => stop() };
}
