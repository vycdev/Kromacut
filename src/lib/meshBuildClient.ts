/**
 * The page's side of the mesh worker: starts builds (a newer one cancels the one before it),
 * forwards their progress and finished parts, and runs STL/3MF exports in the worker.
 */
import type { ModelMeshPart } from '../types/modelMesh.ts';
import { publishStlStats } from './exportStl.ts';
import type { Export3MFOptions } from './export3mf.ts';
import type {
    ModelBuildBounds,
    ModelBuildImage,
    ModelBuildSettings,
    ModelBuildStep,
} from './modelBuild.ts';
import {
    meshWorkerSettings,
    type MeshWorker3mfOptions,
    type MeshWorkerBuildSummary,
    type MeshWorkerRequest,
    type MeshWorkerResponse,
} from './meshWorkerProtocol.ts';
import type { RgbaImage } from './png.ts';

/** The worker could not run this job; the caller can do it on the page instead. */
export class MeshWorkerUnavailableError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'MeshWorkerUnavailableError';
    }
}

export interface MeshWorkerBuildCallbacks {
    onStep?: (step: ModelBuildStep) => void;
    onProgress?: (progress: number) => void;
    /** Each finished part, in the order the 3D view adds it to the scene. */
    onPart?: (part: ModelMeshPart) => void;
}

export interface MeshWorkerBuild extends MeshWorkerBuildSummary {
    buildId: number;
}

export interface MeshWorkerExport {
    buildId: number;
    format: 'stl' | '3mf';
    /** The preview parts to write; a slab 3MF writes the build's own solids. */
    parts: ModelMeshPart[];
    options?: Export3MFOptions;
    /** The image a 3MF stores and makes thumbnails from; null leaves it out. */
    sourceImage?: RgbaImage | null;
    onProgress?: (progress: number) => void;
    onZipProgress?: (progress: { percent: number; currentFile?: string | null }) => void;
}

export interface MeshBuildClient {
    /** Resolves null when a newer build or {@link cancel} replaced it. */
    build(
        image: ModelBuildImage,
        bounds: ModelBuildBounds,
        settings: ModelBuildSettings,
        callbacks?: MeshWorkerBuildCallbacks
    ): Promise<MeshWorkerBuild | null>;
    /** Stops the build in flight, if any. */
    cancel(): void;
    export(job: MeshWorkerExport): Promise<Blob>;
    /** Lets the worker drop what it keeps for a build's export. */
    release(buildId: number): void;
    dispose(): void;
}

interface PendingBuild {
    resolve: (build: MeshWorkerBuild | null) => void;
    reject: (error: Error) => void;
    callbacks: MeshWorkerBuildCallbacks;
}

interface PendingExport {
    resolve: (blob: Blob) => void;
    reject: (error: Error) => void;
    job: MeshWorkerExport;
}

export function createMeshBuildClient(createWorker: () => Worker): MeshBuildClient {
    let worker: Worker | null = null;
    let nextId = 1;
    let activeBuild = 0;
    const builds = new Map<number, PendingBuild>();
    const exports = new Map<number, PendingExport>();

    /** The worker died: every job in flight fails, and the next job starts a new worker. */
    const fail = (message: string) => {
        worker?.terminate();
        worker = null;
        activeBuild = 0;
        const error = new MeshWorkerUnavailableError(message);
        for (const pending of [...builds.values(), ...exports.values()]) pending.reject(error);
        builds.clear();
        exports.clear();
    };

    const onMessage = (event: MessageEvent<MeshWorkerResponse>) => {
        const message = event.data;
        const build = builds.get(message.id);
        const exported = exports.get(message.id);
        switch (message.type) {
            case 'progress':
                if (message.step) build?.callbacks.onStep?.(message.step);
                if (message.progress !== undefined) build?.callbacks.onProgress?.(message.progress);
                break;
            case 'part':
                try {
                    build?.callbacks.onPart?.(message.part);
                } catch (error) {
                    // A part the page cannot show fails the build; the worker stops it.
                    builds.delete(message.id);
                    if (activeBuild === message.id) {
                        activeBuild = 0;
                        worker?.postMessage({ type: 'cancel', id: message.id });
                    }
                    build?.reject(error instanceof Error ? error : new Error(String(error)));
                }
                break;
            case 'built':
                builds.delete(message.id);
                if (activeBuild === message.id) activeBuild = 0;
                build?.resolve({ buildId: message.id, ...message.summary });
                break;
            case 'cancelled':
                builds.delete(message.id);
                build?.resolve(null);
                break;
            case 'error':
                builds.delete(message.id);
                exports.delete(message.id);
                if (activeBuild === message.id) activeBuild = 0;
                build?.reject(new Error(message.message));
                exported?.reject(new Error(message.message));
                break;
            case 'exportProgress':
                if (message.progress !== undefined) exported?.job.onProgress?.(message.progress);
                if (message.zip) exported?.job.onZipProgress?.(message.zip);
                break;
            case 'exported':
                exports.delete(message.id);
                if (message.stlStats) publishStlStats(message.stlStats);
                exported?.resolve(message.blob);
                break;
        }
    };

    const send = (request: MeshWorkerRequest, transfer: Transferable[] = []) => {
        if (!worker) {
            try {
                worker = createWorker();
            } catch (error) {
                throw new MeshWorkerUnavailableError(
                    error instanceof Error ? error.message : String(error)
                );
            }
            worker.onmessage = onMessage;
            worker.onerror = (event) => {
                event.preventDefault();
                fail(event.message || 'The mesh worker failed');
            };
            worker.onmessageerror = () => fail('The mesh worker sent an unreadable message');
        }
        try {
            worker.postMessage(request, transfer);
        } catch (error) {
            // Data the worker cannot receive, such as an uncloneable setting.
            throw new MeshWorkerUnavailableError(
                error instanceof Error ? error.message : String(error)
            );
        }
    };

    const cancel = () => {
        const id = activeBuild;
        if (!id) return;
        activeBuild = 0;
        const pending = builds.get(id);
        builds.delete(id);
        pending?.resolve(null);
        if (worker) send({ type: 'cancel', id });
    };

    return {
        build(image, bounds, settings, callbacks = {}) {
            const workerSettings = meshWorkerSettings(settings);
            if (!workerSettings) {
                return Promise.reject(
                    new MeshWorkerUnavailableError(
                        'These build settings cannot be sent to a worker'
                    )
                );
            }
            // The worker stops the older build when this one arrives.
            const previous = builds.get(activeBuild);
            builds.delete(activeBuild);
            previous?.resolve(null);
            const id = nextId++;
            activeBuild = id;
            return new Promise<MeshWorkerBuild | null>((resolve, reject) => {
                builds.set(id, { resolve, reject, callbacks });
                try {
                    send({ type: 'build', id, image, bounds, settings: workerSettings });
                } catch (error) {
                    builds.delete(id);
                    if (activeBuild === id) activeBuild = 0;
                    reject(error);
                }
            });
        },
        cancel,
        export(job) {
            const id = nextId++;
            // Callbacks stay here; the image goes separately, its pixels transferred.
            const options = job.options
                ? (Object.fromEntries(
                      Object.entries(job.options).filter(
                          ([key, value]) => typeof value !== 'function' && key !== 'sourceImage'
                      )
                  ) as MeshWorker3mfOptions)
                : undefined;
            return new Promise<Blob>((resolve, reject) => {
                exports.set(id, { resolve, reject, job });
                try {
                    // The parts are copied: the preview keeps showing them.
                    send(
                        {
                            type: 'export',
                            id,
                            buildId: job.buildId,
                            format: job.format,
                            parts: job.parts,
                            options,
                            sourceImage: job.sourceImage,
                        },
                        job.sourceImage ? [job.sourceImage.data.buffer] : []
                    );
                } catch (error) {
                    exports.delete(id);
                    reject(error);
                }
            });
        },
        release(buildId) {
            if (worker) send({ type: 'release', buildId });
        },
        dispose() {
            cancel();
            worker?.terminate();
            worker = null;
            for (const pending of exports.values()) {
                pending.reject(new MeshWorkerUnavailableError('The mesh worker was closed'));
            }
            exports.clear();
        },
    };
}
